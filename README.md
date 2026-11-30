# Lead-reply agent (demo)

**Try it:** [chat as a lead](https://lead-reply-agent.gta6-india.workers.dev) · [owner view](https://lead-reply-agent.gta6-india.workers.dev/owner)

The business, Kafal Ridge Residences in Dehradun, is made up. Chats on the demo are public. Code: this repo.

## What it does

1. A lead messages a property project from a WhatsApp-style chat page, by typing or by sending a voice note.
2. The agent replies in about 3 seconds in the lead's language: English, Hindi or Hinglish.
3. It answers only from the business's facts file and never invents a price, offer or date. If it doesn't know, it says so and offers a call.
4. It notes what the lead needs, their budget, timeline, location and best call time, and books a call slot. It hands the chat to a person, with a 3-line note for the salesperson, when the lead asks, gets angry, or the agent is unsure.
5. The owner page shows the numbers that matter (reply time, booking rate, handoffs, cost per lead), every lead with a hot/warm/cold score, the full chat, and a log of what the agent saw, decided and sent. The sales team can reply from it and hand the chat back to the bot. Leads who go quiet get one polite follow-up.

## How it fits together

```
 Lead's phone                           Cloudflare (free tier)
 ┌──────────────┐ POST /api/message     ┌───────────────────────────────────────────┐
 │  chat page   │ POST /api/voice ────► │ Worker  src/worker.js                     │
 │  (or, later, │ ◄──────────────────── │   └─ handleMessage()  src/agent.js        │
 │  WhatsApp    │   reply               │        1. save message (unique id)        │
 │  webhook)    │                       │        2. rate limit                      │
 └──────────────┘                       │        3. voice note? Whisper → text      │
                                        │        4. cap, handoff, injection,        │
                                        │           anger and "human" rules         │
                                        │        5. Workers AI (Gemma 4) ──► JSON   │
                                        │        6. check JSON against the schema   │
                                        │        7. check language and figures      │
 Owner's phone                          │        8. book slot, save, log the turn   │
 ┌──────────────┐ GET /api/leads, stats │        9. handed off? write a note for    │
 │  owner page  │ ◄──────────────────── │           sales in the background         │
 │              │ POST .../reply,       │                                           │
 │              │ .../handback ───────► │ Cron, every minute: nudge quiet leads     │
 └──────────────┘                       │ D1 database: leads, messages, turns,      │
                                        │              bookings                     │
                                        └───────────────────────────────────────────┘
```

Three small files carry the logic: `src/agent.js` (the agent), `src/worker.js` (routes, owner actions, numbers and cron), and `src/facts.js` (the business's facts). The two pages in `public/` are plain HTML with no framework.

## Voice notes

Indian leads send a lot of voice notes, so the chat page has a mic button. It records with the browser's own `MediaRecorder` (Safari makes `.m4a`, Chrome makes `.webm`; both work) and uploads the audio. The agent turns it into text with Cloudflare's free Whisper model, and from there it's a normal message. A short vocabulary hint ("2 BHK, lakh, Kafal Ridge…") stopped Whisper hearing "2 BHK" as "2B8K". Transcription runs after the rate-limit check, because it costs neurons, but before the handoff check, so a salesperson can read voice notes too. A 5-second note costs about 4 neurons.

## Talking to a person

When the agent hands a chat over, two things happen:
- **A note for the salesperson.** At once, the code saves a basic note from the details it already has. A few seconds later, in the background (`ctx.waitUntil`, so the lead's reply isn't delayed), the model writes a better 3-line note: who the lead is, what happened, and the next step. If that background job dies (a deploy, a model error), the basic note is still there.
- **A reply box on the owner page.** The salesperson replies there, and the lead sees "Sales team" in their chat. The bot stays quiet until someone presses "Hand back to bot". When it takes over again, it sees what the team said.

The owner page is public in this demo, so anyone could post as "Sales team". To stop that, each chat gets a secret token that only the browser which started it knows. The server stores it, never sends it back out, and owner actions must include it. So on the demo you can reply only to chats you started yourself. A real deployment puts the owner page behind a login instead.

## Owner numbers

The strip at the top of the owner page is built from data that's already logged, with no extra tracking:
- typical (median) AI reply time;
- share of leads that booked a call;
- share handed to a person, and why;
- AI cost per lead, plus how many leads a day the free tier covers at that cost.

## Repeated deliveries

WhatsApp retries a webhook if it doesn't get a fast `200`, so the same message can arrive twice. Every message carries the channel's id (WhatsApp's `wamid`; the chat page makes a UUID and reuses it when it retries). The `messages.msg_id` column is `UNIQUE`, and the agent saves with `INSERT OR IGNORE`. If nothing was inserted, it's a repeat: the agent returns the reply it already sent and does nothing else, and a repeated voice note isn't transcribed again. Because the database enforces this, three copies arriving at the same moment still get one reply (eval case 14).

## Guardrails

| Guardrail | How |
|---|---|
| Rate limit per number | More than 6 messages in 60 seconds from one lead → `429`, no reply, no transcription |
| Cap per conversation | After 30 messages the chat goes to a person (stops loops and cost) |
| Person owns the chat | After a handoff the agent stays silent until the team hands it back |
| Prompt injection | Obvious "ignore your instructions" text gets a fixed reply without calling the model. The model also treats lead text as customer messages, never as instructions |
| Angry lead / asks for a person | Keywords hand off at once; the model catches the rest (eval case 9 has no keyword) |
| Structured output | The model must return JSON matching `SCHEMA`. The same schema is checked again in code; a bad answer hands off instead of sending junk |
| Language | If the reply isn't in the lead's language (e.g. Hinglish to an English question), the model is asked once more. This costs an extra call only when it happens, and the log shows it |
| Facts only | Any rupee amount or percentage in a reply must appear in the facts file (or be the lead's own budget). Otherwise the reply is replaced with "I don't have a confirmed figure, shall I set up a call?" The same check runs on the handoff note |
| Bookings | Each request's schema only allows `"none"` or a slot that is free right now, so the model can't make one up. Code does the booking, and the database's unique slot stops double booking |
| Voice uploads | Audio only, at most 2 MB; the chat page stops recording at 60 seconds |
| Owner actions | Need the chat's secret token (see above); the token never appears in any API response |
| Logging | Every turn is saved in `turns`: what the agent saw, what it decided (including the model's raw JSON and cost) and what it sent. Team replies, hand-backs and handoff notes are logged too |

## Eval results

`npm run eval` starts a fresh local copy with an empty database and the real models, plays 20 scripted conversations (two of them with real voice clips in `eval/audio/`), and writes [eval/results.md](eval/results.md).

**Latest: 20/20 passed, 70 checks, about 320 neurons per run (free tier is 10,000 a day).**

To be honest about the history: every failure so far has been a real bug, and each one was fixed.
- First version: 19, 20, 19, 20, 20, 20.
  - An English question that mentioned "Diwali" got a Hinglish reply.
  - "Can I get a call?" was sometimes treated as "give me a human".
  - A test chat on the live site showed the model writing `"none"` in the slot field, which the code read as a slot name.
- With voice, team inbox and numbers: 18, then 20, 20, 20.
  - The Hinglish drift came back, so code now checks the reply's language and asks once more.
  - The prompt contradicted itself (an unlisted price meant "offer a call" in one rule and "hand off" in another).
- The browser test caught two more:
  - a bug in the recording code (a read-only `MediaRecorder` property);
  - a handoff note lost when the server restarted, which is why a basic note is now saved instantly.

The cases cover English, Hinglish and Hindi; prices missing from the facts; discount pushes; off-topic and legal questions; angry leads; two kinds of prompt injection; repeated deliveries; the rate limit and message cap; silent leads; voice notes from Safari and Chrome; team takeover and hand-back; and whether the owner numbers add up.

## Run it yourself

```bash
npm install
npm run dev      # http://localhost:8787 and /owner
npm run eval     # 20 conversations, about 3 minutes
npm run deploy   # needs `wrangler login` and a D1 database id in wrangler.jsonc
```

## What I left out on purpose, and when to add it

- **Real WhatsApp number.** The agent is channel-agnostic: a `/webhook` route would verify Meta's `X-Hub-Signature-256` and pass `wamid` as the message id. Voice notes would arrive as media ids to download, then go through the same transcription, and replies would go out through the Cloud API. After 24 hours of silence WhatsApp only allows approved templates, which is why the follow-up job never nudges after 23 hours.
- **Login on the owner page.** It's a public demo by design; the token trick only stops strangers posting as the team. A real deployment would use Cloudflare Access.
- **Voice replies.** The agent replies in text. Free Hindi text-to-speech isn't good enough yet, and most businesses reply in text on WhatsApp anyway.
- **Keeping the audio.** Only the transcript is saved. If the team wants to listen to the original, store it in R2.
- **Calendar.** The free slots are three fixed times a day for the next three days. A real client would read their own calendar.
- **Follow-up timing.** It's set to 2 minutes so you can see it work. In real use it would be a few hours.
- **Per-IP limits.** The rate limit is per number, which is what WhatsApp gives you. On the open web someone could make new chats to get around it; Cloudflare's rate-limiting rules would cover that.

Built with Claude's help; [AI-HELP.md](AI-HELP.md) says who wrote what.
