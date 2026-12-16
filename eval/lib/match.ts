/**
 * Pure matching between labelled expectations and pipeline findings.
 *
 * An expected item matches a finding when the finding's Deposition 1 quote
 * overlaps expected.t1 AND its Deposition 2 quote overlaps expected.t2.
 *
 * Two quotes overlap when, after normalising case, quote characters,
 * punctuation and whitespace, either one contains the other as a whole-word
 * phrase, or their token-overlap coefficient |A n B| / min(|A|, |B|) is at
 * least OVERLAP_THRESHOLD. The coefficient is computed on content tokens
 * (function words such as "I", "was", "the" are ignored, negations are kept)
 * and only when both sides have at least two content tokens, so that
 * "I was home" never matches "I was up until midnight" on function words alone.
 *
 * Assignment is one-to-one and greedy: candidate pairs are taken best first
 * (active findings before suppressed ones, then higher overlap), so each
 * finding matches at most one expected item and each item at most one finding.
 * Unassigned findings that overlap an already-taken item are reported as
 * duplicates rather than as unmatched.
 *
 * No imports: this module must stay independent of the engine types.
 */

export type LabelType = 'DIRECT' | 'INFERENTIAL' | 'FALSE_POSITIVE';

export interface ExpectedQuotes {
  t1: string;
  t2: string;
}

export interface FindingQuotes {
  finalType: LabelType;
  t1: string;
  t2: string;
}

export const OVERLAP_THRESHOLD = 0.6;

/** Function words ignored by the token-overlap coefficient. Negations are deliberately absent. */
const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from',
  'as', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'that', 'this', 'these', 'those', 'it', 'its', 'i', 'me', 'my', 'we', 'us', 'our', 'you',
  'your', 'he', 'him', 'his', 'she', 'her', 'they', 'them', 'their', 'um', 'uh', 'so', 'then',
  'just', 'very', 'well',
]);

/**
 * Lower-cases, unifies quote characters, joins contractions ("didn't" -> "didnt")
 * and thousands separators ("1,940" -> "1940"), turns every other run of
 * punctuation or whitespace into one space, and trims.
 */
export function normalizeQuote(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’‚‛′`´]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/(?<=\p{L})'(?=\p{L})/gu, '')
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function containsPhrase(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

function contentTokens(normalized: string): Set<string> {
  return new Set(normalized.split(' ').filter((t) => t.length > 0 && !STOPWORDS.has(t)));
}

/**
 * 1 for whole-phrase containment either way; otherwise the content-token
 * overlap coefficient (0 when either side has fewer than two content tokens).
 */
export function overlapScore(a: string, b: string): number {
  const na = normalizeQuote(a);
  const nb = normalizeQuote(b);
  if (!na || !nb) return 0;
  if (containsPhrase(na, nb) || containsPhrase(nb, na)) return 1;

  const ta = contentTokens(na);
  const tb = contentTokens(nb);
  const smaller = Math.min(ta.size, tb.size);
  if (smaller < 2) return 0;

  let shared = 0;
  for (const t of ta) {
    if (tb.has(t)) shared += 1;
  }
  return shared / smaller;
}

export function quotesOverlap(a: string, b: string): boolean {
  return overlapScore(a, b) >= OVERLAP_THRESHOLD;
}

/** Mean of the two side scores when both sides overlap, else 0. */
export function pairScore(expected: ExpectedQuotes, finding: Pick<FindingQuotes, 't1' | 't2'>): number {
  const s1 = overlapScore(finding.t1, expected.t1);
  const s2 = overlapScore(finding.t2, expected.t2);
  if (s1 < OVERLAP_THRESHOLD || s2 < OVERLAP_THRESHOLD) return 0;
  return (s1 + s2) / 2;
}

export interface MatchResult {
  /** For each expected item, the index of its matched finding, or null. */
  expectedToFinding: Array<number | null>;
  /** For each finding, the index of the expected item it was assigned to, or null. */
  findingToExpected: Array<number | null>;
  /** For each unassigned finding that overlaps an item already taken by another finding: that item. */
  duplicateOf: Array<number | null>;
  /** For each expected item, the pair score of its match (0 when unmatched). */
  scores: number[];
}

interface CandidatePair {
  ei: number;
  fi: number;
  score: number;
  active: boolean;
}

function comparePairs(a: CandidatePair, b: CandidatePair): number {
  if (a.active !== b.active) return a.active ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  if (a.ei !== b.ei) return a.ei - b.ei;
  return a.fi - b.fi;
}

export function matchFindings(
  expected: readonly ExpectedQuotes[],
  findings: readonly FindingQuotes[],
): MatchResult {
  const pairs: CandidatePair[] = [];
  for (let ei = 0; ei < expected.length; ei += 1) {
    for (let fi = 0; fi < findings.length; fi += 1) {
      const score = pairScore(expected[ei], findings[fi]);
      if (score > 0) {
        pairs.push({ ei, fi, score, active: findings[fi].finalType !== 'FALSE_POSITIVE' });
      }
    }
  }
  pairs.sort(comparePairs);

  const expectedToFinding: Array<number | null> = expected.map(() => null);
  const findingToExpected: Array<number | null> = findings.map(() => null);
  const scores: number[] = expected.map(() => 0);

  for (const p of pairs) {
    if (expectedToFinding[p.ei] === null && findingToExpected[p.fi] === null) {
      expectedToFinding[p.ei] = p.fi;
      findingToExpected[p.fi] = p.ei;
      scores[p.ei] = p.score;
    }
  }

  const duplicateOf: Array<number | null> = findings.map(() => null);
  for (const p of pairs) {
    if (findingToExpected[p.fi] === null && duplicateOf[p.fi] === null) {
      duplicateOf[p.fi] = p.ei;
    }
  }

  return { expectedToFinding, findingToExpected, duplicateOf, scores };
}
