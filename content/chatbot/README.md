# Chatbot knowledge base

The "Ask Illumine" assistant (`components/chat/ChatWidget.tsx` → `app/api/chat/route.ts`) answers
**only** from two sources. If something isn't in either, the bot says it doesn't know and points
people to the organisers.

1. **Website data** (authoritative): built automatically from `data/*.ts` (events, committee,
   venue and contact, history, magazines, goodwill messages) by `lib/chatbot/siteKnowledge.ts`.
   Edit the site's data and the bot follows on the next deploy, so it never contradicts the pages.
2. **Notes**: the markdown files in this folder, for things the site doesn't cover (registration
   details, FAQs, policies). If a note disagrees with the website data, the website data wins.

## How it works

- Both sources are sent in full with every question (no search step). Groq's free plan counts
  every prompt token against 8,000 tokens/minute per model, so keep notes short: the prompt is
  about 2K tokens today, which allows roughly 3–4 questions a minute per model.
- Two models answer: `openai/gpt-oss-120b` first, with `openai/gpt-oss-20b` taking over whenever the first
  is rate-limited or failing (`lib/chatbot/orchestrator.ts`). Needs `GROQ_API_KEY` in `.env.local` and in the Netlify dashboard.
- The grounding rules are in `lib/chatbot/prompt.ts`.
- Visitors are rate-limited to 6 questions a minute and 40 a day (`lib/chatbot/rate-limit.ts`). Groq's free
  plan limits are per account and shared by all visitors; check them on the
  Limits page in the Groq console.

## Adding a document

```markdown
---
title: Travel and Accommodation
description: Getting to campus, and where to stay.
---

# Travel and Accommodation

...
```

- `title` becomes the section heading the model sees.
- `type: index` or `retrieval: false` leaves a file out (use it for a table of contents).
- Relative links like `[Schedule](./schedule.md)` are reduced to their text; `https://` links are
  kept and become clickable in the chat.
- Write exact facts (dates, fees, venues) only once they're confirmed: the bot will repeat them
  confidently.

## Checking answers

After changing a document or the prompt, run the eval against a running dev server:

```bash
npm run dev
node scripts/chatbot-eval.mts
```

Each case uses one Groq request. Add a case to `scripts/chatbot-eval.mts` for each new document,
especially for things the document does **not** say.
