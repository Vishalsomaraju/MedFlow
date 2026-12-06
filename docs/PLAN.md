# MedFlow — System Plan, Requirements Traceability & Out-of-Scope Ledger

> **Document Role:** Phase 0 requirements lock for MedFlow (Predictive Medicine Supply Intelligence). Derived strictly from [`MEDFLOW_RULES.md`](file:///E:/MedFlow/MEDFLOW_RULES.md).  
> **Scope Status:** Simulation & decision-support only. No clinical substitution, patient data, or live hospital feeds.

---

## 1. Product Goal & Decision Lifecycle

MedFlow helps a healthcare supply coordinator detect medicine shortages early, quantify FEFO expiry risk, identify constraint-verified inter-facility transfers, and compute target-stock procurement plans through one transparent lifecycle:

`Observe inventory -> predict risk -> identify safe options -> explain recommendation -> review -> simulate action -> recalculate`

The application opens directly into a working, clearly labelled **simulated** scenario with zero login, zero mandatory API key, zero database setup, and full deterministic parity without AI.

---

## 2. Requirements Traceability Matrix (RTM)

| Req ID | User-Visible Behaviour | Domain Rule / Data Requirement | Planned Module(s) | Verification Test(s) |
|---|---|---|---|---|
| **REQ-01** | App opens immediately into a working, clearly labelled simulated Benchmark scenario (`3` facilities, `3` medicines) and allows switching to the Regional scenario (`4` facilities, `3` medicines) without registration or API keys. | Fixed `referenceDate` (`2026-01-15`), ISO date strings, batch-derived usable stock (`batches[]` as source of truth), explicit `"Simulated"` labels on all data/actions. | `src/lib/constants/benchmarkScenario.ts`, `src/lib/constants/regionalScenario.ts`, `src/lib/constants/policyDefaults.ts`, `src/app/` | `tests/unit/scenarios.test.ts`, `tests/ui/rendering.test.tsx` |
| **REQ-02** | Overview & Facilities show EMA daily demand, forecast confidence, days of cover, and risk tier (`Critical`, `Warning`, `Watch`, `Healthy`, or explicit `Unknown`/`NoDemand`) before replenishment lead time. | Pure EMA (`alpha = 0.35`) + average comparison; `daysOfCover = usableStock / forecastDailyDemand` (`null` when demand is `0`, never `999`); empty history yields explicit `Unknown`; committed inbound receipts counted only if arriving before projected shortage; reject negative/non-finite inputs. | `src/lib/compute/stockoutEngine.ts`, `src/lib/compute/assertions.ts`, `src/features/overview/`, `src/features/facilities/` | `tests/unit/stockoutEngine.test.ts` |
| **REQ-03** | Facilities & Medicines display batch-level FEFO expiry schedule, at-risk units, and estimated wastage value without double-counting demand. | Sort unexpired batches by `expiryDate` ascending (`id` tie-break); simulate facility demand **once** cumulatively over timeline (`currentDay` advances only by consumed units); exclude expired batches (`daysUntilExpiry <= 0`) from usable stock and transfers; at-risk units never exceed batch quantity. | `src/lib/compute/expiryEngine.ts`, `src/features/facilities/`, `src/features/medicines/` | `tests/unit/expiryEngine.test.ts` |
| **REQ-04** | Decisions view proposes safe inter-facility transfers with full safety breakdown and explicit rejection reasons for disqualified donors/batches/routes. | All 11 hard constraints must pass before scoring: exact medicine identity match, distinct facilities, donor surplus above `protectedReserveUnits = ceil(demand * (leadTimeDays + donorSafetyBufferDays))`, batch quantity cap, destination cold-chain support, directed route exists, route cold-chain support, route capacity cap, batch shelf life after `(transitHours + handlingBufferHours)/24 >= minPostHandlingShelfLifeDays`, arrival + handling + `arrivalSafetyMarginDays` before recipient stockout, and single-pass unit reservation across recipients/batches. Emit explicit reason codes for rejections. | `src/lib/compute/redistributionEngine.ts`, `src/features/decisions/` | `tests/unit/redistributionEngine.test.ts` |
| **REQ-05** | User can review, approve, dispatch, receive, or reject a simulated transfer; stock moves with exact batch provenance and all engines recalculate immediately. | Single atomic transition: decrement exact source batch, preserve source `batchId` + `expiryDate` at recipient, enforce version check (reject `stale`), enforce idempotency (no double-apply on repeated approve/dispatch), conserve total network quantity, and recalculate stockout/expiry/redistribution/procurement. | `src/lib/compute/transferLifecycle.ts`, `src/lib/validation/scenarioSchema.ts`, `src/hooks/useScenarioState.ts`, `src/features/decisions/` | `tests/unit/transferLifecycle.test.ts`, `tests/ui/workflow.test.tsx` |
| **REQ-06** | Decisions view shows facility-level Reorder Point (`ROP`), Target Stock, Inventory Position, and Recommended Order Quantity before and after transfer. | `ROP = ceil(demand * (leadTimeDays + procurementSafetyStockDays))`; `targetStock = ceil(demand * (leadTimeDays + procurementTargetCoverageDays))`; `inventoryPosition = usableStock + committedReceipts + approvedOrDispatchedInbound - allocatedOutbound`; pending (`proposed`) transfers excluded from guaranteed inbound; never mislabelled EOQ. | `src/lib/compute/procurementEngine.ts`, `src/features/decisions/` | `tests/unit/procurementEngine.test.ts` |
| **REQ-07** | Medicines & Facilities enforce exact product identity (`id`, `name`, `strength`, `dosageForm`, `unit`, `storageRequirement`) and reconcile aggregate stock from batches. | One canonical domain model shared between frontend and backend (`shared/contracts/`); never match by similar display name; reject duplicate IDs, dangling facility/medicine refs, or negative quantities. | `shared/contracts/domain.ts`, `src/lib/validation/scenarioSchema.ts`, `src/features/medicines/` | `tests/unit/validation.test.ts` |
| **REQ-08** | Four-destination progressive-disclosure UI (`Overview`, `Facilities`, `Medicines`, `Decisions`) with semantic tables, accessible native SVG visuals + screen-reader table/text twins, and non-colour risk indicators. | Only 4 destinations; Overview answers what is at risk, why, and safest next action; transfer detail exposes all 12 required fields; WCAG AA contrast, keyboard navigation, focus management, `prefers-reduced-motion`, and text/badge risk labels alongside colour. | `src/app/`, `src/components/layout/`, `src/components/shared/`, `src/features/*` | `tests/ui/accessibility.test.tsx`, `tests/ui/rendering.test.tsx` |
| **REQ-09** | Versioned local simulation persistence in `localStorage` with corrupt/invalid-state recovery and explicit reset. | Validate parsed JSON against strict Zod schema + reference integrity + batch reconciliation on every load; recover cleanly to bundled default scenario with visible reset/recovery banner on failure; zero secrets or patient data stored. | `src/services/storageService.ts`, `src/lib/validation/scenarioSchema.ts` | `tests/unit/storageService.test.ts` |
| **REQ-10** | Deterministic decision explanation always renders immediately; optional server-side Gemini prose enhances wording only and verifies every ID/number. | Deterministic explanation engine works offline/without Express or Gemini key; optional Express 5 endpoint (`POST /api/explanations`) validates snapshot payload, independently **recomputes** domain facts via shared pure core, calls Gemini server-side with timeout + strict output schema + entity/number verification, caches validated briefs with bounded SHA-256 cache, and falls back deterministically on any failure. | `src/lib/compute/explanationEngine.ts`, `server/app.ts`, `server/routes/explanations.ts`, `server/services/geminiService.ts`, `server/middleware/` | `tests/integration/api.test.ts`, `tests/integration/aiGuardrails.test.ts` |
| **REQ-11** | Backend security hardening: exact CORS allowlist, Helmet CSP, bounded JSON body limit, rate limiting, strict unknown-field rejection, and CWE-209-safe generic errors. | No broad `.onrender.com` or wildcard localhost CORS; `unknown` narrowed via Zod `.strict()`; never log secrets, raw errors, or full prompts; never expose stack traces or paths to clients; keep server-only packages out of Vite client bundle. | `server/middleware/security.ts`, `server/middleware/errorHandler.ts`, `server/validators/` | `tests/integration/security.test.ts` |

---

## 3. Planned Four-Destination UI Architecture

1. **Overview** — Network risk summary, top 3–5 urgent decisions, "what is at risk / why / safest next action", and accessible network SVG + table twin.
2. **Facilities** — Per-facility inventory, EMA consumption vs average, forecast confidence, runway vs lead time, and expandable FEFO batch breakdown.
3. **Medicines** — Exact medicine identity catalogue (`id`, `name`, `strength`, `dosageForm`, `unit`, `storageRequirement`, `leadTimeDays`, `unitCost`) and cross-network stock & expiry distribution.
4. **Decisions** — Redistribution proposals (eligible + rejected alternatives with reason codes, 12-field detail drawer/panel, simulated status controls) and target-stock procurement recommendations.

---

## 4. Explicit Out-of-Scope Ledger (v1 Guardrails)

Per [`MEDFLOW_RULES.md`](file:///E:/MedFlow/MEDFLOW_RULES.md) §2 ("Remove from the first version"), later phases **must not** implement any of the following:

- User login, registration, authentication accounts, roles, or profile management.
- Multi-user collaboration or shared server-side persistent state.
- Databases or caches: PostgreSQL, Prisma, Redis, Firebase, Firestore.
- Microservices, message queues, event buses, or background workers.
- Real procurement purchase orders, payments, courier booking, or live dispatch APIs.
- Live maps, geocoding, or external routing/traffic APIs.
- Clinical decision support, patient diagnosis, patient-identifiable data, or therapeutic/medicine substitution recommendations.
- Chatbot-first conversational interface.
- Complex multilingual / RTL translation system (unless explicitly added to challenge requirements; not in v1 baseline).
- Heavy third-party UI dependencies: charting libraries, animation libraries, 3D libraries, large icon packs, or Redux/external state-management libraries.
- Advanced ML claims, neural forecasting, or opaque prediction models (EMA must be described transparently as exponential moving average).
- User-configurable arbitrary formula builders.
- Separate top-level pages for every single metric (strictly 4 main destinations).
- Features that cannot be demonstrated and verified deterministically within the challenge scope.

---

## 5. Planned Phase Sequence

- **Phase 0 (Current):** Repository reconnaissance, requirements lock, policy & domain decisions, Benchmark & Regional scenario specs, arithmetic fixture verification.
- **Phase 1:** Repository scaffolding (`package.json`, TypeScript strict config, Vite, Vitest, Oxlint), canonical shared types (`shared/`), policy defaults, Zod validation schemas, and verified scenario fixtures.
- **Phase 2:** Pure deterministic domain core (`stockoutEngine`, `expiryEngine`, `redistributionEngine`, `procurementEngine`, `transferLifecycle`, `explanationEngine`) + comprehensive invariant unit tests.
- **Phase 3:** Frontend-first 4-destination React 19 UI, versioned `localStorage` persistence with corrupt-storage recovery, accessible SVG + table twins, and UI/workflow tests.
- **Phase 4:** Optional thin Express 5 API gateway (server-side scenario fact recomputation, Helmet/exact-CORS/rate-limit, strict Gemini verification + bounded cache + deterministic fallback) + API/security integration tests + final full-repo gate verification.
