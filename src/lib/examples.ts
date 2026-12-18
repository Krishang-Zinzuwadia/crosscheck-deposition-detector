import type { SampleCase } from '@/engine/types';

/**
 * One plain-English line per example, written for a litigator rather than a
 * test suite. Falls back to the case's own description for unknown ids.
 */
const BLURBS: Record<string, string> = {
  'state-v-webb':
    'Criminal alibi. His account of the night of November 3 changes between depositions six months apart.',
  'apex-v-vance':
    'Corporate fraud. A $50,000 payment becomes $185,000, alongside harmless rounding of times and amounts.',
  'mercer-v-st-jude':
    'Medical malpractice. A surgeon’s whereabouts during an operation, and when he learned of a reaction.',
  'horizon-logistics-control':
    'Bankruptcy. A consistent witness whose small differences in times and amounts should not be flagged.',
  'sterling-bank-morales':
    'Bank fraud. A court reporter’s transcript with page and line numbers and attorney objections.',
};

export function exampleBlurb(example: SampleCase): string {
  return BLURBS[example.id] ?? example.description;
}

/** "State v. Webb" from "State v. Webb - Marcus Webb". */
export function exampleCaseName(example: SampleCase): string {
  return example.shortTitle || example.title.split(' - ')[0] || example.title;
}

export function findExampleByText(
  examples: SampleCase[],
  earlier: string,
  later: string,
): SampleCase | null {
  const a = earlier.trim();
  const b = later.trim();
  return examples.find((e) => e.transcript1.trim() === a && e.transcript2.trim() === b) ?? null;
}
