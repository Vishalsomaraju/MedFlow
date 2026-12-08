# Phase Status — MedFlow

**Current Phase:** Phase 9.1 — Final Correctness Patch  
**Phase Status:** Complete — All Phase 0–9.1 gates passed; stopped after Phase 9.1  
**Constitutional Document Re-read:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) (lines 1–705)

---

## 1. Phase Progression Summary

| Phase | Scope | Status |
|---|---|---|
| **Phase 0** | Repository reconnaissance, requirements lock, Benchmark/Regional specs & ADR defaults | Complete |
| **Phase 1** | React 19 + Vite 6 + Tailwind v4 + strict TypeScript + Express 5 + Oxlint + Vitest foundation | Complete |
| **Phase 2** | Pure Stockout EMA engine, scenario validation & canonical types | Complete |
| **Phase 3** | Batch-level cumulative FEFO expiry engine | Complete |
| **Phase 4** | 11-constraint redistribution engine, donor reserve & deterministic allocation | Complete |
| **Phase 5** | Target-stock procurement engine & atomic batch-preserving transfer lifecycle | Complete |
| **Phase 6** | Minimal 4-destination React frontend, versioned `localStorage`, accessible SVGs & twins | Complete |
| **Phase 7** | Thin Express 5 `/api/explanations`, server-side recomputation & optional grounded Gemini fallback | Complete |
| **Phase 8** | Final domain, security, accessibility, performance, coverage, deployment & README audit | Complete |
| **Phase 9** | Persisted override restoration, time-phased procurement, relational AI grounding, module split, simulation controls, API/storage hardening & doc consistency | Complete |
| **Phase 9.1** | Active transfer preservation (`inTransitTransfers` + `stale` revalidation), actionable bridge shortages, metric-level AI grounding, `MEDFLOW_RULES.md` tracking, conservative unknown batch expiry (`null`) | Complete |

---

## 2. Phase 9 Workstreams Completed

* **Priority One — Persisted Proposal Validation (`v2`):**
  * [`persistedStateValidator.ts`](../src/lib/validation/persistedStateValidator.ts), [`storageService.ts`](../src/services/storageService.ts), [`transferLifecycle.ts`](../src/lib/compute/transferLifecycle.ts), [`useScenarioSimulation.ts`](../src/hooks/useScenarioSimulation.ts): Replaced stored full `TransferProposal[]` arrays with minimal `schemaVersion: 2` (`medflow:simulation:v2:*`) `{ scenario, proposalOverrides }`. Restoration calls `restoreScenarioWithOverrides` to regenerate proposals from batches first, verify versions and sequential transitions, reject tampered/unknown/duplicate/stale/illegal or legacy `v1` data, and retain `received` batch provenance in physical inventory and receipt history across subsequent commits.
* **Priority Two — Time-Phased Procurement & Bridge Shortages:**
  * [`procurementPosition.ts`](../src/lib/compute/procurementPosition.ts), [`procurementEngine.ts`](../src/lib/compute/procurementEngine.ts), [`procurement.ts`](../shared/contracts/procurement.ts), [`DecisionsView.tsx`](../src/features/decisions/DecisionsView.tsx): Separated current usable stock, supply before projected stockout, supply after stockout within the `leadTimeDays + targetCoverageDays` horizon, `approved`/`dispatched` transfers, `proposed` transfers (excluded), outbound allocations, and expired stock; computed exact `bridgeShortage` quantities when committed supply arrives too late to prevent an early shortage.
* **Priority Three — Relational AI Fact Grounding:**
  * [`trustedFacts.ts`](../src/lib/compute/trustedFacts.ts), [`explanation.ts`](../shared/contracts/explanation.ts), [`explanationValidator.ts`](../server/validators/explanationValidator.ts), [`geminiClient.ts`](../server/services/geminiClient.ts), [`explanationService.ts`](../server/services/explanationService.ts): Enforced per-entity relational grounding per explanation statement (facility/medicine/batch/proposal bindings, proposal status non-contradiction, general uppercase-hyphenated ID check, and comma/signed number parsing) instead of global allowlist matching alone.
* **Priority Four — Module Refinement & Policy Audit:**
  * Extracted [`redistributionState.ts`](../src/lib/compute/redistributionState.ts) from [`redistributionEngine.ts`](../src/lib/compute/redistributionEngine.ts) and [`procurementPosition.ts`](../src/lib/compute/procurementPosition.ts) from [`procurementEngine.ts`](../src/lib/compute/procurementEngine.ts). Audited and documented wastage-prevention-weighted safe candidate selection (with FEFO tie-breaking) in [`DECISIONS.md`](DECISIONS.md) with a competing-batch regression test.
* **Priority Five — Safe Inventory Simulation Controls:**
  * Added [`inventorySimulation.ts`](../src/lib/compute/inventorySimulation.ts) and [`SimulationControls.tsx`](../src/features/facilities/SimulationControls.tsx) inside [`FacilitiesView.tsx`](../src/features/facilities/FacilitiesView.tsx) (keeping strictly 4 navigation destinations) plus two-step reset confirmation in [`AppShell.tsx`](../src/components/layout/AppShell.tsx).
* **Priority Six — API Validation & Persistence Failure Visibility:**
  * Tightened `isSupplyExplanation` in [`apiService.ts`](../src/services/apiService.ts) (rejects extra keys and unbounded strings/arrays) and surfaced `Persistence warning` alerts when `localStorage` writes fail in [`useScenarioSimulation.ts`](../src/hooks/useScenarioSimulation.ts) and [`AppShell.tsx`](../src/components/layout/AppShell.tsx).
* **Priority Seven — Documentation & Config Consistency:**
  * Removed machine-specific local filesystem links across `docs/`, aligned docs to structural TypeScript validators (no Zod), harmonized `16kb` payload limit in [`security.ts`](../server/middleware/security.ts) and docs, documented `medflow:simulation:v2:*`, moved existing `tsx` to production `dependencies` in [`package.json`](../package.json) so `server:start` works with `--omit=dev`, and added an Accessibility Audit section to [`TESTING.md`](TESTING.md) and [`README.md`](../README.md).

---

## 3. Phase 9.1 Final Correctness Patch Completed

* **Finding #1 (Critical) — Active Transfers Preserved Across Simulation Mutations:**
  * [`domain.ts`](../shared/contracts/domain.ts), [`redistribution.ts`](../shared/contracts/redistribution.ts), [`scenarioValidator.ts`](../src/lib/validation/scenarioValidator.ts), [`transferCommitValidation.ts`](../src/lib/compute/transferCommitValidation.ts), [`procurementPosition.ts`](../src/lib/compute/procurementPosition.ts), [`redistributionState.ts`](../src/lib/compute/redistributionState.ts), [`redistributionEngine.ts`](../src/lib/compute/redistributionEngine.ts), [`transferLifecycle.ts`](../src/lib/compute/transferLifecycle.ts), [`inventorySimulation.ts`](../src/lib/compute/inventorySimulation.ts), [`useScenarioSimulation.ts`](../src/hooks/useScenarioSimulation.ts), [`TransferDetailPanel.tsx`](../src/features/decisions/TransferDetailPanel.tsx): On `dispatch`, donor physical batch units move out of donor inventory into validated `scenario.inTransitTransfers`; conservation checks count physical batches plus `inTransitTransfers`; `dispatched` transfers survive date advances, concurrent receipts, shipments, FEFO consumption, demand updates, and `localStorage` reloads without double-deducting donor stock or duplicating received stock; undispatched `approved` proposals revalidate against mutated scenario constraints and transition cleanly to `stale` with `invalidationReason` if invalidated.
* **Finding #2 (High) — Actionable Bridge Shortages:**
  * [`procurement.ts`](../shared/contracts/procurement.ts), [`procurementPosition.ts`](../src/lib/compute/procurementPosition.ts), [`procurementEngine.ts`](../src/lib/compute/procurementEngine.ts), [`formatters.ts`](../src/lib/format/formatters.ts), [`DecisionsView.tsx`](../src/features/decisions/DecisionsView.tsx), [`OverviewView.tsx`](../src/features/overview/OverviewView.tsx), [`App.tsx`](../src/app/App.tsx): Added explicit `bridgeActions` distinguishing `emergency_redistribution`, `expedite_existing_receipt`, and `emergency_bridge_procurement` (with runway, required deadline date, existing receipt ID/arrival timing, `verified` vs `requires_human_confirmation` status, and `estimatedEmergencyCost: null` so unverified spot/expedite fees are never fabricated), displayed prominently even when `recommendedOrderUnits === 0`.
* **Finding #3 (High) — Metric-Level AI Fact Grounding:**
  * [`explanationValidator.ts`](../server/validators/explanationValidator.ts), [`trustedFacts.ts`](../src/lib/compute/trustedFacts.ts), [`explanationEngine.ts`](../src/lib/compute/explanationEngine.ts): Added `extractMetricRoleBindings` / `getAllowedValuesForRole` enforcing explicit metric-role bindings (`transfer_units`, `donor_stock_after`, `donor_reserve`, `usable_stock`, `recommended_order`, `bridge_units`, `inventory_position`, `reorder_point`, `target_stock`, `days_of_cover`, `lead_time_days`, `estimated_cost`, `order_by_days`, `wastage_prevented`, `cover_before`, `cover_after`) alongside entity/date/status checks.
* **Finding #4 (High) — Restore `MEDFLOW_RULES.md` to Repository:**
  * Removed `MEDFLOW_RULES.md` from [`.gitignore`](../.gitignore) and tracked full [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) cleanly in Git with verified relative doc links.
* **Finding #5 (Medium) — Remove Invented 90-Day Batch Expiry Fallback:**
  * [`inventorySimulation.ts`](../src/lib/compute/inventorySimulation.ts), [`stockoutEngine.ts`](../src/lib/compute/stockoutEngine.ts), [`expiryEngine.ts`](../src/lib/compute/expiryEngine.ts), [`expiryAssessmentBuilders.ts`](../src/lib/compute/expiryAssessmentBuilders.ts), [`redistributionConstraints.ts`](../src/lib/compute/redistributionConstraints.ts), [`FacilitiesView.tsx`](../src/features/facilities/FacilitiesView.tsx): Replaced `receipt.expiryDate ?? addDaysToIsoDate(nextDate, 90)` with explicit `expiryDate: null`; excluded unknown-expiry batches conservatively from usable/transferable stock with explicit `UNKNOWN_EXPIRY_STOCK_EXCLUDED`, `UNKNOWN_EXPIRY_DATE` (`VerifyBatchExpiry`), and `BATCH_EXPIRY_UNKNOWN` diagnostics.

---

## 4. Measured Phase 9.1 Verification Results

* **`npm run lint`:** Passed (`0` warnings, `0` errors across `72` files).
* **`npm run typecheck`:** Passed (`tsconfig.app.json`, `tsconfig.server.json`, `tsconfig.test.json`).
* **`npm run test:coverage` (`npm run test:run`):** Passed (`13` test files, `70` tests passed; `92.55%` Stmts / `76.94%` Branch / `89.05%` Funcs / `92.55%` Lines across measured `src/` and `server/` files).
* **`npm run build`:** Passed (`66` modules transformed; `dist/index.html` `0.78 kB`, CSS `24.22 kB` / `5.15 kB` gzip, JS `384.08 kB` / `107.50 kB` gzip).
* **`npm audit --omit=dev`:** `0` production dependency vulnerabilities.
* **Client Bundle Secret/Server-Package Scan:** Verified via `Select-String` against `dist/assets/*.js`.

---

## 5. Known Limitations

* Local browser `localStorage` persistence only (single-user simulation; no server DB, authentication, or multi-user sync).
* In-memory IP rate limiter resets across server restarts.
* Automated UI accessibility checks run under `jsdom` (which does not compute CSS layout, live keyboard scrolling, or rendered visual contrast).
* Live Google Gemini HTTP calls depend on configuring a valid server `GEMINI_API_KEY`; automated integration tests exercise `createFetchGeminiTransport` via mocked `fetch`.
