# Security Architecture — MedFlow

**Status:** Phase 7 Thin Express 5 API & Optional Gemini Guardrails Complete  
**Constitutional Reference:** [`MEDFLOW_RULES.md`](../MEDFLOW_RULES.md) §9

---

## 1. Threat Model & Trust Boundaries
* Treat browser state, `localStorage`, URL parameters, API payloads, and optional Gemini outputs as **untrusted**.
* Single-user local simulation with no login, no patient-identifiable data, and no server database.

## 2. Browser & Persistence Controls
* **Versioned `localStorage` (`medflow:simulation:v1:*`):** Parsed JSON is validated by [`persistedStateValidator.ts`](../src/lib/validation/persistedStateValidator.ts) and [`scenarioValidator.ts`](../src/lib/validation/scenarioValidator.ts) on every load; corrupt or schema-invalid state is cleared and recovered to the bundled default scenario.
* **Zero Client Secrets:** No `GEMINI_API_KEY` or server-only package (`helmet`, `express`, `node:crypto`) is imported by client code or present in `dist/assets/*.js`.
* **Safe Rendering:** Deterministic and AI-enhanced explanation text is rendered strictly as React text nodes (never `dangerouslySetInnerHTML`).

## 3. Express 5 API Perimeter & Recomputation Controls
* **Server-Side Recomputation:** `POST /api/explanations` accepts only `{ scenario, proposalOverrides?, question? }`. Unknown fields (including client-computed `daysUntilStockout`, `currentStock`, `riskLevel`) are rejected with HTTP `400`. The server runs [`recomputeNetworkState`](../src/lib/compute/transferLifecycle.ts) directly to own all facts.
* **Exact CORS Allowlist (`ALLOWED_ORIGINS`):** Matches exact origin strings (`http://localhost:5173` default); rejects disallowed localhost ports and suffix domains (e.g., `*.onrender.com`) with HTTP `403`.
* **Headers, Body Size & Rate Limiting:** Helmet CSP (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `32kb` JSON body limit (`413` on overflow), and bounded IP rate limiting on `/api/explanations` (`429`).
* **CWE-209 Safe Errors & Safe Audit Logging:** [`safeErrorHandler`](../server/middleware/security.ts) returns generic `{ error: 'Internal Server Error' }` without stack traces or file paths; [`explanationService.ts`](../server/services/explanationService.ts) emits only safe event metadata (`event`, `generatedBy`, `cached`, `reason`) — never secrets, prompts, or raw payloads.

## 4. Gemini AI Guardrails
* Server-side `GEMINI_API_KEY` only, optional, bounded `AbortSignal.timeout`.
* Strict JSON schema verification (`parseAndVerifyGeminiOutput`) rejects unknown/missing fields, HTML tags, clinical substitution/diagnosis terms, and any ID, ISO date, or number absent from [`extractTrustedFacts`](../src/lib/compute/trustedFacts.ts).
* Any missing key, timeout, outage, malformed output, or grounding mismatch discards AI output and serves the deterministic explanation; bounded SHA-256 cache (`ExplanationCache`) stores validated explanations only.
