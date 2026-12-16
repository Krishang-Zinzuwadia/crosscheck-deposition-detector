import type {
  AdjudicationRuleId,
  ClassificationDecision,
  ContradictionMechanism,
  ContradictionType,
  DefenseRebuttal,
  HedgingAnalysis,
  IntervalComparisonResult,
  LlmCandidate,
  PolarityAnalysis,
  QuoteGroundingResult,
  ScopeAlignmentAnalysis,
} from './types';

// ============================================================================
// PUBLIC TYPES
// ============================================================================

export interface AdjudicationParams {
  candidate: LlmCandidate;
  t1Grounding: QuoteGroundingResult;
  t2Grounding: QuoteGroundingResult;
  t1Hedging: HedgingAnalysis;
  t2Hedging: HedgingAnalysis;
  intervalComparison: IntervalComparisonResult;
  polarity: PolarityAnalysis;
  scopeAlignment: ScopeAlignmentAnalysis;
  defenseRebuttal?: DefenseRebuttal | null;
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const NON_EXCLUSIVE_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'NON_EXCLUSIVE_ADDITION',
  'CONSISTENT_REPHRASING',
  'MEMORY_UNCERTAINTY_ONLY',
]);

const SAME_POLARITY_EXEMPT_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'OMISSION_CONTRADICTION',
  'IMPLICIT_INFERENCE',
  'MUTUALLY_EXCLUSIVE_STATE',
  'SCOPE_SHIFT_EQUIVOCATION',
]);

const BRIDGING_INFERENTIAL_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'IMPLICIT_INFERENCE',
  'SCOPE_SHIFT_EQUIVOCATION',
]);

function buildDecision(
  llmCandidateType: ContradictionType,
  finalType: ContradictionType,
  ruleId: AdjudicationRuleId,
  reason: string,
  suppressionCategory: string | null = null,
): ClassificationDecision {
  return {
    llmCandidateType,
    finalType,
    overridden: finalType !== llmCandidateType,
    ruleId,
    reason,
    suppressionCategory,
  };
}

function hasSameDefinitePolarity(polarity: PolarityAnalysis): boolean {
  return (
    (polarity.t1Polarity === 'NEGATIVE' && polarity.t2Polarity === 'NEGATIVE') ||
    (polarity.t1Polarity === 'AFFIRMATIVE' && polarity.t2Polarity === 'AFFIRMATIVE')
  );
}

function hasUnshiftedVerbatimAbsolutistBreach(
  candidate: LlmCandidate,
  t1Hedging: HedgingAnalysis,
  polarity: PolarityAnalysis,
  scopeAlignment: ScopeAlignmentAnalysis,
): boolean {
  if (t1Hedging.absolutistCount <= 0) {
    return false;
  }
  if (candidate.contradictionMechanism === 'SCOPE_SHIFT_EQUIVOCATION') {
    return false;
  }
  const shiftDetail = scopeAlignment.scopeShiftDetail?.toLowerCase() ?? '';
  if (shiftDetail.includes('role/capacity')) {
    return false;
  }
  return polarity.polarityInversion || polarity.matchedAntonymPairs.length > 0;
}

function summarizeMarkers(hedging1: HedgingAnalysis, hedging2: HedgingAnalysis): string {
  const hedgeTexts = [...hedging1.markers, ...hedging2.markers]
    .filter((m) => m.category !== 'ABSOLUTIST')
    .map((m) => `"${m.text}"`);
  const unique = Array.from(new Set(hedgeTexts)).slice(0, 4);
  return unique.length > 0 ? unique.join(', ') : 'qualifying language';
}

// ============================================================================
// SYMBOLIC VERIFICATION GATE (ORDERED 8-RULE ADJUDICATOR)
// ============================================================================

/**
 * Deterministic Symbolic Verification Gate that audits every LLM candidate
 * against verified quote grounding, interval overlap, polarity/antonym clash,
 * scope alignment, and optional live Defense Reconciler stress-testing.
 *
 * Overrides LLM misclassifications transparently with auditable `ruleId`s.
 */
export function adjudicateCandidate(params: AdjudicationParams): ClassificationDecision {
  const {
    candidate,
    t1Grounding,
    t2Grounding,
    t1Hedging,
    t2Hedging,
    intervalComparison,
    polarity,
    scopeAlignment,
    defenseRebuttal = null,
  } = params;

  const llmType = candidate.candidateType;
  const mechanism = candidate.contradictionMechanism;
  const minGround = Math.min(t1Grounding.groundingScore, t2Grounding.groundingScore);
  const hasQuestionLeakage = t1Grounding.questionLeakage || t2Grounding.questionLeakage;
  const hasTranscriptSwap = t1Grounding.transcriptSwap || t2Grounding.transcriptSwap;
  const hasBridgingAssumption = Boolean(candidate.inferenceChain.bridgingAssumption?.trim());
  const sameDefinitePolarity = hasSameDefinitePolarity(polarity);

  // --------------------------------------------------------------------------
  // Rule 1: FP-UNGROUNDED
  // --------------------------------------------------------------------------
  if (minGround < 0.55 || hasQuestionLeakage || hasTranscriptSwap) {
    const failureReasons: string[] = [];
    if (hasQuestionLeakage) {
      failureReasons.push('attorney question text leaked into witness quote');
    }
    if (hasTranscriptSwap) {
      failureReasons.push('quote matched the opposite transcript instead of its assigned deposition');
    }
    if (minGround < 0.55 && !hasQuestionLeakage && !hasTranscriptSwap) {
      failureReasons.push(
        `verbatim grounding score fell below threshold (${Math.round(minGround * 100)}% < 55%)`,
      );
    }

    return buildDecision(
      llmType,
      'FALSE_POSITIVE',
      'FP-UNGROUNDED',
      `Suppressed by Quote Grounding Gate: ${failureReasons.join('; ')}.`,
      'Hallucination / Quote Grounding Failure',
    );
  }

  // --------------------------------------------------------------------------
  // Rule 2: FP-TOLERANCE-OVERLAP
  // Only suppress when the alleged conflict IS a temporal/quantitative/approximate
  // variance and NOT a co-temporal DATE_ORDER overlap (e.g. "May" vs "May 8th"
  // confirms both events happened in the same month rather than reconciling them).
  // --------------------------------------------------------------------------
  const isToleranceMechanism =
    mechanism === 'TEMPORAL_CONFLICT' ||
    mechanism === 'QUANTITATIVE_CONFLICT' ||
    mechanism === 'APPROXIMATE_VARIANCE';

  if (
    isToleranceMechanism &&
    intervalComparison.domain !== 'NONE' &&
    intervalComparison.domain !== 'DATE_ORDER' &&
    intervalComparison.overlaps === true &&
    !polarity.polarityInversion &&
    polarity.matchedAntonymPairs.length === 0
  ) {
    return buildDecision(
      llmType,
      'FALSE_POSITIVE',
      'FP-TOLERANCE-OVERLAP',
      `Suppressed by Temporal/Numeric Tolerance Gate (${intervalComparison.domain}): ${intervalComparison.summary}.`,
      'Within Human Approximation Tolerance',
    );
  }

  // --------------------------------------------------------------------------
  // Rule 3: FP-NON-EXCLUSIVE
  // Defer same-polarity CONSISTENT_REPHRASING (with zero antonym clash) to
  // Rule 4 (FP-SAME-POLARITY) so consistent same-polarity denials are audited
  // under the more specific Consistent Testimony gate.
  // --------------------------------------------------------------------------
  const deferConsistentRephrasingToSamePolarity =
    mechanism === 'CONSISTENT_REPHRASING' &&
    sameDefinitePolarity &&
    polarity.matchedAntonymPairs.length === 0 &&
    intervalComparison.overlaps !== false;

  const isMechanismNonExclusive =
    NON_EXCLUSIVE_MECHANISMS.has(mechanism) &&
    !deferConsistentRephrasingToSamePolarity &&
    !polarity.polarityInversion &&
    intervalComparison.overlaps !== false;

  const isDefenseReconciledNonExclusive =
    defenseRebuttal !== null &&
    defenseRebuttal.reconcilable === true &&
    (defenseRebuttal.reconciliationBasis === 'IMPRECISE_APPROXIMATION' ||
      defenseRebuttal.reconciliationBasis === 'NON_EXCLUSIVE_COMPATIBLE') &&
    !polarity.polarityInversion &&
    polarity.matchedAntonymPairs.length === 0 &&
    intervalComparison.overlaps !== false;

  if (isMechanismNonExclusive || isDefenseReconciledNonExclusive) {
    const detail = isDefenseReconciledNonExclusive && !isMechanismNonExclusive
      ? `Live Defense Reconciler established compatibility (${defenseRebuttal.reconciliationBasis}) with no deterministic polarity inversion or disjoint interval conflict.`
      : `Mechanism ${mechanism} reflects compatible or non-exclusive testimony without polarity inversion or disjoint interval conflict.`;

    return buildDecision(
      llmType,
      'FALSE_POSITIVE',
      'FP-NON-EXCLUSIVE',
      `Suppressed by Compatibility Gate: ${detail}`,
      'Compatible / Non-Exclusive Testimony',
    );
  }

  // --------------------------------------------------------------------------
  // Rule 4: FP-SAME-POLARITY
  // --------------------------------------------------------------------------
  if (
    sameDefinitePolarity &&
    polarity.matchedAntonymPairs.length === 0 &&
    intervalComparison.overlaps !== false &&
    !SAME_POLARITY_EXEMPT_MECHANISMS.has(mechanism)
  ) {
    return buildDecision(
      llmType,
      'FALSE_POSITIVE',
      'FP-SAME-POLARITY',
      `Suppressed by Polarity Consistency Gate: both quotes carry ${polarity.t1Polarity} polarity with no antonym opposition or disjoint numeric/temporal interval.`,
      'Consistent Testimony',
    );
  }

  // --------------------------------------------------------------------------
  // Rule 5: INF-TEMPORAL-ESTIMATE
  // --------------------------------------------------------------------------
  const eitherSideHedged =
    t1Hedging.hedgeCount > 0 ||
    t2Hedging.hedgeCount > 0 ||
    intervalComparison.t1Parsed?.isHedged === true ||
    intervalComparison.t2Parsed?.isHedged === true;

  if (
    intervalComparison.domain === 'TIME' &&
    intervalComparison.overlaps === false &&
    !polarity.polarityInversion &&
    (eitherSideHedged || mechanism === 'TEMPORAL_CONFLICT')
  ) {
    return buildDecision(
      llmType,
      'INFERENTIAL',
      'INF-TEMPORAL-ESTIMATE',
      `Classified as Inferential via Temporal Estimate Gate: ${intervalComparison.summary}, with hedged/estimated clock times and no explicit syntactic negation.`,
      null,
    );
  }

  // --------------------------------------------------------------------------
  // Rule 6: INF-BRIDGING-CHAIN
  // Note: OMISSION_CONTRADICTION with an absolutist T1 denial + polarity/antonym
  // opposition and no bridging assumption proceeds to DIR-VERIFIED.
  // --------------------------------------------------------------------------
  const isOmissionDirectEligible =
    mechanism === 'OMISSION_CONTRADICTION' &&
    !hasBridgingAssumption &&
    t1Hedging.absolutistCount > 0 &&
    (polarity.polarityInversion || polarity.matchedAntonymPairs.length > 0);

  if (
    !isOmissionDirectEligible &&
    (hasBridgingAssumption ||
      BRIDGING_INFERENTIAL_MECHANISMS.has(mechanism) ||
      mechanism === 'OMISSION_CONTRADICTION')
  ) {
    const reasonDetail = hasBridgingAssumption
      ? 'conflict relies on an explicit bridging assumption linking the two statements'
      : `contradiction mechanism (${mechanism}) requires contextual or scope inference rather than a bare literal negation`;

    return buildDecision(
      llmType,
      'INFERENTIAL',
      'INF-BRIDGING-CHAIN',
      `Classified as Inferential via Bridging-Chain Gate: ${reasonDetail}.`,
      null,
    );
  }

  // --------------------------------------------------------------------------
  // Rule 7: INF-SCOPE-DEMOTION
  // --------------------------------------------------------------------------
  if (
    llmType === 'DIRECT' &&
    scopeAlignment.scopeShiftDetected &&
    !hasUnshiftedVerbatimAbsolutistBreach(candidate, t1Hedging, polarity, scopeAlignment)
  ) {
    return buildDecision(
      llmType,
      'INFERENTIAL',
      'INF-SCOPE-DEMOTION',
      `Demoted from DIRECT to INFERENTIAL via Scope-Shift Gate: ${scopeAlignment.scopeShiftDetail ?? 'question scope shifted between depositions'} without an unshifted absolutist breach in Transcript 1.`,
      null,
    );
  }

  // --------------------------------------------------------------------------
  // Rule 8: DIR-VERIFIED
  // --------------------------------------------------------------------------
  const hasDomainAgnosticExclusiveState =
    mechanism === 'MUTUALLY_EXCLUSIVE_STATE' &&
    minGround >= 0.85 &&
    !scopeAlignment.scopeShiftDetected &&
    Math.min(t1Hedging.commitmentScore, t2Hedging.commitmentScore) >= 0.65 &&
    scopeAlignment.entityTopicOverlap >= 0.2;

  const hasVerifiedDirectOpposition =
    polarity.polarityInversion ||
    polarity.matchedAntonymPairs.length > 0 ||
    intervalComparison.overlaps === false ||
    hasDomainAgnosticExclusiveState;

  if (minGround >= 0.65 && !hasBridgingAssumption && hasVerifiedDirectOpposition) {
    const signals: string[] = [];
    if (polarity.polarityInversion) {
      signals.push(`polarity inversion (${polarity.t1Polarity} vs ${polarity.t2Polarity})`);
    }
    if (polarity.matchedAntonymPairs.length > 0) {
      const pair = polarity.matchedAntonymPairs[0];
      signals.push(`${pair.domain} antonym clash ('${pair.term1}' vs '${pair.term2}')`);
    }
    if (intervalComparison.overlaps === false) {
      signals.push(`disjoint ${intervalComparison.domain} interval (${intervalComparison.summary})`);
    }
    if (signals.length === 0 && hasDomainAgnosticExclusiveState) {
      signals.push('verified mutually exclusive factual state with unhedged commitment');
    }

    return buildDecision(
      llmType,
      'DIRECT',
      'DIR-VERIFIED',
      `Verified Direct Contradiction (${Math.round(minGround * 100)}% min grounding, 0 bridging hops): confirmed by ${signals.join(' and ')}.`,
      null,
    );
  }

  // --------------------------------------------------------------------------
  // Rule 9: INF-DEFAULT (Conservative Epistemic Fallback)
  // --------------------------------------------------------------------------
  return buildDecision(
    llmType,
    'INFERENTIAL',
    'INF-DEFAULT',
    'Defaulted to Inferential under conservative verification policy: direct contradiction thresholds were not fully satisfied.',
    null,
  );
}

// ============================================================================
// DETERMINISTIC DEFENSE COUNSEL REBUTTAL SYNTHESIZER
// ============================================================================

/**
 * Generates a deterministic opposing-counsel rebuttal and counter-impeachment
 * tip whenever a live Defense Reconciler rebuttal was not supplied, ensuring
 * every finding is adversarially stress-tested for trial readiness.
 */
export function synthesizeDefenseRebuttal(
  candidate: LlmCandidate,
  hedging1: HedgingAnalysis,
  hedging2: HedgingAnalysis,
  intervalComparison: IntervalComparisonResult,
  scopeAlignment: ScopeAlignmentAnalysis,
  decision: ClassificationDecision,
): DefenseRebuttal {
  const topic = candidate.topic;
  const totalHedges = hedging1.hedgeCount + hedging2.hedgeCount;
  const hedgeSummary = summarizeMarkers(hedging1, hedging2);

  // 1. Tolerance overlap false positive
  if (
    decision.ruleId === 'FP-TOLERANCE-OVERLAP' ||
    (decision.finalType === 'FALSE_POSITIVE' &&
      intervalComparison.domain !== 'NONE' &&
      intervalComparison.overlaps === true)
  ) {
    return {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'IMPRECISE_APPROXIMATION',
      defenseArgument: `Opposing counsel will emphasize that the witness explicitly qualified their estimate on "${topic}" and the two figures are mathematically compatible (${intervalComparison.summary}).`,
      counterImpeachmentTip:
        'Do not attempt impeachment on this point; confronting a witness over a harmless rounding variance inside approximation tolerance undermines examiner credibility with the jury.',
    };
  }

  // 2. Non-exclusive / same-polarity false positive
  if (decision.ruleId === 'FP-NON-EXCLUSIVE' || decision.ruleId === 'FP-SAME-POLARITY') {
    const isSamePolarity = decision.ruleId === 'FP-SAME-POLARITY';
    return {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
      defenseArgument: isSamePolarity
        ? `Opposing counsel will point out that both answers on "${topic}" maintain consistent polarity and say essentially the same thing; softening phrasing with ${hedgeSummary} does not reverse the witness's position.`
        : `Opposing counsel will argue that the two statements on "${topic}" are non-exclusive and can both be true at the same time without logical conflict.`,
      counterImpeachmentTip:
        'Omit this isolated comparison from your cross-examination outline and redirect focus to any verified direct or absolutist contradiction in the same exchange.',
    };
  }

  // 3. Ungrounded / leakage / swap false positive
  if (decision.ruleId === 'FP-UNGROUNDED') {
    return {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
      defenseArgument:
        'Opposing counsel will object immediately under the rule of completeness and misstating testimony because the proposed quote cannot be verbatim-verified in the witness answer span of the cited transcript.',
      counterImpeachmentTip:
        'Never read an ungrounded quote in court; pull the certified reporter transcript and verify exact Page:Line witness answers before attempting FRE 613(b) impeachment.',
    };
  }

  // 4. Question / role / modality scope shift
  if (
    decision.ruleId === 'INF-SCOPE-DEMOTION' ||
    candidate.contradictionMechanism === 'SCOPE_SHIFT_EQUIVOCATION' ||
    (scopeAlignment.scopeShiftDetected && decision.finalType === 'INFERENTIAL')
  ) {
    const detail = scopeAlignment.scopeShiftDetail ?? 'different question scopes across the two depositions';
    return {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'QUESTION_SCOPE_SHIFT',
      defenseArgument: `Opposing counsel will argue the witness answered two materially different questions (${detail}) and that both answers on "${topic}" can be read literally without contradiction.`,
      counterImpeachmentTip:
        'Do not argue that the two questions were identical; instead, lock in any overbroad verbatim language the witness volunteered in Deposition 1 before confronting them with Deposition 2.',
    };
  }

  // 5. Hedged temporal estimate
  if (decision.ruleId === 'INF-TEMPORAL-ESTIMATE') {
    return {
      candidateId: candidate.id,
      reconcilable: true,
      reconciliationBasis: 'IMPRECISE_APPROXIMATION',
      defenseArgument: `Opposing counsel will stress that the witness used approximate language (${hedgeSummary}) on "${topic}" and never claimed to be reading a clock, attributing the shift to normal human recall over time.`,
      counterImpeachmentTip:
        'Acknowledge the estimate up front, then emphasize the magnitude of the disjoint shift (' +
        intervalComparison.summary +
        ') alongside any conflicting factual explanation the witness gave for each timeline.',
    };
  }

  // 6. Active inferential finding (bridging chain / physical impossibility / hedged inference)
  if (decision.finalType === 'INFERENTIAL') {
    const hasMemoryFade = totalHedges > 0;
    const bridge = candidate.inferenceChain.bridgingAssumption?.trim();
    return {
      candidateId: candidate.id,
      reconcilable: hasMemoryFade,
      reconciliationBasis: hasMemoryFade ? 'MEMORY_FADE_ONLY' : 'GENUINELY_IRRECONCILABLE',
      defenseArgument: hasMemoryFade
        ? `Opposing counsel will point to the witness's hedging (${hedgeSummary}) and argue that "${topic}" rests on an inference rather than a literal contradiction, reflecting natural memory fade between depositions.`
        : `Opposing counsel will argue that the two statements on "${topic}" do not literally negate each other and require an unstated assumption${bridge ? ` (${bridge})` : ''} that leaves room for an innocent reconciliation.`,
      counterImpeachmentTip:
        'Establish the bridging premise step by step with crisp leading questions before reading the prior transcript so the witness cannot escape through technical wordplay.',
    };
  }

  // 7. Verified DIRECT contradiction
  const hasAbsolutistT1 = hedging1.absolutistCount > 0;
  return {
    candidateId: candidate.id,
    reconcilable: false,
    reconciliationBasis: 'GENUINELY_IRRECONCILABLE',
    defenseArgument: hasAbsolutistT1
      ? `Opposing counsel's only viable rehabilitation on "${topic}" is to claim the witness misspoke, spoke loosely without reviewing refreshing exhibits, or misunderstood the question during the earlier deposition.`
      : `Opposing counsel will attempt to characterize the conflict on "${topic}" as an honest mistake or updated recollection after reviewing records rather than intentional fabrication.`,
    counterImpeachmentTip: hasAbsolutistT1
      ? 'Execute a strict Commit-Credit-Confront sequence under FRE 613(b), reading the witness\'s exact absolutist words verbatim to foreclose any "I was just estimating" or "I lacked the document" retreat.'
      : 'Lock the witness into their current testimony first, establish the solemnity and freshness of the earlier sworn oath, and confront with the verbatim prior answer without asking "why" or inviting explanation.',
  };
}
