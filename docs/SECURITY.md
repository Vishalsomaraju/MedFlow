# Security Architecture — MedFlow

**Status:** Phase 9.1 Security & Metric-Grounding Audit Complete  
**Constitutional Reference:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §9

---

## 1. Threat Model & Trust Boundaries
* Treat browser state, `localStorage`, URL parameters, API payloads, and optional Gemini outputs as **untrusted**.
* Single-user local simulation with no login, no patient-identifiable data, and no server database.

## 2. Browser & Persistence Controls
* **Versioned `localStorage` (`medflow:simulation:v2:*`, `medflow:activeScenario:v2`):**
  * Persists only `{ schemaVersion: 2, scenarioId, scenario, proposalOverrides }` (`id`, `status`, `scenarioVersion`). Full `TransferProposal` objects are never stored or trusted.
  * Every load validates JSON via [`persistedStateValidator.ts`](../src/lib/validation/persistedStateValidator.ts) and [`scenarioValidator.ts`](../src/lib/validation/scenarioValidator.ts), then regenerates proposals from physical batches via [`restoreScenarioWithOverrides`](../src/lib/compute/transferLifecycle.ts), rejecting unknown/duplicate/stale/illegal overrides or v1 payloads and resetting safely to the bundled default.
  * Failed storage writes surface a non-blocking `Persistence warning` alert without losing in-memory state.
* **Zero Client Secrets:** No `GEMINI_API_KEY` or server-only package (`helmet`, `express`, `dotenv`, `tsx`, `node:crypto`) is imported by client code or present in `dist/assets/*.js` (`0` matches verified post-build).
* **Safe Rendering:** Deterministic and AI-enhanced explanation text is rendered strictly as React text nodes (never `dangerouslySetInnerHTML`).
* **Strict Client Response Validation:** [`apiService.ts`](../src/services/apiService.ts) rejects HTTP 200 JSON responses containing unexpected keys, out-of-bound strings/arrays, or invalid metadata and falls back to offline deterministic output.

## 3. Express 5 API Perimeter & Recomputation Controls
* **Server-Side Recomputation:** `POST /api/explanations` accepts only `{ scenario, proposalOverrides?, question? }`. Unknown fields (including client-computed `daysUntilStockout`, `currentStock`, `riskLevel`) are rejected with HTTP `400`. The server runs [`recomputeNetworkState`](../src/lib/compute/transferLifecycle.ts) and [`restoreScenarioWithOverrides`](../src/lib/compute/transferLifecycle.ts) directly to own all facts.
* **Exact CORS Allowlist (`ALLOWED_ORIGINS` / `ALLOWED_ORIGIN`):** Matches exact origin strings (`http://localhost:5173` default, `*` stripped); rejects disallowed localhost ports and suffix domains (e.g., `*.onrender.com`) with HTTP `403`.
* **Headers, Body Size & Rate Limiting:** Helmet CSP (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `16kb` JSON body limit (`413` on overflow; Benchmark `~4.1 KB`, Regional `~4.9 KB`), explicit `TRUST_PROXY` (`false` unless `'1'`/`'true'`), and bounded IP rate limiting on `/api/explanations` (`429`).
* **CWE-209 Safe Errors & Safe Audit Logging:** [`safeErrorHandler`](../server/middleware/security.ts) returns generic `{ error: 'Internal Server Error' }` without stack traces or file paths; [`explanationService.ts`](../server/services/explanationService.ts) emits only safe event metadata (`event`, `generatedBy`, `cached`, `reason`) — never secrets, prompts, or raw payloads.

## 4. Relational Gemini AI Guardrails
* Server-side `GEMINI_API_KEY` only, optional, bounded `AbortSignal.timeout`.
* [`extractTrustedFacts`](../src/lib/compute/trustedFacts.ts) builds relational per-line and per-proposal context (`facilityId`, `medicineId`, `batchId`, quantities, dates, status, rejection reason codes).
* [`parseAndVerifyGeminiOutput`](../server/validators/explanationValidator.ts) rejects unknown/missing fields, excessive output (`> 6` bullets), HTML tags/comments, clinical substitution/diagnosis terms, arbitrary ungrounded uppercase-hyphenated IDs, comma-grouped/signed hallucinated numbers (`1,000`), unsupported dates, contradictory proposal statuses, cross-entity fact swaps, and metric-role swaps (e.g., transfer quantity swapped with donor stock, stock held swapped with order quantity, days of cover swapped with lead time, ROP swapped with target, or order quantity swapped with estimated cost).
* Any missing key, timeout, outage, malformed output, or grounding mismatch discards AI output and serves the deterministic explanation; bounded SHA-256 cache (`ExplanationCache`, max `64` entries, `10` min TTL) stores validated explanations only.

## 5. Known Remaining Limitations
* Local `localStorage` changes remain unauthenticated and single-browser only (intentional v1 simulation design; no multi-user durable storage).
* In-memory IP rate-limit buckets reset on server restart (no Redis/shared store in v1).
* If the app is hosted where `POST /api/explanations` sends an `Origin` header, `ALLOWED_ORIGIN` / `ALLOWED_ORIGINS` must match that exact origin.
