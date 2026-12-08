# MEDFLOW — Product Constitution, Goals & Non-Negotiable Engineering Rules

**Document role:** This is the single source of truth for product intent, scope, architecture, domain invariants, code quality and security. Every implementation phase must read this document from the beginning before changing code.

**Project:** MedFlow — Predictive Medicine Supply Intelligence  
**Reference implementation:** The uploaded `MedBridge-AI-main.zip`  
**Architecture reference:** `standalone-assistant-architecture-notes(1).md`

---

# 1. The goal

Build a lean, high-quality medicine supply intelligence application that helps a healthcare network detect medicine shortages early, reduce expiry wastage, identify safe inter-facility transfers and calculate procurement needs.

**Product promise:** Prevent medicine stockouts before they happen.

The application must demonstrate a complete, understandable decision lifecycle:

`Observe inventory → predict risk → identify safe options → explain recommendation → review → simulate action → recalculate`

The app must be useful immediately after opening. No registration, mandatory API key, database setup, external AI provider or lengthy onboarding is allowed in the challenge version.

It is a supply-chain decision-support simulation. It is not a clinical system. It must not recommend medicine substitutions, diagnose patients, or imply that sample data represents a live healthcare network.

## The five capabilities

1. **Stockout intelligence:** estimate consumption, days of cover and shortage risk relative to replenishment lead time.
2. **Expiry intelligence:** simulate batch-level FEFO consumption and estimate units likely to expire unused.
3. **Redistribution intelligence:** find feasible donor batches and recommend transfers only when every hard safety constraint passes.
4. **Procurement intelligence:** calculate reorder points and target-stock replenishment quantities.
5. **Decision explanations:** explain computed facts and rejected alternatives. Optional AI may improve the wording, never the decision.

## Success criteria

The finished app must:
- Open directly into a working, clearly labelled simulated scenario.
- Demonstrate the challenge's three-facility/three-medicine benchmark.
- Include one additional regional scenario that demonstrates meaningful route and cold-chain constraints.
- Identify a shortage before the simulated replenishment lead time.
- Explain why a proposed donor is safe and why other donors are rejected.
- Prevent donor reserve breaches, batch over-allocation, expired transfers and late arrivals.
- Simulate an approved transfer without losing batch provenance or creating stock.
- Recalculate stockout, expiry, redistribution and procurement after the action.
- Work fully when Gemini is unavailable or unconfigured.
- Remain small, responsive, accessible and understandable.
- Clearly label simulated inventory, simulated actions and any assumptions.

---

# 2. Product decisions: keep, improve, remove

## Keep from MedBridge

MedBridge is the implementation head start, not a blank slate to redesign. Preserve its successful patterns:

- React 19 + Vite + TypeScript frontend.
- Express 5 as a small optional API layer.
- Separate pure computation modules for stockout, expiry, redistribution and procurement.
- Centralised domain types rather than duplicated feature-specific definitions.
- EMA consumption smoothing as the initial transparent forecast baseline.
- FEFO batch ordering.
- Donor reserve concept.
- Route, transport-capacity and cold-chain constraints.
- Benchmark and regional scenario data.
- Server-only Gemini integration.
- Deterministic explanation fallback.
- Small bounded SHA-256 cache for optional AI responses, if useful.
- Native SVG for a few meaningful visuals, paired with accessible text/table equivalents.
- Focused React components and hooks.
- Strict TypeScript, Oxlint, Vitest, build/lint/test scripts and CI.
- Separate documentation for plan, decisions, security, testing and code quality.

Keep the actual engineering style of MedBridge: clear feature boundaries, small modules, explicit types, pure engines, focused UI components, defensive input validation and tests close to the domain logic.

## Improve based on source-code review

These are known weaknesses observed in the uploaded MedBridge implementation and must not be copied:

1. **Frontend-computed telemetry is not authoritative.** MedBridge's browser builds `currentStock`, `daysUntilStockout` and expiry-risk telemetry and sends those values to `/api/supply-insights`. The server validates ranges but does not reconstruct the inventory facts. In MedFlow, the shared engine is deterministic and the server must rebuild/verify any facts it uses for AI or accepts for a protected action.
2. **Transfer quantity must be batch-capped.** MedBridge's donor surplus is calculated from aggregate `currentStock`; transfer quantity is not reliably capped by the selected batch's quantity. Every proposal must satisfy both donor surplus and selected batch availability.
3. **Evaluate donor batches, not just one earliest batch.** MedBridge's candidate builder selects the earliest-expiring batch as a shortcut. Evaluate eligible batches in FEFO order and reject unsuitable ones individually.
4. **Arrival must precede the shortage.** MedBridge checks a transit/expiry relationship but does not adequately enforce recipient arrival before projected stockout. Enforce this explicitly with a configurable buffer.
5. **Expiry must be simulated cumulatively.** MedBridge uses a cumulative lag approach, but the algorithm needs tests proving total demand is applied once across all batches and never independently counted against each batch.
6. **Batch and aggregate stock must reconcile.** MedBridge stores both `currentStock` and `batches`; these can diverge. Batch quantities are the source of truth in MedFlow.
7. **Transfer approval must preserve provenance.** MedBridge's simulated update must not create an arbitrary synthetic batch with a hard-coded expiry. Move the exact source batch identity/expiry to the recipient.
8. **Do not allocate the same donor units twice.** Generate proposals in a deterministic allocation pass and reserve proposed units before evaluating another recipient.
9. **Pending transfers are not guaranteed supply.** Procurement must distinguish proposed, approved, dispatched/in-transit and received supply. Do not reduce an order recommendation using an unapproved proposal as certain inbound stock.
10. **Do not call target-stock replenishment EOQ.** MedBridge's procurement function calculates a target stock horizon, not classical EOQ. Use accurate terminology.
11. **Tighten CORS.** MedBridge accepts broad localhost ports and `.onrender.com` suffixes. Use exact configured origins.
12. **Do not log raw errors or payloads.** Return generic client errors and log only safe diagnostic metadata.
13. **Validate AI output properly.** Parsing a brace-delimited JSON substring and coercing arbitrary arrays to strings is insufficient. Use a strict schema and verify all named entities and numeric facts against the engine result.
14. **Avoid hard-coded magic policy values.** Safety buffers, lead times, thresholds, route handling and expiry buffers must be named policy inputs with documented defaults.
15. **Do not mistake line-count compliance for quality.** Keep modules small, but do not fragment one clear algorithm into artificial wrappers.

## Remove from the first version

Do not implement:
- Login, registration, roles or user profile management.
- Multi-user collaboration.
- PostgreSQL, Prisma, Redis, Firebase or Firestore.
- Microservices, queues, event buses or background workers.
- Real procurement orders, payment, courier booking or live dispatch.
- Live maps, geocoding or route-provider APIs.
- Clinical decision support, diagnosis or medicine substitution.
- A chatbot-first interface.
- A complex multilingual/RTL system unless the challenge specifically requires it.
- Large charting, animation, 3D, icon or state-management libraries.
- Advanced ML claims or opaque prediction models.
- Configurable formula builders.
- Separate top-level pages for every metric.
- Features that cannot be demonstrated or tested within the challenge scope.

Do not add a feature because it is impressive. Add it only when it improves challenge alignment, decision safety, clarity, accessibility or verification.

---

# 3. User experience and minimal scope

Use only four main destinations:

1. **Overview** — network status and the most urgent 3–5 decisions.
2. **Facilities** — facility inventory, demand, runway and batch details.
3. **Medicines** — exact medicine identity and network-wide stock/expiry distribution.
4. **Decisions** — transfer and procurement proposals, their evidence and simulated status.

The Overview must answer immediately:
- What is at risk?
- Why is it at risk?
- What is the safest next action?

Use progressive disclosure: show a concise summary first and reveal detailed calculations/reasons when a user opens an item.

A transfer detail must show:
- Source and destination.
- Exact medicine and source batch.
- Quantity and units.
- Donor stock/reserve before and after.
- Recipient stock/runway before and after arrival.
- Expected arrival.
- Expiry remaining after transit and handling buffer.
- Route and capacity.
- Cold-chain compatibility.
- Why the proposal is eligible.
- Why relevant alternatives were rejected.
- A clear simulated approval/action label.

Use semantic tables for exact values. Use native SVG only for a small number of visuals that add understanding. Every chart needs a screen-reader-accessible text or table equivalent. Do not use colour alone to communicate risk.

---

# 4. Architecture: frontend-first, shared deterministic core

## Chosen design

Use a **frontend-first application with one shared, pure TypeScript domain engine and a thin optional Express API**.

```text
React + Vite frontend
  ├─ Four product destinations
  ├─ Local scenario state and versioned local persistence
  ├─ Shared deterministic calculation engine
  └─ Optional AI explanation request
                 |
                 v
       Thin Express API (optional)
         ├─ Strict request validation
         ├─ Rebuild/verify scenario facts
         ├─ Optional Gemini gateway
         ├─ Safe errors and rate limits
         └─ Deterministic explanation fallback
                 |
                 v
       Shared pure TypeScript domain core
         ├─ Inventory validation/reconciliation
         ├─ Stockout
         ├─ Expiry
         ├─ Redistribution
         └─ Procurement
```

## Why this balance

- The app must feel fast and interactive; the browser runs the shared deterministic functions immediately.
- The backend must not blindly trust client-computed metrics. It independently rebuilds the supplied scenario facts before producing an AI explanation or validating any API-assisted action.
- The challenge demo is a single-user local simulation. It does not need a server database or a pretend multi-user security model.
- The app remains useful without the Express API or Gemini key. The API is an enhancement, not a startup dependency.

## State and persistence truth

- The browser owns the active demo scenario state.
- Persist only the demo simulation in versioned localStorage.
- Validate localStorage content every time it is loaded. Parsing JSON is not validation.
- If storage is unavailable or invalid, recover to the bundled default scenario and show a clear reset/recovery state.
- The server is stateless in the challenge version. Do not imply that changes are shared across users, devices or server instances.
- Any API action that needs verification must carry a scenario/version snapshot and be independently validated/recomputed by the server.
- No durable multi-user operational inventory is in scope.

## Standalone behaviour

The app must:
- Load a bundled scenario without network access.
- Run every core calculation without AI.
- Work without a configured Gemini key.
- Use deterministic explanations when AI is unavailable.
- Not show a blocking API-key setup screen.
- Clearly distinguish bundled/simulated data from live data. No live operational data is included in this version.

---

# 5. Canonical domain model

Create one canonical set of domain types. Do not duplicate similar interfaces in UI, API and engines.

## Entities

**Facility**
- `id`, `name`, `region`, `hasColdChain`.
- Optional visual coordinates only if the regional scenario's SVG uses them.

**Medicine**
- `id`, `name`, `strength`, `dosageForm`, `unit`, `storageRequirement`, `leadTimeDays`, `unitCost`.
- Add criticality only if a documented rule actually uses it.
- Exact identity means medicine ID plus the relevant product identity attributes. Never match by similar display name.

**Batch**
- `id`, `medicineId`, `quantity`, `expiryDate` or deterministic days-until-expiry derived from a fixed scenario date.
- A batch is the authoritative unit of stock provenance.

**Facility medicine inventory**
- `facilityId`, `medicineId`, `batches[]`, `consumptionHistory[]`, `incomingReceipts[]`.
- Aggregate usable stock is derived from eligible batch quantities. Do not keep a second editable aggregate stock value.

**Transport route**
- `fromFacilityId`, `toFacilityId`, `transitHours`, `maxCapacityUnits`, `supportsColdChain`, `transferCost`.
- Add distance only if displayed or used by a documented rule.

**Transfer proposal**
- Stable ID, source, target, medicine, exact batch, quantity, route, calculation snapshot/reasons, scenario version and status.
- Status values must be explicit and validated. Suggested lifecycle: `proposed | approved | dispatched | received | rejected | stale`.

**Procurement recommendation**
- Facility, medicine, inventory position, reorder point, target stock, recommended order quantity, lead time, order-by timing and explanation.

## Time and units

- Use a fixed scenario reference date for deterministic tests and demo behaviour.
- Pass time/reference date into pure functions. Never read `Date.now()` inside domain engines.
- Persist real dates as ISO date strings.
- Use days for consumption/runway and convert transit hours explicitly.
- Use integer quantities for countable units unless the selected medicine scenario explicitly needs fractional units.
- Select one display currency and use it consistently. If using INR, label it. Do not leave hidden USD assumptions.
- Variable names should make units clear where ambiguity exists: `transitHours`, `leadTimeDays`, `quantityUnits`.

---

# 6. Domain calculation rules

All domain engines must be pure, deterministic and independently testable. They must not import React, browser APIs, storage, network clients, Express or AI libraries.

## 6.1 Stockout and demand

Retain MedBridge's EMA as the initial transparent forecast method:

`EMA(t) = alpha * consumption(t) + (1 - alpha) * EMA(t-1)`

- MedBridge uses `alpha = 0.35`; retain this as the documented initial default unless a benchmark/test demonstrates a reason to change it.
- Also calculate average consumption for comparison/fallback.
- Expose the method and history length; do not call EMA machine learning.
- `daysOfCover = usableStock / forecastDailyDemand`.
- Compare stock runway with lead time plus explicit safety policy.
- Account for inbound receipts only if their status and arrival time make them available before the projected shortage.
- Forecast confidence is separate from risk severity. Short history must not be described as high confidence.
- Empty history must produce an explicit invalid/unknown result or a documented configured fallback; never silently invent demand.
- Zero demand must not be represented by an arbitrary `999`. Return a distinct no-demand state or null runway.
- Reject negative, non-finite and unreasonable input.

## 6.2 Batch expiry and FEFO

- Sort eligible batches by expiry date ascending, with stable batch ID as tie-breaker.
- Simulate facility demand once over the timeline, consuming batches in FEFO order.
- For each batch, calculate the quantity remaining when that batch expires.
- Do not apply the full facility demand independently to every batch.
- Do not double-count demand or at-risk stock.
- Expired batches are not usable inventory and cannot be transferred.
- Report per-batch at-risk units and estimated value with traceable assumptions.
- At-risk units must never exceed batch quantity or total facility stock.

## 6.3 Donor reserve

Retain MedBridge's protected-reserve concept, but remove its hidden fixed `+7`:

`protectedReserveUnits = forecastDailyDemand * (supplierLeadTimeDays + safetyBufferDays)`

`availableSurplusUnits = usableStock - protectedReserveUnits - alreadyAllocatedOutboundUnits`

- `safetyBufferDays` is an explicit named policy input with a documented default.
- Use donor-specific demand and lead time.
- Include inbound stock only under a documented commitment rule.
- Subtract units already reserved by active proposals.
- A donor must remain at or above its protected reserve after all allocations.

## 6.4 Redistribution: hard constraints before ranking

A proposal is eligible only if all conditions pass:

1. Exact medicine identity matches.
2. Source and target facilities are valid and different.
3. Donor has surplus after protected reserve and prior allocations.
4. Selected, unexpired batch contains the proposed quantity.
5. Destination can store the medicine correctly.
6. A directed route exists.
7. Route supports required cold-chain handling.
8. Quantity does not exceed route capacity.
9. Batch remains valid through transit plus handling buffer.
10. Arrival is before the recipient's projected stockout with a configurable safety margin.
11. Same batch units are not already reserved by another active proposal.

Only after all hard constraints pass may a transparent score rank safe options. A score must never make an unsafe option eligible.

`transferQty = min(recipientGap, donorSurplus, eligibleBatchQty, routeCapacity)`

- Evaluate all eligible batches in FEFO order.
- Allocate in a deterministic pass: highest recipient urgency first, then earliest projected stockout, then stable IDs.
- Reserve the selected units before evaluating another recipient.
- Explain rejected candidates with reason codes, for example:
  `INSUFFICIENT_SURPLUS`, `BATCH_QUANTITY_TOO_LOW`, `BATCH_EXPIRES_BEFORE_ARRIVAL`, `NO_ROUTE`, `COLD_CHAIN_UNSUPPORTED`, `ROUTE_CAPACITY_EXCEEDED`, `ARRIVAL_AFTER_STOCKOUT`, `DONOR_RESERVE_BREACH`, `TARGET_STORAGE_UNAVAILABLE`.
- Never silently omit a relevant failure reason.

## 6.5 Procurement

Use reorder point and target-stock replenishment:

`ROP = forecastDailyDemand * (leadTimeDays + safetyStockDays)`

`targetStock = forecastDailyDemand * (leadTimeDays + targetCoverageDays)`

`recommendedOrderQty = max(0, targetStock - inventoryPosition)`

Define inventory position explicitly:
- usable on-hand stock;
- committed purchase receipts expected before need;
- approved/in-transit transfers expected before need;
- allocated outbound units subtracted;
- expired/quarantined stock excluded.

Pending proposals are not guaranteed supply. Do not call this calculation EOQ; classical EOQ requires ordering and holding cost inputs that are not modelled.

## 6.6 Network consistency after transfer

After a simulated accepted transfer:
- Decrease the exact source batch.
- Add the same batch identity/provenance and expiry to the recipient.
- Update proposal status exactly once.
- Derive aggregate inventory from batches.
- Recalculate all affected engines.
- Confirm network-wide quantity conservation, except explicit receipts/consumption/expiry.
- Reject negative quantities, duplicate batch identities and stale proposal versions.
- Repeated approval/dispatch requests must not apply the transfer twice.

---

# 7. AI rules

AI is optional and is not the supply decision engine.

## Deterministic mode

Always provide a rule-generated explanation from trusted calculation results. It must explain:
- Why a facility is at risk.
- Which stock/demand/lead-time facts support the result.
- Why a donor passed or failed.
- Why a quantity was capped.
- Why procurement remains necessary.

## Gemini mode

- API key only in server environment; never in Vite/client variables or localStorage.
- No key required for the core app.
- Keep AI request separate from initial analysis so the app renders immediately.
- Send only the minimum validated facts needed to explain a result.
- AI cannot invent or modify IDs, quantities, facilities, medicine identities, statuses or actions.
- Validate output with a strict schema and length bounds.
- Verify every mentioned ID and numeric value against trusted engine output.
- Reject malformed, incomplete, unsupported or contradictory output.
- On timeout, quota error, invalid output or provider outage, use deterministic explanation.
- Use a short timeout and bounded response size.
- Cache only validated explanations; use a bounded cache and stable canonical key.
- Never log API keys, full prompts or unnecessary inventory payloads.
- Render AI text as text, never as HTML.

---

# 8. Code quality rules — mandatory

Match MedBridge's actual quality intent: strict types, pure computation, small focused modules, zero lint warnings, deterministic tests and explicit architecture decisions. Do not cargo-cult line counts.

## TypeScript

- `strict: true`, `noImplicitAny: true`, `strictNullChecks: true`, `noUnusedLocals: true`, `noUnusedParameters: true`.
- No `any`. Use `unknown` at untrusted boundaries and narrow it.
- Avoid unchecked casts. Never cast just to silence a compiler error.
- Prefer discriminated unions for lifecycle states and result types.
- Use readonly inputs where practical.
- Avoid duplicated domain types and multiple sources of truth.
- Handle missing map lookups and array indices explicitly.
- Use one consistent type/interface convention.

## Module boundaries

- `shared/` contains only contracts genuinely used by frontend and server.
- `src/lib/compute/` contains pure domain algorithms only.
- `src/lib/validation/` contains domain/data validation.
- `src/features/` contains feature-specific UI and hooks.
- `src/components/` contains reusable presentation components.
- `src/services/` contains browser I/O such as API and local persistence.
- `server/` contains HTTP middleware/routes and server-only integrations.
- Scenario fixtures are separate from algorithms.
- No React import in compute modules.
- No browser import in server modules.
- No AI import in domain modules.
- Avoid circular imports and deep barrel chains.
- Do not create abstractions for hypothetical future requirements.

## File/function size

- Aim for approximately 100–160 lines per source file.
- 200 lines is the review threshold, not a reason to split mechanically.
- Most functions should be 30 lines or fewer.
- Longer functions are acceptable when a linear algorithm is clearer as one readable unit; explain the reason in review.
- One module should have one coherent responsibility.
- No giant `App.tsx`, `utils.ts`, `compute.ts`, context or route files.
- No one-line wrapper modules or artificial helper chains.

## Readability

- Use descriptive domain names such as `forecastDailyDemand`, `availableSurplusUnits`, `arrivalBeforeStockout`.
- Boolean names should read as predicates: `isEligible`, `supportsColdChain`.
- Keep comments for invariants, assumptions and non-obvious reasoning, not obvious line narration.
- No dead code, commented-out code, debug logs or untracked TODOs.
- Avoid clever one-liners where explicit steps are easier to review.
- Keep units in names when ambiguity is possible.

## React

- Components render and compose UI; domain calculations stay in pure engine modules.
- Hooks coordinate state/effects; they are not hidden business engines.
- Use local state first. Add context only for genuinely shared app state.
- No Redux or state-management dependency.
- Do not use `useMemo`/`useCallback` everywhere; use them for meaningful expensive derivations or stable boundaries.
- Use semantic HTML, native form controls and stable keys.
- Never use array indices as keys for mutable data.
- Separate UI state from domain state.
- Critical actions must not appear successful before state validation and commit.
- Every SVG visual needs accessible text/table equivalent.

## Backend

- Routes are thin: parse -> validate -> call service/engine -> map response.
- No business rules in route handlers.
- Validate path, query and body at the boundary.
- Reject unknown mutation fields.
- Enforce body limits and rate limits on expensive endpoints.
- Exact CORS origins only.
- Helmet with a CSP compatible with the actual app.
- Configure proxy trust only for the real deployment topology.
- One central safe error handler.
- Never return stack traces, file paths, raw provider errors or environment values.
- Never log secrets or full prompts/payloads.
- External calls require timeouts.
- Keep server-only packages out of the browser bundle.

## Dependencies

- Reuse React, Vite, TypeScript, Tailwind, Express, Vitest and Oxlint.
- Use Zod if it is selected as the single validation library for schemas; do not add competing validators.
- No charting library for v1; use native SVG and semantic tables.
- No ORM, database, Redis, map SDK or animation library.
- Add a package only when a concrete requirement cannot be met cleanly with the existing stack.
- Inspect package impact and keep lockfile committed.
- Remove unused dependencies.

## Repository quality gates

Every phase must leave the repository in a coherent state:
- `npm run lint` — zero warnings and zero errors.
- `npm run build` — production build succeeds.
- `npm run test:run` — all tests pass.
- TypeScript strict build/typecheck succeeds.
- No secrets in client bundle.
- No unrelated refactors.
- Update `docs/DECISIONS.md` when an architectural trade-off changes.
- Update tests whenever a bug is fixed or a domain rule changes.

---

# 9. Security rules

Treat browser input, localStorage, URL parameters, API requests, upstream data and AI output as untrusted.

## Browser/data safety

- Validate localStorage after parsing. JSON parsing alone is not validation.
- Version storage keys/schema.
- Bound arrays, strings and numeric values.
- Validate IDs, references, dates, duplicate entities and batch reconciliation.
- Recover safely from corrupt or unavailable storage.
- Do not persist secrets or patient data.
- No patient-identifiable data in fixtures.
- Never inject user/model text with `innerHTML` or equivalent.
- Do not expose API secrets in client assets.

## API safety

- Helmet and restrictive CSP.
- Exact allowlisted CORS origins.
- Small JSON body limit sized to actual scenario needs.
- Strict schemas and bounded values.
- Rate-limit AI and expensive endpoints.
- Timeouts for all external calls.
- Generic client errors; safe structured logs.
- Correct proxy trust configuration.
- No broad origin suffix checks.
- No raw error object logging.

## Action safety

- Revalidate at action time.
- Reject stale proposal versions.
- Enforce exact batch quantity, donor reserve, route, expiry and arrival constraints.
- Apply source and destination updates as one state transition.
- Make approval/dispatch idempotent.
- Verify network quantity conservation.
- All demo actions must be labelled simulated.

## AI safety

- Server-side key only.
- User text is untrusted context, never system instruction.
- Strict output schema and length limits.
- Verify IDs and numbers against the deterministic result.
- Invalid AI output is discarded, not repaired by guessing.
- Deterministic fallback always available.

---

# 10. Testing rules

Test business invariants, not just code execution or line coverage.

## Required calculation tests

**Stockout**
- EMA known values and alpha boundary.
- Empty history.
- Zero demand and zero stock.
- Negative/non-finite/huge inputs.
- Stockout before/at/after lead time.
- Inbound receipt before and after projected shortage.
- Short vs long history confidence.

**Expiry**
- FEFO ordering and stable tie-break.
- Single and multiple batches.
- Overlapping expiry dates.
- Consumption applied once across all batches.
- Expired batch excluded.
- At-risk quantity never exceeds batch quantity.

**Redistribution**
- Exact medicine match.
- Donor reserve preserved.
- Selected batch cap.
- Multiple donor batches.
- Cold-chain/storage mismatch.
- Missing route.
- Route capacity cap.
- Expiry during transit/handling.
- Arrival after recipient stockout.
- Multiple recipients sharing donor supply.
- No double allocation.
- Deterministic proposal ordering.
- Every rejection reason code.

**Procurement**
- ROP and target stock.
- Incoming receipt timing.
- Pending vs approved/in-transit transfer.
- Outbound allocations.
- Zero demand.
- No negative order quantity.
- No EOQ mislabelling.

## Required state/API/UI tests

- Approval exactly once.
- Stale proposal rejection.
- Source and destination batch provenance preserved.
- Quantity conservation.
- Recalculation after transfer.
- Invalid localStorage recovery.
- Invalid API schemas and unknown mutation fields.
- Oversized payload, disallowed CORS, rate limit and generic 500.
- AI timeout/outage/invalid JSON/hallucinated ID or quantity fallback.
- No secret in frontend bundle.
- Full core workflow without AI.
- Keyboard navigation, focus, labels, contrast and reduced motion.
- SVG accessible equivalent.

Do not chase coverage with meaningless tests. Core safety invariants require positive and negative tests. Every discovered bug becomes a regression test.

---

# 11. Canonical repository shape

Use this as a starting point; do not create empty folders before they are needed.

```text
medflow/
├── src/
│   ├── app/
│   ├── components/
│   │   ├── layout/
│   │   └── shared/
│   ├── features/
│   │   ├── overview/
│   │   ├── facilities/
│   │   ├── medicines/
│   │   └── decisions/
│   ├── hooks/
│   ├── lib/
│   │   ├── compute/
│   │   ├── validation/
│   │   ├── constants/
│   │   └── format/
│   ├── services/
│   ├── types/
│   ├── styles/
│   └── main.tsx
├── server/
│   ├── routes/
│   ├── middleware/
│   ├── services/
│   ├── app.ts
│   └── index.ts
├── shared/
│   └── contracts/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── ui/
├── docs/
│   ├── MEDFLOW_RULES.md
│   ├── PHASE_STATUS.md
│   ├── DECISIONS.md
│   ├── TESTING.md
│   └── SECURITY.md
└── README.md
```

Do not force this exact structure if the existing repository has a better equivalent. Preserve a simple structure and explain any deviation.

---

# 12. Phase completion protocol

Before every phase:
1. Re-open and read this entire `MEDFLOW_RULES.md`. Do not rely on memory, previous chat context or a summary.
2. Inspect the current repository and the relevant source files. Never assume a prior phase was implemented exactly as intended.
3. Read `docs/PHASE_STATUS.md` and `docs/DECISIONS.md` if present.
4. Identify the exact scope and exit criteria for the current phase.
5. List assumptions or conflicts before coding. Do not silently invent requirements.
6. Make only changes needed for this phase.

At the end of every phase:
1. Run lint, typecheck/build and all relevant tests.
2. Fix failures caused by the phase; do not hide, skip or weaken tests.
3. Inspect the diff for unrelated changes, duplicate logic, dead code and unnecessary dependencies.
4. Update `docs/PHASE_STATUS.md` with completed work, files changed, tests run/results, known limitations and the next phase.
5. Update `docs/DECISIONS.md` if a real architectural decision was made.
6. Report exact commands and actual outcomes. Never claim a test passed unless it was run and passed.
7. Stop. Do not begin the next phase unless explicitly instructed.

If the repository or requirements contradict this document, stop and report the contradiction with evidence. Do not silently reinterpret the product or rewrite the rules. A change to this constitution requires explicit approval.

---

# 13. Non-negotiable invariants

1. The app works without Gemini, API keys, accounts or a database.
2. The deterministic engine owns all calculated facts and recommendations.
3. AI only explains verified results.
4. No expired or unsuitable batch can be transferred.
5. A donor cannot be reduced below its protected reserve by generated proposals.
6. A transfer cannot exceed the selected batch quantity or route capacity.
7. A transfer is not proposed if it arrives too late to prevent the recipient's projected shortage.
8. The same units cannot be promised to multiple recipients.
9. Batch totals are the source of truth and inventory always reconciles.
10. Pending transfers are not guaranteed inbound supply.
11. Accepted transfers preserve batch identity and expiry provenance.
12. All state-changing actions are validated, version-aware and idempotent.
13. Simulated data and actions are never presented as live activity.
14. No unnecessary dependencies, abstractions, pages or features.
15. Every phase begins by rereading this document and ends with verified tests and an updated phase status.

**Definition of quality:** a small codebase where every important number is traceable, every transfer obeys explicit constraints, every failure has a safe fallback, and every implementation decision is easy to review.
