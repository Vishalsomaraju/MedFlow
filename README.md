# MedFlow — Predictive Medicine Supply Intelligence

> **Simulation Notice:** All facilities, medicines, batches, demand histories, routes, transfer approvals, and procurement recommendations in MedFlow are **simulated challenge data** for supply-chain decision support. MedFlow is **not** a clinical system, stores no patient-identifiable data, and does not perform clinical diagnosis or therapeutic substitution.

MedFlow helps a healthcare supply coordinator observe inventory across facilities, predict stockout risk relative to supplier lead time, simulate batch-level FEFO expiry consumption, generate safety-constraint-verified inter-facility transfer proposals, calculate target-stock replenishment orders, and inspect transparent decision explanations.

```text
Observe inventory -> predict risk -> identify safe options -> explain recommendation -> review -> simulate action -> recalculate
```

---

## 1. Key Capabilities & Standalone Guarantee

* **Opens directly into a working simulation:** No login, registration, database setup, or API key required.
* **Shared pure TypeScript deterministic core ([`src/lib/compute/`](src/lib/compute/)):**
  * **Stockout engine:** EMA (`alpha = 0.35`) demand forecast with arithmetic mean comparison, confidence tiering (`none | low | medium | high`), distinct `unknown_demand` / `no_demand` (`null` runway, never `999`) handling, and committed receipt runway gating.
  * **Expiry engine:** Single-pass cumulative FEFO timeline simulation across sorted unexpired batches (`expiryDate` ascending, `id` tie-break) excluding expired batches from usable stock.
  * **Redistribution engine:** Enforces all 11 hard safety constraints (exact medicine identity, cold-chain storage & route compatibility, named `donorSafetyBufferDays` reserve, batch quantity cap, route capacity cap, post-handling shelf life, arrival before stockout, and single-pass multi-recipient unit reservation) *before* scoring.
  * **Procurement engine:** Target-stock replenishment (`ROP` and `targetStock`) excluding unapproved (`proposed`) transfers from guaranteed inbound supply.
  * **Transfer lifecycle:** Atomic, version-aware, idempotent `proposed -> approved -> dispatched -> received` (plus `reject`) transitions preserving source batch identity and expiry provenance with network quantity conservation.
* **Four focused destinations:** **Overview**, **Facilities**, **Medicines**, and **Decisions**.
* **Optional Express 5 API + Gemini prose enhancement:** Independently recomputes every scenario fact server-side via the shared pure engine and falls back automatically to the offline deterministic explanation engine when no Gemini key is set or when the provider times out/fails validation.

---

## 2. Persistence & Limitations (Important)

* **Local-only browser persistence:** Active simulation state is stored solely in the user's browser `localStorage` under versioned keys (`medflow:activeScenario:v1`, `medflow:simulation:v1:<scenarioId>`). Every load passes schema, reference-integrity, and `TransferProposal` validation; corrupt or incompatible entries recover cleanly to the bundled default scenario.
* **No multi-user durable storage:** There is no server database, multi-user synchronization, authentication, or real dispatch/procurement execution.
* **Simulated currency & fixed reference date:** All scenarios use `"USD"` and a fixed `referenceDate` (`2026-01-15`) for deterministic, reproducible calculations.

---

## 3. Quick Start (Install, Run, Test, Build)

Requires **Node.js 22+** and **npm**.

```bash
# 1. Install dependencies
npm install

# 2. Start standalone React + Vite frontend (works with zero backend or API key)
npm run dev
```

Open `http://localhost:5173`. The app loads immediately into the **Canonical 3-Facility Benchmark (Simulated)** scenario.

### Available Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite dev server on `http://localhost:5173` (proxies `/api` to `:3001` if running). |
| `npm run server:dev` | Optional Express 5 API server in watch mode (`http://localhost:3001`). |
| `npm run server:start` | Run the Express 5 API server (also serves built `dist/` static SPA + fallback). |
| `npm run lint` | Run Oxlint across `src`, `server`, `shared`, `tests`, and Vite/Vitest configs (0 warnings/errors). |
| `npm run typecheck` | Run strict `tsc --noEmit` across browser (`tsconfig.app.json`), server (`tsconfig.server.json`), and tests (`tsconfig.test.json`). |
| `npm run test:run` | Execute the Vitest unit, integration, and UI test suite (`50` tests across `12` files). |
| `npm run test:coverage` | Run Vitest with V8 coverage reporting. |
| `npm run build` | Typecheck and build the production client bundle to `dist/`. |
| `npm run preview` | Preview the production `dist/` static build locally. |

---

## 4. Optional Express 5 API & Gemini Configuration

The core application does **not** require `server/` or `GEMINI_API_KEY`. To run the optional explanation API locally or in production:

1. Copy [`.env.example`](.env.example) to `.env` (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
2. Set environment variables as needed:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Express HTTP port (`1..65535`). |
| `ALLOWED_ORIGIN` / `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated exact CORS allowlist (`*` is rejected). In single-origin production deployments where `POST /api/explanations` sends an `Origin` header, include your exact HTTPS origin (e.g. `https://medflow.example.com`). |
| `GEMINI_API_KEY` | *(unset)* | Optional server-only Google Gemini API key. Never expose via `VITE_*` variables. When unset, `/api/explanations` returns server-verified deterministic explanations. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID called via Google Generative Language API. |
| `GEMINI_TIMEOUT_MS` | `5000` | Server-side fetch abort timeout (`200..15000` ms). |
| `TRUST_PROXY` | `false` | Set `'true'` or `'1'` only when deployed behind a single trusted reverse proxy (for rate-limit client IP detection). |
| `RATE_LIMIT_MAX` | `30` | Max requests per IP window on `POST /api/explanations`. |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window duration in milliseconds. |

---

## 5. Production Deployment & SPA Fallback

MedFlow supports two clean deployment modes:

1. **Static SPA only (zero backend):**
   Run `npm run build` and deploy `dist/` to any static host (Vercel, Netlify, Cloudflare Pages, S3/CloudFront). Core calculations, scenario switching, simulated transfers, and deterministic decision explanations all run offline in the browser.
2. **Full-stack single Node service (SPA + optional `/api/explanations`):**
   ```bash
   npm ci
   npm run build
   ALLOWED_ORIGIN=https://your-domain.example TRUST_PROXY=true npm run server:start
   ```
   * `GET /api/health` returns `{ status: 'ok', service: 'medflow-api', mode: 'simulation' }`.
   * Unknown `/api/*` paths return JSON `404` (`{ error: 'Not Found' }`).
   * Static files are served from `dist/`, and non-API routes fall back to `dist/index.html` (`*splat`).

### Bundle Budget (Measured)

* **Budget:** Client JS bundle `<= 380 kB` raw / `<= 120 kB` gzipped; CSS `<= 35 kB` raw.
* **Measured Phase 8 Production Output (`dist/`):**
  * `dist/index.html`: `0.78 kB` (`0.46 kB` gzip)
  * `dist/assets/index-*.css`: `21.71 kB` (`4.83 kB` gzip)
  * `dist/assets/index-*.js`: `339.08 kB` (`97.70 kB` gzip)

---

## 6. Evaluator Demo Walkthrough (5 Minutes)

1. **Open Overview (Benchmark 3×3):**
   * Immediately observes `FAC-A` (`MED-X`: `5 vials`, `4.0 d` cover vs `6 d` lead time — `Critical`).
   * Displays priority transfer queue (`FAC-B -> FAC-A`, `15 vials` from batch `BCH-B-X01`) and accessible Stock Runway vs. Lead Time SVG + screen-reader table.
2. **Inspect Facilities & FEFO Expiry:**
   * Open **Facilities** and expand `Batches (2)` on `FAC-B · MED-X` to see batch `BCH-B-X01` (`60` vials expiring `2026-02-02`) evaluated sequentially on one coherent FEFO timeline before `BCH-B-X02`.
3. **Verify Medicine Identity:**
   * Open **Medicines** to confirm exact strength/dosage form/storage tier (`Refrigerated (2–8°C)` vs `Ambient`) and network distribution without clinical substitution.
4. **Simulate Transfer Lifecycle & Recalculation:**
   * Open **Decisions**, inspect `FAC-B -> FAC-A` (`MED-X`), note recipient cover (`4.0 d -> 16.0 d`), donor reserve preserved (`85 >= 26`), and rejected alternative (`FAC-C` failed `INSUFFICIENT_SURPLUS`).
   * Note `FAC-A MED-X` procurement before approval (`29 vials`, because `proposed` transfers are **not** guaranteed supply).
   * Click **Simulate Approve** -> **Simulate Dispatch** -> **Simulate Receive & Move Batch**. Observe scenario increment to `Sim v2`, batch `BCH-B-X01` provenance preserved (`15 vials` moved to `FAC-A`, `45 vials` left at `FAC-B`), and procurement drop to `0 vials`.
   * Inspect **Decision Explanation Brief** at the bottom: works offline deterministically, or click **Optional AI Wording** to verify graceful server/fallback behavior.
5. **Switch to Regional Cold-Chain Network (4×3):**
   * Select **Regional Cold-Chain Network (4×3, Simulated)** in the header and open **Decisions** to inspect hard-constraint rejections (`TARGET_STORAGE_UNAVAILABLE` for `FAC-D` lacking cold chain, `COLD_CHAIN_UNSUPPORTED` on `FAC-C -> FAC-B`, `BATCH_EXPIRES_BEFORE_ARRIVAL` on `BCH-M-INS-0`, and `ARRIVAL_AFTER_STOCKOUT` on `60h` `FAC-C -> FAC-D`).

---

## 7. Further Documentation

* [`MEDFLOW_RULES.md`](MEDFLOW_RULES.md) — Product constitution and non-negotiable domain/security invariants.
* [`docs/DECISIONS.md`](docs/DECISIONS.md) — Architectural decision records and policy defaults.
* [`docs/SECURITY.md`](docs/SECURITY.md) — Threat boundaries, validation, API hardening, and AI guardrails.
* [`docs/TESTING.md`](docs/TESTING.md) — Test matrix, coverage measurements, and verification gates.
* [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) — Phase 0–8 completion ledger and audit summary.
