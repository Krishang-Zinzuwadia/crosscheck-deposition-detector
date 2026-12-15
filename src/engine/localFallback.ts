import { analyzeHedging } from './hedging';
import { analyzePolarity } from './polarity';
import { analyzeScopeAlignment } from './scopeAlignment';
import { compareTemporalNumeric } from './temporalNumeric';
import {
  LlmCandidateSchema,
  type ContradictionMechanism,
  type ContradictionType,
  type IntervalComparisonResult,
  type LlmCandidate,
  type ParsedTranscript,
  type PolarityAnalysis,
  type ScopeAlignmentAnalysis,
  type TranscriptTurn,
} from './types';

// ============================================================================
// TOKENIZATION & TURN ALIGNMENT HELPERS
// ============================================================================

const ALIGNMENT_STOPWORDS = new Set<string>([
  'the',
  'and',
  'for',
  'are',
  'but',
  'not',
  'you',
  'your',
  'all',
  'any',
  'can',
  'had',
  'her',
  'was',
  'were',
  'one',
  'our',
  'out',
  'get',
  'has',
  'him',
  'his',
  'how',
  'its',
  'may',
  'now',
  'off',
  'way',
  'who',
  'did',
  'let',
  'put',
  'say',
  'she',
  'too',
  'use',
  'that',
  'this',
  'with',
  'have',
  'from',
  'they',
  'will',
  'what',
  'when',
  'where',
  'which',
  'there',
  'their',
  'about',
  'would',
  'could',
  'should',
  'been',
  'being',
  'into',
  'then',
  'than',
  'them',
  'some',
  'very',
  'just',
  'like',
  'only',
  'also',
  'more',
  'most',
  'much',
  'many',
  'here',
  'well',
  'okay',
  'yeah',
  'yes',
  'no',
  'really',
  'think',
  'pretty',
  'sure',
  'kind',
  'sort',
  'thing',
  'things',
  'ever',
  'never',
  'even',
  'still',
  'does',
  'doing',
  'done',
  'said',
  'tell',
  'told',
  'ask',
  'asked',
  'again',
  'walk',
  'through',
  'please',
  'mean',
  'actually',
  'maybe',
  'around',
  'roughly',
  'approximately',
  'sir',
  'maam',
  'doctor',
]);

/**
 * Normalizes semantically close legal deposition terms to a shared concept key
 * so questions phrased slightly differently across depositions still align.
 */
const CONCEPT_NORMALIZATION: Record<string, string> = {
  night: 'evening',
  evening: 'evening',
  tonight: 'evening',
  sleep: 'sleep',
  asleep: 'sleep',
  sleeping: 'sleep',
  bed: 'sleep',
  bedtime: 'sleep',
  midnight: 'sleep',
  speak: 'contact',
  spoke: 'contact',
  talk: 'contact',
  talked: 'contact',
  anyone: 'contact',
  alone: 'contact',
  neighbor: 'contact',
  communicated: 'contact',
  contact: 'contact',
  met: 'meet',
  meet: 'meet',
  meeting: 'meet',
  know: 'know',
  knew: 'know',
  heard: 'know',
  familiar: 'know',
  signed: 'sign',
  sign: 'sign',
  execute: 'sign',
  executed: 'sign',
  authorize: 'authorize',
  authorized: 'authorize',
  authorization: 'authorize',
  approved: 'approve',
  approve: 'approve',
  nda: 'confidential',
  disclosure: 'confidential',
  confidentiality: 'confidential',
  vitals: 'vital',
  vital: 'vital',
  pressure: 'vital',
  complications: 'vital',
  anesthesia: 'vital',
  surgery: 'procedure',
  procedure: 'procedure',
  operating: 'procedure',
  antibiotics: 'medication',
  amoxicillin: 'medication',
  prescription: 'medication',
  medication: 'medication',
  prescribed: 'medication',
  payment: 'payment',
  paid: 'payment',
  wired: 'payment',
  wire: 'payment',
  invoice: 'payment',
  reimburse: 'payment',
  fee: 'payment',
  charge: 'payment',
  receipt: 'payment',
  courier: 'courier',
  arrived: 'arrival',
  arrive: 'arrival',
  arrival: 'arrival',
  reach: 'arrival',
  entered: 'entry',
  enter: 'entry',
  leave: 'departure',
  left: 'departure',
  groceries: 'grocery',
  grocery: 'grocery',
  emails: 'email',
  email: 'email',
  correspondence: 'email',
  protocols: 'protocol',
  protocol: 'protocol',
  dosing: 'protocol',
  warehouse: 'location',
  area: 'location',
  drove: 'location',
  driven: 'location',
  visited: 'location',
  allergic: 'allergy',
  allergy: 'allergy',
  reaction: 'allergy',
  epinephrine: 'allergy',
  rash: 'allergy',
  trailer: 'trailer',
  inspection: 'inspection',
  badge: 'badge',
  manifest: 'manifest',
  lading: 'manifest',
};

function tokenizeConcepts(text: string): Set<string> {
  const normalized = text.replace(/[’‘`]/g, "'").toLowerCase();
  const tokens = normalized.match(/[a-z][a-z0-9'-]{1,}/g) ?? [];
  const concepts = new Set<string>();

  for (const raw of tokens) {
    const cleaned = raw.replace(/^['-]+|['-]+$/g, '').replace(/'s$/, '');
    if (cleaned.length < 3 || ALIGNMENT_STOPWORDS.has(cleaned)) {
      continue;
    }
    const mapped = CONCEPT_NORMALIZATION[cleaned];
    if (mapped) {
      concepts.add(mapped);
    } else if (cleaned.length >= 5 && cleaned.endsWith('s') && !cleaned.endsWith('ss')) {
      concepts.add(cleaned.slice(0, -1));
    } else {
      concepts.add(cleaned);
    }
  }

  return concepts;
}

function extractProperTokens(text: string): Set<string> {
  const matches = text.match(/\b[A-Z][a-zA-Z0-9'-]{2,}\b/g) ?? [];
  const proper = new Set<string>();
  const skip = new Set([
    'the',
    'and',
    'did',
    'were',
    'was',
    'what',
    'when',
    'where',
    'who',
    'how',
    'have',
    'had',
    'yes',
    'well',
    'around',
    'maybe',
    'none',
    'now',
    'let',
    'our',
    'your',
    'his',
    'her',
    'their',
    'walk',
    'looking',
    'according',
    'counsel',
    'please',
    'doctor',
    'honestly',
  ]);

  for (const m of matches) {
    const lower = m.toLowerCase();
    if (!skip.has(lower)) {
      proper.add(lower);
    }
  }
  return proper;
}

function computeOverlapScore(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const item of a) {
    if (b.has(item)) {
      shared += 1;
    }
  }
  if (shared === 0) {
    return 0;
  }
  const union = a.size + b.size - shared;
  const minSize = Math.min(a.size, b.size);
  return 0.55 * (shared / minSize) + 0.45 * (shared / union);
}

interface TurnAlignmentScore {
  t1Turn: TranscriptTurn;
  t2Turn: TranscriptTurn;
  alignmentScore: number;
  polarity: PolarityAnalysis;
  intervalComparison: IntervalComparisonResult;
  scopeAlignment: ScopeAlignmentAnalysis;
  signalStrength: number;
}

function scoreTurnPair(t1Turn: TranscriptTurn, t2Turn: TranscriptTurn): TurnAlignmentScore | null {
  const a1 = t1Turn.answer.trim();
  const a2 = t2Turn.answer.trim();
  if (a1.length === 0 || a2.length === 0) {
    return null;
  }

  const q1 = t1Turn.question.trim();
  const q2 = t2Turn.question.trim();

  const full1 = `${q1} ${a1}`.trim();
  const full2 = `${q2} ${a2}`.trim();

  const fullConcepts1 = tokenizeConcepts(full1);
  const fullConcepts2 = tokenizeConcepts(full2);
  const fullOverlap = computeOverlapScore(fullConcepts1, fullConcepts2);

  const qOverlap =
    q1.length > 0 && q2.length > 0
      ? computeOverlapScore(tokenizeConcepts(q1), tokenizeConcepts(q2))
      : fullOverlap;

  const proper1 = extractProperTokens(full1);
  const proper2 = extractProperTokens(full2);
  let sharedProperCount = 0;
  for (const p of proper1) {
    if (proper2.has(p)) {
      sharedProperCount += 1;
    }
  }

  const alignmentScore = Math.min(
    1,
    0.55 * qOverlap + 0.45 * fullOverlap + Math.min(0.25, sharedProperCount * 0.14),
  );

  if (alignmentScore < 0.18) {
    return null;
  }

  const polarity = analyzePolarity(a1, a2);
  const intervalComparison = compareTemporalNumeric(a1, a2, q1 || null, q2 || null);
  const scopeAlignment = analyzeScopeAlignment(q1 || null, a1, q2 || null, a2);

  const hasPolarityFlip = polarity.polarityInversion;
  const hasMixedAbsolutistFlip =
    !hasPolarityFlip &&
    alignmentScore >= 0.45 &&
    ((polarity.t1Polarity === 'NEGATIVE' && polarity.t2Polarity === 'MIXED') ||
      (polarity.t2Polarity === 'NEGATIVE' && polarity.t1Polarity === 'MIXED')) &&
    (analyzeHedging(a1).absolutistCount > 0 || analyzeHedging(a2).absolutistCount > 0);
  const hasAntonymClash = polarity.matchedAntonymPairs.length > 0;
  const hasDisjointInterval = intervalComparison.overlaps === false;
  const hasApproxVariance =
    intervalComparison.domain !== 'NONE' &&
    intervalComparison.overlaps === true &&
    intervalComparison.midpointDelta > 0;

  if (
    !hasPolarityFlip &&
    !hasMixedAbsolutistFlip &&
    !hasAntonymClash &&
    !hasDisjointInterval &&
    !hasApproxVariance
  ) {
    return null;
  }

  // Require stronger topical alignment for weak/overlapping variances to prevent cross-turn noise
  if (
    hasApproxVariance &&
    !hasPolarityFlip &&
    !hasMixedAbsolutistFlip &&
    !hasAntonymClash &&
    alignmentScore < 0.32
  ) {
    return null;
  }

  const signalStrength =
    alignmentScore * 0.65 +
    (hasPolarityFlip ? 0.25 : hasMixedAbsolutistFlip ? 0.2 : 0) +
    (hasAntonymClash ? 0.18 : 0) +
    (hasDisjointInterval ? 0.25 * Math.max(0.5, intervalComparison.severityScore) : 0) +
    (hasApproxVariance ? 0.05 : 0);

  return {
    t1Turn,
    t2Turn,
    alignmentScore,
    polarity,
    intervalComparison,
    scopeAlignment,
    signalStrength,
  };
}

// ============================================================================
// CANDIDATE CONSTRUCTION
// ============================================================================

function inferMechanismAndType(match: TurnAlignmentScore): {
  candidateType: ContradictionType;
  mechanism: ContradictionMechanism;
  bridgingAssumption: string | null;
} {
  const { polarity, intervalComparison, scopeAlignment, t1Turn, t2Turn } = match;
  const h1 = analyzeHedging(t1Turn.answer);
  const h2 = analyzeHedging(t2Turn.answer);

  // 1. Overlapping numeric/temporal variance (surface for Stage 3 FP audit)
  if (
    intervalComparison.domain !== 'NONE' &&
    intervalComparison.overlaps === true &&
    !polarity.polarityInversion &&
    polarity.matchedAntonymPairs.length === 0
  ) {
    return {
      candidateType: 'FALSE_POSITIVE',
      mechanism: 'APPROXIMATE_VARIANCE',
      bridgingAssumption: `Both answers reference comparable ${intervalComparison.domain.toLowerCase()} figures within tolerance (${intervalComparison.summary}).`,
    };
  }

  // 2. Scope shift equivocation (only modality shifts with an absolutist knowledge denial remain DIRECT)
  const shiftDetailLower = scopeAlignment.scopeShiftDetail?.toLowerCase() ?? '';
  const isAbsolutistModalitySubsumption =
    shiftDetailLower.includes('modality') &&
    h1.absolutistCount > 0 &&
    polarity.polarityInversion;

  if (scopeAlignment.scopeShiftDetected && !isAbsolutistModalitySubsumption) {
    return {
      candidateType: 'INFERENTIAL',
      mechanism: 'SCOPE_SHIFT_EQUIVOCATION',
      bridgingAssumption: `The two exchanges involve a scope shift (${scopeAlignment.scopeShiftDetail ?? 'different question scopes'}), requiring contextual comparison to evaluate inconsistency.`,
    };
  }

  // 3. Disjoint temporal / numeric conflict
  if (intervalComparison.overlaps === false) {
    if (intervalComparison.domain === 'TIME' && !polarity.polarityInversion) {
      const hedged =
        h1.hedgeCount > 0 ||
        h2.hedgeCount > 0 ||
        intervalComparison.t1Parsed?.isHedged === true ||
        intervalComparison.t2Parsed?.isHedged === true;
      return {
        candidateType: hedged ? 'INFERENTIAL' : 'DIRECT',
        mechanism: 'TEMPORAL_CONFLICT',
        bridgingAssumption: hedged
          ? `Both statements provide estimated clock times separated by a disjoint gap (${intervalComparison.summary}).`
          : null,
      };
    }

    if (intervalComparison.domain === 'DATE_ORDER') {
      return {
        candidateType: 'DIRECT',
        mechanism: 'TEMPORAL_CONFLICT',
        bridgingAssumption: null,
      };
    }

    return {
      candidateType: 'DIRECT',
      mechanism: 'QUANTITATIVE_CONFLICT',
      bridgingAssumption: null,
    };
  }

  // 4. Simultaneous-time spatial/state clash (overlapping window + antonym clash)
  if (
    intervalComparison.domain === 'TIME' &&
    intervalComparison.overlaps === true &&
    (polarity.polarityInversion || polarity.matchedAntonymPairs.length > 0)
  ) {
    return {
      candidateType: 'INFERENTIAL',
      mechanism: 'IMPLICIT_INFERENCE',
      bridgingAssumption:
        'Overlapping time windows combined with mutually exclusive physical states/locations cannot simultaneously be true.',
    };
  }

  // 5. Knowledge/Ignorance reversal
  if (
    polarity.polarityInversion &&
    polarity.matchedAntonymPairs.some((p) => p.domain === 'Knowledge/Ignorance')
  ) {
    return {
      candidateType: 'DIRECT',
      mechanism: 'KNOWLEDGE_REVERSAL',
      bridgingAssumption: null,
    };
  }

  // 6. Polarity inversion -> Explicit negation
  if (polarity.polarityInversion) {
    return {
      candidateType: 'DIRECT',
      mechanism: 'EXPLICIT_NEGATION',
      bridgingAssumption: null,
    };
  }

  // 7. Antonym clash without syntactic polarity flip
  if (polarity.matchedAntonymPairs.length > 0) {
    const primaryDomain = polarity.matchedAntonymPairs[0].domain;
    if (primaryDomain === 'Spatial/Alibi' || primaryDomain === 'Action/Authorization') {
      return {
        candidateType: 'DIRECT',
        mechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        bridgingAssumption: null,
      };
    }
    return {
      candidateType: 'INFERENTIAL',
      mechanism: 'IMPLICIT_INFERENCE',
      bridgingAssumption: `Statements invoke opposing concepts in the ${primaryDomain} domain (${polarity.matchedAntonymPairs[0].term1} vs. ${polarity.matchedAntonymPairs[0].term2}).`,
    };
  }

  return {
    candidateType: 'INFERENTIAL',
    mechanism: 'IMPLICIT_INFERENCE',
    bridgingAssumption: 'Statements present contextual tension across the two depositions.',
  };
}

function buildTopicAndEntity(match: TurnAlignmentScore): { topic: string; subjectEntity: string } {
  const { scopeAlignment, polarity, intervalComparison, t1Turn } = match;

  const topEntities = scopeAlignment.sharedEntities.slice(0, 2);
  const subjectEntity =
    topEntities.length > 0
      ? topEntities.join(' / ')
      : intervalComparison.domain !== 'NONE'
        ? `${intervalComparison.domain.toLowerCase()} testimony`
        : polarity.matchedAntonymPairs[0]?.domain ?? `Turn ${t1Turn.index + 1} subject`;

  let topicPrefix = 'Testimony Discrepancy';
  if (intervalComparison.domain !== 'NONE') {
    const domainLabels: Record<string, string> = {
      TIME: 'Timeline Discrepancy',
      DURATION: 'Duration Comparison',
      CURRENCY: 'Financial Amount Discrepancy',
      COUNT: 'Quantity Comparison',
      PERCENTAGE: 'Percentage Discrepancy',
      DATE_ORDER: 'Chronology Conflict',
    };
    topicPrefix = domainLabels[intervalComparison.domain] ?? 'Quantitative Discrepancy';
  } else if (polarity.matchedAntonymPairs.length > 0) {
    topicPrefix = `${polarity.matchedAntonymPairs[0].domain} Conflict`;
  } else if (polarity.polarityInversion) {
    topicPrefix = 'Direct Polarity Reversal';
  }

  const topic =
    topEntities.length > 0 ? `${topicPrefix}: ${topEntities[0]}` : `${topicPrefix} (${t1Turn.citation})`;

  return { topic, subjectEntity };
}

function truncateQuote(text: string, maxLen = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

// ============================================================================
// PUBLIC LOCAL HEURISTIC EXTRACTOR
// ============================================================================

/**
 * Deterministic zero-API-key fallback extractor that aligns turns across two
 * parsed transcripts by entity/concept overlap and detects polarity inversions,
 * legal antonym clashes, and temporal/numeric discrepancies.
 *
 * All returned candidates strictly satisfy `LlmCandidateSchema` (zero confidence fields).
 */
export function extractLocalHeuristicCandidates(
  t1: ParsedTranscript,
  t2: ParsedTranscript,
): LlmCandidate[] {
  if (t1.turns.length === 0 || t2.turns.length === 0) {
    return [];
  }

  // Score all (t1Turn, t2Turn) pairs
  const scoredPairs: TurnAlignmentScore[] = [];
  for (const t1Turn of t1.turns) {
    for (const t2Turn of t2.turns) {
      const scored = scoreTurnPair(t1Turn, t2Turn);
      if (scored !== null) {
        scoredPairs.push(scored);
      }
    }
  }

  if (scoredPairs.length === 0) {
    return [];
  }

  // Greedily select best turn-pair alignments (prioritizing topical alignment so same-topic turns match cleanly)
  scoredPairs.sort((a, b) => {
    const alignDiff = b.alignmentScore - a.alignmentScore;
    if (Math.abs(alignDiff) > 0.08) {
      return alignDiff;
    }
    return b.signalStrength - a.signalStrength;
  });

  const usedT1 = new Set<string>();
  const usedT2 = new Set<string>();
  const selected: TurnAlignmentScore[] = [];
  const MAX_LOCAL_CANDIDATES = 12;

  for (const pair of scoredPairs) {
    if (selected.length >= MAX_LOCAL_CANDIDATES) {
      break;
    }
    if (usedT1.has(pair.t1Turn.turnId) || usedT2.has(pair.t2Turn.turnId)) {
      continue;
    }
    usedT1.add(pair.t1Turn.turnId);
    usedT2.add(pair.t2Turn.turnId);
    selected.push(pair);
  }

  const witnessLabel = t1.metadata.witnessName ?? t2.metadata.witnessName ?? 'the witness';
  const date1Label = t1.metadata.depositionDate ?? 'Transcript 1';
  const date2Label = t2.metadata.depositionDate ?? 'Transcript 2';

  const candidates: LlmCandidate[] = [];

  for (let i = 0; i < selected.length; i += 1) {
    const match = selected[i];
    const { candidateType, mechanism, bridgingAssumption } = inferMechanismAndType(match);
    const { topic, subjectEntity } = buildTopicAndEntity(match);

    const t1Snippet = truncateQuote(match.t1Turn.answer);
    const t2Snippet = truncateQuote(match.t2Turn.answer);

    let conflictConclusion: string;
    if (match.intervalComparison.domain !== 'NONE') {
      conflictConclusion = `Deterministic interval analysis (${match.intervalComparison.domain}): ${match.intervalComparison.summary}.`;
    } else if (match.polarity.polarityInversion) {
      conflictConclusion = `Testimony shifts from ${match.polarity.t1Polarity} polarity in Transcript 1 to ${match.polarity.t2Polarity} polarity in Transcript 2 on ${subjectEntity}.`;
    } else if (match.polarity.matchedAntonymPairs.length > 0) {
      const pair = match.polarity.matchedAntonymPairs[0];
      conflictConclusion = `Statements contain opposing ${pair.domain} assertions ('${pair.term1}' vs. '${pair.term2}').`;
    } else {
      conflictConclusion = `Testimony diverges materially between ${date1Label} and ${date2Label} regarding ${subjectEntity}.`;
    }

    const legalSignificance =
      candidateType === 'FALSE_POSITIVE'
        ? `Borderline variance surfaced by local heuristic extractor for deterministic tolerance verification (${match.intervalComparison.summary}).`
        : `Identified via local deterministic turn alignment (${match.t1Turn.citation} vs. ${match.t2Turn.citation}) as a ${candidateType.toLowerCase()} discrepancy affecting witness credibility on ${subjectEntity}.`;

    const rawCandidate: LlmCandidate = {
      id: `local-${i + 1}`,
      topic,
      t1TurnId: match.t1Turn.turnId,
      t2TurnId: match.t2Turn.turnId,
      t1Quote: match.t1Turn.answer.trim(),
      t2Quote: match.t2Turn.answer.trim(),
      t1ContextQuestion: match.t1Turn.question.trim() || null,
      t2ContextQuestion: match.t2Turn.question.trim() || null,
      candidateType,
      contradictionMechanism: mechanism,
      inferenceChain: {
        premise1: `In ${date1Label} (${match.t1Turn.citation}), ${witnessLabel} testified: "${t1Snippet}"`,
        premise2: `In ${date2Label} (${match.t2Turn.citation}), ${witnessLabel} testified: "${t2Snippet}"`,
        bridgingAssumption,
        conflictConclusion,
      },
      subjectEntity,
      legalSignificance,
      impeachmentScript: {
        commit: `You testified in ${date2Label} (${match.t2Turn.citation}): "${t2Snippet}" — is that your testimony today?`,
        credit: `You remember testifying under oath in ${date1Label} (${match.t1Turn.citation}) with a court reporter taking down your exact words?`,
        confront: `At that earlier deposition, didn't you swear under oath: "${t1Snippet}"?`,
      },
    };

    // Strict schema check guarantees zero forbidden confidence/score keys
    candidates.push(LlmCandidateSchema.parse(rawCandidate));
  }

  return candidates;
}
