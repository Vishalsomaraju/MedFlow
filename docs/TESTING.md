# Testing Strategy, Coverage & Accessibility Manifest — MedFlow

**Status:** Phase 9.1 Verification Complete (`70/70` tests passing across `13` suites; `92.55%` line/statement coverage across measured `src/` and `server/` modules)  
**Constitutional Reference:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §10

---

## 1. Test Pyramid
- `tests/unit/` — Pure deterministic domain invariants (stockout EMA/confidence/null-demand, FEFO timeline expiry, 11-constraint redistribution + rejection codes + competing-batch policy, time-phased procurement & bridge-shortage math, safe inventory simulation mutations, transfer lifecycle & conservation, strict validation, scenario-derived `localStorage` `v2` restoration).
- `tests/integration/` — Express 5 perimeter security, server-side fact recomputation, relational AI schema/entity/number/date/status verification, timeout/outage fallback, rate limit, `16kb` payload limit, exact CORS, Gemini HTTP transport (`fetch`), and CWE-209 safe errors.
- `tests/ui/` — Standalone startup, 4-destination workflows, interactive simulation controls inside Facilities, confirmed destructive reset, `localStorage` corrupt-state recovery & write-failure warning visibility, non-blocking explanation fallback + strict HTTP 200 payload checks, and semantic SVG screen-reader equivalents.

## 2. Active Suites (`13` Files, `70` Tests)
- `tests/unit/stockoutEngine.test.ts` (`7` tests) — EMA calculation (`alpha = 0.35` and `1.0`), benchmark/regional scenarios, empty history (`unknown_demand`), zero demand (`no_demand`), zero stock, expired batch exclusion, committed vs uncommitted/late/past-due inbound receipts, lead-time risk thresholds, confidence separation, and `RangeError` guards.
- `tests/unit/expiryEngine.test.ts` (`7` tests) — Single-batch boundaries, multi-batch FEFO timeline without expired-unit timeline drift, same-day `batchId` tie-break, high-demand single-pass consumption, zero demand, empty demand history, already-expired batch quarantine, unknown-expiry conservative exclusion (`VerifyBatchExpiry` / `UNKNOWN_EXPIRY_DATE`), fractional value rounding, input immutability, and `RangeError` guards.
- `tests/unit/redistributionEngine.test.ts` (`8` tests) — Benchmark 5-proposal & Regional 4-proposal outcomes, all 11 hard constraints in pass/fail states, named `donorSafetyBufferDays`, batch-level cap, multi-recipient reservation without double allocation, active proposal reservations, wastage-prevention-weighted competing-batch policy verification, and unknown-expiry batch rejection (`BATCH_EXPIRY_UNKNOWN`).
- `tests/unit/procurementEngine.test.ts` (`5` tests) — ROP and target-stock replenishment (zero EOQ mislabelling), time-phased supply projection across receipts before stockout / exactly at stockout boundary / between stockout and lead time / after lead time, chronological multi-receipt evaluation, approved transfers arriving before vs. after stockout, `bridgeShortage` calculation, actionable bridge response classification (`expedite_existing_receipt`, `emergency_redistribution`, `emergency_bridge_procurement` without fabricated pricing), pending `'proposed'` transfer exclusion, outbound subtraction, and zero/unknown demand handling.
- `tests/unit/inventorySimulation.test.ts` (`7` tests) — Immediate and scheduled shipment receipts, future receipts held unusable until simulated arrival date, duplicate batch ID & invalid input rejection, FEFO multi-batch consumption preserving expired batches and prior history, preservation of `'dispatched'` in-transit transfers across date/shipment/consumption/demand mutations, revalidation & `'stale'` marking of invalidated `'approved'` proposals, non-mutating demand observation appends, and conservative `expiryDate: null` promotion without fabricating `+90d`.
- `tests/unit/transferLifecycle.test.ts` (`7` tests) — Legal `proposed -> approved -> dispatched -> received` and `reject` transitions, donor batch deduction into `inTransitTransfers` on `dispatch` + preservation across concurrent receipts, illegal transition blocking, repeated action idempotency, stale version rejection, prior `received` history retention, donor surplus reallocation upon rejection, provenance preservation, and conservation.
- `tests/unit/scenarioValidation.test.ts` (`5` tests) — Valid benchmark/regional scenarios & policy defaults, rejects `currentStock` drift, duplicate IDs, invalid ISO dates, self-routes, non-simulated flags, unsupported currencies, and checks exact medicine identity.
- `tests/unit/storageService.test.ts` (`5` tests) — `v2` minimal override persistence, scenario-derived regeneration via `restoreScenarioWithOverrides`, retention of `inTransitTransfers` & `received` batch provenance after reload without duplication or double-deduction, rejection of corrupt JSON, legacy `v1` schemas, tampered full proposals, invalid `inTransitTransfers`, unknown/duplicate/stale/illegal overrides, tampered batch IDs/expiries, and multi-proposal over-allocation prevention.
- `tests/integration/health.test.ts` (`2` tests) — Express 5 `createApp()` `/api/health`, Helmet headers, absence of wildcard CORS, and JSON 404 handling.
- `tests/integration/explanationsApi.test.ts` (`6` tests) — Server-side scenario recomputation without Gemini key, `proposalOverrides` recalculation, unknown-field `400` rejection, `>16kb` payload `413`, exact CORS allowlist `403`, rate limit `429`, and generic CWE-209 `500`.
- `tests/integration/aiGuardrails.test.ts` (`4` tests) — Grounded relational & metric-role Gemini JSON + cache hit, rejection of swapped metrics (`transferUnits` vs donor stock, stock held vs order qty, cover days vs lead time, ROP vs target, cost vs order qty), wrong-facility numbers, wrong-medicine proposals, wrong-batch quantities, contradictory transfer statuses, unsupported dates, hallucinated facilities/proposals, comma-split `1,000`, unexpected fields, excessive output, malformed JSON, HTML, and clinical substitution; timeout/outage fallback and mocked-fetch `createFetchGeminiTransport` execution without secret logging.
- `tests/ui/appShell.test.tsx` (`1` test) — App shell identity, simulated notice, non-clinical disclaimer, semantic landmarks, skip-link `tabIndex="-1"` target, and SVG screen-reader table twins.
- `tests/ui/workflow.test.tsx` (`6` tests) — End-to-end Benchmark workflow (`Overview -> Facilities -> Medicines -> Decisions`), interactive Simulation Controls inside Facilities, `Approve -> Dispatch -> Receive & Move Batch`, two-step `Reset simulation -> Confirm reset`, Regional cold-chain/arrival rejections, corrupt `localStorage` alert recovery, non-blocking write-failure `Persistence warning`, Urgent Bridge Shortage visibility when `recommendedOrderUnits === 0`, and strict HTTP 200 API response rejection + offline fallback.

## 3. Measured Coverage Summary (Phase 9.1, `@vitest/coverage-v8`)
Measured via `npm run test:coverage` with `coverage.include = ['src/**/*.{ts,tsx}', 'server/**/*.ts']` and `coverage.exclude = ['src/main.tsx', 'src/vite-env.d.ts', 'server/index.ts']`:
- **All Measured Files:** `92.55%` Statements | `76.94%` Branches | `89.05%` Functions | `92.55%` Lines
- **Domain Core (`src/lib/compute/`):** `92.76%` Statements | `82.56%` Branches | `97.22%` Functions | `92.76%` Lines
- **Backend Gateway (`server/`):** `app.ts` `89.79%`, `config.ts` `90.32%`, `security.ts` `90.42%`, `explanations.ts` `91.66%`, `explanationService.ts` `94.44%`, `geminiClient.ts` `93.44%`, `explanationValidator.ts` `88.44%`
- **Frontend UI & Services:** `App.tsx` `100%`, `AppShell.tsx` `99.38%`, `FacilitiesView.tsx` `95.78%`, `SimulationControls.tsx` `100%`, `MedicinesView.tsx` `100%`, `DecisionsView.tsx` `99.29%`, `OverviewView.tsx` `97.91%`, `storageService.ts` `87.75%`, `apiService.ts` `71.42%`

## 4. Accessibility Verification Audit

| Area | Verification Method & What Was Checked |
|---|---|
| **Keyboard Navigation & Focus** | Code inspection + DOM attribute tests (`appShell.test.tsx`): native `<button>`, `<select>`, `<input>`, `<a href="#main-content">` skip link targeting `<main id="main-content" tabIndex={-1}>`, and global `:focus-visible` outline rule (`2px solid #34d399`) in `src/styles/index.css`. |
| **Semantic Headings & Labels** | Verified `<h1>`–`<h4>` hierarchy across all 4 destinations (`Overview`, `Facilities`, `Medicines`, `Decisions`), `<nav aria-label="Primary destinations">`, `aria-current="page"`, explicit `<label htmlFor>` on all form/filter controls, and `aria-expanded` / `aria-controls` on disclosures. |
| **Table Accessibility** | Semantic `<table>`, `<thead>`, `<th scope="col">`, and `aria-label` on screen-reader and nested FEFO breakdown tables. |
| **Risk Beyond Colour** | `RiskBadge` and `TransferStatusBadge` render distinct geometric symbols (`▲`, `◆`, `●`, `✓`, `?`, etc.) plus explicit text labels alongside color classes. |
| **SVG Screen-Reader Twins** | `RunwayChartSvg` pairs `aria-hidden="true"` SVG with an `sr-only` `<table>` (`verified in appShell.test.tsx`); `NetworkTopologySvg` pairs `aria-hidden="true"` SVG with an `sr-only` structured summary list. |
| **Reduced Motion & Narrow Viewport** | `@media (prefers-reduced-motion: reduce)` rule present in `src/styles/index.css`; `overflow-x-auto` table wrappers and `grid-cols-1 sm:grid-cols-2` responsive grids verified by source inspection. **Note:** Computed CSS layout, real browser keyboard scrolling, and rendered contrast ratios were inspected statically rather than in a live browser/`axe-core` runner because Vitest runs under `jsdom`. |

## 5. Quality Gate Commands
```bash
npm run lint
npm run typecheck
npm run test:run
npm run test:coverage
npm run build
```
