import type { ScenarioDataset } from '@shared/contracts/domain';

export const BENCHMARK_SCENARIO: ScenarioDataset = {
  id: 'benchmark',
  name: 'Canonical 3-Facility Benchmark (Simulated)',
  isSimulated: true,
  referenceDate: '2026-01-15',
  currency: 'USD',
  version: 1,
  facilities: [
    { id: 'FAC-A', name: 'Facility A — Metro General (Simulated)', region: 'Central District', hasColdChain: true, x: 110, y: 130 },
    { id: 'FAC-B', name: 'Facility B — Northside Medical (Simulated)', region: 'North Corridor', hasColdChain: true, x: 250, y: 55 },
    { id: 'FAC-C', name: 'Facility C — Eastview Clinic (Simulated)', region: 'East Sector', hasColdChain: true, x: 380, y: 155 },
  ],
  medicines: [
    { id: 'MED-X', name: 'Medicine X (Simulated IV Antibiotic)', strength: '1 g', dosageForm: 'IV Vial', unit: 'vials', storageRequirement: 'refrigerated', leadTimeDays: 6, unitCost: 28 },
    { id: 'MED-Y', name: 'Medicine Y (Simulated Glycemic Regulator)', strength: '100 IU/mL', dosageForm: 'Prefilled Pen', unit: 'pens', storageRequirement: 'refrigerated', leadTimeDays: 5, unitCost: 35 },
    { id: 'MED-Z', name: 'Medicine Z (Simulated Vasopressor)', strength: '1 mg/mL', dosageForm: 'Ampoule', unit: 'ampoules', storageRequirement: 'ambient', leadTimeDays: 7, unitCost: 42 },
  ],
  routes: [
    { fromFacilityId: 'FAC-B', toFacilityId: 'FAC-A', transitHours: 6, maxCapacityUnits: 80, supportsColdChain: true, transferCost: 35 },
    { fromFacilityId: 'FAC-A', toFacilityId: 'FAC-B', transitHours: 6, maxCapacityUnits: 80, supportsColdChain: true, transferCost: 35 },
    { fromFacilityId: 'FAC-C', toFacilityId: 'FAC-A', transitHours: 12, maxCapacityUnits: 70, supportsColdChain: true, transferCost: 48 },
    { fromFacilityId: 'FAC-A', toFacilityId: 'FAC-C', transitHours: 12, maxCapacityUnits: 70, supportsColdChain: true, transferCost: 48 },
    { fromFacilityId: 'FAC-C', toFacilityId: 'FAC-B', transitHours: 9, maxCapacityUnits: 20, supportsColdChain: true, transferCost: 42 },
    { fromFacilityId: 'FAC-B', toFacilityId: 'FAC-C', transitHours: 9, maxCapacityUnits: 75, supportsColdChain: true, transferCost: 42 },
  ],
  inventory: [
    {
      facilityId: 'FAC-A',
      medicineId: 'MED-X',
      consumptionHistory: [1.2, 1.3, 1.2, 1.3, 1.25, 1.25, 1.25],
      batches: [{ id: 'BCH-A-X01', medicineId: 'MED-X', quantityUnits: 5, expiryDate: '2026-03-01' }],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-B',
      medicineId: 'MED-X',
      consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
      batches: [
        { id: 'BCH-B-X01', medicineId: 'MED-X', quantityUnits: 60, expiryDate: '2026-02-02' },
        { id: 'BCH-B-X02', medicineId: 'MED-X', quantityUnits: 40, expiryDate: '2026-04-20' },
      ],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-C',
      medicineId: 'MED-X',
      consumptionHistory: [1.4, 1.5, 1.6, 1.5, 1.5, 1.5, 1.5],
      batches: [{ id: 'BCH-C-X01', medicineId: 'MED-X', quantityUnits: 20, expiryDate: '2026-03-16' }],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-A',
      medicineId: 'MED-Y',
      consumptionHistory: [1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5],
      batches: [
        { id: 'BCH-A-Y01', medicineId: 'MED-Y', quantityUnits: 55, expiryDate: '2026-02-04' },
        { id: 'BCH-A-Y02', medicineId: 'MED-Y', quantityUnits: 25, expiryDate: '2026-05-05' },
      ],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-B',
      medicineId: 'MED-Y',
      consumptionHistory: [2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5],
      batches: [{ id: 'BCH-B-Y01', medicineId: 'MED-Y', quantityUnits: 10, expiryDate: '2026-02-24' }],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-C',
      medicineId: 'MED-Y',
      consumptionHistory: [2.4, 2.5, 2.6, 2.5, 2.5, 2.5, 2.5],
      batches: [{ id: 'BCH-C-Y01', medicineId: 'MED-Y', quantityUnits: 15, expiryDate: '2026-03-11' }],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-A',
      medicineId: 'MED-Z',
      consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
      batches: [{ id: 'BCH-A-Z01', medicineId: 'MED-Z', quantityUnits: 20, expiryDate: '2026-03-26' }],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-B',
      medicineId: 'MED-Z',
      consumptionHistory: [3, 3, 3, 3, 3, 3, 3],
      batches: [{ id: 'BCH-B-Z01', medicineId: 'MED-Z', quantityUnits: 15, expiryDate: '2026-03-21' }],
      incomingReceipts: [],
    },
    {
      facilityId: 'FAC-C',
      medicineId: 'MED-Z',
      consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
      batches: [
        { id: 'BCH-C-Z01', medicineId: 'MED-Z', quantityUnits: 70, expiryDate: '2026-02-06' },
        { id: 'BCH-C-Z02', medicineId: 'MED-Z', quantityUnits: 50, expiryDate: '2026-05-15' },
      ],
      incomingReceipts: [],
    },
  ],
};
