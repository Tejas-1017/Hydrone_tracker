# Project Tracker

Role-based project tracking app. The phase plan is in `build.md`.

## Requirements

- Node.js 22+
- MongoDB (local or Atlas) to run the server. Tests need none: they use
  `mongodb-memory-server`, which downloads a MongoDB binary on first run.

## Setup

```sh
npm install
cp server/.env.example server/.env   # then edit values
```

## Run (two terminals)

```sh
npm run dev:server   # http://localhost:4000/api/health
npm run dev:client   # http://localhost:5173 (proxies /api to the server)
```

## Checks

```sh
npm test
npm run lint
npm run format:check
```
