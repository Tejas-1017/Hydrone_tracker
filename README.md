# Project Tracker

Role-based project tracking: sign-off with locking, weekly meetings, check-ins,
LLM progress reports and locked minutes. The phase plan is in `build.md`.

**Just want to see it?** Run `npm install`, then `npm run demo`, and follow
[DEMO.md](DEMO.md). It also lists the decisions to confirm and what is needed
before real use.

To connect WhatsApp (OpenWA), email and Zoom, see
[SETUP-INTEGRATIONS.md](SETUP-INTEGRATIONS.md).

To put a demo online, see [DEPLOY.md](DEPLOY.md). The app has two sections,
`/boss` and `/employee`, each with its own sign-in.

## Requirements

- Node.js 22+
- MongoDB (local or Atlas) for a real run. The demo and tests use
  `mongodb-memory-server`, which downloads a MongoDB binary on first use.

## Setup

```sh
npm install
cp server/.env.example server/.env
```

In `server/.env`, set `MONGODB_URI` and a `JWT_SECRET` of 32+ random
characters. `LLM_API_KEY` enables reports. Without `SMTP_HOST`, reminder emails
are only logged. Never commit `.env`.

Create the first admin (set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your shell):

```sh
npm run seed -w server
```

## Run (two terminals)

```sh
npm run dev:server   # http://localhost:4000/api/health
npm run dev:client   # Next.js on http://localhost:5173 (passes /api to the server)
```

Scheduled jobs run inside the server at startup and every 15 minutes. They are
safe to re-run: activation repair, missed meetings, reminders and draft reports.

## Checks

```sh
npm test
npm run lint
npm run format:check
npm run build -w client
```

## Front end

Next.js (App Router, JavaScript) with shadcn/ui components in
`client/components/ui`. Add more with `npx shadcn@latest add <name>` from
`client/`. This replaced the React and Vite front end named in `build.md`.

## Design notes

- All authorization is in the backend: `requireAuth`, `requireGlobalRole` and
  `requireProjectRole`. Extra ownership rules (own check-in, scribe, assignee)
  are checked in the route.
- No database transactions, so a standalone MongoDB works. State changes that
  depend on other records use one guarded atomic update: the last signature,
  minutes submission, report publishing, report claims (plus a unique index)
  and a per-project lock for content and member changes.
- Follow-up work after locking can be repeated; the `reconcile` job repairs an
  interrupted run. An amendment interrupted midway leaves the project unsigned,
  but its member list may need checking and amending again.
- Audit entries are best-effort: a logging failure does not undo the action.
- The LLM provider is isolated in `server/src/services/llmClient.js`. The key
  stays on the server. Replies are validated with zod, with at most two retries.
- Tests run Jest with `--experimental-vm-modules` because the MongoDB driver
  uses a dynamic import.
