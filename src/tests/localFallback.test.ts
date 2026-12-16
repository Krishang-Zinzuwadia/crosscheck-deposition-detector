import { describe, expect, it } from 'vitest';
import { extractLocalHeuristicCandidates } from '@/engine/localFallback';
import { parseTranscript } from '@/engine/parser';
import type { LlmCandidate, ParsedTranscript } from '@/engine/types';

// The offline candidate finder is tested on pairs written in different formats
// (Q:/A:, court-reporter Q./A. with page:line numbers, narrative paragraphs),
// including negative controls that must produce no DIRECT or INFERENTIAL
// candidate at all.

interface Run {
  p1: ParsedTranscript;
  p2: ParsedTranscript;
  candidates: LlmCandidate[];
}

function run(t1: string, t2: string): Run {
  const p1 = parseTranscript(t1, 'Deposition 1');
  const p2 = parseTranscript(t2, 'Deposition 2');
  const candidates = extractLocalHeuristicCandidates(p1, p2);
  for (const c of candidates) expectHonestQuotes(c, p1, p2);
  return { p1, p2, candidates };
}

/** Every quote is an exact piece of a witness answer in the named turn, never a question. */
function expectHonestQuotes(c: LlmCandidate, p1: ParsedTranscript, p2: ParsedTranscript): void {
  const turn1 = p1.turns.find((t) => t.turnId === c.t1TurnId);
  const turn2 = p2.turns.find((t) => t.turnId === c.t2TurnId);
  expect(turn1, `turn ${c.t1TurnId}`).toBeDefined();
  expect(turn2, `turn ${c.t2TurnId}`).toBeDefined();
  expect(turn1!.answer).toContain(c.t1Quote);
  expect(turn2!.answer).toContain(c.t2Quote);
  expect(turn1!.question).not.toContain(c.t1Quote);
  expect(turn2!.question).not.toContain(c.t2Quote);
  // Same-fact flips carry no bridging assumption; inferential ones always do.
  if (c.candidateType === 'INFERENTIAL') expect(c.inferenceChain.bridgingAssumption).toBeTruthy();
  else expect(c.inferenceChain.bridgingAssumption).toBeNull();
  const words = c.topic.split(/\s+/).length;
  expect(words).toBeGreaterThanOrEqual(3);
  expect(words).toBeLessThanOrEqual(8);
}

function active(candidates: LlmCandidate[]): LlmCandidate[] {
  return candidates.filter((c) => c.candidateType !== 'FALSE_POSITIVE');
}

function findPair(candidates: LlmCandidate[], quote1: string, quote2: string): LlmCandidate | undefined {
  return candidates.find((c) => c.t1Quote.includes(quote1) && c.t2Quote.includes(quote2));
}

// ---------------------------------------------------------------------------
// The examples the old version missed
// ---------------------------------------------------------------------------

const ALVAREZ_1 = `                                                    Page 14
 1   Q.   Ms. Alvarez, where were you on the afternoon of
 2        April 4th?
 3   A.   I was at my desk on the fourth floor the entire
 4        afternoon. I never left the building.
 5   Q.   Did you sign the shipping manifest that day?
 6             MR. KANE:  Objection, form.
 7   A.   No. I have never signed a shipping manifest. That
 8        is not my job.
 9   Q.   How much cash was in the drawer at close?
10   A.   About two thousand dollars.
11   Q.   Who locked up that night?
12   A.   Derek locked up. He always does.`;

const ALVAREZ_2 = `                                                    Page 41
 1   Q.   Ms. Alvarez, let's go back to April 4th. Where
 2        were you that afternoon?
 3   A.   I was mostly at my desk. Around three I walked over
 4        to the loading dock to check on a delivery.
 5   Q.   And while you were on the loading dock?
 6   A.   I signed off on the manifest because Derek was out.
 7   Q.   How much cash was in the drawer at close?
 8   A.   $1,940, according to the count sheet.
 9   Q.   Who locked up that night?
10   A.   I did, since Derek had gone home sick.`;

describe('court-reporter transcript (Alvarez)', () => {
  const { candidates } = run(ALVAREZ_1, ALVAREZ_2);

  it('finds the denied signature as a direct contradiction, quoting only the clauses', () => {
    const c = findPair(candidates, 'I have never signed a shipping manifest', 'I signed off on the manifest');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t1Quote).toBe('I have never signed a shipping manifest');
    expect(c?.t2Quote).toBe('I signed off on the manifest'); // not "... because Derek was out"
  });

  it('finds "the entire afternoon" at the desk against the walk to the loading dock', () => {
    const c = findPair(candidates, 'the entire afternoon', 'walked over to the loading dock');
    expect(c?.candidateType).toBe('DIRECT');
  });

  it('finds a different person named for locking up', () => {
    const c = findPair(candidates, 'Derek locked up', 'I did');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t2Quote).toBe('I did');
  });

  it('dismisses "about two thousand dollars" against "$1,940"', () => {
    const c = findPair(candidates, 'About two thousand dollars', '$1,940');
    expect(c?.candidateType).toBe('FALSE_POSITIVE');
  });

  it('cites the clause by page and line', () => {
    const c = findPair(candidates, 'I have never signed a shipping manifest', 'I signed off');
    expect(c?.inferenceChain.premise1).toContain('14:7');
    expect(c?.inferenceChain.premise2).toContain('41:6');
  });
});

describe('Q:/A: transcript (email example)', () => {
  const { candidates } = run(
    `Q: Where were you on the night of the fire?
A: I was home all night.
Q: What time did you go to bed?
A: I went to sleep at 10.
Q: When did the delivery arrive?
A: It came around 8.`,
    `Q: Where were you on the night of the fire?
A: I stepped out around 7 to get gas, then came back.
Q: Were you awake when the alarm went off at 11:30?
A: Yes, I was up until midnight watching the game.
Q: When did the delivery arrive?
A: The receipt says 8:05.`,
  );

  it('keeps "home all night" vs "stepped out" as direct', () => {
    const c = findPair(candidates, 'I was home all night', 'I stepped out around 7 to get gas');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t2Quote).not.toContain('came back');
  });

  it('keeps sleep at 10 vs up until midnight as inferential, with the assumption spelled out', () => {
    const c = findPair(candidates, 'I went to sleep at 10', 'up until midnight');
    expect(c?.candidateType).toBe('INFERENTIAL');
    expect(c?.inferenceChain.bridgingAssumption).toMatch(/10/);
  });

  it('dismisses around 8 vs 8:05', () => {
    expect(findPair(candidates, 'around 8', '8:05')?.candidateType).toBe('FALSE_POSITIVE');
  });
});

describe('narrative statements (no questions)', () => {
  const { candidates } = run(
    `Statement of Dana Whitfield, March 3, 2024

On the morning of February 12 I drove my car to work like I always do. I got to the office a little before nine and stayed there until lunch.

After work I went straight home. I've never been to the Elm Street pharmacy, I use the one by my house.`,
    `Statement of Dana Whitfield, August 19, 2024

That morning I took the bus to work because my car was in the shop. I got in around nine.

On the way home I stopped at the Elm Street pharmacy to pick up a prescription, then walked the rest of the way.`,
  );

  it('finds "never been to" vs "stopped at" the same pharmacy', () => {
    const c = findPair(candidates, "I've never been to the Elm Street pharmacy", 'I stopped at the Elm Street pharmacy');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t1Quote).not.toContain('I use the one by my house');
  });

  it('finds car vs bus for the same trip', () => {
    const c = findPair(candidates, 'I drove my car to work', 'I took the bus to work');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t2Quote).not.toContain('because my car was in the shop');
  });

  it('never quotes a whole paragraph', () => {
    for (const c of candidates) {
      expect(c.t1Quote.length).toBeLessThan(120);
      expect(c.t2Quote.length).toBeLessThan(120);
    }
  });
});

// ---------------------------------------------------------------------------
// New pairs, written in other wording, to make sure the rules are not tuned to one example
// ---------------------------------------------------------------------------

describe('other wording that should be found', () => {
  it('a denied meeting later described (Q:/A:)', () => {
    const { candidates } = run(
      `Q: Did you ever meet with Laura Kim about the merger?
A: No. I never met with Laura Kim.`,
      `Q: Tell me about your meeting with Laura Kim.
A: I met with Laura Kim at the Hilton in March to go over the merger terms.`,
    );
    expect(findPair(candidates, 'I never met with Laura Kim', 'I met with Laura Kim at the Hilton')?.candidateType).toBe('DIRECT');
  });

  it('a whole-meeting claim with a step out (court-reporter format)', () => {
    const { candidates } = run(
      `                                                    Page 7
 1   Q.   Where were you during the board meeting on May 3rd?
 2   A.   I stayed in the conference room the whole meeting.`,
      `                                                    Page 22
 1   Q.   During the May 3rd board meeting, did you leave the room?
 2   A.   Yes, I stepped out to take a phone call from Raymond.`,
    );
    const c = findPair(candidates, 'I stayed in the conference room the whole meeting', 'I stepped out to take a phone call');
    expect(c?.candidateType).toBe('DIRECT');
  });

  it('a different driver for the same trip (court-reporter format)', () => {
    const { candidates } = run(
      `                                                    Page 3
 1   Q.   Who drove the truck back to the yard on June 2nd?
 2   A.   Marcus drove it back.`,
      `                                                    Page 9
 1   Q.   Who drove the truck back to the yard on June 2nd?
 2   A.   I drove it back myself.`,
    );
    expect(findPair(candidates, 'Marcus drove it back', 'I drove it back myself')?.candidateType).toBe('DIRECT');
  });

  it('a cab vs a lift for the same trip on the same date (narrative)', () => {
    const { candidates } = run(
      `On Friday, March 8, I took a cab to the airport. The flight left on time.`,
      `On Friday, March 8, my brother drove me to the airport. We got there early.`,
    );
    const c = findPair(candidates, 'I took a cab to the airport', 'my brother drove me to the airport');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.topic).toBe('How the witness got to the airport');
  });

  it('a stay-home evening with a visit next door (narrative)', () => {
    const { candidates } = run(
      `On the evening of July 9 I stayed home all evening and watched television.`,
      `On the evening of July 9 I walked over to my neighbor's house around eight to return a ladder.`,
    );
    expect(findPair(candidates, 'I stayed home all evening', "walked over to my neighbor's house")?.candidateType).toBe('DIRECT');
  });

  it('a plain "No" later "Yes" to the same question', () => {
    const { candidates } = run(
      `Q: Did you read the safety report before the launch?
A: No.`,
      `Q: Before the launch, did you read the safety report?
A: Yes, I did.`,
    );
    const c = active(candidates)[0];
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t1Quote).toBe('No');
    expect(c?.t2Quote).toBe('Yes');
  });

  it('the same figure question answered with very different amounts', () => {
    const { candidates } = run(
      `Q: How much did you pay for the boat?
A: I paid $12,000 for it.`,
      `Q: How much did you pay for the boat?
A: I paid $30,000.`,
    );
    expect(findPair(candidates, '$12,000', '$30,000')?.candidateType).toBe('DIRECT');
  });

  it('alone vs with a named relative on the same date is inferential, not direct', () => {
    const { candidates } = run(
      `Q: Was anyone with you on the night of June 2nd?
A: No, I was alone.`,
      `Q: Who was with you on June 2nd?
A: I was at home with my sister.`,
    );
    const c = findPair(candidates, 'I was alone', 'with my sister');
    expect(c?.candidateType).toBe('INFERENTIAL');
  });

  it('a hedged absolute claim keeps its hedge in the quote and is inferential', () => {
    const { candidates } = run(
      `Q: Where were you on the night of May 2nd?
A: I was home all night, I think.`,
      `Q: Where were you on the night of May 2nd?
A: I stepped out around 7 to get gas.`,
    );
    const c = findPair(candidates, 'I was home all night, I think', 'I stepped out around 7');
    expect(c?.candidateType).toBe('INFERENTIAL');
  });

  it('a hedged denial later contradicted is inferential, not direct', () => {
    const { candidates } = run(
      `Q: Did you sign the lease renewal?
A: I don't think I signed the lease renewal.`,
      `Q: Tell me about the lease renewal.
A: I signed the lease renewal on May 1st.`,
    );
    const c = findPair(candidates, "I don't think I signed the lease renewal", 'I signed the lease renewal on May 1st');
    expect(c?.candidateType).toBe('INFERENTIAL');
    // "May 1st" is a date, not "may have": the assumption is about the hedge.
    expect(c?.inferenceChain.bridgingAssumption).toMatch(/did not think/);
  });
});

// ---------------------------------------------------------------------------
// Negative controls: none of these may produce a DIRECT or INFERENTIAL candidate
// ---------------------------------------------------------------------------

describe('negative controls', () => {
  it('the same testimony, rephrased (Q:/A:)', () => {
    const { candidates } = run(
      `Q: Where were you on the evening of May 5th?
A: I was at home all evening.
Q: Did you sign the lease?
A: Yes, I signed the lease in April.
Q: Who locked up the shop?
A: Derek locked up.
Q: How did you get to work that morning?
A: I took the bus to work.`,
      `Q: Where were you on the evening of May 5th?
A: I stayed home the entire evening.
Q: Did you sign the lease?
A: Yes, I signed it in April.
Q: Who locked up the shop?
A: Derek did.
Q: How did you get to work that morning?
A: I rode the bus to work.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('the same testimony, rephrased (narrative)', () => {
    const { candidates } = run(
      `On March 3 I drove to the office and stayed there until about five. I have never been to the Oak Street bank.`,
      `On March 3 I drove to the office and worked until around 5 PM. I've never set foot in the Oak Street bank.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('extra detail that fits with the first account', () => {
    const { candidates } = run(
      `Q: What did you do after dinner on March 2nd?
A: I watched a movie and went to bed around eleven.
Q: Where were you that evening?
A: I was home all evening.`,
      `Q: What did you do after dinner on March 2nd?
A: I watched a movie with my wife, then I went to bed around 11:15.
Q: Did you leave the house that evening?
A: No. At one point I went downstairs to the kitchen for a snack.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('a hedged answer and a firm answer about the same fact', () => {
    const { candidates } = run(
      `Q: What time did you leave the bar?
A: I left the bar at 1:00 AM.
Q: Did you speak with Ms. Grant that night?
A: I think I spoke with her briefly near the door.`,
      `Q: What time did you leave the bar?
A: I think it was around 1 in the morning.
Q: Did you speak with Ms. Grant that night?
A: Yes, I spoke with her near the door.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('different occasions are not compared', () => {
    const { candidates } = run(
      `Q: How did you get to work on Monday?
A: I drove to work.
Q: Where were you on the afternoon of June 3rd?
A: I was at my desk the entire afternoon.`,
      `Q: How did you get to work on Tuesday?
A: I took the bus to work.
Q: What did you do on the afternoon of June 4th?
A: I walked over to the bank around two.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('someone else\'s act is not the witness\'s act', () => {
    const { candidates } = run(
      `Q: Did you see your partner sign the contract?
A: No.
Q: Did your partner ever sign the guarantee?
A: No, she never signed the guarantee.`,
      `Q: Did you sign the contract?
A: Yes.
Q: Did you sign the guarantee?
A: Yes, I signed the guarantee.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('not remembering is not denying', () => {
    const { candidates } = run(
      `Q: Did you sign the form?
A: I don't remember signing the form.`,
      `Q: Did you sign the form?
A: Yes, I signed the form.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('leaving and arriving times are never compared with each other', () => {
    const { candidates } = run(
      `Q: When did you leave the office on June 14th?
A: I left at 5:00 PM.`,
      `Q: What time did you arrive at the office on June 14th?
A: I got in at 8:05 AM.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('a claim the witness qualified in the same answer is not quoted on its own', () => {
    const { candidates } = run(
      `Q: Where were you on the night of May 2nd?
A: I was home all night, though I may have stepped out for a minute.`,
      `Q: Where were you on the night of May 2nd?
A: I stepped out around 7 to get gas.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('a qualified claim ("mostly") is not contradicted by an exception', () => {
    const { candidates } = run(
      `Q: Where were you that afternoon on April 4th?
A: I was mostly at my desk that afternoon.`,
      `Q: Where were you on the afternoon of April 4th?
A: Around three I walked over to the loading dock.`,
    );
    expect(active(candidates)).toEqual([]);
  });
});

describe('figures are compared only when they answer the same question about the same thing', () => {
  it('ignores a second figure in the answer ("up at five" after the bedtime)', () => {
    const { candidates } = run(
      `Q: What time did you turn in that night?
A: Around eleven. I had to be up at five.`,
      `Q: What time did you turn in that night?
A: About eleven, like always.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('does not compare "when" questions that share only a name', () => {
    const { candidates } = run(
      `Q: When did the Harbor Tower get its elevator permit?
A: March 2020.`,
      `Q: When was the Harbor Tower foundation poured?
A: The foundation was poured in June 2018.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('does not compare numbers attached to different things', () => {
    const { candidates } = run(
      `Q: How many trucks were at the yard that morning?
A: We had 12 trucks there.`,
      `Q: How many trucks were at the yard that morning?
A: About 30 drivers, and the trucks.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('does not compare numbers in narrative statements', () => {
    const { candidates } = run(
      `In 2019 I bought 200 shares of the company. The price was about $14 a share.`,
      `In 2019 I sold 50 shares of the company. I paid $90 in fees.`,
    );
    expect(active(candidates)).toEqual([]);
  });

  it('still finds very different amounts for the same payment', () => {
    const { candidates } = run(
      `Q: What was the total you paid the contractor in June?
A: The total payment was about $8,000.`,
      `Q: How much did you pay the contractor in June?
A: We wired $26,000 to the contractor.`,
    );
    expect(findPair(candidates, '$8,000', '$26,000')?.candidateType).toBe('DIRECT');
  });
});

describe('transcript details that used to hide a contradiction', () => {
  it('uses the real question when the answer follows "You can answer." after an objection', () => {
    const { candidates } = run(
      `Q: Did Mr. Ford leave the house on the night of May 9th?
MR. PRICE: Objection, form.
Q: You can answer.
A: He never left the house that night, not once.`,
      `Q: Did Mr. Ford leave the house on the night of May 9th?
MR. PRICE: Objection, asked and answered.
Q: You can answer.
A: He ran out to the store around ten for milk.`,
    );
    expect(findPair(candidates, 'He never left the house that night', 'He ran out to the store')?.candidateType).toBe('DIRECT');
  });

  it('splits a sentence that ends inside quotation marks', () => {
    const { candidates } = run(
      `The label on the crate read "Grade A." I never signed the revised order dated June 3.`,
      `After the call I signed the revised order dated June 3 and sent it back.`,
    );
    const c = findPair(candidates, 'I never signed the revised order dated June 3', 'I signed the revised order dated June 3');
    expect(c?.candidateType).toBe('DIRECT');
    expect(c?.t1Quote).not.toContain('Grade A');
  });

  it('reads "no plans to" as a denial', () => {
    const { candidates } = run(
      `Q: Do you plan to sell the house?
A: I have no plans to sell the house.`,
      `Q: Do you plan to sell the house?
A: We've been planning to sell the house since March.`,
    );
    expect(active(findPairList(candidates, 'I have no plans to sell the house', 'planning to sell the house'))).toHaveLength(1);
  });

  it('matches the same named person doing the act ("Marco doesn\'t live with us" / "Marco\'s lived with us")', () => {
    const { candidates } = run(
      `Q: Who lives in the apartment with you?
A: Just me and my son. Marco doesn't live with us.`,
      `Q: Who is living in the apartment these days?
A: My son, and Marco's lived with us since June.`,
    );
    expect(findPair(candidates, "Marco doesn't live with us", "Marco's lived with us")?.candidateType).toBe('DIRECT');
  });

  it('alone vs together for the same act is direct', () => {
    const { candidates } = run(
      `Q: Who opened the shop on March 3rd?
A: I opened alone.`,
      `Q: Who opened the shop on March 3rd?
A: Priya and I opened together.`,
    );
    const c = findPair(candidates, 'I opened alone', 'Priya and I opened together');
    expect(c?.candidateType).toBe('DIRECT');
  });
});

function findPairList(candidates: LlmCandidate[], quote1: string, quote2: string): LlmCandidate[] {
  return candidates.filter((c) => c.t1Quote.includes(quote1) && c.t2Quote.includes(quote2));
}

describe('output shape', () => {
  it('carries no confidence or score values', () => {
    const { candidates } = run(ALVAREZ_1, ALVAREZ_2);
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(JSON.stringify(c)).not.toMatch(/confidence|score/i);
    }
  });

  it('returns nothing for an empty transcript', () => {
    expect(run('', ALVAREZ_2).candidates).toEqual([]);
  });
});
