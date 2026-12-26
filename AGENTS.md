# AGENTS.md — Engineering Guidelines & SOP

Authoritative engineering rulebook for `fly-together`. Every contributor and AI agent MUST follow these rules without exception.

## 1. Project Context & Language Policy

- **Product**: **fly-together** — a zero-login, zero-cost shared flight deal tracker built natively inside **LINE** for friends planning trips abroad together.
- **Collaboration Stance**:
  - Treat the user as **Product Owner**: handle technical execution end-to-end, explain trade-offs without jargon, and pause for decisions at product-altering crossroads.
  - Push back on over-engineering or scope creep that threatens zero-cost sustainability, operational simplicity, or mobile UX speed.
- **Language Policy**:
  - Communicate with the user in **Taiwan Traditional Chinese (`zh-TW`, 台灣繁體中文)** using natural Taiwan terminology (e.g., `航班`, `來回含稅`, `圖文選單`, `價格門檻`, `試算表`).
  - Write all technical documentation ([`AGENTS.md`](./AGENTS.md), [`README.md`](./README.md), [`ROADMAP.md`](./ROADMAP.md), [`docs/v*-spec.md`](./docs/v1-spec.md)), code, identifiers, comments/JSDoc, commit messages, and PR descriptions in **English**.
  - Write all end-user UI strings (LINE Rich Menu, Flex Messages, `docs/index.html`, `apps-script/Code.gs` responses, `src/utils/airports.ts` names) in **Taiwan Traditional Chinese (`zh-TW`)**.

## 2. Documentation Rules (Single Source of Truth)

- **Pre-Implementation Check**: Consult [`ROADMAP.md`](./ROADMAP.md) and active [`docs/v*-spec.md`](./docs/v1-spec.md) files before changing behavior or architecture (when specs overlap, the latest effective spec wins).
- **Conditional Sync by Change Scope** (pure bug fixes and internal refactors that do not alter specified behavior require **no** doc changes):
  - User-visible behavior, domain rules, or acceptance criteria changed → update the latest active `docs/v*-spec.md` (or create `docs/vX.Y-spec.md` for a new milestone).
  - Version milestones added/adjusted or major capability completed → update [`ROADMAP.md`](./ROADMAP.md).
  - Module structure, dependency boundaries, or core ports/adapters changed → update Section 4 of `AGENTS.md` (single source of truth; NEVER create a parallel `docs/ARCHITECTURE.md`).
  - Local build setup, common commands, or high-level highlights changed → update [`README.md`](./README.md).

## 3. Tech Stack

- **Monitor Runtime**: Node.js 24 (CI), TypeScript 6 (`ES2022`, ESM `"NodeNext"`, `strict`), `tsx` 4, `axios` 1, `dotenv` 17, `pnpm` 11 (`pnpm@11.9.0`, `--frozen-lockfile` in CI).
- **Settings WebView**: Zero-build single-file Vanilla HTML/CSS/JS (`docs/index.html`) hosted on **GitHub Pages**, opened from the LINE Rich Menu.
- **Control Plane & Scheduler**: **Google Apps Script** V8 (`apps-script/Code.gs`, `Asia/Taipei`, deployed via `@google/clasp` 3), Google Sheets (`fly-together-routes`), `CacheService` (5-min TTL), `LockService`, and 4×/day `workflow_dispatch` triggers.
- **External Integrations**: **SerpApi** (`google_flights`), Google Flights Protobuf `tfs`/`tfu` URL encoder (`src/utils/tfs-gen.ts`), **LINE Messaging API** (Broadcast/Push, Flex Message, Rich Menu via `scripts/setup-richmenu.ts`).
- **Quality Tooling**: TypeScript (`tsc --noEmit`), **Biome** 2 (`@biomejs/biome`), **Vitest** 3 + `@vitest/coverage-v8` (`100%` per-file coverage), `.githooks/pre-commit`.

## 4. Architecture & Hard Rules

```text
State & Trigger Flow:
LINE Rich Menu -> docs/index.html (GitHub Pages) -> apps-script/Code.gs (Sheet + CacheService + LockService)
                                                      └─ 4x/day workflow_dispatch -> .github/workflows/cron.yml -> dist/main.js

Module Dependency Direction (src/):
main.ts ──> config.ts ──> types.ts, utils/airports.ts (pure), utils/http.ts
  ├──> services/serpapi.ts ──> types.ts, utils/http.ts, utils/tfs-gen.ts (pure)
  ├──> services/flex-builder.ts (pure presenter, zero imports/I/O)
  ├──> services/linemessaging.ts ──> utils/http.ts
  └──> utils/http.ts (retry + secret-safe error formatting)
```

1. **Domain & Quota Lock** (full spec in [`docs/v1-spec.md`](./docs/v1-spec.md)):
   - Unless instructed by the Product Owner, NEVER break the `248/250` monthly SerpApi budget (`MAX_ROUTES = 2` × `4` runs/day × `31` days) or add user auth / paid servers.
   - NEVER relax `TPE`/`TSA` direct 5-traditional-airline (`CI, BR, JX, JL, NH`) or separate-ticket filters, or send notifications when zero flights match.
2. **Canonical Frontend & Cross-Boundary Sync**:
   - `docs/index.html` is the sole active Settings UI (`apps-script/form.html` is legacy fallback only — add no features there).
   - Keep route constraints aligned across `src/`, `docs/index.html`, and `apps-script/Code.gs`, and preserve Tiffany Blue (`#0ABAB5` / `#08918D` / `#EDF9F8`) + 360px LINE WebView ergonomics (`font-size >= 16px` overlays, `tabular-nums`).
3. **Fail-Loud Config & Per-Route Error Isolation**:
   - When `ROUTES_API_URL` is set, fail loudly after retries — NEVER silently fall back to local `config/routes.json` (used only when `ROUTES_API_URL` is unset).
   - In `src/main.ts`, isolate each route search in `try/catch` so one failure never blocks other routes or valid alerts, then throw a consolidated error after summary logging.
4. **Quota-Safe SerpApi & Idempotent LINE Delivery**:
   - NEVER retry `HTTP 429` on SerpApi (`retryOn429: false`); always send `stops: '1'` and `include_airlines`, merge `best_flights` + `other_flights`, verify every segment, and reject separate tickets.
   - Reuse one `X-Line-Retry-Key` (`randomUUID()`) per logical LINE send across retries, treat `HTTP 409` on `attempt > 1` as success, and route via `push` when `LINE_USER_ID` is set or `broadcast` when empty.
5. **Pure Core & GAS Concurrency/Cache**:
   - Keep `flex-builder.ts`, `airports.ts`, and `tfs-gen.ts` 100% pure (zero I/O, clock, or `process.env`); verify any `tfs-gen.ts` edit against live Google Flights URLs.
   - Wrap all GAS Sheet mutations (`submitRoute`, `updateRoute`, `deleteRoute`) in `LockService.getScriptLock()` (`try/finally`) + `clearRoutesCache_()`, and pre-warm cache in `triggerFlightMonitor()`.

## 5. Quality Gates & Engineering SOP

- **Static Analysis**:
  - `pnpm typecheck` (`tsc --noEmit` strict checks), explicit `.js` extensions on relative ESM imports, and `node:` prefix on Node.js built-ins.
  - `pnpm lint` (`biome check --error-on-warnings`, zero warnings/errors); never add `biome-ignore`, `@ts-ignore`, or `@ts-expect-error` without an inline justification comment.
- **Testing & Coverage**:
  - `pnpm test:coverage` enforces **100% Statements, Branches, Functions, and Lines** (`perFile: true`) across `src/**/*.ts` (excluding `src/types.ts`).
  - Always add behavior-driven unit tests in `tests/` for edge cases; never game coverage with `/* v8 ignore */` (sole exception: CLI direct-run guard in `src/main.ts`). `scripts/` and `apps-script/` are exempt from V8 coverage.
- **Git, Pre-Commit Hook & CI/CD**:
  - Trunk-based development on `main` via short-lived branches (`feat|fix|chore|refactor|docs/<slug>`) and **Conventional Commits**.
  - Versioned `.githooks/pre-commit` (installed via `prepare` on `pnpm install`) runs `pnpm typecheck && pnpm lint && pnpm test:coverage`; `--no-verify` is **FORBIDDEN**.
  - PR CI (`.github/workflows/ci.yml`): `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm lint` → `pnpm test:coverage` → `pnpm build`.
  - `main` Automation: `pages.yml` (`docs/**` → GitHub Pages), `apps-script.yml` (`apps-script/**` → `@google/clasp` in-place deploy), `richmenu.yml` (Rich Menu sync), and `cron.yml` (GAS-dispatched flight monitor).

## 6. Security & Privacy Hard Rules

- **Public Repository (`dwyanelin/fly-together`)**:
  - NEVER commit `.env`, API keys/tokens (`SERPAPI_KEY`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_USER_ID`, `GITHUB_TOKEN`), or clasp/GAS secrets (`.clasp.json`, `.clasprc.json`, `CLASP_CREDENTIALS`, `GAS_SCRIPT_ID`, `GAS_DEPLOYMENT_ID`, private `SHEET_ID`).
  - NEVER commit cloud/GCP Billing Account IDs, credit card or payment details, or personal/private identifiers.
- **Secret-Safe Error Logging**:
  - NEVER log raw Axios error objects in `src/` (which serialize `config`/`request` and leak `api_key` or GAS redirect tokens into public Actions logs); always format errors via `formatErrorSummary(error)` (`src/utils/http.ts`).
- **Public GAS `/exec` Hardening**:
  - Treat every `doGet`/`doPost` payload to the anonymous Web App as untrusted — enforce server-side `validate_()`, `MAX_ROUTES = 2` bounding, and `LockService` locking, and never expose secrets or PII in responses.
