# Testing Strategy & Verification Manifest — MedFlow

**Status:** Phase 7 Thin Express 5 API, Optional Gemini & Deterministic Fallback Complete  
**Constitutional Reference:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §10

---

## 1. Test Pyramid
- `tests/unit/` — Pure deterministic domain invariants (stockout EMA/confidence/null-demand, FEFO timeline expiry, 11-constraint redistribution + rejection codes, target-stock procurement, transfer lifecycle & conservation, deterministic explanation, strict schema/type-guard validation, localStorage validation/recovery).
- `tests/integration/` — Express 5 perimeter security, server-side fact recomputation, AI schema/entity/number grounding verification, timeout/outage fallback, rate limit, exact CORS, and CWE-209 safe errors.
- `tests/ui/` — Standalone startup, 4-destination workflows, `localStorage` corrupt-state recovery, non-blocking explanation fallback, keyboard navigation, WCAG contrast/reduced-motion, and SVG screen-reader equivalents.

## 2. Active Suites (Through Phase 7)
- `tests/integration/explanationsApi.test.ts` — Verifies server-side scenario recomputation without Gemini key, `proposalOverrides` recalculation, unknown-field `400` rejection, `>32kb` payload `413`, exact CORS allowlist `403`, rate limit `429`, and generic CWE-209 `500`.
- `tests/integration/aiGuardrails.test.ts` — Verifies grounded Gemini JSON + SHA-256 cache hit, timeout/outage deterministic fallback, malformed JSON/HTML/clinical-substitution rejection, hallucinated ID/number rejection, and zero secret/prompt logging.
- `tests/ui/workflow.test.tsx` — End-to-end Benchmark workflow (`Overview -> Facilities -> Medicines -> Decisions`), FEFO batch disclosure, `Approve -> Dispatch -> Receive & Move Batch` recalculation, `Reset simulation`, Regional scenario cold-chain/arrival rejections, corrupt `localStorage` alert recovery, and non-blocking explanation fallback when API is offline.
- `tests/unit/storageService.test.ts` — Verifies versioned `localStorage` persistence and safe fallback recovery on corrupt JSON or invalid schemas.
- `tests/unit/procurementEngine.test.ts` — Verifies ROP and target-stock replenishment (zero EOQ mislabelling), exclusion of pending `'proposed'` transfers from guaranteed inbound supply, inclusion of `'approved'`/`'dispatched'` transfers, committed receipt timing, outbound allocation subtraction, expired stock exclusion, and zero/unknown demand handling.
- `tests/unit/transferLifecycle.test.ts` — Verifies legal `proposed -> approved -> dispatched -> received` and `reject` transitions, illegal transition blocking, repeated action idempotency, stale proposal version rejection, exact batch identity/expiry preservation, provenance conflict blocking, network quantity conservation, and full post-transfer recalculation.
- `tests/unit/redistributionEngine.test.ts` — Verifies Benchmark 5-proposal & Regional 4-proposal outcomes, all 11 hard constraints in pass/fail states (`IDENTITY_MISMATCH`, `TARGET_STORAGE_UNAVAILABLE`, `COLD_CHAIN_UNSUPPORTED`, `BATCH_EXPIRES_BEFORE_ARRIVAL`, `ARRIVAL_AFTER_STOCKOUT`, `INSUFFICIENT_SURPLUS`, `DONOR_RESERVE_BREACH`, `NO_ROUTE`, `UNKNOWN_DONOR_DEMAND`, `BATCH_EXPIRED`, `BATCH_QUANTITY_TOO_LOW`), named `donorSafetyBufferDays`, batch-level cap, multi-recipient reservation without double allocation, existing active proposal reservations, and full network safety invariants.
- `tests/unit/expiryEngine.test.ts` — Verifies single-batch boundaries, multi-batch FEFO timeline without expired-unit timeline drift, same-day `batchId` tie-break, high-demand single-pass consumption, zero demand, empty demand history, already-expired batch quarantine, fractional value rounding, input immutability, and `RangeError` guards.
- `tests/unit/scenarioValidation.test.ts` — Verifies valid benchmark/regional scenarios & policy defaults, rejects `currentStock` drift, duplicate IDs, invalid ISO dates, self-routes, non-simulated flags, unsupported currencies, and checks exact medicine identity.
- `tests/unit/stockoutEngine.test.ts` — Verifies EMA calculation (`alpha = 0.35` and `1.0`), benchmark/regional scenarios, empty history (`unknown_demand`), zero demand (`no_demand`), zero stock, expired batch exclusion, committed vs uncommitted/late/past-due inbound receipts, lead-time risk thresholds, confidence separation, and `RangeError` guards.
- `tests/ui/appShell.test.tsx` — Verifies app shell identity, simulated notice, non-clinical disclaimer, and semantic landmarks.
- `tests/integration/health.test.ts` — Verifies Express 5 `createApp()` `/api/health`, Helmet headers, absence of wildcard CORS, and JSON 404 handling.

## 3. Quality Gate Commands
```bash
npm run lint
npm run typecheck
npm run test:run
npm run build
```
