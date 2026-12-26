# Roadmap

High-level milestone index for `fly-together`. Each milestone's `Status` matches the corresponding version specification under `docs/v*-spec.md`.

## Milestone Summary

| Version | Milestone | Status | Specification |
| --- | --- | --- | --- |
| **v1.0** | Zero-Cost LINE Shared Flight Deal Tracker | `Completed` | [`docs/v1-spec.md`](./docs/v1-spec.md) |

---

## v1.0 — Zero-Cost LINE Shared Flight Deal Tracker (`Completed`)

Specification: [`docs/v1-spec.md`](./docs/v1-spec.md)

- **Curated Flight Search & Deep Links**: Nonstop round-trip TWD fare tracking from Taipei (`TPE`, `TSA`) across 5 full-service traditional airlines (`CI`, `BR`, `JX`, `JL`, `NH`), separate-ticket (`分段購票`) exclusion, and reverse-engineered cheapest-sorted Google Flights Protobuf URLs (`tfs`/`tfu`).
- **2-Slot Shared Control Plane & Scheduler**: Google Apps Script headless JSON API (`doGet?action=list`, `doPost` `submit`/`update`/`delete`) backed by Google Sheets, `LockService`, and 5-minute `CacheService`, enforcing `2` global slots × `4` daily runs = `248/250` monthly SerpApi calls and dispatching GitHub Actions via `workflow_dispatch`.
- **LINE-Native Mobile UX**: Banner-free GitHub Pages Settings WebView ([`docs/index.html`](./docs/index.html)) in Tiffany Blue (`#0ABAB5`), featuring 360px-safe 1-tap inline chip editing (replacing the early `form.html` `<datalist>` UX backlog item), trip-duration-preserving date shifting, same-day round-trip support (`returnDate >= outboundDate`), a `±1,000` / `±2,000` price Bottom Sheet, and `mega` Flex Bubble/Carousel deal alerts.
- **Production Resilience & Quality Automation**: Exponential-backoff HTTP retry with SerpApi `HTTP 429` non-retry quota protection, secret-redacting error summaries, `X-Line-Retry-Key` UUID idempotency (`HTTP 409` handling), per-route failure isolation, 100% per-file V8 test coverage, Biome + `.githooks/pre-commit` enforcement, and GitHub Actions CD for Pages, Rich Menu, and Apps Script (`@google/clasp`).

## Backlog & Future Candidates (`Planned`)

No milestone is currently `In Progress`. Any future v1.x or v2.0 work MUST preserve the zero-login, zero-cost (`<= 250` SerpApi calls/month) invariants and start with a dedicated `docs/vX.Y-spec.md`:

- **Optional Outbound Time-Window Filter** (`Planned`): Allow per-route morning/afternoon/evening departure time filtering using data already returned in each SerpApi response (zero extra API calls).
- **Retire Legacy `apps-script/form.html` Fallback** (`Planned`): Simplify `doGet()` in `apps-script/Code.gs` to JSON-only once HTML fallback rendering is permanently retired.
