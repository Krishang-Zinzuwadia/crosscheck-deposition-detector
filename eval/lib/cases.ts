import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parseTranscript } from '@/engine/parser';
import type { ParsedTranscript } from '@/engine/types';
import { normalizeQuote } from './match';
import type { ExpectedItem } from './metrics';

export const EvalCaseSchema = z.object({
  id: z.string().min(1),
  title: z.string().default(''),
  format: z.string().default(''),
  transcript1: z.string().min(1),
  transcript2: z.string().min(1),
  expected: z.array(
    z.object({
      type: z.enum(['DIRECT', 'INFERENTIAL', 'FALSE_POSITIVE']),
      t1: z.string().min(1),
      t2: z.string().min(1),
      why: z.string().default(''),
    }),
  ),
});

export interface LoadedCase {
  file: string;
  id: string;
  title: string;
  format: string;
  transcript1: string;
  transcript2: string;
  expected: ExpectedItem[];
  /** Problems with the labels themselves (quote not found in a single witness answer, etc.). */
  labelWarnings: string[];
}

export interface CaseLoadError {
  file: string;
  message: string;
}

interface Location {
  turnId: string | null;
  where: 'answer' | 'question' | 'other-transcript' | 'nowhere';
}

function phraseIn(haystack: string, needleNorm: string): boolean {
  return ` ${normalizeQuote(haystack)} `.includes(` ${needleNorm} `);
}

/** Finds the single witness answer that contains `quote` (exact first, then normalised). */
function locateLabelQuote(quote: string, target: ParsedTranscript, other: ParsedTranscript): Location {
  const exact = target.turns.find((t) => t.answer.includes(quote));
  if (exact) return { turnId: exact.turnId, where: 'answer' };
  const nq = normalizeQuote(quote);
  const loose = target.turns.find((t) => phraseIn(t.answer, nq));
  if (loose) return { turnId: loose.turnId, where: 'answer' };
  if (target.turns.some((t) => phraseIn(t.question, nq))) return { turnId: null, where: 'question' };
  if (other.turns.some((t) => phraseIn(t.answer, nq))) return { turnId: null, where: 'other-transcript' };
  return { turnId: null, where: 'nowhere' };
}

function describeMiss(side: 't1' | 't2', loc: Location): string {
  const dep = side === 't1' ? 'transcript1' : 'transcript2';
  switch (loc.where) {
    case 'question':
      return `${side} appears in a question of ${dep}, not in a witness answer`;
    case 'other-transcript':
      return `${side} is not in any witness answer of ${dep} but appears in the other transcript`;
    default:
      return `${side} not found within a single witness answer of ${dep} (as joined by the parser)`;
  }
}

/** Parses a case and locates every labelled quote; returns the label warnings and turn ids. */
export function prepareExpected(
  transcript1: string,
  transcript2: string,
  expected: Array<{ type: ExpectedItem['type']; t1: string; t2: string; why: string }>,
): { expected: ExpectedItem[]; warnings: string[] } {
  // Same labels the analyze route uses.
  const p1 = parseTranscript(transcript1, 'Deposition 1');
  const p2 = parseTranscript(transcript2, 'Deposition 2');
  const warnings: string[] = [];

  const items = expected.map((e, i) => {
    const l1 = locateLabelQuote(e.t1, p1, p2);
    const l2 = locateLabelQuote(e.t2, p2, p1);
    if (l1.where !== 'answer') warnings.push(`#${i + 1} ${e.type}: ${describeMiss('t1', l1)}: "${e.t1}"`);
    if (l2.where !== 'answer') warnings.push(`#${i + 1} ${e.type}: ${describeMiss('t2', l2)}: "${e.t2}"`);
    return { type: e.type, t1: e.t1, t2: e.t2, why: e.why, t1TurnId: l1.turnId, t2TurnId: l2.turnId };
  });

  return { expected: items, warnings };
}

export function loadCases(dir: string, filter?: string): { cases: LoadedCase[]; errors: CaseLoadError[] } {
  const errors: CaseLoadError[] = [];
  if (!fs.existsSync(dir)) {
    return { cases: [], errors: [{ file: dir, message: 'case directory does not exist' }] };
  }

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort((a, b) => a.localeCompare(b));

  const cases: LoadedCase[] = [];
  const seenIds = new Map<string, string>();

  for (const file of files) {
    const full = path.join(dir, file);
    // With a filter, load errors only matter for files the filter could select.
    const report = (message: string) => {
      if (!filter || file.includes(filter)) errors.push({ file, message });
    };
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      report(`invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const parsed = EvalCaseSchema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 5)
        .map((iss) => `${iss.path.join('.') || '(root)'}: ${iss.message}`)
        .join('; ');
      report(`schema: ${issues}`);
      continue;
    }
    const c = parsed.data;
    if (filter && !c.id.includes(filter) && !file.includes(filter)) continue;

    const previous = seenIds.get(c.id);
    if (previous) {
      errors.push({ file, message: `duplicate case id "${c.id}" (also in ${previous})` });
      continue;
    }
    seenIds.set(c.id, file);

    const { expected, warnings } = prepareExpected(c.transcript1, c.transcript2, c.expected);
    cases.push({
      file,
      id: c.id,
      title: c.title,
      format: c.format,
      transcript1: c.transcript1,
      transcript2: c.transcript2,
      expected,
      labelWarnings: warnings,
    });
  }

  return { cases, errors };
}
