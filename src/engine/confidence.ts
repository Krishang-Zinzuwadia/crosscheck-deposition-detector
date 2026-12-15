import type {
  ClassificationDecision,
  ConfidenceBreakdownResult,
  ConfidenceFactor,
  ConfidenceGuardrail,
  ContradictionMechanism,
  DefenseRebuttal,
  HedgingAnalysis,
  ImpeachmentStrength,
  IntervalComparisonResult,
  LlmCandidate,
  PolarityAnalysis,
  QuoteGroundingResult,
  ScopeAlignmentAnalysis,
} from './types';

// ============================================================================
// PUBLIC TYPES
// ============================================================================

export interface ConfidenceParams {
  candidate: LlmCandidate;
  t1Grounding: QuoteGroundingResult;
  t2Grounding: QuoteGroundingResult;
  t1Hedging: HedgingAnalysis;
  t2Hedging: HedgingAnalysis;
  intervalComparison: IntervalComparisonResult;
  polarity: PolarityAnalysis;
  scopeAlignment: ScopeAlignmentAnalysis;
  decision: ClassificationDecision;
  defenseRebuttal?: DefenseRebuttal | null;
  isLiveDefenseRebuttal?: boolean;
}

// ============================================================================
// FACTOR WEIGHTS (STRICTLY SUM TO 100)
// ============================================================================

const WEIGHT_GROUNDING = 20;
const WEIGHT_COMMITMENT = 22;
const WEIGHT_OPPOSITION = 25;
const WEIGHT_SCOPE = 15;
const WEIGHT_DIRECTNESS = 10;
const WEIGHT_PRECISION = 8;

const CRISP_BINARY_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'EXPLICIT_NEGATION',
  'KNOWLEDGE_REVERSAL',
  'OMISSION_CONTRADICTION',
]);

const COMPATIBLE_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'NON_EXCLUSIVE_ADDITION',
  'CONSISTENT_REPHRASING',
  'MEMORY_UNCERTAINTY_ONLY',
  'APPROXIMATE_VARIANCE',
]);

// ============================================================================
// NUMERIC HELPERS
// ============================================================================

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function pct(rawScore: number): string {
  return `${Math.round(rawScore * 100)}%`;
}

// ============================================================================
// PER-FACTOR SCORING FUNCTIONS
// ============================================================================

function computeGroundingFactor(
  t1Grounding: QuoteGroundingResult,
  t2Grounding: QuoteGroundingResult,
): { factor: ConfidenceFactor; minGround: number } {
  const hasLeakage = t1Grounding.questionLeakage || t2Grounding.questionLeakage;
  const hasSwap = t1Grounding.transcriptSwap || t2Grounding.transcriptSwap;
  const minGround =
    hasLeakage || hasSwap
      ? 0
      : clamp(Math.min(t1Grounding.groundingScore, t2Grounding.groundingScore), 0, 1);
  const rawScore = round3(minGround);
  const weightedPoints = round1(rawScore * WEIGHT_GROUNDING);

  const evidenceTags: string[] = [
    `T1: ${t1Grounding.matchType} (${pct(t1Grounding.groundingScore)})`,
    `T2: ${t2Grounding.matchType} (${pct(t2Grounding.groundingScore)})`,
  ];
  if (hasLeakage) {
    evidenceTags.push('Question Leakage Detected');
  }
  if (hasSwap) {
    evidenceTags.push('Transcript Swap Detected');
  }

  let explanation: string;
  if (hasLeakage) {
    explanation = 'Zeroed because attorney question text leaked into the extracted witness quote.';
  } else if (hasSwap) {
    explanation = 'Zeroed because a quote matched the opposite deposition transcript.';
  } else if (rawScore === 1) {
    explanation = `Both quotes verified verbatim in witness answers (${t1Grounding.citation} and ${t2Grounding.citation}).`;
  } else if (rawScore >= 0.85) {
    explanation = `High-confidence witness answer grounding (min ${pct(rawScore)} across T1 and T2).`;
  } else if (rawScore >= 0.55) {
    explanation = `Fuzzy token-window grounding (min ${pct(rawScore)}); minor phrasing drift detected.`;
  } else {
    explanation = `Quote failed verbatim witness-answer verification (min ${pct(rawScore)}).`;
  }

  return {
    minGround,
    factor: {
      key: 'grounding',
      label: 'Verbatim Quote Grounding',
      weight: WEIGHT_GROUNDING,
      rawScore,
      weightedPoints,
      explanation,
      evidenceTags,
    },
  };
}

function computeCommitmentFactor(
  t1Hedging: HedgingAnalysis,
  t2Hedging: HedgingAnalysis,
): ConfidenceFactor {
  const rawScore = round3(
    clamp(0.5 * t1Hedging.commitmentScore + 0.5 * t2Hedging.commitmentScore, 0, 1),
  );
  const weightedPoints = round1(rawScore * WEIGHT_COMMITMENT);

  const evidenceTags: string[] = [
    `T1 commit: ${pct(t1Hedging.commitmentScore)}`,
    `T2 commit: ${pct(t2Hedging.commitmentScore)}`,
  ];

  const totalAbsolutist = t1Hedging.absolutistCount + t2Hedging.absolutistCount;
  const totalHedges = t1Hedging.hedgeCount + t2Hedging.hedgeCount;
  if (totalAbsolutist > 0) {
    evidenceTags.push(`${totalAbsolutist} absolutist`);
  }
  if (totalHedges > 0) {
    evidenceTags.push(`${totalHedges} hedge${totalHedges === 1 ? '' : 's'}`);
  }

  let explanation: string;
  if (totalAbsolutist > 0 && totalHedges === 0) {
    explanation = `Unhedged testimony reinforced by ${totalAbsolutist} absolutist commitment marker${totalAbsolutist === 1 ? '' : 's'} (mean ${pct(rawScore)}).`;
  } else if (totalHedges === 0) {
    explanation = `Direct factual assertions with zero epistemic hedges across both depositions (mean ${pct(rawScore)}).`;
  } else if (totalAbsolutist > 0 && totalHedges > 0) {
    explanation = `Strong absolutist commitment (${totalAbsolutist}) partially offset by ${totalHedges} hedging qualifier${totalHedges === 1 ? '' : 's'} (mean ${pct(rawScore)}).`;
  } else {
    explanation = `Epistemic hedging (${totalHedges} qualifier${totalHedges === 1 ? '' : 's'}) lowers witness certainty to ${pct(rawScore)}.`;
  }

  return {
    key: 'commitment',
    label: 'Epistemic Commitment',
    weight: WEIGHT_COMMITMENT,
    rawScore,
    weightedPoints,
    explanation,
    evidenceTags,
  };
}

function computeMechanismOppositionBaseline(
  candidate: LlmCandidate,
  t1Hedging: HedgingAnalysis,
  t2Hedging: HedgingAnalysis,
  intervalComparison: IntervalComparisonResult,
  polarity: PolarityAnalysis,
  decision: ClassificationDecision,
): number {
  const mechanism = candidate.contradictionMechanism;
  const hasAbsolutist = t1Hedging.absolutistCount + t2Hedging.absolutistCount > 0;

  if (
    decision.finalType === 'FALSE_POSITIVE' ||
    COMPATIBLE_MECHANISMS.has(mechanism) ||
    (intervalComparison.domain !== 'NONE' &&
      intervalComparison.overlaps === true &&
      !polarity.polarityInversion &&
      polarity.matchedAntonymPairs.length === 0)
  ) {
    return intervalComparison.overlaps === true ? 0.15 : 0.2;
  }

  if (decision.finalType === 'DIRECT') {
    if (CRISP_BINARY_MECHANISMS.has(mechanism) && polarity.polarityInversion) {
      return hasAbsolutist ? 0.96 : 0.86;
    }
    if (
      mechanism === 'MUTUALLY_EXCLUSIVE_STATE' &&
      (polarity.matchedAntonymPairs.length > 0 || polarity.polarityInversion)
    ) {
      return hasAbsolutist ? 0.9 : 0.82;
    }
    if (mechanism === 'TEMPORAL_CONFLICT' || mechanism === 'QUANTITATIVE_CONFLICT') {
      return 0.78;
    }
    return 0.72;
  }

  // Verified 1-hop inferential contradiction baseline
  return 0.62;
}

function computeOppositionFactor(
  candidate: LlmCandidate,
  t1Hedging: HedgingAnalysis,
  t2Hedging: HedgingAnalysis,
  intervalComparison: IntervalComparisonResult,
  polarity: PolarityAnalysis,
  decision: ClassificationDecision,
): ConfidenceFactor {
  const intervalOpposition =
    intervalComparison.overlaps === false ? intervalComparison.severityScore : 0;
  const mechanismBaseline = computeMechanismOppositionBaseline(
    candidate,
    t1Hedging,
    t2Hedging,
    intervalComparison,
    polarity,
    decision,
  );

  const rawScore = round3(
    clamp(Math.max(polarity.oppositionScore, intervalOpposition, mechanismBaseline), 0, 1),
  );
  const weightedPoints = round1(rawScore * WEIGHT_OPPOSITION);

  const evidenceTags: string[] = [
    `${polarity.t1Polarity} vs ${polarity.t2Polarity}`,
  ];
  if (polarity.polarityInversion) {
    evidenceTags.push('Polarity Inversion');
  }
  if (polarity.matchedAntonymPairs.length > 0) {
    const first = polarity.matchedAntonymPairs[0];
    evidenceTags.push(`${first.domain}: '${first.term1}' vs '${first.term2}'`);
  }
  if (intervalComparison.overlaps === false) {
    evidenceTags.push(`Disjoint ${intervalComparison.domain} (${pct(intervalOpposition)})`);
  } else if (intervalComparison.overlaps === true && intervalComparison.domain !== 'NONE') {
    evidenceTags.push(`Overlapping ${intervalComparison.domain}`);
  }

  let explanation: string;
  if (decision.finalType === 'FALSE_POSITIVE') {
    explanation = `Minimal logical opposition (${pct(rawScore)}): statements do not establish mutually exclusive factual assertions.`;
  } else if (polarity.polarityInversion && intervalComparison.overlaps === false) {
    explanation = `Combined polarity inversion and disjoint ${intervalComparison.domain.toLowerCase()} conflict confirm strong factual opposition (${pct(rawScore)}).`;
  } else if (polarity.polarityInversion) {
    explanation = `Syntactic polarity inversion (${polarity.t1Polarity} -> ${polarity.t2Polarity}) establishes direct factual opposition (${pct(rawScore)}).`;
  } else if (intervalComparison.overlaps === false) {
    explanation = `Disjoint ${intervalComparison.domain.toLowerCase()} intervals (${intervalComparison.summary}) establish quantitative opposition (${pct(rawScore)}).`;
  } else if (polarity.matchedAntonymPairs.length > 0) {
    const pair = polarity.matchedAntonymPairs[0];
    explanation = `Semantic opposition confirmed in ${pair.domain} domain ('${pair.term1}' vs '${pair.term2}', ${pct(rawScore)}).`;
  } else {
    explanation = `Contextual factual tension assessed via ${candidate.contradictionMechanism} baseline (${pct(rawScore)}).`;
  }

  return {
    key: 'opposition',
    label: 'Logical & Semantic Opposition',
    weight: WEIGHT_OPPOSITION,
    rawScore,
    weightedPoints,
    explanation,
    evidenceTags,
  };
}

function computeScopeFactor(
  t1Hedging: HedgingAnalysis,
  polarity: PolarityAnalysis,
  scopeAlignment: ScopeAlignmentAnalysis,
  decision: ClassificationDecision,
): ConfidenceFactor {
  let effectiveScope = scopeAlignment.scopeScore;
  const shiftDetail = scopeAlignment.scopeShiftDetail?.toLowerCase() ?? '';
  const isRoleShift = shiftDetail.includes('role/capacity');

  // For verified DIRECT contradictions where T1 volunteered an unshifted absolutist
  // denial anchored to the same named entity (e.g., "never heard of him" vs "knew of him"),
  // a nominal question-modality phrasing difference does not weaken topic alignment.
  const isAbsolutistSubsumedDirect =
    decision.finalType === 'DIRECT' &&
    scopeAlignment.scopeShiftDetected &&
    !isRoleShift &&
    t1Hedging.absolutistCount > 0 &&
    scopeAlignment.sharedEntities.length > 0;

  if (isAbsolutistSubsumedDirect) {
    const entityAnchorFloor = Math.min(
      0.95,
      0.72 + 0.15 * Math.min(2, scopeAlignment.sharedEntities.length),
    );
    effectiveScope = Math.max(effectiveScope, entityAnchorFloor);
  } else if (decision.finalType === 'DIRECT' && !scopeAlignment.scopeShiftDetected) {
    // Contradictory answers naturally use divergent nouns ("at home" vs "groceries",
    // "vitals textbook" vs "blood pressure dropped"); preserve aligned question/antonym scope.
    const verifiedDirectFloor = Math.min(
      0.92,
      Math.max(
        scopeAlignment.questionScopeMatch * 0.92,
        polarity.matchedAntonymPairs.length > 0 ? 0.78 : 0.65,
      ),
    );
    effectiveScope = Math.max(effectiveScope, verifiedDirectFloor);
  }

  const rawScore = round3(clamp(effectiveScope, 0, 1));
  const weightedPoints = round1(rawScore * WEIGHT_SCOPE);

  const evidenceTags: string[] = [
    `Topic overlap: ${pct(scopeAlignment.entityTopicOverlap)}`,
    `Q-scope: ${pct(scopeAlignment.questionScopeMatch)}`,
  ];
  if (scopeAlignment.sharedEntities.length > 0) {
    evidenceTags.push(`Shared: ${scopeAlignment.sharedEntities.slice(0, 2).join(', ')}`);
  }
  if (scopeAlignment.scopeShiftDetected && !isAbsolutistSubsumedDirect) {
    evidenceTags.push('Scope Shift Detected');
  } else if (isAbsolutistSubsumedDirect) {
    evidenceTags.push('Absolutist Scope Subsumption');
  }

  let explanation: string;
  if (isAbsolutistSubsumedDirect) {
    explanation = `Shared subject anchor (${scopeAlignment.sharedEntities[0]}) with an absolutist T1 denial that directly subsumes T2's scope (${pct(rawScore)}).`;
  } else if (scopeAlignment.scopeShiftDetected) {
    explanation = `${scopeAlignment.scopeShiftDetail ?? 'Question scope shift detected'} reduces alignment to ${pct(rawScore)}.`;
  } else if (rawScore >= 0.75) {
    explanation = `Strong subject and question-scope alignment across both exchanges (${pct(rawScore)}).`;
  } else {
    explanation = `Moderate lexical/topic alignment between the two exchanges (${pct(rawScore)}).`;
  }

  return {
    key: 'scope',
    label: 'Entity & Question-Scope Alignment',
    weight: WEIGHT_SCOPE,
    rawScore,
    weightedPoints,
    explanation,
    evidenceTags,
  };
}

function computeDirectnessFactor(
  candidate: LlmCandidate,
  t1Hedging: HedgingAnalysis,
  t2Hedging: HedgingAnalysis,
  scopeAlignment: ScopeAlignmentAnalysis,
  decision: ClassificationDecision,
): ConfidenceFactor {
  const bridgeText = candidate.inferenceChain.bridgingAssumption?.trim() ?? '';
  const hasBridge = bridgeText.length > 0;
  const totalHedges = t1Hedging.hedgeCount + t2Hedging.hedgeCount;

  let rawScore: number;
  let hopLabel: string;
  let explanation: string;

  if (decision.finalType === 'DIRECT' && !hasBridge) {
    rawScore = 1.0;
    hopLabel = '0 bridging hops (Direct)';
    explanation = 'Zero inferential hops required: the conflict is self-contained on the face of the two quotes.';
  } else if (decision.finalType === 'FALSE_POSITIVE') {
    rawScore = 0.4;
    hopLabel = 'Non-contradictory / Suppressed';
    explanation = 'Suppressed candidate does not establish a direct or valid inferential contradiction chain.';
  } else {
    // Distinguish crisp 1-hop inference vs weaker multi-factor / heavily hedged implicit inference
    const isWeakMultiHop =
      candidate.contradictionMechanism === 'IMPLICIT_INFERENCE' &&
      scopeAlignment.scopeShiftDetected &&
      totalHedges >= 2;

    if (isWeakMultiHop) {
      rawScore = 0.4;
      hopLabel = '2+ inferential hops (Weak)';
      explanation =
        'Relies on an implicit inference compounded by both a question-scope shift and witness hedging.';
    } else {
      rawScore = 0.65;
      hopLabel = '1 bridging hop (Inferential)';
      explanation = hasBridge
        ? 'Requires a single explicit bridging premise to link Transcript 1 and Transcript 2 into conflict.'
        : 'Classified as a single-step inferential contradiction under deterministic verification rules.';
    }
  }

  const weightedPoints = round1(rawScore * WEIGHT_DIRECTNESS);

  return {
    key: 'directness',
    label: 'Inferential Directness',
    weight: WEIGHT_DIRECTNESS,
    rawScore,
    weightedPoints,
    explanation,
    evidenceTags: [hopLabel, `Gate: ${decision.ruleId}`],
  };
}

function computePrecisionFactor(
  candidate: LlmCandidate,
  intervalComparison: IntervalComparisonResult,
  polarity: PolarityAnalysis,
): ConfidenceFactor {
  let rawScore: number;
  let explanation: string;
  const evidenceTags: string[] = [];

  if (intervalComparison.domain !== 'NONE') {
    evidenceTags.push(`Domain: ${intervalComparison.domain}`);
    if (intervalComparison.overlaps === true) {
      // Simultaneous-time spatial/alibi impossibility (e.g., 2:00-4:30 PM Suite B vs 3:15 PM Nurses' Station)
      // uses exact overlapping timestamps as proof of physical impossibility rather than harmless variance.
      if (polarity.polarityInversion || polarity.matchedAntonymPairs.length > 0) {
        rawScore = 0.85;
        evidenceTags.push('Simultaneous Window Clash');
        explanation = `Overlapping ${intervalComparison.domain.toLowerCase()} window coincides with mutually exclusive factual assertions (${pct(rawScore)}).`;
      } else {
        rawScore = 0.0;
        evidenceTags.push('Tolerance Overlap');
        explanation = `Zero precision conflict: ${intervalComparison.summary}.`;
      }
    } else {
      rawScore = round3(clamp(Math.max(0.45, intervalComparison.severityScore), 0, 1));
      evidenceTags.push(`Gap: ${intervalComparison.gapValue} ${intervalComparison.unit}`.trim());
      explanation = `Disjoint ${intervalComparison.domain.toLowerCase()} measurements (${intervalComparison.summary}) yield ${pct(rawScore)} precision severity.`;
    }
  } else if (CRISP_BINARY_MECHANISMS.has(candidate.contradictionMechanism)) {
    rawScore = 0.9;
    evidenceTags.push('Crisp Binary Fact');
    explanation = `Discrete binary factual claim (${candidate.contradictionMechanism}) with high falsifiability (${pct(rawScore)}).`;
  } else {
    rawScore = 0.75;
    evidenceTags.push('General Factual Claim');
    explanation = `Qualitative factual statement evaluated at standard ${pct(rawScore)} factual precision baseline.`;
  }

  const weightedPoints = round1(rawScore * WEIGHT_PRECISION);

  return {
    key: 'precision',
    label: 'Factual & Quantitative Precision',
    weight: WEIGHT_PRECISION,
    rawScore,
    weightedPoints,
    explanation,
    evidenceTags,
  };
}

// ============================================================================
// IMPEACHMENT STRENGTH CLASSIFIER
// ============================================================================

function computeImpeachmentAssessment(
  finalScore: number,
  decision: ClassificationDecision,
  t1Hedging: HedgingAnalysis,
  t2Hedging: HedgingAnalysis,
  intervalComparison: IntervalComparisonResult,
  scopeAlignment: ScopeAlignmentAnalysis,
): { strength: ImpeachmentStrength; rationale: string } {
  if (decision.finalType === 'FALSE_POSITIVE') {
    return {
      strength: 'LOW',
      rationale: `Do not impeach: suppressed by ${decision.ruleId} (${decision.suppressionCategory ?? 'non-contradictory testimony'}).`,
    };
  }

  const absolutistCount = t1Hedging.absolutistCount + t2Hedging.absolutistCount;
  const hedgeCount = t1Hedging.hedgeCount + t2Hedging.hedgeCount;

  if (
    (decision.finalType === 'DIRECT' && finalScore >= 82) ||
    (decision.finalType === 'INFERENTIAL' &&
      finalScore >= 80 &&
      (absolutistCount > 0 || intervalComparison.severityScore >= 0.85))
  ) {
    const basis =
      decision.finalType === 'DIRECT'
        ? absolutistCount > 0
          ? 'direct absolutist breach with verbatim grounding'
          : 'verified direct factual contradiction with high precision'
        : 'high-confidence inferential conflict anchored by strong commitment or quantitative divergence';
    return {
      strength: 'HIGH',
      rationale: `Trial-ready FRE 613(b) impeachment (${finalScore}%): ${basis}.`,
    };
  }

  if (finalScore >= 62) {
    const caveats: string[] = [];
    if (scopeAlignment.scopeShiftDetected) {
      caveats.push('question-scope shift');
    }
    if (hedgeCount > 0) {
      caveats.push('witness hedging');
    }
    if (decision.finalType === 'INFERENTIAL') {
      caveats.push('bridging premise');
    }
    const caveatText =
      caveats.length > 0
        ? `establish foundation carefully to address ${caveats.join(' and ')}`
        : 'pair with corroborating exhibits before confrontation';
    return {
      strength: 'MEDIUM',
      rationale: `Usable impeachment lead (${finalScore}%): ${caveatText}.`,
    };
  }

  return {
    strength: 'LOW',
    rationale: `Weak standalone impeachment value (${finalScore}%): heavy hedging, scope divergence, or weak verification signals require independent corroboration.`,
  };
}

// ============================================================================
// PUBLIC 6-FACTOR CONFIDENCE CALCULATOR
// ============================================================================

/**
 * Computes a 100% deterministic, mathematically transparent 6-factor confidence
 * breakdown (`baseScore = sum(weightedPoints)`) followed by explicit auditable
 * guardrails clamped strictly to `[5, 98]` (never 100%).
 */
export function computeConfidence(params: ConfidenceParams): ConfidenceBreakdownResult {
  const {
    candidate,
    t1Grounding,
    t2Grounding,
    t1Hedging,
    t2Hedging,
    intervalComparison,
    polarity,
    scopeAlignment,
    decision,
    defenseRebuttal = null,
    isLiveDefenseRebuttal = false,
  } = params;

  const { factor: groundingFactor, minGround } = computeGroundingFactor(t1Grounding, t2Grounding);
  const commitmentFactor = computeCommitmentFactor(t1Hedging, t2Hedging);
  const oppositionFactor = computeOppositionFactor(
    candidate,
    t1Hedging,
    t2Hedging,
    intervalComparison,
    polarity,
    decision,
  );
  const scopeFactor = computeScopeFactor(t1Hedging, polarity, scopeAlignment, decision);
  const directnessFactor = computeDirectnessFactor(
    candidate,
    t1Hedging,
    t2Hedging,
    scopeAlignment,
    decision,
  );
  const precisionFactor = computePrecisionFactor(candidate, intervalComparison, polarity);

  const factors: ConfidenceFactor[] = [
    groundingFactor,
    commitmentFactor,
    oppositionFactor,
    scopeFactor,
    directnessFactor,
    precisionFactor,
  ];

  const baseScore = round1(factors.reduce((sum, factor) => sum + factor.weightedPoints, 0));
  let currentScore = baseScore;
  const guardrailsApplied: ConfidenceGuardrail[] = [];

  // 1. FP_CAP: Suppressed false positives are capped cleanly to [5, 25]
  if (decision.finalType === 'FALSE_POSITIVE') {
    const cappedFp = clamp(Math.round(currentScore * 0.26), 5, 25);
    guardrailsApplied.push({
      id: 'FP_CAP',
      label: 'False-Positive Suppression Cap',
      beforeScore: round1(currentScore),
      afterScore: cappedFp,
      reason: `Suppressed by ${decision.ruleId} (${decision.suppressionCategory ?? 'False Positive'}); scaled into 5–25% non-impeachable band.`,
    });
    currentScore = cappedFp;
  }

  // 2. UNGROUNDED_CAP: Weakly grounded quotes cannot exceed 35%
  if (minGround < 0.6 && currentScore > 35) {
    guardrailsApplied.push({
      id: 'UNGROUNDED_CAP',
      label: 'Quote Grounding Safety Cap',
      beforeScore: round1(currentScore),
      afterScore: 35,
      reason: `Minimum verbatim grounding score (${pct(minGround)}) fell below 60% reliability threshold.`,
    });
    currentScore = 35;
  }

  // 3. INFERENTIAL_CEILING: Inferential conflicts never exceed 88%
  if (decision.finalType === 'INFERENTIAL' && currentScore > 88) {
    guardrailsApplied.push({
      id: 'INFERENTIAL_CEILING',
      label: 'Inferential Epistemic Ceiling',
      beforeScore: round1(currentScore),
      afterScore: 88,
      reason: 'Inferential findings require a bridging premise and are deterministically capped at 88%.',
    });
    currentScore = 88;
  }

  // 4. DEFENSE_RECONCILABLE_DAMPENER: Live Defense Reconciler stress-test adjustment (-6 pts)
  if (
    isLiveDefenseRebuttal &&
    defenseRebuttal !== null &&
    defenseRebuttal.reconcilable === true &&
    decision.finalType === 'INFERENTIAL'
  ) {
    const afterDampen = Math.max(5, round1(currentScore - 6));
    guardrailsApplied.push({
      id: 'DEFENSE_RECONCILABLE_DAMPENER',
      label: 'Defense Reconciler Stress-Test Dampener',
      beforeScore: round1(currentScore),
      afterScore: afterDampen,
      reason: `Live Defense Reconciler identified a plausible reconciliation (${defenseRebuttal.reconciliationBasis}); applied transparent -6 pt adjustment.`,
    });
    currentScore = afterDampen;
  }

  // 5. EPISTEMIC_CEILING: Strictly integer [5, 98] (never 100%)
  const roundedScore = Math.round(currentScore);
  const finalScore = clamp(roundedScore, 5, 98);
  if (roundedScore > 98 || roundedScore < 5) {
    guardrailsApplied.push({
      id: 'EPISTEMIC_CEILING',
      label: 'Global Epistemic Bounds [5–98%]',
      beforeScore: round1(currentScore),
      afterScore: finalScore,
      reason:
        roundedScore > 98
          ? 'Global epistemic ceiling prevents 100% certainty claims on legal testimony.'
          : 'Global epistemic floor prevents sub-5% zeroing on evaluated findings.',
    });
  }

  const { strength: impeachmentStrength, rationale: impeachmentRationale } =
    computeImpeachmentAssessment(
      finalScore,
      decision,
      t1Hedging,
      t2Hedging,
      intervalComparison,
      scopeAlignment,
    );

  return {
    baseScore,
    finalScore,
    guardrailsApplied,
    factors,
    impeachmentStrength,
    impeachmentRationale,
  };
}
