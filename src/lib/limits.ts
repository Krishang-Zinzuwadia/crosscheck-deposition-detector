import { MAX_TRANSCRIPT_CHARS } from '@/engine/types';

/** A typical deposition page holds roughly 1,500 to 1,700 characters. */
const CHARS_PER_PAGE = 1_650;

export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

/** A rough page count for a number of characters, to the nearest ten pages. */
export function approxPages(chars: number): number {
  return Math.max(10, Math.round(chars / CHARS_PER_PAGE / 10) * 10);
}

/** "up to 250,000 characters, about 150 pages" */
export const LIMIT_PHRASE = `up to ${formatCount(MAX_TRANSCRIPT_CHARS)} characters, about ${approxPages(MAX_TRANSCRIPT_CHARS)} pages`;

export function isOverLimit(text: string): boolean {
  return text.length > MAX_TRANSCRIPT_CHARS;
}

/** One line for under a deposition box that is over the limit. */
export function overLimitNote(text: string): string | null {
  if (!isOverLimit(text)) return null;
  return `Too long: ${formatCount(text.length)} characters, about ${approxPages(text.length)} pages. The limit is ${formatCount(MAX_TRANSCRIPT_CHARS)} characters, about ${approxPages(MAX_TRANSCRIPT_CHARS)} pages.`;
}

/**
 * The message shown instead of running a comparison when either deposition
 * is over the limit, or null when both fit.
 */
export function sizeProblem(earlier: string, later: string): string | null {
  const earlierOver = isOverLimit(earlier);
  const laterOver = isOverLimit(later);
  if (!earlierOver && !laterOver) return null;

  const limit = `CrossCheck can compare ${LIMIT_PHRASE}, per deposition. Remove pages you do not need, then compare.`;
  if (earlierOver && laterOver) {
    return `Both depositions are too long (${formatCount(earlier.length)} and ${formatCount(later.length)} characters). ${limit}`;
  }
  const which = earlierOver ? 'earlier' : 'later';
  const length = earlierOver ? earlier.length : later.length;
  return `The ${which} deposition is too long: ${formatCount(length)} characters, about ${approxPages(length)} pages. ${limit}`;
}
