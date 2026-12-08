import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { SupplyExplanation } from '@shared/contracts/explanation';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { createApp } from '../../server/app';
import type { AuditLogger, SafeAuditEvent } from '../../server/services/explanationService';
import { createFetchGeminiTransport, type GeminiTransport } from '../../server/services/geminiClient';

const BASE_VALID = {
  summary: 'FAC-A needs MED-X and FAC-B can safely transfer 15 vials from BCH-B-X01.',
  whyAtRisk: ['FAC-A holds 5 vials of MED-X with 4 days cover below 6 days lead time.'],
  donorDecisions: ['FAC-B transfers 15 vials of MED-X from BCH-B-X01 to FAC-A while keeping 85 vials above 26 reserve.'],
  quantityCaps: ['XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01 is proposed for 15 vials.'],
  procurementGuidance: ['FAC-A MED-X drops below 14 ROP before transfer and requires 29 vials if unapproved.'],
};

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

describe('AI guardrails, relational fact grounding & fallback (Priority Three)', () => {
  it('accepts strictly grounded relational Gemini JSON and serves identical cached requests', async () => {
    let calls = 0;
    const groundedJson = JSON.stringify(BASE_VALID);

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

  it('rejects valid numbers attached to wrong facility, wrong medicine on proposal, wrong batch for quantity, contradictory status, and unsupported dates', async () => {
    // 1. Valid number (5 from FAC-A MED-X) attached to the wrong facility (FAC-B)
    const wrongFacilityNumber = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        whyAtRisk: ['FAC-B holds 5 vials of MED-X and is critically short.'],
      }),
    );
    expect(wrongFacilityNumber.body.generatedBy).toBe('deterministic');
    expect(wrongFacilityNumber.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    // 2. Valid medicine ID (MED-Y) attached to the wrong proposal (MED-X proposal)
    const wrongMedOnProposal = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        quantityCaps: ['XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01 transfers 15 pens of MED-Y.'],
      }),
    );
    expect(wrongMedOnProposal.body.generatedBy).toBe('deterministic');
    expect(wrongMedOnProposal.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    // 3. Correct quantity (15) associated with wrong batch (BCH-B-X02 holds 40, not 15)
    const wrongBatchQuantity = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        donorDecisions: ['FAC-B transfers 15 vials of MED-X from BCH-B-X02 to FAC-A.'],
      }),
    );
    expect(wrongBatchQuantity.body.generatedBy).toBe('deterministic');
    expect(wrongBatchQuantity.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    // 4. Contradictory transfer status ('approved' claimed when proposal is 'proposed')
    const contradictoryStatus = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        quantityCaps: ['XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01 is already approved for 15 vials.'],
      }),
    );
    expect(contradictoryStatus.body.generatedBy).toBe('deterministic');
    expect(contradictoryStatus.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    // 5. Unsupported date (2026-12-31)
    const unsupportedDate = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        whyAtRisk: ['FAC-A MED-X has 5 vials expiring 2026-12-31.'],
      }),
    );
    expect(unsupportedDate.body.generatedBy).toBe('deterministic');
    expect(unsupportedDate.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    // 6. Metric-role swaps using real entity numbers (must be rejected!)
    const swappedTransferWithDonorAfter = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        donorDecisions: ['FAC-B transfers 85 vials of MED-X from BCH-B-X01 to FAC-A while keeping 15 vials above 26 reserve.'],
      }),
    );
    expect(swappedTransferWithDonorAfter.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedTransferWithDonorBefore = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        donorDecisions: ['FAC-B transfers 100 vials of MED-X from BCH-B-X01 to FAC-A while keeping 85 vials above 26 reserve.'],
      }),
    );
    expect(swappedTransferWithDonorBefore.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedDonorRemainingAndReserve = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        donorDecisions: ['FAC-B transfers 15 vials of MED-X from BCH-B-X01 to FAC-A while keeping 26 vials above 85 reserve.'],
      }),
    );
    expect(swappedDonorRemainingAndReserve.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedStockAndOrder = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        whyAtRisk: ['FAC-A holds 29 vials of MED-X with 4 days cover below 6 days lead time.'],
      }),
    );
    expect(swappedStockAndOrder.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedOrderWithStock = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        procurementGuidance: ['FAC-A MED-X must order 5 vials of MED-X to reach target 34.'],
      }),
    );
    expect(swappedOrderWithStock.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedCoverAndLeadTime = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        whyAtRisk: ['FAC-A holds 5 vials of MED-X with 6 days cover below 4 days lead time.'],
      }),
    );
    expect(swappedCoverAndLeadTime.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedRopAndTarget = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        procurementGuidance: ['FAC-A MED-X drops below 34 ROP and requires 29 vials toward target 14.'],
      }),
    );
    expect(swappedRopAndTarget.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const swappedCostAndOrder = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        procurementGuidance: ['FAC-A MED-X order 29 vials est. USD 29.'],
      }),
    );
    expect(swappedCostAndOrder.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');
  });

  it('rejects hallucinated facilities/proposals, comma-split 1,000, unexpected fields, excessive output, malformed JSON, HTML, and clinical language', async () => {
    const hallucinatedFac = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        summary: 'HOSP-99 needs MED-X immediately.',
      }),
    );
    expect(hallucinatedFac.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const hallucinatedProposal = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        quantityCaps: ['XFER-fake-999 caps transfer at 15 vials for FAC-A.'],
      }),
    );
    expect(hallucinatedProposal.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const commaHallucination = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        procurementGuidance: ['FAC-A MED-X must order 1,000 vials now.'],
      }),
    );
    expect(commaHallucination.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const unexpectedField = await postExplanation(async () =>
      JSON.stringify({ ...BASE_VALID, extraField: 'unauthorized' }),
    );
    expect(unexpectedField.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const excessiveOutput = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        whyAtRisk: Array.from({ length: 7 }, () => BASE_VALID.whyAtRisk[0]),
      }),
    );
    expect(excessiveOutput.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const malformed = await postExplanation(async () => 'Not valid JSON {summary: oops}');
    expect(malformed.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const htmlInjection = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        summary: '<script>alert(1)</script> FAC-A needs MED-X.',
      }),
    );
    expect(htmlInjection.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');

    const clinicalSubstitution = await postExplanation(async () =>
      JSON.stringify({
        ...BASE_VALID,
        summary: 'FAC-A can replace with alternative drug for MED-X.',
      }),
    );
    expect(clinicalSubstitution.body.fallbackReason).toBe('AI_OUTPUT_REJECTED');
  });

  it('falls back safely on timeout/provider failure and executes Gemini fetch transport cleanly without leaking keys', async () => {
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

    // Exercise createFetchGeminiTransport directly via stubbed fetch
    const originalFetch = globalThis.fetch;
    let capturedHeaderKey = '';
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      capturedHeaderKey = headers.get('x-goog-api-key') ?? '';
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(BASE_VALID) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const transport = createFetchGeminiTransport('server-key-xyz', 'gemini-2.5-flash');
      const output = await transport('prompt', AbortSignal.timeout(1000));
      expect(capturedHeaderKey).toBe('server-key-xyz');
      expect(JSON.parse(output)).toMatchObject({ summary: BASE_VALID.summary });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
