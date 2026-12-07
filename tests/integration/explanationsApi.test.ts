import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupplyExplanation } from '@shared/contracts/explanation';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { createApp } from '../../server/app';

async function startTestServer(options: Parameters<typeof createApp>[0] = {}) {
  const app = createApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('Express 5 /api/explanations security & recomputation', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const started = await startTestServer({
      config: {
        allowedOrigins: ['http://localhost:5173'],
        geminiApiKey: null,
        rateLimitMax: 20,
      },
    });
    baseUrl = started.baseUrl;
    closeServer = started.close;
  });

  afterAll(async () => {
    await closeServer();
  });

  it('recomputes benchmark facts server-side and returns deterministic brief when Gemini key is absent', async () => {
    const res = await fetch(`${baseUrl}/api/explanations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: BENCHMARK_SCENARIO, question: 'Explain FAC-A risk' }),
    });
    const body = (await res.json()) as SupplyExplanation;

    expect(res.status).toBe(200);
    expect(body.generatedBy).toBe('deterministic');
    expect(body.fallbackReason).toBe('GEMINI_UNCONFIGURED');
    expect(body.summary).toContain('Canonical 3-Facility Benchmark');
    expect(body.whyAtRisk.join(' ')).toContain('FAC-A holds 5 vials of MED-X');
    expect(body.procurementGuidance.join(' ')).toContain('order 29 vials');
  });

  it('recomputes procurement when valid proposalOverrides are supplied', async () => {
    const res = await fetch(`${baseUrl}/api/explanations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenario: BENCHMARK_SCENARIO,
        proposalOverrides: [
          {
            id: 'XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01',
            status: 'approved',
            scenarioVersion: 1,
          },
        ],
      }),
    });
    const body = (await res.json()) as SupplyExplanation;
    expect(res.status).toBe(200);
    expect(body.procurementGuidance.join(' ')).not.toContain('FAC-A MED-X');
  });

  it('rejects unknown top-level fields, client telemetry fields, and invalid schemas with 400', async () => {
    const unknownTop = await fetch(`${baseUrl}/api/explanations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenario: BENCHMARK_SCENARIO,
        daysUntilStockout: 99,
      }),
    });
    expect(unknownTop.status).toBe(400);

    const clientStockField = await fetch(`${baseUrl}/api/explanations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenario: {
          ...BENCHMARK_SCENARIO,
          inventory: [
            { ...BENCHMARK_SCENARIO.inventory[0]!, currentStock: 5 },
            ...BENCHMARK_SCENARIO.inventory.slice(1),
          ],
        },
      }),
    });
    expect(clientStockField.status).toBe(400);
  });

  it('rejects oversized payloads (>16kb) with 413', async () => {
    const hugeQuestion = 'a'.repeat(40_000);
    const res = await fetch(`${baseUrl}/api/explanations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: BENCHMARK_SCENARIO, question: hugeQuestion }),
    });
    expect(res.status).toBe(413);
  });

  it('enforces exact CORS allowlist and blocks arbitrary localhost ports and suffix domains', async () => {
    const allowed = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

    const badLocalPort = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:9999' },
    });
    expect(badLocalPort.status).toBe(403);

    const badSuffix = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-app.onrender.com' },
    });
    expect(badSuffix.status).toBe(403);
  });

  it('enforces rate limit (429) and generic 500 error responses without leaking stack traces', async () => {
    const limited = await startTestServer({
      config: { rateLimitMax: 2, rateLimitWindowMs: 60_000, geminiApiKey: null },
    });
    try {
      const reqInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: BENCHMARK_SCENARIO }),
      };
      expect((await fetch(`${limited.baseUrl}/api/explanations`, reqInit)).status).toBe(200);
      expect((await fetch(`${limited.baseUrl}/api/explanations`, reqInit)).status).toBe(200);
      expect((await fetch(`${limited.baseUrl}/api/explanations`, reqInit)).status).toBe(429);
    } finally {
      await limited.close();
    }

    const faulty = await startTestServer({ forceThrowOnHealth: true });
    try {
      const res = await fetch(`${faulty.baseUrl}/api/health`);
      const text = await res.text();
      expect(res.status).toBe(500);
      expect(JSON.parse(text)).toEqual({ error: 'Internal Server Error' });
      expect(text).not.toContain('Synthetic fault');
      expect(text).not.toContain('server/app');
    } finally {
      await faulty.close();
    }
  });
});
