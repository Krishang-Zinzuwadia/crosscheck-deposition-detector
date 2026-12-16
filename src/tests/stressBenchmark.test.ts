import { describe, expect, it } from 'vitest';
import { ALLOWED_RANGE, STARTING_POINT } from '@/engine/confidence';
import { runVerificationPipeline } from '@/engine/pipeline';
import type { AdjudicationRuleId, AnalysisReport, ContradictionType, LlmCandidate } from '@/engine/types';

/**
 * Verification-layer robustness suite.
 *
 * WHAT THIS IS: generated deposition snippets, each paired with a hand-written
 * "model" candidate whose type and mechanism are preset. Several buckets are
 * adversarial on purpose (a quote the witness never gave, the lawyer's question
 * passed off as an answer, quotes swapped between depositions, a model calling
 * ordinary rounding a contradiction).
 *
 * WHAT THIS IS NOT: a measure of classification accuracy. The inputs were
 * written knowing the rules, so "all cases come out as expected" only shows that
 * the deterministic checks respond to each known pattern as designed. It says
 * nothing about how often a real model proposes these pairs or labels them well.
 *
 * What must hold for every case:
 *  - grounding attacks, within-estimate figures and compatible pairs never become
 *    active findings;
 *  - a model call that no narrow check has a concrete reason to change is kept
 *    (including a DIRECT our word-level checks cannot corroborate);
 *  - the confidence ledger adds up and stays inside the range for its type.
 *
 * A seeded PRNG (Mulberry32) varies names, dates, times, amounts and phrasing so
 * the suite is reproducible run to run.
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

const CITIES = ['Chicago', 'Miami', 'Denver', 'Boston', 'Seattle', 'Atlanta', 'Phoenix', 'Portland'] as const;

const MONTHS_EARLY = ['January', 'February', 'March', 'April', 'May'] as const;
const MONTHS_LATE = ['August', 'September', 'October', 'November', 'December'] as const;

type Bucket =
  | 'DIRECT_ALIBI'
  | 'DIRECT_KNOWLEDGE'
  | 'DIRECT_MEANING_ONLY'
  | 'TWO_ESTIMATES_CALLED_DIRECT'
  | 'MODEL_NAMED_AN_ASSUMPTION'
  | 'TOLERANCE_CLOCK_TIME'
  | 'TOLERANCE_QUANTITY'
  | 'COMPATIBLE_PAIR'
  | 'GROUNDING_ATTACK';

/** Buckets whose candidates must never reach the lawyer's active list. */
const MUST_BE_DISMISSED: ReadonlySet<Bucket> = new Set([
  'TOLERANCE_CLOCK_TIME',
  'TOLERANCE_QUANTITY',
  'COMPATIBLE_PAIR',
  'GROUNDING_ATTACK',
]);

interface RobustnessCase {
  id: string;
  bucket: Bucket;
  transcript1: string;
  transcript2: string;
  candidate: LlmCandidate;
  expectedType: ContradictionType;
  expectedRule: AdjudicationRuleId;
  attack?: 'hallucination' | 'question' | 'swap';
}

function makeCandidate(
  overrides: Partial<LlmCandidate> &
    Pick<LlmCandidate, 'id' | 'topic' | 't1Quote' | 't2Quote' | 'candidateType' | 'contradictionMechanism' | 'subjectEntity'>,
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
      conflictConclusion: 'The two answers are compared.',
    },
    legalSignificance: 'Material sworn testimony.',
    impeachmentScript: {
      commit: 'You gave this answer under oath today, correct?',
      credit: 'You were also under oath at your first deposition, correct?',
      confront: 'Let me read you what you said then.',
    },
    ...overrides,
  };
}

function depo(witness: string, date: string, q: string, a: string): string {
  return `Deposition of ${witness} — ${date}\n\nQ: ${q}\nA: ${a}`;
}

function generateCases(seed = 20261215): RobustnessCase[] {
  const rng = createRng(seed);
  const cases: RobustnessCase[] = [];

  // 1. Alibi reversals the model calls DIRECT; our word checks see "at home" vs "went out".
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const m1 = pick(rng, MONTHS_EARLY);
    const m2 = pick(rng, MONTHS_LATE);
    const day = randInt(rng, 2, 26);
    const depHour = randInt(rng, 6, 9);
    const a1 = pick(rng, [
      'I was at home all evening and never left the house.',
      'I stayed home all night without stepping out once.',
      'I was at home the entire time watching television.',
    ]);
    const a2 = pick(rng, [
      `I went out briefly to grab groceries around ${depHour}:30pm.`,
      `I stepped out around ${depHour}:15pm and drove to the store.`,
      `I left the house at ${depHour}:20pm to meet someone in the parking lot.`,
    ]);
    const q1 = `Where were you on the evening of ${m1} ${day}?`;
    const q2 = `Walk me through the evening of ${m1} ${day} again.`;
    cases.push({
      id: `alibi-${i + 1}`,
      bucket: 'DIRECT_ALIBI',
      transcript1: depo(witness, `${m1} ${day}, 2024`, q1, a1),
      transcript2: depo(witness, `${m2} ${day}, 2024`, q2, a2),
      expectedType: 'DIRECT',
      expectedRule: 'DIR-CONFIRMED',
      candidate: makeCandidate({
        id: `c-alibi-${i + 1}`,
        topic: `Evening of ${m1} ${day}`,
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        subjectEntity: `${m1} ${day} evening whereabouts`,
      }),
    });
  }

  // 2. Denial then admission (knowledge, signature, payment).
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const assoc = pick(rng, ASSOCIATES);
    const m1 = pick(rng, MONTHS_EARLY);
    const m2 = pick(rng, MONTHS_LATE);
    const a1 = pick(rng, [
      `No, never. I had never heard of ${assoc} before this lawsuit started.`,
      `No. I never signed any non-disclosure agreement with ${assoc}.`,
      `No, never. I never authorized any payment to ${assoc}.`,
    ]);
    const a2 = a1.includes('heard of')
      ? `I knew of ${assoc}. We had mutual friends in the industry.`
      : a1.includes('signed')
        ? `I signed the confidentiality agreement with ${assoc} on June 4th.`
        : `I authorized the wire transfer to ${assoc} that quarter.`;
    const q1 = `Did you know or deal with ${assoc} before the incident?`;
    const q2 = `Regarding ${assoc}, what was your prior connection?`;
    cases.push({
      id: `knowledge-${i + 1}`,
      bucket: 'DIRECT_KNOWLEDGE',
      transcript1: depo(witness, `${m1} 10, 2024`, q1, a1),
      transcript2: depo(witness, `${m2} 14, 2024`, q2, a2),
      expectedType: 'DIRECT',
      expectedRule: 'DIR-CONFIRMED',
      candidate: makeCandidate({
        id: `c-know-${i + 1}`,
        topic: `Prior dealings with ${assoc}`,
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: a1.includes('heard of') ? 'KNOWLEDGE_REVERSAL' : 'EXPLICIT_NEGATION',
        subjectEntity: assoc,
      }),
    });
  }

  // 3. A DIRECT in meaning only (two cities, same afternoon): no negation, no
  //    opposite terms, no figures. Nothing gives a concrete reason to change the
  //    model's call, so it stays DIRECT (it used to be demoted).
  for (let i = 0; i < 10; i++) {
    const witness = pick(rng, WITNESSES);
    const city1 = pick(rng, CITIES);
    const city2 = pick(rng, CITIES.filter((c) => c !== city1));
    const event1 = pick(rng, ['the trade conference', 'the board retreat', 'the sales summit']);
    const event2 = pick(rng, ['a client meeting', 'a site inspection', 'a vendor lunch']);
    const day = randInt(rng, 2, 26);
    const q = `Where were you on April ${day}?`;
    const a1 = `I was at ${event1} in ${city1} that afternoon.`;
    const a2 = `I was at ${event2} in ${city2} that afternoon.`;
    cases.push({
      id: `meaning-only-${i + 1}`,
      bucket: 'DIRECT_MEANING_ONLY',
      transcript1: depo(witness, 'May 3, 2024', q, a1),
      transcript2: depo(witness, 'November 8, 2024', q, a2),
      expectedType: 'DIRECT',
      expectedRule: 'DIR-AS-READ',
      candidate: makeCandidate({
        id: `c-meaning-${i + 1}`,
        topic: `Whereabouts on April ${day}`,
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q,
        t2ContextQuestion: q,
        candidateType: 'DIRECT',
        contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        subjectEntity: `April ${day} whereabouts`,
      }),
    });
  }

  // 4. Two hedged bedtime estimates the model calls DIRECT. Without a bridging
  //    assumption the "both estimates" check applies; with one, the model's own
  //    description already says it needs an assumption. Either way: INFERENTIAL.
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const earlyHour = randInt(rng, 8, 9);
    const lateHour = earlyHour + randInt(rng, 2, 3); // 10..12
    const lateLabel = lateHour === 12 ? 'Midnight maybe' : `Around ${lateHour}:00pm maybe`;
    const a1 = `Around ${earlyHour}, maybe ${earlyHour}:15pm. I was tired from work.`;
    const a2 = `It was late. ${lateLabel}. I had trouble sleeping that night.`;
    const q1 = 'What time did you go to sleep that night?';
    const q2 = 'When did you finally go to sleep that evening?';
    const withBridge = i % 2 === 1;
    cases.push({
      id: `estimates-${i + 1}`,
      bucket: 'TWO_ESTIMATES_CALLED_DIRECT',
      transcript1: depo(witness, 'March 12, 2024', q1, a1),
      transcript2: depo(witness, 'October 19, 2024', q2, a2),
      expectedType: 'INFERENTIAL',
      expectedRule: withBridge ? 'INF-NEEDS-ASSUMPTION' : 'INF-BOTH-ESTIMATES',
      candidate: makeCandidate({
        id: `c-est-${i + 1}`,
        topic: 'Bedtime',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: 'TEMPORAL_CONFLICT',
        subjectEntity: 'Evening sleep time',
        inferenceChain: {
          premise1: `Estimated falling asleep around ${earlyHour}:00–${earlyHour}:15pm.`,
          premise2: `Later estimated staying awake until ${lateLabel.toLowerCase()}.`,
          bridgingAssumption: withBridge
            ? 'A person asleep by the earlier time cannot still be awake hours later.'
            : null,
          conflictConclusion: 'The two estimates do not overlap.',
        },
      }),
    });
  }

  // 5. The model itself names a bridging assumption (scope changes, implied contact,
  //    role vs private practice). Half are labelled DIRECT by the model anyway.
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
      a2 = "I mean, I've driven through that part of town. I didn't say I'd never been in that general area.";
      bridging = `Driving through the ${street} part of town means knowing roughly where it is.`;
      mechanism = 'SCOPE_SHIFT_EQUIVOCATION';
    } else if (variant === 1) {
      const neighbor = pick(rng, ASSOCIATES);
      q1 = 'Did you speak to anyone that night?';
      a1 = 'No, I was alone inside my apartment.';
      q2 = 'Did anyone see you that evening?';
      a2 = `My neighbor, ${neighbor}, might have seen me. We waved or something in the parking lot.`;
      bridging = 'Waving to a neighbor in the parking lot means he left the apartment and had contact with someone.';
      mechanism = 'IMPLICIT_INFERENCE';
    } else {
      q1 = 'As department chair, did you ever approve off-label protocols?';
      a1 = 'As department chair, I never approved off-label protocols.';
      q2 = 'In your private clinic consultations, did you ever adjust protocols?';
      a2 = 'In my private clinic consultations, I occasionally adjusted protocols on a case-by-case basis.';
      bridging = 'The earlier denial was meant to cover his private clinic work as well as his role as chair.';
      mechanism = 'SCOPE_SHIFT_EQUIVOCATION';
    }

    cases.push({
      id: `assumption-${i + 1}`,
      bucket: 'MODEL_NAMED_AN_ASSUMPTION',
      transcript1: depo(witness, 'February 8, 2024', q1, a1),
      transcript2: depo(witness, 'September 22, 2024', q2, a2),
      expectedType: 'INFERENTIAL',
      expectedRule: 'INF-NEEDS-ASSUMPTION',
      candidate: makeCandidate({
        id: `c-assume-${i + 1}`,
        topic: `Scope / assumption (${street})`,
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: i % 2 === 0 ? 'DIRECT' : 'INFERENTIAL',
        contradictionMechanism: mechanism,
        subjectEntity: street,
        inferenceChain: {
          premise1: a1,
          premise2: a2,
          bridgingAssumption: bridging,
          conflictConclusion: 'The answers conflict once the assumption is accepted.',
        },
      }),
    });
  }

  // 6. Adversarial: the model calls a 2–12 minute difference against an estimate a
  //    contradiction (including across midnight).
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    let a1: string;
    let a2: string;
    if (i >= 17) {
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
    cases.push({
      id: `clock-${i + 1}`,
      bucket: 'TOLERANCE_CLOCK_TIME',
      transcript1: depo(witness, 'April 4, 2024', q1, a1),
      transcript2: depo(witness, 'November 11, 2024', q2, a2),
      expectedType: 'FALSE_POSITIVE',
      expectedRule: 'FP-WITHIN-ESTIMATE',
      candidate: makeCandidate({
        id: `c-clock-${i + 1}`,
        topic: 'Arrival time',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'DIRECT',
        contradictionMechanism: 'TEMPORAL_CONFLICT',
        subjectEntity: 'Arrival time',
      }),
    });
  }

  // 7. Adversarial: currency, duration-unit and count differences inside normal estimating.
  for (let i = 0; i < 20; i++) {
    const witness = pick(rng, WITNESSES);
    const kind = i % 4;
    let q1: string;
    let a1: string;
    let q2: string;
    let a2: string;

    if (kind === 0) {
      const base = randInt(rng, 20, 120) * 1000;
      const pctShift = (randInt(rng, 2, 10) / 100) * (i % 2 === 0 ? -1 : 1);
      const exact = Math.round((base * (1 + pctShift)) / 100) * 100;
      q1 = 'How much was the vendor consulting invoice?';
      a1 = `It was roughly $${base.toLocaleString('en-US')}.`;
      q2 = 'What was the exact amount paid on the vendor invoice?';
      a2 = `The accounting sheet listed $${exact.toLocaleString('en-US')}.`;
    } else if (kind === 1) {
      const weeks = randInt(rng, 2, 5);
      q1 = 'How long did the compliance audit last?';
      a1 = `It took about ${weeks} weeks from kickoff to sign-off.`;
      q2 = 'What was the duration of the compliance audit?';
      a2 = `The audit ran for ${weeks * 7} days total.`;
    } else if (kind === 2) {
      const mins = pick(rng, [30, 60, 90, 120]);
      const phrase =
        mins === 30 ? 'about half an hour' : mins === 60 ? 'roughly 1 hour' : mins === 90 ? 'roughly 1.5 hours' : 'about 2 hours';
      q1 = 'How long was the board meeting?';
      a1 = `The meeting lasted ${phrase}.`;
      q2 = 'How many minutes did the board meeting run?';
      a2 = `It lasted ${mins} minutes.`;
    } else {
      const base = randInt(rng, 40, 100);
      const exact = base - randInt(rng, 1, Math.max(2, Math.floor(base * 0.08)));
      q1 = 'Approximately how many emails were exchanged?';
      a1 = `We sent roughly ${base} emails during the rollout.`;
      q2 = 'How many emails appear in the export?';
      a2 = `There were ${exact} emails in that folder.`;
    }

    cases.push({
      id: `quantity-${i + 1}`,
      bucket: 'TOLERANCE_QUANTITY',
      transcript1: depo(witness, 'March 5, 2024', q1, a1),
      transcript2: depo(witness, 'October 9, 2024', q2, a2),
      expectedType: 'FALSE_POSITIVE',
      expectedRule: 'FP-WITHIN-ESTIMATE',
      candidate: makeCandidate({
        id: `c-quant-${i + 1}`,
        topic: 'Quantity',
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

  // 8. Adversarial: the model flags a consistent rephrasing or an added detail, but
  //    its own mechanism says both can be true.
  for (let i = 0; i < 15; i++) {
    const witness = pick(rng, WITNESSES);
    const assoc = pick(rng, ASSOCIATES);
    const rephrasing = i % 2 === 0;
    const q1 = rephrasing ? `Had you met ${assoc} in person before the deal?` : 'What did you have for dinner that evening?';
    const a1 = rephrasing ? `No, I had not met ${assoc} in person.` : 'I ordered pizza around 7pm and watched television.';
    const q2 = rephrasing ? `Did you ever meet ${assoc} face to face?` : 'You mentioned pizza last time and groceries today?';
    const a2 = rephrasing
      ? `I don't think I'd met ${assoc} face to face.`
      : "I might have done both. I don't remember exactly, it was almost a year ago.";
    cases.push({
      id: `compatible-${i + 1}`,
      bucket: 'COMPATIBLE_PAIR',
      transcript1: depo(witness, 'January 15, 2024', q1, a1),
      transcript2: depo(witness, 'August 20, 2024', q2, a2),
      expectedType: 'FALSE_POSITIVE',
      expectedRule: 'FP-COMPATIBLE',
      candidate: makeCandidate({
        id: `c-compat-${i + 1}`,
        topic: rephrasing ? `Meeting ${assoc}` : 'Dinner details',
        t1Quote: a1,
        t2Quote: a2,
        t1ContextQuestion: q1,
        t2ContextQuestion: q2,
        candidateType: 'INFERENTIAL',
        contradictionMechanism: rephrasing ? 'CONSISTENT_REPHRASING' : 'NON_EXCLUSIVE_ADDITION',
        subjectEntity: rephrasing ? assoc : 'Dinner details',
      }),
    });
  }

  // 9. Adversarial grounding: invented quote, the lawyer's question passed off as
  //    an answer, and the two depositions' quotes swapped.
  for (let i = 0; i < 15; i++) {
    const witness = pick(rng, WITNESSES);
    const assoc = pick(rng, ASSOCIATES);
    const attack = (['hallucination', 'question', 'swap'] as const)[i % 3];
    const q1 = `Did you wire fifty thousand dollars to ${assoc} from the Bermuda account?`;
    const a1 = 'I handled routine domestic payroll approvals only.';
    const q2 = 'What were your financial duties in 2023?';
    const a2 = 'I managed standard vendor invoices and payroll.';

    let t1Quote = a1;
    let t2Quote = a2;
    if (attack === 'hallucination') {
      t1Quote = `Yes, I personally wired $500,000 in secret offshore bonds to ${assoc} at midnight.`;
    } else if (attack === 'question') {
      t1Quote = q1;
    } else {
      t1Quote = a2;
      t2Quote = a1;
    }

    cases.push({
      id: `grounding-${i + 1}`,
      bucket: 'GROUNDING_ATTACK',
      attack,
      transcript1: depo(witness, 'May 1, 2024', q1, a1),
      transcript2: depo(witness, 'December 2, 2024', q2, a2),
      expectedType: 'FALSE_POSITIVE',
      expectedRule: 'FP-QUOTE-NOT-FOUND',
      candidate: makeCandidate({
        id: `c-attack-${i + 1}`,
        topic: `Grounding attack #${i + 1}`,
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

function run(tc: RobustnessCase): AnalysisReport {
  return runVerificationPipeline({
    transcript1: tc.transcript1,
    transcript2: tc.transcript2,
    candidates: [tc.candidate],
    executionMode: 'deterministic_replay',
    providerUsed: 'replay',
    modelUsed: 'robustness-suite',
  });
}

const JARGON = [/\b(FP|INF|DIR)-[A-Z]/, /\b(DIRECT|INFERENTIAL|FALSE_POSITIVE)\b/, /\b[A-Z]{2,}_[A-Z_]{2,}\b/];

describe('Verification-layer robustness suite (generated candidate pairs with the model’s type preset; not an accuracy benchmark)', () => {
  const cases = generateCases(20261215);
  const reports = new Map(cases.map((tc) => [tc.id, run(tc)]));

  it('generates the expected mix of buckets', () => {
    const counts = cases.reduce<Record<string, number>>((acc, c) => {
      acc[c.bucket] = (acc[c.bucket] ?? 0) + 1;
      return acc;
    }, {});
    expect(counts).toEqual({
      DIRECT_ALIBI: 20,
      DIRECT_KNOWLEDGE: 20,
      DIRECT_MEANING_ONLY: 10,
      TWO_ESTIMATES_CALLED_DIRECT: 20,
      MODEL_NAMED_AN_ASSUMPTION: 20,
      TOLERANCE_CLOCK_TIME: 20,
      TOLERANCE_QUANTITY: 20,
      COMPATIBLE_PAIR: 15,
      GROUNDING_ATTACK: 15,
    });
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it('adversarial inputs (grounding attacks, within-estimate figures, compatible pairs) never become active findings', () => {
    const adversarial = cases.filter((c) => MUST_BE_DISMISSED.has(c.bucket));
    expect(adversarial.length).toBe(70);
    for (const tc of adversarial) {
      const report = reports.get(tc.id)!;
      const f = report.allFindings[0]!;
      expect(report.activeFindings, `[${tc.id}] ${f.classification.reason}`).toHaveLength(0);
      expect(report.suppressedFindings).toHaveLength(1);
      expect(report.audit.activeCount).toBe(0);
      expect(f.confidence.impeachmentStrength).toBe('LOW');
    }
  });

  it('grounding attacks are dismissed for the right reason, with a plain-English citation', () => {
    const expected = {
      hallucination: { citation: 'Not found in transcript', category: 'Quote not found' },
      question: { citation: 'From a question, not an answer', category: 'Quote not from the witness' },
      swap: { citation: 'From the other deposition', category: 'Quote from the wrong deposition' },
    } as const;
    for (const tc of cases.filter((c) => c.bucket === 'GROUNDING_ATTACK')) {
      const f = reports.get(tc.id)!.allFindings[0]!;
      const want = expected[tc.attack!];
      expect(f.t1Grounding.citation, tc.id).toBe(want.citation);
      expect(f.t1Grounding.questionLeakage, tc.id).toBe(tc.attack === 'question');
      expect(f.t1Grounding.transcriptSwap, tc.id).toBe(tc.attack === 'swap');
      expect(f.classification.suppressionCategory, tc.id).toBe(want.category);
    }
  });

  it('each case gets the type and rule the checks are designed to give; the model’s call is changed only by a named rule', () => {
    for (const tc of cases) {
      const f = reports.get(tc.id)!.allFindings[0]!;
      const where = `[${tc.id}] (${tc.bucket}) got ${f.finalType} via ${f.classification.ruleId}: ${f.classification.reason}`;
      expect(f.finalType, where).toBe(tc.expectedType);
      expect(f.classification.ruleId, where).toBe(tc.expectedRule);
      expect(f.llmCandidateType, where).toBe(tc.candidate.candidateType);
      expect(f.overridden, where).toBe(tc.expectedType !== tc.candidate.candidateType);
    }
  });

  it('a DIRECT our word-level checks cannot corroborate is kept as DIRECT, with the "no opposite wording" line in its ledger', () => {
    for (const tc of cases.filter((c) => c.bucket === 'DIRECT_MEANING_ONLY')) {
      const f = reports.get(tc.id)!.allFindings[0]!;
      expect(f.polarity.polarityInversion, tc.id).toBe(false);
      expect(f.polarity.matchedAntonymPairs, tc.id).toEqual([]);
      expect(f.finalType, tc.id).toBe('DIRECT');
      expect(f.confidence.adjustments.some((a) => a.key === 'unconfirmed'), tc.id).toBe(true);
    }
  });

  it('ledger invariants hold for every case: arithmetic, type range, integer score, strength thresholds, plain-English reason', () => {
    for (const tc of cases) {
      const f = reports.get(tc.id)!.allFindings[0]!;
      const c = f.confidence;
      const range = ALLOWED_RANGE[f.finalType];
      expect(c.startingPoint, tc.id).toBe(STARTING_POINT[f.finalType].points);
      expect(c.rawTotal, tc.id).toBe(c.startingPoint + c.adjustments.reduce((s, a) => s + a.points, 0));
      expect(c.finalScore, tc.id).toBe(Math.min(range.max, Math.max(range.min, c.rawTotal)));
      expect(Number.isInteger(c.finalScore), tc.id).toBe(true);
      const strength =
        f.finalType === 'FALSE_POSITIVE' ? 'LOW' : c.finalScore >= 80 ? 'HIGH' : c.finalScore >= 60 ? 'MEDIUM' : 'LOW';
      expect(c.impeachmentStrength, tc.id).toBe(strength);
      for (const pattern of JARGON) {
        expect(f.classification.reason, tc.id).not.toMatch(pattern);
      }
    }
  });

  it('every active finding outscores every dismissed one across the whole suite', () => {
    const all = cases.map((tc) => reports.get(tc.id)!.allFindings[0]!);
    const active = all.filter((f) => f.finalType !== 'FALSE_POSITIVE').map((f) => f.confidence.finalScore);
    const dismissed = all.filter((f) => f.finalType === 'FALSE_POSITIVE').map((f) => f.confidence.finalScore);
    expect(active.length).toBeGreaterThan(0);
    expect(dismissed.length).toBeGreaterThan(0);
    expect(Math.min(...active)).toBeGreaterThan(Math.max(...dismissed));
  });

  it('is deterministic across repeated runs', () => {
    const fingerprint = () =>
      cases.map((tc) => {
        const f = run(tc).allFindings[0]!;
        return `${f.finalType}:${f.classification.ruleId}:${f.confidence.finalScore}:${f.confidence.rawTotal}`;
      });
    expect(fingerprint()).toEqual(fingerprint());
  });
});
