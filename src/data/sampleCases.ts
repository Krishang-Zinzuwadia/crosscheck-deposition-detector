import type { SampleCase } from '../engine/types';

export const SAMPLE_CASES: SampleCase[] = [
  {
    id: 'state-v-webb',
    title: 'State v. Webb — Marcus Webb',
    shortTitle: 'State v. Webb',
    witnessName: 'Marcus Webb',
    caseNumber: 'Case No. 23-CR-04182',
    category: 'Criminal Alibi · Benchmark',
    description:
      'Original criminal alibi benchmark comparing Marcus Webb’s March 14, 2023 and September 9, 2023 depositions across direct factual reversals, scope-shifted equivocation, hedged bedtime estimates, and non-exclusive additions.',
    expectedHighlights: [
      '2 Direct contradictions (Daniel Cho knowledge, leaving home for groceries)',
      '3 Inferential findings (Hargrove St scope shift, bedtime estimate override, neighbor Tom)',
      '2 Suppressed false positives (pizza + groceries non-exclusive, consistent face-to-face denial)',
      'Stage 3 overrides LLM bedtime DIRECT misclassification to INFERENTIAL',
    ],
    transcript1: `Deposition of Marcus Webb — March 14, 2023

Q: Where were you on the evening of November 3rd?
A: I was at home all evening. I ordered pizza around 7pm and watched TV.

Q: Did you speak to anyone that night?
A: No, I was alone. My wife was visiting her sister in Portland.

Q: What time did you go to sleep?
A: Around 10, maybe 10:30. I had work the next morning.

Q: Have you ever been to the Hargrove Street warehouse?
A: No, never. I don't even know where that is.

Q: Do you own a grey Honda Civic?
A: I did at the time, yes. I sold it in January.

Q: Had you met Daniel Cho before November 3rd?
A: No. I'd never heard of him before this whole thing started.`,
    transcript2: `Deposition of Marcus Webb — September 9, 2023

Q: Walk me through the evening of November 3rd again.
A: I was home. I think I went out briefly to get some groceries, maybe around 7:30, but came right back.

Q: You mentioned last time you ordered pizza. Now you're saying groceries?
A: I might have done both. I don't remember exactly, it was almost a year ago.

Q: Did anyone see you that evening?
A: My neighbor, Tom, might have seen me. We waved or something in the parking lot.

Q: What time did you go to sleep?
A: It was late. Midnight maybe. I had trouble sleeping.

Q: Had you ever visited the Hargrove Street area?
A: I mean, I've driven through that part of town. I didn't say I'd never been in that general area.

Q: And Daniel Cho — did you know him?
A: I knew of him. We had mutual friends. I don't think I'd met him face to face.`,
  },
  {
    id: 'apex-v-vance',
    title: 'Apex Corp. v. Vance — Julian Vance',
    shortTitle: 'Apex Corp. v. Vance',
    witnessName: 'Julian Vance',
    caseNumber: 'Case No. 24-CV-01944',
    category: 'Corporate Fraud · Tolerance Stress Test',
    description:
      'Financial and temporal tolerance stress test contrasting harmless approximations (clock time, ±15% currency, unit equivalence, counts) against material financial misrepresentation, physical alibi conflict, and absolutist NDA negation.',
    expectedHighlights: [
      '4 Suppressed tolerance false positives (around 8:00 AM vs 8:05 AM, roughly $50k vs $48.5k, 3 weeks vs 21 days, dozen vs 11)',
      '2 Direct contradictions ($50,000 vs $185,000 wire, absolutist NDA denial vs June 2nd signing)',
      '1 Inferential physical impossibility (left office 5:00 PM sharp vs badged server room 7:15 PM)',
      'Stage 3 overrides LLM false-alarm DIRECT & INFERENTIAL tags on tolerant approximations',
    ],
    transcript1: `Apex Corp. v. Vance — Deposition of Julian Vance — February 10, 2024

Q: What time did you arrive at Apex headquarters on June 14th?
A: I arrived around 8:00 AM to prepare for the board briefing.

Q: How much did Apex reimburse for the Q2 enterprise licensing renewal?
A: It was roughly $50,000, all documented on standard purchase orders.

Q: How long did the internal security review of the client database last?
A: The review took about three weeks from kickoff to sign-off.

Q: How many emails did you exchange with Meridian's director of engineering in May?
A: I sent maybe a dozen emails at most, strictly about routine integration specs.

Q: What was the total consulting payment authorized to Meridian Partners in June?
A: The total payment was roughly $50,000 for preliminary market research.

Q: When did you leave Apex headquarters on the evening of June 14th?
A: I left the office at 5:00 PM sharp and drove straight home.

Q: Did you ever execute a non-disclosure agreement with Meridian Partners?
A: No, never. I never signed any non-disclosure agreement with Meridian.`,
    transcript2: `Apex Corp. v. Vance — Deposition of Julian Vance — October 18, 2024

Q: Let's confirm your arrival time at headquarters on June 14th.
A: According to the lobby log, I got in at 8:05 AM.

Q: Do you recall the exact amount for the Q2 enterprise licensing renewal?
A: The final invoice came to $48,500.

Q: How many days did that internal security review actually run?
A: It ran for 21 days from start to finish.

Q: Our records show your May correspondence with Meridian's engineering director. How many emails were there?
A: Looking at the export, there were 11 emails in May.

Q: Now that you've reviewed the bank ledger, what was the total paid to Meridian Partners in June?
A: The ledger shows we wired $185,000 to Meridian Partners in June.

Q: Walk me through your movements on the evening of June 14th after business hours.
A: I badged into the Floor 4 server room at 7:15 PM to pull the backup drives.

Q: Let me show you Exhibit 12. Did you sign a confidentiality contract with Meridian?
A: I signed the mutual confidentiality agreement with Meridian on June 2nd.`,
  },
  {
    id: 'mercer-v-st-jude',
    title: 'Mercer v. St. Jude Medical — Dr. Aris Thorne',
    shortTitle: 'Mercer v. St. Jude',
    witnessName: 'Dr. Aris Thorne',
    caseNumber: 'Case No. 24-ML-00719',
    category: 'Medical Malpractice · Inferential & Chronology',
    description:
      'Complex medical malpractice testimony testing simultaneous physical location impossibility, chronological inversion, impeachment by omission, role-capacity scope shifts, and compatible clinical specification.',
    expectedHighlights: [
      'Impeachment by omission (textbook vitals vs 4-minute blood pressure drop pausing incision)',
      'Chronology inversion (learned after Monday morning rounds vs ordered epinephrine Sunday evening)',
      'Simultaneous physical location impossibility (Surgery Suite B 2:00–4:30 PM vs 3rd-floor nurses’ station at 3:15 PM)',
      'Role/capacity scope shift (department chair vs private clinic) + compatible antibiotic refinement FP',
    ],
    transcript1: `Mercer v. St. Jude Medical — Deposition of Dr. Aris Thorne — January 18, 2024

Q: Doctor, where were you between 2:00 PM and 4:30 PM on October 12th during Ms. Mercer's procedure?
A: I remained continuously inside Surgery Suite B from 2:00 PM to 4:30 PM without stepping out once.

Q: When did you first become aware that Ms. Mercer was experiencing an allergic reaction?
A: I did not learn of any allergic reaction until after Monday morning rounds.

Q: Were there any intraoperative complications or abnormal vital signs during the procedure?
A: None whatsoever. The patient's vitals were textbook from start to finish.

Q: As department chair, did you ever approve off-label dosing protocols for post-operative recovery?
A: As department chair, I never approved off-label dosing protocols at St. Jude.

Q: What post-operative medication did you order before Ms. Mercer left recovery?
A: I prescribed antibiotics post-op.`,
    transcript2: `Mercer v. St. Jude Medical — Deposition of Dr. Aris Thorne — November 4, 2024

Q: Nurse Alvarez logged that you signed a separate chart at the third-floor nurses' station at 3:15 PM on October 12th. Is that accurate?
A: Yes, I stepped down to the 3rd-floor nurses' station at 3:15 PM to review an urgent lab panel.

Q: Looking at the pharmacy timestamp, when did you order epinephrine for Ms. Mercer?
A: I ordered epinephrine Sunday evening after seeing the rash spreading along her forearm.

Q: The anesthesia monitor printout shows a sharp dip mid-surgery. Why wasn't that mentioned earlier?
A: Well, blood pressure dropped sharply for four minutes, which is why we paused the incision.

Q: Counsel has produced records from your private practice showing off-label adjustments. Did you authorize those?
A: In my private clinic consultations, I occasionally adjusted protocols for complex patients.

Q: Please read the exact discharge prescription you entered for Ms. Mercer.
A: I prescribed 500mg amoxicillin twice daily post-op.`,
  },
  {
    id: 'horizon-logistics-control',
    title: 'In re Horizon Logistics — Elena Rostova',
    shortTitle: 'In re Horizon Logistics',
    witnessName: 'Elena Rostova',
    caseNumber: 'Case No. 23-BK-08810',
    category: 'Control Witness · Zero Contradictions',
    description:
      'Clean negative-control deposition taken 14 months apart where a truthful witness gives minor harmless time, currency, and duration approximations. Demonstrates deterministic false-positive suppression yielding 0 active contradictions.',
    expectedHighlights: [
      '0 Active contradictions — consistent control witness across 14 months',
      'Suppresses harmless clock approximation (around 2:00 PM vs 2:10 PM)',
      'Suppresses ±15% currency & duration approximations (about $200 vs $215, roughly 45 min vs 40 min)',
      'Validates honest memory fade without penalizing truthful witnesses',
    ],
    transcript1: `In re Horizon Logistics — Deposition of Elena Rostova — April 3, 2023

Q: Ms. Rostova, what time did the refrigerated trailer arrive at Loading Bay 3 on January 9th?
A: The trailer pulled into Bay 3 around 2:00 PM, right after the afternoon shift change.

Q: Did you pay an overtime courier fee to expedite the customs packet?
A: Yes, the dispatch office approved about $200 for the same-day courier.

Q: How long did the cold-chain temperature inspection take before the seal was broken?
A: The inspection took roughly 45 minutes while we logged every pallet sensor.

Q: Did anyone from Horizon Logistics instruct you to alter the bill of lading?
A: No. Nobody ever asked me to change any figures on the bill of lading.

Q: Do you recall the exact badge number of the third-party customs inspector?
A: I don't recall the badge number off the top of my head, though I signed his clip-in log.`,
    transcript2: `In re Horizon Logistics — Deposition of Elena Rostova — June 12, 2024

Q: Looking back at January 9th, when did the refrigerated trailer reach Loading Bay 3?
A: The gate log shows it arrived at 2:10 PM, shortly after shift change.

Q: What was the actual courier charge on the expense voucher?
A: The receipt came to $215 for the same-day courier.

Q: How many minutes did your team spend completing the temperature inspection?
A: It lasted 40 minutes from the initial probe check to signing off the manifest.

Q: Did any supervisor at Horizon Logistics tell you to modify the shipping manifest or bill of lading?
A: No, no one at Horizon ever told me to alter the bill of lading.

Q: Have you since remembered the badge number of the customs inspector from that day?
A: Honestly, over a year later I still don't remember his badge number, just that I signed his log.`,
  },
  {
    id: 'sterling-bank-morales',
    title: 'Sterling Bank v. Morales — Carlos Morales',
    shortTitle: 'Sterling Bank v. Morales',
    witnessName: 'Carlos Morales',
    caseNumber: 'Case No. 23-CV-05512',
    category: 'Banking Fraud · Courtroom Reporter Format',
    description:
      'Certified stenographer courtroom transcript with Page 14 / Page 15 headers, left-margin line numbers 1–25, BY MS. PATEL:, THE WITNESS:, Exhibit 7, and attorney objections cleanly isolated from witness answers.',
    expectedHighlights: [
      'Formal Page:Line citation extraction (P14:L11–L12, P15:L11–L12)',
      'Attorney objections (MR. CHEN: Objection...) stripped from witness answer spans',
      '2 Direct contradictions (Exhibit 7 wire authorization, Victor Alvarez contact)',
      '1 Inferential alibi conflict (Chicago all day vs Miami meeting) + 1 FP (around 3:00 PM vs 3:08 PM)',
    ],
    transcript1: `Sterling Bank v. Morales — Deposition of Carlos Morales — May 12, 2023

Page 14
 1  BY MS. PATEL:
 2     Q.  Mr. Morales, turning to Exhibit 7, the wire transfer
 3  authorization dated April 4, 2023, what time did you enter
 4  the Sterling Bank downtown branch?
 5     MR. CHEN:  Objection, form.
 6     THE WITNESS:  I walked into the downtown branch around
 7  3:00 PM to speak with the commercial teller.
 8     Q.  Did you personally authorize the $120,000 wire
 9  transfer to Caymus Holdings on Exhibit 7?
10     MR. CHEN:  Objection, assumes facts not in evidence.
11     THE WITNESS:  No, absolutely not. I never authorized any
12  wire transfer to Caymus Holdings.
13     Q.  Had you ever communicated with Victor Alvarez of
14  Caymus Holdings prior to April 4, 2023?
15     THE WITNESS:  No, never. I had zero contact with Victor
16  Alvarez before this lawsuit was filed.
17     Q.  Where were you during the afternoon of April 5, 2023,
18  when the secondary signature card was notarized?
19     MR. CHEN:  Objection, foundation.
20     THE WITNESS:  I was in Chicago all day for a trade
21  conference and never left Illinois.
22  BY MS. PATEL:
23     Q.  What was your corporate title in April 2023?
24     THE WITNESS:  I served as Chief Financial Officer of
25  Morales Logistics LLC.`,
    transcript2: `Sterling Bank v. Morales — Deposition of Carlos Morales — February 22, 2024

Page 15
 1  BY MS. PATEL:
 2     Q.  Mr. Morales, the branch security footage from April 4,
 3  2023 has been marked as Exhibit 7-A. What time did you enter
 4  the downtown branch?
 5     MR. CHEN:  Objection, form.
 6     THE WITNESS:  According to the timestamp on screen, I
 7  entered the branch at 3:08 PM.
 8     Q.  Let me direct your attention back to Exhibit 7. Did you
 9  authorize the $120,000 wire transfer to Caymus Holdings?
10     MR. CHEN:  Objection, asked and answered.
11     THE WITNESS:  Yes, I signed the authorization form for the
12  $120,000 wire to Caymus Holdings on April 4th.
13     Q.  And what about Victor Alvarez — did you speak with him
14  before April 4, 2023?
15     MR. CHEN:  Objection, assumes facts not in evidence.
16     THE WITNESS:  Yes, I exchanged several phone calls with
17  Victor Alvarez in March 2023 to arrange the escrow terms.
18     Q.  The Miami hotel receipt shows your corporate card paid
19  for a room at 2:30 PM on April 5, 2023. Were you in Miami?
20     THE WITNESS:  I flew into Miami for an afternoon client
21  meeting on April 5th, though I don't recall visiting any
22  notary office there.
23  BY MS. PATEL:
24     Q.  And you were still CFO of Morales Logistics LLC in April 2023?
25     THE WITNESS:  Yes, I was Chief Financial Officer at that time.`,
  },
];

export function getSampleCaseById(id: string): SampleCase | undefined {
  return SAMPLE_CASES.find((sampleCase) => sampleCase.id === id);
}
