# MedFlow — Predictive Medicine Supply Intelligence

> **Simulation Notice:** All facilities, medicines, batches, demand histories, routes, transfer approvals, inventory edits, and procurement recommendations in MedFlow are **simulated challenge data** for supply-chain decision support. MedFlow is **not** a clinical system, stores no patient-identifiable data, and does not perform clinical diagnosis or therapeutic substitution.

MedFlow helps a healthcare supply coordinator observe inventory across facilities, predict stockout risk relative to supplier lead time, simulate batch-level FEFO expiry consumption, generate safety-constraint-verified inter-facility transfer proposals, calculate target-stock replenishment orders with time-phased bridge-shortage visibility, and inspect transparent decision explanations.

```text
Observe inventory -> predict risk -> identify safe options -> explain recommendation -> review -> simulate action -> recalculate
```

---

## 1. Key Capabilities & Standalone Guarantee

* **Opens directly into a working simulation:** No login, registration, database setup, or API key required.
* **Shared pure TypeScript deterministic core ([`src/lib/compute/`](src/lib/compute/)):**
  * **Stockout engine:** EMA (`alpha = 0.35`) demand forecast with arithmetic mean comparison, confidence tiering (`none | low | medium | high`), distinct `unknown_demand` / `no_demand` (`null` runway, never `999`) handling, and committed receipt runway gating.
  * **Expiry engine:** Single-pass cumulative FEFO timeline simulation across sorted unexpired batches (`expiryDate` ascending, `id` tie-break) excluding expired batches from usable stock.
  * **Redistribution engine:** Enforces all 11 hard safety constraints (exact medicine identity, cold-chain storage & route compatibility, named `donorSafetyBufferDays` reserve, batch quantity cap, route capacity cap, post-handling shelf life, arrival before stockout, and single-pass multi-recipient reservation) *before* wastage-prevention-weighted feasibility selection (with FEFO tie-breaking).
  * **Procurement engine:** Target-stock replenishment (`ROP` and `targetStock`) with chronological pre-stockout vs. post-stockout-within-horizon supply buckets, actionable `bridgeActions` (`emergency_redistribution`, `expedite_existing_receipt`, `emergency_bridge_procurement` with explicit human-confirmation & unverified-cost status), and exclusion of pending (`proposed`) transfers from guaranteed supply.
  * **Transfer lifecycle:** Atomic, version-aware, idempotent `proposed -> approved -> dispatched -> received` (plus `reject`) transitions moving dispatched stock into explicit `inTransitTransfers`, preserving active transfers across simulation mutations, revalidating undispatched `'approved'` proposals (`stale` with `invalidationReason` if unsafe), and preserving batch provenance with network quantity conservation.
  * **Safe inventory simulation controls (inside Facilities):** Receive immediate or future-dated shipments (held in pending receipts until simulation arrival date is reached), advance simulation date, deduct consumption strictly in FEFO order while appending demand history, append demand observations without overwriting history, and require explicit confirmation before destructive reset.
* **Four focused destinations:** **Overview**, **Facilities**, **Medicines**, and **Decisions**.
* **Optional Express 5 API + relational Gemini prose grounding:** Independently recomputes every scenario fact server-side via the shared pure engine, verifies Gemini JSON against per-entity/proposal/batch fact bindings (never flat allowlists alone), and falls back automatically to offline deterministic explanations.

---

## 2. Persistence & Limitations (Important)

* **Local-only browser persistence (`schemaVersion: 2`):** Active simulation state is stored solely in the user's browser `localStorage` under versioned keys (`medflow:activeScenario:v2`, `medflow:simulation:v2:<scenarioId>`). Only the validated scenario plus minimal `proposalOverrides` (`id`, `status`, `scenarioVersion`) are persisted — never authoritative calculated proposal objects. On restoration, proposals are regenerated deterministically from physical batch inventory before matching overrides; corrupt or incompatible entries (including legacy `v1` data) clear and recover cleanly to the bundled default scenario, while write failures display a clear non-blocking `Persistence warning` banner.
* **No multi-user durable storage:** There is no server database, multi-user synchronization, authentication, or real dispatch/procurement execution.
* **Simulated currency & fixed reference date:** All scenarios use `"USD"` and initialize at `referenceDate: "2026-01-15"` (which advances deterministically only when using simulation date-advance controls).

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
| `npm run server:start` | Run the Express 5 API server via `tsx` (also serves built `dist/` static SPA + fallback). |
| `npm run lint` | Run Oxlint across `src`, `server`, `shared`, `tests`, and Vite/Vitest configs (0 warnings/errors). |
| `npm run typecheck` | Run strict `tsc --noEmit` across root (`tsconfig.json`), browser (`tsconfig.app.json`), server (`tsconfig.server.json`), and tests (`tsconfig.test.json`). |
| `npm run test:run` | Execute the Vitest unit, integration, and UI test suite (`70` tests across `13` files). |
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
| `ALLOWED_ORIGIN` / `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated exact CORS allowlist (`*` is rejected). In single-origin production deployments where `POST /api/explanations` sends an `Origin` header, include your exact HTTPS origin. |
| `GEMINI_API_KEY` | *(unset)* | Optional server-only Google Gemini API key. Never expose via `VITE_*` variables. When unset, `/api/explanations` returns server-verified deterministic explanations. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID called via Google Generative Language API. |
| `GEMINI_TIMEOUT_MS` | `5000` | Server-side fetch abort timeout (`200..15000` ms). |
| `TRUST_PROXY` | `false` | Set `'true'` or `'1'` only when deployed behind a single trusted reverse proxy (for rate-limit client IP detection). |
| `RATE_LIMIT_MAX` | `30` | Max requests per IP window on `POST /api/explanations`. |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window duration in milliseconds. |

---

## 5. Production Deployment, Body Limits & Bundle Budget

MedFlow supports two clean deployment modes:

1. **Static SPA only (zero backend):**
   Run `npm run build` and deploy `dist/` to any static host. Core calculations, scenario switching, simulated transfers, inventory controls, and deterministic decision explanations all run offline in the browser.
2. **Full-stack single Node service (SPA + optional `/api/explanations`):**
   `tsx` is declared in production `dependencies` so `npm ci --omit=dev` can run `npm run server:start`:
   ```bash
   npm ci --omit=dev
   npm run server:start
   ```
   *(Run `npm run build` beforehand with devDependencies installed, or run `npm ci && npm run build && npm run server:start` in CI/container image build.)*
   * `GET /api/health` returns `{ status: 'ok', service: 'medflow-api', mode: 'simulation' }`.
   * `POST /api/explanations` enforces a `16kb` JSON payload limit (actual Benchmark payload `~4.1 KB`, Regional `~4.9 KB`).
   * Unknown `/api/*` paths return JSON `404` (`{ error: 'Not Found' }`).
   * Static files are served from `dist/`, and non-API routes fall back to `dist/index.html` (`*splat`).

### Bundle Budget (Measured Phase 9.1 Output)

* **Budget:** Client JS bundle `<= 380 kB` raw / `<= 120 kB` gzipped; CSS `<= 35 kB` raw *(note: raw JS grew `+4.08 kB` above `380 kB` in Phase 9.1 due to bridge-shortage actionability and in-transit/stale lifecycle state; gzip remains well within `120 kB` budget)*.
* **Measured Production Output (`dist/`):**
  * `dist/index.html`: `0.78 kB` (`0.46 kB` gzip)
  * `dist/assets/index-*.css`: `24.22 kB` (`5.15 kB` gzip)
  * `dist/assets/index-*.js`: `384.08 kB` (`107.50 kB` gzip)

---

## 6. Accessibility Summary

* **Implemented & Verified via DOM/Static Checks:** Semantic landmarks (`header`, `nav`, `main`, `footer`), `<a href="#main-content">` skip link with `tabIndex={-1}` on `#main-content`, explicit `<label htmlFor>` bindings, `scope="col"` table headers, `aria-expanded` / `aria-controls` on disclosures, non-colour status/risk symbols + text badges (`RiskBadge`, `TransferStatusBadge`), `sr-only` data table/list twins paired with `aria-hidden="true"` native SVGs, `bg-emerald-700` white-text contrast buttons, `:focus-visible` outlines, `@media (prefers-reduced-motion: reduce)` CSS rules, and responsive grid/scroll containers.
* **Limitation:** Automated UI tests execute in Vitest + JSDOM (`jsdom` does not evaluate Tailwind CSS layout, visual color rendering, or live browser keyboard scrolling). Visual WCAG contrast and narrow-viewport appearance rely on Tailwind color/class inspection in addition to DOM attribute tests.

---

## 7. Evaluator Demo Walkthrough (5 Minutes)

1. **Open Overview (Benchmark 3×3):**
   * Observes `FAC-A` (`MED-X`: `5 vials`, `4.0 d` cover vs `6 d` lead time — `Critical`).
   * Shows priority transfer queue (`FAC-B -> FAC-A`, `15 vials` from batch `BCH-B-X01`) and accessible Stock Runway vs. Lead Time SVG + screen-reader table.
2. **Inspect Facilities, FEFO Timeline & Safe Simulation Controls:**
   * Open **Facilities**, expand `Batches (2)` on `FAC-B · MED-X` to see sequential FEFO timeline calculations.
   * Click **Open Simulation Editor** to simulate receiving a batch shipment (immediate or scheduled future arrival), advance the simulation day, simulate FEFO consumption, or append a demand observation.
3. **Verify Medicine Identity:**
   * Open **Medicines** to confirm exact strength/dosage form/storage tier (`Refrigerated (2–8°C)` vs `Ambient`) without clinical substitution.
4. **Simulate Transfer Lifecycle, Time-Phased Procurement & Explanations:**
   * Open **Decisions**, inspect `FAC-B -> FAC-A` (`MED-X`), review rejected alternative (`FAC-C` failed `INSUFFICIENT_SURPLUS`), and run **Simulate Approve** -> **Simulate Dispatch** -> **Simulate Receive & Move Batch**.
   * Observe scenario increment to `Sim v2`, `BCH-B-X01` provenance preserved, and `FAC-A MED-X` procurement update from `29` (`Bridge 3 vials`) to `0`.
   * Inspect **Decision Explanation Brief** (works offline deterministically; click **Optional AI Wording** to verify optional server enhancement/fallback).
5. **Switch to Regional Cold-Chain Network (4×3) & Test Confirmed Reset:**
   * Select **Regional Cold-Chain Network (4×3, Simulated)** in the header and open **Decisions** to inspect cold-chain, batch-expiry, missing-route, and arrival-after-stockout rejections.
   * Click **Reset simulation** -> **Confirm reset** to restore the bundled baseline.

---

## 8. Further Documentation

* [`MEDFLOW_RULES.md`](MEDFLOW_RULES.md) — Product constitution and non-negotiable domain/security invariants.
* [`docs/DECISIONS.md`](docs/DECISIONS.md) — Architectural decision records and policy defaults.
* [`docs/SECURITY.md`](docs/SECURITY.md) — Threat boundaries, validation, API hardening, and AI guardrails.
* [`docs/TESTING.md`](docs/TESTING.md) — Test matrix, coverage measurements, accessibility audit, and verification gates.
* [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) — Phase 0–9 completion ledger and audit summary.
