# Testing Strategy & Verification Manifest — MedFlow

**Status:** Phase 8 Audit Complete (50/50 tests passing across 12 suites; 92.4% line/statement coverage)  
**Constitutional Reference:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §10

---

## 1. Test Pyramid
- `tests/unit/` — Pure deterministic domain invariants (stockout EMA/confidence/null-demand, FEFO timeline expiry, 11-constraint redistribution + rejection codes, target-stock procurement, transfer lifecycle & conservation, deterministic explanation, strict schema/type-guard validation, localStorage validation/recovery).
- `tests/integration/` — Express 5 perimeter security, server-side fact recomputation, AI schema/entity/number grounding verification, timeout/outage fallback, rate limit, exact CORS, and CWE-209 safe errors.
- `tests/ui/` — Standalone startup, 4-destination workflows, `localStorage` corrupt-state recovery, non-blocking explanation fallback, keyboard focus/skip-link attributes, WCAG labels/contrast baseline, and SVG screen-reader equivalents.

## 2. Active Suites (`12` Files, `50` Tests)
- `tests/unit/stockoutEngine.test.ts` (`7` tests) — EMA calculation (`alpha = 0.35` and `1.0`), benchmark/regional scenarios, empty history (`unknown_demand`), zero demand (`no_demand`), zero stock, expired batch exclusion, committed vs uncommitted/late/past-due inbound receipts, lead-time risk thresholds, confidence separation, and `RangeError` guards.
- `tests/unit/expiryEngine.test.ts` (`6` tests) — Single-batch boundaries, multi-batch FEFO timeline without expired-unit timeline drift, same-day `batchId` tie-break, high-demand single-pass consumption, zero demand, empty demand history, already-expired batch quarantine, fractional value rounding, input immutability, and `RangeError` guards.
- `tests/unit/redistributionEngine.test.ts` (`6` tests) — Benchmark 5-proposal & Regional 4-proposal outcomes, all 11 hard constraints in pass/fail states (`IDENTITY_MISMATCH`, `TARGET_STORAGE_UNAVAILABLE`, `COLD_CHAIN_UNSUPPORTED`, `BATCH_EXPIRES_BEFORE_ARRIVAL`, `ARRIVAL_AFTER_STOCKOUT`, `INSUFFICIENT_SURPLUS`, `DONOR_RESERVE_BREACH`, `NO_ROUTE`, `UNKNOWN_DONOR_DEMAND`, `BATCH_EXPIRED`, `BATCH_QUANTITY_TOO_LOW`), named `donorSafetyBufferDays`, batch-level cap, multi-recipient reservation without double allocation, existing active proposal reservations, and full network safety invariants.
- `tests/unit/procurementEngine.test.ts` (`3` tests) — ROP and target-stock replenishment (zero EOQ mislabelling), exclusion of pending `'proposed'` transfers from guaranteed inbound supply, inclusion of `'approved'`/`'dispatched'` transfers, committed receipt timing, outbound allocation subtraction, expired stock exclusion, and zero/unknown demand handling.
- `tests/unit/transferLifecycle.test.ts` (`5` tests) — Legal `proposed -> approved -> dispatched -> received` and `reject` transitions, illegal transition blocking, repeated action idempotency, stale proposal version rejection, donor surplus reallocation to secondary recipients upon rejection + terminal status preservation across version bumps, exact batch identity/expiry preservation, provenance conflict blocking, network quantity conservation, and post-transfer recalculation.
- `tests/unit/scenarioValidation.test.ts` (`5` tests) — Valid benchmark/regional scenarios & policy defaults, rejects `currentStock` drift, duplicate IDs, invalid ISO dates, self-routes, non-simulated flags, unsupported currencies, and checks exact medicine identity.
- `tests/unit/storageService.test.ts` (`2` tests) — Versioned `localStorage` persistence and safe fallback recovery on corrupt JSON, invalid schemas, and tampered/incomplete persisted `TransferProposal` records.
- `tests/integration/health.test.ts` (`2` tests) — Express 5 `createApp()` `/api/health`, Helmet headers, absence of wildcard CORS, and JSON 404 handling.
- `tests/integration/explanationsApi.test.ts` (`6` tests) — Server-side scenario recomputation without Gemini key, `proposalOverrides` recalculation, unknown-field `400` rejection, `>32kb` payload `413`, exact CORS allowlist `403`, rate limit `429`, and generic CWE-209 `500`.
- `tests/integration/aiGuardrails.test.ts` (`3` tests) — Grounded Gemini JSON + SHA-256 cache hit, timeout/outage deterministic fallback, malformed JSON/HTML/clinical-substitution rejection, hallucinated ID/number rejection, and zero secret/prompt logging.
- `tests/ui/appShell.test.tsx` (`1` test) — App shell identity, simulated notice, non-clinical disclaimer, semantic landmarks, skip-link `tabIndex="-1"` target, and SVG screen-reader table twins.
- `tests/ui/workflow.test.tsx` (`4` tests) — End-to-end Benchmark workflow (`Overview -> Facilities -> Medicines -> Decisions`), FEFO batch disclosure, `Approve -> Dispatch -> Receive & Move Batch` recalculation, `Reset simulation`, Regional scenario cold-chain/arrival rejections, corrupt `localStorage` alert recovery, and non-blocking explanation fallback when API is offline.

## 3. Measured Coverage Summary (Phase 8, `@vitest/coverage-v8`)
- **All Measured Files (`src/**`, `server/**`):** `92.4%` Statements | `77.33%` Branches | `94.3%` Functions | `92.4%` Lines
- **Domain Core (`src/lib/compute/`):** `93.76%` Statements | `85.4%` Branches | `100%` Functions | `93.76%` Lines
- **Backend Gateway (`server/`):** `90%` Statements (`app.ts` `89.79%`, `config.ts` `90.32%`, `security.ts` `90.42%`, `explanations.ts` `91.66%`, `explanationService.ts` `95.32%`, `explanationValidator.ts` `90.53%`)

## 4. Quality Gate Commands
```bash
npm run lint
npm run typecheck
npm run test:run
npm run test:coverage
npm run build
```
