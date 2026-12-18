import { describe, expect, it } from 'vitest';
import { SAMPLE_CASES, getSampleCaseById } from '@/data/sampleCases';
import { adjudicateCandidate } from '@/engine/adjudicator';
import {
  ALLOWED_RANGE,
  POINTS,
  STARTING_POINT,
  computeConfidence,
  type ConfidenceParams,
} from '@/engine/confidence';
import { analyzeHedging } from '@/engine/hedging';
import { analyzePolarity } from '@/engine/polarity';
import { analyzeScopeAlignment } from '@/engine/scopeAlignment';
import { compareTemporalNumeric } from '@/engine/temporalNumeric';
import {
  DefenseRebuttalSchema,
  LlmCandidateSchema,
  type AnalysisReport,
  type AnalyzedFinding,
  type ClassificationDecision,
  type ConfidenceBreakdownResult,
  type DefenseRebuttal,
  type LlmCandidate,
  type QuoteGroundingResult,
  type ScopeAlignmentAnalysis,
} from '@/engine/types';
import { runAnalysis } from '@/server/analyze';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBaseCandidate(overrides: Partial<LlmCandidate> = {}): LlmCandidate {
  return {
    id: 'conf-1',
    topic: 'Meridian agreement',
    t1TurnId: 'T1',
    t2TurnId: 'T1',
    t1Quote: 'I did not sign the agreement with Meridian.',
    t2Quote: 'I signed the agreement with Meridian on June 2nd.',
    t1ContextQuestion: 'Did you sign an agreement with Meridian?',
    t2ContextQuestion: 'Did you sign an agreement with Meridian?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
    inferenceChain: {
      premise1: 'Denied signing the Meridian agreement.',
      premise2: 'Admitted signing the Meridian agreement.',
      bridgingAssumption: null,
      conflictConclusion: 'Denial and admission cannot both be true.',
    },
    subjectEntity: 'Meridian agreement',
    legalSignificance: 'Credibility on a material contract.',
    impeachmentScript: {
      commit: 'You signed the Meridian agreement on June 2nd?',
      credit: 'You were under oath in your first deposition?',
      confront: 'You said then: "I did not sign the agreement with Meridian."',
    },
    ...overrides,
  };
}

function makeGrounding(quote: string, score = 1.0): QuoteGroundingResult {
  return {
    requestedQuote: quote,
    verifiedQuote: score >= 0.55 ? quote : '',
    matchType: score === 1 ? 'EXACT' : score >= 0.95 ? 'NORMALIZED' : score >= 0.55 ? 'FUZZY' : 'UNGROUNDED',
    groundingScore: score,
    charStart: 0,
    charEnd: quote.length,
    lineStart: 4,
    lineEnd: 4,
    pageStart: null,
    pageEnd: null,
    citation: score >= 0.55 ? 'line 4' : 'Not found in transcript',
    turnId: 'T1',
    questionLeakage: false,
    transcriptSwap: false,
  };
}

function buildConfidenceParams(
  candidate: LlmCandidate,
  overrides: Partial<ConfidenceParams> = {},
): ConfidenceParams {
  const t1Grounding = overrides.t1Grounding ?? makeGrounding(candidate.t1Quote);
  const t2Grounding = overrides.t2Grounding ?? makeGrounding(candidate.t2Quote);
  const t1Hedging = overrides.t1Hedging ?? analyzeHedging(candidate.t1Quote);
  const t2Hedging = overrides.t2Hedging ?? analyzeHedging(candidate.t2Quote);
  const intervalComparison =
    overrides.intervalComparison ??
    compareTemporalNumeric(candidate.t1Quote, candidate.t2Quote, candidate.t1ContextQuestion, candidate.t2ContextQuestion);
  const polarity = overrides.polarity ?? analyzePolarity(candidate.t1Quote, candidate.t2Quote);
  const scopeAlignment =
    overrides.scopeAlignment ??
    analyzeScopeAlignment(
      candidate.t1ContextQuestion,
      candidate.t1Quote,
      candidate.t2ContextQuestion,
      candidate.t2Quote,
      candidate.subjectEntity,
    );
  const decision: ClassificationDecision =
    overrides.decision ??
    adjudicateCandidate({
      candidate,
      t1Grounding,
      t2Grounding,
      t1Hedging,
      t2Hedging,
      intervalComparison,
      polarity,
      scopeAlignment,
      defenseRebuttal: overrides.defenseRebuttal ?? null,
    });

  return {
    candidate,
    t1Grounding,
    t2Grounding,
    t1Hedging,
    t2Hedging,
    intervalComparison,
    polarity,
    scopeAlignment,
    decision,
    defenseRebuttal: overrides.defenseRebuttal ?? null,
    isLiveDefenseRebuttal: overrides.isLiveDefenseRebuttal ?? false,
  };
}

function score(candidate: LlmCandidate, overrides: Partial<ConfidenceParams> = {}): ConfidenceBreakdownResult {
  return computeConfidence(buildConfidenceParams(candidate, overrides));
}

function forcedDecision(finalType: ClassificationDecision['finalType']): ClassificationDecision {
  return {
    llmCandidateType: finalType,
    finalType,
    overridden: false,
    ruleId: finalType === 'DIRECT' ? 'DIR-AS-READ' : 'INF-NEEDS-ASSUMPTION',
    reason: 'Forced decision for an isolated ledger test.',
    suppressionCategory: null,
  };
}

/** Each built-in example as the app opens it: its recorded model run, opposing-counsel review included. */
async function runCaseReplay(caseId: string): Promise<AnalysisReport> {
  const sample = getSampleCaseById(caseId)!;
  const report = await runAnalysis({
    transcript1: sample.transcript1,
    transcript2: sample.transcript2,
    mode: 'replay',
    provider: 'auto',
    enableDefenseReconciler: true,
  });
  if (report.audit.executionMode !== 'deterministic_replay') throw new Error(`No recording for ${caseId}`);
  return report;
}

const SAMPLE_REPORTS = new Map<string, AnalysisReport>(
  await Promise.all(SAMPLE_CASES.map(async (c) => [c.id, await runCaseReplay(c.id)] as const)),
);
const sampleReport = (caseId: string): AnalysisReport => SAMPLE_REPORTS.get(caseId)!;
const ALL_SAMPLE_FINDINGS: AnalyzedFinding[] = SAMPLE_CASES.flatMap((c) => sampleReport(c.id).allFindings);

function pointsOf(conf: ConfidenceBreakdownResult, key: string): number {
  return conf.adjustments.filter((a) => a.key === key).reduce((sum, a) => sum + a.points, 0);
}

/** Every number in a ledger must come from the POINTS table. */
const ALLOWED_POINTS = new Set<number>([
  POINTS.quoteApproximate,
  POINTS.quoteLoose,
  POINTS.absolutesPerDeposition,
  POINTS.absolutesPerDeposition * 2,
  POINTS.hedgingPerDeposition,
  POINTS.hedgingPerDeposition * 2,
  POINTS.firstConfirmation,
  POINTS.extraConfirmation,
  POINTS.noConfirmationDirect,
  POINTS.sameQuestion,
  POINTS.differentQuestions,
  POINTS.differentQuestionsCovered,
  POINTS.opposingExplanation,
  POINTS.dismissedConfirmed,
  POINTS.dismissedQuoteMissing,
  POINTS.dismissedWasFlagged,
]);

const JARGON: RegExp[] = [
  /\b(FP|INF|DIR)-[A-Z]/,
  /\b(DIRECT|INFERENTIAL|FALSE_POSITIVE)\b/,
  /\b[A-Z]{2,}_[A-Z_]{2,}\b/,
  /epistemic/i,
  /\bT[12]\b/,
  /\bLLM\b/i,
  /weight|factor|guardrail/i,
];

function expectPlainEnglish(text: string, context: string): void {
  expect(text.trim().length, context).toBeGreaterThan(0);
  for (const pattern of JARGON) {
    expect(text, `${context}: ${pattern}`).not.toMatch(pattern);
  }
}

/** Check the full ledger contract for one result. */
function expectValidLedger(conf: ConfidenceBreakdownResult, finalType: ClassificationDecision['finalType'], context: string): void {
  const range = ALLOWED_RANGE[finalType];
  expect(conf.startingPoint, context).toBe(STARTING_POINT[finalType].points);
  expect(conf.startingReason, context).toBe(STARTING_POINT[finalType].reason);
  expect(conf.range, context).toEqual(range);
  expect(conf.rawTotal, context).toBe(conf.startingPoint + conf.adjustments.reduce((s, a) => s + a.points, 0));
  expect(conf.finalScore, context).toBe(Math.min(range.max, Math.max(range.min, conf.rawTotal)));
  expect(Number.isInteger(conf.finalScore), context).toBe(true);
  expect(conf.finalScore, context).toBeGreaterThanOrEqual(range.min);
  expect(conf.finalScore, context).toBeLessThanOrEqual(range.max);

  const expectedStrength =
    finalType === 'FALSE_POSITIVE' ? 'LOW' : conf.finalScore >= 80 ? 'HIGH' : conf.finalScore >= 60 ? 'MEDIUM' : 'LOW';
  expect(conf.impeachmentStrength, context).toBe(expectedStrength);

  for (const a of conf.adjustments) {
    expect(Number.isInteger(a.points), `${context} ${a.key}`).toBe(true);
    if (a.points === 0) {
      // 0-point lines: "found word for word", and an opposing-counsel argument our checks refute
      expect(['quotes', 'defense'], `${context}: unexpected 0-point line`).toContain(a.key);
    } else {
      expect(ALLOWED_POINTS.has(a.points), `${context} ${a.key} ${a.points}`).toBe(true);
    }
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Confidence ledger - starting point by type + visible adjustments, kept inside the type’s range', () => {
  it('HARD RULE: the model cannot supply confidence, score, probability or certainty', () => {
    const valid = makeBaseCandidate();
    expect(LlmCandidateSchema.safeParse(valid).success).toBe(true);
    for (const forbiddenKey of ['confidence', 'score', 'probability', 'certainty'] as const) {
      expect(LlmCandidateSchema.safeParse({ ...valid, [forbiddenKey]: 0.92 }).success).toBe(false);
    }
    expect(
      DefenseRebuttalSchema.safeParse({
        candidateId: 'conf-1',
        reconcilable: false,
        reconciliationBasis: 'GENUINELY_IRRECONCILABLE',
        defenseArgument: 'Cannot be reconciled.',
        counterImpeachmentTip: 'Read it back.',
        confidence: 0.99,
      }).success,
    ).toBe(false);
  });

  it('is deterministic: identical inputs give identical ledgers', () => {
    const cand = makeBaseCandidate();
    const runs = [score(cand), score(cand), score(cand)];
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
  });

  it('the type ranges do not overlap and never reach 100; each starting point sits inside its range', () => {
    expect(ALLOWED_RANGE.FALSE_POSITIVE.max).toBeLessThan(ALLOWED_RANGE.INFERENTIAL.min);
    expect(ALLOWED_RANGE.DIRECT.max).toBeLessThan(100);
    for (const type of ['DIRECT', 'INFERENTIAL', 'FALSE_POSITIVE'] as const) {
      expect(STARTING_POINT[type].points).toBeGreaterThanOrEqual(ALLOWED_RANGE[type].min);
      expect(STARTING_POINT[type].points).toBeLessThanOrEqual(ALLOWED_RANGE[type].max);
    }
    expect(STARTING_POINT.DIRECT.points).toBeGreaterThan(STARTING_POINT.INFERENTIAL.points);
    expect(STARTING_POINT.INFERENTIAL.points).toBeGreaterThan(STARTING_POINT.FALSE_POSITIVE.points);
  });

  describe('ledger arithmetic holds for every finding in all five sample cases (recorded model runs)', () => {
    it('covers all five cases', () => {
      expect(SAMPLE_CASES).toHaveLength(5);
      expect(ALL_SAMPLE_FINDINGS.length).toBeGreaterThanOrEqual(25);
      // The recorded opposing-counsel review is in play, so its ledger line is exercised too.
      expect(ALL_SAMPLE_FINDINGS.some((f) => f.confidence.adjustments.some((a) => a.key === 'defense'))).toBe(true);
    });

    it.each(SAMPLE_CASES.map((c) => c.id))('%s: rawTotal = start + Σpoints, finalScore = clamp(rawTotal), integer, strength by threshold', (caseId) => {
      for (const f of sampleReport(caseId).allFindings) {
        expectValidLedger(f.confidence, f.finalType, `${caseId}/${f.id}`);
      }
    });

    it('active (non-dismissed) findings always start with the quote check, dismissed ones carry only dismissal lines', () => {
      for (const f of ALL_SAMPLE_FINDINGS) {
        const keys = f.confidence.adjustments.map((a) => a.key);
        if (f.finalType === 'FALSE_POSITIVE') {
          expect(keys.every((k) => k === 'quotes' || k === 'compatible' || k === 'flagged'), f.id).toBe(true);
          expect(f.confidence.impeachmentRationale, f.id).toMatch(/^Not a contradiction/);
        } else {
          expect(keys[0], f.id).toBe('quotes');
          expect(keys.filter((k) => k === 'quotes'), f.id).toHaveLength(1);
        }
      }
    });

    it('every label, detail, reason and rationale is plain English with no internal jargon', () => {
      for (const f of ALL_SAMPLE_FINDINGS) {
        const c = f.confidence;
        expectPlainEnglish(c.startingReason, `${f.id} startingReason`);
        expectPlainEnglish(c.range.reason, `${f.id} range.reason`);
        expectPlainEnglish(c.impeachmentRationale, `${f.id} rationale`);
        for (const a of c.adjustments) {
          expectPlainEnglish(a.label, `${f.id} ${a.key} label`);
          expectPlainEnglish(a.detail, `${f.id} ${a.key} detail`);
        }
      }
    });
  });

  describe('monotonicity (other evidence held fixed)', () => {
    const base = makeBaseCandidate();

    it('adding hedges lowers the score: −6 per deposition that hedged', () => {
      const clean = score(base);
      const oneSide = score(base, { t2Hedging: analyzeHedging('I think I signed the agreement with Meridian on June 2nd.') });
      const bothSides = score(base, {
        t1Hedging: analyzeHedging("I don't recall, but I don't think I signed the agreement with Meridian."),
        t2Hedging: analyzeHedging('I think I signed the agreement with Meridian on June 2nd.'),
      });

      expect(pointsOf(clean, 'hedging')).toBe(0);
      expect(pointsOf(oneSide, 'hedging')).toBe(POINTS.hedgingPerDeposition);
      expect(pointsOf(bothSides, 'hedging')).toBe(2 * POINTS.hedgingPerDeposition);
      expect(oneSide.finalScore).toBeLessThan(clean.finalScore);
      expect(bothSides.finalScore).toBeLessThan(oneSide.finalScore);
    });

    it('adding absolutes raises the score: +5 per deposition that spoke in absolutes', () => {
      const plain = score(base);
      const oneSide = score(base, {
        t1Hedging: analyzeHedging('No, never. I definitely never signed the agreement with Meridian.'),
      });
      const bothSides = score(base, {
        t1Hedging: analyzeHedging('No, never. I definitely never signed the agreement with Meridian.'),
        t2Hedging: analyzeHedging('Yes, I definitely signed the agreement with Meridian on June 2nd.'),
      });

      expect(pointsOf(plain, 'certainty')).toBe(0);
      expect(pointsOf(oneSide, 'certainty')).toBe(POINTS.absolutesPerDeposition);
      expect(pointsOf(bothSides, 'certainty')).toBe(2 * POINTS.absolutesPerDeposition);
      expect(oneSide.finalScore).toBeGreaterThan(plain.finalScore);
      expect(bothSides.finalScore).toBeGreaterThan(oneSide.finalScore);
    });

    it('an approximate quote lowers the score (−10), a loose one more (−20); a normalized exact match costs nothing', () => {
      const decision = adjudicateCandidate({ ...buildConfidenceParams(base), defenseRebuttal: null });
      const at = (s: number) => score(base, { t1Grounding: makeGrounding(base.t1Quote, s), decision });

      const exact = at(1.0);
      const normalized = at(0.95);
      const approximate = at(0.8);
      const loose = at(0.62);

      expect(pointsOf(normalized, 'quotes')).toBe(0);
      expect(pointsOf(approximate, 'quotes')).toBe(POINTS.quoteApproximate);
      expect(pointsOf(loose, 'quotes')).toBe(POINTS.quoteLoose);
      expect(normalized.finalScore).toBe(exact.finalScore);
      expect(approximate.finalScore).toBeLessThan(exact.finalScore);
      expect(loose.finalScore).toBeLessThan(approximate.finalScore);
      expect(approximate.adjustments.find((a) => a.key === 'quotes')!.detail).toMatch(/matched the transcript at 80%/);
    });

    it('a DIRECT our checks cannot corroborate scores 5 lower than the same reading with no checks run', () => {
      const unconfirmed = score(
        makeBaseCandidate({
          t1Quote: 'I was at the trade conference in Chicago that afternoon.',
          t2Quote: 'I was at a client meeting in Miami that afternoon.',
          t1ContextQuestion: 'Where were you on April 5th?',
          t2ContextQuestion: 'Where were you on April 5th?',
          contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        }),
      );
      expect(pointsOf(unconfirmed, 'unconfirmed')).toBe(POINTS.noConfirmationDirect);
      expect(pointsOf(unconfirmed, 'confirmed')).toBe(0);
    });
  });

  describe('approximation words are not hedging unless the conflict is about the figure', () => {
    it('"around 7:30" in a whereabouts conflict (home all evening vs went out) is not counted as hedging', () => {
      const cand = makeBaseCandidate({
        t1Quote: 'I was at home all evening.',
        t2Quote: 'I went out briefly to get some groceries around 7:30, but came right back.',
        t1ContextQuestion: 'Where were you on the evening of November 3rd?',
        t2ContextQuestion: 'Walk me through the evening of November 3rd again.',
        contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
      });
      const params = buildConfidenceParams(cand);
      expect(params.t2Hedging.hedgeCount).toBeGreaterThan(0); // precondition: "around" is detected
      expect(params.intervalComparison.domain).toBe('NONE');

      const conf = computeConfidence(params);
      expect(conf.adjustments.some((a) => a.key === 'hedging')).toBe(false);
    });

    it('a real hedge ("I think") in the same conflict still counts, and the detail names only the real hedge', () => {
      const conf = score(
        makeBaseCandidate({
          t1Quote: 'I was at home all evening.',
          t2Quote: 'I think I went out briefly to get some groceries, maybe around 7:30, but came right back.',
          t1ContextQuestion: 'Where were you on the evening of November 3rd?',
          t2ContextQuestion: 'Walk me through the evening of November 3rd again.',
          contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        }),
      );
      const hedging = conf.adjustments.find((a) => a.key === 'hedging')!;
      expect(hedging.points).toBe(POINTS.hedgingPerDeposition);
      expect(hedging.detail).toContain('"I think"');
      expect(hedging.detail).not.toMatch(/"around"|"maybe"/);
    });

    it('when the figures cannot be the same estimate, "around" is no excuse, but "maybe" still counts', () => {
      const conf = score(
        makeBaseCandidate({
          t1Quote: 'Around 10, maybe 10:30.',
          t2Quote: 'It was late. Midnight maybe.',
          t1ContextQuestion: 'What time did you go to sleep?',
          t2ContextQuestion: 'What time did you go to sleep?',
          contradictionMechanism: 'TEMPORAL_CONFLICT',
        }),
      );
      // 10:00-10:30 and midnight don't overlap even as estimates.
      const hedging = conf.adjustments.find((a) => a.key === 'hedging')!;
      expect(hedging.points).toBe(2 * POINTS.hedgingPerDeposition);
      expect(hedging.detail).toContain('"maybe"');
      expect(hedging.detail).not.toContain('"Around"');
    });

    it('"roughly $50,000" against "$185,000": the approximation word is not counted as hedging', () => {
      const conf = score(
        makeBaseCandidate({
          t1Quote: 'The total payment was roughly $50,000.',
          t2Quote: 'The ledger shows we wired $185,000.',
          t1ContextQuestion: 'How much was paid to Meridian?',
          t2ContextQuestion: 'How much was paid to Meridian?',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
        }),
      );
      expect(conf.adjustments.some((a) => a.key === 'hedging')).toBe(false);
    });

    // Regression. "I was in my office in Boston around 3:00 PM" vs "At 3:05 PM I was on the
    // trading floor in New York" (model: MUTUALLY_EXCLUSIVE_STATE). The conflict
    // is WHERE he was, not when; the adjudicator agrees (it refuses the tolerance
    // dismissal because the mechanism is not about a figure). But the ledger
    // decides "is the conflict about a figure?" from whether any times were
    // compared, so "around" costs −6 as "Witness hedged" and the rationale warns
    // "expect the witness to say they were never sure", which is not the risk here.
    it('"around 3:00 PM" in a Boston-vs-New-York whereabouts conflict is not counted as hedging', () => {
      const conf = score(
        makeBaseCandidate({
          t1Quote: 'I was in my office in Boston around 3:00 PM.',
          t2Quote: 'At 3:05 PM I was on the trading floor in New York.',
          t1ContextQuestion: 'Where were you at 3 PM on May 2nd?',
          t2ContextQuestion: 'Where were you at 3 PM on May 2nd?',
          contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        }),
      );
      expect(conf.adjustments.some((a) => a.key === 'hedging')).toBe(false);
    });
  });

  describe('opposing explanation (−8) applies only to a live, reconcilable review that fits the record', () => {
    const inferential = makeBaseCandidate({
      t1Quote: 'Around 10, maybe 10:30.',
      t2Quote: 'It was late. Midnight maybe.',
      t1ContextQuestion: 'What time did you go to sleep?',
      t2ContextQuestion: 'What time did you go to sleep?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'TEMPORAL_CONFLICT',
    });
    // The answers say "maybe", so "they were rough estimates" fits the record even though
    // 10-10:30 and midnight don't overlap.
    const rebuttal: DefenseRebuttal = {
      candidateId: inferential.id,
      reconcilable: true,
      reconciliationBasis: 'IMPRECISE_APPROXIMATION',
      defenseArgument: 'Both bedtimes were rough estimates given six months apart.',
      counterImpeachmentTip: 'Show how far apart the estimates are.',
    };

    it('INFERENTIAL: −8 when live and reconcilable; nothing for an offline rebuttal or a non-reconcilable one', () => {
      const without = score(inferential);
      const offline = score(inferential, { defenseRebuttal: rebuttal, isLiveDefenseRebuttal: false });
      const live = score(inferential, { defenseRebuttal: rebuttal, isLiveDefenseRebuttal: true });
      const liveIrreconcilable = score(inferential, {
        defenseRebuttal: { ...rebuttal, reconcilable: false, reconciliationBasis: 'GENUINELY_IRRECONCILABLE' },
        isLiveDefenseRebuttal: true,
      });

      // precondition: the review did not dismiss it (the estimates do not overlap)
      expect(buildConfidenceParams(inferential, { defenseRebuttal: rebuttal }).decision.finalType).toBe('INFERENTIAL');

      expect(offline.finalScore).toBe(without.finalScore);
      expect(liveIrreconcilable.finalScore).toBe(without.finalScore);
      expect(live.rawTotal).toBe(without.rawTotal + POINTS.opposingExplanation);
      expect(live.finalScore).toBe(without.finalScore + POINTS.opposingExplanation);
      const line = live.adjustments.find((a) => a.key === 'defense')!;
      expect(line.label).toBe('Opposing counsel has a plausible explanation');
      expect(line.detail).toBe(rebuttal.defenseArgument);
    });

    it('a live review that calls an INFERENTIAL "compatible" does not dismiss it; it only lowers the score by 8', () => {
      const salad = makeBaseCandidate({
        t1Quote: 'I had salad for lunch at my desk.',
        t2Quote: 'I drank coffee during the afternoon call.',
        t1ContextQuestion: 'What did you have at work?',
        t2ContextQuestion: 'Did you have any refreshments?',
        candidateType: 'INFERENTIAL',
        contradictionMechanism: 'IMPLICIT_INFERENCE',
      });
      const compatible: DefenseRebuttal = {
        candidateId: salad.id,
        reconcilable: true,
        reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
        defenseArgument: 'Eating salad at lunch and drinking coffee later are compatible.',
        counterImpeachmentTip: 'Drop this point.',
      };
      const live = buildConfidenceParams(salad, { defenseRebuttal: compatible, isLiveDefenseRebuttal: true });
      expect(live.decision.finalType).toBe('INFERENTIAL');
      const conf = computeConfidence(live);
      expect(conf.rawTotal).toBe(score(salad).rawTotal + POINTS.opposingExplanation);
      expectValidLedger(conf, 'INFERENTIAL', 'salad with live review');
    });

    it('DIRECT: a live reconcilable review lowers the score by 8 but cannot change the type', () => {
      // Different questions, so "you asked me something else" is not refuted by the record.
      const direct = makeBaseCandidate({
        t1ContextQuestion: 'Did you sign an agreement with Meridian?',
        t2ContextQuestion: 'What did you do on June 2nd?',
      });
      const live = buildConfidenceParams(direct, {
        defenseRebuttal: { ...rebuttal, candidateId: direct.id, reconciliationBasis: 'QUESTION_SCOPE_SHIFT' },
        isLiveDefenseRebuttal: true,
      });
      expect(live.decision.finalType).toBe('DIRECT');
      expect(computeConfidence(live).rawTotal).toBe(score(direct).rawTotal + POINTS.opposingExplanation);
    });

    const payment = makeBaseCandidate({
      t1Quote: 'The total payment was roughly $50,000.',
      t2Quote: 'The ledger shows we wired $185,000.',
      t1ContextQuestion: 'How much was paid to Meridian?',
      t2ContextQuestion: 'How much was paid to Meridian?',
      contradictionMechanism: 'QUANTITATIVE_CONFLICT',
    });

    it.each([
      ['IMPRECISE_APPROXIMATION', '"roughly $50,000" vs "$185,000" with no doubt expressed', payment, /don't overlap even as estimates/],
      ['QUESTION_SCOPE_SHIFT', 'the same question asked twice', inferential, /both questions ask about the same thing/],
      ['NON_EXCLUSIVE_COMPATIBLE', 'a denial and an admission', makeBaseCandidate(), /denies what the other affirms/],
    ] as const)('a %s argument against %s costs nothing and says why', (basis, _what, candidate, why) => {
      const live = score(candidate, {
        defenseRebuttal: { ...rebuttal, candidateId: candidate.id, reconciliationBasis: basis },
        isLiveDefenseRebuttal: true,
      });
      const line = live.adjustments.find((a) => a.key === 'defense')!;
      expect(line.points).toBe(0);
      expect(line.label).toBe("Opposing counsel's explanation doesn't fit the record");
      expect(line.detail).toMatch(why);
      expect(live.rawTotal).toBe(score(candidate).rawTotal);
    });

    it('a memory argument always costs points, even against two firm answers', () => {
      const direct = makeBaseCandidate();
      const live = score(direct, {
        defenseRebuttal: { ...rebuttal, candidateId: direct.id, reconciliationBasis: 'MEMORY_FADE_ONLY' },
        isLiveDefenseRebuttal: true,
      });
      expect(live.rawTotal).toBe(score(direct).rawTotal + POINTS.opposingExplanation);
    });

    it('dismissed items never get the defense line', () => {
      const dismissed = makeBaseCandidate({
        t1Quote: 'I arrived around 8:00 AM.',
        t2Quote: 'I arrived at 8:05 AM.',
        t1ContextQuestion: 'What time did you arrive?',
        t2ContextQuestion: 'What time did you arrive?',
        contradictionMechanism: 'TEMPORAL_CONFLICT',
      });
      const conf = score(dismissed, { defenseRebuttal: rebuttal, isLiveDefenseRebuttal: true });
      expect(conf.adjustments.some((a) => a.key === 'defense')).toBe(false);
    });
  });

  describe('range clamping keeps the evidence visible', () => {
    it('DIRECT never shows above 97, even when the ledger adds up to more (rawTotal is kept)', () => {
      const conf = score(
        makeBaseCandidate({
          t1Quote: 'No, never. I definitely never signed any non-disclosure agreement with Meridian.',
          t2Quote: 'Yes, I definitely, 100% signed the non-disclosure agreement with Meridian.',
          t1ContextQuestion: 'Did you sign the non-disclosure agreement with Meridian?',
          t2ContextQuestion: 'Did you sign the non-disclosure agreement with Meridian?',
        }),
      );
      expect(conf.rawTotal).toBeGreaterThan(97);
      expect(conf.finalScore).toBe(97);
      expect(conf.impeachmentStrength).toBe('HIGH');
      expectValidLedger(conf, 'DIRECT', 'max direct');
    });

    // Worst-case evidence: loose quote, hedging on both sides, questions differ, live defense.
    const worst: Partial<ConfidenceParams> = {
      t1Grounding: makeGrounding('I think I maybe was there.', 0.6),
      t1Hedging: analyzeHedging('I think I maybe was there.'),
      t2Hedging: analyzeHedging("I don't recall, I might have been somewhere else."),
      polarity: analyzePolarity('It was fine.', 'It was fine.'),
      intervalComparison: compareTemporalNumeric('It was fine.', 'It was fine.', null, null),
      scopeAlignment: {
        sharedEntities: [],
        entityTopicOverlap: 0.2,
        scopeShiftDetected: true,
        scopeShiftDetail: "one question was about being told ('speak to'), the other about seeing ('see')",
        scopeShiftKind: 'modality',
        laterQuestionNarrower: null,
        questionScopeMatch: 0.3,
        scopeScore: 0.2,
      } satisfies ScopeAlignmentAnalysis,
      defenseRebuttal: {
        candidateId: 'conf-1',
        reconcilable: true,
        reconciliationBasis: 'MEMORY_FADE_ONLY',
        defenseArgument: 'The witness was never sure.',
        counterImpeachmentTip: 'Corroborate first.',
      },
      isLiveDefenseRebuttal: true,
    };

    it('DIRECT never shows below 50', () => {
      const conf = score(makeBaseCandidate(), { ...worst, decision: forcedDecision('DIRECT') });
      expect(conf.rawTotal).toBeLessThan(50);
      expect(conf.finalScore).toBe(50);
      expectValidLedger(conf, 'DIRECT', 'min direct');
    });

    it('INFERENTIAL never shows below 30, and with this ledger can never reach its 85 ceiling', () => {
      const conf = score(makeBaseCandidate(), { ...worst, decision: forcedDecision('INFERENTIAL') });
      expect(conf.rawTotal).toBeLessThan(30);
      expect(conf.finalScore).toBe(30);
      expectValidLedger(conf, 'INFERENTIAL', 'min inferential');

      const bestPossible =
        STARTING_POINT.INFERENTIAL.points +
        2 * POINTS.absolutesPerDeposition +
        POINTS.firstConfirmation +
        POINTS.extraConfirmation +
        POINTS.sameQuestion;
      expect(bestPossible).toBeLessThanOrEqual(ALLOWED_RANGE.INFERENTIAL.max);
    });

    it('dismissed items score 5–25, always LOW; a missing quote scores lower than a compatible pair', () => {
      const arrival = makeBaseCandidate({
        t1Quote: 'I arrived around 8:00 AM.',
        t2Quote: 'I arrived at 8:05 AM.',
        t1ContextQuestion: 'What time did you arrive?',
        t2ContextQuestion: 'What time did you arrive?',
        contradictionMechanism: 'TEMPORAL_CONFLICT',
      });
      const withinEstimate = score(arrival);
      const quoteMissing = score(arrival, { t2Grounding: makeGrounding(arrival.t2Quote, 0.2) });

      for (const [conf, ruleKey] of [
        [withinEstimate, 'compatible'],
        [quoteMissing, 'quotes'],
      ] as const) {
        expectValidLedger(conf, 'FALSE_POSITIVE', ruleKey);
        expect(conf.impeachmentStrength).toBe('LOW');
        expect(conf.adjustments[0].key).toBe(ruleKey);
        // The model flagged it as DIRECT first: borderline, look twice.
        expect(pointsOf(conf, 'flagged')).toBe(POINTS.dismissedWasFlagged);
      }
      expect(quoteMissing.adjustments[0].label).toBe('Quote not found in the record');
      expect(quoteMissing.finalScore).toBeLessThan(withinEstimate.finalScore);
    });
  });

  describe('sample-case rankings a litigator would expect', () => {
    it('State v. Webb: both direct contradictions are usable and lead the list; the hedged bedtime estimates trail as weak', () => {
      const report = sampleReport('state-v-webb');
      const byId = new Map(report.allFindings.map((f) => [f.id, f]));

      // webb-1 "at home all evening" vs "went out ... for groceries"; webb-6 "never heard of" vs "knew of" Daniel Cho
      for (const id of ['webb-1', 'webb-6']) {
        expect(byId.get(id)!.finalType, id).toBe('DIRECT');
        expect(byId.get(id)!.confidence.impeachmentStrength, id).not.toBe('LOW');
      }
      // "Around 10, maybe 10:30" vs "Midnight maybe"
      expect(byId.get('webb-4')!.finalType).toBe('INFERENTIAL');
      expect(byId.get('webb-4')!.confidence.impeachmentStrength).toBe('LOW');
      for (const id of ['webb-2', 'webb-3', 'webb-5']) {
        expect(byId.get(id)!.finalType, id).toBe('FALSE_POSITIVE');
        expect(byId.get(id)!.confidence.finalScore, id).toBeLessThanOrEqual(ALLOWED_RANGE.FALSE_POSITIVE.max);
      }

      const activeIds = report.activeFindings.map((f) => f.id);
      expect(activeIds.slice(0, 2).sort()).toEqual(['webb-1', 'webb-6']);
      expect(activeIds[2]).toBe('webb-4');
    });

    it('in every sample case, each direct contradiction outscores each inferential one, and every active finding outscores every dismissed one', () => {
      for (const sample of SAMPLE_CASES) {
        const findings = sampleReport(sample.id).allFindings;
        const scoresOf = (type: string) => findings.filter((f) => f.finalType === type).map((f) => f.confidence.finalScore);
        const direct = scoresOf('DIRECT');
        const inferential = scoresOf('INFERENTIAL');
        const dismissed = scoresOf('FALSE_POSITIVE');
        if (direct.length && inferential.length) {
          expect(Math.min(...direct), sample.id).toBeGreaterThan(Math.max(...inferential));
        }
        if (dismissed.length && direct.length + inferential.length) {
          expect(Math.min(...direct, ...inferential), sample.id).toBeGreaterThan(Math.max(...dismissed));
        }
      }
    });

    // Regression. webb-4: "What time did you go to sleep?" was asked word for word both times
    // (the ledger even adds +4 "Asked about the same thing both times"). Yet the
    // rationale says "re-ask the original question first so the witness cannot
    // say it was a different question", because rationaleFor() treats ANY
    // 'question' line as the different-questions caveat, including the +4 one.
    // The right caveat here is the hedging ("expect the witness to say they were
    // never sure"). Same defect for any MEDIUM/LOW finding asked identically.
    it('webb-4 rationale does not tell the lawyer the questions differed when the same question was asked both times', () => {
      const bedtime = sampleReport('state-v-webb').allFindings.find((f) => f.id === 'webb-4')!;
      expect(bedtime.topic).toMatch(/sleep/i); // precondition: the bedtime pair
      expect(pointsOf(bedtime.confidence, 'question')).toBe(POINTS.sameQuestion); // precondition
      expect(bedtime.confidence.impeachmentRationale).not.toMatch(/different question/);
    });

    // Regression (Webb's Hargrove answers). The second answer is "I mean, I've driven
    // through that part of town. I didn't say I'd never been in that general area."
    // That "never" is inside the witness's walk-back, not an absolute claim, yet the
    // ledger once listed '"never" (second deposition)' under "Witness spoke in
    // absolutes" (+5), telling the lawyer the witness was emphatic when he was hedging.
    // The recorded run quotes only the first sentence, so the full answer is built here.
    it('does not count the "never" inside "I didn\'t say I\'d never been" as speaking in absolutes', () => {
      const hargrove = score(
        makeBaseCandidate({
          topic: 'Hargrove Street',
          t1Quote: "No, never. I don't even know where that is.",
          t2Quote: "I mean, I've driven through that part of town. I didn't say I'd never been in that general area.",
          t1ContextQuestion: 'Have you ever been to the Hargrove Street warehouse?',
          t2ContextQuestion: 'Had you ever visited the Hargrove Street area?',
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'SCOPE_SHIFT_EQUIVOCATION',
          inferenceChain: {
            premise1: 'He did not know where the Hargrove Street warehouse was.',
            premise2: 'He has driven through that part of town.',
            bridgingAssumption: 'Someone who drives through the area knows roughly where Hargrove Street is.',
            conflictConclusion: 'He knew more about the location than he admitted.',
          },
          subjectEntity: 'Hargrove Street',
        }),
      );
      const certainty = hargrove.adjustments.find((a) => a.key === 'certainty')!;
      expect(certainty.detail).toMatch(/first deposition/); // precondition: "No, never" still counts
      expect(certainty.detail).not.toMatch(/second deposition/);
    });
  });
});
