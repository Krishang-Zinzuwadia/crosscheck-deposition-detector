import { afterEach, describe, expect, it } from 'vitest';
import { POST as analyzePost } from '@/app/api/analyze/route';
import { GET as casesGet } from '@/app/api/cases/route';
import { GET as healthGet } from '@/app/api/health/route';
import { POST as parseFilePost } from '@/app/api/parse-file/route';
import { SAMPLE_CASES, getSampleCaseById } from '@/data/sampleCases';
import { runVerificationPipeline } from '@/engine/pipeline';
import type {
  AdjudicationRuleId,
  AnalysisReport,
  AnalyzedFinding,
  HealthResponse,
  ParsedFileResponse,
} from '@/engine/types';
import { runAnalysis } from '@/server/analyze';
import {
  DEFENSE_RECONCILER_JSON_SCHEMA,
  EXTRACTION_JSON_SCHEMA,
} from '@/server/llmExtractor';
import { RECORDED_EXAMPLES } from '@/server/recordedExamples';
import { findReplayFixture, transcriptPairFingerprint } from '@/server/replayFixtures';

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

/** Opens a built-in example the way the app does: replaying its recorded model run. */
async function runCaseReplay(caseId: string, enableDefenseReconciler = true): Promise<AnalysisReport> {
  const sample = getSampleCaseById(caseId);
  if (!sample) {
    throw new Error(`Sample case not found: ${caseId}`);
  }
  const report = await runAnalysis({
    transcript1: sample.transcript1,
    transcript2: sample.transcript2,
    mode: 'replay',
    provider: 'auto',
    enableDefenseReconciler,
  });
  if (report.audit.executionMode !== 'deterministic_replay') {
    throw new Error(`No recording replayed for: ${caseId}`);
  }
  return report;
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
function findingById(report: AnalysisReport, id: string): AnalyzedFinding {
  const f = report.allFindings.find((x) => x.id === id);
  if (!f) throw new Error(`Finding not found: ${id}`);
  return f;
}

type Strength = AnalyzedFinding['confidence']['impeachmentStrength'];

/** `strength` may list several values where a litigator would accept either. */
function expectOutcome(
  report: AnalysisReport,
  id: string,
  finalType: AnalyzedFinding['finalType'],
  ruleId: AdjudicationRuleId,
  strength?: Strength | Strength[],
): AnalyzedFinding {
  const f = findingById(report, id);
  expect(f.finalType, `${id} type (${f.classification.reason})`).toBe(finalType);
  expect(f.classification.ruleId, `${id} rule`).toBe(ruleId);
  if (strength) {
    expect([strength].flat(), `${id} strength (${f.confidence.finalScore})`).toContain(f.confidence.impeachmentStrength);
  }
  return f;
}

/** Active list: by finalScore, then DIRECT before INFERENTIAL, then rawTotal, then id. */
function expectRankedActive(findings: AnalyzedFinding[]): void {
  for (let i = 1; i < findings.length; i++) {
    const a = findings[i - 1].confidence;
    const b = findings[i].confidence;
    expect(a.finalScore).toBeGreaterThanOrEqual(b.finalScore);
    if (a.finalScore === b.finalScore && findings[i - 1].finalType === findings[i].finalType) {
      expect(a.rawTotal).toBeGreaterThanOrEqual(b.rawTotal);
    }
  }
}

describe('The built-in examples replay a recorded model run', () => {
  it('every sample case has a recording made from its current transcripts, ids `<case>-<n>`, one review entry per finding', () => {
    expect(Object.keys(RECORDED_EXAMPLES).sort()).toEqual(SAMPLE_CASES.map((c) => c.id).sort());
    for (const sample of SAMPLE_CASES) {
      const rec = RECORDED_EXAMPLES[sample.id];
      // An edited sample transcript must be re-recorded (eval/record-examples.ts), not replayed.
      expect(rec.transcriptFingerprint, sample.id).toBe(transcriptPairFingerprint(sample.transcript1, sample.transcript2));
      expect(rec.model.length, sample.id).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(rec.recordedAt)), sample.id).toBe(false);

      const ids = rec.candidates.map((c) => c.id);
      const prefix = ids[0].replace(/-1$/, '');
      expect(ids, sample.id).toEqual(ids.map((_, i) => `${prefix}-${i + 1}`));
      expect(rec.rebuttals.map((r) => r.candidateId), sample.id).toEqual(ids);
    }
  });

  it('replay reports the recorded model and applies its opposing-counsel review exactly as a live run does', async () => {
    for (const sample of SAMPLE_CASES) {
      const rec = RECORDED_EXAMPLES[sample.id];
      const report = await runCaseReplay(sample.id);
      expect(report.audit.providerUsed).toBe('replay');
      expect(report.audit.modelUsed).toBe(rec.model);
      expect(report.audit.defenseReconcilerUsed).toBe(true);

      const withoutReview = await runCaseReplay(sample.id, false);
      expect(withoutReview.audit.defenseReconcilerUsed).toBe(false);

      for (const f of report.allFindings) {
        const rebuttal = rec.rebuttals.find((r) => r.candidateId === f.id)!;
        expect(f.defenseRebuttal, f.id).toEqual(rebuttal);
        const defenseLines = f.confidence.adjustments.filter((a) => a.key === 'defense');
        const other = findingById(withoutReview, f.id);
        if (f.finalType !== 'FALSE_POSITIVE' && rebuttal.reconcilable) {
          expect(defenseLines, f.id).toHaveLength(1);
          // Either it costs points, or the record refutes it and it costs nothing.
          expect(defenseLines[0].points === 0 ? "Opposing counsel's explanation doesn't fit the record" : 'Opposing counsel has a plausible explanation').toBe(defenseLines[0].label);
          expect(f.confidence.rawTotal, f.id).toBe(other.confidence.rawTotal + defenseLines[0].points);
        } else {
          expect(defenseLines, f.id).toEqual([]);
          expect(f.confidence.rawTotal, f.id).toBe(other.confidence.rawTotal);
        }
        expect(other.confidence.adjustments.some((a) => a.key === 'defense'), f.id).toBe(false);
      }
    }
  });

  it('invalidates the replay fingerprint when a single character is edited', () => {
    const webb = getSampleCaseById('state-v-webb')!;
    expect(findReplayFixture(webb.transcript1, webb.transcript2)?.caseId).toBe('state-v-webb');
    expect(findReplayFixture(`${webb.transcript1} edited`, webb.transcript2)).toBeNull();
  });
});

describe('End-to-end pipeline on the five recorded examples, judged as a litigator would', () => {
  it('Case 1 (State v. Webb): 2 direct + 1 inferential, 3 dismissed; the bedtime estimates are the one override', async () => {
    const report = await runCaseReplay('state-v-webb');

    expect(report.audit.directCount).toBe(2);
    expect(report.audit.inferentialCount).toBe(1);
    expect(report.audit.activeCount).toBe(3);
    expect(report.audit.suppressedCount).toBe(3);
    expect(report.audit.deterministicOverrideCount).toBe(1);
    expect(report.audit.elapsedBetweenDepositions).toBe('6 months apart');

    // "I was at home all evening" vs "I think I went out briefly to get some groceries":
    // the alibi break. The later answer is hedged ("I think") and opposing counsel argues
    // "all evening" allowed an errand, so MEDIUM is fair; HIGH would be too.
    expectOutcome(report, 'webb-1', 'DIRECT', 'DIR-CONFIRMED', ['HIGH', 'MEDIUM']);
    // "I ordered pizza around 7pm" vs "I might have done both": pizza AND groceries
    expectOutcome(report, 'webb-2', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
    // "No, I was alone" (did you speak to anyone?) vs "We waved or something in the parking
    // lot" (did anyone see you?): a wave is not speaking, and alone is not unseen.
    expectOutcome(report, 'webb-3', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
    // "Around 10, maybe 10:30" vs "Midnight maybe": two estimates, the model's DIRECT is overridden
    const bedtime = expectOutcome(report, 'webb-4', 'INFERENTIAL', 'INF-BOTH-ESTIMATES', 'LOW');
    expect(bedtime.llmCandidateType).toBe('DIRECT');
    expect(bedtime.overridden).toBe(true);
    // "I don't even know where that is" (the warehouse) vs "I've driven through that part of
    // town" (the area): borderline, but knowing the neighbourhood is not knowing the building.
    expectOutcome(report, 'webb-5', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
    // "I'd never heard of him before this whole thing started" vs "I knew of him": the
    // question moved from "met" to "know", but the absolute first answer covers both.
    // Opposing counsel's point (the later answer has no date) keeps it from certain.
    const cho = expectOutcome(report, 'webb-6', 'DIRECT', 'DIR-CONFIRMED', ['HIGH', 'MEDIUM']);
    expect(cho.scopeAlignment.scopeShiftKind).toBe('modality');

    for (const f of report.allFindings) {
      expect(f.t1Grounding.groundingScore).toBe(1.0);
      expect(f.t2Grounding.groundingScore).toBe(1.0);
      expect(f.t1Grounding.citation).toMatch(/^lines? \d+/);
    }
    expectRankedActive(report.activeFindings);
  });

  it('Case 2 (Apex v. Vance): the NDA denial is direct; 4 close figures dismissed as normal estimating', async () => {
    const report = await runCaseReplay('apex-v-vance');

    expect(report.audit.totalCandidatesExtracted).toBe(7);
    // Counts are not asserted: vance-5 and vance-6 are disputed (see the tests below).

    // "around 8:00 AM" vs "8:05 AM"; "roughly $50,000" vs "$48,500"; "three weeks" vs "21 days";
    // "maybe a dozen emails at most" vs "11 emails". The model dismissed each itself and the
    // figure check agrees.
    for (const id of ['vance-1', 'vance-2', 'vance-3', 'vance-4']) {
      const f = expectOutcome(report, id, 'FALSE_POSITIVE', 'FP-WITHIN-ESTIMATE');
      expect(f.confidence.finalScore).toBeLessThanOrEqual(25);
      expect(f.classification.suppressionCategory).toBe('Normal approximation');
    }
    // "I never signed any non-disclosure agreement with Meridian" vs "I signed the mutual
    // confidentiality agreement with Meridian on June 2nd"
    expectOutcome(report, 'vance-7', 'DIRECT', 'DIR-CONFIRMED', 'HIGH');
    // "The total payment was roughly $50,000" vs "we wired $185,000 to Meridian Partners in
    // June": the model read it as INFERENTIAL ("the wire was covered by the same June
    // authorization"), but both answers give the June total to Meridian and no estimate of
    // $50,000 reaches $185,000, so it is DIRECT, as the case's own description says.
    expectOutcome(report, 'vance-5', 'DIRECT', 'DIR-SAME-QUESTION-FIGURES', 'HIGH');
    expectRankedActive(report.activeFindings);
  });

  // Regression. vance-5: "The total payment was roughly $50,000 for preliminary market
  // research" vs "The ledger shows we wired $185,000 to Meridian Partners in June". Same
  // payee, same month, 3.7 times the figure: the headline impeachment in this case. It used
  // to score 53 (LOW): -6 for "roughly" as hedging and -8 for an "imprecise estimate"
  // argument, although the figure check had already found $185,000 far outside any
  // estimate of $50,000. "Roughly" can't excuse a $135,000 gap. Opposing counsel's "authorized,
  // not paid" argument no longer costs points either: both questions ask for the June total
  // to Meridian, the ledger already counts them as the same question, and the answer itself
  // says "total payment".
  it('vance-5 ("roughly $50,000" vs "$185,000" to Meridian in June) is not a weak finding', async () => {
    const report = await runCaseReplay('apex-v-vance');
    const f = findingById(report, 'vance-5');
    expect(f.confidence.impeachmentStrength).not.toBe('LOW');
    expect(f.confidence.adjustments.some((a) => a.key === 'hedging')).toBe(false);
  });

  // DISAGREEMENT WITH CURRENT OUTCOME (left failing on purpose).
  // vance-6: "I left the office at 5:00 PM sharp and drove straight home" (when did you
  // leave?) vs "I badged into the Floor 4 server room at 7:15 PM to pull the backup drives"
  // (your movements after business hours?). Not impossible, since he could have gone back,
  // but the first account presents the evening as over at 5:00 and omits a return to pull
  // backup drives in a data-exfiltration case. That is an inferential conflict (an
  // undisclosed return) a litigator would use. The model labelled it FALSE_POSITIVE
  // (NON_EXCLUSIVE_ADDITION) and the adjudicator accepts a model dismissal unless figures
  // disagree, so it is shown as "Raising it would likely cost you credibility".
  it.fails('vance-6 ("left at 5:00 PM sharp and drove straight home" vs "badged into the server room at 7:15 PM") is kept, not dismissed', async () => {
    const report = await runCaseReplay('apex-v-vance');
    expect(findingById(report, 'vance-6').finalType).toBe('INFERENTIAL');
  });

  it('Case 3 (Mercer v. St. Jude): 2 direct + 1 inferential; scope shift and added detail dismissed', async () => {
    const report = await runCaseReplay('mercer-v-st-jude');

    expect(report.audit.activeCount).toBe(3);
    expect(report.audit.directCount).toBe(2);
    expect(report.audit.inferentialCount).toBe(1);
    expect(report.audit.suppressedCount).toBe(2);

    // "I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without
    // stepping out once" vs "I stepped down to the 3rd-floor nurses' station at 3:15 PM"
    expectOutcome(report, 'mercer-1', 'DIRECT', 'DIR-CONFIRMED', 'HIGH');
    // "I did not learn of any allergic reaction until after Monday morning rounds" vs
    // "I ordered epinephrine Sunday evening after seeing the rash spreading": needs the
    // medical fact that epinephrine for a spreading rash treats an allergic reaction, so
    // INFERENTIAL is right. Its strength is disputed below.
    expectOutcome(report, 'mercer-2', 'INFERENTIAL', 'INF-NEEDS-ASSUMPTION');
    // "The patient's vitals were textbook from start to finish" vs "blood pressure dropped
    // sharply for four minutes, which is why we paused the incision". Direct, but our word
    // lists don't know that blood pressure is a vital sign, so no check confirms it.
    expectOutcome(report, 'mercer-3', 'DIRECT', 'DIR-AS-READ', ['HIGH', 'MEDIUM']);
    // "I never approved off-label dosing protocols at St. Jude" vs "In my private clinic
    // consultations, I occasionally adjusted protocols": different places, both can be true.
    expectOutcome(report, 'mercer-4', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
    // "antibiotics" vs "500mg amoxicillin twice daily"
    expectOutcome(report, 'mercer-5', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
    expect(report.suppressedFindings.map((f) => f.id).sort()).toEqual(['mercer-4', 'mercer-5']);
    expectRankedActive(report.activeFindings);
  });

  // DISAGREEMENT WITH CURRENT OUTCOME (left failing on purpose).
  // mercer-2: "I did not learn of any allergic reaction until after Monday morning rounds"
  // vs "I ordered epinephrine Sunday evening after seeing the rash spreading along her
  // forearm". A physician who orders epinephrine for a spreading rash is treating an
  // allergic reaction; with the pharmacy timestamp this is a strong chronology impeachment.
  // It scores 59 (LOW, "corroborate it with documents"): inferential start 55, +12 for
  // two confirmations, then -8 because opposing counsel argued he "may have treated a
  // symptom before identifying its cause". The -8 applies to any reconcilable review,
  // however thin, and here it decides the band.
  it.fails('mercer-2 ("did not learn of any allergic reaction until after Monday" vs "ordered epinephrine Sunday evening") is not a weak finding', async () => {
    const report = await runCaseReplay('mercer-v-st-jude');
    expect(findingById(report, 'mercer-2').confidence.impeachmentStrength).not.toBe('LOW');
  });

  it('Case 4 (In re Horizon Logistics, clean control): nothing to impeach; all 5 dismissed', async () => {
    const report = await runCaseReplay('horizon-logistics-control');

    expect(report.audit.activeCount).toBe(0);
    expect(report.audit.directCount).toBe(0);
    expect(report.audit.inferentialCount).toBe(0);
    expect(report.audit.suppressedCount).toBe(5);
    expect(report.activeFindings).toEqual([]);
    expect(report.audit.averageActiveConfidence).toBeNull();
    expect(report.audit.elapsedBetweenDepositions).toBe('14 months apart');

    // "around 2:00 PM" vs "2:10 PM"; "about $200" vs "$215"; "roughly 45 minutes" vs "40 minutes"
    for (const id of ['horizon-1', 'horizon-2', 'horizon-3']) {
      const f = expectOutcome(report, id, 'FALSE_POSITIVE', 'FP-WITHIN-ESTIMATE');
      expect(f.classification.suppressionCategory).toBe('Normal approximation');
    }
    // "Nobody ever asked me to change any figures on the bill of lading" vs "no one at
    // Horizon ever told me to alter the bill of lading": the same denial twice.
    expectOutcome(report, 'horizon-4', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
    // "I don't recall the badge number" vs "I still don't remember his badge number"
    expectOutcome(report, 'horizon-5', 'FALSE_POSITIVE', 'FP-COMPATIBLE');
  });

  it('Case 5 (Sterling Bank v. Morales, courtroom format): 3 direct, 2 dismissed, page:line citations, objections kept out', async () => {
    const report = await runCaseReplay('sterling-bank-morales');

    expect(report.audit.activeCount).toBe(3);
    expect(report.audit.directCount).toBe(3);
    expect(report.audit.suppressedCount).toBe(2);
    expect(report.transcript1.totalObjections).toBe(3);
    expect(report.transcript2.totalObjections).toBe(3);

    // "around 3:00 PM" vs "at 3:08 PM"
    expectOutcome(report, 'morales-1', 'FALSE_POSITIVE', 'FP-WITHIN-ESTIMATE');
    // "I never authorized any wire transfer to Caymus Holdings" vs "I signed the authorization form"
    expectOutcome(report, 'morales-2', 'DIRECT', 'DIR-CONFIRMED', 'HIGH');
    // "No, never." (communicated with Victor Alvarez?) vs "several phone calls with Victor Alvarez"
    expectOutcome(report, 'morales-3', 'DIRECT', 'DIR-CONFIRMED', 'HIGH');
    // "I was in Chicago all day for a trade conference and never left Illinois" vs "I flew
    // into Miami for an afternoon client meeting on April 5th": the alibi collapses.
    expectOutcome(report, 'morales-4', 'DIRECT', 'DIR-CONFIRMED', 'HIGH');
    // "Chief Financial Officer of Morales Logistics LLC" vs "Chief Financial Officer at that time"
    expectOutcome(report, 'morales-5', 'FALSE_POSITIVE', 'FP-COMPATIBLE');

    for (const f of report.allFindings) {
      expect(f.t1Grounding.citation).toMatch(/^14:\d+(–\d+)?$/);
      expect(f.t2Grounding.citation).toMatch(/^15:\d+(–\d+)?$/);
      expect(f.t1Grounding.verifiedQuote).not.toMatch(/Objection/i);
      expect(f.t2Grounding.verifiedQuote).not.toMatch(/Objection/i);
    }
    expectRankedActive(report.activeFindings);
  });

  it('ranks tied scores by the uncapped total: a DIRECT clamped at 97 with more evidence comes first', () => {
    const t1 = [
      'Deposition of Alex Rivera — January 5, 2024',
      'Q: Did you sign the non-disclosure agreement with Meridian?',
      'A: No, never. I definitely never signed any non-disclosure agreement with Meridian.',
      'Q: Did you ever wire money to Caymus Holdings?',
      'A: No, never. I absolutely never authorized any wire to Caymus Holdings.',
    ].join('\n');
    const t2 = [
      'Deposition of Alex Rivera — July 5, 2024',
      'Q: Did you sign the non-disclosure agreement with Meridian?',
      'A: Yes, I definitely, 100% signed the non-disclosure agreement with Meridian.',
      'Q: Let us turn to the bank records from that spring.',
      'A: Yes, I definitely authorized the wire to Caymus Holdings myself.',
    ].join('\n');
    const base = {
      t1TurnId: null,
      t2TurnId: null,
      t1ContextQuestion: null,
      t2ContextQuestion: null,
      candidateType: 'DIRECT' as const,
      contradictionMechanism: 'EXPLICIT_NEGATION' as const,
      legalSignificance: 'Credibility.',
      impeachmentScript: { commit: 'a', credit: 'b', confront: 'c' },
    };
    const report = runVerificationPipeline({
      transcript1: t1,
      transcript2: t2,
      executionMode: 'deterministic_replay',
      candidates: [
        {
          ...base,
          id: 'a-wire',
          topic: 'Wire to Caymus',
          t1Quote: 'No, never. I absolutely never authorized any wire to Caymus Holdings.',
          t2Quote: 'Yes, I definitely authorized the wire to Caymus Holdings myself.',
          subjectEntity: 'Caymus Holdings',
          inferenceChain: { premise1: 'Denied.', premise2: 'Admitted.', bridgingAssumption: null, conflictConclusion: 'Direct.' },
        },
        {
          ...base,
          id: 'z-nda',
          topic: 'Meridian NDA',
          t1Quote: 'No, never. I definitely never signed any non-disclosure agreement with Meridian.',
          t2Quote: 'Yes, I definitely, 100% signed the non-disclosure agreement with Meridian.',
          subjectEntity: 'Meridian',
          inferenceChain: { premise1: 'Denied.', premise2: 'Admitted.', bridgingAssumption: null, conflictConclusion: 'Direct.' },
        },
      ],
    });

    const [first, second] = report.activeFindings;
    // precondition: both capped at 97, different uncapped totals
    expect(first.confidence.finalScore).toBe(97);
    expect(second.confidence.finalScore).toBe(97);
    expect(first.confidence.rawTotal).not.toBe(second.confidence.rawTotal);

    expect(first.confidence.rawTotal).toBeGreaterThan(second.confidence.rawTotal);
    // id order would have put 'a-wire' first; the larger uncapped total wins instead
    expect(first.id).toBe('z-nda');
  });
});


describe('Next.js App Router API Route Handlers', () => {
  it('GET /api/health returns 200 OK with the engine version and provider telemetry', async () => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    const response = await healthGet();
    expect(response.status).toBe(200);
    const body = (await response.json()) as HealthResponse;

    expect(body.status).toBe('ok');
    expect(body.engineVersion).toBe('1.0.0');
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
    expect(report.audit.modelUsed).toBe(RECORDED_EXAMPLES['state-v-webb'].model);
    expect(report.audit.defenseReconcilerUsed).toBe(true);
    expect(report.audit.activeCount).toBe(3);
    expect(report.audit.suppressedCount).toBe(3);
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
