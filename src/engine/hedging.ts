import type { HedgingAnalysis, HedgingCategory, HedgingMarker } from './types';

interface PatternSpec {
  readonly regex: RegExp;
  readonly category: HedgingCategory;
  readonly impact: number;
  readonly guard?: (text: string, matchStart: number, matchEnd: number) => boolean;
}

const BASELINE_COMMITMENT = 0.75;
const ABSOLUTIST_IMPACT = 0.15;
const MAX_ABSOLUTIST_BOOST = 0.25;
const WEAK_MODAL_IMPACT = -0.16;
const COGNITIVE_HEDGE_IMPACT = -0.15;
const APPROXIMATOR_IMPACT = -0.12;
const MEMORY_DISCLAIMER_IMPACT = -0.22;

const MIN_COMMITMENT = 0.1;
const MAX_COMMITMENT = 1.0;

const NUMBER_AND_TIME_WORDS = new Set<string>([
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
  'hundred',
  'thousand',
  'million',
  'billion',
  'dozen',
  'couple',
  'few',
  'several',
  'half',
  'quarter',
  'noon',
  'midnight',
  'midday',
  'morning',
  'afternoon',
  'evening',
  'night',
  'dawn',
  'dusk',
  'lunchtime',
  'bedtime',
  'oclock',
  "o'clock",
  'am',
  'pm',
  'dollars',
  'bucks',
  'grand',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'january',
  'february',
  'march',
  'april',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]);

const MONTH_PRECEDING_PREPOSITIONS = /\b(?:in|on|of|before|after|until|since|by|during|through|early|mid|late)\s+$/i;

/**
 * Compiles a literal phrase into a case-insensitive global regex with word-like
 * boundaries that supports both straight/curly apostrophes and flexible whitespace.
 */
function compilePhraseRegex(phrase: string): RegExp {
  const escaped = phrase
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/'/g, "['’]")
    .replace(/\s+/g, '\\s+');

  return new RegExp(`(?<![a-zA-Z0-9_])${escaped}(?![a-zA-Z0-9_])`, 'gi');
}

/**
 * Context-aware disambiguator for "around":
 * Returns true ONLY when followed within 3 words (same clause) by a digit,
 * written number, time/calendar word, or currency symbol/term.
 * Rejects spatial uses such as "walked around the building" or "drove around town".
 */
function isQuantitativeOrTemporalAround(
  text: string,
  _matchStart: number,
  matchEnd: number,
): boolean {
  const tail = text.slice(matchEnd, matchEnd + 64);
  // Stop at sentence or major clause boundaries
  const clauseTail = tail.split(/[.!?;]/)[0] ?? '';
  const rawTokens = clauseTail
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .slice(0, 3);

  for (const rawToken of rawTokens) {
    if (/\d/.test(rawToken)) {
      return true;
    }
    if (/[$€£¥]/.test(rawToken)) {
      return true;
    }
    const cleaned = rawToken
      .replace(/^[^a-zA-Z0-9'’]+|[^a-zA-Z0-9'’]+$/g, '')
      .replace(/’/g, "'");
    if (cleaned.length === 0) {
      continue;
    }
    if (cleaned === 'May') {
      return true;
    }
    if (NUMBER_AND_TIME_WORDS.has(cleaned.toLowerCase())) {
      return true;
    }
  }

  return false;
}

/**
 * Prevents the calendar month "May" (e.g., "on May 15" or "in May") from being
 * misclassified as the weak modal verb "may".
 */
function isModalMay(text: string, matchStart: number, matchEnd: number): boolean {
  const matched = text.slice(matchStart, matchEnd);
  if (matched !== 'May') {
    return true;
  }
  const after = text.slice(matchEnd, matchEnd + 16);
  if (/^\s+\d{1,2}(?:st|nd|rd|th)?\b/i.test(after)) {
    return false;
  }
  const before = text.slice(Math.max(0, matchStart - 20), matchStart);
  if (MONTH_PRECEDING_PREPOSITIONS.test(before)) {
    return false;
  }
  return true;
}

const ABSOLUTIST_PHRASES: readonly string[] = [
  'no, never',
  'never heard of',
  "don't even know",
  'do not even know',
  'none whatsoever',
  'not once',
  'at no point',
  'without stepping out',
  'all evening',
  'all night',
  'all day',
  'all morning',
  'all afternoon',
  'the entire',
  'the whole',
  'continuously',
  'at all times',
  'never once',
  'not at all',
  'not a single',
  'no one',
  "i'm positive",
  'i am positive',
  "i'm certain",
  'i am certain',
  'every single',
  'without question',
  'never',
  'always',
  '100%',
  'sharp',
  'exactly',
  'precisely',
  'definitely',
  'certainly',
  'absolutely',
  'zero',
  'nobody',
  'nowhere',
  'nothing',
];

const WEAK_MODAL_PHRASES: readonly string[] = [
  'might have',
  'could have',
  'may have',
  'might',
  'could',
  'may',
];

const COGNITIVE_HEDGE_PHRASES: readonly string[] = [
  'as far as i remember',
  'to my knowledge',
  'if i recall',
  "i'm pretty sure",
  'i am pretty sure',
  'i think',
  'i believe',
  'i guess',
  'i suppose',
  'i assume',
];

const APPROXIMATOR_PHRASES: readonly string[] = [
  'somewhere around',
  'approximately',
  'give or take',
  'roughly',
  'ballpark',
  'about',
  'maybe',
  'perhaps',
  'or so',
  'nearly',
  'almost',
  'generally',
  'occasionally',
];

const MEMORY_DISCLAIMER_PHRASES: readonly string[] = [
  "don't remember exactly",
  'do not remember exactly',
  "don't remember",
  'do not remember',
  "don't recall",
  'do not recall',
  'no recollection',
  'almost a year ago',
  'hard to say',
  "can't be sure",
  'cannot be sure',
  'or something',
  'sort of',
  'kind of',
];

/**
 * An absolute word the witness is disowning is not an absolute claim:
 * "I didn't say I'd never been in that area" walks the claim back.
 */
function isAssertedAbsolute(text: string, matchStart: number): boolean {
  const before = text.slice(Math.max(0, matchStart - 40), matchStart);
  return !/\b(?:didn't|did not|wouldn't|would not|not|never)\s+(?:say|said|saying|claim|claimed|mean|meant)\b[^.;!?]*$/i.test(before);
}

const PATTERN_SPECS: readonly PatternSpec[] = [
  ...ABSOLUTIST_PHRASES.map((phrase): PatternSpec => ({
    regex: compilePhraseRegex(phrase),
    category: 'ABSOLUTIST',
    impact: ABSOLUTIST_IMPACT,
    guard: isAssertedAbsolute,
  })),
  ...WEAK_MODAL_PHRASES.map((phrase): PatternSpec => ({
    regex: compilePhraseRegex(phrase),
    category: 'WEAK_MODAL',
    impact: WEAK_MODAL_IMPACT,
    guard: phrase === 'may' ? isModalMay : undefined,
  })),
  ...COGNITIVE_HEDGE_PHRASES.map((phrase): PatternSpec => ({
    regex: compilePhraseRegex(phrase),
    category: 'COGNITIVE_HEDGE',
    impact: COGNITIVE_HEDGE_IMPACT,
  })),
  ...APPROXIMATOR_PHRASES.map((phrase): PatternSpec => ({
    regex: compilePhraseRegex(phrase),
    category: 'APPROXIMATOR',
    impact: APPROXIMATOR_IMPACT,
  })),
  {
    regex: compilePhraseRegex('around'),
    category: 'APPROXIMATOR',
    impact: APPROXIMATOR_IMPACT,
    guard: isQuantitativeOrTemporalAround,
  },
  ...MEMORY_DISCLAIMER_PHRASES.map((phrase): PatternSpec => ({
    regex: compilePhraseRegex(phrase),
    category: 'MEMORY_DISCLAIMER',
    impact: MEMORY_DISCLAIMER_IMPACT,
  })),
];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Analyzes epistemic hedging and absolutist commitment markers in witness testimony.
 * Uses longest-match-wins overlap deduplication and preserves exact character offsets.
 */
export function analyzeHedging(text: string): HedgingAnalysis {
  if (!text || text.trim().length === 0) {
    return {
      commitmentScore: BASELINE_COMMITMENT,
      absolutistCount: 0,
      hedgeCount: 0,
      markers: [],
    };
  }

  const candidates: HedgingMarker[] = [];

  for (const spec of PATTERN_SPECS) {
    const regex = new RegExp(spec.regex.source, spec.regex.flags);
    let match: RegExpExecArray | null = regex.exec(text);

    while (match !== null) {
      const start = match.index;
      const end = start + match[0].length;

      if (!spec.guard || spec.guard(text, start, end)) {
        candidates.push({
          text: text.slice(start, end),
          category: spec.category,
          impact: spec.impact,
          start,
          end,
        });
      }

      if (match[0].length === 0) {
        regex.lastIndex += 1;
      }
      match = regex.exec(text);
    }
  }

  // Longest-match-wins overlap deduplication
  candidates.sort((a, b) => {
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) {
      return lenDiff;
    }
    if (a.start !== b.start) {
      return a.start - b.start;
    }
    return Math.abs(b.impact) - Math.abs(a.impact);
  });

  const accepted: HedgingMarker[] = [];
  for (const candidate of candidates) {
    const overlaps = accepted.some(
      (existing) => candidate.start < existing.end && candidate.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(candidate);
    }
  }

  accepted.sort((a, b) => a.start - b.start);

  let absolutistCount = 0;
  let hedgeCount = 0;
  let rawAbsolutistBoost = 0;
  let hedgePenalty = 0;

  for (const marker of accepted) {
    if (marker.category === 'ABSOLUTIST') {
      absolutistCount += 1;
      rawAbsolutistBoost += marker.impact;
    } else {
      hedgeCount += 1;
      hedgePenalty += Math.abs(marker.impact);
    }
  }

  const absolutistBoost = Math.min(MAX_ABSOLUTIST_BOOST, rawAbsolutistBoost);
  const rawScore = BASELINE_COMMITMENT + absolutistBoost - hedgePenalty;
  const clamped = Math.min(MAX_COMMITMENT, Math.max(MIN_COMMITMENT, rawScore));

  return {
    commitmentScore: round2(clamped),
    absolutistCount,
    hedgeCount,
    markers: accepted,
  };
}

/** "Maybe 10:30" is unsure of the figure; "roughly $50,000" commits to being near it. */
export const UNSURE_OF_FIGURE: ReadonlySet<string> = new Set(['maybe', 'perhaps']);

/** Doubt about the answer itself, as opposed to approximating a figure ("around 7"). */
export function isDoubtMarker(m: HedgingAnalysis['markers'][number]): boolean {
  return (
    m.category === 'COGNITIVE_HEDGE' ||
    m.category === 'MEMORY_DISCLAIMER' ||
    m.category === 'WEAK_MODAL' ||
    (m.category === 'APPROXIMATOR' && UNSURE_OF_FIGURE.has(m.text.toLowerCase()))
  );
}

export function expressesDoubt(h: HedgingAnalysis): boolean {
  return h.markers.some(isDoubtMarker);
}