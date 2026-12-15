import { describe, expect, it } from 'vitest';
import { getSampleCaseById } from '@/data/sampleCases';
import { adjudicateCandidate } from '@/engine/adjudicator';
import { computeConfidence, type ConfidenceParams } from '@/engine/confidence';
import { analyzeHedging } from '@/engine/hedging';
import { runVerificationPipeline } from '@/engine/pipeline';
import { analyzePolarity } from '@/engine/polarity';
import { analyzeScopeAlignment } from '@/engine/scopeAlignment';
import { compareTemporalNumeric } from '@/engine/temporalNumeric';
import {
  DefenseRebuttalSchema,
  LlmCandidateSchema,
  type ClassificationDecision,
  type DefenseRebuttal,
  type LlmCandidate,
  type QuoteGroundingResult,
} from '@/engine/types';
import { findReplayFixture } from '@/server/replayFixtures';

function makeBaseCandidate(overrides: Partial<LlmCandidate> = {}): LlmCandidate {
  return {
    id: 'conf-1',
    topic: 'NDA Execution',
    t1TurnId: 'T1',
    t2TurnId: 'T1',
    t1Quote: 'No, never. I never signed any non-disclosure agreement with Meridian.',
    t2Quote: 'I signed the mutual confidentiality agreement with Meridian on June 2nd.',
    t1ContextQuestion: 'Did you ever execute a non-disclosure agreement with Meridian?',
    t2ContextQuestion: 'Did you sign a confidentiality contract with Meridian?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
    inferenceChain: {
      premise1: 'Denied ever signing an NDA with Meridian.',
      premise2: 'Admitted signing a confidentiality agreement with Meridian.',
      bridgingAssumption: null,
      conflictConclusion: 'Direct contradiction.',
    },
    subjectEntity: 'Meridian confidentiality agreement',
    legalSignificance: 'Direct credibility impeachment.',
    impeachmentScript: {
      commit: 'You signed the Meridian agreement on June 2nd?',
      credit: 'You were under oath in your first deposition?',
      confront: 'Didn’t you swear "No, never"?',
    },
    ...overrides,
  };
}

function makeGrounding(quote: string, score = 1.0): QuoteGroundingResult {
  return {
    requestedQuote: quote,
    verifiedQuote: score >= 0.55 ? quote : '',
    matchType: score === 1 ? 'EXACT' : score >= 0.6 ? 'FUZZY' : 'UNGROUNDED',
    groundingScore: score,
    charStart: 0,
    charEnd: quote.length,
    lineStart: 4,
    lineEnd: 4,
    pageStart: null,
    pageEnd: null,
    citation: 'Q1/A1 · L4',
    turnId: 'T1',
    questionLeakage: false,
    transcriptSwap: false,
  };
}

function buildConfidenceParams(
  candidate: LlmCandidate,
  overrides: Partial<ConfidenceParams> = {},
): ConfidenceParams {
  const t1Grounding = overrides.t1Grounding ?? makeGrounding(candidate.t1Quote, 1.0);
  const t2Grounding = overrides.t2Grounding ?? makeGrounding(candidate.t2Quote, 1.0);
  const t1Hedging = overrides.t1Hedging ?? analyzeHedging(candidate.t1Quote);
  const t2Hedging = overrides.t2Hedging ?? analyzeHedging(candidate.t2Quote);
  const intervalComparison =
    overrides.intervalComparison ??
    compareTemporalNumeric(
      candidate.t1Quote,
      candidate.t2Quote,
      candidate.t1ContextQuestion,
      candidate.t2ContextQuestion,
    );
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

describe('Stage 3 — Deterministic 6-Factor Confidence Engine & Mathematical Invariants', () => {
  it('HARD RULE: LlmCandidateSchema strictly rejects objects containing confidence, score, probability, or certainty', () => {
    const valid = makeBaseCandidate();
    expect(LlmCandidateSchema.safeParse(valid).success).toBe(true);

    for (const forbiddenKey of ['confidence', 'score', 'probability', 'certainty'] as const) {
      const poisoned = { ...valid, [forbiddenKey]: 0.92 };
      const parsed = LlmCandidateSchema.safeParse(poisoned);
      expect(parsed.success).toBe(false);
    }

    const poisonedRebuttal = {
      candidateId: 'conf-1',
      reconcilable: false,
      reconciliationBasis: 'GENUINELY_IRRECONCILABLE',
      defenseArgument: 'Cannot be reconciled.',
      counterImpeachmentTip: 'Use FRE 613.',
      confidence: 0.99,
    };
    expect(DefenseRebuttalSchema.safeParse(poisonedRebuttal).success).toBe(false);
  });

  it('produces bitwise-identical results across repeated runs (100% deterministic)', () => {
    const cand = makeBaseCandidate();
    const run1 = computeConfidence(buildConfidenceParams(cand));
    const run2 = computeConfidence(buildConfidenceParams(cand));
    const run3 = computeConfidence(buildConfidenceParams(cand));

    expect(run1).toEqual(run2);
    expect(run2).toEqual(run3);
  });

  it('enforces exact arithmetic sum: weights sum to 100 and sum(factors.weightedPoints) === baseScore', () => {
    const webb = getSampleCaseById('state-v-webb')!;
    const replay = findReplayFixture(webb.transcript1, webb.transcript2)!;
    const report = runVerificationPipeline({
      transcript1: webb.transcript1,
      transcript2: webb.transcript2,
      candidates: replay.candidates,
      executionMode: 'deterministic_replay',
    });

    expect(report.allFindings.length).toBe(7);

    for (const finding of report.allFindings) {
      const totalWeight = finding.confidence.factors.reduce((sum, f) => sum + f.weight, 0);
      expect(totalWeight).toBe(100);
      expect(finding.confidence.factors).toHaveLength(6);

      const summedPoints =
        Math.round(
          finding.confidence.factors.reduce((sum, f) => sum + f.weightedPoints, 0) * 10,
        ) / 10;
      expect(summedPoints).toBe(finding.confidence.baseScore);
    }
  });

  it('satisfies hedge monotonicity: adding epistemic hedges strictly lowers commitment and finalScore', () => {
    const cleanCand = makeBaseCandidate({
      t1Quote: 'I did not sign the agreement with Meridian.',
      t2Quote: 'I signed the agreement with Meridian on June 2nd.',
    });
    const hedgedCand = makeBaseCandidate({
      t1Quote: "I think I might have not signed the agreement with Meridian, I don't recall.",
      t2Quote: 'I suppose maybe I signed the agreement with Meridian around June 2nd.',
    });

    const cleanScore = computeConfidence(buildConfidenceParams(cleanCand));
    const hedgedScore = computeConfidence(buildConfidenceParams(hedgedCand));

    const cleanCommit = cleanScore.factors.find((f) => f.key === 'commitment')!;
    const hedgedCommit = hedgedScore.factors.find((f) => f.key === 'commitment')!;

    expect(hedgedCommit.rawScore).toBeLessThan(cleanCommit.rawScore);
    expect(hedgedScore.finalScore).toBeLessThan(cleanScore.finalScore);
  });

  it('satisfies absolutist monotonicity: adding absolutist commitment markers raises commitment and finalScore', () => {
    const plainCand = makeBaseCandidate({
      t1Quote: 'I did not sign any agreement with Meridian.',
      t2Quote: 'I signed the agreement with Meridian on June 2nd.',
    });
    const absolutistCand = makeBaseCandidate({
      t1Quote: 'No, never. I definitely never signed any agreement with Meridian.',
      t2Quote: 'I signed the agreement with Meridian on June 2nd.',
    });

    const plainScore = computeConfidence(buildConfidenceParams(plainCand));
    const absScore = computeConfidence(buildConfidenceParams(absolutistCand));

    const plainCommit = plainScore.factors.find((f) => f.key === 'commitment')!;
    const absCommit = absScore.factors.find((f) => f.key === 'commitment')!;

    expect(absCommit.rawScore).toBeGreaterThan(plainCommit.rawScore);
    expect(absScore.finalScore).toBeGreaterThan(plainScore.finalScore);
  });

  it('enforces FALSE_POSITIVE cap: finalScore strictly in [5, 25] with FP_CAP guardrail and LOW strength', () => {
    const fpCand = makeBaseCandidate({
      t1Quote: 'I arrived around 8:00 AM.',
      t2Quote: 'I arrived at 8:05 AM.',
      t1ContextQuestion: 'What time did you arrive?',
      t2ContextQuestion: 'What time did you arrive?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
    });

    const res = computeConfidence(buildConfidenceParams(fpCand));
    expect(res.finalScore).toBeGreaterThanOrEqual(5);
    expect(res.finalScore).toBeLessThanOrEqual(25);
    expect(res.guardrailsApplied.some((g) => g.id === 'FP_CAP')).toBe(true);
    expect(res.impeachmentStrength).toBe('LOW');
  });

  it('enforces UNGROUNDED_CAP <= 35 when minGround < 0.60 even on non-FP decision', () => {
    const cand = makeBaseCandidate();
    const forcedDecision: ClassificationDecision = {
      llmCandidateType: 'DIRECT',
      finalType: 'DIRECT',
      overridden: false,
      ruleId: 'DIR-VERIFIED',
      reason: 'Synthetic decision to isolate UNGROUNDED_CAP guardrail.',
      suppressionCategory: null,
    };

    const res = computeConfidence(
      buildConfidenceParams(cand, {
        t1Grounding: makeGrounding(cand.t1Quote, 0.5),
        decision: forcedDecision,
      }),
    );

    expect(res.finalScore).toBeLessThanOrEqual(35);
    expect(res.guardrailsApplied.some((g) => g.id === 'UNGROUNDED_CAP')).toBe(true);
  });

  it('enforces INFERENTIAL_CEILING <= 88 even when raw weighted factors exceed 88', () => {
    const cand = makeBaseCandidate({
      t1Quote: 'No, never. I definitely never signed any non-disclosure agreement with Meridian.',
      t2Quote: 'Yes, I definitely, 100% signed the non-disclosure agreement with Meridian.',
      t1ContextQuestion: 'Did you sign the non-disclosure agreement with Meridian?',
      t2ContextQuestion: 'Did you sign the non-disclosure agreement with Meridian?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'EXPLICIT_NEGATION',
      inferenceChain: {
        premise1: 'Denied signing the Meridian non-disclosure agreement.',
        premise2: 'Admitted signing the Meridian non-disclosure agreement.',
        bridgingAssumption: 'Single explicit bridging step forcing inferential adjudication.',
        conflictConclusion: 'Inferential conflict.',
      },
    });

    const res = computeConfidence(buildConfidenceParams(cand));
    expect(res.baseScore).toBeGreaterThan(88);
    expect(res.finalScore).toBe(88);
    expect(res.guardrailsApplied.some((g) => g.id === 'INFERENTIAL_CEILING')).toBe(true);
  });

  it('enforces global EPISTEMIC_CEILING <= 98 (never 100%) on maximal DIRECT contradictions', () => {
    const maxCand = makeBaseCandidate({
      t1Quote: 'No, never. I definitely never signed any non-disclosure agreement with Meridian.',
      t2Quote: 'Yes, I definitely, 100% signed the non-disclosure agreement with Meridian.',
      t1ContextQuestion: 'Did you sign the non-disclosure agreement with Meridian?',
      t2ContextQuestion: 'Did you sign the non-disclosure agreement with Meridian?',
    });

    const res = computeConfidence(buildConfidenceParams(maxCand));
    expect(res.finalScore).toBeLessThanOrEqual(98);
    expect(res.finalScore).toBeGreaterThanOrEqual(90);
    expect(res.impeachmentStrength).toBe('HIGH');
  });

  it('applies the -6 pt DEFENSE_RECONCILABLE_DAMPENER on live reconcilable INFERENTIAL findings only', () => {
    const infCand = makeBaseCandidate({
      t1Quote: 'Around 10, maybe 10:30.',
      t2Quote: 'It was late. Midnight maybe.',
      t1ContextQuestion: 'What time did you go to sleep?',
      t2ContextQuestion: 'What time did you go to sleep?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'TEMPORAL_CONFLICT',
    });

    const liveRebuttal: DefenseRebuttal = {
      candidateId: infCand.id,
      reconcilable: true,
      reconciliationBasis: 'IMPRECISE_APPROXIMATION',
      defenseArgument: 'Both bedtimes were rough estimates six months apart.',
      counterImpeachmentTip: 'Highlight the 90-to-120 minute shift and changing rationale.',
    };

    const withoutLive = computeConfidence(buildConfidenceParams(infCand));
    const withSynthesized = computeConfidence(
      buildConfidenceParams(infCand, {
        defenseRebuttal: liveRebuttal,
        isLiveDefenseRebuttal: false,
      }),
    );
    const withLive = computeConfidence(
      buildConfidenceParams(infCand, {
        defenseRebuttal: liveRebuttal,
        isLiveDefenseRebuttal: true,
      }),
    );

    expect(withSynthesized.finalScore).toBe(withoutLive.finalScore);
    expect(withLive.finalScore).toBe(withoutLive.finalScore - 6);
    expect(
      withLive.guardrailsApplied.some((g) => g.id === 'DEFENSE_RECONCILABLE_DAMPENER'),
    ).toBe(true);
  });

  it('does NOT apply DEFENSE_RECONCILABLE_DAMPENER to verified DIRECT contradictions', () => {
    const directCand = makeBaseCandidate();
    const rebuttal: DefenseRebuttal = {
      candidateId: directCand.id,
      reconcilable: true,
      reconciliationBasis: 'MEMORY_FADE_ONLY',
      defenseArgument: 'Witness simply misspoke.',
      counterImpeachmentTip: 'Impeach directly under FRE 613(b).',
    };

    const withoutLive = computeConfidence(buildConfidenceParams(directCand));
    const withLive = computeConfidence(
      buildConfidenceParams(directCand, {
        defenseRebuttal: rebuttal,
        isLiveDefenseRebuttal: true,
      }),
    );

    expect(withLive.finalScore).toBe(withoutLive.finalScore);
    expect(
      withLive.guardrailsApplied.some((g) => g.id === 'DEFENSE_RECONCILABLE_DAMPENER'),
    ).toBe(false);
  });

  it('satisfies the full Marcus Webb ranking invariant (Cho > Groceries > Hargrove > Bedtime > Neighbor Tom >> Face-to-Face & Pizza)', () => {
    const webb = getSampleCaseById('state-v-webb')!;
    const replay = findReplayFixture(webb.transcript1, webb.transcript2)!;
    const report = runVerificationPipeline({
      transcript1: webb.transcript1,
      transcript2: webb.transcript2,
      candidates: replay.candidates,
      executionMode: 'deterministic_replay',
    });

    const byId = new Map(report.allFindings.map((f) => [f.id, f]));
    const cho = byId.get('webb-1')!;
    const groceries = byId.get('webb-2')!;
    const hargrove = byId.get('webb-3')!;
    const bedtime = byId.get('webb-4')!;
    const tom = byId.get('webb-5')!;
    const pizza = byId.get('webb-6')!;
    const faceToFace = byId.get('webb-7')!;

    expect(cho.finalType).toBe('DIRECT');
    expect(groceries.finalType).toBe('DIRECT');
    expect(hargrove.finalType).toBe('INFERENTIAL');
    expect(bedtime.finalType).toBe('INFERENTIAL');
    expect(tom.finalType).toBe('INFERENTIAL');
    expect(pizza.finalType).toBe('FALSE_POSITIVE');
    expect(faceToFace.finalType).toBe('FALSE_POSITIVE');

    expect(cho.confidence.finalScore).toBeGreaterThan(groceries.confidence.finalScore);
    expect(groceries.confidence.finalScore).toBeGreaterThan(hargrove.confidence.finalScore);
    expect(hargrove.confidence.finalScore).toBeGreaterThan(bedtime.confidence.finalScore);
    expect(bedtime.confidence.finalScore).toBeGreaterThan(tom.confidence.finalScore);

    expect(tom.confidence.finalScore).toBeGreaterThan(pizza.confidence.finalScore + 25);
    expect(tom.confidence.finalScore).toBeGreaterThan(faceToFace.confidence.finalScore + 25);

    expect(pizza.confidence.finalScore).toBeLessThanOrEqual(25);
    expect(faceToFace.confidence.finalScore).toBeLessThanOrEqual(25);

    // Active findings must be sorted strictly in descending order matching the invariant
    expect(report.activeFindings.map((f) => f.id)).toEqual([
      'webb-1',
      'webb-2',
      'webb-3',
      'webb-4',
      'webb-5',
    ]);
  });

  it('assigns valid integer scores strictly within [5, 98] across all 5 benchmark cases', () => {
    const caseIds = [
      'state-v-webb',
      'apex-v-vance',
      'mercer-v-st-jude',
      'horizon-logistics-control',
      'sterling-bank-morales',
    ];

    for (const id of caseIds) {
      const sample = getSampleCaseById(id)!;
      const replay = findReplayFixture(sample.transcript1, sample.transcript2)!;
      const report = runVerificationPipeline({
        transcript1: sample.transcript1,
        transcript2: sample.transcript2,
        candidates: replay.candidates,
        executionMode: 'deterministic_replay',
      });

      for (const f of report.allFindings) {
        expect(Number.isInteger(f.confidence.finalScore)).toBe(true);
        expect(f.confidence.finalScore).toBeGreaterThanOrEqual(5);
        expect(f.confidence.finalScore).toBeLessThanOrEqual(98);
        if (f.finalType === 'FALSE_POSITIVE') {
          expect(f.confidence.finalScore).toBeLessThanOrEqual(25);
        }
        if (f.finalType === 'INFERENTIAL') {
          expect(f.confidence.finalScore).toBeLessThanOrEqual(88);
        }
      }
    }
  });
});
