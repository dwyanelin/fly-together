# fly-together v1.0 Specification

- **Version**: `v1.0` (`1.0.0`)
- **Status**: `Completed`
- **Last Verified**: `2026-12-26`
- **Related Docs**: [`ROADMAP.md`](../ROADMAP.md) · [`AGENTS.md`](../AGENTS.md) · [`README.md`](../README.md)

## 1. Overview & Product Goals

`fly-together` enables a group of friends sharing a LINE Official Account to track round-trip international flight deals from Taipei without downloading apps, registering accounts, or paying for servers/APIs.

### Explicit Non-Goals (v1.0)
- No user authentication, per-user route isolation, or personal profile storage.
- No paid databases, paid cron services, or usage exceeding SerpApi's `250` searches/month free tier.
- No low-cost carriers (LCCs), connecting flights, or "Separate tickets" (`分段購票`).
- No noisy "no deals found" status messages when fares exceed `maxPrice`.

---

## 2. Domain Rules & Quota Invariants

### 2.1 Monthly Quota Math (`248 / 250`)
- **Global Route Cap**: `MAX_ROUTES = 2` enforced both in [`apps-script/Code.gs`](../apps-script/Code.gs) and [`src/config.ts`](../src/config.ts).
- **Schedule**: `4` daily runs at `08:00`, `12:00`, `17:00`, and `22:00` (`Asia/Taipei`), triggered by Google Apps Script time-driven triggers calling GitHub Actions `workflow_dispatch` ([`.github/workflows/cron.yml`](../.github/workflows/cron.yml)).
- **Worst-Case Monthly Calls**: `2 routes × 4 runs/day × 31 days = 248 SerpApi calls/month` (`<= 250` free-tier limit).
- **Slot Replacement Policy**: Submitting a new route when `2/2` slots are occupied overwrites the row with the oldest `updatedAt` ISO timestamp (FIFO).

### 2.2 Route Validation Rules
Validated client-side in [`docs/index.html`](./index.html) and enforced authoritatively server-side in `validate_()` ([`apps-script/Code.gs`](../apps-script/Code.gs)):

| Field | Rule |
| --- | --- |
| `departure_id` | Strictly `TPE` (Taoyuan) or `TSA` (Songshan) |
| `arrival_id` | 3-letter uppercase ASCII IATA code (`^[A-Z]{3}$`), `arrival_id !== departure_id` (23 curated Asia-Pacific airports in the WebView `<select>`; 38 IATA → `zh-TW` display mappings in [`src/utils/airports.ts`](../src/utils/airports.ts) with uppercase IATA fallback) |
| `outboundDate` | `YYYY-MM-DD`, valid calendar date, `outboundDate >= today` |
| `returnDate` | `YYYY-MM-DD`, valid calendar date, `returnDate >= outboundDate` (same-day round trips allowed: `0` days → `當天來回`) |
| `maxPrice` | Positive integer TWD (`1 <= maxPrice <= 1,000,000`); alerts fire when all-in round-trip `price <= maxPrice` |

### 2.3 Flight Search & Filtering Integrity ([`src/services/serpapi.ts`](../src/services/serpapi.ts))
1. **Query Layer**: Calls `https://serpapi.com/search.json` (`engine: 'google_flights'`) with `currency: 'TWD'`, `stops: '1'` (SerpApi enum for nonstop flights only), and `include_airlines: 'CI,BR,JX,JL,NH'` so Google Flights computes round-trip TWD totals using full-service return legs rather than cheaper LCC return legs.
2. **Allowed Traditional Airlines**:
   - `CI` — China Airlines (`中華航空`)
   - `BR` — EVA Air (`長榮航空`)
   - `JX` — STARLUX Airlines (`星宇航空`)
   - `JL` — Japan Airlines (`日本航空` / `JAL`)
   - `NH` — All Nippon Airways (`全日空` / `ANA`)
3. **Result Merging & Post-Filtering**:
   - Merges both `best_flights` and `other_flights` from SerpApi so full-service flights are never omitted when categorized under `other_flights`.
   - Verifies **every segment** in `flight.flights` matches an allowed airline pattern, code, or flight-number prefix.
   - Rejects separate tickets when `flight.type` contains `separate` or any entry in `flight.extensions` contains `separate ticket` (case-insensitive).
   - Sorts qualifying flights ascending by `price`.

---

## 3. Data, API & Deep-Link Contracts

### 3.1 Google Sheet Persistence (`fly-together-routes`)
Auto-created by `getOrCreateSheet_()` on first run with its ID stored in GAS Script Property `SHEET_ID`. Frozen row 1 schema:

`outboundDate | returnDate | departure_id | arrival_id | maxPrice | updatedAt`

### 3.2 Google Apps Script Web App API ([`apps-script/Code.gs`](../apps-script/Code.gs))
Deployed as `executeAs: USER_DEPLOYING`, `access: ANYONE_ANONYMOUS` ([`apps-script/appsscript.json`](../apps-script/appsscript.json)):

- **`GET /exec?action=list`**: Returns `{ "routes": RouteRow[] }`. Reads from `CacheService` (`routes_v1`, `300s` TTL) on hit, otherwise reads Sheet and populates cache. `triggerFlightMonitor()` calls `getRoutes()` before dispatching GitHub Actions to pre-warm cache.
- **`GET /exec`** (without `action=list`): Serves legacy fallback [`apps-script/form.html`](../apps-script/form.html).
- **`POST /exec`** (`Content-Type: text/plain;charset=utf-8` to avoid browser CORS preflight):
  - `{ "action": "submit", "data": RouteInput }` → validates, acquires `LockService.getScriptLock()` (`10s` wait), appends or FIFO-overwrites oldest `updatedAt` row, clears cache, returns `{ "ok": true, "message": "設定完成！低於門檻價時會透過 LINE 通知。", "routes": [...] }`.
  - `{ "action": "update", "target": RouteRow | number, "data": RouteInput }` → validates, acquires script lock, matches row by route fields + `updatedAt` (or numeric index), updates row with fresh `updatedAt`, clears cache, returns `{ "ok": true, "message": "已更新追蹤路線", "routes": [...] }`.
  - `{ "action": "delete", "target": RouteRow | number }` → acquires script lock, deletes matched row, clears cache, returns `{ "ok": true, "message": "已刪除該追蹤路線", "routes": [...] }`.
  - Invalid payloads or stale targets return `{ "ok": false, "message": "<zh-TW reason>", ... }`.

### 3.3 Configuration Loading Contract ([`src/config.ts`](../src/config.ts))
- **`ROUTES_API_URL` set (CI / production)**: Fetches `<ROUTES_API_URL>?action=list` (`&action=list` if query string exists). Any network failure after retries or malformed payload throws immediately (fail-loud; never falls back to local JSON).
- **`ROUTES_API_URL` unset (local dev)**: Reads [`config/routes.json`](../config/routes.json).
- Slices loaded routes to `MAX_ROUTES = 2` and enriches each route with `name` (`airportName(arrival_id)`), `currency: 'TWD'`, and the 5 traditional airlines.

### 3.4 Google Flights Protobuf Deep Link ([`src/utils/tfs-gen.ts`](../src/utils/tfs-gen.ts))
`generateGoogleFlightsUrl(dep, arr, date1, date2, airlines)` encodes a round-trip Protobuf `tfs` query:
- Outbound and return legs each carry nonstop filter bytes (`0x28, 0x00`) and 2-character airline codes (`0x32, 0x02, <char0>, <char1>`).
- Root payload appends the no-separate-tickets flag (`0x98, 0x01, 0x01`).
- Base64url-encoded (`+` → `-`, `/` → `_`, trailing `=` stripped) into `https://www.google.com/travel/flights/search?tfs=<b64>&tfu=EgYIAhAAGAA` (`tfu` forces cheapest-first sorting). Falls back to a plain `?q=Flights...` search URL when `airlines` is empty.

---

## 4. UI/UX Specifications (`zh-TW`)

### 4.1 Brand Palette & Typography
- **Tiffany Blue Palette**: `#0ABAB5` primary, `#08918D` deep accent/text, `#EDF9F8` mist surface, `#FFFFFF` cards on `#F4F6F5` canvas.
- **Numeric Stability**: `font-variant-numeric: tabular-nums` on all prices, date chips, slot badges (`0/2`), and stepper buttons.

### 4.2 LINE Rich Menu ([`scripts/setup-richmenu.ts`](../scripts/setup-richmenu.ts))
- Full-bleed `2500×843` image ([`assets/richmenu.png`](../assets/richmenu.png)), `chatBarText: '✈️ 設定航班追蹤'`, single URI action opening `FORM_URL` (default `https://dwyanelin.github.io/fly-together/`).
- Idempotent setup: deletes existing `fly-together-settings` and legacy `flytogether-settings` menus before creating and binding the new default menu.

### 4.3 Mobile Settings WebView ([`docs/index.html`](./index.html))
- Optimized for 360px–480px LINE in-app WebViews (`viewport-fit=cover`, `env(safe-area-inset-bottom)`).
- **Tracked Slots Card (`追蹤中路線`)**:
  - Displays 2 slots with compact inline chips: `DEP` → `ARR`, compact date range (`YY/MM/DD–MM/DD` within same year, `YY/MM/DD–YY/MM/DD` across years), `<$price`, and `×` delete button.
  - Transparent native `<select>` and `<input type="date">` overlays use `font-size: 16px` to prevent iOS WebKit tap auto-zoom.
  - **Duration-Preserving Date Shift**: If an inline edit moves `outboundDate` past `returnDate`, `returnDate` shifts forward automatically by the previous trip duration (`diffDays`).
  - **Price Bottom Sheet**: Tapping `<$price` opens a modal Bottom Sheet with direct numeric input and `-2,000 / -1,000 / +1,000 / +2,000` steppers (stepper floor `NT$1,000`).
- **Add / Overwrite Form Card (`新增 / 更新路線`)**: Submits new routes (`action: 'submit'`), dynamically constraining `returnDate.min >= outboundDate`.

### 4.4 LINE Flex Deal Notification ([`src/services/flex-builder.ts`](../src/services/flex-builder.ts))
- **Delivery Envelope**: Single `bubble` when 1 route has qualifying deals; `carousel` when 2 routes match; `altText` formatted as `✈️ 發現達標機票！<目的地> $<最低價> 起` (joined with ` / ` across routes).
- **`mega` Bubble Layout**:
  - **Header**: `FLY TOGETHER` label, white pill badge (`低於門檻 $<maxPrice - lowestPrice>` when strictly below threshold, or `達標通知` when equal), destination name, `DEP → ARR`, and `MM/DD（出發）→ MM/DD（回程）` suffixed with ` · X 天` or ` · 當天來回`.
  - **Body**: Mist spotlight card (`最低來回含稅（TWD）`, lowest price, carrier, `去程 HH:mm`, `門檻 < $maxPrice`), tabular flight list capped at `MAX_DISPLAY_FLIGHTS = 5` (`未知` when time is `'Unknown'`), plus `另有 N 個達標班次，點擊下方查看完整列表` when matches exceed 5.
  - **Footer**: Primary `查看航班 →` button (`bookingLink`) and optional secondary `調整追蹤設定` link (`settingsUrl`).

---

## 5. Resilience, Delivery & Acceptance Criteria

### 5.1 Timeout, Retry & Idempotency Matrix

| Boundary | Timeout | Max Attempts | Base Backoff | `HTTP 429` Retry | Special Contract |
| --- | --- | --- | --- | --- | --- |
| Routes API (`src/config.ts`) | `25s` | `4` | `2000ms` (+25% jitter) | Yes | Fail-loud on exhaustion or invalid schema |
| SerpApi (`src/services/serpapi.ts`) | `30s` | `3` | `2000ms` (+25% jitter) | **No** (`retryOn429: false`) | Protects monthly 250-call quota on exhaustion |
| LINE API (`src/services/linemessaging.ts`) | `15s` | `4` | `1000ms` (+25% jitter) | Yes | Reuses one `X-Line-Retry-Key` UUID per send; treats `HTTP 409` on `attempt > 1` as success |
| GAS `triggerFlightMonitor` (`Code.gs`) | GAS default | `3` | `2000ms` (exponential) | Yes (`408`/`429`/`5xx`) | Pre-warms `CacheService` prior to dispatch |

### 5.2 Routing, Error Isolation & Secret Redaction
- **Broadcast vs. Push**: `LINE_USER_ID` set → `POST /v2/bot/message/push` to that user only; `LINE_USER_ID` empty → `POST /v2/bot/message/broadcast`. Missing `LINE_CHANNEL_ACCESS_TOKEN` logs a warning and skips delivery without crashing local runs.
- **Per-Route Error Isolation (`src/main.ts`)**: Missing `SERPAPI_KEY` exits immediately with code `1`. Empty route list exits cleanly (`0`). During route iteration, an individual SerpApi failure is caught and logged so remaining routes and valid notifications still complete; after printing the summary, `main()` throws a consolidated error if any route search or LINE notification failed.
- **Log Redaction (`src/utils/http.ts`)**: `formatErrorSummary()` outputs only HTTP status + truncated response detail (`<= 200` chars) or error message + network code, never serializing Axios `config`/`request` secrets.

### 5.3 Verified Acceptance Checklist
- [x] `MAX_ROUTES = 2` and 4×/day GAS `Asia/Taipei` triggers keep monthly SerpApi calls `<= 248`.
- [x] `TPE`/`TSA` nonstop 5-traditional-airline filtering excludes LCC return legs and separate tickets, and deep links open Google Flights pre-filtered and sorted by cheapest price.
- [x] `docs/index.html` supports 360px inline chip editing, same-day round trips (`returnDate >= outboundDate`), duration-preserving date shifts, price stepper Bottom Sheet, and route deletion against `apps-script/Code.gs`.
- [x] Zero notifications are sent when no flights meet `price <= maxPrice`; qualifying deals render Tiffany Blue Flex Bubble/Carousel cards and deliver idempotently via LINE Push or Broadcast.
- [x] `100%` per-file V8 test coverage (`statements`, `branches`, `functions`, `lines`), strict TypeScript typecheck, and Biome lint/format pass in `.githooks/pre-commit` and `.github/workflows/ci.yml`.
