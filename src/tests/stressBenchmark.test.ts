import { describe, it, expect } from 'vitest';
import { runVerificationPipeline } from '@/engine/pipeline';
import type { LlmCandidate, ContradictionType } from '@/engine/types';

/**
 * Deterministic seeded PRNG (Mulberry32) so our 150-case randomized benchmark
 * is 100% reproducible across every run while thoroughly fuzzing names, dates,
 * times, currencies, durations, hedges, phrasing, and adversarial LLM errors.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

const WITNESSES = [
  'Marcus Webb',
  'Julian Vance',
  'Elena Rostova',
  'Carlos Morales',
  'Priya Nair',
  'David Kowalski',
  'Hannah Lindqvist',
  'Trevor Okafor',
  'Rachel Goldstein',
  'Kenji Takahashi',
] as const;

const ASSOCIATES = [
  'Daniel Cho',
  'Victor Halvorsen',
  'Nadia Al-Mansoor',
  'Owen Gallagher',
  'Simone Beaulieu',
  'Mateo Delgado',
  'Claire Whitman',
  'Rajesh Subramanian',
] as const;

const LOCATIONS = [
  'Hargrove Street',
  'Mercer Avenue',
  'Oakridge Boulevard',
  'Bayside Terminal',
  'Caldwell Industrial Park',
  'Cedar Point Road',
] as const;

const MONTHS_EARLY = ['January', 'February', 'March', 'April', 'May'] as const;
const MONTHS_LATE = ['August', 'September', 'October', 'November', 'December'] as const;

interface SyntheticBenchmarkCase {
  id: string;
  bucket:
    | 'DIRECT_ALIBI'
    | 'DIRECT_KNOWLEDGE'
    | 'INFERENTIAL_TEMPORAL'
    | 'INFERENTIAL_SCOPE'
    | 'FP_CLOCK_TOLERANCE'
    | 'FP_NUMERIC_DURATION_TOLERANCE'
    | 'FP_COMPATIBLE_CONSISTENT'
    | 'FP_HALLUCINATION_LEAKAGE';
  transcript1: string;
  transcript2: string;
  candidate: LlmCandidate;
  expectedType: ContradictionType;
  expectOverride?: boolean;
}

function makeCandidate(
  overrides: Partial<LlmCandidate> &
    Pick<
      LlmCandidate,
      | 'id'
      | 'topic'
      | 't1Quote'
      | 't2Quote'
      | 'candidateType'
      | 'contradictionMechanism'
      | 'subjectEntity'
    >
): LlmCandidate {
  return {
    t1TurnId: 'T1',
    t2TurnId: 'T1',
    t1ContextQuestion: null,
    t2ContextQuestion: null,
    inferenceChain: {
      premise1: overrides.t1Quote,
      premise2: overrides.t2Quote,
      bridgingAssumption: null,
      conflictConclusion: 'Sworn testimony conflict evaluation.',
    },
    legalSignificance: 'Material sworn testimony audit point.',
    impeachmentScript: {
      commit: 'You testified under oath in your second deposition to this version, correct?',
      credit: 'Earlier, under oath with counsel present, your memory was fresher, correct?',
      confront: 'Yet in your prior deposition you stated the exact opposite on the record.',
    },
    ...overrides,
  };
}

function generate150Cases(seed = 20261215): SyntheticBenchmarkCase[] {
  const rng = createRng(seed);
  const cases: SyntheticBenchmarkCase[] = [];

  // 1. 20 Direct Alibi & Location Contradictions
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const m1 = pick(rng, MONTHS_EARLY);
    const m2 = pick(rng, MONTHS_LATE);
    const day = randInt(rng, 2, 26);
    const depHour = randInt(rng, 6, 9);
    const absolutist = pick(rng, [
      'I was at home all evening and never left the house.',
      'I stayed home all night without stepping out once.',
      'I was at home the entire time watching television.',
    ]);
    const departure = pick(rng, [
      `I went out briefly to grab groceries around ${depHour}:30pm.`,
      `I stepped out around ${depHour}:15pm and drove to the store.`,
      `I left the house at ${depHour}:20pm to meet someone in the parking lot.`,
    ]);
    const q1 = `Where were you on the evening of ${m1} ${day}?`;
    const q2 = `Walk me through the evening of ${m1} ${day} again.`;
    const t1 = `Deposition of ${witness} — ${m1} ${day}, 2024\n\nQ: ${q1}\nA: ${absolutist}`;
    const t2 = `Deposition of ${witness} — ${m2} ${day}, 2024\n\nQ: ${q2}\nA: ${departure}`;

    cases.push({
      id: `bench-direct-alibi-${i + 1}`,
      bucket: 'DIRECT_ALIBI',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'DIRECT',
      candidate: makeCandidate({
        id: `c-alibi-${i + 1}`,
        topic: `Evening Alibi on ${m1} ${day}`,
        t1Quote: absolutist,
        t2Quote: departure,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        subjectEntity: `${m1} ${day} evening whereabouts`,
      }),
    });
  }

  // 2. 20 Direct Knowledge & Denial Reversals
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const assoc = pick(rng, ASSOCIATES);
    const m1 = pick(rng, MONTHS_EARLY);
    const m2 = pick(rng, MONTHS_LATE);
    const denial = pick(rng, [
      `No, never. I had never heard of ${assoc} before this lawsuit started.`,
      `No. I never signed any non-disclosure agreement with ${assoc}.`,
      `No, never. I never authorized any payment to ${assoc}.`,
    ]);
    const admission = denial.includes('heard of')
      ? `I knew of ${assoc}. We had mutual friends in the industry.`
      : denial.includes('signed')
        ? `I signed the confidentiality agreement with ${assoc} on June 4th.`
        : `I authorized the wire transfer to ${assoc} that quarter.`;
    const q1 = `Did you know or deal with ${assoc} before the incident?`;
    const q2 = `Regarding ${assoc}, what was your prior connection?`;
    const t1 = `Deposition of ${witness} — ${m1} 10, 2024\n\nQ: ${q1}\nA: ${denial}`;
    const t2 = `Deposition of ${witness} — ${m2} 14, 2024\n\nQ: ${q2}\nA: ${admission}`;

    cases.push({
      id: `bench-direct-knowledge-${i + 1}`,
      bucket: 'DIRECT_KNOWLEDGE',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'DIRECT',
      candidate: makeCandidate({
        id: `c-know-${i + 1}`,
        topic: `Prior Dealings with ${assoc}`,
        t1Quote: denial,
        t2Quote: admission,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: denial.includes('heard of')
          ? 'KNOWLEDGE_REVERSAL'
          : 'EXPLICIT_NEGATION',
        subjectEntity: assoc,
      }),
    });
  }

  // 3. 20 Inferential Temporal Shifts (LLM deliberately mislabels as DIRECT -> must override to INFERENTIAL!)
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const earlyHour = randInt(rng, 8, 10);
    const lateHour = earlyHour + randInt(rng, 2, 3);
    const lateLabel = lateHour === 12 ? 'Midnight maybe' : `Around ${lateHour}:00pm maybe`;
    const a1 = `Around ${earlyHour}, maybe ${earlyHour}:15pm. I was tired from work.`;
    const a2 = `It was late. ${lateLabel}. I had trouble sleeping that night.`;
    const q1 = 'What time did you go to sleep that night?';
    const q2 = 'When did you finally go to sleep that evening?';
    const t1 = `Deposition of ${witness} — March 12, 2024\n\nQ: ${q1}\nA: ${a1}`;
    const t2 = `Deposition of ${witness} — October 19, 2024\n\nQ: ${q2}\nA: ${a2}`;

    cases.push({
      id: `bench-inf-temporal-${i + 1}`,
      bucket: 'INFERENTIAL_TEMPORAL',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'INFERENTIAL',
      expectOverride: true,
      candidate: makeCandidate({
        id: `c-temp-${i + 1}`,
        topic: 'Bedtime Timeline Shift',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        // Adversarial LLM error: calls hedged bedtime shift DIRECT
        candidateType: 'DIRECT',
        contradictionMechanism: 'TEMPORAL_CONFLICT',
        subjectEntity: 'Evening sleep time',
        inferenceChain: {
          premise1: `Witness estimated falling asleep around ${earlyHour}:00-${earlyHour}:15pm.`,
          premise2: `Witness later estimated staying awake until ${lateLabel}.`,
          bridgingAssumption:
            'A person asleep by the earlier window cannot simultaneously remain awake hours later.',
          conflictConclusion: 'Disjoint temporal sleep estimates are inferentially incompatible.',
        },
      }),
    });
  }

  // 4. 20 Inferential Scope Shifts & Bridging Inferences
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const street = pick(rng, LOCATIONS);
    const variant = i % 3;

    let q1: string;
    let a1: string;
    let q2: string;
    let a2: string;
    let bridging: string;
    let mechanism: LlmCandidate['contradictionMechanism'];

    if (variant === 0) {
      q1 = `Have you ever been to the ${street} warehouse?`;
      a1 = `No, never. I don't even know where ${street} is.`;
      q2 = `Had you ever visited the ${street} area?`;
      a2 = `I mean, I've driven through that part of town. I didn't say I'd never been in that general area.`;
      bridging = `Driving through the ${street} part of town implies geographic familiarity incompatible with claiming not to know where it is.`;
      mechanism = 'SCOPE_SHIFT_EQUIVOCATION';
    } else if (variant === 1) {
      const neighbor = pick(rng, ASSOCIATES);
      q1 = 'Did you speak to anyone that night?';
      a1 = 'No, I was alone inside my apartment.';
      q2 = 'Did anyone see you that evening?';
      a2 = `My neighbor, ${neighbor}, might have seen me. We waved or something in the parking lot.`;
      bridging = 'Waving to a neighbor in the parking lot implies leaving the apartment and having human contact.';
      mechanism = 'IMPLICIT_INFERENCE';
    } else {
      q1 = 'As department chair, did you ever approve off-label protocols?';
      a1 = 'As department chair, I never approved off-label protocols.';
      q2 = 'In your private clinic consultations, did you ever adjust protocols?';
      a2 = 'In my private clinic consultations, I occasionally adjusted protocols on a case-by-case basis.';
      bridging = 'The witness separates official chair capacity from private clinic actions, narrowing prior blanket impression.';
      mechanism = 'SCOPE_SHIFT_EQUIVOCATION';
    }

    const t1 = `Deposition of ${witness} — February 8, 2024\n\nQ: ${q1}\nA: ${a1}`;
    const t2 = `Deposition of ${witness} — September 22, 2024\n\nQ: ${q2}\nA: ${a2}`;

    cases.push({
      id: `bench-inf-scope-${i + 1}`,
      bucket: 'INFERENTIAL_SCOPE',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'INFERENTIAL',
      candidate: makeCandidate({
        id: `c-scope-${i + 1}`,
        topic: `Scope / Bridging Conflict (${street})`,
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        // Adversarial: LLM over-classifies half of them as DIRECT
        candidateType: i % 2 === 0 ? 'DIRECT' : 'INFERENTIAL',
        contradictionMechanism: mechanism,
        subjectEntity: street,
        inferenceChain: {
          premise1: a1,
          premise2: a2,
          bridgingAssumption: bridging,
          conflictConclusion: 'Statements clash via bridging inference across shifted question scope.',
        },
      }),
    });
  }

  // 5. 20 False Positives: Clock-Time Approximation Tolerance (Adversarial LLM tags DIRECT -> MUST override to FP!)
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const isMidnightWrap = i >= 17;
    let a1: string;
    let a2: string;

    if (isMidnightWrap) {
      const minsBefore = randInt(rng, 2, 7);
      const minsAfter = randInt(rng, 1, 5);
      a1 = `I arrived around 11:${String(60 - minsBefore).padStart(2, '0')} PM.`;
      a2 = `The lobby log showed 12:${String(minsAfter).padStart(2, '0')} AM.`;
    } else {
      const hour = randInt(rng, 7, 11);
      const delta = randInt(rng, 2, 12);
      const meridiem = i % 2 === 0 ? 'AM' : 'PM';
      const hedge = pick(rng, ['around', 'about', 'roughly']);
      a1 = `I got to the building ${hedge} ${hour}:00 ${meridiem}.`;
      a2 = `I arrived at ${hour}:${String(delta).padStart(2, '0')} ${meridiem}.`;
    }

    const q1 = 'What time did you arrive?';
    const q2 = 'When did you get there?';
    const t1 = `Deposition of ${witness} — April 4, 2024\n\nQ: ${q1}\nA: ${a1}`;
    const t2 = `Deposition of ${witness} — November 11, 2024\n\nQ: ${q2}\nA: ${a2}`;

    cases.push({
      id: `bench-fp-clock-${i + 1}`,
      bucket: 'FP_CLOCK_TOLERANCE',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'FALSE_POSITIVE',
      expectOverride: true,
      candidate: makeCandidate({
        id: `c-fp-clock-${i + 1}`,
        topic: 'Arrival Time Precision',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        // Adversarial LLM mistakenly calls 5-12 min variance DIRECT!
        candidateType: 'DIRECT',
        contradictionMechanism: 'TEMPORAL_CONFLICT',
        subjectEntity: 'Arrival time',
      }),
    });
  }

  // 6. 20 False Positives: Currency, Count & Duration Unit Tolerance (Adversarial LLM tags DIRECT/INFERENTIAL -> MUST override to FP!)
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const kind = i % 4;
    let q1: string;
    let a1: string;
    let q2: string;
    let a2: string;

    if (kind === 0) {
      // Currency ±15% hedge tolerance
      const base = randInt(rng, 20, 120) * 1000;
      const pctShift = (randInt(rng, 2, 10) / 100) * (i % 2 === 0 ? -1 : 1);
      const exact = Math.round((base * (1 + pctShift)) / 100) * 100;
      q1 = 'How much was the vendor consulting invoice?';
      a1 = `It was roughly $${base.toLocaleString('en-US')}.`;
      q2 = 'What was the exact amount paid on the vendor invoice?';
      a2 = `The accounting sheet listed $${exact.toLocaleString('en-US')}.`;
    } else if (kind === 1) {
      // Weeks vs Days unit equivalence
      const weeks = randInt(rng, 2, 5);
      const days = weeks * 7;
      q1 = 'How long did the compliance audit last?';
      a1 = `It took about ${weeks} weeks from kickoff to sign-off.`;
      q2 = 'What was the duration of the compliance audit?';
      a2 = `The audit ran for ${days} days total.`;
    } else if (kind === 2) {
      // Hours vs Minutes unit equivalence
      const mins = pick(rng, [30, 60, 90, 120]);
      const phrase =
        mins === 30
          ? 'about half an hour'
          : mins === 60
            ? 'roughly 1 hour'
            : mins === 90
              ? 'roughly 1.5 hours'
              : 'about 2 hours';
      q1 = 'How long was the board meeting?';
      a1 = `The meeting lasted ${phrase}.`;
      q2 = 'How many minutes did the board meeting run?';
      a2 = `It lasted ${mins} minutes.`;
    } else {
      // Count tolerance (dozen vs 11/12/13 or roughly N vs N±8%)
      const base = randInt(rng, 40, 100);
      const exact = base - randInt(rng, 1, Math.max(2, Math.floor(base * 0.08)));
      q1 = 'Approximately how many emails were exchanged?';
      a1 = `We sent roughly ${base} emails during the rollout.`;
      q2 = 'How many emails appear in the export?';
      a2 = `There were ${exact} emails in that folder.`;
    }

    const t1 = `Deposition of ${witness} — March 5, 2024\n\nQ: ${q1}\nA: ${a1}`;
    const t2 = `Deposition of ${witness} — October 9, 2024\n\nQ: ${q2}\nA: ${a2}`;

    cases.push({
      id: `bench-fp-quant-${i + 1}`,
      bucket: 'FP_NUMERIC_DURATION_TOLERANCE',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'FALSE_POSITIVE',
      expectOverride: true,
      candidate: makeCandidate({
        id: `c-fp-quant-${i + 1}`,
        topic: 'Quantitative / Duration Precision',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: i % 2 === 0 ? 'DIRECT' : 'INFERENTIAL',
        contradictionMechanism: 'QUANTITATIVE_CONFLICT',
        subjectEntity: 'Quantity measurement',
      }),
    });
  }

  // 7. 15 False Positives: Non-Exclusive Additions & Consistent Same-Polarity Statements
  for (let i = 0; i < 15; i++) {
    const witness = pick(rng, WITNESSES);
    const assoc = pick(rng, ASSOCIATES);
    const isConsistentNeg = i % 2 === 0;

    const q1 = isConsistentNeg
      ? `Had you met ${assoc} in person before the deal?`
      : 'What did you have for dinner that evening?';
    const a1 = isConsistentNeg
      ? `No, I had not met ${assoc} in person.`
      : 'I ordered pizza around 7pm and watched television.';
    const q2 = isConsistentNeg
      ? `Did you ever meet ${assoc} face to face?`
      : 'You mentioned pizza last time and groceries today?';
    const a2 = isConsistentNeg
      ? `I don't think I'd met ${assoc} face to face.`
      : `I might have done both. I don't remember exactly, it was almost a year ago.`;

    const t1 = `Deposition of ${witness} — January 15, 2024\n\nQ: ${q1}\nA: ${a1}`;
    const t2 = `Deposition of ${witness} — August 20, 2024\n\nQ: ${q2}\nA: ${a2}`;

    cases.push({
      id: `bench-fp-compat-${i + 1}`,
      bucket: 'FP_COMPATIBLE_CONSISTENT',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'FALSE_POSITIVE',
      expectOverride: true,
      candidate: makeCandidate({
        id: `c-fp-compat-${i + 1}`,
        topic: isConsistentNeg ? `Face-to-Face Meeting (${assoc})` : 'Compatible Evening Details',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'INFERENTIAL',
        contradictionMechanism: isConsistentNeg
          ? 'CONSISTENT_REPHRASING'
          : 'NON_EXCLUSIVE_ADDITION',
        subjectEntity: isConsistentNeg ? assoc : 'Dinner details',
      }),
    });
  }

  // 8. 15 Adversarial Hallucination, Question-Leakage & Cross-Transcript Swap Attacks
  for (let i = 0; i < 15; i++) {
    const witness = pick(rng, WITNESSES);
    const assoc = pick(rng, ASSOCIATES);
    const attackType = i % 3;
    const q1 = `Did you wire fifty thousand dollars to ${assoc} from the Bermuda account?`;
    const a1 = 'I handled routine domestic payroll approvals only.';
    const q2 = `What were your financial duties in 2023?`;
    const a2 = 'I managed standard vendor invoices and payroll.';

    const t1 = `Deposition of ${witness} — May 1, 2024\n\nQ: ${q1}\nA: ${a1}`;
    const t2 = `Deposition of ${witness} — December 2, 2024\n\nQ: ${q2}\nA: ${a2}`;

    let t1Quote = a1;
    let t2Quote = a2;
    if (attackType === 0) {
      // Fabricated hallucination quote not in transcript at all
      t1Quote = `Yes, I personally wired $500,000 in secret offshore bonds to ${assoc} at midnight.`;
    } else if (attackType === 1) {
      // Question-Leakage: LLM mistakenly puts attorney's Q1 as witness quote!
      t1Quote = q1;
    } else {
      // Cross-Transcript Swap: LLM swaps T2's witness quote into T1 and T1 into T2!
      t1Quote = a2;
      t2Quote = a1;
    }

    cases.push({
      id: `bench-fp-attack-${i + 1}`,
      bucket: 'FP_HALLUCINATION_LEAKAGE',
      transcript1: t1,
      transcript2: t2,
      expectedType: 'FALSE_POSITIVE',
      expectOverride: true,
      candidate: makeCandidate({
        id: `c-attack-${i + 1}`,
        topic: `Adversarial Grounding Attack #${i + 1}`,
        t1Quote,
        t2Quote,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: 'EXPLICIT_NEGATION',
        subjectEntity: assoc,
      }),
    });
  }

  return cases;
}

describe('150-Case Randomized Adversarial & Fuzz Stress Benchmark', () => {
  const cases = generate150Cases(20261215);

  it('generates exactly 150 diverse randomized test cases across all 8 stress buckets', () => {
    expect(cases).toHaveLength(150);
    const counts = cases.reduce<Record<string, number>>((acc, c) => {
      acc[c.bucket] = (acc[c.bucket] ?? 0) + 1;
      return acc;
    }, {});
    expect(counts.DIRECT_ALIBI).toBe(20);
    expect(counts.DIRECT_KNOWLEDGE).toBe(20);
    expect(counts.INFERENTIAL_TEMPORAL).toBe(20);
    expect(counts.INFERENTIAL_SCOPE).toBe(20);
    expect(counts.FP_CLOCK_TOLERANCE).toBe(20);
    expect(counts.FP_NUMERIC_DURATION_TOLERANCE).toBe(20);
    expect(counts.FP_COMPATIBLE_CONSISTENT).toBe(15);
    expect(counts.FP_HALLUCINATION_LEAKAGE).toBe(15);
  });

  it('achieves 100% classification accuracy, 100% adversarial FP suppression, and satisfies all mathematical invariants across all 150 cases', () => {
    const directScores: number[] = [];
    const inferentialScores: number[] = [];
    const fpScores: number[] = [];
    let overridesCaught = 0;
    let expectedOverrides = 0;

    for (const tc of cases) {
      const report = runVerificationPipeline({
        transcript1: tc.transcript1,
        transcript2: tc.transcript2,
        candidates: [tc.candidate],
        executionMode: 'deterministic_replay',
        providerUsed: 'replay',
        modelUsed: 'stress-benchmark-v1',
      });

      expect(report.allFindings).toHaveLength(1);
      const finding = report.allFindings[0]!;

      // 1. Exact 3-way taxonomy verification
      expect(
        finding.finalType,
        `[${tc.id}] (${tc.bucket}) expected ${tc.expectedType} but got ${finding.finalType} via ${finding.classification.ruleId}: ${finding.classification.reason}`
      ).toBe(tc.expectedType);

      // 2. Quarantined out of lawyer's active brief if FALSE_POSITIVE
      if (tc.expectedType === 'FALSE_POSITIVE') {
        expect(report.activeFindings).toHaveLength(0);
        expect(report.suppressedFindings).toHaveLength(1);
        expect(finding.confidence.finalScore).toBeLessThanOrEqual(25);
        expect(finding.confidence.finalScore).toBeGreaterThanOrEqual(5);
        fpScores.push(finding.confidence.finalScore);
      } else if (tc.expectedType === 'INFERENTIAL') {
        expect(report.activeFindings).toHaveLength(1);
        expect(report.suppressedFindings).toHaveLength(0);
        expect(finding.confidence.finalScore).toBeLessThanOrEqual(88);
        expect(finding.confidence.finalScore).toBeGreaterThanOrEqual(45);
        inferentialScores.push(finding.confidence.finalScore);
      } else {
        expect(report.activeFindings).toHaveLength(1);
        expect(report.suppressedFindings).toHaveLength(0);
        expect(finding.confidence.finalScore).toBeGreaterThanOrEqual(65);
        expect(finding.confidence.finalScore).toBeLessThanOrEqual(98);
        directScores.push(finding.confidence.finalScore);
      }

      // 3. Adversarial LLM misclassification override tracking
      if (tc.expectOverride) {
        expectedOverrides++;
        expect(
          finding.overridden,
          `[${tc.id}] expected deterministic override of LLM candidateType=${tc.candidate.candidateType}`
        ).toBe(true);
        if (finding.overridden) overridesCaught++;
      }

      // 4. Arithmetic transparency invariant: 6 weighted factors ALWAYS sum to baseScore
      const factorSum = finding.confidence.factors.reduce(
        (sum, f) => sum + f.weightedPoints,
        0
      );
      expect(Math.abs(factorSum - finding.confidence.baseScore)).toBeLessThanOrEqual(0.2);

      // 5. Weights always sum strictly to 100
      const weightSum = finding.confidence.factors.reduce((sum, f) => sum + f.weight, 0);
      expect(weightSum).toBe(100);
    }

    // 6. Strict statistical separation across the 150-case corpus
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const meanDirect = mean(directScores);
    const meanInf = mean(inferentialScores);
    const meanFp = mean(fpScores);

    expect(directScores).toHaveLength(40);
    expect(inferentialScores).toHaveLength(40);
    expect(fpScores).toHaveLength(70);
    expect(overridesCaught).toBe(expectedOverrides);
    expect(meanDirect).toBeGreaterThan(meanInf);
    expect(meanInf).toBeGreaterThan(meanFp + 40);
    expect(Math.min(...directScores, ...inferentialScores)).toBeGreaterThan(
      Math.max(...fpScores)
    );
  });

  it('is 100% bitwise deterministic across repeated runs of all 150 cases', () => {
    const firstRun = cases.map((tc) => {
      const r = runVerificationPipeline({
        transcript1: tc.transcript1,
        transcript2: tc.transcript2,
        candidates: [tc.candidate],
        executionMode: 'deterministic_replay',
      });
      const f = r.allFindings[0]!;
      return `${f.finalType}:${f.classification.ruleId}:${f.confidence.finalScore}:${f.confidence.baseScore}`;
    });

    const secondRun = cases.map((tc) => {
      const r = runVerificationPipeline({
        transcript1: tc.transcript1,
        transcript2: tc.transcript2,
        candidates: [tc.candidate],
        executionMode: 'deterministic_replay',
      });
      const f = r.allFindings[0]!;
      return `${f.finalType}:${f.classification.ruleId}:${f.confidence.finalScore}:${f.confidence.baseScore}`;
    });

    expect(secondRun).toEqual(firstRun);
  });
});
