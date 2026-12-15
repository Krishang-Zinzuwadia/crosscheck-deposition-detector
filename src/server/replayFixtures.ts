import { createHash } from 'node:crypto';
import { SAMPLE_CASES } from '../data/sampleCases';
import {
  LlmExtractionResponseSchema,
  type LlmCandidate,
} from '../engine/types';

export interface ReplayFixtureMatch {
  caseId: string;
  candidates: LlmCandidate[];
}

const RAW_REPLAY_FIXTURES: Record<string, LlmCandidate[]> = {
  'state-v-webb': [
    {
      id: 'webb-1',
      topic: 'Prior Knowledge of Daniel Cho',
      t1TurnId: 'T1-Q6',
      t2TurnId: 'T2-Q6',
      t1Quote: "No. I'd never heard of him before this whole thing started.",
      t2Quote: 'I knew of him. We had mutual friends.',
      t1ContextQuestion: 'Had you met Daniel Cho before November 3rd?',
      t2ContextQuestion: 'And Daniel Cho — did you know him?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'KNOWLEDGE_REVERSAL',
      inferenceChain: {
        premise1:
          'On March 14, 2023, Marcus Webb testified unequivocally that he had never heard of Daniel Cho prior to the investigation.',
        premise2:
          'On September 9, 2023, Marcus Webb admitted that he knew of Daniel Cho and shared mutual friends with him.',
        bridgingAssumption: null,
        conflictConclusion:
          'A witness cannot both have never heard of an individual and simultaneously know of him through mutual friends.',
      },
      subjectEntity: 'Daniel Cho',
      legalSignificance:
        'Directly impeaches Webb’s claimed lack of connection to a central figure in the November 3rd events and undermines his credibility under FRE 613(b).',
      impeachmentScript: {
        commit:
          'Mr. Webb, you just told us under oath that you knew of Daniel Cho and shared mutual friends with him, correct?',
        credit:
          'You remember giving your sworn deposition on March 14, 2023, with a court reporter present and your oath to tell the truth, when events were six months fresher in your mind?',
        confront:
          'When asked on March 14, 2023 whether you had met Daniel Cho before November 3rd, didn’t you testify: "No. I\'d never heard of him before this whole thing started"?',
      },
    },
    {
      id: 'webb-2',
      topic: 'Remaining Home All Evening vs. Leaving for Groceries',
      t1TurnId: 'T1-Q1',
      t2TurnId: 'T2-Q1',
      t1Quote: 'I was at home all evening.',
      t2Quote:
        'I think I went out briefly to get some groceries, maybe around 7:30, but came right back.',
      t1ContextQuestion: 'Where were you on the evening of November 3rd?',
      t2ContextQuestion: 'Walk me through the evening of November 3rd again.',
      candidateType: 'DIRECT',
      contradictionMechanism: 'MUTUALLY_EXCLUSIVE_STATE',
      inferenceChain: {
        premise1:
          'In his March 14, 2023 deposition, Webb stated unconditionally that he remained at home all evening on November 3rd.',
        premise2:
          'In his September 9, 2023 deposition, Webb testified that he went out around 7:30 PM to buy groceries.',
        bridgingAssumption: null,
        conflictConclusion:
          'Remaining at home all evening and leaving the residence at 7:30 PM are mutually exclusive alibi accounts.',
      },
      subjectEntity: 'November 3rd evening alibi',
      legalSignificance:
        'Breaches Webb’s unbroken home-alibi defense during the critical evening window on November 3rd, opening a gap for travel to the incident location.',
      impeachmentScript: {
        commit:
          'Mr. Webb, today your testimony is that you left your home around 7:30 PM on November 3rd to pick up groceries, is that right?',
        credit:
          'Back on March 14, 2023, when you gave sworn testimony under penalty of perjury much closer to November 3rd, you were asked directly where you were that evening?',
        confront:
          'You did not mention any grocery trip — instead, you swore under oath: "I was at home all evening." Isn’t that what you said?',
      },
    },
    {
      id: 'webb-3',
      topic: 'Familiarity with Hargrove Street Location',
      t1TurnId: 'T1-Q4',
      t2TurnId: 'T2-Q5',
      t1Quote: "No, never. I don't even know where that is.",
      t2Quote:
        "I mean, I've driven through that part of town. I didn't say I'd never been in that general area.",
      t1ContextQuestion:
        'Have you ever been to the Hargrove Street warehouse?',
      t2ContextQuestion: 'Had you ever visited the Hargrove Street area?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'SCOPE_SHIFT_EQUIVOCATION',
      inferenceChain: {
        premise1:
          'When asked about the Hargrove Street warehouse on March 14, 2023, Webb denied ever going there and added "I don\'t even know where that is."',
        premise2:
          'When asked about the Hargrove Street area on September 9, 2023, Webb acknowledged having driven through "that part of town."',
        bridgingAssumption:
          'Knowing which part of town Hargrove Street is located in well enough to recall driving through it conflicts with claiming total geographic ignorance ("I don\'t even know where that is"), even though the examiner broadened the question from a specific warehouse to the surrounding area.',
        conflictConclusion:
          'Webb’s second answer walks back his earlier assertion of complete unfamiliarity with the Hargrove Street location via a scope-shifted distinction.',
      },
      subjectEntity: 'Hargrove Street warehouse / area',
      legalSignificance:
        'Shows material equivocation regarding proximity to the Hargrove Street warehouse; counsel must account for the question-scope broadening from "warehouse" to "area."',
      impeachmentScript: {
        commit:
          'Mr. Webb, you now acknowledge that you know where the Hargrove Street area is and have driven through that part of town, correct?',
        credit:
          'You swore to tell the complete truth at your March 14, 2023 deposition when asked about the Hargrove Street warehouse?',
        confront:
          'You didn’t just deny entering the warehouse — you testified: "No, never. I don\'t even know where that is." Why did you claim you didn’t even know where it was?',
      },
    },
    {
      id: 'webb-4',
      topic: 'Bedtime on the Evening of November 3rd',
      t1TurnId: 'T1-Q3',
      t2TurnId: 'T2-Q4',
      t1Quote: 'Around 10, maybe 10:30.',
      t2Quote: 'It was late. Midnight maybe.',
      t1ContextQuestion: 'What time did you go to sleep?',
      t2ContextQuestion: 'What time did you go to sleep?',
      // Deliberate realistic LLM misclassification (DIRECT instead of INFERENTIAL):
      // Stage 3 deterministically overrides this to INFERENTIAL via INF-TEMPORAL-ESTIMATE.
      candidateType: 'DIRECT',
      contradictionMechanism: 'TEMPORAL_CONFLICT',
      inferenceChain: {
        premise1:
          'On March 14, 2023, Webb estimated he went to sleep around 10:00 or 10:30 PM because he had work the next morning.',
        premise2:
          'On September 9, 2023, Webb estimated he went to sleep around midnight because he had trouble sleeping.',
        bridgingAssumption: null,
        conflictConclusion:
          'The estimated bedtime shifted later by 90 to 120 minutes across the two depositions, accompanied by differing explanations (work the next morning vs. trouble sleeping).',
      },
      subjectEntity: 'November 3rd bedtime',
      legalSignificance:
        'A 1.5-to-2-hour shift in late-evening timeline matters if the incident occurred after 10:30 PM, though both answers are hedged estimates rather than exact timestamps.',
      impeachmentScript: {
        commit:
          'Mr. Webb, you just testified that on November 3rd you stayed up late until around midnight because you had trouble sleeping, correct?',
        credit:
          'Six months earlier, on March 14, 2023, you were asked the exact same question under oath: "What time did you go to sleep?"',
        confront:
          'At that deposition you testified: "Around 10, maybe 10:30. I had work the next morning." Which account of your night is accurate?',
      },
    },
    {
      id: 'webb-5',
      topic: 'Being Alone vs. Seeing Neighbor Tom in the Parking Lot',
      t1TurnId: 'T1-Q2',
      t2TurnId: 'T2-Q3',
      t1Quote:
        'No, I was alone. My wife was visiting her sister in Portland.',
      t2Quote:
        'My neighbor, Tom, might have seen me. We waved or something in the parking lot.',
      t1ContextQuestion: 'Did you speak to anyone that night?',
      t2ContextQuestion: 'Did anyone see you that evening?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'IMPLICIT_INFERENCE',
      inferenceChain: {
        premise1:
          'When asked on March 14, 2023 if he spoke to anyone that night, Webb answered "No, I was alone."',
        premise2:
          'When asked on September 9, 2023 if anyone saw him that evening, Webb said his neighbor Tom might have seen him and they waved in the parking lot.',
        bridgingAssumption:
          'Waving to a neighbor in the parking lot implies leaving the residence and having brief human contact, which stands in tension with claiming "I was alone," though waving does not literally contradict saying he did not speak to anyone.',
        conflictConclusion:
          'The parking-lot encounter with Tom indirectly undermines Webb’s initial portrayal of an isolated night indoors, subject to the question shift from "speak to" to "see."',
      },
      subjectEntity: 'Neighbor Tom / evening contact',
      legalSignificance:
        'Corroborates that Webb exited his home into the parking lot on November 3rd and identifies a potential third-party witness (Tom) not disclosed in Deposition 1.',
      impeachmentScript: {
        commit:
          'Mr. Webb, you now recall stepping out into the parking lot and waving to your neighbor Tom on the evening of November 3rd?',
        credit:
          'At your March 14, 2023 deposition under oath, counsel asked about your contact with anyone else that night?',
        confront:
          'You testified: "No, I was alone. My wife was visiting her sister in Portland" — never once mentioning seeing Tom in the parking lot, correct?',
      },
    },
    {
      id: 'webb-6',
      topic: 'Ordering Pizza vs. Buying Groceries',
      t1TurnId: 'T1-Q1',
      t2TurnId: 'T2-Q2',
      t1Quote: 'I ordered pizza around 7pm and watched TV.',
      t2Quote:
        "I might have done both. I don't remember exactly, it was almost a year ago.",
      t1ContextQuestion: 'Where were you on the evening of November 3rd?',
      t2ContextQuestion:
        "You mentioned last time you ordered pizza. Now you're saying groceries?",
      candidateType: 'FALSE_POSITIVE',
      contradictionMechanism: 'NON_EXCLUSIVE_ADDITION',
      inferenceChain: {
        premise1:
          'On March 14, 2023, Webb stated he ordered pizza around 7:00 PM and watched TV.',
        premise2:
          'When asked about the pizza versus groceries on September 9, 2023, Webb stated he might have done both and could not remember exactly a year later.',
        bridgingAssumption:
          'Ordering pizza and buying groceries are non-exclusive activities that can both occur on the same evening, and the witness explicitly reconciles them without denying ordering pizza.',
        conflictConclusion:
          'No logical contradiction exists between ordering pizza and also purchasing groceries; this is a non-exclusive addition paired with memory uncertainty.',
      },
      subjectEntity: 'Dinner / pizza and groceries',
      legalSignificance:
        'Not independently impeachable as a factual contradiction because both events can coexist; the real impeachment point is leaving the home (captured separately).',
      impeachmentScript: {
        commit:
          'Mr. Webb, you say today that you might have both ordered pizza and gone out for groceries on November 3rd?',
        credit:
          'On March 14, 2023, you recalled ordering pizza around 7:00 PM and watching TV?',
        confront:
          'You agree that you mentioned only ordering pizza on March 14, 2023, and now say "I might have done both"?',
      },
    },
    {
      id: 'webb-7',
      topic: 'Meeting Daniel Cho Face-to-Face',
      t1TurnId: 'T1-Q6',
      t2TurnId: 'T2-Q6',
      t1Quote: "No. I'd never heard of him before this whole thing started.",
      t2Quote: "I don't think I'd met him face to face.",
      t1ContextQuestion: 'Had you met Daniel Cho before November 3rd?',
      t2ContextQuestion: 'And Daniel Cho — did you know him?',
      candidateType: 'FALSE_POSITIVE',
      contradictionMechanism: 'CONSISTENT_REPHRASING',
      inferenceChain: {
        premise1:
          'On March 14, 2023, Webb answered "No" to whether he had met Daniel Cho before November 3rd.',
        premise2:
          'On September 9, 2023, Webb stated he did not think he had met Daniel Cho face to face.',
        bridgingAssumption:
          'Both clauses consistently deny an in-person meeting; adding epistemic hedging ("I don\'t think") softens certainty without inverting polarity into an affirmative admission of meeting.',
        conflictConclusion:
          'Consistent negative polarity on the narrow issue of an in-person meeting (whereas the actual contradiction lies in denying ever having heard of Cho).',
      },
      subjectEntity: 'In-person meeting with Daniel Cho',
      legalSignificance:
        'Attempting to impeach strictly on whether Webb met Cho face-to-face will fail because both statements deny an in-person meeting; focus cross-examination on "never heard of him" vs. "knew of him."',
      impeachmentScript: {
        commit:
          'Mr. Webb, you testified on September 9th that you did not think you had met Daniel Cho face to face?',
        credit:
          'That narrow point is consistent with your March 14th denial of having met him — unlike your claim that you had never heard of him.',
        confront:
          'On March 14th you went far further than denying a face-to-face meeting by swearing: "No. I\'d never heard of him before this whole thing started."',
      },
    },
  ],

  'apex-v-vance': [
    {
      id: 'vance-1',
      topic: 'Execution of Meridian Non-Disclosure Agreement',
      t1TurnId: 'T1-Q7',
      t2TurnId: 'T2-Q7',
      t1Quote:
        'No, never. I never signed any non-disclosure agreement with Meridian.',
      t2Quote:
        'I signed the mutual confidentiality agreement with Meridian on June 2nd.',
      t1ContextQuestion:
        'Did you ever execute a non-disclosure agreement with Meridian Partners?',
      t2ContextQuestion:
        'Let me show you Exhibit 12. Did you sign a confidentiality contract with Meridian?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'EXPLICIT_NEGATION',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Julian Vance issued an absolutist denial that he ever signed any non-disclosure agreement with Meridian.',
        premise2:
          'On October 18, 2024, when shown Exhibit 12, Vance admitted signing the mutual confidentiality agreement with Meridian on June 2nd.',
        bridgingAssumption: null,
        conflictConclusion:
          'An absolutist denial of ever signing an NDA with Meridian directly contradicts admitting to signing the June 2nd mutual confidentiality agreement.',
      },
      subjectEntity: 'Meridian confidentiality / NDA contract',
      legalSignificance:
        'Textbook absolutist-denial impeachment establishing undisclosed commercial ties to a competitor prior to the alleged data exfiltration.',
      impeachmentScript: {
        commit:
          'Mr. Vance, looking at Exhibit 12, you admit you signed a mutual confidentiality agreement with Meridian on June 2nd, correct?',
        credit:
          'You remember testifying under oath on February 10, 2024, when you swore to give truthful and complete answers?',
        confront:
          'When asked directly whether you ever executed an NDA with Meridian Partners, didn’t you testify: "No, never. I never signed any non-disclosure agreement with Meridian"?',
      },
    },
    {
      id: 'vance-2',
      topic: 'June Consulting Payment to Meridian Partners',
      t1TurnId: 'T1-Q5',
      t2TurnId: 'T2-Q5',
      t1Quote:
        'The total payment was roughly $50,000 for preliminary market research.',
      t2Quote:
        'The ledger shows we wired $185,000 to Meridian Partners in June.',
      t1ContextQuestion:
        'What was the total consulting payment authorized to Meridian Partners in June?',
      t2ContextQuestion:
        "Now that you've reviewed the bank ledger, what was the total paid to Meridian Partners in June?",
      candidateType: 'DIRECT',
      contradictionMechanism: 'QUANTITATIVE_CONFLICT',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Vance testified the total June consulting payment to Meridian Partners was roughly $50,000.',
        premise2:
          'On October 18, 2024, Vance acknowledged the bank ledger shows $185,000 was wired to Meridian Partners in June.',
        bridgingAssumption: null,
        conflictConclusion:
          'Even expanding "roughly $50,000" by ±15% ([$42,500, $57,500]), $185,000 exceeds the upper bound by $127,500 (a 270% understatement).',
      },
      subjectEntity: 'Meridian Partners June wire transfer',
      legalSignificance:
        'Materially understated corporate disbursement by $135,000, far beyond any reasonable rounding tolerance, supporting scienter on the fraud claim.',
      impeachmentScript: {
        commit:
          'Mr. Vance, you now acknowledge that $185,000 was wired to Meridian Partners in June, correct?',
        credit:
          'At your February 10, 2024 deposition under oath, you were asked the total consulting payment authorized to Meridian Partners in June?',
        confront:
          'Before seeing the bank ledger, didn’t you swear under oath: "The total payment was roughly $50,000 for preliminary market research"?',
      },
    },
    {
      id: 'vance-3',
      topic: 'Evening Departure at 5:00 PM Sharp vs. 7:15 PM Server Room Access',
      t1TurnId: 'T1-Q6',
      t2TurnId: 'T2-Q6',
      t1Quote: 'I left the office at 5:00 PM sharp and drove straight home.',
      t2Quote:
        'I badged into the Floor 4 server room at 7:15 PM to pull the backup drives.',
      t1ContextQuestion:
        'When did you leave Apex headquarters on the evening of June 14th?',
      t2ContextQuestion:
        'Walk me through your movements on the evening of June 14th after business hours.',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'IMPLICIT_INFERENCE',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Vance testified with precision that he left the office at 5:00 PM sharp on June 14th and drove straight home.',
        premise2:
          'On October 18, 2024, Vance testified that he badged into the Floor 4 server room at 7:15 PM to pull backup drives.',
        bridgingAssumption:
          'Leaving headquarters at 5:00 PM sharp and driving straight home is physically inconsistent with badging into the Floor 4 server room 2 hours and 15 minutes later unless Vance made an undisclosed return trip.',
        conflictConclusion:
          'Vance’s precise 5:00 PM departure-and-straight-home alibi cannot be reconciled with his 7:15 PM server-room badge access without a material undisclosed return.',
      },
      subjectEntity: 'June 14th evening server-room access',
      legalSignificance:
        'Places Vance physically inside the restricted Floor 4 server room pulling backup drives more than two hours after he swore he drove straight home.',
      impeachmentScript: {
        commit:
          'Mr. Vance, you now admit that at 7:15 PM on June 14th you badged into the Floor 4 server room to pull backup drives, correct?',
        credit:
          'When deposed under oath on February 10, 2024, you gave an exact, unhedged timestamp for leaving headquarters that evening?',
        confront:
          'You swore: "I left the office at 5:00 PM sharp and drove straight home." You never disclosed being in the server room at 7:15 PM, did you?',
      },
    },
    {
      id: 'vance-4',
      topic: 'Morning Arrival Time at Apex Headquarters',
      t1TurnId: 'T1-Q1',
      t2TurnId: 'T2-Q1',
      t1Quote: 'I arrived around 8:00 AM to prepare for the board briefing.',
      t2Quote: 'According to the lobby log, I got in at 8:05 AM.',
      t1ContextQuestion:
        'What time did you arrive at Apex headquarters on June 14th?',
      t2ContextQuestion:
        "Let's confirm your arrival time at headquarters on June 14th.",
      // Deliberate LLM false-alarm misclassification (DIRECT):
      // Stage 3 overrides to FALSE_POSITIVE via FP-TOLERANCE-OVERLAP (±15m window).
      candidateType: 'DIRECT',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Vance testified he arrived around 8:00 AM.',
        premise2:
          'On October 18, 2024, Vance confirmed the lobby log shows he arrived at 8:05 AM.',
        bridgingAssumption: null,
        conflictConclusion:
          'The two statements specify 8:00 AM and 8:05 AM, a 5-minute difference that falls strictly within "around 8:00 AM" approximation tolerance.',
      },
      subjectEntity: 'June 14th morning arrival time',
      legalSignificance:
        'Harmless 5-minute variance inside an explicit "around 8:00 AM" approximation; attempting to impeach on this point damages examiner credibility.',
      impeachmentScript: {
        commit: 'Do not impeach — 8:05 AM is consistent with "around 8:00 AM."',
        credit:
          'Deterministic tolerance verification confirms 8:05 AM lies within [7:45 AM, 8:15 AM].',
        confront:
          'Suppress from cross-examination outline to preserve courtroom credibility for material contradictions.',
      },
    },
    {
      id: 'vance-5',
      topic: 'Q2 Enterprise Licensing Renewal Amount',
      t1TurnId: 'T1-Q2',
      t2TurnId: 'T2-Q2',
      t1Quote:
        'It was roughly $50,000, all documented on standard purchase orders.',
      t2Quote: 'The final invoice came to $48,500.',
      t1ContextQuestion:
        'How much did Apex reimburse for the Q2 enterprise licensing renewal?',
      t2ContextQuestion:
        'Do you recall the exact amount for the Q2 enterprise licensing renewal?',
      // Deliberate LLM false-alarm misclassification (INFERENTIAL):
      // Stage 3 overrides to FALSE_POSITIVE via FP-TOLERANCE-OVERLAP (±15% currency window).
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Vance estimated the Q2 enterprise licensing renewal at roughly $50,000.',
        premise2:
          'On October 18, 2024, Vance gave the final invoice figure of $48,500.',
        bridgingAssumption:
          'The approximate estimate of roughly $50,000 differs by $1,500 (3%) from the exact $48,500 invoice amount.',
        conflictConclusion:
          '$48,500 falls strictly inside the ±15% tolerance band ([$42,500, $57,500]) for "roughly $50,000" and is not a contradiction.',
      },
      subjectEntity: 'Q2 enterprise licensing renewal invoice',
      legalSignificance:
        'A 3% rounding difference on a hedged figure ("roughly $50,000" vs. "$48,500") is completely consistent testimony.',
      impeachmentScript: {
        commit:
          'Do not impeach — $48,500 is within 3% of "roughly $50,000."',
        credit:
          'Deterministic currency tolerance confirms overlap inside [$42,500, $57,500].',
        confront:
          'Suppress from impeachment packet and focus instead on the $50,000 vs. $185,000 Meridian wire discrepancy.',
      },
    },
    {
      id: 'vance-6',
      topic: 'Duration of Internal Security Review',
      t1TurnId: 'T1-Q3',
      t2TurnId: 'T2-Q3',
      t1Quote: 'The review took about three weeks from kickoff to sign-off.',
      t2Quote: 'It ran for 21 days from start to finish.',
      t1ContextQuestion:
        'How long did the internal security review of the client database last?',
      t2ContextQuestion:
        'How many days did that internal security review actually run?',
      candidateType: 'FALSE_POSITIVE',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Vance testified the security review lasted about three weeks.',
        premise2:
          'On October 18, 2024, Vance testified the review ran for 21 days.',
        bridgingAssumption:
          'Three weeks equals exactly 21 days; both statements express the identical duration using different units.',
        conflictConclusion:
          'Exact unit equivalence (3 weeks = 21 days); zero discrepancy exists.',
      },
      subjectEntity: 'Internal security review duration',
      legalSignificance:
        'Unit conversion equivalence (three weeks = 21 days) — zero impeachment value.',
      impeachmentScript: {
        commit: 'Do not impeach — 3 weeks and 21 days are identical durations.',
        credit:
          'Deterministic duration normalization converts both statements to 21 days.',
        confront: 'Suppress as a verified non-contradiction.',
      },
    },
    {
      id: 'vance-7',
      topic: 'Number of May Emails with Meridian Engineering Director',
      t1TurnId: 'T1-Q4',
      t2TurnId: 'T2-Q4',
      t1Quote:
        'I sent maybe a dozen emails at most, strictly about routine integration specs.',
      t2Quote: 'Looking at the export, there were 11 emails in May.',
      t1ContextQuestion:
        "How many emails did you exchange with Meridian's director of engineering in May?",
      t2ContextQuestion:
        "Our records show your May correspondence with Meridian's engineering director. How many emails were there?",
      candidateType: 'FALSE_POSITIVE',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On February 10, 2024, Vance estimated sending "maybe a dozen emails at most" in May.',
        premise2:
          'On October 18, 2024, Vance confirmed the export contained 11 emails in May.',
        bridgingAssumption:
          '"Maybe a dozen" (12 ± 15%) encompasses 11 emails, and "at most" explicitly establishes an upper bound that 11 satisfies.',
        conflictConclusion:
          '11 emails is completely consistent with "maybe a dozen emails at most."',
      },
      subjectEntity: 'May email count with Meridian',
      legalSignificance:
        'Exact compliance with both a hedged count ("maybe a dozen") and an upper-bound qualifier ("at most") — zero impeachment value.',
      impeachmentScript: {
        commit:
          'Do not impeach — 11 emails satisfies "maybe a dozen emails at most."',
        credit:
          'Deterministic count tolerance verifies 11 ∈ [10, 14].',
        confront: 'Suppress as a verified false positive.',
      },
    },
  ],

  'mercer-v-st-jude': [
    {
      id: 'mercer-1',
      topic: 'Intraoperative Vital Signs & Four-Minute Blood Pressure Drop',
      t1TurnId: 'T1-Q3',
      t2TurnId: 'T2-Q3',
      t1Quote:
        "None whatsoever. The patient's vitals were textbook from start to finish.",
      t2Quote:
        'Well, blood pressure dropped sharply for four minutes, which is why we paused the incision.',
      t1ContextQuestion:
        'Were there any intraoperative complications or abnormal vital signs during the procedure?',
      t2ContextQuestion:
        "The anesthesia monitor printout shows a sharp dip mid-surgery. Why wasn't that mentioned earlier?",
      candidateType: 'DIRECT',
      contradictionMechanism: 'OMISSION_CONTRADICTION',
      inferenceChain: {
        premise1:
          'On January 18, 2024, Dr. Thorne swore there were no intraoperative complications or abnormal vitals whatsoever ("textbook from start to finish").',
        premise2:
          'On November 4, 2024, when confronted with the anesthesia monitor printout, Dr. Thorne admitted blood pressure dropped sharply for four minutes, forcing a pause in the incision.',
        bridgingAssumption: null,
        conflictConclusion:
          'An absolutist denial of any abnormal vitals ("None whatsoever... textbook from start to finish") directly contradicts an acute four-minute hypotensive event that halted surgery.',
      },
      subjectEntity: 'Intraoperative vital signs',
      legalSignificance:
        'Classic impeachment by omission on standard-of-care causation: concealing a four-minute hypotensive drop directly implicates hypoxic injury claims.',
      impeachmentScript: {
        commit:
          'Doctor, you now agree that Ms. Mercer’s blood pressure dropped sharply for four minutes during surgery, forcing you to pause the incision, correct?',
        credit:
          'At your January 18, 2024 sworn deposition, you were asked directly whether there were any intraoperative complications or abnormal vital signs?',
        confront:
          'You didn’t mention any four-minute blood pressure drop or surgical pause — instead you testified: "None whatsoever. The patient\'s vitals were textbook from start to finish."',
      },
    },
    {
      id: 'mercer-2',
      topic: 'Chronology of Allergic Reaction Knowledge & Epinephrine Order',
      t1TurnId: 'T1-Q2',
      t2TurnId: 'T2-Q2',
      t1Quote:
        'I did not learn of any allergic reaction until after Monday morning rounds.',
      t2Quote:
        'I ordered epinephrine Sunday evening after seeing the rash spreading along her forearm.',
      t1ContextQuestion:
        'When did you first become aware that Ms. Mercer was experiencing an allergic reaction?',
      t2ContextQuestion:
        'Looking at the pharmacy timestamp, when did you order epinephrine for Ms. Mercer?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'TEMPORAL_CONFLICT',
      inferenceChain: {
        premise1:
          'On January 18, 2024, Dr. Thorne testified he did not learn of any allergic reaction until after Monday morning rounds.',
        premise2:
          'On November 4, 2024, Dr. Thorne testified he personally ordered epinephrine on Sunday evening after observing a spreading rash on Ms. Mercer’s forearm.',
        bridgingAssumption: null,
        conflictConclusion:
          'Sunday evening chronologically precedes Monday morning rounds; observing the rash and ordering epinephrine Sunday evening directly refutes not learning of the reaction until Monday morning.',
      },
      subjectEntity: 'Allergic reaction notice timeline',
      legalSignificance:
        'Establishes an impossible chronological inversion regarding notice of anaphylaxis and delayed emergency escalation.',
      impeachmentScript: {
        commit:
          'Dr. Thorne, you just testified that you saw the rash on Ms. Mercer’s forearm and ordered epinephrine on Sunday evening, correct?',
        credit:
          'At your sworn deposition on January 18, 2024, you were asked when you first became aware Ms. Mercer was having an allergic reaction?',
        confront:
          'Under oath on January 18, 2024, didn’t you testify: "I did not learn of any allergic reaction until after Monday morning rounds"?',
      },
    },
    {
      id: 'mercer-3',
      topic: 'Continuous Presence in Surgery Suite B vs. 3rd-Floor Nurses’ Station',
      t1TurnId: 'T1-Q1',
      t2TurnId: 'T2-Q1',
      t1Quote:
        'I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once.',
      t2Quote:
        "Yes, I stepped down to the 3rd-floor nurses' station at 3:15 PM to review an urgent lab panel.",
      t1ContextQuestion:
        "Doctor, where were you between 2:00 PM and 4:30 PM on October 12th during Ms. Mercer's procedure?",
      t2ContextQuestion:
        "Nurse Alvarez logged that you signed a separate chart at the third-floor nurses' station at 3:15 PM on October 12th. Is that accurate?",
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'IMPLICIT_INFERENCE',
      inferenceChain: {
        premise1:
          'On January 18, 2024, Dr. Thorne testified he remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once.',
        premise2:
          'On November 4, 2024, Dr. Thorne confirmed he stepped down to the 3rd-floor nurses’ station at 3:15 PM to review an urgent lab panel.',
        bridgingAssumption:
          '3:15 PM falls squarely inside the 2:00 PM–4:30 PM interval; physically leaving Surgery Suite B to visit the 3rd-floor nurses’ station makes continuous unbroken presence inside Suite B impossible.',
        conflictConclusion:
          'Simultaneous physical presence in two separate hospital locations at 3:15 PM refutes the claimed unbroken supervision in Surgery Suite B.',
      },
      subjectEntity: 'Operating room supervision on October 12th',
      legalSignificance:
        'Demonstrates abandonment of the operating suite mid-procedure during a critical monitoring window, supporting negligent supervision claims.',
      impeachmentScript: {
        commit:
          'Doctor, you admit you left Surgery Suite B and went down to the third-floor nurses’ station at 3:15 PM on October 12th, correct?',
        credit:
          'On January 18, 2024, under oath, you were asked specifically where you were between 2:00 PM and 4:30 PM during Ms. Mercer’s surgery?',
        confront:
          'Didn’t you swear under oath: "I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once"?',
      },
    },
    {
      id: 'mercer-4',
      topic: 'Off-Label Dosing Protocols: Department Chair vs. Private Clinic',
      t1TurnId: 'T1-Q4',
      t2TurnId: 'T2-Q4',
      t1Quote:
        'As department chair, I never approved off-label dosing protocols at St. Jude.',
      t2Quote:
        'In my private clinic consultations, I occasionally adjusted protocols for complex patients.',
      t1ContextQuestion:
        'As department chair, did you ever approve off-label dosing protocols for post-operative recovery?',
      t2ContextQuestion:
        'Counsel has produced records from your private practice showing off-label adjustments. Did you authorize those?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'SCOPE_SHIFT_EQUIVOCATION',
      inferenceChain: {
        premise1:
          'On January 18, 2024, Dr. Thorne testified that as department chair he never approved off-label dosing protocols at St. Jude.',
        premise2:
          'On November 4, 2024, Dr. Thorne acknowledged occasionally adjusting protocols in his private clinic consultations.',
        bridgingAssumption:
          'A denial limited to his official institutional role as St. Jude department chair does not strictly contradict off-label dosing adjustments made in his separate private clinic practice, creating a role/capacity scope shift.',
        conflictConclusion:
          'Tension exists between Dr. Thorne’s institutional policy stance and his private clinical practice, but role-capacity differentiation prevents classification as a pure direct contradiction.',
      },
      subjectEntity: 'Off-label dosing protocol authorization',
      legalSignificance:
        'Important for probing double standards in clinical judgment, but cross-examining counsel must avoid overclaiming a literal direct contradiction given the official vs. private capacity boundary.',
      impeachmentScript: {
        commit:
          'Doctor, in your private clinic you occasionally adjusted dosing protocols off-label for complex patients, correct?',
        credit:
          'Yet when asked about off-label dosing at St. Jude on January 18, 2024, you framed your answer strictly around your title as department chair?',
        confront:
          'You testified: "As department chair, I never approved off-label dosing protocols at St. Jude" — why was off-label adjustment acceptable in your private clinic but never approved at St. Jude?',
      },
    },
    {
      id: 'mercer-5',
      topic: 'Post-Operative Antibiotic Specification',
      t1TurnId: 'T1-Q5',
      t2TurnId: 'T2-Q5',
      t1Quote: 'I prescribed antibiotics post-op.',
      t2Quote: 'I prescribed 500mg amoxicillin twice daily post-op.',
      t1ContextQuestion:
        'What post-operative medication did you order before Ms. Mercer left recovery?',
      t2ContextQuestion:
        'Please read the exact discharge prescription you entered for Ms. Mercer.',
      // Deliberate LLM false-alarm misclassification (INFERENTIAL):
      // Stage 3 overrides to FALSE_POSITIVE via FP-NON-EXCLUSIVE.
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'NON_EXCLUSIVE_ADDITION',
      inferenceChain: {
        premise1:
          'On January 18, 2024, Dr. Thorne testified he prescribed antibiotics post-op.',
        premise2:
          'On November 4, 2024, Dr. Thorne read the exact prescription: 500mg amoxicillin twice daily post-op.',
        bridgingAssumption:
          'Amoxicillin is a standard penicillin-class antibiotic; specifying the drug name and dosage refines the general category without contradicting it.',
        conflictConclusion:
          'Compatible clinical specification (hyponym refinement), not a contradiction.',
      },
      subjectEntity: 'Post-operative antibiotic prescription',
      legalSignificance:
        'Zero impeachment value — naming 500mg amoxicillin twice daily is 100% consistent with prescribing antibiotics.',
      impeachmentScript: {
        commit:
          'Do not impeach — amoxicillin 500mg twice daily is an antibiotic.',
        credit:
          'Deterministic adjudication classifies compatible specification as a non-exclusive refinement.',
        confront: 'Suppress from impeachment outline.',
      },
    },
  ],

  'horizon-logistics-control': [
    {
      id: 'horizon-1',
      topic: 'Refrigerated Trailer Arrival Time at Loading Bay 3',
      t1TurnId: 'T1-Q1',
      t2TurnId: 'T2-Q1',
      t1Quote:
        'The trailer pulled into Bay 3 around 2:00 PM, right after the afternoon shift change.',
      t2Quote:
        'The gate log shows it arrived at 2:10 PM, shortly after shift change.',
      t1ContextQuestion:
        'Ms. Rostova, what time did the refrigerated trailer arrive at Loading Bay 3 on January 9th?',
      t2ContextQuestion:
        'Looking back at January 9th, when did the refrigerated trailer reach Loading Bay 3?',
      // Deliberate LLM misclassification (INFERENTIAL):
      // Stage 3 suppresses to FALSE_POSITIVE via FP-TOLERANCE-OVERLAP.
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On April 3, 2023, Elena Rostova estimated the trailer arrived around 2:00 PM.',
        premise2:
          'On June 12, 2024, Rostova confirmed the gate log timestamp of 2:10 PM.',
        bridgingAssumption:
          'A 10-minute variance between an estimate of "around 2:00 PM" and a gate log reading of "2:10 PM" lies inside ±15-minute clock tolerance.',
        conflictConclusion:
          '2:10 PM falls squarely within the [1:45 PM, 2:15 PM] window for "around 2:00 PM."',
      },
      subjectEntity: 'Loading Bay 3 trailer arrival time',
      legalSignificance:
        'Consistent truthful recall 14 months apart; must be suppressed to avoid false-positive impeachment.',
      impeachmentScript: {
        commit:
          'Do not impeach — 2:10 PM is fully consistent with "around 2:00 PM."',
        credit:
          'Deterministic clock-time interval engine confirms overlap within ±15 minutes.',
        confront: 'Suppress from active contradiction list.',
      },
    },
    {
      id: 'horizon-2',
      topic: 'Same-Day Customs Courier Expense',
      t1TurnId: 'T1-Q2',
      t2TurnId: 'T2-Q2',
      t1Quote:
        'Yes, the dispatch office approved about $200 for the same-day courier.',
      t2Quote: 'The receipt came to $215 for the same-day courier.',
      t1ContextQuestion:
        'Did you pay an overtime courier fee to expedite the customs packet?',
      t2ContextQuestion:
        'What was the actual courier charge on the expense voucher?',
      // Deliberate LLM misclassification (INFERENTIAL):
      // Stage 3 suppresses to FALSE_POSITIVE via FP-TOLERANCE-OVERLAP.
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On April 3, 2023, Rostova estimated the courier fee at about $200.',
        premise2:
          'On June 12, 2024, Rostova reported the receipt amount as $215.',
        bridgingAssumption:
          'A $15 (7.5%) difference between "about $200" and "$215" falls strictly inside ±15% currency tolerance ([$170, $230]).',
        conflictConclusion:
          'Harmless rounding variance within approximation tolerance.',
      },
      subjectEntity: 'Same-day courier fee',
      legalSignificance:
        'Consistent witness testimony — $215 is well inside the ±15% range of "about $200."',
      impeachmentScript: {
        commit: 'Do not impeach — $215 is within 7.5% of "about $200."',
        credit:
          'Deterministic currency tolerance confirms overlap within [$170, $230].',
        confront: 'Suppress from active contradiction list.',
      },
    },
    {
      id: 'horizon-3',
      topic: 'Cold-Chain Temperature Inspection Duration',
      t1TurnId: 'T1-Q3',
      t2TurnId: 'T2-Q3',
      t1Quote:
        'The inspection took roughly 45 minutes while we logged every pallet sensor.',
      t2Quote:
        'It lasted 40 minutes from the initial probe check to signing off the manifest.',
      t1ContextQuestion:
        'How long did the cold-chain temperature inspection take before the seal was broken?',
      t2ContextQuestion:
        'How many minutes did your team spend completing the temperature inspection?',
      // Deliberate LLM misclassification (INFERENTIAL):
      // Stage 3 suppresses to FALSE_POSITIVE via FP-TOLERANCE-OVERLAP.
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On April 3, 2023, Rostova testified the inspection took roughly 45 minutes.',
        premise2:
          'On June 12, 2024, Rostova testified it lasted 40 minutes.',
        bridgingAssumption:
          'A 5-minute (11.1%) difference between "roughly 45 minutes" and "40 minutes" falls inside ±15% duration tolerance ([38.25m, 51.75m]).',
        conflictConclusion:
          'Consistent duration estimate within ±15% approximation window.',
      },
      subjectEntity: 'Cold-chain inspection duration',
      legalSignificance:
        'Consistent witness testimony — 40 minutes falls inside the tolerance window of "roughly 45 minutes."',
      impeachmentScript: {
        commit:
          'Do not impeach — 40 minutes is consistent with "roughly 45 minutes."',
        credit:
          'Deterministic duration tolerance confirms overlap within ±15%.',
        confront: 'Suppress from active contradiction list.',
      },
    },
  ],

  'sterling-bank-morales': [
    {
      id: 'morales-1',
      topic: 'Authorization of $120,000 Wire Transfer on Exhibit 7',
      t1TurnId: 'T1-Q2',
      t2TurnId: 'T2-Q2',
      t1Quote:
        'No, absolutely not. I never authorized any wire transfer to Caymus Holdings.',
      t2Quote:
        'Yes, I signed the authorization form for the $120,000 wire to Caymus Holdings on April 4th.',
      t1ContextQuestion:
        'Did you personally authorize the $120,000 wire transfer to Caymus Holdings on Exhibit 7?',
      t2ContextQuestion:
        'Let me direct your attention back to Exhibit 7. Did you authorize the $120,000 wire transfer to Caymus Holdings?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'EXPLICIT_NEGATION',
      inferenceChain: {
        premise1:
          'On May 12, 2023 (Page 14), Carlos Morales swore "No, absolutely not. I never authorized any wire transfer to Caymus Holdings."',
        premise2:
          'On February 22, 2024 (Page 15), Morales admitted "Yes, I signed the authorization form for the $120,000 wire to Caymus Holdings on April 4th."',
        bridgingAssumption: null,
        conflictConclusion:
          'An emphatic absolutist denial ("No, absolutely not. I never authorized") directly contradicts an explicit affirmative admission of signing the Exhibit 7 wire authorization.',
      },
      subjectEntity: 'Exhibit 7 $120,000 wire transfer to Caymus Holdings',
      legalSignificance:
        'Core liability admission in Sterling Bank’s fraud claim, impeached directly against formal Page 14 / Page 15 stenographic citations with counsel’s objections cleanly excluded.',
      impeachmentScript: {
        commit:
          'Mr. Morales, you now admit under oath that you signed Exhibit 7 authorizing the $120,000 wire transfer to Caymus Holdings on April 4th, correct?',
        credit:
          'At your May 12, 2023 deposition, Page 14, Lines 8 through 12, after your counsel’s objection was noted for the record, you answered the exact same question under oath?',
        confront:
          'On Page 14, Lines 11 and 12, didn’t you testify: "No, absolutely not. I never authorized any wire transfer to Caymus Holdings"?',
      },
    },
    {
      id: 'morales-2',
      topic: 'Prior Communications with Victor Alvarez of Caymus Holdings',
      t1TurnId: 'T1-Q3',
      t2TurnId: 'T2-Q3',
      t1Quote:
        'No, never. I had zero contact with Victor Alvarez before this lawsuit was filed.',
      t2Quote:
        'Yes, I exchanged several phone calls with Victor Alvarez in March 2023 to arrange the escrow terms.',
      t1ContextQuestion:
        'Had you ever communicated with Victor Alvarez of Caymus Holdings prior to April 4, 2023?',
      t2ContextQuestion:
        'And what about Victor Alvarez — did you speak with him before April 4, 2023?',
      candidateType: 'DIRECT',
      contradictionMechanism: 'EXPLICIT_NEGATION',
      inferenceChain: {
        premise1:
          'On May 12, 2023 (Page 14), Morales testified he had "zero contact with Victor Alvarez before this lawsuit was filed."',
        premise2:
          'On February 22, 2024 (Page 15), Morales admitted exchanging several phone calls with Victor Alvarez in March 2023 to arrange escrow terms.',
        bridgingAssumption: null,
        conflictConclusion:
          'Claiming "No, never" and "zero contact" directly contradicts admitting multiple March 2023 escrow phone calls with Victor Alvarez.',
      },
      subjectEntity: 'Victor Alvarez (Caymus Holdings)',
      legalSignificance:
        'Establishes pre-transaction coordination with the beneficiary of the disputed $120,000 wire transfer, refuting Morales’s claim of an unauthorized third-party transfer.',
      impeachmentScript: {
        commit:
          'Mr. Morales, you just testified that you exchanged several phone calls with Victor Alvarez in March 2023 to arrange escrow terms, correct?',
        credit:
          'You recall testifying under oath on May 12, 2023, Page 14, Lines 13 through 16, about whether you had ever communicated with Mr. Alvarez?',
        confront:
          'On Page 14, Lines 15 and 16, didn’t you swear: "No, never. I had zero contact with Victor Alvarez before this lawsuit was filed"?',
      },
    },
    {
      id: 'morales-3',
      topic: 'April 5th Location: Chicago All Day vs. Miami Afternoon Meeting',
      t1TurnId: 'T1-Q4',
      t2TurnId: 'T2-Q4',
      t1Quote:
        'I was in Chicago all day for a trade conference and never left Illinois.',
      t2Quote:
        "I flew into Miami for an afternoon client meeting on April 5th, though I don't recall visiting any notary office there.",
      t1ContextQuestion:
        'Where were you during the afternoon of April 5, 2023, when the secondary signature card was notarized?',
      t2ContextQuestion:
        'The Miami hotel receipt shows your corporate card paid for a room at 2:30 PM on April 5, 2023. Were you in Miami?',
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'IMPLICIT_INFERENCE',
      inferenceChain: {
        premise1:
          'On May 12, 2023 (Page 14), Morales swore he was in Chicago all day on April 5, 2023 and never left Illinois.',
        premise2:
          'On February 22, 2024 (Page 15), Morales admitted flying into Miami for an afternoon client meeting on April 5th.',
        bridgingAssumption:
          'Chicago, Illinois and Miami, Florida are geographically distinct locations over 1,100 miles apart; flying to Miami for an afternoon meeting makes remaining in Chicago all day without ever leaving Illinois physically impossible.',
        conflictConclusion:
          'Morales’s geographic alibi for April 5, 2023 collapses upon admission of his afternoon travel to Miami where the secondary signature card was notarized.',
      },
      subjectEntity: 'April 5, 2023 geographic alibi (Chicago vs. Miami)',
      legalSignificance:
        'Places Morales in Miami on the exact afternoon the secondary signature card was notarized, destroying his Chicago alibi.',
      impeachmentScript: {
        commit:
          'Mr. Morales, you admit that on the afternoon of April 5, 2023 you flew into Miami for a client meeting, correct?',
        credit:
          'At your May 12, 2023 deposition, Page 14, Lines 17 through 21, you were asked where you were during the afternoon of April 5, 2023?',
        confront:
          'You testified under oath on Page 14, Lines 20 and 21: "I was in Chicago all day for a trade conference and never left Illinois." Both of those statements cannot be true, can they?',
      },
    },
    {
      id: 'morales-4',
      topic: 'Downtown Branch Entry Time on April 4, 2023',
      t1TurnId: 'T1-Q1',
      t2TurnId: 'T2-Q1',
      t1Quote:
        'I walked into the downtown branch around 3:00 PM to speak with the commercial teller.',
      t2Quote:
        'According to the timestamp on screen, I entered the branch at 3:08 PM.',
      t1ContextQuestion:
        'Mr. Morales, turning to Exhibit 7, the wire transfer authorization dated April 4, 2023, what time did you enter the Sterling Bank downtown branch?',
      t2ContextQuestion:
        'Mr. Morales, the branch security footage from April 4, 2023 has been marked as Exhibit 7-A. What time did you enter the downtown branch?',
      // Deliberate LLM false-alarm misclassification (INFERENTIAL):
      // Stage 3 overrides to FALSE_POSITIVE via FP-TOLERANCE-OVERLAP.
      candidateType: 'INFERENTIAL',
      contradictionMechanism: 'APPROXIMATE_VARIANCE',
      inferenceChain: {
        premise1:
          'On May 12, 2023 (Page 14), Morales estimated walking into the downtown branch around 3:00 PM.',
        premise2:
          'On February 22, 2024 (Page 15), Morales confirmed the security footage timestamp of 3:08 PM.',
        bridgingAssumption:
          'An 8-minute difference between "around 3:00 PM" and "3:08 PM" falls strictly within ±15-minute approximation tolerance.',
        conflictConclusion:
          '3:08 PM overlaps [2:45 PM, 3:15 PM] and represents consistent testimony.',
      },
      subjectEntity: 'April 4, 2023 downtown branch entry time',
      legalSignificance:
        'Harmless 8-minute difference inside an explicit "around 3:00 PM" estimate; suppressed so counsel focuses on the material Exhibit 7 and Alvarez contradictions.',
      impeachmentScript: {
        commit:
          'Do not impeach — 3:08 PM is fully consistent with "around 3:00 PM."',
        credit:
          'Deterministic clock-time tolerance verifies 3:08 PM ∈ [2:45 PM, 3:15 PM].',
        confront: 'Suppress from cross-examination packet.',
      },
    },
  ],
};

// Strictly validate every fixture against LlmExtractionResponseSchema at module load
// so zero confidence fields or schema regressions can ever slip through.
const VALIDATED_FIXTURES: Record<string, LlmCandidate[]> = Object.fromEntries(
  Object.entries(RAW_REPLAY_FIXTURES).map(([caseId, candidates]) => {
    const parsed = LlmExtractionResponseSchema.parse({ candidates });
    return [caseId, parsed.candidates];
  }),
);

function normalizeForFingerprint(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

function computeTranscriptPairFingerprint(
  transcript1: string,
  transcript2: string,
): string {
  const normalizedT1 = normalizeForFingerprint(transcript1);
  const normalizedT2 = normalizeForFingerprint(transcript2);
  return createHash('sha256')
    .update(`${normalizedT1}\n<<<CROSSCHECK_PAIR_BOUNDARY>>>\n${normalizedT2}`, 'utf8')
    .digest('hex');
}

const FINGERPRINT_TO_CASE_ID = new Map<string, string>(
  SAMPLE_CASES.map((sampleCase) => [
    computeTranscriptPairFingerprint(
      sampleCase.transcript1,
      sampleCase.transcript2,
    ),
    sampleCase.id,
  ]),
);

/**
 * Matches a normalized (transcript1, transcript2) pair against the 5 built-in
 * legal benchmark cases via SHA-256 fingerprint. Any edit to either transcript
 * invalidates the fingerprint and returns `null` so the pipeline routes cleanly
 * to Live Claude or Local Heuristic Mode.
 */
export function findReplayFixture(
  transcript1: string,
  transcript2: string,
): ReplayFixtureMatch | null {
  const fingerprint = computeTranscriptPairFingerprint(transcript1, transcript2);
  const caseId = FINGERPRINT_TO_CASE_ID.get(fingerprint);
  if (!caseId) {
    return null;
  }

  const candidates = VALIDATED_FIXTURES[caseId];
  if (!candidates) {
    return null;
  }

  // Re-validate and return a deep copy so callers cannot mutate cached fixtures.
  const validated = LlmExtractionResponseSchema.parse({
    candidates: structuredClone(candidates),
  });

  return {
    caseId,
    candidates: validated.candidates,
  };
}
