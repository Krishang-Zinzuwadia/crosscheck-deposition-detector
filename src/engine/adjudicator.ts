import type {
  AdjudicationRuleId,
  ClassificationDecision,
  ContradictionMechanism,
  ContradictionType,
  DefenseRebuttal,
  HedgingAnalysis,
  IntervalComparisonResult,
  IntervalDomain,
  LlmCandidate,
  PolarityAnalysis,
  QuoteGroundingResult,
  ScopeAlignmentAnalysis,
} from './types';
import { expressesDoubt, isDoubtMarker } from './hedging';
import { answerCoversBroaderScope, SAME_QUESTION_THRESHOLD } from './scopeAlignment';

// The adjudicator decides the final type of each candidate the model proposed.
//
// Principle: the model is good at reading meaning; our own checks are good at a
// few narrow things. So the model's type stands unless one of those narrow
// checks gives a concrete reason to change it:
//   - the quote is not actually in the witness's answers        -> dismiss
//   - the disagreement is about a figure, and the figures overlap
//     once normal estimating is allowed for                     -> dismiss
//   - the model's own description says both can be true          -> dismiss
//   - the conflict needs an outside assumption, both figures are
//     estimates, or the two questions asked different things     -> inferential
// Rules are checked in the order below; the first one that applies decides.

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

/** Below this, a quote is treated as not found (see grounding.ts for how the score is computed). */
export const MIN_QUOTE_MATCH = 0.55;

/** Mechanisms the model uses when it thinks both statements can be true. */
const COMPATIBLE_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'NON_EXCLUSIVE_ADDITION',
  'CONSISTENT_REPHRASING',
  'MEMORY_UNCERTAINTY_ONLY',
  'APPROXIMATE_VARIANCE',
]);

/** Mechanisms where the disagreement is about a time or quantity itself. */
const FIGURE_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'TEMPORAL_CONFLICT',
  'QUANTITATIVE_CONFLICT',
  'APPROXIMATE_VARIANCE',
]);

/** Mechanisms that, by the model's own description, need an inference. */
const INFERENCE_MECHANISMS: ReadonlySet<ContradictionMechanism> = new Set([
  'IMPLICIT_INFERENCE',
  'SCOPE_SHIFT_EQUIVOCATION',
]);

const COMPATIBLE_REASON: Partial<Record<ContradictionMechanism, string>> = {
  CONSISTENT_REPHRASING: 'it is the same answer in different words',
  NON_EXCLUSIVE_ADDITION: 'the later answer adds detail without taking anything back',
  MEMORY_UNCERTAINTY_ONLY: 'the witness became less sure but did not reverse the fact',
  APPROXIMATE_VARIANCE: 'the difference is ordinary approximation',
};

export function figureNoun(domain: IntervalDomain): string {
  switch (domain) {
    case 'TIME':
      return 'times';
    case 'DURATION':
      return 'durations';
    case 'CURRENCY':
      return 'amounts';
    case 'PERCENTAGE':
      return 'percentages';
    case 'DATE_ORDER':
      return 'dates';
    default:
      return 'figures';
  }
}

/** "'around 8' and '8:05'" when both figures were parsed, else the analyser's summary. */
export function describeFigures(interval: IntervalComparisonResult): string {
  if (interval.t1Parsed && interval.t2Parsed) {
    const clean = (s: string) => s.trim().replace(/[.,;:!?]+$/, '');
    return `'${clean(interval.t1Parsed.rawText)}' and '${clean(interval.t2Parsed.rawText)}'`;
  }
  return interval.summary;
}

/** The disagreement is about a time or quantity itself, not an incidental figure. */
export function isFigureMechanism(mechanism: ContradictionMechanism): boolean {
  return FIGURE_MECHANISMS.has(mechanism);
}

function lowerFirst(text: string): string {
  const trimmed = text.trim().replace(/\.$/, '');
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

function decision(
  llmType: ContradictionType,
  finalType: ContradictionType,
  ruleId: AdjudicationRuleId,
  reason: string,
  suppressionCategory: string | null = null,
): ClassificationDecision {
  return {
    llmCandidateType: llmType,
    finalType,
    overridden: finalType !== llmType,
    ruleId,
    reason,
    suppressionCategory,
  };
}

function isEstimate(hedging: HedgingAnalysis, parsedIsHedged: boolean | undefined): boolean {
  return hedging.hedgeCount > 0 || parsedIsHedged === true;
}

/** Word-level evidence that the two answers point in opposite directions. */
export function oppositionSignals(
  polarity: PolarityAnalysis,
  interval: IntervalComparisonResult,
  mechanism: ContradictionMechanism,
): string[] {
  const signals: string[] = [];
  if (polarity.polarityInversion) {
    signals.push('one answer denies what the other affirms');
  }
  if (polarity.matchedAntonymPairs.length > 0) {
    const pair = polarity.matchedAntonymPairs[0];
    signals.push(`opposite terms ('${pair.term1}' / '${pair.term2}')`);
  }
  // Two times that don't overlap only confirm anything when the conflict is
  // about that time ("left at 5:00 PM" and "badged in at 7:15 PM" are different events).
  if (interval.overlaps === false && isFigureMechanism(mechanism)) {
    signals.push(`the ${figureNoun(interval.domain)} don't overlap even as estimates (${describeFigures(interval)})`);
  }
  return signals;
}

export function adjudicateCandidate(params: AdjudicationParams): ClassificationDecision {
  const {
    candidate,
    t1Grounding,
    t2Grounding,
    t1Hedging,
    t2Hedging,
    intervalComparison: interval,
    polarity,
    scopeAlignment,
  } = params;

  const llmType = candidate.candidateType;
  const mechanism = candidate.contradictionMechanism;
  const bridge = candidate.inferenceChain.bridgingAssumption?.trim() ?? '';
  const minMatch = Math.min(t1Grounding.groundingScore, t2Grounding.groundingScore);
  const wordingOpposed = polarity.polarityInversion || polarity.matchedAntonymPairs.length > 0;
  const figuresOverlap = interval.domain !== 'NONE' && interval.overlaps === true;
  const figuresDisjoint = interval.overlaps === false;

  // 1. The quote must exist in the witness's answers in the right deposition.
  if (t1Grounding.questionLeakage || t2Grounding.questionLeakage) {
    return decision(llmType, 'FALSE_POSITIVE', 'FP-QUOTE-NOT-FOUND',
      "Dismissed: part of a quote is the lawyer's question, not the witness's answer.",
      'Quote not from the witness');
  }
  if (t1Grounding.transcriptSwap || t2Grounding.transcriptSwap) {
    return decision(llmType, 'FALSE_POSITIVE', 'FP-QUOTE-NOT-FOUND',
      'Dismissed: a quote comes from the other deposition, so the comparison is not valid.',
      'Quote from the wrong deposition');
  }
  if (minMatch < MIN_QUOTE_MATCH) {
    return decision(llmType, 'FALSE_POSITIVE', 'FP-QUOTE-NOT-FOUND',
      "Dismissed: one of the quotes could not be found in the witness's answers, so it can't be relied on.",
      'Quote not found');
  }

  // 2. A disagreement about a figure, where the figures overlap once normal
  //    estimating is allowed for ("around 8" vs "8:05", "about $2,000" vs "$1,940").
  const disagreementIsAboutFigure = llmType === 'FALSE_POSITIVE' || FIGURE_MECHANISMS.has(mechanism);
  if (figuresOverlap && disagreementIsAboutFigure && !wordingOpposed) {
    return decision(llmType, 'FALSE_POSITIVE', 'FP-WITHIN-ESTIMATE',
      `Dismissed: ${describeFigures(interval)} are within normal estimating range, so they are the same answer.`,
      'Normal approximation');
  }

  // 3. The model itself described the pair as compatible.
  const modelSaysCompatible =
    llmType === 'FALSE_POSITIVE' || (COMPATIBLE_MECHANISMS.has(mechanism) && !wordingOpposed);
  // A dismissal by the model stands. A rule that kept dismissed pairs whenever their
  // figures differed never fired on the development cases and was wrong both times it
  // fired on the held-out ones, so it was removed.
  if (modelSaysCompatible) {
    const why = COMPATIBLE_REASON[mechanism] ?? 'nothing in one answer rules out the other';
    return decision(llmType, 'FALSE_POSITIVE', 'FP-COMPATIBLE',
      `Dismissed: both statements can be true at once; ${why}.`,
      'Both can be true');
  }

  // The opposing-counsel review is not used to dismiss anything: it is told to
  // argue for the witness, so it usually finds an innocent reading (in the eval
  // it "reconciled" asleep-on-the-couch vs drove-her-to-work). Its view lowers
  // the score instead (confidence.ts, opposingExplanation) and is shown to the lawyer.

  // 4a. Two figures given to the same question that can't be the same estimate, from a
  //     witness who expressed no doubt and wasn't estimating both: the witness gave two
  //     answers to one question, whatever bridge the model offers ("the wire was covered by
  //     the same authorization"). Mirror image of rule 5.
  const bothEstimates =
    isEstimate(t1Hedging, interval.t1Parsed?.isHedged) && isEstimate(t2Hedging, interval.t2Parsed?.isHedged);
  const sameQuestion =
    !scopeAlignment.scopeShiftDetected && scopeAlignment.questionScopeMatch >= SAME_QUESTION_THRESHOLD;
  if (
    llmType === 'INFERENTIAL' &&
    FIGURE_MECHANISMS.has(mechanism) &&
    figuresDisjoint &&
    sameQuestion &&
    !bothEstimates &&
    !expressesDoubt(t1Hedging) &&
    !expressesDoubt(t2Hedging)
  ) {
    return decision(llmType, 'DIRECT', 'DIR-SAME-QUESTION-FIGURES',
      `Direct: both answers respond to the same question, and ${describeFigures(interval)} can't both be right, even as estimates.`);
  }

  // 4. The conflict depends on an outside assumption.
  const omissionIsDirect =
    mechanism === 'OMISSION_CONTRADICTION' && !bridge && t1Hedging.absolutistCount > 0 && wordingOpposed;
  if (
    llmType === 'INFERENTIAL' ||
    bridge.length > 0 ||
    INFERENCE_MECHANISMS.has(mechanism) ||
    (mechanism === 'OMISSION_CONTRADICTION' && !omissionIsDirect)
  ) {
    return decision(llmType, 'INFERENTIAL', 'INF-NEEDS-ASSUMPTION',
      bridge
        ? `Inferential: these conflict only if you accept that ${lowerFirst(bridge)}.`
        : "Inferential: the answers don't contradict word for word; the conflict follows from what each one implies.");
  }

  // From here the model called it DIRECT.

  // 5. Both answers are estimates of a time or amount, and the estimates differ.
  if (FIGURE_MECHANISMS.has(mechanism) && figuresDisjoint && !polarity.polarityInversion && bothEstimates) {
    return decision(llmType, 'INFERENTIAL', 'INF-BOTH-ESTIMATES',
      `Inferential: both answers are estimates (${describeFigures(interval)}); calling them contradictory assumes the witness meant them precisely.`);
  }

  // 6. The two questions asked about different things. An absolute first answer
  //    covers the later question when that question is narrower, or when the
  //    answer itself already spoke to the broader scope ("Had you met him?" "I'd
  //    never heard of him."). It does not cover "the warehouse" then "that part of
  //    town", and never a shift between an official role and personal dealings.
  const absoluteDenialCoversIt =
    t1Hedging.absolutistCount > 0 &&
    wordingOpposed &&
    (scopeAlignment.laterQuestionNarrower === true ||
      answerCoversBroaderScope(candidate.t1Quote, scopeAlignment.scopeShiftKind));
  if (scopeAlignment.scopeShiftDetected && !absoluteDenialCoversIt) {
    return decision(llmType, 'INFERENTIAL', 'INF-DIFFERENT-QUESTIONS',
      `Inferential: the questions differed (${scopeAlignment.scopeShiftDetail ?? 'they asked about different things'}), so the answers may not cover the same ground.`);
  }

  // 7. Direct. Say whether our own word-level checks back the model's reading.
  const signals = oppositionSignals(polarity, interval, mechanism);
  if (signals.length > 0) {
    return decision(llmType, 'DIRECT', 'DIR-CONFIRMED',
      `Direct: the answers can't both be true, and our own checks agree: ${signals.join('; ')}.`);
  }
  return decision(llmType, 'DIRECT', 'DIR-AS-READ',
    "Direct: read together, the answers can't both be true. Our word-level checks found no explicit opposite wording, so the score is a little lower.");
}

// ============================================================================
// Offline stand-in for the opposing-counsel review
// ============================================================================

function hedgeWords(...analyses: HedgingAnalysis[]): string {
  const words = analyses
    .flatMap((a) => a.markers)
    .filter((m) => m.category !== 'ABSOLUTIST')
    .map((m) => `"${m.text}"`);
  const unique = Array.from(new Set(words)).slice(0, 3);
  return unique.length > 0 ? unique.join(', ') : 'qualifying words';
}

/** Words that express doubt about what happened ("I think", "I don't recall"), not frequency or rounding. */
function doubtWords(...analyses: HedgingAnalysis[]): string | null {
  const words = analyses
    .flatMap((a) => a.markers)
    .filter(isDoubtMarker)
    .map((m) => `"${m.text}"`);
  const unique = Array.from(new Set(words)).slice(0, 3);
  return unique.length > 0 ? unique.join(', ') : null;
}

/**
 * When no live second review ran, write a short, rule-based version of what
 * opposing counsel is likely to argue, so every finding shows the other side.
 */
export function synthesizeDefenseRebuttal(
  candidate: LlmCandidate,
  hedging1: HedgingAnalysis,
  hedging2: HedgingAnalysis,
  interval: IntervalComparisonResult,
  scopeAlignment: ScopeAlignmentAnalysis,
  result: ClassificationDecision,
): DefenseRebuttal {
  const base = { candidateId: candidate.id };

  switch (result.ruleId) {
    case 'FP-QUOTE-NOT-FOUND':
      return {
        ...base,
        reconcilable: true,
        reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
        defenseArgument: 'Opposing counsel would object that the testimony is being misquoted.',
        counterImpeachmentTip: 'Do not use this. Check the certified transcript before quoting anything.',
      };
    case 'FP-WITHIN-ESTIMATE':
      return {
        ...base,
        reconcilable: true,
        reconciliationBasis: 'IMPRECISE_APPROXIMATION',
        defenseArgument: `The witness was estimating, and ${describeFigures(interval)} are consistent estimates.`,
        counterImpeachmentTip: 'Leave it alone. Pressing on a rounding difference costs credibility with the jury.',
      };
    case 'FP-COMPATIBLE':
      return {
        ...base,
        reconcilable: true,
        reconciliationBasis: 'NON_EXCLUSIVE_COMPATIBLE',
        defenseArgument: 'Both answers can be true at the same time, so there is nothing to explain.',
        counterImpeachmentTip: 'Leave it out of the outline and spend the time on the real contradictions.',
      };
    case 'INF-BOTH-ESTIMATES':
      return {
        ...base,
        reconcilable: true,
        reconciliationBasis: 'IMPRECISE_APPROXIMATION',
        defenseArgument: `The witness never claimed to know the exact time or amount (${hedgeWords(hedging1, hedging2)}); memory of an estimate drifts.`,
        counterImpeachmentTip: `Concede it was an estimate, then show how far apart the two estimates are (${describeFigures(interval)}) and ask what changed.`,
      };
    case 'INF-DIFFERENT-QUESTIONS':
      return {
        ...base,
        reconcilable: true,
        reconciliationBasis: 'QUESTION_SCOPE_SHIFT',
        defenseArgument: `The witness answered two different questions (${scopeAlignment.scopeShiftDetail ?? 'different scope'}), and each answer is literally true.`,
        counterImpeachmentTip: 'Ask the earlier question again in its original words and get a clean answer before confronting.',
      };
    case 'INF-NEEDS-ASSUMPTION': {
      // An inferential conflict always has a way out: deny the assumption.
      // Lead with the strongest version of that argument.
      if (scopeAlignment.scopeShiftDetected) {
        return {
          ...base,
          reconcilable: true,
          reconciliationBasis: 'QUESTION_SCOPE_SHIFT',
          defenseArgument: `The witness answered two different questions (${scopeAlignment.scopeShiftDetail ?? 'different scope'}), and each answer is literally true.`,
          counterImpeachmentTip: 'Ask the earlier question again in its original words and get a clean answer before confronting.',
        };
      }
      const doubt = doubtWords(hedging1, hedging2);
      const bridge = candidate.inferenceChain.bridgingAssumption?.trim();
      const assumption = bridge ? lowerFirst(bridge) : 'an unstated assumption holds';
      return {
        ...base,
        reconcilable: true,
        reconciliationBasis: doubt ? 'MEMORY_FADE_ONLY' : 'NON_EXCLUSIVE_COMPATIBLE',
        defenseArgument: doubt
          ? `The witness was unsure (${doubt}), and the answers conflict only if you accept that ${assumption}.`
          : `The answers don't literally contradict; they conflict only if you accept that ${assumption}.`,
        counterImpeachmentTip: 'Get the witness to agree to the underlying assumption first, with short leading questions, then read back the earlier answer.',
      };
    }
    default: {
      const absolute = hedging1.absolutistCount > 0;
      return {
        ...base,
        reconcilable: false,
        reconciliationBasis: 'GENUINELY_IRRECONCILABLE',
        defenseArgument: absolute
          ? 'The only way out is to say the witness misspoke or misunderstood the question the first time.'
          : 'Opposing counsel will call it an honest mistake or a memory refreshed by documents since the first deposition.',
        counterImpeachmentTip: absolute
          ? 'Read the earlier answer word for word, including the absolute language, so "I was estimating" is not available.'
          : 'Commit the witness to today\'s answer, establish the first deposition was under oath, then read the earlier answer without asking why.',
      };
    }
  }
}
