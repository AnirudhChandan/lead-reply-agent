# Who wrote what

I built this demo with Claude (Anthropic's AI coding assistant), and I want to be upfront about it: Claude wrote the code. I wrote the brief, made the product decisions, approve every deploy and message, and I go through every part so I can explain each design choice.

| Part | File(s) | Written by Claude? | My part | I've reviewed it |
|---|---|---|---|---|
| Brief and rules | my private notes (not in this repo) | No | Wrote them: what the demo does, ₹0 to run, official WhatsApp API only, no login, the finish line | yes |
| Model | `src/agent.js` (`MODEL`) | Yes | Chose free Cloudflare Workers AI over a paid API. Claude then picked Gemma 4 by cost (about 14 neurons per reply, so ~700 free replies a day) | [ ] |
| Sample business facts | `src/facts.js` | Yes | Chose a made-up Dehradun real-estate project | [ ] |
| Database tables | `migrations/0001_init.sql` | Yes | | [ ] |
| Agent: guardrails, model call, schema check, booking, follow-up | `src/agent.js` | Yes | | [ ] |
| HTTP routes and cron | `src/worker.js` | Yes | | [ ] |
| Voice notes (mic button, Whisper transcription) | `public/index.html`, `src/agent.js` | Yes | Picked this upgrade: Indian leads send voice notes | [ ] |
| Talk-to-a-person inbox, handoff note, browser token guard | `src/agent.js`, `src/worker.js`, `public/owner.html`, `migrations/0002_voice_team_notes.sql` | Yes | Picked this upgrade so a handoff doesn't dead-end | [ ] |
| Owner numbers (reply time, booking rate, handoffs, cost per lead) | `src/worker.js`, `public/owner.html` | Yes | Picked this upgrade: it's the "is it worth it?" screen for a client | [ ] |
| Chat page, owner page, styles | `public/` | Yes | Chose chat page only, no real WhatsApp number for now | [ ] |
| Eval set (20 conversations, incl. 2 voice clips made with macOS text-to-speech) | `eval/run.mjs`, `eval/results.md`, `eval/audio/` | Yes | | [ ] |
| Deploy config | `wrangler.jsonc`, `package.json` | Yes | Approve each deploy | [ ] |
| README, recording script | `README.md`, `RECORDING.md` | Yes | Record the video myself | [ ] |
| Email to Kartik | Gmail draft | Yes, drafted | Edit and send it myself | [ ] |
