# AGENTS.md — zola-bridge

Behavioral rules for AI coding agents working in this repository.
Merged from [andrej-karpathy-skills CLAUDE.md](https://github.com/multica-ai/andrej-karpathy-skills/blob/main/CLAUDE.md) + project-specific conventions.

---

## 0. What This Project Is

**zola-bridge** — a NestJS bridge service that listens to Zalo personal-account messages (via `zca-js`) and relays aggregated message batches to Telegram with an interactive confirmation flow.

Stack (do not change without explicit request):

| Layer | Technology |
|---|---|
| Runtime | Node.js ≥ 20, TypeScript 5.x (`target: ES2022`, `commonjs`) |
| Framework | NestJS 10 + **Fastify** adapter (not Express) |
| ORM | Prisma 5 + PostgreSQL |
| Validation | Joi (via custom `JoiValidationPipe`) |
| Logging | Winston (via `LoggerService` from common module) |
| Docs | Swagger (`@nestjs/swagger`), toggle by `SWAGGER_ENABLE` |
| Zalo | `zca-js` v2.x |
| Dev loop | nodemon + ts-node (`index.js` entry), env via `env-cmd` |

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

- State assumptions explicitly before implementing. If uncertain, ask first.
- If multiple interpretations exist, present them — never pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- Before touching code you haven't read: read it. Never speculate about unread code.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code; no "flexibility"/configurability nobody requested.
- No error handling for impossible scenarios.
- If you write 200 lines that could be 50, rewrite it.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

- Every changed line must trace directly to the user's request.
- Don't refactor, reformat, or "improve" adjacent code that isn't broken.
- Match existing style even if you'd do it differently.
- Remove only orphans YOUR change created (unused imports/vars/functions).
- Mention pre-existing dead code — don't delete it unasked.

## 4. Goal-Driven Execution

- Transform tasks into verifiable goals with concrete success criteria.
- Verification order per task: `npm run lint` → `npm run build` → manual runtime check if behavior changed.
- **This project has NO unit tests by decision.** Never create `.spec.ts` / `.test.ts` files, jest config, or test scripts. Verify through compilation, lint, and real execution instead. If asked to add tests, flag this rule and confirm.

## 5. Configuration & Secrets

- **All sensitive values live in environment variables.** Never hardcode API keys, tokens, cookies, phone numbers, DB URLs, JWT secrets in source.
- `.env` is gitignored — never commit it, never log its contents.
- New config keys: add to `.env.example` with a safe placeholder value, document one-line meaning above it.
- Read config through the central config model (`src/modules/common/model/config.ts` loaded by `config.provider.ts`), not scattered `process.env.X` calls in business code.
- Zalo credentials (cookie/imei/userAgent from `zca-js` login) are as sensitive as passwords — store outside git (e.g. gitignored JSON file or DB), rotate on leak.
- Prisma migrations are part of history: never edit applied migrations; always create new ones via `npx prisma migrate dev --name <change>`.

## 6. Coding Conventions (enforced by ESLint — do not fight the linter)

- **No `any`.** No non-null assertions (`!`). No type suppression comments (`@ts-ignore`, `as unknown as X` chains).
- Explicit member accessibility: `public`/`private`/`protected` on every class member.
- Prefer `readonly` for constructor-injected dependencies and immutable fields.
- Member ordering inside classes: fields → constructor → public methods → private methods (`member-ordering: error`).
- Functions returning promises are `async` (`promise-function-async`). Avoid `return await`.
- Arrow functions over function expressions; `prefer-template` for string building; `===` only (`eqeqeq`).
- Single quotes; semicolons required at statement ends; max line length 180.
- One class per file (`max-classes-per-file: 1`).
- Imports ordered: external packages → parent (`..`) → sibling (`./`) → index, alphabetized (`import/order: error`).
- **No default exports** (`import/no-default-export`) — use named exports; barrels (`index.ts`) re-export module surface.
- No `console.*` — use the injected Winston `LoggerService`.
- Naming: files `kebab-case.ts`; classes PascalCase matching filename; constants UPPER_SNAKE_CASE; variables/functions camelCase.

## 7. Project Structure

Follow the existing module pattern exactly (see `src/modules/passenger/` as living example):

```text
src/
├── server.ts                  # bootstrap: NestFactory + Fastify, swagger, global interceptor
├── modules/
│   ├── app.module.ts          # root module: imports CommonModule + feature modules
│   ├── tokens.ts              # DI injection tokens (never use class refs as tokens for providers)
│   ├── common/                # cross-cutting: config, logger, prisma, guards, pipes, interceptors
│   │   ├── controller/        # e.g. health.controller.ts
│   │   ├── flow/              # pipes + interceptors that alter request/response flow
│   │   ├── model/             # shared models/config shapes
│   │   ├── provider/          # long-lived services (logger, prisma client)
│   │   └── security/          # guards (guest/restricted/health) + security utils
│   └── <feature>/             # ONE directory per bounded feature (zalo/, telegram/, relay/)
│       ├── controller/        # HTTP layer only — thin, delegates to service
│       ├── flow/              # feature-scoped validation pipes/interceptors
│       ├── model/             # *.input.ts (request shape), *.data.ts (response shape)
│       ├── service/           # business logic
│       └── <feature>.module.ts
```

- New feature ⇒ new directory under `src/modules/`, wired into `app.module.ts`, exported via barrel `index.ts` per subfolder.
- `model/*.input.ts` validated with a Joi pipe in `flow/`; `*.data.ts` maps Prisma entities → response DTOs in constructor.
- Event-driven components (e.g. `zca-js` listeners, Telegram polling) belong behind a service in their feature module — started from bootstrap lifecycle (`OnModuleInit`/`OnApplicationBootstrap`), never at import time.
- Keep controllers free of business logic; keep services free of HTTP concerns.

## 8. Performance & Runtime Rules

- Never block the event loop: no sync fs calls (`fs.readFileSync` etc.) in request/event paths.
- Batch DB writes when possible; avoid N+1 Prisma queries (use `include`/`select` deliberately).
- Timers/intervals must be cleaned up in `OnModuleDestroy` to survive graceful shutdown.
- External calls (Zalo, Telegram) need timeout + retry with backoff + structured logging of failures; never let one failed upstream call crash the process.
- Rate-limit awareness: `zca-js` simulates a browser session against Zalo — space out sends, serialize writes per account, treat listener disconnection as normal recovery case.