import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { SupplyExplanation } from '@shared/contracts/explanation';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { createApp } from '../../server/app';
import type { AuditLogger, SafeAuditEvent } from '../../server/services/explanationService';
import type { GeminiTransport } from '../../server/services/geminiClient';

async function postExplanation(
  transport: GeminiTransport,
  auditEvents: SafeAuditEvent[] = [],
  timeoutMs = 500,
): Promise<{ status: number; body: SupplyExplanation; calls: number }> {
  let calls = 0;
  const wrappedTransport: GeminiTransport = async (prompt, signal) => {
    calls += 1;
    return transport(prompt, signal);
  };
  const auditLog: AuditLogger = (e) => auditEvents.push(e);

  const app = createApp({
    config: { geminiApiKey: 'test-only-dummy', geminiTimeoutMs: timeoutMs },
    geminiTransport: wrappedTransport,
    auditLog,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const res = await fetch(`${baseUrl}/api/explanations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: BENCHMARK_SCENARIO, question: 'secret user note' }),
    });
    const body = (await res.json()) as SupplyExplanation;
    return { status: res.status, body, calls };
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

describe('AI guardrails, grounding verification & fallback', () => {
  it('accepts strictly grounded Gemini JSON and serves subsequent identical requests from cache', async () => {
    let calls = 0;
    const groundedJson = JSON.stringify({
      summary: 'FAC-A needs MED-X and FAC-B can safely transfer 15 vials from BCH-B-X01.',
      whyAtRisk: ['FAC-A holds 5 vials of MED-X with 4 days cover below 6 days lead time.'],
      donorDecisions: ['FAC-B transfers 15 vials from BCH-B-X01 while keeping 85 vials above 26 reserve.'],
      quantityCaps: ['XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01 is capped at 15 vials.'],
      procurementGuidance: ['FAC-A MED-X drops below 14 ROP before transfer and requires 29 vials if unapproved.'],
    });

    const app = createApp({
      config: { geminiApiKey: 'test-only-dummy' },
      geminiTransport: async () => {
        calls += 1;
        return groundedJson;
      },
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const reqInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: BENCHMARK_SCENARIO }),
      };
      const first = (await (await fetch(`${baseUrl}/api/explanations`, reqInit)).json()) as SupplyExplanation;
      const second = (await (await fetch(`${baseUrl}/api/explanations`, reqInit)).json()) as SupplyExplanation;

      expect(first.generatedBy).toBe('gemini');
      expect(first.cached).toBe(false);
      expect(second.generatedBy).toBe('gemini');
      expect(second.cached).toBe(true);
      expect(calls).toBe(1);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });

  it('falls back to deterministic explanation on provider timeout and outage', async () => {
    const auditEvents: SafeAuditEvent[] = [];
    const timedOut = await postExplanation(
      async (_prompt, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'TimeoutError';
            reject(err);
          });
        }),
      auditEvents,
      200,
    );
    expect(timedOut.status).toBe(200);
    expect(timedOut.body.generatedBy).toBe('deterministic');
    expect(timedOut.body.fallbackReason).toBe('AI_TIMEOUT');
    expect(JSON.stringify(auditEvents)).not.toContain('secret user note');
    expect(JSON.stringify(auditEvents)).not.toContain('test-only-dummy');

    const outage = await postExplanation(async () => {
      throw new Error('PROVIDER_HTTP_503');
    });
    expect(outage.body.generatedBy).toBe('deterministic');
    expect(outage.body.fallbackReason).toBe('AI_PROVIDER_UNAVAILABLE');
  });

  it('rejects malformed JSON, HTML tags, clinical substitution, hallucinated IDs, and hallucinated quantities', async () => {
    const malformed = await postExplanation(async () => 'Not valid JSON {summary: oops}');
    expect(malformed.body.generatedBy).toBe('deterministic');
    expect(malformed.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const hallucinatedId = await postExplanation(async () =>
      JSON.stringify({
        summary: 'FAC-Z needs MED-X immediately.',
        whyAtRisk: ['FAC-A has 5 vials of MED-X.'],
        donorDecisions: ['FAC-B can help FAC-A.'],
        quantityCaps: ['Capped at 15 vials.'],
        procurementGuidance: ['Order 29 vials.'],
      }),
    );
    expect(hallucinatedId.body.generatedBy).toBe('deterministic');
    expect(hallucinatedId.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const hallucinatedNumber = await postExplanation(async () =>
      JSON.stringify({
        summary: 'FAC-A needs 999 vials of MED-X immediately.',
        whyAtRisk: ['FAC-A has 5 vials of MED-X.'],
        donorDecisions: ['FAC-B can transfer 15 vials.'],
        quantityCaps: ['Capped at 15 vials.'],
        procurementGuidance: ['Order 29 vials.'],
      }),
    );
    expect(hallucinatedNumber.body.generatedBy).toBe('deterministic');
    expect(hallucinatedNumber.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const htmlInjection = await postExplanation(async () =>
      JSON.stringify({
        summary: '<script>alert(1)</script> FAC-A needs MED-X.',
        whyAtRisk: ['FAC-A has 5 vials of MED-X.'],
        donorDecisions: ['FAC-B transfers 15 vials.'],
        quantityCaps: ['Capped at 15 vials.'],
        procurementGuidance: ['Order 29 vials.'],
      }),
    );
    expect(htmlInjection.body.generatedBy).toBe('deterministic');

    const clinicalSubstitution = await postExplanation(async () =>
      JSON.stringify({
        summary: 'FAC-A can replace with alternative drug for MED-X.',
        whyAtRisk: ['FAC-A has 5 vials of MED-X.'],
        donorDecisions: ['FAC-B transfers 15 vials.'],
        quantityCaps: ['Capped at 15 vials.'],
        procurementGuidance: ['Order 29 vials.'],
      }),
    );
    expect(clinicalSubstitution.body.generatedBy).toBe('deterministic');
  });
});
