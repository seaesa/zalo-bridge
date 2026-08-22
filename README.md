# zola-bridge

NestJS bridge service that listens to **one** Zalo personal-account sender via [zca-js](https://github.com/RFS-ADRENO/zca-js), aggregates their messages with a sliding window, and relays a digest to Telegram with **Confirm / Cancel** inline buttons. On confirmation, Google Gemini classifies the request (`NEW_PROJECT` / `MODIFY_EXISTING` / `CLONE_REPO`) and builds two prompts — one for **hermes** (local machine-prep agent: create folder, git init, clone repo…) and one for **opencode** (the coding agent) — then delivers both back to the same Telegram chat.

> Scope ends at Telegram delivery: nothing is auto-executed.

## Requirements

| Requirement | Notes |
|---|---|
| Node.js ≥ 20 | runtime + dev loop |
| PostgreSQL reachable | template boot requirement — used only by the example `passenger` module and the `/health` DB ping; the relay feature itself keeps all state in memory |
| Docker (optional) | for the bundled Postgres dev container or image-based deploy |

## Local setup

```bash
cp .env.example .env
```

Fill in `.env`:

- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — bot token from [@BotFather](https://t.me/BotFather) and your chat id.
- `GEMINI_API_KEY` — from [AI Studio](https://aistudio.google.com/apikey). The free tier covers Flash-family models only; the default `gemini-2.5-flash` is fine for this workload (one call per confirmed batch). If you ever hit 429s, set `GEMINI_MODEL=gemini-2.5-flash-lite` (larger free quota).
- `DATABASE_URL` — any reachable Postgres (see `docker-compose.yml`).
- Leave `ZALO_ALLOWED_THREAD_ID=` **empty on first run** — discovery mode logs every incoming user thread so you can pick yours.

Install dependencies and prepare the database:

```bash
npm install
npx prisma migrate dev
```

### Zalo login

The service needs Zalo personal-account credentials (cookie/imei/userAgent — as sensitive as passwords):

1. Open [chat.zalo.me](https://chat.zalo.me) in a browser.
2. Export cookies with J2TEAM Cookies / Cookie-Editor → save as JSON array.
3. In DevTools console grab:
   - IMEI: `localStorage.getItem('z_uuid')` (or `sh_z_uuid`)
   - User agent: `navigator.userAgent`
4. Run the login helper (validates against Zalo before writing anything):

```bash
npm run zalo-login -- ./cookie-export.json "<imei>" "<user-agent>"
```

Credentials are written to `credentials/zalo.json` (mode 0600, gitignored). Delete the cookie export afterwards and **close the Zalo Web tab** — opening Zalo Web in a browser stops our listener (only one web listener per account).

### Discovery → first relay

```bash
npm run dev
```

Send one text message from the target account on Zalo. The log prints:

```
[discovery] threadId=<ID> content="..."
```

Copy `<ID>` into `.env` as `ZALO_ALLOWED_THREAD_ID` and restart. From now on only that thread is relayed.

### What happens next

Messages from the allowed sender accumulate in a window that flushes after ~15 s of silence (`WINDOW_QUIET_MS`), 20 messages (`WINDOW_MAX_MESSAGES`), or 5 minutes (`WINDOW_MAX_WAIT_MS`). The digest lands in Telegram with ✅ Confirm / ❌ Cancel buttons. Confirming triggers Gemini and replies with two messages: `🤖 HERMES PROMPT` and `💻 OPENCODE PROMPT`. Cancelling or letting the session expire (`TELEGRAM_CONFIRM_TTL_MS`, default 10 min) finalizes the original message instead.

## Environment variables

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `API_PORT` | yes | — | HTTP port |
| `API_PREFIX` | yes | — | route prefix |
| `SWAGGER_ENABLE` | yes | — | `1` enables Swagger docs at `/docs`; set `0` in production |
| `JWT_SECRET`, `JWT_ISSUER` | yes | — | template guards (unused by relay flow) |
| `HEALTH_TOKEN` | yes | — | bearer token for `GET /health` |
| `PASSENGERS_ALLOWED` | yes | — | toggles example passenger endpoints |
| `DATABASE_URL` | yes | — | Postgres DSN |
| `TELEGRAM_BOT_TOKEN` | yes | — | relay notification bot |
| `TELEGRAM_CHAT_ID` | yes | — | destination chat |
| `ZALO_CREDENTIALS_PATH` | yes | — | path written by `npm run zalo-login` |
| `WINDOW_QUIET_MS` | yes | — | silence period before flushing a batch |
| `WINDOW_MAX_MESSAGES` | yes | — | hard cap per batch |
| `WINDOW_MAX_WAIT_MS` | yes | — | absolute max wait per batch (≥ quiet ms) |
| `TELEGRAM_CONFIRM_TTL_MS` | no | 600000 | confirm-button lifetime |
| `GEMINI_API_KEY` | yes | — | Gemini prompt builder |
| `GEMINI_MODEL` | no | gemini-2.5-flash | model override |
| `ZALO_ALLOWED_THREAD_ID` | no | — | empty = discovery mode |

## Deploy

Configuration is environment-only (12-factor); build output runs directly on Node:

```bash
npm ci
npx prisma generate && npm run build
npx prisma migrate deploy
node dist/server.js
```

With the provided multi-stage `Dockerfile` (entrypoint verified: `dist/server.js`):

```bash
docker build -t zola-bridge .
docker run --rm \
  --env-file .env \
  -p 3000:3000 \
  -v "$(pwd)/credentials:/home/node/credentials:ro" \
  zola-bridge
```

Operational notes:

- Mount `credentials/` read-only at runtime — never bake it into an image.
- Apply schema changes with `prisma migrate deploy`; migrations are not run inside the container.
- In-memory state: restarting drops open windows and pending confirmation sessions.
- One web listener per Zalo account: keep chat.zalo.me closed while the service runs.
- Postgres must stay reachable until the example passenger module is removed.

## Health check

```bash
curl -H "Authorization: Bearer $HEALTH_TOKEN" http://localhost:3000/api/v1/health
```

## NPM commands

| Command | Purpose |
|---|---|
| `npm run dev` | nodemon + ts-node dev loop with `.env` |
| `npm run build` | clean + compile to `dist/` |
| `npm run lint` | ESLint over `src/**/*.ts` |
| `npm run zalo-login -- <cookie.json> <imei> <ua>` | write validated Zalo credentials |
