import { describe, expect, it } from 'vitest';
import {
  adjudicateCandidate,
  synthesizeDefenseRebuttal,
  type AdjudicationParams,
} from '@/engine/adjudicator';
import { analyzeHedging } from '@/engine/hedging';
import { analyzePolarity } from '@/engine/polarity';
import { analyzeScopeAlignment } from '@/engine/scopeAlignment';
import { compareTemporalNumeric } from '@/engine/temporalNumeric';
import type {
  DefenseRebuttal,
  LlmCandidate,
  QuoteGroundingResult,
} from '@/engine/types';

function makeGrounded(quote: string, score = 1.0, citation = 'Q1/A1 · L4'): QuoteGroundingResult {
  return {
    requestedQuote: quote,
    verifiedQuote: score >= 0.55 ? quote : '',
    matchType:
      score === 1.0
        ? 'EXACT'
        : score >= 0.95
          ? 'NORMALIZED'
          : score >= 0.6
            ? 'FUZZY'
            : 'UNGROUNDED',
    groundingScore: score,
    charStart: score >= 0.55 ? 10 : -1,
    charEnd: score >= 0.55 ? 10 + quote.length : -1,
    lineStart: score >= 0.55 ? 4 : 0,
    lineEnd: score >= 0.55 ? 4 : 0,
    pageStart: null,
    pageEnd: null,
    citation: score >= 0.55 ? citation : 'Ungrounded',
    turnId: score >= 0.55 ? 'T1' : null,
    questionLeakage: false,
    transcriptSwap: false,
  };
}

function makeCandidate(overrides: Partial<LlmCandidate> = {}): LlmCandidate {
  return {
    id: 'test-cand-1',
    topic: 'Test Discrepancy',
    t1TurnId: 'T1',
    t2TurnId: 'T1',
    t1Quote: 'No, never. I never signed any non-disclosure agreement with Meridian.',
    t2Quote: 'I signed the mutual confidentiality agreement with Meridian on June 2nd.',
    t1ContextQuestion: 'Did you ever sign an NDA with Meridian?',
    t2ContextQuestion: 'Did you sign a confidentiality contract with Meridian?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
    inferenceChain: {
      premise1: 'Witness denied ever signing an NDA with Meridian.',
      premise2: 'Witness admitted signing a confidentiality agreement with Meridian.',
      bridgingAssumption: null,
      conflictConclusion: 'Direct contradiction between denial and admission.',
    },
    subjectEntity: 'Meridian confidentiality agreement',
    legalSignificance: 'Impeaches witness credibility on material contract.',
    impeachmentScript: {
      commit: 'You admit signing the Meridian agreement on June 2nd?',
      credit: 'You swore under oath in your first deposition?',
      confront: 'Didn’t you say "No, never. I never signed any non-disclosure agreement"?',
    },
    ...overrides,
  };
}

function buildParams(
  candidate: LlmCandidate,
  opts: {
    t1Grounding?: QuoteGroundingResult;
    t2Grounding?: QuoteGroundingResult;
    defenseRebuttal?: DefenseRebuttal | null;
  } = {},
): AdjudicationParams {
  const t1Grounding = opts.t1Grounding ?? makeGrounded(candidate.t1Quote, 1.0);
  const t2Grounding = opts.t2Grounding ?? makeGrounded(candidate.t2Quote, 1.0);
  const t1Hedging = analyzeHedging(candidate.t1Quote);
  const t2Hedging = analyzeHedging(candidate.t2Quote);
  const intervalComparison = compareTemporalNumeric(
    candidate.t1Quote,
    candidate.t2Quote,
    candidate.t1ContextQuestion,
    candidate.t2ContextQuestion,
  );
  const polarity = analyzePolarity(candidate.t1Quote, candidate.t2Quote);
  const scopeAlignment = analyzeScopeAlignment(
    candidate.t1ContextQuestion,
    candidate.t1Quote,
    candidate.t2ContextQuestion,
    candidate.t2Quote,
    candidate.subjectEntity,
  );

  return {
    candidate,
    t1Grounding,
    t2Grounding,
    t1Hedging,
    t2Hedging,
    intervalComparison,
    polarity,
    scopeAlignment,
    defenseRebuttal: opts.defenseRebuttal ?? null,
  };
}

describe('Stage 3 — Deterministic Symbolic Adjudicator (8 Rules + Adversarial Overrides)', () => {
  // --------------------------------------------------------------------------
  // RULE-BY-RULE UNIT COVERAGE
  // --------------------------------------------------------------------------

  it('Rule 1 (FP-UNGROUNDED): suppresses hallucinated quotes with groundingScore < 0.55', () => {
    const candidate = makeCandidate({ candidateType: 'DIRECT' });
    const decision = adjudicateCandidate(
      buildParams(candidate, {
        t1Grounding: makeGrounded(candidate.t1Quote, 0.3),
      }),
    );

    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-UNGROUNDED');
    expect(decision.suppressionCategory).toBe('Hallucination / Quote Grounding Failure');
  });

  it('Rule 1 (FP-UNGROUNDED): suppresses quotes flagged with Question Leakage', () => {
    const candidate = makeCandidate({ candidateType: 'DIRECT' });
    const leaked: QuoteGroundingResult = {
      ...makeGrounded(candidate.t1Quote, 0),
      questionLeakage: true,
      citation: 'Question Leakage (Excluded)',
    };
    const decision = adjudicateCandidate(buildParams(candidate, { t1Grounding: leaked }));

    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-UNGROUNDED');
    expect(decision.reason).toMatch(/attorney question text leaked/i);
  });

  it('Rule 1 (FP-UNGROUNDED): suppresses quotes flagged with Cross-Transcript Swap', () => {
    const candidate = makeCandidate({ candidateType: 'DIRECT' });
    const swapped: QuoteGroundingResult = {
      ...makeGrounded(candidate.t2Quote, 0),
      transcriptSwap: true,
      citation: 'Transcript Swap (Excluded)',
    };
    const decision = adjudicateCandidate(buildParams(candidate, { t2Grounding: swapped }));

    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-UNGROUNDED');
    expect(decision.reason).toMatch(/opposite transcript/i);
  });

  it('Rule 2 (FP-TOLERANCE-OVERLAP): overrides LLM DIRECT misclassification on "around 8" vs "8:05"', () => {
    const candidate = makeCandidate({
      topic: 'Morning Arrival Time',
      t1Quote: 'I arrived around 8:00 AM to prepare for the board briefing.',
      t2Quote: 'According to the lobby log, I got in at 8:05 AM.',
      t1ContextQuestion: 'What time did you arrive at Apex headquarters?',
      t2ContextQuestion: 'Confirm your arrival time at headquarters.',
      candidateType: 'DIRECT', // Adversarial LLM false alarm
      contradictionMechanism: 'TEMPORAL_CONFLICT',
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.llmCandidateType).toBe('DIRECT');
    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-TOLERANCE-OVERLAP');
    expect(decision.suppressionCategory).toBe('Within Human Approximation Tolerance');
  });

  it('Rule 2 (FP-TOLERANCE-OVERLAP): overrides LLM INFERENTIAL misclassification on "roughly $50,000" vs "$48,500"', () => {
    const candidate = makeCandidate({
      topic: 'Q2 Licensing Renewal',
      t1Quote: 'It was roughly $50,000, all documented on standard purchase orders.',
      t2Quote: 'The final invoice came to $48,500.',
      t1ContextQuestion: 'How much did Apex reimburse for the Q2 renewal?',
      t2ContextQuestion: 'What was the exact amount for the Q2 renewal?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-TOLERANCE-OVERLAP');
  });

  it('Rule 3 (FP-NON-EXCLUSIVE): suppresses compatible NON_EXCLUSIVE_ADDITION (antibiotics vs 500mg amoxicillin)', () => {
    const candidate = makeCandidate({
      topic: 'Post-Op Antibiotic',
      t1Quote: 'I prescribed antibiotics post-op.',
      t2Quote: 'I prescribed 500mg amoxicillin twice daily post-op.',
      t1ContextQuestion: 'What medication did you order?',
      t2ContextQuestion: 'Read the exact discharge prescription.',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'NON_EXCLUSIVE_ADDITION',
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-NON-EXCLUSIVE');
    expect(decision.suppressionCategory).toBe('Compatible / Non-Exclusive Testimony');
  });

  it('Rule 4 (FP-SAME-POLARITY): overrides LLM INFERENTIAL tag on consistent denials ("No." vs "I don\'t think I\'d met him face to face.")', () => {
    const candidate = makeCandidate({
      topic: 'Face-to-Face Meeting with Daniel Cho',
      t1Quote: "No. I'd never heard of him before this whole thing started.",
      t2Quote: "I don't think I'd met him face to face.",
      t1ContextQuestion: 'Had you met Daniel Cho before November 3rd?',
      t2ContextQuestion: 'And Daniel Cho — did you know him?',
      candidateType: 'INFERENTIAL', // Adversarial LLM misclassification
      contradictionMechanism: 'CONSISTENT_REPHRASING',
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.llmCandidateType).toBe('INFERENTIAL');
    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-SAME-POLARITY');
    expect(decision.suppressionCategory).toBe('Consistent Testimony');
  });

  it('Rule 5 (INF-TEMPORAL-ESTIMATE): overrides LLM DIRECT tag on Marcus Webb bedtime ("Around 10, maybe 10:30." vs "Midnight maybe.")', () => {
    const candidate = makeCandidate({
      topic: 'November 3rd Bedtime',
      t1Quote: 'Around 10, maybe 10:30.',
      t2Quote: 'It was late. Midnight maybe.',
      t1ContextQuestion: 'What time did you go to sleep?',
      t2ContextQuestion: 'What time did you go to sleep?',
      candidateType: 'DIRECT', // Adversarial LLM misclassification
      contradictionMechanism: 'TEMPORAL_CONFLICT',
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.llmCandidateType).toBe('DIRECT');
    expect(decision.finalType).toBe('INFERENTIAL');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('INF-TEMPORAL-ESTIMATE');
    expect(decision.suppressionCategory).toBeNull();
  });

  it('Rule 6 (INF-BRIDGING-CHAIN): classifies explicit bridgingAssumption conflicts as INFERENTIAL', () => {
    const candidate = makeCandidate({
      topic: 'Simultaneous Presence in Surgery Suite B vs Nurses Station',
      t1Quote:
        'I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once.',
      t2Quote:
        "Yes, I stepped down to the 3rd-floor nurses' station at 3:15 PM to review an urgent lab panel.",
      t1ContextQuestion: 'Where were you between 2:00 PM and 4:30 PM?',
      t2ContextQuestion: 'Did you sign a chart at the nurses station at 3:15 PM?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'IMPLICIT_INFERENCE',
      inferenceChain: {
        premise1: 'Claimed unbroken presence in Suite B from 2:00 PM to 4:30 PM.',
        premise2: 'Admitted visiting 3rd-floor nurses station at 3:15 PM.',
        bridgingAssumption:
          '3:15 PM lies inside 2:00–4:30 PM and a person cannot physically occupy both rooms at once.',
        conflictConclusion: 'Physical location impossibility.',
      },
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.finalType).toBe('INFERENTIAL');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('INF-BRIDGING-CHAIN');
  });

  it('Rule 7 (INF-SCOPE-DEMOTION): demotes LLM DIRECT to INFERENTIAL on Role/Capacity scope shift (department chair vs private clinic)', () => {
    const candidate = makeCandidate({
      topic: 'Off-Label Dosing Protocols',
      t1Quote:
        'As department chair, I never approved off-label dosing protocols at St. Jude.',
      t2Quote:
        'In my private clinic consultations, I occasionally adjusted protocols for complex patients.',
      t1ContextQuestion:
        'As department chair, did you ever approve off-label dosing protocols?',
      t2ContextQuestion:
        'Did you authorize off-label adjustments in your private practice?',
      candidateType: 'DIRECT', // Adversarial LLM misclassification
      contradictionMechanism: 'EXPLICIT_NEGATION',
      inferenceChain: {
        premise1: 'Denied approving off-label protocols as department chair.',
        premise2: 'Admitted adjusting protocols in private clinic.',
        bridgingAssumption: null,
        conflictConclusion: 'Claimed direct conflict ignoring role shift.',
      },
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.llmCandidateType).toBe('DIRECT');
    expect(decision.finalType).toBe('INFERENTIAL');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('INF-SCOPE-DEMOTION');
  });

  it('Rule 8 (DIR-VERIFIED): confirms verified DIRECT contradiction with 0 bridging hops and polarity inversion', () => {
    const candidate = makeCandidate();
    const decision = adjudicateCandidate(buildParams(candidate));

    expect(decision.finalType).toBe('DIRECT');
    expect(decision.overridden).toBe(false);
    expect(decision.ruleId).toBe('DIR-VERIFIED');
    expect(decision.reason).toMatch(/Verified Direct Contradiction/i);
  });

  it('Rule 8 (DIR-VERIFIED): allows absolutist OMISSION_CONTRADICTION with 0 bridging hops (Dr. Thorne textbook vitals vs BP drop)', () => {
    const candidate = makeCandidate({
      topic: 'Intraoperative Vitals',
      t1Quote:
        "None whatsoever. The patient's vitals were textbook from start to finish.",
      t2Quote:
        'Well, blood pressure dropped sharply for four minutes, which is why we paused the incision.',
      t1ContextQuestion: 'Were there any intraoperative complications or abnormal vital signs?',
      t2ContextQuestion: 'Why was the sharp dip on the monitor not mentioned earlier?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'OMISSION_CONTRADICTION',
      inferenceChain: {
        premise1: 'Swore vitals were textbook with no complications whatsoever.',
        premise2: 'Admitted sharp four-minute blood pressure drop pausing surgery.',
        bridgingAssumption: null,
        conflictConclusion: 'Direct impeachment by omission.',
      },
    });

    const decision = adjudicateCandidate(buildParams(candidate));
    expect(decision.finalType).toBe('DIRECT');
    expect(decision.ruleId).toBe('DIR-VERIFIED');
  });

  it('Rule 9 (INF-DEFAULT): conservatively defaults to INFERENTIAL when grounding is in [0.55, 0.64]', () => {
    const candidate = makeCandidate({ candidateType: 'DIRECT' });
    const decision = adjudicateCandidate(
      buildParams(candidate, {
        t1Grounding: makeGrounded(candidate.t1Quote, 0.6),
      }),
    );

    expect(decision.finalType).toBe('INFERENTIAL');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('INF-DEFAULT');
  });

  // --------------------------------------------------------------------------
  // LIVE DEFENSE RECONCILER INTEGRATION TESTS
  // --------------------------------------------------------------------------

  it('allows live Defense Reconciler to suppress non-inverted, non-antonym candidates via FP-NON-EXCLUSIVE', () => {
    const candidate = makeCandidate({
      topic: 'Dinner Details',
      t1Quote: 'I had salad for lunch at my desk.',
      t2Quote: 'I drank coffee during the afternoon call.',
      t1ContextQuestion: 'What did you have at work?',
      t2ContextQuestion: 'Did you have any refreshments?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'IMPLICIT_INFERENCE',
      inferenceChain: {
        premise1: 'Ate salad for lunch.',
        premise2: 'Drank coffee in the afternoon.',
        bridgingAssumption: 'Claimed different refreshments.',
        conflictConclusion: 'Minor difference.',
      },
    });

    const liveRebuttal: DefenseRebuttal = {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
      defenseArgument: 'Eating salad at lunch and drinking coffee later are completely compatible.',
      counterImpeachmentTip: 'Drop this point; no factual conflict exists.',
    };

    const decision = adjudicateCandidate(
      buildParams(candidate, { defenseRebuttal: liveRebuttal }),
    );
    expect(decision.finalType).toBe('FALSE_POSITIVE');
    expect(decision.overridden).toBe(true);
    expect(decision.ruleId).toBe('FP-NON-EXCLUSIVE');
    expect(decision.reason).toMatch(/Live Defense Reconciler/i);
  });

  it('prevents an overzealous Defense Reconciler from suppressing a verified DIRECT polarity inversion', () => {
    const candidate = makeCandidate();
    const bogusRebuttal: DefenseRebuttal = {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
      defenseArgument: 'Maybe he forgot signing it.',
      counterImpeachmentTip: 'Proceed with impeachment.',
    };

    const decision = adjudicateCandidate(
      buildParams(candidate, { defenseRebuttal: bogusRebuttal }),
    );
    expect(decision.finalType).toBe('DIRECT');
    expect(decision.ruleId).toBe('DIR-VERIFIED');
  });

  it('synthesizes tailored deterministic defense rebuttals for DIRECT, SCOPE_SHIFT, and FP findings', () => {
    const directCand = makeCandidate();
    const directParams = buildParams(directCand);
    const directDecision = adjudicateCandidate(directParams);
    const directRebuttal = synthesizeDefenseRebuttal(
      directCand,
      directParams.t1Hedging,
      directParams.t2Hedging,
      directParams.intervalComparison,
      directParams.scopeAlignment,
      directDecision,
    );
    expect(directRebuttal.reconcilable).toBe(false);
    expect(directRebuttal.reconciliationBasis).toBe('GENUINELY_IRRECONCILABLE');
    expect(directRebuttal.counterImpeachmentTip).toMatch(/FRE 613/i);

    const fpCand = makeCandidate({
      topic: 'Arrival Time',
      t1Quote: 'I arrived around 8:00 AM.',
      t2Quote: 'I arrived at 8:05 AM.',
      candidateType: 'DIRECT',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
    });
    const fpParams = buildParams(fpCand);
    const fpDecision = adjudicateCandidate(fpParams);
    const fpRebuttal = synthesizeDefenseRebuttal(
      fpCand,
      fpParams.t1Hedging,
      fpParams.t2Hedging,
      fpParams.intervalComparison,
      fpParams.scopeAlignment,
      fpDecision,
    );
    expect(fpRebuttal.reconcilable).toBe(true);
    expect(fpRebuttal.reconciliationBasis).toBe('IMPRECISE_APPROXIMATION');
    expect(fpRebuttal.counterImpeachmentTip).toMatch(/Do not attempt impeachment/i);
  });
});
