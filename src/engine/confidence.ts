import { describeFigures, figureNoun, isFigureMechanism, oppositionSignals } from './adjudicator';
import { expressesDoubt, UNSURE_OF_FIGURE } from './hedging';
import { SAME_QUESTION_THRESHOLD } from './scopeAlignment';
import type {
  ClassificationDecision,
  ConfidenceBreakdownResult,
  ContradictionMechanism,
  ContradictionType,
  DefenseRebuttal,
  HedgingAnalysis,
  ImpeachmentStrength,
  IntervalComparisonResult,
  LlmCandidate,
  PolarityAnalysis,
  QuoteGroundingResult,
  ScoreAdjustment,
  ScopeAlignmentAnalysis,
} from './types';

// Confidence answers one question: how safely can a lawyer put this to the
// witness? It is a ledger, not a model output:
//
//   score = starting point for the verified type
//         + a few fixed adjustments, each triggered by something visible in the quotes
//   then kept inside the range allowed for that type.
//
// Every number used is in the two tables below. The language model never
// supplies a number; it only proposes the pair and a type, which the
// adjudicator checks first.

export const STARTING_POINT: Record<ContradictionType, { points: number; reason: string }> = {
  DIRECT: {
    points: 75,
    reason: "Direct contradiction: the two answers can't both be true as stated.",
  },
  INFERENTIAL: {
    points: 55,
    reason: 'Inferential contradiction: the answers conflict once you accept one everyday assumption, which the witness can dispute.',
  },
  FALSE_POSITIVE: {
    points: 15,
    reason: 'Checked and dismissed: on inspection both answers can be true.',
  },
};

export const ALLOWED_RANGE: Record<ContradictionType, { min: number; max: number; reason: string }> = {
  DIRECT: {
    min: 50,
    max: 97,
    reason: 'Direct contradictions stay between 50 and 97: they are on the face of the record, but never 100, because a witness can still claim a misheard question or a transcription error.',
  },
  INFERENTIAL: {
    min: 30,
    max: 85,
    reason: 'Inferential contradictions stay between 30 and 85, because they rest on an assumption the witness can contest.',
  },
  FALSE_POSITIVE: {
    min: 5,
    max: 25,
    reason: 'Dismissed items stay between 5 and 25: low, but kept visible so you can review them.',
  },
};

export const POINTS = {
  quoteApproximate: -10, // quote matched the transcript only approximately
  quoteLoose: -20, // quote matched below 70%: it may not be what the witness said
  absolutesPerDeposition: 5, // "never", "the entire afternoon": hard to walk back
  hedgingPerDeposition: -6, // "I think", "I don't recall": built-in excuse
  firstConfirmation: 8, // our own word-level check agrees the answers are opposed
  extraConfirmation: 4, // each further independent check (max two lines)
  noConfirmationDirect: -5, // a direct call our checks could not corroborate
  sameQuestion: 4, // same question both times: no "you asked me something else"
  differentQuestions: -10, // questions differed: "I answered what you asked"
  differentQuestionsCovered: -5, // they differed, but the first answer was absolute enough to cover both
  opposingExplanation: -8, // live second review found an innocent reading
  dismissedConfirmed: -5, // our checks agree the dismissed pair is compatible
  dismissedQuoteMissing: -10, // dismissed because a quote is not in the record
  dismissedWasFlagged: 5, // the model first flagged it: borderline, look twice
} as const;

const LOOSE_QUOTE_THRESHOLD = 0.7;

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
  /** The questions as found in the transcript (falls back to the model's copy). */
  t1Question?: string | null;
  t2Question?: string | null;
}

function quoted(words: string[]): string {
  const seen = new Map<string, string>();
  for (const w of words) {
    const key = w.trim().toLowerCase();
    if (key && !seen.has(key)) seen.set(key, w.trim());
  }
  return Array.from(seen.values())
    .slice(0, 3)
    .map((w) => `"${w}"`)
    .join(', ');
}

function clip(text: string, max = 140): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function quoteAdjustment(t1: QuoteGroundingResult, t2: QuoteGroundingResult): ScoreAdjustment {
  const minMatch = Math.min(t1.groundingScore, t2.groundingScore);
  const approximate = t1.matchType === 'FUZZY' || t2.matchType === 'FUZZY';
  if (!approximate) {
    return {
      key: 'quotes',
      label: 'Both quotes found word for word',
      points: 0,
      detail: `${t1.citation} and ${t2.citation}`,
    };
  }
  const loose = minMatch < LOOSE_QUOTE_THRESHOLD;
  const which = t1.matchType === 'FUZZY' && t2.matchType === 'FUZZY' ? 'Both quotes' : t1.matchType === 'FUZZY' ? 'The first quote' : 'The second quote';
  return {
    key: 'quotes',
    label: loose ? 'A quote only loosely matches the record' : 'A quote matches the record only approximately',
    points: loose ? POINTS.quoteLoose : POINTS.quoteApproximate,
    detail: `${which} matched the transcript at ${Math.round(minMatch * 100)}%; the transcript wording is shown.`,
  };
}

type FigureConflict = { aboutFigure: boolean; figuresCouldMatch: boolean };

/**
 * Which approximation words are a real excuse. Estimating a time is not doubt about
 * where you were, so they count only when the conflict is the figure. And when the
 * figures can't overlap even as estimates, "roughly $50,000" doesn't stretch to
 * $185,000", but "maybe" still means the witness wasn't sure of the figure at all.
 */
function approximationCounts(text: string, conflict: FigureConflict): boolean {
  if (!conflict.aboutFigure) return false;
  return conflict.figuresCouldMatch || UNSURE_OF_FIGURE.has(text.toLowerCase());
}

function certaintyAdjustments(
  t1: HedgingAnalysis,
  t2: HedgingAnalysis,
  conflict: FigureConflict,
): ScoreAdjustment[] {
  const out: ScoreAdjustment[] = [];
  const sides: Array<[string, HedgingAnalysis]> = [
    ['first deposition', t1],
    ['second deposition', t2],
  ];

  const absolutes = sides.filter(([, h]) => h.absolutistCount > 0);
  if (absolutes.length > 0) {
    out.push({
      key: 'certainty',
      label: 'Witness spoke in absolutes',
      points: POINTS.absolutesPerDeposition * absolutes.length,
      detail: absolutes
        .map(([side, h]) => `${quoted(h.markers.filter((m) => m.category === 'ABSOLUTIST').map((m) => m.text))} (${side})`)
        .join('; '),
    });
  }

  const hedgeMarkers = (h: HedgingAnalysis) =>
    h.markers.filter(
      (m) => m.category !== 'ABSOLUTIST' && (m.category !== 'APPROXIMATOR' || approximationCounts(m.text, conflict)),
    );
  const hedged = sides.filter(([, h]) => hedgeMarkers(h).length > 0);
  if (hedged.length > 0) {
    out.push({
      key: 'hedging',
      label: 'Witness hedged',
      points: POINTS.hedgingPerDeposition * hedged.length,
      detail: hedged.map(([side, h]) => `${quoted(hedgeMarkers(h).map((m) => m.text))} (${side})`).join('; '),
    });
  }
  return out;
}

function confirmationAdjustments(
  finalType: ContradictionType,
  polarity: PolarityAnalysis,
  interval: IntervalComparisonResult,
  mechanism: ContradictionMechanism,
): ScoreAdjustment[] {
  const signals = oppositionSignals(polarity, interval, mechanism).slice(0, 2);
  if (signals.length === 0) {
    return finalType === 'DIRECT'
      ? [{
          key: 'unconfirmed',
          label: 'No opposite wording found by our checks',
          points: POINTS.noConfirmationDirect,
          detail: 'The conflict is in the meaning rather than the words; read both full answers before relying on it.',
        }]
      : [];
  }
  return signals.map((signal, i) => ({
    key: 'confirmed' as const,
    label: i === 0 ? 'Our own check agrees' : 'A second check agrees',
    points: i === 0 ? POINTS.firstConfirmation : POINTS.extraConfirmation,
    detail: signal.charAt(0).toUpperCase() + signal.slice(1) + '.',
  }));
}

function questionAdjustment(
  scope: ScopeAlignmentAnalysis,
  t1Question: string | null,
  t2Question: string | null,
  finalType: ContradictionType,
): ScoreAdjustment | null {
  if (scope.scopeShiftDetected) {
    // A direct finding survives a question mismatch only when the first answer
    // was absolute enough to cover both questions (see adjudicator rule 6).
    const covered = finalType === 'DIRECT';
    return {
      key: 'question',
      label: covered
        ? 'The questions differed, but the first answer covers both'
        : 'The questions asked about different things',
      points: covered ? POINTS.differentQuestionsCovered : POINTS.differentQuestions,
      detail: `${scope.scopeShiftDetail ?? 'The two questions differ in scope'}.`.replace(/^./, (c) => c.toUpperCase()),
    };
  }
  if (t1Question && t2Question && scope.questionScopeMatch >= SAME_QUESTION_THRESHOLD) {
    return {
      key: 'question',
      label: 'Asked about the same thing both times',
      points: POINTS.sameQuestion,
      detail: `"${clip(t1Question, 70)}" / "${clip(t2Question, 70)}"`,
    };
  }
  return null;
}

function dismissedAdjustments(decision: ClassificationDecision): ScoreAdjustment[] {
  const out: ScoreAdjustment[] = [];
  if (decision.ruleId === 'FP-QUOTE-NOT-FOUND') {
    out.push({
      key: 'quotes',
      label: 'Quote not found in the record',
      points: POINTS.dismissedQuoteMissing,
      detail: decision.reason.replace(/^Dismissed: /, ''),
    });
  } else {
    out.push({
      key: 'compatible',
      label: 'Our checks agree both can be true',
      points: POINTS.dismissedConfirmed,
      detail: decision.reason.replace(/^Dismissed: /, ''),
    });
  }
  if (decision.llmCandidateType !== 'FALSE_POSITIVE') {
    out.push({
      key: 'flagged',
      label: 'First reading flagged it as a contradiction',
      points: POINTS.dismissedWasFlagged,
      detail: 'Borderline, so it is kept visible for a second look.',
    });
  }
  return out;
}

/**
 * Opposing counsel's review is a model's argument. It costs nothing only when it
 * contradicts a line this ledger already shows; otherwise the ledger would argue
 * both sides at once. Returns the reason it doesn't fit, or null if it stands.
 * A memory argument always stands: a firm witness can still misremember.
 */
function defenseMisfit(
  rebuttal: DefenseRebuttal,
  ctx: {
    t1Hedging: HedgingAnalysis;
    t2Hedging: HedgingAnalysis;
    intervalComparison: IntervalComparisonResult;
    polarity: PolarityAnalysis;
    sameQuestion: boolean;
  },
): string | null {
  const { intervalComparison: interval, polarity } = ctx;
  const doubt = expressesDoubt;
  switch (rebuttal.reconciliationBasis) {
    case 'IMPRECISE_APPROXIMATION':
      // Disjoint figures still leave room for "I was guessing" if the witness said so.
      if (interval.overlaps === false && !doubt(ctx.t1Hedging) && !doubt(ctx.t2Hedging)) {
        return `the ${figureNoun(interval.domain)} ${describeFigures(interval)} don't overlap even as estimates, and the witness expressed no doubt`;
      }
      return null;
    case 'QUESTION_SCOPE_SHIFT':
      return ctx.sameQuestion ? 'our check found both questions ask about the same thing' : null;
    case 'NON_EXCLUSIVE_COMPATIBLE':
      return polarity.polarityInversion ? 'one answer denies what the other affirms' : null;
    default:
      return null;
  }
}

function strengthFor(score: number): ImpeachmentStrength {
  if (score >= 80) return 'HIGH';
  if (score >= 60) return 'MEDIUM';
  return 'LOW';
}

function rationaleFor(
  strength: ImpeachmentStrength,
  decision: ClassificationDecision,
  adjustments: ScoreAdjustment[],
): string {
  if (decision.finalType === 'FALSE_POSITIVE') {
    return `Not a contradiction (${(decision.suppressionCategory ?? 'both can be true').toLowerCase()}). Raising it would likely cost you credibility.`;
  }
  const has = (key: ScoreAdjustment['key']) => adjustments.some((a) => a.key === key && a.points !== 0);
  const inferential = decision.finalType === 'INFERENTIAL';

  if (strength === 'HIGH') {
    return inferential
      ? 'Strong, but get the witness to accept the underlying assumption before reading back the earlier answer.'
      : 'Strong: a clean contradiction you can put to the witness as it stands.';
  }
  const caveat = adjustments.some((a) => a.key === 'question' && a.points < 0)
    ? 're-ask the original question first so the witness cannot say it was a different question'
    : has('hedging')
      ? 'expect the witness to say they were never sure'
      : inferential
        ? 'establish the underlying assumption first'
        : has('unconfirmed')
          ? 'read both full answers first to be sure they are about the same thing'
          : 'lay the foundation before confronting';
  return strength === 'MEDIUM'
    ? `Usable: worth raising, but ${caveat}.`
    : `Weak: corroborate it with documents or other testimony before relying on it; ${caveat}.`;
}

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

  const type = decision.finalType;
  const start = STARTING_POINT[type];
  const range = ALLOWED_RANGE[type];
  const adjustments: ScoreAdjustment[] = [];

  if (type === 'FALSE_POSITIVE') {
    adjustments.push(...dismissedAdjustments(decision));
  } else {
    const figureConflict: FigureConflict = {
      aboutFigure: isFigureMechanism(candidate.contradictionMechanism) && intervalComparison.domain !== 'NONE',
      figuresCouldMatch: intervalComparison.overlaps !== false,
    };
    adjustments.push(quoteAdjustment(t1Grounding, t2Grounding));
    adjustments.push(...certaintyAdjustments(t1Hedging, t2Hedging, figureConflict));
    adjustments.push(...confirmationAdjustments(type, polarity, intervalComparison, candidate.contradictionMechanism));
    const t1Question = params.t1Question ?? candidate.t1ContextQuestion;
    const t2Question = params.t2Question ?? candidate.t2ContextQuestion;
    const question = questionAdjustment(scopeAlignment, t1Question, t2Question, type);
    if (question) adjustments.push(question);
    if (isLiveDefenseRebuttal && defenseRebuttal?.reconcilable) {
      const sameQuestion = question?.points === POINTS.sameQuestion;
      const misfit = defenseMisfit(defenseRebuttal, { t1Hedging, t2Hedging, intervalComparison, polarity, sameQuestion });
      adjustments.push(
        misfit
          ? {
              key: 'defense',
              label: "Opposing counsel's explanation doesn't fit the record",
              points: 0,
              detail: `They argue: "${clip(defenseRebuttal.defenseArgument, 110)}" But ${misfit}.`,
            }
          : {
              key: 'defense',
              label: 'Opposing counsel has a plausible explanation',
              points: POINTS.opposingExplanation,
              detail: clip(defenseRebuttal.defenseArgument),
            },
      );
    }
  }

  const rawTotal = start.points + adjustments.reduce((sum, a) => sum + a.points, 0);
  const finalScore = Math.min(range.max, Math.max(range.min, rawTotal));
  const impeachmentStrength = type === 'FALSE_POSITIVE' ? 'LOW' : strengthFor(finalScore);

  return {
    startingPoint: start.points,
    startingReason: start.reason,
    adjustments,
    rawTotal,
    range,
    finalScore,
    impeachmentStrength,
    impeachmentRationale: rationaleFor(impeachmentStrength, decision, adjustments),
  };
}

// Re-exported so the UI and docs can describe figures the same way the rules do.
export { describeFigures, figureNoun };
