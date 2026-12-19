# Chatbot knowledge base

The "Ask Illumine" assistant (`components/chat/ChatWidget.tsx` → `app/api/chat/route.ts`) answers
**only** from the markdown files in this folder. If something isn't written here, the bot says it
doesn't know and points people to the organising committee. So adding a fact here is how you teach
it.

## How it works

- Every `*.md` file here (except this README) is sent to the model with every question. There's no
  search step: the whole set is small enough to send in full. Once it grows past ~15–20 files,
  add a search step to `lib/chatbot/knowledge.ts`.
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
