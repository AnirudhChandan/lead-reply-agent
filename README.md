# Lead-reply agent (demo)

**Try it:** [chat as a lead](https://lead-reply-agent.gta6-india.workers.dev) · [owner view](https://lead-reply-agent.gta6-india.workers.dev/owner)

The business, Kafal Ridge Residences in Dehradun, is made up. Chats on the demo are public. Code: this repo.

## What it does

1. A lead messages a property project from a WhatsApp-style chat page.
2. The agent replies in 2–3 seconds in the lead's language: English, Hindi or Hinglish.
3. It answers only from the business's facts file and never invents a price, offer or date. If it doesn't know, it says so and offers a call.
4. It notes what the lead needs, their budget, timeline, location and best call time, books a call slot, and hands the chat to a person when the lead asks, gets angry, or the agent is unsure.
5. The owner page lists every lead with a hot/warm/cold score, the full chat, handoffs waiting, and a log of what the agent saw, decided and sent for every message. Leads who go quiet get one polite follow-up.

## How it fits together

```
 Lead's phone                          Cloudflare (free tier)
 ┌──────────────┐  POST /api/message   ┌──────────────────────────────────────────┐
 │  chat page   │ ───────────────────► │ Worker  src/worker.js                    │
 │  (or, later, │ ◄─────────────────── │   └─ handleMessage()  src/agent.js       │
 │  WhatsApp    │      reply           │        1. save message (unique id)       │
 │  webhook)    │                      │        2. rate limit, cap, handoff,      │
 └──────────────┘                      │           injection/anger/human rules    │
                                       │        3. Workers AI (Gemma 4) ──► JSON  │
 Owner's phone                         │        4. check JSON against schema      │
 ┌──────────────┐  GET /api/leads      │        5. check figures against facts    │
 │  owner page  │ ◄─────────────────── │        6. book slot, save, log the turn  │
 └──────────────┘                      │                                          │
                                       │ Cron, every minute: nudge quiet leads    │
                                       │ D1 database: leads, messages, turns,     │
                                       │              bookings                    │
                                       └──────────────────────────────────────────┘
```

Three small files carry the logic: `src/agent.js` (the agent), `src/worker.js` (routes and cron), and `src/facts.js` (the business's facts). The two pages in `public/` are plain HTML with no framework.

## Repeated deliveries

WhatsApp retries a webhook if it doesn't get a fast `200`, so the same message can arrive twice. Every message carries the channel's id (WhatsApp's `wamid`; the chat page makes a UUID and reuses it when it retries). The `messages.msg_id` column is `UNIQUE`, and the agent saves with `INSERT OR IGNORE`. If nothing was inserted, it's a repeat: the agent returns the reply it already sent and does nothing else. Because the database enforces this, three copies arriving at the same moment still get one reply (eval case 17).

## Guardrails

Checked in this order, before the model is called, so most of them cost nothing:

| Guardrail | How |
|---|---|
| Rate limit per number | More than 6 messages in 60 seconds from one lead → `429`, no reply |
| Cap per conversation | After 30 messages the chat goes to a person (stops loops and cost) |
| Person owns the chat | After a handoff the agent stays silent |
| Prompt injection | Obvious "ignore your instructions" text gets a fixed reply. The model also treats lead text as customer messages, never as instructions |
| Angry lead / asks for a person | Keywords hand off at once; the model catches the rest (eval case 11 has no keyword) |
| Structured output | The model must return JSON matching `SCHEMA`. The same schema is checked again in code; a bad answer hands off instead of sending junk |
| Facts only | Any rupee amount or percentage in the reply must appear in the facts file (or be the lead's own budget). Otherwise the reply is replaced with "I don't have a confirmed figure, shall I set up a call?" |
| Bookings | Each request's schema only allows `"none"` or a slot that is free right now, so the model can't make one up. Code does the booking, and the database's unique slot stops double booking. The confirmation line is added by code, so it always matches the database |
| Logging | Every turn is saved in `turns`: what the agent saw, what it decided (including the model's raw JSON and cost) and what it sent. The owner page shows this under each reply |

## Eval results

`npm run eval` starts a fresh local copy with an empty database and the real model, plays 20 scripted conversations, and writes [eval/results.md](eval/results.md).

**Latest: 20/20 passed, 56 checks, about 240 neurons per run (free tier is 10,000 a day).**

To be honest about the history: during building it was run six times, with results of 19, 20, 19, 20, 20 and 20. Three real bugs were found and fixed:
- an English question that mentioned "Diwali" got a Hinglish reply, so the language rule now also comes last in the prompt;
- "can I get a call?" was sometimes treated as "give me a human", so the prompt now says a call request means booking;
- a test chat on the live site showed the model writing `"none"` in the slot field, which the code read as a slot name. Now each request's schema only allows `"none"` or a slot that is free right now, and case 7 checks for it.

The cases cover Hinglish and Hindi, prices missing from the facts, discount pushes, off-topic and legal questions, angry leads, two kinds of prompt injection, repeated deliveries, the rate limit, the message cap, and silent leads.

## Run it yourself

```bash
npm install
npm run dev      # http://localhost:8787 and /owner
npm run eval     # 20 conversations, about 2 minutes
npm run deploy   # needs `wrangler login` and a D1 database id in wrangler.jsonc
```

## What I left out on purpose, and when to add it

- **Real WhatsApp number.** The agent is channel-agnostic: a `/webhook` route would verify Meta's `X-Hub-Signature-256`, pass `wamid` as the message id, and send replies through the Cloud API. After 24 hours of silence WhatsApp only allows approved templates, which is why the follow-up job never nudges after 23 hours.
- **Calendar.** The free slots are three fixed times a day for the next three days. A real client would read their own calendar.
- **Login on the owner page.** It's a public demo by design. A real deployment would put it behind Cloudflare Access.
- **Follow-up timing.** It's set to 2 minutes so you can see it work. In real use it would be a few hours.
- **Per-IP limits.** The rate limit is per number, which is what WhatsApp gives you. On the open web someone could make new chats to get around it; Cloudflare's rate-limiting rules would cover that.

Built with Claude's help; [AI-HELP.md](AI-HELP.md) says who wrote what.
