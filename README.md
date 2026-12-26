# fly-together

A zero-login, zero-cost shared flight deal tracker inside LINE that monitors direct full-service flights from Taipei and pushes one-tap Google Flights deal cards when round-trip fares drop below target thresholds.

## v1.0 Highlights

- **LINE-Native Route Management**: Configure, inline-edit, or delete up to 2 shared tracked routes directly from the LINE Rich Menu WebView (`✈️ 設定航班追蹤`) with 1-tap airport/date chips and a price stepper Bottom Sheet.
- **Curated Full-Service Direct Flights**: Searches departures from Taipei (`TPE` / `TSA`) on 5 traditional carriers (`CI`, `BR`, `JX`, `JL`, `NH`), nonstop only, automatically excluding LCC return-leg price distortion and separate tickets (`分段購票`).
- **High-Signal Deal Cards & Deep Links**: Stays silent until an all-in round-trip TWD fare meets `price <= maxPrice`, then delivers a Tiffany Blue LINE Flex Bubble/Carousel linking straight to a pre-filtered, cheapest-sorted Google Flights page.
- **100% Free-Tier Serverless Operation**: Google Apps Script (`Asia/Taipei`) schedules 4 daily GitHub Actions `workflow_dispatch` runs (`08:00 / 12:00 / 17:00 / 22:00`), capping usage at `2 × 4 × 31 = 248` SerpApi calls/month (`<= 250` free tier) while avoiding GitHub's 60-day cron suspension on public repos.

## Architecture & Documentation Index

```text
LINE Rich Menu ("✈️ 設定航班追蹤")
  └─> docs/index.html (GitHub Pages)        # Mobile Settings WebView (inline chips + price sheet)
        └─> apps-script/Code.gs (GAS)       # Headless JSON API + Google Sheet + 5-min Cache + 4x/day Trigger
              └─> .github/workflows/cron.yml -> dist/main.js -> SerpApi (google_flights) -> LINE Messaging API
```

```text
├── src/                  # TypeScript monitor (config, main orchestrator, SerpApi/LINE/Flex services, utils)
├── tests/                # Vitest unit test suite (100% per-file V8 coverage across src/)
├── docs/
│   ├── index.html        # Canonical GitHub Pages Settings WebView
│   └── v1-spec.md        # v1.0 product specification, API contracts, and acceptance criteria
├── apps-script/          # Google Apps Script backend & scheduler (Code.gs, appsscript.json, legacy form.html)
├── scripts/              # One-time/CD LINE Rich Menu provisioning script (setup-richmenu.ts)
├── assets/               # LINE Rich Menu artwork (richmenu.png, 2500×843)
└── config/routes.json    # Local-only fallback routes when ROUTES_API_URL is unset
```

| Document | Responsibility |
| --- | --- |
| [`AGENTS.md`](./AGENTS.md) | Engineering SOP, module boundaries, conditional doc sync rules, quality gates, and security guardrails |
| [`ROADMAP.md`](./ROADMAP.md) | High-level milestone index and version status |
| [`docs/v1-spec.md`](./docs/v1-spec.md) | v1.0 domain invariants, GAS JSON API contracts, UI/UX rules, and acceptance criteria |

## Local Development Setup

### Prerequisites

- **Node.js** `>= 24`
- **pnpm** `11.x` (`corepack enable pnpm`)

### Install & Enable Git Hooks

```bash
git clone https://github.com/dwyanelin/fly-together.git
cd fly-together
pnpm install
```

`pnpm install` runs the `prepare` script (`git config core.hooksPath .githooks`), activating [`.githooks/pre-commit`](./.githooks/pre-commit) (`pnpm typecheck`, `pnpm lint`, `pnpm test:coverage`).

### Configure Environment Variables

Copy [`.env.example`](./.env.example) to `.env` (gitignored):

```bash
cp .env.example .env
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `SERPAPI_KEY` | Yes (monitor) | SerpApi API key (`google_flights` engine) |
| `LINE_CHANNEL_ACCESS_TOKEN` | Optional locally / Yes in prod | LINE Messaging API channel access token (skips sending with a warning if empty; required by `pnpm setup:richmenu`) |
| `LINE_USER_ID` | Optional | Safe single-user test target (`U...`); sends via `push` when set, or `broadcast` to all Official Account friends when empty |
| `ROUTES_API_URL` | Optional locally / Yes in CI | Google Apps Script Web App `/exec` endpoint; when unset locally, falls back to [`config/routes.json`](./config/routes.json) |
| `FORM_URL` | Optional | Settings WebView URL linked from Rich Menu and Flex cards (defaults to `https://dwyanelin.github.io/fly-together/`) |

## Common Commands

All commands map directly to [`package.json`](./package.json):

```bash
pnpm dev             # Run monitor directly from TypeScript (tsx src/main.ts)
pnpm build           # Compile TypeScript to dist/ (tsc)
pnpm start           # Run compiled monitor (node dist/main.js)
pnpm typecheck       # Run strict TypeScript type-checking (tsc --noEmit)
pnpm lint            # Run Biome lint & format check (biome check --error-on-warnings)
pnpm lint:fix        # Auto-apply Biome formatting & safe lint fixes (biome check --write)
pnpm test            # Run Vitest unit tests once (vitest run)
pnpm test:coverage   # Run Vitest with 100% per-file V8 coverage gate
pnpm setup:richmenu  # Create/replace and bind the default LINE Rich Menu
```

## Privacy, Deployment & Operations

- **Zero-PII & Secret Hygiene**: No user accounts or personal data are collected. Keep all API keys, LINE tokens, clasp OAuth credentials, and private Sheet IDs strictly inside gitignored `.env`, GitHub Actions Secrets, and GAS Script Properties — never in git.
- **Continuous Integration & Delivery (`.github/workflows/`)**:
  - `ci.yml`: Validates `typecheck`, `lint`, `test:coverage` (100% per-file), and `build` on every PR and push to `main`.
  - `pages.yml`: Deploys `docs/` to GitHub Pages when `docs/**` changes on `main`.
  - `apps-script.yml`: Pushes `apps-script/` via `@google/clasp@3.4.1` and updates the existing Web App deployment in place when `apps-script/**` changes on `main` (requires GitHub Secrets `CLASP_CREDENTIALS`, `GAS_SCRIPT_ID`, `GAS_DEPLOYMENT_ID`).
  - `richmenu.yml`: Runs `pnpm setup:richmenu` when `assets/richmenu.png` or `scripts/setup-richmenu.ts` changes on `main` (uses Secret `LINE_CHANNEL_ACCESS_TOKEN` and optional Repository Variable `FORM_URL`).
  - `cron.yml`: Runs `node dist/main.js` on `workflow_dispatch` using GitHub Secrets `SERPAPI_KEY`, `LINE_CHANNEL_ACCESS_TOKEN`, `ROUTES_API_URL`, and optional `LINE_USER_ID`.
- **Apps Script Scheduler Bootstrap (One-Time)**: Store a fine-grained GitHub PAT (`Actions: Read and write` on `fly-together`) as Script Property `GITHUB_TOKEN` in Google Apps Script, then run `setupMonitorTriggers()` once to register the 4 daily `Asia/Taipei` triggers (`SHEET_ID` is auto-created and persisted on first route access).
