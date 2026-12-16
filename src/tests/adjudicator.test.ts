import { describe, expect, it } from 'vitest';
import {
  MIN_QUOTE_MATCH,
  adjudicateCandidate,
  synthesizeDefenseRebuttal,
  type AdjudicationParams,
} from '@/engine/adjudicator';
import { analyzeHedging } from '@/engine/hedging';
import { analyzePolarity } from '@/engine/polarity';
import { analyzeScopeAlignment } from '@/engine/scopeAlignment';
import { compareTemporalNumeric } from '@/engine/temporalNumeric';
import {
  DefenseRebuttalSchema,
  type AdjudicationRuleId,
  type ClassificationDecision,
  type DefenseRebuttal,
  type LlmCandidate,
  type QuoteGroundingResult,
} from '@/engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeGrounded(quote: string, score = 1.0, citation = 'line 4'): QuoteGroundingResult {
  const found = score >= MIN_QUOTE_MATCH;
  return {
    requestedQuote: quote,
    verifiedQuote: found ? quote : '',
    matchType: score === 1.0 ? 'EXACT' : score >= 0.95 ? 'NORMALIZED' : found ? 'FUZZY' : 'UNGROUNDED',
    groundingScore: score,
    charStart: found ? 10 : -1,
    charEnd: found ? 10 + quote.length : -1,
    lineStart: found ? 4 : 0,
    lineEnd: found ? 4 : 0,
    pageStart: null,
    pageEnd: null,
    citation: found ? citation : 'Not found in transcript',
    turnId: found ? 'T1' : null,
    questionLeakage: false,
    transcriptSwap: false,
  };
}

function makeCandidate(overrides: Partial<LlmCandidate> = {}): LlmCandidate {
  return {
    id: 'test-cand-1',
    topic: 'Meridian NDA',
    t1TurnId: 'T1',
    t2TurnId: 'T1',
    t1Quote: 'No, never. I never signed any non-disclosure agreement with Meridian.',
    t2Quote: 'I signed the mutual confidentiality agreement with Meridian on June 2nd.',
    t1ContextQuestion: 'Did you ever sign an NDA with Meridian?',
    t2ContextQuestion: 'Did you sign a confidentiality contract with Meridian?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
    inferenceChain: {
      premise1: 'Witness denied ever signing an NDA with Meridian.',
      premise2: 'Witness admitted signing a confidentiality agreement with Meridian.',
      bridgingAssumption: null,
      conflictConclusion: 'Denial and admission cannot both be true.',
    },
    subjectEntity: 'Meridian confidentiality agreement',
    legalSignificance: 'Goes to credibility on a material contract.',
    impeachmentScript: {
      commit: 'You signed the Meridian agreement on June 2nd?',
      credit: 'You were under oath at your first deposition?',
      confront: 'You said then: "No, never. I never signed any non-disclosure agreement."',
    },
    ...overrides,
  };
}

interface ParamOpts {
  t1Grounding?: QuoteGroundingResult;
  t2Grounding?: QuoteGroundingResult;
  defenseRebuttal?: DefenseRebuttal | null;
}

function buildParams(candidate: LlmCandidate, opts: ParamOpts = {}): AdjudicationParams {
  return {
    candidate,
    t1Grounding: opts.t1Grounding ?? makeGrounded(candidate.t1Quote),
    t2Grounding: opts.t2Grounding ?? makeGrounded(candidate.t2Quote),
    t1Hedging: analyzeHedging(candidate.t1Quote),
    t2Hedging: analyzeHedging(candidate.t2Quote),
    intervalComparison: compareTemporalNumeric(
      candidate.t1Quote,
      candidate.t2Quote,
      candidate.t1ContextQuestion,
      candidate.t2ContextQuestion,
    ),
    polarity: analyzePolarity(candidate.t1Quote, candidate.t2Quote),
    scopeAlignment: analyzeScopeAlignment(
      candidate.t1ContextQuestion,
      candidate.t1Quote,
      candidate.t2ContextQuestion,
      candidate.t2Quote,
      candidate.subjectEntity,
    ),
    defenseRebuttal: opts.defenseRebuttal ?? null,
  };
}

function decide(candidate: LlmCandidate, opts: ParamOpts = {}): ClassificationDecision {
  return adjudicateCandidate(buildParams(candidate, opts));
}

function rebuttalFor(candidate: LlmCandidate, opts: ParamOpts = {}): DefenseRebuttal {
  const p = buildParams(candidate, opts);
  return synthesizeDefenseRebuttal(
    candidate,
    p.t1Hedging,
    p.t2Hedging,
    p.intervalComparison,
    p.scopeAlignment,
    adjudicateCandidate(p),
  );
}

function liveRebuttal(
  candidateId: string,
  reconciliationBasis: DefenseRebuttal['reconciliationBasis'],
  reconcilable = true,
): DefenseRebuttal {
  return {
    candidateId,
    reconcilable,
    reconciliationBasis,
    defenseArgument: 'Both statements can be read as true together.',
    counterImpeachmentTip: 'Drop this point.',
  };
}

/** Rule IDs, enum names, mechanism names and internal shorthand must never reach a lawyer. */
const JARGON: RegExp[] = [
  /\b(FP|INF|DIR)-[A-Z]/,
  /\b(DIRECT|INFERENTIAL|FALSE_POSITIVE)\b/,
  /\b[A-Z]{2,}_[A-Z_]{2,}\b/,
  /\bLLM\b/i,
  /\bT[12]\b/,
  /epistemic/i,
  /grounding score/i,
];

function expectPlainEnglish(text: string): void {
  expect(text.trim().length).toBeGreaterThan(0);
  for (const pattern of JARGON) {
    expect(text, `jargon ${pattern} in: ${text}`).not.toMatch(pattern);
  }
}

// ---------------------------------------------------------------------------
// Named scenarios (each one exercises one rule or one boundary)
// ---------------------------------------------------------------------------

const S = {
  /** Denial vs admission, absolute first answer. */
  nda: makeCandidate(),

  arrival: makeCandidate({
    id: 'arrival',
    topic: 'Morning arrival time',
    t1Quote: 'I arrived around 8:00 AM to prepare for the board briefing.',
    t2Quote: 'According to the lobby log, I got in at 8:05 AM.',
    t1ContextQuestion: 'What time did you arrive at Apex headquarters?',
    t2ContextQuestion: 'Confirm your arrival time at headquarters.',
    candidateType: 'DIRECT',
    contradictionMechanism: 'TEMPORAL_CONFLICT',
  }),

  renewal: makeCandidate({
    id: 'renewal',
    topic: 'Q2 licensing renewal',
    t1Quote: 'It was roughly $50,000, all documented on standard purchase orders.',
    t2Quote: 'The final invoice came to $48,500.',
    t1ContextQuestion: 'How much did Apex reimburse for the Q2 renewal?',
    t2ContextQuestion: 'What was the exact amount for the Q2 renewal?',
    candidateType: 'INFERENTIAL',
    contradictionMechanism: 'APPROXIMATE_VARIANCE',
  }),

  /** Two places five minutes apart: the times overlap, but the conflict is about where he was. */
  bostonNewYork: makeCandidate({
    id: 'boston-ny',
    topic: 'Whereabouts at 3 PM',
    t1Quote: 'I was in my office in Boston around 3:00 PM.',
    t2Quote: 'At 3:05 PM I was on the trading floor in New York.',
    t1ContextQuestion: 'Where were you at 3 PM on May 2nd?',
    t2ContextQuestion: 'Where were you at 3 PM on May 2nd?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
  }),

  /** 3:15 PM lies inside 2:00–4:30 PM: the overlap IS the contradiction. */
  suiteB: makeCandidate({
    id: 'suite-b',
    topic: 'Presence in Surgery Suite B',
    t1Quote: 'I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once.',
    t2Quote: "Yes, I stepped down to the 3rd-floor nurses' station at 3:15 PM to review an urgent lab panel.",
    t1ContextQuestion: 'Where were you between 2:00 PM and 4:30 PM?',
    t2ContextQuestion: 'Did you sign a chart at the nurses station at 3:15 PM?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'TEMPORAL_CONFLICT',
  }),

  antibiotics: makeCandidate({
    id: 'antibiotics',
    topic: 'Post-op antibiotic',
    t1Quote: 'I prescribed antibiotics post-op.',
    t2Quote: 'I prescribed 500mg amoxicillin twice daily post-op.',
    t1ContextQuestion: 'What medication did you order?',
    t2ContextQuestion: 'Read the exact discharge prescription.',
    candidateType: 'INFERENTIAL',
    contradictionMechanism: 'NON_EXCLUSIVE_ADDITION',
  }),

  faceToFace: makeCandidate({
    id: 'face-to-face',
    topic: 'Meeting Daniel Cho face to face',
    t1Quote: "No. I'd never heard of him before this whole thing started.",
    t2Quote: "I don't think I'd met him face to face.",
    t1ContextQuestion: 'Had you met Daniel Cho before November 3rd?',
    t2ContextQuestion: 'And Daniel Cho — did you know him?',
    candidateType: 'INFERENTIAL',
    contradictionMechanism: 'CONSISTENT_REPHRASING',
  }),

  /** The model said "ordinary approximation", but $50,000 vs $185,000 is not. */
  paymentCalledCompatible: makeCandidate({
    id: 'payment-fp',
    topic: 'June consulting payment',
    t1Quote: 'The total payment was roughly $50,000 for preliminary market research.',
    t2Quote: 'The ledger shows we wired $185,000 to Meridian Partners in June.',
    t1ContextQuestion: 'What was the total consulting payment in June?',
    t2ContextQuestion: 'What was the total paid to Meridian Partners in June?',
    candidateType: 'FALSE_POSITIVE',
    contradictionMechanism: 'APPROXIMATE_VARIANCE',
  }),

  paymentSameQuestion: makeCandidate({
    id: 'payment-inf',
    topic: 'June consulting payment',
    t1Quote: 'The total payment was roughly $50,000 for preliminary market research.',
    t2Quote: 'The ledger shows we wired $185,000 to Meridian Partners in June.',
    t1ContextQuestion: 'What was the total consulting payment in June?',
    t2ContextQuestion: 'What was the total paid to Meridian Partners in June?',
    candidateType: 'INFERENTIAL',
    contradictionMechanism: 'QUANTITATIVE_CONFLICT',
    inferenceChain: {
      premise1: 'The June total was roughly $50,000.',
      premise2: '$185,000 was wired in June.',
      bridgingAssumption: 'The wire was covered by the same June authorization.',
      conflictConclusion: 'The June total cannot be both.',
    },
  }),

  salad: makeCandidate({
    id: 'salad',
    topic: 'Refreshments at work',
    t1Quote: 'I had salad for lunch at my desk.',
    t2Quote: 'I drank coffee during the afternoon call.',
    t1ContextQuestion: 'What did you have at work?',
    t2ContextQuestion: 'Did you have any refreshments?',
    candidateType: 'INFERENTIAL',
    contradictionMechanism: 'IMPLICIT_INFERENCE',
    inferenceChain: {
      premise1: 'Ate salad for lunch.',
      premise2: 'Drank coffee in the afternoon.',
      bridgingAssumption: 'The witness meant he had nothing else at work.',
      conflictConclusion: 'Minor difference.',
    },
  }),

  neighborTom: makeCandidate({
    id: 'neighbor-tom',
    topic: 'Alone vs neighbor Tom',
    t1Quote: 'No, I was alone. My wife was visiting her sister in Portland.',
    t2Quote: 'My neighbor, Tom, might have seen me. We waved or something in the parking lot.',
    t1ContextQuestion: 'Did you speak to anyone that night?',
    t2ContextQuestion: 'Did anyone see you that evening?',
    candidateType: 'INFERENTIAL',
    contradictionMechanism: 'IMPLICIT_INFERENCE',
    inferenceChain: {
      premise1: 'Said he was alone.',
      premise2: 'Waved to a neighbor in the parking lot.',
      bridgingAssumption: 'Waving to a neighbor in the parking lot means he was not alone.',
      conflictConclusion: 'Tension with "I was alone".',
    },
  }),

  bridged: makeCandidate({
    id: 'bridged',
    topic: 'Suite B vs nurses station',
    t1Quote: 'I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once.',
    t2Quote: "Yes, I stepped down to the 3rd-floor nurses' station at 3:15 PM to review an urgent lab panel.",
    t1ContextQuestion: 'Where were you between 2:00 PM and 4:30 PM?',
    t2ContextQuestion: 'Did you sign a chart at the nurses station at 3:15 PM?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'IMPLICIT_INFERENCE',
    inferenceChain: {
      premise1: 'Claimed unbroken presence in Suite B from 2:00 PM to 4:30 PM.',
      premise2: 'Admitted visiting 3rd-floor nurses station at 3:15 PM.',
      bridgingAssumption: '3:15 PM lies inside 2:00–4:30 PM and a person cannot physically occupy both rooms at once.',
      conflictConclusion: 'Physical impossibility.',
    },
  }),

  vitalsAbsolute: makeCandidate({
    id: 'vitals-absolute',
    topic: 'Intraoperative vitals',
    t1Quote: "None whatsoever. The patient's vitals were textbook from start to finish.",
    t2Quote: 'Well, blood pressure dropped sharply for four minutes, which is why we paused the incision.',
    t1ContextQuestion: 'Were there any intraoperative complications or abnormal vital signs?',
    t2ContextQuestion: 'Why was the sharp dip on the monitor not mentioned earlier?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'OMISSION_CONTRADICTION',
  }),

  vitalsVague: makeCandidate({
    id: 'vitals-vague',
    topic: 'How the procedure went',
    t1Quote: 'The procedure went smoothly.',
    t2Quote: 'Blood pressure dropped sharply for four minutes, which is why we paused the incision.',
    t1ContextQuestion: 'How did the procedure go?',
    t2ContextQuestion: 'What happened during the procedure?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'OMISSION_CONTRADICTION',
  }),

  bedtime: makeCandidate({
    id: 'bedtime',
    topic: 'Bedtime on November 3rd',
    t1Quote: 'Around 10, maybe 10:30.',
    t2Quote: 'It was late. Midnight maybe.',
    t1ContextQuestion: 'What time did you go to sleep?',
    t2ContextQuestion: 'What time did you go to sleep?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'TEMPORAL_CONFLICT',
  }),

  /** One estimate ("roughly $50,000") against an exact ledger figure. */
  payment: makeCandidate({
    id: 'payment',
    topic: 'June consulting payment',
    t1Quote: 'The total payment was roughly $50,000 for preliminary market research.',
    t2Quote: 'The ledger shows we wired $185,000 to Meridian Partners in June.',
    t1ContextQuestion: 'What was the total consulting payment in June?',
    t2ContextQuestion: 'What was the total paid to Meridian Partners in June?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'QUANTITATIVE_CONFLICT',
  }),

  roleShift: makeCandidate({
    id: 'role-shift',
    topic: 'Off-label dosing protocols',
    t1Quote: 'As department chair, I never approved off-label dosing protocols at St. Jude.',
    t2Quote: 'In my private clinic consultations, I occasionally adjusted protocols for complex patients.',
    t1ContextQuestion: 'As department chair, did you ever approve off-label dosing protocols?',
    t2ContextQuestion: 'Did you authorize off-label adjustments in your private practice?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
  }),

  /** Broad absolute denial ("never been anywhere near") vs a narrower later question. */
  locationCovered: makeCandidate({
    id: 'location-covered',
    topic: 'Hargrove Street',
    t1Quote: 'No, never. I have never been anywhere near Hargrove Street.',
    t2Quote: 'Yes, I went to the warehouse once to drop off a package.',
    t1ContextQuestion: 'Have you ever been to the Hargrove Street area?',
    t2ContextQuestion: 'Have you been inside the warehouse on Hargrove Street?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
    subjectEntity: 'Hargrove Street',
  }),

  /** Not absolute: "I wasn't at the warehouse" vs "I was in that general area". */
  locationNotCovered: makeCandidate({
    id: 'location-not-covered',
    topic: 'Hargrove Street warehouse',
    t1Quote: "No, I wasn't at the warehouse that night.",
    t2Quote: 'I was in that general area for a while.',
    t1ContextQuestion: 'Were you at the Hargrove Street warehouse that night?',
    t2ContextQuestion: 'Were you in the Hargrove Street area that night?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'EXPLICIT_NEGATION',
    subjectEntity: 'Hargrove Street',
  }),

  /** Absolute denial about a SPECIFIC place, later question about the wider AREA. */
  locationBroadened: makeCandidate({
    id: 'location-broadened',
    topic: 'Hargrove Street warehouse',
    t1Quote: "No, never. I don't even know where that is.",
    t2Quote: "I mean, I've driven through that part of town. I didn't say I'd never been in that general area.",
    t1ContextQuestion: 'Have you ever been to the Hargrove Street warehouse?',
    t2ContextQuestion: 'Had you ever visited the Hargrove Street area?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'KNOWLEDGE_REVERSAL',
    subjectEntity: 'Hargrove Street',
  }),

  modalityCho: makeCandidate({
    id: 'modality-cho',
    topic: 'Prior knowledge of Daniel Cho',
    t1Quote: "No. I'd never heard of him before this whole thing started.",
    t2Quote: 'I knew of him. We had mutual friends.',
    t1ContextQuestion: 'Had you met Daniel Cho before November 3rd?',
    t2ContextQuestion: 'And Daniel Cho — did you know him?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'KNOWLEDGE_REVERSAL',
    subjectEntity: 'Daniel Cho',
  }),

  /** Contradiction in meaning only: no negation, no antonym, no figures. */
  chicagoMiami: makeCandidate({
    id: 'chicago-miami',
    topic: 'Whereabouts on April 5th',
    t1Quote: 'I was at the trade conference in Chicago that afternoon.',
    t2Quote: 'I was at a client meeting in Miami that afternoon.',
    t1ContextQuestion: 'Where were you on April 5th?',
    t2ContextQuestion: 'Where were you on April 5th?',
    candidateType: 'DIRECT',
    contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
  }),
} satisfies Record<string, LlmCandidate>;

// ---------------------------------------------------------------------------
// Rules, in order
// ---------------------------------------------------------------------------

describe('Adjudicator — the model’s type stands unless a narrow check gives a concrete reason to change it', () => {
  describe('1. FP-QUOTE-NOT-FOUND: the quote must be in the witness’s answers in the right deposition', () => {
    it('dismisses a quote that cannot be found (match below the minimum)', () => {
      const d = decide(S.nda, { t1Grounding: makeGrounded(S.nda.t1Quote, 0.3) });
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.overridden).toBe(true);
      expect(d.ruleId).toBe('FP-QUOTE-NOT-FOUND');
      expect(d.suppressionCategory).toBe('Quote not found');
      expect(d.reason).toMatch(/could not be found/);
    });

    it('boundary: a quote matched at exactly the minimum is used, and an approximate match does not change the model’s type', () => {
      const atMinimum = decide(S.nda, { t1Grounding: makeGrounded(S.nda.t1Quote, MIN_QUOTE_MATCH) });
      expect(atMinimum.ruleId).not.toBe('FP-QUOTE-NOT-FOUND');

      // The old design demoted fuzzy-but-found quotes to INFERENTIAL; now the
      // type stands and the confidence ledger takes the hit instead.
      const fuzzy = decide(S.nda, { t1Grounding: makeGrounded(S.nda.t1Quote, 0.6) });
      expect(fuzzy.finalType).toBe('DIRECT');
      expect(fuzzy.overridden).toBe(false);
    });

    it('dismisses a "quote" that is really the lawyer’s question', () => {
      const leaked: QuoteGroundingResult = {
        ...makeGrounded(S.nda.t1Quote, 0),
        questionLeakage: true,
        citation: 'From a question, not an answer',
      };
      const d = decide(S.nda, { t1Grounding: leaked });
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-QUOTE-NOT-FOUND');
      expect(d.suppressionCategory).toBe('Quote not from the witness');
      expect(d.reason).toMatch(/lawyer's question/);
    });

    it('dismisses a quote taken from the other deposition', () => {
      const swapped: QuoteGroundingResult = {
        ...makeGrounded(S.nda.t2Quote, 0),
        transcriptSwap: true,
        citation: 'From the other deposition',
      };
      const d = decide(S.nda, { t2Grounding: swapped });
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-QUOTE-NOT-FOUND');
      expect(d.suppressionCategory).toBe('Quote from the wrong deposition');
      expect(d.reason).toMatch(/other deposition/);
    });

    it('is checked first: a missing quote outranks every other reason (here, figures within estimate)', () => {
      const d = decide(S.arrival, { t2Grounding: makeGrounded(S.arrival.t2Quote, 0.2) });
      expect(d.ruleId).toBe('FP-QUOTE-NOT-FOUND');
    });
  });

  describe('2. FP-WITHIN-ESTIMATE: dismiss only when the disagreement is about the figure and the figures overlap', () => {
    it('dismisses a model DIRECT on "around 8:00 AM" vs "8:05 AM"', () => {
      const d = decide(S.arrival);
      expect(d.llmCandidateType).toBe('DIRECT');
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.overridden).toBe(true);
      expect(d.ruleId).toBe('FP-WITHIN-ESTIMATE');
      expect(d.suppressionCategory).toBe('Normal approximation');
      expect(d.reason).toContain("'8:00 AM'");
      expect(d.reason).toContain('8:05 AM');
    });

    it('dismisses a model INFERENTIAL on "roughly $50,000" vs "$48,500"', () => {
      const d = decide(S.renewal);
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-WITHIN-ESTIMATE');
    });

    it('boundary: does NOT apply when the mechanism is MUTUALLY_EXCLUSIVE_STATE, even though the times overlap', () => {
      const params = buildParams(S.bostonNewYork);
      expect(params.intervalComparison.overlaps).toBe(true); // precondition

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).not.toBe('FP-WITHIN-ESTIMATE');

      // Same quotes, but the model says the disagreement is about the time itself.
      const aboutTheTime = decide({ ...S.bostonNewYork, contradictionMechanism: 'TEMPORAL_CONFLICT' });
      expect(aboutTheTime.ruleId).toBe('FP-WITHIN-ESTIMATE');
    });

    it('boundary: does NOT apply when the wording is opposed (3:15 PM inside 2:00–4:30 PM after "without stepping out once")', () => {
      const params = buildParams(S.suiteB);
      expect(params.intervalComparison.overlaps).toBe(true); // precondition
      expect(params.polarity.polarityInversion).toBe(true); // precondition

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-CONFIRMED');
    });
  });

  describe('3. FP-COMPATIBLE: the model itself described the pair as compatible', () => {
    it('dismisses a non-exclusive addition ("antibiotics" then "500mg amoxicillin")', () => {
      const d = decide(S.antibiotics);
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.overridden).toBe(true);
      expect(d.ruleId).toBe('FP-COMPATIBLE');
      expect(d.suppressionCategory).toBe('Both can be true');
      expect(d.reason).toMatch(/adds detail without taking anything back/);
    });

    it('dismisses a consistent rephrasing ("never heard of him" / "don’t think I’d met him")', () => {
      const d = decide(S.faceToFace);
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-COMPATIBLE');
      expect(d.reason).toMatch(/same answer in different words/);
    });

    it('keeps the model’s own FALSE_POSITIVE without counting it as an override', () => {
      const d = decide({ ...S.faceToFace, candidateType: 'FALSE_POSITIVE' });
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-COMPATIBLE');
      expect(d.overridden).toBe(false);
    });

    it('boundary: a "compatible" mechanism with opposite wording does not dismiss the model’s DIRECT', () => {
      const d = decide({ ...S.nda, contradictionMechanism: 'CONSISTENT_REPHRASING' });
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-CONFIRMED');
    });

    // A rule used to promote this to INFERENTIAL because the figures differ. It never
    // fired on the development cases and was wrong both times on the held-out cases.
    it('a model FALSE_POSITIVE stands even when its figures differ', () => {
      const d = decide(S.paymentCalledCompatible);
      expect(d.llmCandidateType).toBe('FALSE_POSITIVE');
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-COMPATIBLE');
      expect(d.overridden).toBe(false);
    });

    it('regression: a model FALSE_POSITIVE rephrasing is not promoted because incidental words ("Friday" / "Wednesday") look like differing figures', () => {
      // From the eval set: the custody schedule is restated, not changed.
      const d = decide(
        makeCandidate({
          id: 'custody-schedule',
          topic: 'Custody schedule',
          t1Quote: 'Gavin has her every other weekend, Friday after school to Sunday at six, plus Wednesday dinners.',
          t2Quote: 'The same. Every other weekend and Wednesday dinners.',
          t1ContextQuestion: 'What is the current custody schedule?',
          t2ContextQuestion: 'Has the custody schedule changed since your last deposition?',
          candidateType: 'FALSE_POSITIVE',
          contradictionMechanism: 'CONSISTENT_REPHRASING',
          subjectEntity: 'Custody schedule',
        }),
      );
      expect(d.finalType).toBe('FALSE_POSITIVE');
      expect(d.ruleId).toBe('FP-COMPATIBLE');
      expect(d.overridden).toBe(false);
    });

  });

  describe('4a. DIR-SAME-QUESTION-FIGURES: two figures for one question that cannot be the same estimate', () => {
    it('"roughly $50,000" vs "$185,000", both about the June total: DIRECT despite the bridge the model offered', () => {
      const d = decide(S.paymentSameQuestion);
      expect(d.llmCandidateType).toBe('INFERENTIAL');
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-SAME-QUESTION-FIGURES');
      expect(d.overridden).toBe(true);
      expect(d.reason).toMatch(/^Direct: both answers respond to the same question/);
      expect(d.reason).toContain("'$185,000'");
    });

    it('boundary: a witness who expressed doubt ("I think") stays INFERENTIAL', () => {
      const d = decide({ ...S.paymentSameQuestion, t1Quote: 'I think the total payment was roughly $50,000 for preliminary market research.' });
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.ruleId).toBe('INF-NEEDS-ASSUMPTION');
    });

    it('boundary: different questions stay INFERENTIAL', () => {
      const d = decide({ ...S.paymentSameQuestion, t2ContextQuestion: 'Did you review the bank ledger before today?' });
      expect(d.finalType).toBe('INFERENTIAL');
    });

    it('boundary: two estimates ("about 9" / "around noon") stay as the model read them', () => {
      const d = decide(
        makeCandidate({
          id: 'two-estimates',
          t1Quote: 'I left at about 9 in the morning.',
          t2Quote: 'I left around noon.',
          t1ContextQuestion: 'What time did you leave the house that day?',
          t2ContextQuestion: 'What time did you leave the house that day?',
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'TEMPORAL_CONFLICT',
        }),
      );
      expect(d.finalType).toBe('INFERENTIAL');
    });
  });

  describe('A live defense review never changes the type (it only lowers the score; see confidence tests)', () => {
    const BASES = [
      'NON_EXCLUSIVE_COMPATIBLE',
      'IMPRECISE_APPROXIMATION',
      'QUESTION_SCOPE_SHIFT',
      'MEMORY_FADE_ONLY',
      'GENUINELY_IRRECONCILABLE',
    ] as const;

    it('an INFERENTIAL the review calls compatible stays INFERENTIAL (salad at lunch / coffee in the afternoon)', () => {
      // The old rule let the review dismiss this. In the live eval it "reconciled"
      // real inferential conflicts, so it no longer has a vote on the type.
      for (const basis of ['NON_EXCLUSIVE_COMPATIBLE', 'IMPRECISE_APPROXIMATION'] as const) {
        const d = decide(S.salad, { defenseRebuttal: liveRebuttal(S.salad.id, basis) });
        expect(d.finalType).toBe('INFERENTIAL');
        expect(d.ruleId).toBe('INF-NEEDS-ASSUMPTION');
        expect(d.overridden).toBe(false);
      }
    });

    it('a DIRECT stays DIRECT whether or not our checks confirmed it', () => {
      const confirmed = decide(S.nda, { defenseRebuttal: liveRebuttal(S.nda.id, 'NON_EXCLUSIVE_COMPATIBLE') });
      expect(confirmed.finalType).toBe('DIRECT');
      expect(confirmed.ruleId).toBe('DIR-CONFIRMED');

      const unconfirmed = decide(S.chicagoMiami, {
        defenseRebuttal: liveRebuttal(S.chicagoMiami.id, 'NON_EXCLUSIVE_COMPATIBLE'),
      });
      expect(unconfirmed.finalType).toBe('DIRECT');
      expect(unconfirmed.ruleId).toBe('DIR-AS-READ');
    });

    it('for every scenario and every review outcome, the decision is identical to the decision with no review', () => {
      for (const [name, candidate] of Object.entries(S)) {
        const without = decide(candidate);
        for (const basis of BASES) {
          for (const reconcilable of [true, false]) {
            const withReview = decide(candidate, { defenseRebuttal: liveRebuttal(candidate.id, basis, reconcilable) });
            expect(withReview, `${name} / ${basis} / ${reconcilable}`).toEqual(without);
          }
        }
      }
    });
  });

  describe('4. INF-NEEDS-ASSUMPTION: the conflict depends on an outside assumption', () => {
    it('makes a model DIRECT inferential when the model itself supplied a bridging assumption, and quotes it', () => {
      const d = decide(S.bridged);
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.overridden).toBe(true);
      expect(d.ruleId).toBe('INF-NEEDS-ASSUMPTION');
      expect(d.reason).toBe(
        'Inferential: these conflict only if you accept that 3:15 PM lies inside 2:00–4:30 PM and a person cannot physically occupy both rooms at once.',
      );
    });

    it('makes a model DIRECT inferential when its own mechanism is an implication or scope equivocation', () => {
      for (const mechanism of ['IMPLICIT_INFERENCE', 'SCOPE_SHIFT_EQUIVOCATION'] as const) {
        const d = decide({ ...S.chicagoMiami, contradictionMechanism: mechanism });
        expect(d.finalType).toBe('INFERENTIAL');
        expect(d.ruleId).toBe('INF-NEEDS-ASSUMPTION');
        expect(d.reason).toMatch(/follows from what each one implies/);
      }
    });

    it('never promotes the model’s INFERENTIAL, even with a flat denial vs admission', () => {
      const params = buildParams({ ...S.nda, candidateType: 'INFERENTIAL' });
      expect(params.polarity.polarityInversion).toBe(true); // precondition: strong opposition

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.ruleId).toBe('INF-NEEDS-ASSUMPTION');
      expect(d.overridden).toBe(false);
    });

    it('omission: an absolute first answer that our checks see opposed stays DIRECT ("None whatsoever" / "dropped sharply")', () => {
      const d = decide(S.vitalsAbsolute);
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-CONFIRMED');
    });

    it('omission: a non-absolute first answer is inferential ("went smoothly" / "dropped sharply")', () => {
      const d = decide(S.vitalsVague);
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.ruleId).toBe('INF-NEEDS-ASSUMPTION');
    });
  });

  describe('5. INF-BOTH-ESTIMATES: two estimates of a time or amount that differ', () => {
    it('makes a model DIRECT inferential ("Around 10, maybe 10:30" vs "Midnight maybe")', () => {
      const d = decide(S.bedtime);
      expect(d.llmCandidateType).toBe('DIRECT');
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.overridden).toBe(true);
      expect(d.ruleId).toBe('INF-BOTH-ESTIMATES');
      expect(d.suppressionCategory).toBeNull();
      expect(d.reason).toMatch(/both answers are estimates/);
      expect(d.reason).toContain('Midnight');
    });

    it('boundary: one estimate against an exact record stays DIRECT ("roughly $50,000" vs ledger "$185,000")', () => {
      const d = decide(S.payment);
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-CONFIRMED');
      expect(d.reason).toMatch(/amounts don't overlap even as estimates/);
    });
  });

  describe('6. INF-DIFFERENT-QUESTIONS: the two questions asked about different things', () => {
    it('a role shift (department chair vs private practice) makes a model DIRECT inferential, even with an absolute first answer', () => {
      const params = buildParams(S.roleShift);
      expect(params.scopeAlignment.scopeShiftKind).toBe('role');
      expect(params.t1Hedging.absolutistCount).toBeGreaterThan(0);

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.overridden).toBe(true);
      expect(d.ruleId).toBe('INF-DIFFERENT-QUESTIONS');
      expect(d.reason).toContain("official role ('department chair')");
    });

    it('an absolute first answer keeps DIRECT across a location shift ("never been anywhere near" vs later "warehouse")', () => {
      const params = buildParams(S.locationCovered);
      expect(params.scopeAlignment.scopeShiftKind).toBe('location');

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-CONFIRMED');
    });

    it('an absolute first answer keeps DIRECT across a modality shift ("met" vs "knew of": "never heard of him")', () => {
      const params = buildParams(S.modalityCho);
      expect(params.scopeAlignment.scopeShiftKind).toBe('modality');

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('DIRECT');
      expect(d.ruleId).toBe('DIR-CONFIRMED');
    });

    it('without an absolute first answer, a location shift makes a model DIRECT inferential', () => {
      const params = buildParams(S.locationNotCovered);
      expect(params.scopeAlignment.scopeShiftKind).toBe('location');
      expect(params.t1Hedging.absolutistCount).toBe(0);

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.ruleId).toBe('INF-DIFFERENT-QUESTIONS');
      expect(d.reason).toMatch(/^Inferential: the questions differed \(one question named a specific place/);
    });

    // DISAGREEMENT WITH CURRENT BEHAVIOUR (left failing on purpose).
    // Rule 6 says an absolute first answer "covers the narrower later question",
    // but it does not check which question was narrower. Here the first question
    // was about the Hargrove Street WAREHOUSE and the later one about the wider
    // AREA. "No, never. I don't even know where that is" (the warehouse) is fully
    // consistent with "I've driven through that part of town", and the witness is
    // already pointing at the difference ("I didn't say I'd never been in that
    // general area"). A model DIRECT here must become INFERENTIAL, or a live
    // model calling it DIRECT would get a HIGH impeachment the witness can walk
    // straight out of. (Regression: it used to stay DIRECT at ~92.)
    it('an absolute denial about a specific place does not cover a later, broader question about the area', () => {
      const params = buildParams(S.locationBroadened);
      expect(params.scopeAlignment.scopeShiftKind).toBe('location');

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('INFERENTIAL');
      expect(d.ruleId).toBe('INF-DIFFERENT-QUESTIONS');
    });
  });

  describe('7. DIRECT: DIR-CONFIRMED when our checks back the reading, DIR-AS-READ otherwise', () => {
    it('DIR-CONFIRMED names the word-level evidence', () => {
      const d = decide(S.nda);
      expect(d.finalType).toBe('DIRECT');
      expect(d.overridden).toBe(false);
      expect(d.ruleId).toBe('DIR-CONFIRMED');
      expect(d.suppressionCategory).toBeNull();
      expect(d.reason).toMatch(/our own checks agree: one answer denies what the other affirms/);
    });

    it('DIR-AS-READ: a model DIRECT with no word-level opposition stays DIRECT (no longer demoted)', () => {
      const params = buildParams(S.chicagoMiami);
      // precondition: nothing at word level to confirm or refute the reading
      expect(params.polarity.polarityInversion).toBe(false);
      expect(params.polarity.matchedAntonymPairs).toEqual([]);
      expect(params.intervalComparison.overlaps).toBeNull();

      const d = adjudicateCandidate(params);
      expect(d.finalType).toBe('DIRECT');
      expect(d.overridden).toBe(false);
      expect(d.ruleId).toBe('DIR-AS-READ');
      expect(d.reason).toMatch(/found no explicit opposite wording/);
    });
  });

  describe('Reasons are written for lawyers', () => {
    const decisions = Object.entries(S).map(([name, candidate]) => ({ name, d: decide(candidate) }));

    it('the scenarios above reach every rule', () => {
      const reached = new Set<AdjudicationRuleId>([
        ...decisions.map((x) => x.d.ruleId),
        decide(S.nda, { t1Grounding: makeGrounded(S.nda.t1Quote, 0.1) }).ruleId,
      ]);
      const all: AdjudicationRuleId[] = [
        'FP-QUOTE-NOT-FOUND',
        'FP-WITHIN-ESTIMATE',
        'FP-COMPATIBLE',
        'DIR-SAME-QUESTION-FIGURES',
        'INF-NEEDS-ASSUMPTION',
        'INF-BOTH-ESTIMATES',
        'INF-DIFFERENT-QUESTIONS',
        'DIR-CONFIRMED',
        'DIR-AS-READ',
      ];
      expect([...reached].sort()).toEqual([...all].sort());
    });

    it('contain no rule IDs, enum or mechanism names, and open with a label matching the final type', () => {
      for (const { name, d } of decisions) {
        expectPlainEnglish(d.reason);
        const opener =
          d.finalType === 'DIRECT'
            ? /^Direct: /
            : d.finalType === 'FALSE_POSITIVE'
              ? /^Dismissed: /
              : /^(Inferential|Kept for review): /;
        expect(d.reason, name).toMatch(opener);
        expect(d.overridden, name).toBe(d.finalType !== d.llmCandidateType);
        if (d.finalType === 'FALSE_POSITIVE') {
          expect(d.suppressionCategory, name).toBeTruthy();
          expectPlainEnglish(d.suppressionCategory!);
        } else {
          expect(d.suppressionCategory, name).toBeNull();
        }
      }
    });
  });
});

// ---------------------------------------------------------------------------
// Offline stand-in for the opposing-counsel review
// ---------------------------------------------------------------------------

describe('synthesizeDefenseRebuttal — plain-English opposing-counsel view when no live review ran', () => {
  it('DIRECT: irreconcilable; with an absolute first answer the tip is to read it back word for word', () => {
    const r = rebuttalFor(S.nda);
    expect(r.candidateId).toBe(S.nda.id);
    expect(r.reconcilable).toBe(false);
    expect(r.reconciliationBasis).toBe('GENUINELY_IRRECONCILABLE');
    expect(r.defenseArgument).toMatch(/misspoke or misunderstood/);
    expect(r.counterImpeachmentTip).toMatch(/word for word/);
  });

  it('DIRECT without absolute language: expect "honest mistake"', () => {
    const r = rebuttalFor(S.chicagoMiami);
    expect(r.reconcilable).toBe(false);
    expect(r.defenseArgument).toMatch(/honest mistake/);
  });

  it('within estimate: reconcilable as approximation, naming both figures', () => {
    const r = rebuttalFor(S.arrival);
    expect(r.reconcilable).toBe(true);
    expect(r.reconciliationBasis).toBe('IMPRECISE_APPROXIMATION');
    expect(r.defenseArgument).toContain("'8:00 AM'");
    expect(r.counterImpeachmentTip).toMatch(/Leave it alone/);
  });

  it('quote not found: tells the lawyer not to use it', () => {
    const r = rebuttalFor(S.nda, { t1Grounding: makeGrounded(S.nda.t1Quote, 0.2) });
    expect(r.reconcilable).toBe(true);
    expect(r.counterImpeachmentTip).toMatch(/Do not use this/);
  });

  it('compatible: both can be true', () => {
    const r = rebuttalFor(S.antibiotics);
    expect(r.reconcilable).toBe(true);
    expect(r.reconciliationBasis).toBe('NON_EXCLUSIVE_COMPATIBLE');
  });

  it('both estimates: concede the estimate, then show the gap between the figures', () => {
    const r = rebuttalFor(S.bedtime);
    expect(r.reconcilable).toBe(true);
    expect(r.reconciliationBasis).toBe('IMPRECISE_APPROXIMATION');
    expect(r.defenseArgument).toContain('"Around"');
    expect(r.counterImpeachmentTip).toContain('Midnight');
  });

  it('different questions: argues each answer was literally true, quoting how the questions differed', () => {
    const r = rebuttalFor(S.roleShift);
    expect(r.reconcilable).toBe(true);
    expect(r.reconciliationBasis).toBe('QUESTION_SCOPE_SHIFT');
    expect(r.defenseArgument).toContain("official role ('department chair')");
  });

  it('needs an assumption and the questions differed: leads with the different questions (waving is not speaking)', () => {
    // "Did you speak to anyone?" vs "Did anyone see you?": the strongest defence
    // to "alone" vs "waved to Tom" is that he answered a question about talking.
    const r = rebuttalFor(S.neighborTom);
    expect(r.reconcilable).toBe(true);
    expect(r.reconciliationBasis).toBe('QUESTION_SCOPE_SHIFT');
    expect(r.defenseArgument).toContain("('speak to')");
  });

  it('needs an assumption, same question, witness unsure: memory fade', () => {
    const r = rebuttalFor({
      ...S.neighborTom,
      t1ContextQuestion: 'Did anyone see you that evening?',
      t2ContextQuestion: 'Did anyone see you that evening?',
    });
    expect(r.reconcilable).toBe(true);
    expect(r.reconciliationBasis).toBe('MEMORY_FADE_ONLY');
    expect(r.defenseArgument).toContain('"might have"');
  });

  it('every branch is schema-valid and free of rule IDs, enum names and other jargon', () => {
    for (const candidate of Object.values(S)) {
      const r = rebuttalFor(candidate);
      expect(DefenseRebuttalSchema.safeParse(r).success).toBe(true);
      expectPlainEnglish(r.defenseArgument);
      expectPlainEnglish(r.counterImpeachmentTip);
    }
  });

  // Regression. Sample case mercer-4: "As department chair, I never approved off-label dosing
  // protocols" vs "In my private clinic consultations, I occasionally adjusted
  // protocols". The model called it INFERENTIAL, so the rebuttal goes through the
  // "needs an assumption" branch, which says "The witness hedged ("occasionally")".
  // "Occasionally" is a frequency, not doubt; the confidence ledger already
  // ignores approximation words in a non-figure conflict, so the two disagree.
  // The defence's real argument here is the role shift (chair vs private
  // practice), which the rebuttal does not mention.
  it('does not call "occasionally" a hedge in a non-figure conflict (mercer-4)', () => {
    const r = rebuttalFor({
      ...S.roleShift,
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'SCOPE_SHIFT_EQUIVOCATION',
      inferenceChain: {
        ...S.roleShift.inferenceChain,
        bridgingAssumption: 'A denial limited to his role as department chair does not cover his private clinic.',
      },
    });
    expect(r.defenseArgument).not.toMatch(/hedged/);
  });

  // Regression. Sample case vance-3: "I left the office at 5:00 PM sharp and drove straight
  // home" vs "I badged into the Floor 4 server room at 7:15 PM". With no hedge,
  // the rebuttal is labelled GENUINELY_IRRECONCILABLE (reconcilable: false) while
  // its own argument says "The answers don't literally contradict; they conflict
  // only if you accept that ... unless Vance made an undisclosed return trip".
  // Opposing counsel plainly has a reconciliation (he went back later); the
  // label contradicts the text and the live reviewer's contract ("reconcilable
  // false only for GENUINELY_IRRECONCILABLE").
  it('an unhedged inferential finding is not labelled irreconcilable while arguing it is reconcilable (vance-3)', () => {
    const r = rebuttalFor(
      makeCandidate({
        id: 'vance-3',
        t1Quote: 'I left the office at 5:00 PM sharp and drove straight home.',
        t2Quote: 'I badged into the Floor 4 server room at 7:15 PM to pull the backup drives.',
        t1ContextQuestion: 'When did you leave Apex headquarters on the evening of June 14th?',
        t2ContextQuestion: 'Walk me through your movements on the evening of June 14th after business hours.',
        candidateType: 'INFERENTIAL',
        contradictionMechanism: 'IMPLICIT_INFERENCE',
        inferenceChain: {
          premise1: 'Left at 5:00 PM and drove home.',
          premise2: 'Badged into the server room at 7:15 PM.',
          bridgingAssumption: 'He did not return to the office after driving home.',
          conflictConclusion: 'Undisclosed return trip.',
        },
      }),
    );
    expect(r.defenseArgument).toMatch(/don't literally contradict/);
    expect(r.reconciliationBasis).not.toBe('GENUINELY_IRRECONCILABLE');
  });
});
