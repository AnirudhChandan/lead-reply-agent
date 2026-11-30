import { handleMessage, nudgeSilentLeads, score, slotLabel } from './agent.js';

const ID = /^[\w-]{3,64}$/;
const MAX_AUDIO_BYTES = 2_000_000; // about two minutes of phone audio; the chat page stops at 60 s
const json = (data, status = 200) => Response.json(data, { status });

const LEADS_SQL = `
  SELECT l.*, b.slot AS booked_slot,
    (SELECT text FROM messages m WHERE m.lead_id = l.id ORDER BY m.id DESC LIMIT 1) AS last_text,
    (SELECT MAX(created_at) FROM messages m WHERE m.lead_id = l.id) AS last_at,
    (SELECT COUNT(*) FROM messages m WHERE m.lead_id = l.id) AS message_count
  FROM leads l LEFT JOIN bookings b ON b.lead_id = l.id`;
// token is the lead's browser secret: it must never leave the server.
const withScore = ({ token, ...l }) => ({ ...l, score: score(l), booked_label: l.booked_slot && slotLabel(l.booked_slot) });

const HANDOFF_REASON = `CASE path
  WHEN 'asked_human' THEN 'asked' WHEN 'angry' THEN 'angry' WHEN 'capped' THEN 'cap'
  WHEN 'model_error' THEN 'unsure' WHEN 'invalid_output' THEN 'unsure'
  WHEN 'model' THEN NULLIF(json_extract(decided, '$.model.handoff'), 'none') END`;

async function stats(db) {
  const [counts, replies, reasons, handed, cost] = await db.batch([
    db.prepare('SELECT COUNT(*) AS leads, (SELECT COUNT(*) FROM bookings) AS booked FROM leads'),
    db.prepare("SELECT ms FROM turns WHERE path = 'model' ORDER BY id DESC LIMIT 500"),
    db.prepare(`SELECT ${HANDOFF_REASON} AS reason, COUNT(DISTINCT lead_id) AS n FROM turns GROUP BY reason HAVING reason IS NOT NULL`),
    db.prepare(`SELECT COUNT(DISTINCT lead_id) AS n FROM turns WHERE ${HANDOFF_REASON} IS NOT NULL`),
    db.prepare("SELECT SUM(COALESCE(json_extract(decided, '$.neurons'), 0) + COALESCE(json_extract(saw, '$.voice.neurons'), 0)) AS neurons FROM turns"),
  ]);
  const { leads, booked } = counts.results[0];
  const ms = replies.results.map((r) => r.ms).sort((a, b) => a - b);
  const neuronsPerLead = leads ? (cost.results[0].neurons ?? 0) / leads : 0;
  return {
    leads,
    booked,
    handed: handed.results[0].n,
    reasons: Object.fromEntries(reasons.results.map((r) => [r.reason, r.n])),
    median_reply_ms: ms.length ? ms[Math.floor(ms.length / 2)] : null,
    neurons_per_lead: neuronsPerLead,
    usd_per_lead: (neuronsPerLead / 1000) * 0.011, // Workers AI paid price per 1,000 neurons
    free_leads_per_day: neuronsPerLead ? Math.floor(10000 / neuronsPerLead) : null, // 10,000 free neurons a day
  };
}

// In this public demo, owner actions need the lead's browser token, so you can only act on chats you started.
// ponytail: a real deployment puts /owner behind a login (e.g. Cloudflare Access) instead.
async function ownerCheck(env, leadId, token) {
  const row = await env.DB.prepare('SELECT token, status FROM leads WHERE id = ?').bind(leadId).first();
  if (!row) return { error: json({ error: 'no such lead' }, 404) };
  if (!row.token || row.token !== token)
    return { error: json({ error: 'In this public demo you can only act on chats started in this browser.' }, 403) };
  return { row };
}
const logTeam = (env, leadId, path, sent, now) =>
  env.DB.prepare('INSERT INTO turns (lead_id, path, saw, decided, sent, ms, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)').bind(
    leadId, path, JSON.stringify({ note: 'action by the sales team' }), JSON.stringify({}), sent, now,
  );

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const q = (k) => url.searchParams.get(k) ?? '';
    const reply = (r) => json(r, r.path === 'rate_limited' ? 429 : 200);

    if (req.method === 'POST' && url.pathname === '/api/message') {
      const body = await req.json().catch(() => ({}));
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!ID.test(body.lead ?? '') || !ID.test(body.id ?? '') || !text || text.length > 1000)
        return json({ error: 'need lead, id and text (max 1000 chars)' }, 400);
      const token = ID.test(body.token ?? '') ? body.token : null;
      return reply(await handleMessage(env, { leadId: body.lead, msgId: body.id, text, token }, ctx));
    }

    if (req.method === 'POST' && url.pathname === '/api/voice') {
      const h = (k) => req.headers.get(k) ?? '';
      const type = h('content-type');
      if (!ID.test(h('x-lead')) || !ID.test(h('x-msg-id')) || !/^(audio|video)\//.test(type))
        return json({ error: 'need x-lead, x-msg-id and an audio body' }, 400);
      if (Number(h('content-length')) > MAX_AUDIO_BYTES) return json({ error: 'voice note too long' }, 413);
      const audio = await req.arrayBuffer();
      if (!audio.byteLength || audio.byteLength > MAX_AUDIO_BYTES) return json({ error: 'voice note empty or too long' }, 413);
      const token = ID.test(h('x-token')) ? h('x-token') : null;
      return reply(await handleMessage(env, { leadId: h('x-lead'), msgId: h('x-msg-id'), audio, token }, ctx));
    }

    if (url.pathname === '/api/messages') {
      if (!ID.test(q('lead'))) return json({ error: 'bad lead' }, 400);
      const [msgs, lead] = await env.DB.batch([
        env.DB.prepare('SELECT id, role, text, voice, created_at FROM messages WHERE lead_id = ? AND id > ? ORDER BY id').bind(q('lead'), Number(q('after')) || 0),
        env.DB.prepare('SELECT status FROM leads WHERE id = ?').bind(q('lead')),
      ]);
      return json({ messages: msgs.results, status: lead.results[0]?.status ?? 'active' });
    }

    if (url.pathname === '/api/leads') {
      const { results } = await env.DB.prepare(`${LEADS_SQL} ORDER BY last_at DESC LIMIT 100`).all();
      return json(results.map(withScore));
    }

    if (url.pathname === '/api/stats') return json(await stats(env.DB));

    const act = url.pathname.match(/^\/api\/leads\/([\w-]{3,64})\/(reply|handback)$/);
    if (req.method === 'POST' && act) {
      const [, leadId, action] = act;
      const body = await req.json().catch(() => ({}));
      const { error, row } = await ownerCheck(env, leadId, body.token);
      if (error) return error;
      const now = Date.now();
      if (action === 'handback') {
        await env.DB.batch([
          env.DB.prepare("UPDATE leads SET status = 'active', handoff_reason = NULL WHERE id = ?").bind(leadId),
          logTeam(env, leadId, 'handback', null, now),
        ]);
        return json({ status: 'active' });
      }
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 1000) return json({ error: 'need text (max 1000 chars)' }, 400);
      // Replying takes the chat over from the bot, so it stops answering until someone hands it back.
      const [msg] = await env.DB.batch([
        env.DB.prepare("INSERT INTO messages (lead_id, role, text, created_at) VALUES (?, 'team', ?, ?) RETURNING id").bind(leadId, text, now),
        env.DB.prepare("UPDATE leads SET status = 'handoff', handoff_reason = COALESCE(handoff_reason, 'team') WHERE id = ?").bind(leadId),
        logTeam(env, leadId, 'team_reply', text, now),
      ]);
      return json({ id: msg.results[0].id, status: 'handoff', was: row.status });
    }

    const m = url.pathname.match(/^\/api\/leads\/([\w-]{3,64})$/);
    if (m) {
      const [lead, msgs, turns] = await env.DB.batch([
        env.DB.prepare(`${LEADS_SQL} WHERE l.id = ?`).bind(m[1]),
        env.DB.prepare('SELECT id, role, text, voice, reply_to, msg_id, created_at FROM messages WHERE lead_id = ? ORDER BY id').bind(m[1]),
        env.DB.prepare('SELECT * FROM turns WHERE lead_id = ? ORDER BY id').bind(m[1]),
      ]);
      if (!lead.results[0]) return json({ error: 'not found' }, 404);
      const parse = (t) => ({ ...t, saw: JSON.parse(t.saw), decided: JSON.parse(t.decided) });
      return json({ lead: withScore(lead.results[0]), messages: msgs.results, turns: turns.results.map(parse) });
    }

    return json({ error: 'not found' }, 404);
  },

  async scheduled(_event, env) {
    await nudgeSilentLeads(env);
  },
};
