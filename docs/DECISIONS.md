# MedFlow — Architecture & Domain Policy Decisions (`DECISIONS.md`)

> **Document Role:** Authoritative record of Phase 0–9 domain assumptions, named policy defaults, and architectural trade-offs aligned with [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md).

---

## ADR-001: Frontend-First Architecture with Shared Pure Domain Core & Optional Express API
* **Status:** Accepted
* **Context:** MedFlow must open directly into a useful simulation with zero registration, zero database, and zero mandatory Gemini key, while still supporting optional server-side AI phrasing without trusting browser-calculated telemetry (MedBridge weakness #1).
* **Decision:** Build one shared pure TypeScript domain core (`src/lib/compute/` + `shared/contracts/`) consumed directly by the React 19 + Vite UI for instant local recalculation AND imported by an optional Express 5 server (`server/`) that independently reconstructs and verifies scenario facts before calling Gemini or generating a deterministic explanation.
* **Consequences:**
  * Browser works 100% standalone offline or without Express/Gemini.
  * Backend never trusts client-supplied `daysOfCover`, `atRiskWastageUnits`, or proposal summaries; it validates raw scenario state and recomputes facts via the shared pure engine.

---

## ADR-002: Fixed Scenario Reference Date & Pure Time Inputs
* **Status:** Accepted
* **Context:** Using `Date.now()` inside domain calculations makes expiry and arrival tests non-deterministic across calendar days.
* **Decision:**
  * Set `referenceDate = "2026-01-15"` (ISO-8601 date string) in scenario definitions.
  * Store all batch `expiryDate` and receipt `expectedArrivalDate` values as ISO-8601 `"YYYY-MM-DD"` strings.
  * Pass `referenceDate` explicitly into pure compute functions; `Date.now()` is forbidden in `src/lib/compute/`.
  * Compute days via UTC midnight difference: `daysBetween(referenceDate, targetDate) = Math.round((Date.parse(targetDate + "T00:00:00Z") - Date.parse(referenceDate + "T00:00:00Z")) / 86_400_000)`.
* **Consequences:** Deterministic, reproducible calculations across all timezones and test runs.

---

## ADR-003: Single Consistent Display Currency (`USD`) with Currency-Neutral Domain Fields
* **Status:** Accepted
* **Context:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §5 requires selecting one display currency consistently with no hidden currency assumptions. MedBridge used `unitCostUsd` / `transferCostUsd` / `estimatedLossUsd` alongside `$28`, `$35`, `$42`, `$18`, `$44`, `$26`.
* **Decision:**
  * Standardize scenario currency to `"USD"` (`currency: "USD"` in scenario metadata).
  * Use currency-neutral numeric property names (`unitCost`, `transferCost`, `estimatedLoss`, `estimatedOrderCost`) paired with explicit scenario `currency` metadata and `Intl.NumberFormat` formatting (`$28.00` or `$28`).
* **Consequences:** Consistent USD display throughout UI, tables, and tests with zero hidden USD suffix assumptions if another scenario currency is ever introduced later.

---

## ADR-004: Integer Countable Quantities & Batch-Derived Aggregate Stock
* **Status:** Accepted
* **Context:** MedBridge stored both `currentStock` and `batches[]`, allowing them to drift out of sync (MedBridge weakness #6).
* **Decision:**
  * `batches[]` is the single source of truth for on-hand stock.
  * All batch quantities (`quantityUnits`), transfer quantities (`transferUnits`), and order recommendations (`recommendedOrderUnits`) are **non-negative integers**.
  * Each `Medicine` carries an explicit countable `unit` label (`"vials"`, `"pens"`, `"ampoules"`).
  * `usableStockUnits` is always derived by summing `quantityUnits` of unexpired batches (`expiryDate > referenceDate`, i.e., `daysUntilExpiry > 0`). Expired batches (`daysUntilExpiry <= 0`) are excluded from `usableStockUnits` and flagged separately as expired stock.
* **Consequences:** Zero divergence between batch records and facility totals; expired stock can never silently inflate usable runway or be transferred.

---

## ADR-005: Exact Medicine Identity Fields & Matching Rule
* **Status:** Accepted
* **Context:** MedBridge lacked `strength` and `dosageForm` and risked loose display-name matching.
* **Decision:**
  * Canonical `Medicine` fields: `id`, `name`, `strength`, `dosageForm`, `unit`, `storageRequirement` (`"ambient" | "refrigerated"`), `leadTimeDays`, `unitCost`.
  * Omit `criticality` / `criticalityWeight` in v1 because documented allocation urgency uses shortage risk tier and projected stockout days directly ([`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §5: "Add criticality only if a documented rule actually uses it").
  * Redistribution hard constraint #1 requires exact `medicineId` match AND verified equivalence of `(name, strength, dosageForm, unit, storageRequirement)` — never fuzzy or display-name matching, and never clinical substitution.
* **Consequences:** Prevents cross-strength or cross-dosage-form mismatches; strictly non-clinical supply accounting.

---

## ADR-006: Demand Forecasting, Rounding & Non-Numeric Edge States
* **Status:** Accepted
* **Context:** MedBridge returned arbitrary `999` for zero demand and threw/hid short-history confidence.
* **Decision:**
  * Retain EMA (`alpha = 0.35`, named policy input `emaAlpha`) as the primary transparent forecast method, alongside simple arithmetic mean (`avgDailyConsumption`) for comparison.
  * Round `forecastDailyDemand` and `avgDailyConsumption` to **2 decimal places** (`roundTo(val, 2)`), and `daysOfCover` to **1 decimal place** (`roundTo(usableStock / forecastDailyDemand, 1)`).
  * Integer threshold quantities (`protectedReserveUnits`, `reorderPointUnits`, `targetStockUnits`, `recipientTargetUnits`) use `Math.ceil(forecastDailyDemand * days)`.
  * Integer `availableSurplusUnits` uses `Math.max(0, Math.floor(usableStock - protectedReserveUnits - alreadyAllocatedOutboundUnits))`.
  * **Edge states:**
    * Empty `dailyConsumptionHistory` (`length === 0`): return explicit `status: "unknown"` (`forecastDailyDemand: null`, `daysOfCover: null`, `forecastConfidence: "none"`, `riskLevel: "Unknown"`) instead of silently inventing demand.
    * Zero demand (`forecastDailyDemand === 0`): return explicit `status: "no_demand"` (`daysOfCover: null`, `riskLevel: "Healthy"`) — never `999`.
    * Negative or non-finite inputs: rejected immediately via validation / `RangeError`.
  * **Confidence tiers** (separate from risk severity): `< 7` days = `"low"`, `7..13` days = `"medium"`, `>= 14` days = `"high"`.
* **Consequences:** Transparent, hand-verifiable arithmetic with zero magic `999` sentinels.

---

## ADR-007: Lead-Time, Transit-Time, Handling Buffer & Safety-Buffer Policy Defaults
* **Status:** Accepted
* **Context:** MedBridge hard-coded `+7` donor reserve, `+5` ROP safety days, `+21` target days, `+10` redistribution days, and `24h` expiry buffer as magic numbers inside compute functions (MedBridge weakness #14).
* **Decision:** Centralize all policy inputs in a single documented `PolicyConfig` contract with explicit defaults:

| Parameter | Default | Units | Meaning & Rationale |
|---|---|---|---|
| `emaAlpha` | `0.35` | ratio `(0, 1]` | EMA smoothing weight retaining MedBridge baseline. |
| `shortHistoryThresholdDays` | `7` | days | Minimum history days for `"medium"` confidence (`>= 14` for `"high"`). |
| `stockoutCriticalFloorDays` | `4` | days | Minimum days-of-cover threshold for `Critical` risk. |
| `stockoutCriticalLeadTimeFactor` | `0.7` | ratio | `Critical` if `daysOfCover <= max(4, leadTimeDays * 0.7)`. |
| `stockoutWarningBufferDays` | `3` | days | `Warning` if `daysOfCover <= leadTimeDays + 3` (flags shortage before lead time). |
| `stockoutWatchBufferDays` | `10` | days | `Watch` if `daysOfCover <= leadTimeDays + 10`; otherwise `Healthy`. |
| `donorSafetyBufferDays` | `7` | days | `protectedReserveUnits = ceil(demand * (leadTimeDays + 7))`. Preserves donor's full replenishment lead time plus 7-day buffer. |
| `redistributionTargetBufferDays` | `10` | days | Recipient redistribution target horizon `leadTimeDays + 10`. |
| `handlingBufferHours` | `24` | hours (`1.0` day) | Receiving, QA inspection, and cold-chain/shelf put-away time at destination. |
| `minPostHandlingShelfLifeDays` | `2` | days | Minimum usable shelf life batch must retain *after* transit + handling: `daysUntilExpiry - (transitHours + handlingBufferHours) / 24 >= 2`. |
| `arrivalSafetyMarginDays` | `1` | days | Minimum margin before recipient projected stockout: `(transitHours + handlingBufferHours) / 24 + 1 <= recipientDaysOfCover`. |
| `minTransferUnits` | `1` | units | Minimum transferable integer quantity. |
| `procurementSafetyStockDays` | `5` | days | `ROP = ceil(demand * (leadTimeDays + 5))`. |
| `procurementTargetCoverageDays` | `21` | days | `targetStock = ceil(demand * (leadTimeDays + 21))`. |
| `expiryUrgentWindowDays` | `7` | days | Expiry within `7` days with projected wastage triggers `UrgentIntervention` (`Critical`). |
| `expiryNearWindowDays` | `30` | days | Expiry within `30` days triggers `RedistributeBeforeExpiry` (`Warning`) when wastage > 0 or `PrioritizeFefo` (`Watch`). |

* **Lead-Time vs Transit-Time Semantics:**
  * `leadTimeDays` (on `Medicine`): external supplier procurement lead time in days.
  * `transitHours` (on `TransportRoute`): inter-facility courier transit duration in hours, explicitly converted via `transitDays = transitHours / 24`.
  * `effectiveDeliveryDays = (transitHours + handlingBufferHours) / 24` represents elapsed days from dispatch until transferred units are shelf-ready at the recipient.

---

## ADR-008: Accurate Cumulative FEFO Expiry Timeline
* **Status:** Accepted
* **Context:** MedBridge's `expiryEngine.ts` incremented `cumulativeLagDays += batch.quantity / rate` even when part of a batch expired unused, shifting subsequent batches further out in time than physically occurs.
* **Decision:**
  * Sort unexpired batches (`daysUntilExpiry > 0`) by `expiryDate` ascending, then `batch.id` ascending.
  * Track `currentDay = 0` across the facility's medicine timeline.
  * For each batch:
    1. `availableWindowDays = Math.max(0, batch.daysUntilExpiry - currentDay)`
    2. `consumedBeforeExpiry = Math.min(batch.quantityUnits, forecastDailyDemand * availableWindowDays)`
    3. `atRiskWastageUnits = Math.max(0, Math.floor(batch.quantityUnits - consumedBeforeExpiry))`
    4. Advance `currentDay += forecastDailyDemand > 0 ? consumedBeforeExpiry / forecastDailyDemand : 0`
* **Consequences:** Facility demand is applied strictly once across all batches, `currentDay` advances only by actually consumed units, and `atRiskWastageUnits` never exceeds `batch.quantityUnits`.

---

## ADR-009: Deterministic Multi-Recipient Redistribution & Explicit Rejection Codes
* **Status:** Accepted
* **Context:** MedBridge picked only the earliest batch as a shortcut, did not cap transfer quantity by the selected batch's quantity, and did not reserve allocated donor units across recipients (MedBridge weaknesses #2, #3, #4, #8).
* **Decision:**
  * Sort at-risk recipients (`Critical` before `Warning`, then `daysOfCover` ascending, then `facilityId`, `medicineId`).
  * Evaluate candidate donors and each donor's unexpired batches in FEFO order (`expiryDate` asc, `batch.id` asc).
  * Enforce all 11 hard constraints from [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §6.4 before scoring.
  * **Candidate Selection Policy:** After all hard safety constraints pass, rank safe candidates using **wastage-prevention-weighted feasibility selection** (`urgencyScore + expiryPreventionScore + shelfLifeScore - transitPenalty` descending), with **FEFO (`daysUntilExpiry` ascending)** as the primary deterministic tie-breaker. A score can never make an unsafe candidate eligible.
  * `transferUnits = Math.min(remainingRecipientGap, donorAvailableSurplus, batchRemainingQty, routeRemainingCapacity)`.
  * Immediately reserve `transferUnits` from donor surplus, the exact batch's remaining quantity, and the directed route's remaining capacity (`routeRemainingCapacity`) before evaluating further batches or recipients.
  * Emit structured rejection diagnostics using canonical codes:
    `IDENTITY_MISMATCH`, `INSUFFICIENT_SURPLUS`, `DONOR_RESERVE_BREACH`, `BATCH_EXPIRED`, `BATCH_QUANTITY_TOO_LOW`, `BATCH_EXPIRES_BEFORE_ARRIVAL`, `TARGET_STORAGE_UNAVAILABLE`, `NO_ROUTE`, `COLD_CHAIN_UNSUPPORTED`, `ROUTE_CAPACITY_EXCEEDED`, `ARRIVAL_AFTER_STOCKOUT`.
* **Consequences:** Zero double-allocation, zero batch over-draw, zero donor reserve breach, and complete auditability of every rejected donor/batch/route.

---

## ADR-010: Transfer Proposal Lifecycle, Provenance & Target-Stock Procurement
* **Status:** Accepted
* **Context:** MedBridge created synthetic `XFER-...` batches with a hard-coded `18d` expiry and counted unapproved proposals in procurement (MedBridge weaknesses #7, #9, #10).
* **Decision:**
  * Explicit 6-state status lifecycle: `proposed | approved | dispatched | received | rejected | stale`.
  * **Allowed transitions:**
    * `proposed -> approved | rejected | stale`
    * `approved -> dispatched | received | rejected | stale`
    * `dispatched -> received | stale`
    * Terminal states (`received`, `rejected`, `stale`) cannot be re-applied.
  * **Inventory commitment & time-phased horizon:**
    * `proposed`: reserves donor outbound surplus for multi-recipient allocation conflict prevention, but is **NOT** counted as guaranteed inbound supply for recipient procurement (`MEDFLOW_RULES.md` §6.5).
    * `approved` / `dispatched` & `committed` receipts: bucketed chronologically into **pre-stockout** (`arrivalDays < runningStockoutDay`) vs. **post-stockout within target horizon** (`arrivalDays <= leadTimeDays + targetCoverageDays`). Receipts arriving after projected stockout satisfy wider horizon target stock without masking an earlier shortage; when pre-stockout supply runs out before the earliest post-stockout arrival (or before `leadTimeDays`), `bridgeShortage` computes the exact pre-arrival bridge gap (`ceil(gapDays * demand)`).
    * `received`: executes an atomic state transition — decrements the exact source `batch.id` at donor and adds/merges the exact `(batchId, medicineId, expiryDate)` provenance at recipient, increments `scenarioVersion`, retains prior `received` history, and triggers full engine recalculation.
    * Repeated `approve` / `dispatch` / `receive` calls on the same proposal/version are strictly idempotent or rejected if `stale`.
  * **Procurement terminology:** Explicitly termed **Target-Stock Replenishment (`ROP` + `targetStock`)** — never labelled EOQ.

---

## ADR-011: Versioned Local Persistence & Security Boundaries
* **Status:** Accepted
* **Context:** Client `localStorage` and API inputs are untrusted boundaries.
* **Decision:**
  * Persist active simulation in `localStorage` under versioned schema v2 keys (`medflow:simulation:v2:<scenarioId>` and `medflow:activeScenario:v2`). Store only validated `scenario` state plus minimal `proposalOverrides` (`id`, `status`, `scenarioVersion`) — never store authoritative full `TransferProposal` objects. Older v1 keys/schemas are cleared and reset rather than silently reinterpreted.
  * Validate parsed JSON with dependency-free structural TypeScript type guards (`src/lib/validation/`) enforcing bounded lengths/ranges, ISO dates, duplicate checks, and cross-references, followed by `restoreScenarioWithOverrides` regenerating proposals from batch inventory before matching overrides; recover to bundled default scenario on failure with a visible recovery banner, and warn visibly if `localStorage` writes fail.
  * Server Express 5 API: Helmet CSP, exact CORS origin allowlist (default `http://localhost:5173`), `16kb` JSON payload limit, rate limit on `/api/explanations`, strict unknown-field rejection, server-side Gemini timeout + relational entity/number/date/status verification against recomputed facts, bounded SHA-256 cache, and generic CWE-209 error responses.
