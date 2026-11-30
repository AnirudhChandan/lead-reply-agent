import { handleMessage, nudgeSilentLeads, score, slotLabel } from './agent.js';

const ID = /^[\w-]{3,64}$/;
const json = (data, status = 200) => Response.json(data, { status });

const LEADS_SQL = `
  SELECT l.*, b.slot AS booked_slot,
    (SELECT text FROM messages m WHERE m.lead_id = l.id ORDER BY m.id DESC LIMIT 1) AS last_text,
    (SELECT MAX(created_at) FROM messages m WHERE m.lead_id = l.id) AS last_at,
    (SELECT COUNT(*) FROM messages m WHERE m.lead_id = l.id) AS message_count
  FROM leads l LEFT JOIN bookings b ON b.lead_id = l.id`;
const withScore = (l) => ({ ...l, score: score(l), booked_label: l.booked_slot && slotLabel(l.booked_slot) });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const q = (k) => url.searchParams.get(k) ?? '';

    if (req.method === 'POST' && url.pathname === '/api/message') {
      const body = await req.json().catch(() => ({}));
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!ID.test(body.lead ?? '') || !ID.test(body.id ?? '') || !text || text.length > 1000)
        return json({ error: 'need lead, id and text (max 1000 chars)' }, 400);
      const r = await handleMessage(env, { leadId: body.lead, msgId: body.id, text });
      return json(r, r.path === 'rate_limited' ? 429 : 200);
    }

    if (url.pathname === '/api/messages') {
      if (!ID.test(q('lead'))) return json({ error: 'bad lead' }, 400);
      const [msgs, lead] = await env.DB.batch([
        env.DB.prepare('SELECT id, role, text, created_at FROM messages WHERE lead_id = ? AND id > ? ORDER BY id').bind(q('lead'), Number(q('after')) || 0),
        env.DB.prepare('SELECT status FROM leads WHERE id = ?').bind(q('lead')),
      ]);
      return json({ messages: msgs.results, status: lead.results[0]?.status ?? 'active' });
    }

    if (url.pathname === '/api/leads') {
      const { results } = await env.DB.prepare(`${LEADS_SQL} ORDER BY last_at DESC LIMIT 100`).all();
      return json(results.map(withScore));
    }

    const m = url.pathname.match(/^\/api\/leads\/([\w-]{3,64})$/);
    if (m) {
      const [lead, msgs, turns] = await env.DB.batch([
        env.DB.prepare(`${LEADS_SQL} WHERE l.id = ?`).bind(m[1]),
        env.DB.prepare('SELECT id, role, text, reply_to, msg_id, created_at FROM messages WHERE lead_id = ? ORDER BY id').bind(m[1]),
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
