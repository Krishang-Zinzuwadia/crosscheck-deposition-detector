import { afterEach, describe, expect, it } from 'vitest';
import { POST as analyzePost } from '@/app/api/analyze/route';
import { GET as casesGet } from '@/app/api/cases/route';
import { GET as healthGet } from '@/app/api/health/route';
import { POST as parseFilePost } from '@/app/api/parse-file/route';
import { SAMPLE_CASES, getSampleCaseById } from '@/data/sampleCases';
import { runVerificationPipeline } from '@/engine/pipeline';
import type { AnalysisReport, HealthResponse, ParsedFileResponse } from '@/engine/types';
import {
  DEFENSE_RECONCILER_JSON_SCHEMA,
  EXTRACTION_JSON_SCHEMA,
} from '@/server/llmExtractor';
import { findReplayFixture } from '@/server/replayFixtures';

const ORIGINAL_OPENAI_KEY = process.env.OPENAI_API_KEY;
const ORIGINAL_ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;

afterEach(() => {
  if (ORIGINAL_OPENAI_KEY === undefined) {
    delete process.env.OPENAI_API_KEY;
  } else {
    process.env.OPENAI_API_KEY = ORIGINAL_OPENAI_KEY;
  }
  if (ORIGINAL_ANTHROPIC_KEY === undefined) {
    delete process.env.ANTHROPIC_API_KEY;
  } else {
    process.env.ANTHROPIC_API_KEY = ORIGINAL_ANTHROPIC_KEY;
  }
});

function runCaseReplay(caseId: string): AnalysisReport {
  const sample = getSampleCaseById(caseId);
  if (!sample) {
    throw new Error(`Sample case not found: ${caseId}`);
  }
  const replay = findReplayFixture(sample.transcript1, sample.transcript2);
  if (!replay) {
    throw new Error(`Replay fixture not matched for: ${caseId}`);
  }
  return runVerificationPipeline({
    transcript1: sample.transcript1,
    transcript2: sample.transcript2,
    candidates: replay.candidates,
    executionMode: 'deterministic_replay',
    modelUsed: 'deterministic-replay-v2',
  });
}

function collectObjectKeysDeep(node: unknown, keys: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectObjectKeysDeep(item, keys);
    }
    return keys;
  }
  if (node !== null && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      keys.push(k);
      collectObjectKeysDeep(v, keys);
    }
  }
  return keys;
}

function assertAdditionalPropertiesFalseDeep(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      assertAdditionalPropertiesFalseDeep(item);
    }
    return;
  }
  if (node !== null && typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (rec.type === 'object') {
      expect(rec.additionalProperties).toBe(false);
    }
    for (const value of Object.values(rec)) {
      assertAdditionalPropertiesFalseDeep(value);
    }
  }
}

describe('End-to-End Verification Pipeline — All 5 Legal Benchmark Cases', () => {
  it('Case 1 (State v. Webb): 2 Direct + 3 Inferential + 2 Suppressed + bedtime override', () => {
    const report = runCaseReplay('state-v-webb');

    expect(report.audit.directCount).toBe(2);
    expect(report.audit.inferentialCount).toBe(3);
    expect(report.audit.activeCount).toBe(5);
    expect(report.audit.suppressedCount).toBe(2);
    expect(report.audit.deterministicOverrideCount).toBeGreaterThanOrEqual(1);
    expect(report.audit.elapsedBetweenDepositions).toBe('6 months apart');

    const bedtime = report.activeFindings.find((f) => f.id === 'webb-4')!;
    expect(bedtime.llmCandidateType).toBe('DIRECT');
    expect(bedtime.finalType).toBe('INFERENTIAL');
    expect(bedtime.overridden).toBe(true);
    expect(bedtime.classification.ruleId).toBe('INF-TEMPORAL-ESTIMATE');

    for (const f of report.allFindings) {
      expect(f.t1Grounding.groundingScore).toBe(1.0);
      expect(f.t2Grounding.groundingScore).toBe(1.0);
    }
  });

  it('Case 2 (Apex Corp. v. Vance): 3 Active (2 Direct + 1 Inferential) + 4 Suppressed tolerance FPs', () => {
    const report = runCaseReplay('apex-v-vance');

    expect(report.audit.activeCount).toBe(3);
    expect(report.audit.directCount).toBe(2);
    expect(report.audit.inferentialCount).toBe(1);
    expect(report.audit.suppressedCount).toBe(4);
    expect(report.audit.deterministicOverrideCount).toBeGreaterThanOrEqual(2);

    for (const fp of report.suppressedFindings) {
      expect(fp.classification.ruleId).toBe('FP-TOLERANCE-OVERLAP');
      expect(fp.confidence.finalScore).toBeLessThanOrEqual(25);
    }
  });

  it('Case 3 (Mercer v. St. Jude Medical): 4 Active (2 Direct + 2 Inferential) + 1 Suppressed', () => {
    const report = runCaseReplay('mercer-v-st-jude');

    expect(report.audit.activeCount).toBe(4);
    expect(report.audit.directCount).toBe(2);
    expect(report.audit.inferentialCount).toBe(2);
    expect(report.audit.suppressedCount).toBe(1);
    expect(report.suppressedFindings[0].id).toBe('mercer-5');
    expect(report.suppressedFindings[0].overridden).toBe(true);
    expect(report.suppressedFindings[0].classification.ruleId).toBe('FP-NON-EXCLUSIVE');
  });

  it('Case 4 (In re Horizon Logistics — Clean Control): 0 Active contradictions + 3 Suppressed', () => {
    const report = runCaseReplay('horizon-logistics-control');

    expect(report.audit.activeCount).toBe(0);
    expect(report.audit.directCount).toBe(0);
    expect(report.audit.inferentialCount).toBe(0);
    expect(report.audit.suppressedCount).toBe(3);
    expect(report.activeFindings).toEqual([]);
    expect(report.audit.averageActiveConfidence).toBeNull();
    expect(report.audit.elapsedBetweenDepositions).toBe('14 months apart');

    for (const fp of report.suppressedFindings) {
      expect(fp.overridden).toBe(true);
      expect(fp.classification.ruleId).toBe('FP-TOLERANCE-OVERLAP');
    }
  });

  it('Case 5 (Sterling Bank v. Morales — Courtroom Format): 3 Active + 1 Suppressed + P14:/P15: citations & isolated objections', () => {
    const report = runCaseReplay('sterling-bank-morales');

    expect(report.audit.activeCount).toBe(3);
    expect(report.audit.directCount).toBe(2);
    expect(report.audit.inferentialCount).toBe(1);
    expect(report.audit.suppressedCount).toBe(1);
    expect(report.transcript1.totalObjections).toBe(3);
    expect(report.transcript2.totalObjections).toBe(3);

    for (const f of report.allFindings) {
      expect(f.t1Grounding.citation).toMatch(/^P14:L\d+/);
      expect(f.t2Grounding.citation).toMatch(/^P15:L\d+/);
      expect(f.t1Grounding.verifiedQuote).not.toMatch(/Objection/i);
      expect(f.t2Grounding.verifiedQuote).not.toMatch(/Objection/i);
    }
  });

  it('invalidates SHA-256 replay fingerprint immediately when a single character is edited', () => {
    const webb = getSampleCaseById('state-v-webb')!;
    expect(findReplayFixture(webb.transcript1, webb.transcript2)?.caseId).toBe(
      'state-v-webb',
    );
    expect(
      findReplayFixture(`${webb.transcript1} edited`, webb.transcript2),
    ).toBeNull();
  });
});

describe('Next.js App Router API Route Handlers', () => {
  it('GET /api/health returns 200 OK with engineVersion 2.0.0 and provider telemetry', async () => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    const response = await healthGet();
    expect(response.status).toBe(200);
    const body = (await response.json()) as HealthResponse;

    expect(body.status).toBe('ok');
    expect(body.engineVersion).toBe('2.0.0');
    expect(body.hasOpenAiKey).toBe(false);
    expect(body.hasAnthropicKey).toBe(false);
    expect(body.hasServerApiKey).toBe(false);
    expect(body.activeDefaultProvider).toBe('replay');
  });

  it('GET /api/cases returns all 5 built-in legal cases with Cache-Control header', async () => {
    const response = await casesGet();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('max-age=300');

    const body = (await response.json()) as { cases: typeof SAMPLE_CASES };
    expect(body.cases).toHaveLength(5);
    expect(body.cases.map((c) => c.id)).toEqual([
      'state-v-webb',
      'apex-v-vance',
      'mercer-v-st-jude',
      'horizon-logistics-control',
      'sterling-bank-morales',
    ]);
  });

  it('POST /api/analyze executes deterministic replay cleanly on Marcus Webb transcripts', async () => {
    const webb = getSampleCaseById('state-v-webb')!;
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript1: webb.transcript1,
        transcript2: webb.transcript2,
        mode: 'replay',
      }),
    });

    const response = await analyzePost(req);
    expect(response.status).toBe(200);
    const report = (await response.json()) as AnalysisReport;

    expect(report.audit.executionMode).toBe('deterministic_replay');
    expect(report.audit.providerUsed).toBe('replay');
    expect(report.audit.activeCount).toBe(5);
    expect(report.audit.suppressedCount).toBe(2);
  });

  it('POST /api/analyze returns 400 VALIDATION_ERROR on short/empty transcripts and 400 INVALID_JSON on malformed JSON', async () => {
    const shortReq = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript1: 'Too short',
        transcript2: 'Also short',
      }),
    });
    const shortRes = await analyzePost(shortReq);
    expect(shortRes.status).toBe(400);
    const shortBody = (await shortRes.json()) as { code: string };
    expect(shortBody.code).toBe('VALIDATION_ERROR');

    const badJsonReq = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    const badJsonRes = await analyzePost(badJsonReq);
    expect(badJsonRes.status).toBe(400);
    const badJsonBody = (await badJsonRes.json()) as { code: string };
    expect(badJsonBody.code).toBe('INVALID_JSON');
  });

  it('POST /api/analyze falls back to local_heuristic on edited custom text with zero API keys', async () => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    const customT1 = [
      'Deposition of Alex Rivera — January 5, 2024',
      'Q: Did you ever sign the Meridian vendor contract?',
      'A: No, never. I never signed any Meridian vendor contract.',
    ].join('\n');
    const customT2 = [
      'Deposition of Alex Rivera — July 5, 2024',
      'Q: Did you sign the Meridian vendor contract?',
      'A: Yes, I signed the Meridian vendor contract on December 1st.',
    ].join('\n');

    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript1: customT1,
        transcript2: customT2,
        mode: 'auto',
      }),
    });

    const response = await analyzePost(req);
    expect(response.status).toBe(200);
    const report = (await response.json()) as AnalysisReport;

    expect(report.audit.executionMode).toBe('local_heuristic');
    expect(report.audit.providerUsed).toBe('local');
    expect(report.audit.directCount).toBeGreaterThanOrEqual(1);
  });

  it('POST /api/analyze returns 400 MISSING_API_KEY when mode="live" is requested without keys', async () => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    const webb = getSampleCaseById('state-v-webb')!;
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript1: webb.transcript1,
        transcript2: webb.transcript2,
        mode: 'live',
        provider: 'openai',
      }),
    });

    const response = await analyzePost(req);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe('MISSING_API_KEY');
  });

  it('POST /api/parse-file extracts text cleanly from a valid .txt multipart upload', async () => {
    const content = 'Deposition of Test Witness — May 1, 2024\r\nQ: Were you there?\r\nA: No, never.';
    const formData = new FormData();
    formData.append(
      'file',
      new File([content], 'deposition_one.txt', { type: 'text/plain' }),
    );

    const req = new Request('http://localhost/api/parse-file', {
      method: 'POST',
      body: formData,
    });

    const response = await parseFilePost(req);
    expect(response.status).toBe(200);
    const body = (await response.json()) as ParsedFileResponse;

    expect(body.filename).toBe('deposition_one.txt');
    expect(body.fileType).toBe('txt');
    expect(body.pageCount).toBeNull();
    expect(body.text).toBe(
      'Deposition of Test Witness — May 1, 2024\nQ: Were you there?\nA: No, never.',
    );
    expect(body.charCount).toBe(body.text.length);
  });

  it('POST /api/parse-file rejects empty file (400), missing file (400), and unsupported extension (415)', async () => {
    const emptyForm = new FormData();
    emptyForm.append('file', new File([''], 'empty.txt', { type: 'text/plain' }));
    const emptyRes = await parseFilePost(
      new Request('http://localhost/api/parse-file', {
        method: 'POST',
        body: emptyForm,
      }),
    );
    expect(emptyRes.status).toBe(400);
    expect(((await emptyRes.json()) as { code: string }).code).toBe('EMPTY_FILE');

    const missingForm = new FormData();
    const missingRes = await parseFilePost(
      new Request('http://localhost/api/parse-file', {
        method: 'POST',
        body: missingForm,
      }),
    );
    expect(missingRes.status).toBe(400);
    expect(((await missingRes.json()) as { code: string }).code).toBe('MISSING_FILE');

    const unsupportedForm = new FormData();
    unsupportedForm.append(
      'file',
      new File(['binary'], 'malware.exe', { type: 'application/octet-stream' }),
    );
    const unsupportedRes = await parseFilePost(
      new Request('http://localhost/api/parse-file', {
        method: 'POST',
        body: unsupportedForm,
      }),
    );
    expect(unsupportedRes.status).toBe(415);
    expect(((await unsupportedRes.json()) as { code: string }).code).toBe(
      'UNSUPPORTED_FILE_TYPE',
    );
  });
});

describe('Static LLM JSON Schema Hard-Rule Audit (Zero LLM Confidence Keys)', () => {
  it('EXTRACTION_JSON_SCHEMA and DEFENSE_RECONCILER_JSON_SCHEMA contain zero confidence/score/probability/certainty keys', () => {
    const forbidden = new Set(['confidence', 'score', 'probability', 'certainty']);

    const extractionKeys = collectObjectKeysDeep(EXTRACTION_JSON_SCHEMA);
    const reconcilerKeys = collectObjectKeysDeep(DEFENSE_RECONCILER_JSON_SCHEMA);

    for (const key of [...extractionKeys, ...reconcilerKeys]) {
      expect(forbidden.has(key.toLowerCase())).toBe(false);
    }

    assertAdditionalPropertiesFalseDeep(EXTRACTION_JSON_SCHEMA);
    assertAdditionalPropertiesFalseDeep(DEFENSE_RECONCILER_JSON_SCHEMA);
  });
});
