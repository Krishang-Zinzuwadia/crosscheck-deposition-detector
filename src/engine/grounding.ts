import { formatCitation } from './parser';
import type {
  ParsedTranscript,
  QuoteGroundingResult,
  QuoteMatchType,
  TranscriptLine,
} from './types';

// ============================================================================
// CONSTANTS
// ============================================================================

const PREFERRED_FAST_ACCEPT_THRESHOLD = 0.85;
const FUZZY_ACCEPT_THRESHOLD = 0.6;
const SWAP_GUARD_TARGET_MAX = 0.55;
const LEAKAGE_AND_SWAP_MIN_MATCH = 0.8;
const MAX_FUZZY_SCORE = 0.92;

/**
 * Pure grammatical function words excluded from content-token verification.
 * Legal negations ("no", "not", "never", "didnt") and temporal/numeric cues
 * ("around", "before", "after") are intentionally NOT stopwords.
 */
const FUNCTION_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'for',
  'with',
  'from',
  'as',
  'is',
  'am',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'that',
  'this',
  'these',
  'those',
  'it',
  'its',
  'i',
  'me',
  'my',
  'we',
  'us',
  'our',
  'you',
  'your',
  'he',
  'him',
  'his',
  'she',
  'her',
  'they',
  'them',
  'their',
  'um',
  'uh',
  'so',
  'then',
  'just',
  'very',
]);

// ============================================================================
// INTERNAL BUFFER & NORMALIZATION TYPES
// ============================================================================

interface MappedBuffer {
  text: string;
  origStart: number[];
  origEnd: number[];
  turnId: string;
  turnIndex: number;
  isNarrative: boolean;
}

interface NormalizedBuffer {
  normText: string;
  bufStart: number[];
  bufEnd: number[];
  origStart: number[];
  origEnd: number[];
}

interface MappedToken {
  text: string;
  bufStart: number;
  bufEnd: number;
  origStart: number;
  origEnd: number;
}

interface BufferMatch {
  matchType: QuoteMatchType;
  score: number;
  bufStart: number;
  bufEnd: number;
  charStart: number;
  charEnd: number;
  verifiedQuote: string;
  turnId: string;
  turnIndex: number;
  isNarrative: boolean;
}

// ============================================================================
// QUOTE PRE-CLEANING
// ============================================================================

function stripOuterQuotes(input: string): string {
  let s = input.trim();
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['\u201C', '\u201D'],
    ['\u2018', '\u2019'],
  ];

  let changed = true;
  while (changed && s.length >= 2) {
    changed = false;
    for (const [open, close] of pairs) {
      if (s.startsWith(open) && s.endsWith(close)) {
        s = s.slice(open.length, s.length - close.length).trim();
        changed = true;
        break;
      }
    }
  }
  return s;
}

const ACCIDENTAL_PREFIX_PATTERNS: readonly RegExp[] = [
  /^(?:Transcript|Deposition|Depo|Statement|Testimony)\s*[12]\s*:\s*/i,
  /^T[12]\s*:\s*/i,
  /^(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?(?:\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)?\s*:\s*/i,
  /^(?:THE\s+WITNESS|WITNESS|THE\s+DEPONENT|DEPONENT|ANSWER|QUESTION)\s*[:.]\s*/i,
  /^[QA]\s*[:.]\s+/,
];

function cleanRequestedQuote(rawQuote: string): string {
  let s = rawQuote.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  s = stripOuterQuotes(s);

  // Strip up to 2 stacked prefixes (e.g. `Transcript 1: A: "..."`)
  for (let pass = 0; pass < 2; pass += 1) {
    let matchedPrefix = false;
    for (const re of ACCIDENTAL_PREFIX_PATTERNS) {
      if (re.test(s)) {
        s = s.replace(re, '').trim();
        matchedPrefix = true;
      }
    }
    if (matchedPrefix) {
      s = stripOuterQuotes(s);
    } else {
      break;
    }
  }

  // Strip accidental leading/trailing ellipses
  s = s.replace(/^(?:\u2026|\.{3})\s*/, '').replace(/\s*(?:\u2026|\.{3})$/, '').trim();
  s = stripOuterQuotes(s);
  return s;
}

// ============================================================================
// OFFSET-MAPPED BUFFER CONSTRUCTION
// ============================================================================

function findLineCleanOffset(line: TranscriptLine): number {
  const trimmedEndLen = line.rawText.trimEnd().length;
  const candidate = trimmedEndLen - line.cleanText.length;
  if (
    candidate >= 0 &&
    line.rawText.slice(candidate, trimmedEndLen) === line.cleanText
  ) {
    return line.charStart + candidate;
  }
  const idx = line.rawText.indexOf(line.cleanText);
  return line.charStart + (idx >= 0 ? idx : 0);
}

function buildTurnBuffers(
  transcript: ParsedTranscript,
  roleFilter: 'WITNESS' | 'QUESTION',
): MappedBuffer[] {
  const linesByTurn = new Map<string, TranscriptLine[]>();

  for (const line of transcript.lines) {
    if (!line.turnId || line.cleanText.length === 0) continue;
    const matchesRole =
      roleFilter === 'WITNESS'
        ? line.role === 'ANSWER' || line.role === 'NARRATIVE'
        : line.role === 'QUESTION';
    if (!matchesRole) continue;

    const bucket = linesByTurn.get(line.turnId);
    if (bucket) {
      bucket.push(line);
    } else {
      linesByTurn.set(line.turnId, [line]);
    }
  }

  const buffers: MappedBuffer[] = [];

  for (const turn of transcript.turns) {
    const lines = linesByTurn.get(turn.turnId);
    if (!lines || lines.length === 0) continue;

    const chars: string[] = [];
    const origStart: number[] = [];
    const origEnd: number[] = [];

    for (let li = 0; li < lines.length; li += 1) {
      const line = lines[li];
      const absStart = findLineCleanOffset(line);

      if (li > 0 && chars.length > 0) {
        const prevEnd = origEnd[origEnd.length - 1];
        chars.push(' ');
        origStart.push(prevEnd);
        origEnd.push(absStart);
      }

      for (let ci = 0; ci < line.cleanText.length; ci += 1) {
        chars.push(line.cleanText[ci]);
        origStart.push(absStart + ci);
        origEnd.push(absStart + ci + 1);
      }
    }

    if (chars.length > 0) {
      buffers.push({
        text: chars.join(''),
        origStart,
        origEnd,
        turnId: turn.turnId,
        turnIndex: turn.index,
        isNarrative: turn.question.length === 0,
      });
    }
  }

  return buffers;
}

// ============================================================================
// INDEX-PRESERVING NORMALIZER & TOKENIZER
// ============================================================================

function toAsciiQuoteChar(ch: string): string {
  switch (ch) {
    case '\u2018':
    case '\u2019':
    case '\u201A':
    case '\u201B':
    case '\u0060':
    case '\u00B4':
      return "'";
    case '\u201C':
    case '\u201D':
    case '\u201E':
    case '\u201F':
      return '"';
    default:
      return ch;
  }
}

function isAsciiAlpha(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isAsciiAlnum(ch: string): boolean {
  return isAsciiAlpha(ch) || isAsciiDigit(ch);
}

function normalizeBufferWithMap(buffer: MappedBuffer): NormalizedBuffer {
  const normChars: string[] = [];
  const bufStart: number[] = [];
  const bufEnd: number[] = [];
  const origStart: number[] = [];
  const origEnd: number[] = [];

  const text = buffer.text;
  const len = text.length;

  for (let i = 0; i < len; i += 1) {
    const ch = toAsciiQuoteChar(text[i]);

    if (isAsciiAlnum(ch)) {
      normChars.push(ch.toLowerCase());
      bufStart.push(i);
      bufEnd.push(i + 1);
      origStart.push(buffer.origStart[i]);
      origEnd.push(buffer.origEnd[i]);
      continue;
    }

    // Keep contractions ("didn't", "today's") and thousands separators ("50,000") joined
    const prev = i > 0 ? toAsciiQuoteChar(text[i - 1]) : '';
    const next = i + 1 < len ? toAsciiQuoteChar(text[i + 1]) : '';
    if (ch === "'" && isAsciiAlpha(prev) && isAsciiAlpha(next)) {
      continue;
    }
    if (ch === ',' && isAsciiDigit(prev) && isAsciiDigit(next)) {
      continue;
    }

    // Collapse any whitespace or punctuation into a single separating space
    if (normChars.length > 0 && normChars[normChars.length - 1] !== ' ') {
      normChars.push(' ');
      bufStart.push(i);
      bufEnd.push(i + 1);
      origStart.push(buffer.origStart[i]);
      origEnd.push(buffer.origEnd[i]);
    }
  }

  // Trim trailing synthetic space
  while (normChars.length > 0 && normChars[normChars.length - 1] === ' ') {
    normChars.pop();
    bufStart.pop();
    bufEnd.pop();
    origStart.pop();
    origEnd.pop();
  }

  return {
    normText: normChars.join(''),
    bufStart,
    bufEnd,
    origStart,
    origEnd,
  };
}

function normalizePlainString(input: string): string {
  const normChars: string[] = [];
  const len = input.length;

  for (let i = 0; i < len; i += 1) {
    const ch = toAsciiQuoteChar(input[i]);

    if (isAsciiAlnum(ch)) {
      normChars.push(ch.toLowerCase());
      continue;
    }

    const prev = i > 0 ? toAsciiQuoteChar(input[i - 1]) : '';
    const next = i + 1 < len ? toAsciiQuoteChar(input[i + 1]) : '';
    if (ch === "'" && isAsciiAlpha(prev) && isAsciiAlpha(next)) {
      continue;
    }
    if (ch === ',' && isAsciiDigit(prev) && isAsciiDigit(next)) {
      continue;
    }

    if (normChars.length > 0 && normChars[normChars.length - 1] !== ' ') {
      normChars.push(' ');
    }
  }

  while (normChars.length > 0 && normChars[normChars.length - 1] === ' ') {
    normChars.pop();
  }

  return normChars.join('');
}

function tokenizeNormalizedBuffer(normBuf: NormalizedBuffer): MappedToken[] {
  const tokens: MappedToken[] = [];
  const s = normBuf.normText;
  const len = s.length;
  let i = 0;

  while (i < len) {
    while (i < len && s[i] === ' ') i += 1;
    if (i >= len) break;

    const start = i;
    while (i < len && s[i] !== ' ') i += 1;
    const end = i;

    tokens.push({
      text: s.slice(start, end),
      bufStart: normBuf.bufStart[start],
      bufEnd: normBuf.bufEnd[end - 1],
      origStart: normBuf.origStart[start],
      origEnd: normBuf.origEnd[end - 1],
    });
  }

  return tokens;
}

// ============================================================================
// 3-TIER MATCHING ENGINE (EXACT -> NORMALIZED -> FUZZY SLIDING WINDOW)
// ============================================================================

function isWordBoundaryInRaw(text: string, start: number, end: number): boolean {
  const beforeOk = start === 0 || !isAsciiAlnum(text[start - 1]);
  const afterOk = end === text.length || !isAsciiAlnum(text[end]);
  return beforeOk && afterOk;
}

function snapTrailingPunctuation(
  cleanedQuote: string,
  buffer: MappedBuffer,
  bufEnd: number,
): { bufEnd: number; charEnd: number } {
  const quoteLast = cleanedQuote[cleanedQuote.length - 1];
  if (
    (quoteLast === '.' || quoteLast === '?' || quoteLast === '!') &&
    bufEnd < buffer.text.length
  ) {
    const nextChar = buffer.text[bufEnd];
    if (nextChar === '.' || nextChar === '?' || nextChar === '!') {
      const snappedEnd = bufEnd + 1;
      return { bufEnd: snappedEnd, charEnd: buffer.origEnd[snappedEnd - 1] };
    }
  }
  return { bufEnd, charEnd: buffer.origEnd[bufEnd - 1] };
}

function findExactMatch(cleanedQuote: string, buffer: MappedBuffer): BufferMatch | null {
  if (cleanedQuote.length === 0 || buffer.text.length === 0) return null;

  let searchFrom = 0;
  let firstNonBoundaryIdx = -1;

  while (searchFrom <= buffer.text.length - cleanedQuote.length) {
    const idx = buffer.text.indexOf(cleanedQuote, searchFrom);
    if (idx === -1) break;

    const end = idx + cleanedQuote.length;
    if (isWordBoundaryInRaw(buffer.text, idx, end)) {
      return {
        matchType: 'EXACT',
        score: 1.0,
        bufStart: idx,
        bufEnd: end,
        charStart: buffer.origStart[idx],
        charEnd: buffer.origEnd[end - 1],
        verifiedQuote: buffer.text.slice(idx, end),
        turnId: buffer.turnId,
        turnIndex: buffer.turnIndex,
        isNarrative: buffer.isNarrative,
      };
    }

    if (firstNonBoundaryIdx === -1) {
      firstNonBoundaryIdx = idx;
    }
    searchFrom = idx + 1;
  }

  // Allow non-boundary exact substring only for longer phrases (prevents "No" matching "Nothing")
  if (firstNonBoundaryIdx !== -1 && cleanedQuote.length >= 12) {
    const idx = firstNonBoundaryIdx;
    const end = idx + cleanedQuote.length;
    return {
      matchType: 'EXACT',
      score: 1.0,
      bufStart: idx,
      bufEnd: end,
      charStart: buffer.origStart[idx],
      charEnd: buffer.origEnd[end - 1],
      verifiedQuote: buffer.text.slice(idx, end),
      turnId: buffer.turnId,
      turnIndex: buffer.turnIndex,
      isNarrative: buffer.isNarrative,
    };
  }

  return null;
}

function findNormalizedMatch(
  cleanedQuote: string,
  normQuote: string,
  buffer: MappedBuffer,
  normBuf: NormalizedBuffer,
): BufferMatch | null {
  if (normQuote.length === 0 || normBuf.normText.length === 0) return null;

  const haystack = normBuf.normText;
  let searchFrom = 0;

  while (searchFrom <= haystack.length - normQuote.length) {
    const idx = haystack.indexOf(normQuote, searchFrom);
    if (idx === -1) break;

    const end = idx + normQuote.length;
    const leftOk = idx === 0 || haystack[idx - 1] === ' ';
    const rightOk = end === haystack.length || haystack[end] === ' ';

    if (leftOk && rightOk) {
      const rawBufStart = normBuf.bufStart[idx];
      const rawBufEnd = normBuf.bufEnd[end - 1];
      const snapped = snapTrailingPunctuation(cleanedQuote, buffer, rawBufEnd);

      return {
        matchType: 'NORMALIZED',
        score: 0.95,
        bufStart: rawBufStart,
        bufEnd: snapped.bufEnd,
        charStart: normBuf.origStart[idx],
        charEnd: snapped.charEnd,
        verifiedQuote: buffer.text.slice(rawBufStart, snapped.bufEnd),
        turnId: buffer.turnId,
        turnIndex: buffer.turnIndex,
        isNarrative: buffer.isNarrative,
      };
    }

    searchFrom = idx + 1;
  }

  return null;
}

function computeMultisetDice(
  qCounts: Map<string, number>,
  qLen: number,
  windowTokens: readonly string[],
): number {
  if (qLen === 0 || windowTokens.length === 0) return 0;

  const remaining = new Map(qCounts);
  let intersection = 0;
  for (const tok of windowTokens) {
    const avail = remaining.get(tok);
    if (avail !== undefined && avail > 0) {
      intersection += 1;
      remaining.set(tok, avail - 1);
    }
  }
  return (2 * intersection) / (qLen + windowTokens.length);
}

function computeTokenLcsLength(a: readonly string[], b: readonly string[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) return 0;

  // Space-optimized O(min(m, n)) DP
  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);

  for (let i = 1; i <= m; i += 1) {
    const ai = a[i - 1];
    curr[0] = 0;
    for (let j = 1; j <= n; j += 1) {
      if (ai === b[j - 1]) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
      }
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[n];
}

function buildFrequencyMap(tokens: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return counts;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function findFuzzyMatch(
  cleanedQuote: string,
  normQuote: string,
  buffer: MappedBuffer,
  normBuf: NormalizedBuffer,
): BufferMatch | null {
  const qTokens = normQuote.length > 0 ? normQuote.split(' ') : [];
  const docTokens = tokenizeNormalizedBuffer(normBuf);

  const m = qTokens.length;
  const n = docTokens.length;
  if (m === 0 || n === 0) return null;

  const qCounts = buildFrequencyMap(qTokens);
  const qContentTokens = qTokens.filter((t) => !FUNCTION_STOPWORDS.has(t));
  const qContentCounts = buildFrequencyMap(qContentTokens);

  const minWin = Math.max(1, Math.floor(m * 0.7));
  const maxWin = Math.min(n, Math.max(minWin, Math.ceil(m * 1.4)));

  const candidateLengths: number[] = [];
  if (n < minWin) {
    candidateLengths.push(n);
  } else {
    for (let w = minWin; w <= maxWin; w += 1) {
      candidateLengths.push(w);
    }
  }

  let bestScore = -1;
  let bestStart = 0;
  let bestEnd = 0;
  let bestLenDiff = Number.POSITIVE_INFINITY;

  const docTokenTexts = docTokens.map((t) => t.text);

  for (const wLen of candidateLengths) {
    const lenDiff = Math.abs(wLen - m);
    for (let start = 0; start + wLen <= n; start += 1) {
      const windowSlice = docTokenTexts.slice(start, start + wLen);

      let score: number;
      const dice = computeMultisetDice(qCounts, m, windowSlice);
      if (dice < 0.2) {
        score = dice;
      } else {
        const lcsLen = computeTokenLcsLength(qTokens, windowSlice);
        const lcsRatio = (2 * lcsLen) / (m + wLen);

        if (qContentTokens.length > 0) {
          const wContentTokens = windowSlice.filter((t) => !FUNCTION_STOPWORDS.has(t));
          const contentDice = computeMultisetDice(
            qContentCounts,
            qContentTokens.length,
            wContentTokens,
          );
          if (contentDice === 0) {
            score = 0;
          } else {
            score = 0.4 * dice + 0.45 * lcsRatio + 0.15 * contentDice;
            if (qContentTokens.length >= 2 && contentDice < 0.35) {
              score = Math.min(score, contentDice * 1.4);
            }
          }
        } else {
          score = 0.45 * dice + 0.55 * lcsRatio;
        }
      }

      const capped = Math.min(MAX_FUZZY_SCORE, round3(score));
      const isBetter =
        capped > bestScore + 1e-6 ||
        (Math.abs(capped - bestScore) <= 1e-6 && lenDiff < bestLenDiff);

      if (isBetter) {
        bestScore = capped;
        bestStart = start;
        bestEnd = start + wLen;
        bestLenDiff = lenDiff;
      }
    }
  }

  if (bestScore <= 0 || bestEnd <= bestStart) return null;

  const firstTok = docTokens[bestStart];
  const lastTok = docTokens[bestEnd - 1];
  const snapped = snapTrailingPunctuation(cleanedQuote, buffer, lastTok.bufEnd);

  return {
    matchType: bestScore >= FUZZY_ACCEPT_THRESHOLD ? 'FUZZY' : 'UNGROUNDED',
    score: bestScore,
    bufStart: firstTok.bufStart,
    bufEnd: snapped.bufEnd,
    charStart: firstTok.origStart,
    charEnd: snapped.charEnd,
    verifiedQuote: buffer.text.slice(firstTok.bufStart, snapped.bufEnd),
    turnId: buffer.turnId,
    turnIndex: buffer.turnIndex,
    isNarrative: buffer.isNarrative,
  };
}

function matchInBuffer(
  cleanedQuote: string,
  normQuote: string,
  buffer: MappedBuffer,
): BufferMatch | null {
  // Tier 1: Exact verbatim substring match
  const exact = findExactMatch(cleanedQuote, buffer);
  if (exact) return exact;

  // Tier 2: Case- & punctuation-insensitive normalized match
  const normBuf = normalizeBufferWithMap(buffer);
  const normalized = findNormalizedMatch(cleanedQuote, normQuote, buffer, normBuf);
  if (normalized) return normalized;

  // Tier 3: Token-level sliding window (Dice-Sørensen + LCS)
  return findFuzzyMatch(cleanedQuote, normQuote, buffer, normBuf);
}

// ============================================================================
// TURN RESOLUTION & SPAN-TO-CITATION ALIGNMENT
// ============================================================================

function findPreferredBuffer(
  buffers: readonly MappedBuffer[],
  preferredTurnId: string | null | undefined,
): MappedBuffer | null {
  if (!preferredTurnId) return null;
  const trimmed = preferredTurnId.trim();
  if (!trimmed) return null;

  const exact = buffers.find((b) => b.turnId === trimmed);
  if (exact) return exact;

  const lower = trimmed.toLowerCase();
  const ci = buffers.find((b) => b.turnId.toLowerCase() === lower);
  if (ci) return ci;

  // Accept numeric/prefix variants such as "Q3", "A3", "turn_3", "3" -> "T3"
  const numMatch = /(\d+)$/.exec(trimmed);
  if (numMatch) {
    const canonical = `T${Number(numMatch[1])}`;
    return buffers.find((b) => b.turnId === canonical) ?? null;
  }

  return null;
}

function pickBestAcrossBuffers(
  cleanedQuote: string,
  normQuote: string,
  buffers: readonly MappedBuffer[],
  preferredTurnId?: string | null,
): BufferMatch | null {
  let best: BufferMatch | null = null;

  for (const buffer of buffers) {
    const candidate = matchInBuffer(cleanedQuote, normQuote, buffer);
    if (!candidate) continue;

    if (
      !best ||
      candidate.score > best.score + 1e-6 ||
      (Math.abs(candidate.score - best.score) <= 1e-6 &&
        preferredTurnId != null &&
        candidate.turnId === preferredTurnId &&
        best.turnId !== preferredTurnId)
    ) {
      best = candidate;
    }

    // Short-circuit if exact match found on preferred turn
    if (
      best.matchType === 'EXACT' &&
      (preferredTurnId == null || best.turnId === preferredTurnId)
    ) {
      break;
    }
  }

  return best;
}

interface SpanLocation {
  lineStart: number;
  lineEnd: number;
  pageStart: number | null;
  pageEnd: number | null;
  citation: string;
}

function resolveSpanLocation(
  transcript: ParsedTranscript,
  charStart: number,
  charEnd: number,
  turnId: string,
  turnIndex: number,
  isNarrative: boolean,
): SpanLocation {
  const overlappingTurnWitnessLines = transcript.lines.filter(
    (line) =>
      line.turnId === turnId &&
      (line.role === 'ANSWER' || line.role === 'NARRATIVE') &&
      line.charEnd > charStart &&
      line.charStart < charEnd,
  );

  const overlappingLines =
    overlappingTurnWitnessLines.length > 0
      ? overlappingTurnWitnessLines
      : transcript.lines.filter(
          (line) => line.charEnd > charStart && line.charStart < charEnd,
        );

  if (overlappingLines.length === 0) {
    const turn = transcript.turns.find((t) => t.turnId === turnId);
    const lineStart = turn ? turn.lineStart : 1;
    const lineEnd = turn ? turn.lineEnd : lineStart;
    const pageStart = turn ? turn.pageStart : null;
    const pageEnd = turn ? turn.pageEnd : null;
    return {
      lineStart,
      lineEnd,
      pageStart,
      pageEnd,
      citation: formatCitation({
        pageStart,
        pageEnd,
        lineStart,
        lineEnd,
        turnIndex,
        isNarrative,
      }),
    };
  }

  const first = overlappingLines[0];
  const last = overlappingLines[overlappingLines.length - 1];
  const lineStart = first.lineNumber;
  const lineEnd = last.lineNumber;
  const pageStart = first.pageNumber;
  const pageEnd = last.pageNumber;

  return {
    lineStart,
    lineEnd,
    pageStart,
    pageEnd,
    citation: formatCitation({
      pageStart,
      pageEnd,
      lineStart,
      lineEnd,
      turnIndex,
      isNarrative,
    }),
  };
}

function buildUngroundedResult(
  requestedQuote: string,
  options: { questionLeakage?: boolean; transcriptSwap?: boolean } = {},
): QuoteGroundingResult {
  const questionLeakage = options.questionLeakage ?? false;
  const transcriptSwap = options.transcriptSwap ?? false;

  let citation = 'Not found in transcript';
  if (questionLeakage) {
    citation = 'From a question, not an answer';
  } else if (transcriptSwap) {
    citation = 'From the other deposition';
  }

  return {
    requestedQuote,
    verifiedQuote: '',
    matchType: 'UNGROUNDED',
    groundingScore: 0,
    charStart: -1,
    charEnd: -1,
    lineStart: 0,
    lineEnd: 0,
    pageStart: null,
    pageEnd: null,
    citation,
    turnId: null,
    questionLeakage,
    transcriptSwap,
  };
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Grounds a candidate witness quote against `targetTranscript` using a strict
 * 3-tier witness-answer matcher (`EXACT` -> `NORMALIZED` -> `FUZZY`), enforcing:
 * - Witness-answer isolation (never grounds against headers, questions, or objections)
 * - Preferred turn alignment with full-transcript recovery for misaligned turn IDs
 * - Question-Leakage Guard (`questionLeakage = true` when matching attorney `Q:` spans)
 * - Cross-Transcript Swap Guard (`transcriptSwap = true` when matching `otherTranscript`)
 * - Exact character offset (`charStart..charEnd`), line/page bounds, and formal citation
 */
export function groundQuote(
  requestedQuote: string,
  targetTranscript: ParsedTranscript,
  otherTranscript: ParsedTranscript,
  preferredTurnId?: string | null,
): QuoteGroundingResult {
  const cleanedQuote = cleanRequestedQuote(requestedQuote);
  if (cleanedQuote.length === 0) {
    return buildUngroundedResult(requestedQuote);
  }

  const normQuote = normalizePlainString(cleanedQuote);
  const targetWitnessBuffers = buildTurnBuffers(targetTranscript, 'WITNESS');

  // 1. Prefer cited turn first; fast-accept if score >= 0.85
  const preferredBuffer = findPreferredBuffer(targetWitnessBuffers, preferredTurnId);
  let bestTargetMatch: BufferMatch | null = null;

  if (preferredBuffer) {
    const preferredMatch = matchInBuffer(cleanedQuote, normQuote, preferredBuffer);
    if (preferredMatch) {
      bestTargetMatch = preferredMatch;
      if (preferredMatch.score >= PREFERRED_FAST_ACCEPT_THRESHOLD) {
        const loc = resolveSpanLocation(
          targetTranscript,
          preferredMatch.charStart,
          preferredMatch.charEnd,
          preferredMatch.turnId,
          preferredMatch.turnIndex,
          preferredMatch.isNarrative,
        );
        return {
          requestedQuote,
          verifiedQuote: preferredMatch.verifiedQuote,
          matchType: preferredMatch.matchType,
          groundingScore: preferredMatch.score,
          charStart: preferredMatch.charStart,
          charEnd: preferredMatch.charEnd,
          lineStart: loc.lineStart,
          lineEnd: loc.lineEnd,
          pageStart: loc.pageStart,
          pageEnd: loc.pageEnd,
          citation: loc.citation,
          turnId: preferredMatch.turnId,
          questionLeakage: false,
          transcriptSwap: false,
        };
      }
    }
  }

  // 2. Scan all witness turns in targetTranscript to recover misaligned turn IDs
  const fullTargetMatch = pickBestAcrossBuffers(
    cleanedQuote,
    normQuote,
    targetWitnessBuffers,
    preferredBuffer?.turnId ?? null,
  );
  if (
    fullTargetMatch &&
    (!bestTargetMatch || fullTargetMatch.score > bestTargetMatch.score + 1e-6)
  ) {
    bestTargetMatch = fullTargetMatch;
  }

  // 3. Accept verified witness match if >= 0.60
  if (bestTargetMatch && bestTargetMatch.score >= FUZZY_ACCEPT_THRESHOLD) {
    const loc = resolveSpanLocation(
      targetTranscript,
      bestTargetMatch.charStart,
      bestTargetMatch.charEnd,
      bestTargetMatch.turnId,
      bestTargetMatch.turnIndex,
      bestTargetMatch.isNarrative,
    );
    return {
      requestedQuote,
      verifiedQuote: bestTargetMatch.verifiedQuote,
      matchType: bestTargetMatch.matchType,
      groundingScore: bestTargetMatch.score,
      charStart: bestTargetMatch.charStart,
      charEnd: bestTargetMatch.charEnd,
      lineStart: loc.lineStart,
      lineEnd: loc.lineEnd,
      pageStart: loc.pageStart,
      pageEnd: loc.pageEnd,
      citation: loc.citation,
      turnId: bestTargetMatch.turnId,
      questionLeakage: false,
      transcriptSwap: false,
    };
  }

  const bestTargetScore = bestTargetMatch ? bestTargetMatch.score : 0;

  // 4. Question-Leakage Guard: failed witness answers (< 0.60) but matches QUESTION (>= 0.80)
  const targetQuestionBuffers = buildTurnBuffers(targetTranscript, 'QUESTION');
  if (targetQuestionBuffers.length > 0) {
    const bestQuestionMatch = pickBestAcrossBuffers(
      cleanedQuote,
      normQuote,
      targetQuestionBuffers,
      preferredBuffer?.turnId ?? null,
    );
    if (bestQuestionMatch && bestQuestionMatch.score >= LEAKAGE_AND_SWAP_MIN_MATCH) {
      return buildUngroundedResult(requestedQuote, { questionLeakage: true });
    }
  }

  // 5. Cross-Transcript Swap Guard: failed target (< 0.55) but matches otherTranscript (>= 0.80)
  if (bestTargetScore < SWAP_GUARD_TARGET_MAX) {
    const otherWitnessBuffers = buildTurnBuffers(otherTranscript, 'WITNESS');
    if (otherWitnessBuffers.length > 0) {
      const bestOtherMatch = pickBestAcrossBuffers(
        cleanedQuote,
        normQuote,
        otherWitnessBuffers,
      );
      if (bestOtherMatch && bestOtherMatch.score >= LEAKAGE_AND_SWAP_MIN_MATCH) {
        return buildUngroundedResult(requestedQuote, { transcriptSwap: true });
      }
    }
  }

  // 6. Plain hallucination / ungrounded quote
  return buildUngroundedResult(requestedQuote);
}
