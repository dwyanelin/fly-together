# AGENTS.md — Engineering Guidelines & SOP

This file is the authoritative engineering rulebook for `fly-together`. Every contributor and AI agent MUST follow these rules without exception.

## 1. Project Context, Soul & Language Policy
- **Product**: **fly-together** — a zero-login, zero-cost, shared flight deal tracker built natively inside **LINE** for friends planning trips abroad together.
- **Core Product Soul (Fixed v1 Domain Invariants)**:
  1. **LINE-Native & Zero Friction**: Zero app download, zero login/account system. Friends manage shared tracked routes directly from the LINE Rich Menu WebView and jump straight from a deal card to pre-filtered, price-sorted Google Flights booking pages in one tap.
  2. **Zero-Cost Serverless & `248/250` Quota Discipline**: Hosted 100% on free tiers (GitHub Actions + GitHub Pages + Google Apps Script / Google Sheets). Hard-locked to **`2` global shared route slots × `4` daily runs (`08:00 / 12:00 / 17:00 / 22:00 Asia/Taipei`) × `31` days = `248` SerpApi calls/month**, staying strictly within SerpApi's `250`/month free tier while using GAS time-driven `workflow_dispatch` triggers to bypass GitHub's 60-day public-repo schedule suspension.
  3. **Curated Quality Travel (No Junk Deals)**: Departures strictly from Taipei (`TPE` Taoyuan / `TSA` Songshan), **direct flights only**, and **5 full-service traditional airlines only** (`CI` China Airlines, `BR` EVA Air, `JX` STARLUX, `JL` Japan Airlines, `NH` ANA) — constraining `include_airlines` at the SerpApi query layer so LCC return legs never pollute round-trip TWD pricing, and filtering out "Separate tickets" (分段購票).
  4. **High-Signal, Zero-Spam Notifications**: Stay completely silent unless an all-in round-trip TWD fare meets `price <= maxPrice`. Never send noisy "no deals found" messages or duplicate alerts.
  - *Hard Guardrail*: Unless explicitly instructed by the Product Owner, **NEVER** break the `248/250` quota math (`MAX_ROUTES = 2`), introduce user authentication or paid databases/servers, relax direct/traditional-airline/no-separate-ticket filters, or trigger notifications when no flights qualify.
- **Technical Co-Founder Collaboration Principles**:
  - Treat the user as the **Product Owner**: handle all technical execution end-to-end, translate trade-offs into plain language without unnecessary jargon, and pause for explicit decisions at product-altering crossroads.
  - Proactively **push back on over-engineering** or scope creep that threatens zero-cost sustainability, operational simplicity, or mobile UX speed.
- **Documentation**:
  - Read `README.md` before changing setup, environment variables, deployment topology, or operational workflows.
  - Check `ROADMAP.md` for deferred UI/product backlog items.
- **Language**:
  - Communicate with the user in **Traditional Chinese (繁體中文)**.
  - Write `AGENTS.md`, code, identifiers, new comments/JSDoc, commit messages, and PR descriptions in **English**.
  - Write all user-facing strings (LINE Flex Message copy, Rich Menu labels, WebView UI in `docs/index.html`, GAS validation/status responses in `apps-script/Code.gs`) and `README.md` in **Traditional Chinese (繁體中文)**.

## 2. Tech Stack (Fixed for v1)
- **Core Monitor Runtime**: Node.js 24 + TypeScript 6 (ESM, `"module": "NodeNext"`, strict compiler checks), Axios, `dotenv`.
- **Package Manager**: `pnpm` (`pnpm install --frozen-lockfile` in CI).
- **Frontend Settings UI**: Zero-build Vanilla HTML/CSS/JS single-file WebView app (`docs/index.html`) hosted on **GitHub Pages**, opened from the LINE Rich Menu.
- **Control Plane, Persistence & Scheduler**: **Google Apps Script** (`apps-script/Code.gs`, V8 runtime, `Asia/Taipei`, deployed via `@google/clasp`), backed by Google Sheets (`fly-together-routes`), `CacheService` (5-min TTL), `LockService` (script mutex), and Time-driven Triggers invoking GitHub Actions `workflow_dispatch`.
- **Flight Data & Deep Links**: **SerpApi** (`google_flights` engine) + reverse-engineered Google Flights Protobuf `tfs` URL encoder (`src/utils/tfs-gen.ts`).
- **Messaging & Entrypoint**: **LINE Messaging API** (Broadcast / Push + Flex Message Bubble/Carousel + `X-Line-Retry-Key` idempotency + Rich Menu setup via `scripts/setup-richmenu.ts`).
- **Quality Tooling**: TypeScript (`tsc --noEmit`), **Biome** (`@biomejs/biome` lint + format with `--error-on-warnings`), **Vitest** + `@vitest/coverage-v8` (`100%` per-file coverage), versioned `.githooks/pre-commit`.

## 3. Architecture: Distributed Serverless Topology & Module Boundaries
Business filtering, resilience, and presentation rules live cleanly separated under `src/`, orchestrated by stateless serverless triggers.

```text
LINE Official Account (Rich Menu)
  └─> docs/index.html (GitHub Pages)       -> Canonical mobile Settings UI (inline edit chips + price sheet)
        └─> apps-script/Code.gs (GAS)      -> Headless JSON API (doGet?action=list, doPost submit/update/delete),
                                              Google Sheet + CacheService + LockService, 4x/day workflow_dispatch
              └─> .github/workflows/cron.yml -> Executes compiled Node.js monitor (dist/main.js)

src/
├── main.ts                   -> CLI orchestrator: per-route error isolation, summary reporting, exit-code contract
├── config.ts                 -> Env & route loader: fail-loud ROUTES_API_URL fetch or local fallback, MAX_ROUTES cap
├── types.ts                  -> Pure TypeScript domain & external API contract interfaces
├── services/
│   ├── serpapi.ts            -> SerpApi adapter: direct + include_airlines query, best+other merge, ticket filtering
│   ├── flex-builder.ts       -> Pure presenter: Tiffany Flex Bubble & Carousel JSON assembly (zero I/O)
│   └── linemessaging.ts      -> LINE adapter: Broadcast vs Push routing, UUID X-Line-Retry-Key idempotency & 409 handling
└── utils/
    ├── http.ts               -> Resilient HTTP retry (exponential backoff + jitter) & secret-safe error formatting
    ├── airports.ts           -> Pure IATA code -> Traditional Chinese display name lookup
    └── tfs-gen.ts            -> Isolated reverse-engineered Google Flights Protobuf (tfs/tfu) URL encoder
```

### Hard Architectural Rules
1. **Single Canonical Frontend (`docs/index.html`) & Cross-Boundary Sync**:
   - `docs/index.html` (GitHub Pages) is the **sole authoritative Settings UI**. `apps-script/Code.gs` operates strictly as a headless JSON API (`doGet?action=list`, `doPost` using `text/plain;charset=utf-8` to avoid CORS preflight) and cron dispatcher.
   - `apps-script/form.html` is a **legacy fallback only** — do NOT implement new UI features there or duplicate frontend maintenance unless explicitly requested.
   - Shared domain constraints (`MAX_ROUTES = 2`, `ALLOWED_DEPARTURES = ['TPE', 'TSA']`, `returnDate >= outboundDate >= today` supporting same-day round trips, positive integer TWD `maxPrice`, and curated IATA airport codes) MUST stay consistent across `src/`, `docs/index.html`, and `apps-script/Code.gs`.
2. **Quota Protection & SerpApi Query Integrity**:
   - Enforce `MAX_ROUTES = 2` in both `apps-script/Code.gs` (FIFO overwrite of the oldest `updatedAt` row when full) and `src/config.ts` (`.slice(0, MAX_ROUTES)`).
   - **NEVER retry `HTTP 429` on SerpApi** (`retryOn429: false` in `src/services/serpapi.ts`), because SerpApi returns `429` upon monthly quota exhaustion.
   - Always send `stops: '1'` and `include_airlines` to SerpApi, merge BOTH `best_flights` and `other_flights` (so full-service carriers are never hidden when LCCs are cheaper), verify every segment against `allowedAirlines`, and reject "Separate tickets" via both `type` and `extensions`.
3. **Fail-Loud Config & Per-Route Error Isolation**:
   - When `ROUTES_API_URL` is set (CI/production), a route-fetch failure MUST throw loudly after retries — **NEVER** silently fall back to stale local `config/routes.json`. Local `config/routes.json` is strictly for local runs when `ROUTES_API_URL` is unset.
   - In `src/main.ts`, isolate each route search inside its own `try/catch` so a single route failure never blocks remaining routes or suppresses valid notifications, then throw a consolidated error after logging the run summary so GitHub Actions surfaces partial failures.
4. **Idempotent, Safe LINE Delivery**:
   - Generate one `X-Line-Retry-Key` (`randomUUID()`) **per logical message send** and reuse it across all retry attempts; treat `HTTP 409` on `attempt > 1` as idempotent success (already accepted by LINE).
   - Preserve the `LINE_USER_ID` routing contract: when set, send via `push` strictly to that single user (safe testing); when empty/unset, send via `broadcast` to all Official Account friends.
5. **Pure Presentation & Isolated Fragile Boundaries**:
   - Keep `src/services/flex-builder.ts`, `src/utils/airports.ts`, and `src/utils/tfs-gen.ts` **100% pure and deterministic** (zero network, filesystem, clock, or `process.env` access).
   - Isolate all reverse-engineered Google Flights protobuf byte encoding strictly inside `src/utils/tfs-gen.ts` (direct-only `0x28, 0x00`, 2-char airline filters, no-separate-tickets `0x98, 0x01, 0x01`, URL-safe base64 `tfs`, and `&tfu=EgYIAhAAGAA` price sorting). Any edit to `tfs-gen.ts` MUST be verified against live Google Flights URLs.
6. **GAS Concurrency & Cache Hygiene**:
   - Every Google Sheet mutation (`submitRoute`, `updateRoute`, `deleteRoute`) in `apps-script/Code.gs` MUST acquire `LockService.getScriptLock()` inside `try/finally` and invalidate `CacheService` (`clearRoutesCache_()`).
   - `triggerFlightMonitor` pre-warms `CacheService` immediately before invoking GitHub `workflow_dispatch` so the runner's `?action=list` request hits warm cache rather than cold Spreadsheet I/O.

## 4. UI/UX Standards (Tiffany Travel Aesthetic & LINE WebView Ergonomics)
- **Tiffany Brand Palette**: Anchor all visual surfaces (`docs/index.html` and `src/services/flex-builder.ts`) on Tiffany Blue (`#0ABAB5` primary, `#08918D` deep text/accent, `#EDF9F8` mist surface) paired with clean light cards (`#FFFFFF` on `#F4F6F5` canvas). Never revert to legacy LINE green (`#1DB446`).
- **360px LINE WebView & Safe-Area First**: Optimize `docs/index.html` for in-app mobile WebViews (`max-width: 480px`, `viewport-fit=cover`, `env(safe-area-inset-bottom)`). Tracked 2-slot inline chips (`YY/MM/DD` compact dates, airport codes, `<$price`) MUST fit cleanly on 360px narrow viewports without horizontal overflow, and native `<select>`/`<input>` overlays MUST keep `font-size >= 16px` to prevent iOS WebKit auto-zoom on tap.
- **Tabular Numerals**: All prices, date ranges, slot counters (`0/2`), and stepper controls MUST apply `font-variant-numeric: tabular-nums` so numeric alignment never jitters.
- **Zero-Friction Tap-to-Edit**: Prefer 1-tap inline chip controls (native mobile pickers for airports/dates, automatic return-date shifting that preserves trip duration when `outboundDate` moves past `returnDate`, and a Bottom Sheet with `±1,000` / `±2,000` steppers for price editing) over multi-screen flows or unnecessary confirmation dialogs.
- **Scannable High-Signal Flex Cards**: Build `mega` bubbles capped at `MAX_DISPLAY_FLIGHTS = 5` cheapest sorted flights (with an overflow count note when `> 5`), spotlighting lowest all-in TWD fare, exact savings below threshold (`低於門檻 $X`), trip duration (`X 天` / `當天來回`), a primary `查看航班 →` CTA, and a secondary `調整追蹤設定` link.

## 5. Quality Gates & Engineering SOP (Non-Negotiable)

### Static Analysis & Type Safety
- TypeScript strict compiler gate (`pnpm typecheck` -> `tsc --noEmit`) with `strict`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, and `noFallthroughCasesInSwitch`.
- All relative ESM imports in TypeScript files MUST use explicit `.js` extensions, and Node.js built-in modules MUST use the `node:` protocol (`node:fs`, `node:path`, `node:url`, `node:crypto`).
- **Biome** (`pnpm lint` -> `biome check --error-on-warnings`) enforcing formatting, import sorting, `noExplicitAny`, `noUnusedImports`, and `noUnusedVariables` across `src/`, `tests/`, `scripts/`, `config/`, and root config files with **zero warnings or errors**.
- Do NOT add `biome-ignore` or `@ts-ignore` / `@ts-expect-error` without an inline comment explaining why it is unavoidable.

### Testing & Coverage Policy
- **`src/**/*.ts` (excluding pure type definitions in `src/types.ts`)**: **100% Statements, 100% Branches, 100% Functions, and 100% Lines** (`perFile: true`) strictly enforced by Vitest (`vitest.config.ts`).
- Whenever adding features, fixing bugs, or refactoring logic under `src/`, ALWAYS add or update behavior-driven unit tests under `tests/` covering real edge cases (airline/separate-ticket filtering, SerpApi 429 non-retry vs transient retry, LINE `X-Line-Retry-Key` reuse & HTTP 409 idempotency, secret redaction in `formatErrorSummary`, per-route error isolation, Flex card overflow/same-day/empty states).
- Do NOT game coverage with meaningless assertions or `/* v8 ignore */` directives (the sole permitted exception is the CLI direct-run entrypoint guard at the bottom of `src/main.ts`).
- One-off external setup scripts (`scripts/setup-richmenu.ts`) and Google Apps Script files (`apps-script/`) are exempt from V8 coverage; do NOT write brittle mocks just to chase line coverage there — extract non-trivial pure logic into `src/` with 100% unit test coverage instead.

### Git Workflow, Hooks & CI/CD
- **Trunk-Based Development**: `main` is always releasable. Work on short-lived branches (`feat/...`, `fix/...`, `chore/...`, `refactor/...`, `docs/...`), open focused PRs, and use **Conventional Commits**.
- **Local Pre-Commit Hook** (versioned in `.githooks/pre-commit`, auto-configured via `package.json` `prepare`, runs in <2s):
  1. `pnpm typecheck` (`tsc --noEmit`)
  2. `pnpm lint` (`biome check --error-on-warnings`)
  3. `pnpm test:coverage` (Vitest **100% per-file line & branch coverage**)
  - Bypassing hooks (`git commit --no-verify`) is **FORBIDDEN**.
- **PR CI Gate** (`.github/workflows/ci.yml` — mandatory before merge):
  1. `pnpm install --frozen-lockfile` (Node.js 24)
  2. `pnpm typecheck`
  3. `pnpm lint`
  4. `pnpm test:coverage` (100% per-file gate)
  5. `pnpm build`
- **CD & Scheduled Workflows on `main`**:
  - `.github/workflows/pages.yml`: Auto-deploys `docs/**` to GitHub Pages.
  - `.github/workflows/apps-script.yml`: Auto-pushes `apps-script/**` via `@google/clasp` and updates the existing Web App deployment in place (preserving the `/exec` URL, Script Properties, and scheduled triggers).
  - `.github/workflows/richmenu.yml`: Auto-runs `pnpm setup:richmenu` when `assets/richmenu.png` or `scripts/setup-richmenu.ts` changes.
  - `.github/workflows/cron.yml`: Executes `node dist/main.js` on `workflow_dispatch` (triggered 4x/day by GAS `triggerFlightMonitor`).

## 6. Security & Privacy Hard Rules (Public Repository)
- This repository (`dwyanelin/fly-together`) is **PUBLIC** (including public GitHub Actions logs and GitHub Pages). **NEVER** commit:
  - `.env`, `SERPAPI_KEY`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_USER_ID`
  - `.clasprc.json`, `.clasp.json`, `CLASP_CREDENTIALS`, `GAS_SCRIPT_ID`, `GAS_DEPLOYMENT_ID`
  - GitHub Personal Access Tokens (`GITHUB_TOKEN`) or private Google `SHEET_ID` values
- Store secrets strictly in gitignored `.env` (local), GitHub Actions Secrets (CI/CD), and GAS `PropertiesService` Script Properties (Apps Script).
- **Mandatory Error Log Redaction**: **NEVER** log or print raw Axios error objects (`console.error(err)` / `console.warn(err)`) in `src/`. Raw Axios errors serialize `err.config` and `err.request`, leaking `api_key` query parameters (`SERPAPI_KEY`) and internal Google Apps Script redirect tokens into public GitHub Actions logs. Always format HTTP/network errors via `formatErrorSummary(error)` (`src/utils/http.ts`).
- **Public GAS `/exec` Hardening**: Because `docs/index.html` is a public static client calling the anonymous GAS Web App `/exec` endpoint, treat every `doGet` / `doPost` payload as untrusted — enforce strict server-side validation (`validate_`), `MAX_ROUTES = 2` slot bounding, and `LockService` concurrency control inside `apps-script/Code.gs`, and never expose secrets or personal user identifiers from GAS responses.
