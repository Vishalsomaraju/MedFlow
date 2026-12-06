# MedFlow — Simulated Scenario Specifications & Expected Outcomes

> **Simulation Notice:** All facilities, medicines, batches, consumption histories, routes, costs, and actions below are **100% simulated illustrative data** created for deterministic testing and demonstration. They do **not** represent official medicine catalogues, clinical guidance, live hospital inventories, or active courier networks.  
> **Reference Date:** `2026-01-15` (UTC ISO date) | **Currency:** `USD` | **Machine-Readable Fixture:** [`scenario-fixtures.json`](file:///E:/MedFlow/docs/scenario-fixtures.json)

---

## 1. Named Policy Defaults Applied to Both Scenarios

| Policy Parameter | Value | Formula Role |
|---|---:|---|
| `emaAlpha` | `0.35` | EMA smoothing factor: `EMA(t) = 0.35 * c(t) + 0.65 * EMA(t-1)` |
| `shortHistoryThresholdDays` | `7` | `<7` low confidence; `7..13` medium; `>=14` high |
| `stockoutCriticalFloorDays` | `4` | `Critical` if `daysOfCover <= max(4, leadTimeDays * 0.7)` |
| `stockoutCriticalLeadTimeFactor` | `0.7` | Lead-time critical fraction |
| `stockoutWarningBufferDays` | `3` | `Warning` if `daysOfCover <= leadTimeDays + 3` |
| `stockoutWatchBufferDays` | `10` | `Watch` if `daysOfCover <= leadTimeDays + 10`; else `Healthy` |
| `donorSafetyBufferDays` | `7` | `protectedReserveUnits = ceil(demand * (leadTimeDays + 7))` |
| `redistributionTargetBufferDays` | `10` | `recipientTargetUnits = ceil(demand * (leadTimeDays + 10))` |
| `handlingBufferHours` | `24` | `1.0` day receiving/QA/put-away buffer |
| `minPostHandlingShelfLifeDays` | `2` | Require `daysUntilExpiry - (transitHours + 24)/24 >= 2` |
| `arrivalSafetyMarginDays` | `1` | Require `(transitHours + 24)/24 + 1 <= recipientDaysOfCover` |
| `minTransferUnits` | `1` | Minimum positive integer transfer |
| `procurementSafetyStockDays` | `5` | `ROP = ceil(demand * (leadTimeDays + 5))` |
| `procurementTargetCoverageDays` | `21` | `targetStock = ceil(demand * (leadTimeDays + 21))` |

---

## 2. Scenario 1: Canonical Benchmark (`benchmark`, 3 Facilities × 3 Medicines)

Matches the challenge's illustrative 3-facility / 3-medicine shortage-and-redistribution structure. All values are explicitly simulated.

### 2.1 Facilities (Simulated)

| Facility ID | Simulated Name | Region | Cold Chain | SVG Coords `(x, y)` |
|---|---|---|---|---|
| `FAC-A` | Facility A — Metro General (Simulated) | Central District | `true` | `(110, 130)` |
| `FAC-B` | Facility B — Northside Medical (Simulated) | North Corridor | `true` | `(250, 55)` |
| `FAC-C` | Facility C — Eastview Clinic (Simulated) | East Sector | `true` | `(380, 155)` |

### 2.2 Medicines (Simulated)

| Medicine ID | Simulated Name | Strength | Dosage Form | Unit | Storage | Lead Time (d) | Unit Cost (USD) |
|---|---|---|---|---|---|---:|---:|
| `MED-X` | Medicine X (Simulated IV Antibiotic) | `1 g` | `IV Vial` | `vials` | `refrigerated` | `6` | `$28` |
| `MED-Y` | Medicine Y (Simulated Glycemic Regulator) | `100 IU/mL` | `Prefilled Pen` | `pens` | `refrigerated` | `5` | `$35` |
| `MED-Z` | Medicine Z (Simulated Vasopressor) | `1 mg/mL` | `Ampoule` | `ampoules` | `ambient` | `7` | `$42` |

### 2.3 Directed Transport Routes (Simulated)

| Route | Transit Hours | Transit Days | Max Capacity (units) | Cold Chain | Transfer Cost (USD) |
|---|---:|---:|---:|---|---:|
| `FAC-B -> FAC-A` | `6` | `0.25` | `80` | `true` | `$35` |
| `FAC-A -> FAC-B` | `6` | `0.25` | `80` | `true` | `$35` |
| `FAC-C -> FAC-A` | `12` | `0.50` | `70` | `true` | `$48` |
| `FAC-A -> FAC-C` | `12` | `0.50` | `70` | `true` | `$48` |
| `FAC-C -> FAC-B` | `9` | `0.375` | `20` | `true` | `$42` |
| `FAC-B -> FAC-C` | `9` | `0.375` | `75` | `true` | `$42` |

> **Design Note:** `FAC-C -> FAC-B` intentionally carries `maxCapacityUnits = 20` so `MED-Z` demonstrates a route-capacity-capped transfer (`20` of `36` needed) where target-stock procurement remains necessary after transfer.

### 2.4 Inventory & Batch Baseline (Reference Date `2026-01-15`, Simulated)

| Facility | Medicine | 7-Day Consumption History | EMA Demand | Batch ID(s) | Qty | Expiry Date | Days to Expiry | Derived Stock |
|---|---|---|---:|---|---:|---|---:|---:|
| `FAC-A` | `MED-X` | `[1.2, 1.3, 1.2, 1.3, 1.25, 1.25, 1.25]` | `1.25` | `BCH-A-X01` | `5` | `2026-03-01` | `45` | `5` |
| `FAC-B` | `MED-X` | `[2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0]` | `2.00` | `BCH-B-X01` / `BCH-B-X02` | `60` / `40` | `2026-02-02` / `2026-04-20` | `18` / `95` | `100` |
| `FAC-C` | `MED-X` | `[1.4, 1.5, 1.6, 1.5, 1.5, 1.5, 1.5]` | `1.50` | `BCH-C-X01` | `20` | `2026-03-16` | `60` | `20` |
| `FAC-A` | `MED-Y` | `[1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5]` | `1.50` | `BCH-A-Y01` / `BCH-A-Y02` | `55` / `25` | `2026-02-04` / `2026-05-05` | `20` / `110` | `80` |
| `FAC-B` | `MED-Y` | `[2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5]` | `2.50` | `BCH-B-Y01` | `10` | `2026-02-24` | `40` | `10` |
| `FAC-C` | `MED-Y` | `[2.4, 2.5, 2.6, 2.5, 2.5, 2.5, 2.5]` | `2.50` | `BCH-C-Y01` | `15` | `2026-03-11` | `55` | `15` |
| `FAC-A` | `MED-Z` | `[2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0]` | `2.00` | `BCH-A-Z01` | `20` | `2026-03-26` | `70` | `20` |
| `FAC-B` | `MED-Z` | `[3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0]` | `3.00` | `BCH-B-Z01` | `15` | `2026-03-21` | `65` | `15` |
| `FAC-C` | `MED-Z` | `[2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0]` | `2.00` | `BCH-C-Z01` / `BCH-C-Z02` | `70` / `50` | `2026-02-06` / `2026-05-15` | `22` / `120` | `120` |

### 2.5 Arithmetically Derived Benchmark Outcomes (Task E)

#### A. Primary Shortage Example: `FAC-A` / `MED-X` (`vials`)
1. **Stockout Runway:**
   * `usableStock = 5` vials; `forecastDailyDemand = 1.25` vials/day (`EMA`, 7d history -> `medium` confidence).
   * `daysOfCover = 5 / 1.25 = 4.0` days.
   * Critical threshold: `max(4, 6 * 0.7) = 4.2` days. Since `4.0 <= 4.2`, risk is **`Critical`** (`isAtRisk = true`), arriving **2.0 days before** the 6-day replenishment lead time.
2. **Reorder Point & Target Stock:**
   * `ROP = ceil(1.25 * (6 + 5)) = ceil(13.75) = 14` vials.
   * `targetStock = ceil(1.25 * (6 + 21)) = ceil(33.75) = 34` vials.
3. **Donor Evaluation (`FAC-B` vs `FAC-C`):**
   * `FAC-C`: `usableStock = 20`, `protectedReserve = ceil(1.50 * (6 + 7)) = 20`, `availableSurplus = 20 - 20 = 0` -> **Rejected (`INSUFFICIENT_SURPLUS`)**.
   * `FAC-B`: `usableStock = 100`, `protectedReserve = ceil(2.00 * (6 + 7)) = 26`, `availableSurplus = 100 - 26 = 74` vials -> **Eligible donor**.
4. **Eligible Donor Batch (FEFO Order at `FAC-B`):**
   * `BCH-B-X01`: `60` vials, `expiryDate = "2026-02-02"` (`18` days). Post-transit+handling shelf life: `18 - (6 + 24)/24 = 18 - 1.25 = 16.75` days (`>= 2` days min) -> **Selected FEFO batch (`BCH-B-X01`)**.
   * Note: `FAC-B` cumulative FEFO expiry risk before transfer is `60 - (2.00 * 18) = 24` vials (`$672`).
5. **Maximum Safe Transfer Quantity:**
   * `recipientTarget = ceil(1.25 * (6 + 10)) = 20` vials -> `recipientGap = 20 - 5 = 15` vials.
   * `transferQty = min(recipientGap=15, donorSurplus=74, eligibleBatchQty=60, routeCapacity=80) = 15` vials.
6. **Arrival Timing Check (`FAC-B -> FAC-A`):**
   * `transitDays = 6 / 24 = 0.25` days; `handlingBufferDays = 24 / 24 = 1.0` day; `effectiveDeliveryDays = 1.25` days.
   * `effectiveDeliveryDays + arrivalSafetyMarginDays = 1.25 + 1.0 = 2.25 <= 4.0` (`daysOfCover`) -> **PASS** (`1.75` days margin remaining before stockout).
7. **Donor Post-Transfer Reserve (`FAC-B` `MED-X`):**
   * `BCH-B-X01` drops `60 -> 45` vials; `BCH-B-X02` remains `40` vials -> `usableStock = 85` vials (`42.5` days cover).
   * `85 >= 26` (`protectedReserveUnits`), retaining **`+59` surplus vials** above reserve.
   * Wastage at `FAC-B` drops `24 -> 9` vials (`15` vials / `$420` expiry wastage prevented).
8. **Procurement Result Before vs. After Transfer (`FAC-A` `MED-X`):**
   * **Before transfer** (with `proposed` transfer NOT counted as guaranteed supply): `inventoryPosition = 5 <= ROP (14)` -> `recommendedOrderQty = 34 - 5 = 29` vials (`$812`, `orderByDays = 0`).
   * **After transfer received** (`+15` vials preserving `BCH-B-X01`, `2026-02-02`): `usableStock = 20` vials (`16.0` days cover, `Watch`), `inventoryPosition = 20 > ROP (14)` -> `recommendedOrderQty = 0` vials (`$0`).

#### B. Full Benchmark Summary Across All 9 Facility-Medicine Pairs

| Pair | Stock | Demand | Cover (d) | Risk | ROP | Target | PO Before | Safe Transfer (Batch) | Stock After | PO After |
|---|---:|---:|---:|---|---:|---:|---:|---|---:|---:|
| `FAC-A` / `MED-X` | `5` | `1.25` | `4.0` | `Critical` | `14` | `34` | `29` | `+15` from `FAC-B` (`BCH-B-X01`) | `20` (`16.0d`) | `0` |
| `FAC-B` / `MED-X` | `100` | `2.00` | `50.0` | `Healthy` | `22` | `54` | `0` | `-15` to `FAC-A` (`reserve=26`) | `85` (`42.5d`) | `0` |
| `FAC-C` / `MED-X` | `20` | `1.50` | `13.3` | `Watch` | `17` | `41` | `0` | `—` | `20` (`13.3d`) | `0` |
| `FAC-A` / `MED-Y` | `80` | `1.50` | `53.3` | `Healthy` | `15` | `39` | `0` | `-28` to `B`, `-23` to `C` (`BCH-A-Y01`, `res=18`) | `29` (`19.3d`) | `0` |
| `FAC-B` / `MED-Y` | `10` | `2.50` | `4.0` | `Critical` | `25` | `65` | `55` | `+28` from `FAC-A` (`BCH-A-Y01`) | `38` (`15.2d`) | `0` |
| `FAC-C` / `MED-Y` | `15` | `2.50` | `6.0` | `Warning` | `25` | `65` | `50` | `+23` from `FAC-A` (`BCH-A-Y01`) | `38` (`15.2d`) | `0` |
| `FAC-A` / `MED-Z` | `20` | `2.00` | `10.0` | `Warning` | `24` | `56` | `36` | `+14` from `FAC-C` (`BCH-C-Z01`) | `34` (`17.0d`) | `0` |
| `FAC-B` / `MED-Z` | `15` | `3.00` | `5.0` | `Warning` | `36` | `84` | `69` | `+20` from `FAC-C` (`BCH-C-Z01`, route cap `20`) | `35` (`11.7d`) | `49` |
| `FAC-C` / `MED-Z` | `120` | `2.00` | `60.0` | `Healthy` | `24` | `56` | `0` | `-20` to `B`, `-14` to `A` (`res=28`) | `86` (`43.0d`) | `0` |

> **Network Quantity Conservation Check:** `MED-X`: `5+100+20 = 125` -> `20+85+20 = 125`. `MED-Y`: `80+10+15 = 105` -> `29+38+38 = 105`. `MED-Z`: `20+15+120 = 155` -> `34+35+86 = 155`. Exact conservation!

---

## 3. Scenario 2: Regional Cold-Chain & Route-Constraint Network (`regional`, 4 Facilities × 3 Medicines)

Demonstrates refrigerated cold-chain storage enforcement, cold-chain route filtering, per-batch FEFO expiry rejection, arrival-after-stockout rejection, missing-route rejection, and route capacity capping. All values are simulated.

### 3.1 Facilities (Simulated)

| Facility ID | Simulated Name | Region | Cold Chain | SVG Coords `(x, y)` |
|---|---|---|---|---|
| `FAC-A` | Metro General Hospital (Simulated) | Central | `true` | `(95, 125)` |
| `FAC-B` | Northside Trauma Hub (Simulated) | North | `true` | `(240, 50)` |
| `FAC-C` | Eastview Community Care (Simulated) | East | `true` | `(390, 120)` |
| `FAC-D` | Harbor Rural Pharmacy (Simulated) | South | `false` | `(245, 195)` |

### 3.2 Medicines (Simulated)

| Medicine ID | Simulated Name | Strength | Dosage Form | Unit | Storage | Lead Time (d) | Unit Cost (USD) |
|---|---|---|---|---|---|---:|---:|
| `MED-CEF` | Ceftriaxone (Simulated) | `1 g` | `IV Vial` | `vials` | `ambient` | `5` | `$18` |
| `MED-INS` | Insulin Glargine (Simulated) | `100 IU/mL` | `Prefilled Pen` | `pens` | `refrigerated` | `7` | `$44` |
| `MED-EPI` | Epinephrine (Simulated) | `1 mg/mL` | `Ampoule` | `ampoules` | `ambient` | `4` | `$26` |

### 3.3 Directed Transport Routes (Simulated)

| Route | Transit Hours | Transit Days | Max Capacity | Cold Chain | Transfer Cost (USD) | Constraint Role |
|---|---:|---:|---:|---|---:|---|
| `FAC-A -> FAC-B` | `6` | `0.25` | `80` | `true` | `$35` | Supports cold-chain `MED-INS` |
| `FAC-B -> FAC-A` | `6` | `0.25` | `80` | `true` | `$35` | Supports `MED-CEF` to `FAC-A` |
| `FAC-A -> FAC-C` | `12` | `0.50` | `70` | `true` | `$48` | Standard cold-chain route |
| `FAC-C -> FAC-B` | `12` | `0.50` | `75` | `false` | `$42` | **Fails `COLD_CHAIN_UNSUPPORTED`** for `MED-INS`; passes ambient `MED-EPI` |
| `FAC-B -> FAC-C` | `9` | `0.375` | `75` | `true` | `$42` | Standard cold-chain route |
| `FAC-B -> FAC-D` | `12` | `0.50` | `20` | `false` | `$65` | **Caps `MED-CEF` at `20` units**; no cold chain |
| `FAC-C -> FAC-D` | `60` | `2.50` | `60` | `false` | `$55` | **Fails `ARRIVAL_AFTER_STOCKOUT`** for `FAC-D` `MED-EPI` (`3.0d`) & `MED-CEF` (`4.0d`) |
| *(No `FAC-C -> FAC-A`, `FAC-A -> FAC-D`, or `FAC-D -> *`)* | `—` | `—` | `—` | `—` | `—` | Triggers **`NO_ROUTE`** |

### 3.4 Regional Inventory & Batches (Reference Date `2026-01-15`, Simulated)

| Facility | Medicine | 7-Day History (Const.) | Demand | Batches (`id: qty @ expiry`) | Stock | Cover (d) | Risk |
|---|---|---:|---:|---|---:|---:|---|
| `FAC-A` | `MED-CEF` | `4.0/d` | `4.00` | `BCH-M-CEF-1: 12 @ 2026-03-06 (50d)` | `12` | `3.0` | `Critical` |
| `FAC-B` | `MED-CEF` | `3.0/d` | `3.00` | `BCH-N-CEF-1: 80 @ 2026-01-31 (16d)`, `BCH-N-CEF-2: 60 @ 2026-04-25 (100d)` | `140` | `46.7` | `Healthy` |
| `FAC-C` | `MED-CEF` | `2.5/d` | `2.50` | `BCH-E-CEF-1: 40 @ 2026-03-31 (75d)` | `40` | `16.0` | `Healthy` |
| `FAC-D` | `MED-CEF` | `2.0/d` | `2.00` | `BCH-H-CEF-1: 8 @ 2026-03-01 (45d)` | `8` | `4.0` | `Critical` |
| `FAC-A` | `MED-INS` | `2.0/d` | `2.00` | `BCH-M-INS-0: 10 @ 2026-01-17 (2d)`, `BCH-M-INS-1: 55 @ 2026-02-03 (19d)`, `BCH-M-INS-2: 30 @ 2026-04-15 (90d)` | `95` | `47.5` | `Healthy` |
| `FAC-B` | `MED-INS` | `3.0/d` | `3.00` | `BCH-N-INS-1: 9 @ 2026-02-19 (35d)` | `9` | `3.0` | `Critical` |
| `FAC-C` | `MED-INS` | `2.0/d` | `2.00` | `BCH-E-INS-1: 60 @ 2026-04-10 (85d)` | `60` | `30.0` | `Healthy` |
| `FAC-D` | `MED-INS` | `1.5/d` | `1.50` | *(none — `hasColdChain: false`)* | `0` | `0.0` | `Critical` |
| `FAC-A` | `MED-EPI` | `2.0/d` | `2.00` | `BCH-M-EPI-1: 22 @ 2026-03-16 (60d)` | `22` | `11.0` | `Watch` |
| `FAC-B` | `MED-EPI` | `2.5/d` | `2.50` | `BCH-N-EPI-1: 17 @ 2026-03-06 (50d)` | `17` | `6.8` | `Warning` |
| `FAC-C` | `MED-EPI` | `2.0/d` | `2.00` | `BCH-E-EPI-1: 65 @ 2026-02-05 (21d)`, `BCH-E-EPI-2: 45 @ 2026-05-25 (130d)` | `110` | `55.0` | `Healthy` |
| `FAC-D` | `MED-EPI` | `2.0/d` | `2.00` | `BCH-H-EPI-1: 6 @ 2026-02-24 (40d)` | `6` | `3.0` | `Critical` |

### 3.5 Regional Expected Proposals & Safety Rejections

1. **`FAC-D` / `MED-INS` (`0.0d`, `Critical`):**
   * **All donors rejected (`TARGET_STORAGE_UNAVAILABLE`)** because `FAC-D.hasColdChain === false` cannot safely store `refrigerated` `MED-INS`. Procurement escalation flagged (`ROP = 18`, `PO = 42`).
2. **`FAC-A` / `MED-CEF` (`3.0d`, `Critical`, gap `48`):**
   * **Proposed:** `FAC-B -> FAC-A`, `48` vials from `BCH-N-CEF-1` (`80 -> 32`; `FAC-B` surplus `104 -> 56`).
   * **Donor `FAC-C` rejected (`NO_ROUTE`):** `FAC-C` has `10` surplus vials (`40 - 30`), but no direct `FAC-C -> FAC-A` route exists.
3. **`FAC-B` / `MED-INS` (`3.0d`, `Critical`, gap `42`):**
   * **Donor `FAC-C` rejected (`COLD_CHAIN_UNSUPPORTED`):** `FAC-C` has `32` surplus pens, but route `FAC-C -> FAC-B` has `supportsColdChain: false`.
   * **Donor `FAC-A` batch `BCH-M-INS-0` rejected (`BATCH_EXPIRES_BEFORE_ARRIVAL`):** `2 - 1.25 = 0.75d < 2d` minimum post-handling shelf life.
   * **Proposed:** `FAC-A -> FAC-B`, `42` pens from next FEFO batch `BCH-M-INS-1` (`55 -> 13`; `19 - 1.25 = 17.75d >= 2d`; `FAC-A` post-transfer stock `53 >= 28` reserve).
4. **`FAC-D` / `MED-EPI` (`3.0d`, `Critical`, gap `22`):**
   * **Donor `FAC-C` rejected (`ARRIVAL_AFTER_STOCKOUT`):** `FAC-C -> FAC-D` takes `60h` (`2.5d`) + `24h` handling (`1.0d`) + `1.0d` safety margin = `4.5d > 3.0d` runway.
   * **Donor `FAC-A` rejected (`INSUFFICIENT_SURPLUS`):** `22 == 22` reserve (`surplus = 0`).
   * **Donor `FAC-B` rejected (`INSUFFICIENT_SURPLUS`):** `17 < 28` reserve (`surplus = 0`).
   * **Result:** Zero safe transfers; urgent procurement required (`ROP = 18`, `PO = 44`).
5. **`FAC-D` / `MED-CEF` (`4.0d`, `Critical`, gap `22`):**
   * **Proposed:** `FAC-B -> FAC-D`, `20` vials from `BCH-N-CEF-1` (`32 -> 12`), capped by `route.maxCapacityUnits = 20` (`FAC-D` post-transfer stock `28 > ROP 20` -> `PO` drops `44 -> 0`).
   * **Donor `FAC-C` rejected (`ARRIVAL_AFTER_STOCKOUT`):** `4.5d > 4.0d` runway.
   * **Donor `FAC-A` rejected (`INSUFFICIENT_SURPLUS`).**
6. **`FAC-B` / `MED-EPI` (`6.8d`, `Warning`, gap `18`):**
   * **Proposed:** `FAC-C -> FAC-B`, `18` ampoules from `BCH-E-EPI-1` (`65 -> 47`; ambient medicine permitted on non-cold-chain route).
