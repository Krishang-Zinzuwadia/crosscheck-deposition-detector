import { describe, it, expect } from 'vitest';
import { runVerificationPipeline } from '@/engine/pipeline';
import type { LlmCandidate, ContradictionType } from '@/engine/types';

/**
 * Out-of-Distribution (OOD) Generalization Stress Test - 150 BRAND-NEW, UNSEEN
 * legal deposition cases across 10 completely different practice areas, vocabularies,
 * units (mph, feet, sq ft, pallets, kg, heights), and linguistic traps never used
 * in the original 5 benchmark cases or prior stress suite.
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

interface OodCase {
  id: string;
  domain: string;
  transcript1: string;
  transcript2: string;
  candidate: LlmCandidate;
  expectedType: ContradictionType;
}

const NAMES = [
  'Nora Alverez',
  'Gavin Mercer',
  'Tessa Lindholm',
  'Rohan Deshmukh',
  'Meredith Cho',
  'Caleb Osei',
  'Sonia Petrov',
  'Darius Vance',
  'Fiona Gallagher',
  'Arthur Pendelton',
  'keiko Watanabe',
  'Samir Haddad',
] as const;

function makeCand(
  p: Partial<LlmCandidate> &
    Pick<
      LlmCandidate,
      'id' | 'topic' | 't1Quote' | 't2Quote' | 'candidateType' | 'contradictionMechanism' | 'subjectEntity'
    >
): LlmCandidate {
  return {
    t1TurnId: 'T1',
    t2TurnId: 'T1',
    t1ContextQuestion: null,
    t2ContextQuestion: null,
    inferenceChain: {
      premise1: p.t1Quote,
      premise2: p.t2Quote,
      bridgingAssumption: null,
      conflictConclusion: 'Evaluated sworn testimony discrepancy.',
    },
    legalSignificance: 'OOD generalization audit item.',
    impeachmentScript: {
      commit: 'You stand by your later sworn answer?',
      credit: 'Your earlier deposition was under oath closer to the events?',
      confront: 'Look at your earlier answer on the record.',
    },
    ...p,
  };
}

function buildOod150(seed = 9912345): OodCase[] {
  const rng = createRng(seed);
  const out: OodCase[] = [];

  // 1. Employment & Wrongful Termination (15 cases: 5 DIRECT, 5 INFERENTIAL, 5 FP)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = pick(rng, [
        'I never received any written performance warning from human resources.',
        'I was never placed on a performance improvement plan during my tenure.',
        'No one ever complained about my attendance record before termination.',
      ]);
      const a2 = a1.includes('warning')
        ? 'Human resources handed me a formal written warning memo on April 14th.'
        : a1.includes('plan')
          ? 'My director placed me on a 60-day performance improvement plan in February.'
          : 'My supervisor emailed me three formal attendance complaints in January.';
      const q1 = 'Did you receive any disciplinary documentation prior to termination?';
      const q2 = 'Walk me through your disciplinary record with the company.';
      out.push({
        id: `ood-emp-dir-${i}`,
        domain: 'EMPLOYMENT',
        transcript1: `Deposition of ${w} - February 3, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 12, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `emp-d-${i}`,
          topic: 'Prior Disciplinary Record',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'HR disciplinary warning',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I worked strictly remotely from my home office in Austin every weekday in May.';
      const a2 = 'I swiped my security badge into the Dallas headquarters lobby on May 8th and May 9th.';
      const q1 = 'Where did you work during May?';
      const q2 = 'Did you visit the Dallas headquarters in May?';
      out.push({
        id: `ood-emp-inf-${i}`,
        domain: 'EMPLOYMENT',
        transcript1: `Deposition of ${w} - February 3, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 12, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `emp-i-${i}`,
          topic: 'Remote Work vs. HQ Badge Access',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'May work location',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption:
              'Swiping a personal security badge in Dallas implies physical presence in Dallas rather than working strictly remotely from Austin.',
            conflictConclusion: 'Physical presence in Dallas conflicts with working strictly from Austin.',
          },
        }),
      });
    } else {
      const salary = randInt(rng, 95, 165) * 1000;
      const close = Math.round((salary * (1 + (i % 2 === 0 ? 0.04 : -0.05))) / 500) * 500;
      const a1 = `My base compensation was roughly $${salary.toLocaleString('en-US')} per year.`;
      const a2 = `The offer letter specified $${close.toLocaleString('en-US')} annually.`;
      const q1 = 'What was your annual base salary?';
      const q2 = 'What salary was listed on your offer letter?';
      out.push({
        id: `ood-emp-fp-${i}`,
        domain: 'EMPLOYMENT',
        transcript1: `Deposition of ${w} - February 3, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 12, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `emp-fp-${i}`,
          topic: 'Annual Compensation Estimate',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
          subjectEntity: 'Annual salary',
        }),
      });
    }
  }

  // 2. Motor Vehicle Collision / Personal Injury (15 cases: unseen mph, feet, traffic signals, weather!)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const isSignal = i % 2 === 0;
      const a1 = isSignal
        ? 'The traffic signal was completely green as I entered the intersection.'
        : 'I was traveling at exactly 25 mph in the right lane.';
      const a2 = isSignal
        ? 'The traffic light had already turned solid red before my bumper crossed the line.'
        : 'The onboard telematics showed I was driving 64 mph at impact.';
      const q1 = isSignal ? 'What color was the traffic light?' : 'How fast were you driving?';
      const q2 = isSignal ? 'Describe the traffic signal before impact.' : 'What speed did the black box show?';
      out.push({
        id: `ood-mva-dir-${i}`,
        domain: 'MOTOR_VEHICLE',
        transcript1: `Deposition of ${w} - March 2, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 28, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `mva-d-${i}`,
          topic: isSignal ? 'Traffic Signal Color' : 'Vehicle Speed at Impact',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: isSignal ? 'MUTUALLY_EXCLUSIVE_STATE' : 'QUANTITATIVE_CONFLICT',
          subjectEntity: isSignal ? 'Intersection signal' : 'Vehicle speed',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'My cell phone stayed zipped inside my backpack in the trunk the whole drive.';
      const a2 = 'I sent a text message to my brother two minutes before the collision.';
      const q1 = 'Where was your mobile phone while driving?';
      const q2 = 'Did you send any texts shortly before the crash?';
      out.push({
        id: `ood-mva-inf-${i}`,
        domain: 'MOTOR_VEHICLE',
        transcript1: `Deposition of ${w} - March 2, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 28, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `mva-i-${i}`,
          topic: 'Phone Access While Driving',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'Cell phone usage',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption: 'A driver cannot send a text from a phone locked inside the trunk.',
            conflictConclusion: 'Sending a text contradicts keeping the phone in the trunk.',
          },
        }),
      });
    } else {
      const isSpeed = i % 2 === 0;
      const spd = randInt(rng, 30, 55);
      const dist = randInt(rng, 40, 120);
      const a1 = isSpeed
        ? `I was driving roughly ${spd} mph down Oak Street.`
        : `I was about ${dist} feet behind the delivery van.`;
      const a2 = isSpeed
        ? `My speedometer read ${spd + randInt(rng, 1, 3)} mph.`
        : `The reconstruction placed me ${dist - randInt(rng, 2, 4)} feet behind the van.`;
      const q1 = isSpeed ? 'How fast were you going?' : 'How far behind the van were you?';
      const q2 = isSpeed ? 'What speed were you traveling?' : 'What was the following distance?';
      out.push({
        id: `ood-mva-fp-${i}`,
        domain: 'MOTOR_VEHICLE',
        transcript1: `Deposition of ${w} - March 2, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 28, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `mva-fp-${i}`,
          topic: isSpeed ? 'Estimated Speed Variance' : 'Following Distance Estimate',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
          subjectEntity: isSpeed ? 'Speed' : 'Distance',
        }),
      });
    }
  }

  // 3. Real Estate & Construction Defects (15 cases: sq ft, roof leaks, moisture)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'No, the roof never leaked once while we owned the property.';
      const a2 = 'We placed buckets under the attic roof leak during two storms in November.';
      const q1 = 'Did the roof ever leak prior to closing?';
      const q2 = 'Tell me about the water intrusion in the attic.';
      out.push({
        id: `ood-re-dir-${i}`,
        domain: 'REAL_ESTATE',
        transcript1: `Deposition of ${w} - April 10, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - December 1, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `re-d-${i}`,
          topic: 'Pre-Closing Roof Leak Disclosure',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Roof leak',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I did not hire any structural contractor before listing the house in June.';
      const a2 = 'The foundation engineer sent me his crack repair invoice on May 18th.';
      const q1 = 'Did you retain any contractors prior to listing?';
      const q2 = 'When did you receive the foundation repair invoice?';
      out.push({
        id: `ood-re-inf-${i}`,
        domain: 'REAL_ESTATE',
        transcript1: `Deposition of ${w} - April 10, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - December 1, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `re-i-${i}`,
          topic: 'Pre-Listing Structural Inspection',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'Foundation contractor',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption:
              'Receiving a repair invoice on May 18th implies hiring a structural contractor before the June listing.',
            conflictConclusion: 'May invoice contradicts denying hiring any contractor before June.',
          },
        }),
      });
    } else {
      const sqft = randInt(rng, 18, 36) * 100;
      const actual = sqft - randInt(rng, 30, 80);
      const a1 = `The warehouse floor measures approximately ${sqft.toLocaleString('en-US')} square feet.`;
      const a2 = `The county survey measured ${actual.toLocaleString('en-US')} square feet.`;
      const q1 = 'What is the size of the floor?';
      const q2 = 'What did the county survey record?';
      out.push({
        id: `ood-re-fp-${i}`,
        domain: 'REAL_ESTATE',
        transcript1: `Deposition of ${w} - April 10, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - December 1, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `re-fp-${i}`,
          topic: 'Square Footage Approximation',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
          subjectEntity: 'Square footage',
        }),
      });
    }
  }

  // 4. Intellectual Property / Trade Secrets (15 cases)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'I never downloaded any source code onto a personal USB drive.';
      const a2 = 'I copied the pricing engine source code onto my Kingston USB flash drive before leaving.';
      const q1 = 'Did you transfer source code to removable media?';
      const q2 = 'How did the pricing engine appear on your flash drive?';
      out.push({
        id: `ood-ip-dir-${i}`,
        domain: 'IP_TRADE_SECRETS',
        transcript1: `Deposition of ${w} - January 9, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - September 4, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `ip-d-${i}`,
          topic: 'USB Source Code Exfiltration',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'USB drive source code',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I wiped every local copy of the repository on Friday before turning in my laptop.';
      const a2 = 'I pushed three commits from my personal workstation copy of the repository on Monday morning.';
      const q1 = 'Did you retain any copies of the repository after Friday?';
      const q2 = 'Explain the Monday git push timestamps.';
      out.push({
        id: `ood-ip-inf-${i}`,
        domain: 'IP_TRADE_SECRETS',
        transcript1: `Deposition of ${w} - January 9, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - September 4, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `ip-i-${i}`,
          topic: 'Repository Deletion vs. Post-Exit Commits',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'Git repository',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption:
              'Pushing commits from a local copy on Monday requires still possessing a copy after Friday.',
            conflictConclusion: 'Monday commits conflict with wiping every local copy on Friday.',
          },
        }),
      });
    } else {
      const count = randInt(rng, 14, 30);
      const actual = count - 1;
      const a1 = `I shared roughly ${count} design files with the contractor.`;
      const a2 = `The audit log showed ${actual} design files in the shared folder.`;
      const q1 = 'How many files were shared?';
      const q2 = 'How many files appeared in the audit log?';
      out.push({
        id: `ood-ip-fp-${i}`,
        domain: 'IP_TRADE_SECRETS',
        transcript1: `Deposition of ${w} - January 9, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - September 4, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `ip-fp-${i}`,
          topic: 'Shared File Count Approximation',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
          subjectEntity: 'Design file count',
        }),
      });
    }
  }

  // 5. Insurance Fraud / Property Claims (15 cases)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'No, I had zero overdue supplier debts at the time of the fire.';
      const a2 = 'I owed $145,000 in overdue supplier invoices and received two final collection notices.';
      const q1 = 'Did your business owe overdue supplier debts before the fire?';
      const q2 = 'What were your outstanding liabilities that month?';
      out.push({
        id: `ood-ins-dir-${i}`,
        domain: 'INSURANCE',
        transcript1: `Deposition of ${w} - May 11, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 22, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `ins-d-${i}`,
          topic: 'Pre-Loss Business Insolvency',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Supplier debts',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I locked the storefront at 6:15 PM sharp and never returned that night.';
      const a2 = 'The alarm keypad logged my personal four-digit PIN disarming the back entrance at 9:40 PM.';
      const q1 = 'When did you leave the shop that evening?';
      const q2 = 'Explain the 9:40 PM alarm entry under your PIN.';
      out.push({
        id: `ood-ins-inf-${i}`,
        domain: 'INSURANCE',
        transcript1: `Deposition of ${w} - May 11, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 22, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `ins-i-${i}`,
          topic: 'Storefront Departure vs. Alarm Disarm Log',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'Storefront presence',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption:
              'Personal PIN disarming the physical back door keypad at 9:40 PM implies returning to the storefront.',
            conflictConclusion: '9:40 PM keypad entry conflicts with leaving at 6:15 PM and never returning.',
          },
        }),
      });
    } else {
      const val = randInt(rng, 8, 25) * 1000;
      const close = val - randInt(rng, 2, 6) * 100;
      const a1 = `The stolen watch was worth around $${val.toLocaleString('en-US')}.`;
      const a2 = `The jeweler receipt showed $${close.toLocaleString('en-US')}.`;
      const q1 = 'What was the value of the watch?';
      const q2 = 'What amount appeared on the receipt?';
      out.push({
        id: `ood-ins-fp-${i}`,
        domain: 'INSURANCE',
        transcript1: `Deposition of ${w} - May 11, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 22, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `ins-fp-${i}`,
          topic: 'Claimed Item Valuation Variance',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
          subjectEntity: 'Watch value',
        }),
      });
    }
  }

  // 6. Family Law / Asset Disclosure (15 cases)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'No, I do not hold any offshore or foreign bank accounts whatsoever.';
      const a2 = 'I opened a personal savings account in Zurich in 2022 and still maintain a balance there.';
      const q1 = 'Do you hold any foreign financial accounts?';
      const q2 = 'Tell me about the Zurich bank statements.';
      out.push({
        id: `ood-fam-dir-${i}`,
        domain: 'FAMILY_LAW',
        transcript1: `Deposition of ${w} - February 19, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 15, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `fam-d-${i}`,
          topic: 'Undisclosed Foreign Bank Account',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Foreign bank account',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I was completely unable to pay child support in August because my checking account was empty.';
      const a2 = 'I wired $18,000 from my checking account to purchase a sailboat on August 12th.';
      const q1 = 'Why did you miss the August support payment?';
      const q2 = 'How did you pay for the sailboat in August?';
      out.push({
        id: `ood-fam-inf-${i}`,
        domain: 'FAMILY_LAW',
        transcript1: `Deposition of ${w} - February 19, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 15, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `fam-i-${i}`,
          topic: 'Claimed Insolvency vs. August Boat Purchase',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'August liquidity',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption:
              'Wiring $18,000 from a checking account in August implies the account was not empty.',
            conflictConclusion: 'Boat purchase contradicts having an empty checking account.',
          },
        }),
      });
    } else {
      const minOffset = randInt(rng, 3, 11);
      const a1 = 'I picked up the children around 3:30 PM.';
      const a2 = `The school sign-out sheet recorded 3:${String(30 + minOffset).padStart(2, '0')} PM.`;
      const q1 = 'What time did you pick up the children?';
      const q2 = 'What time was on the school sign-out log?';
      out.push({
        id: `ood-fam-fp-${i}`,
        domain: 'FAMILY_LAW',
        transcript1: `Deposition of ${w} - February 19, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 15, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `fam-fp-${i}`,
          topic: 'School Pickup Time Tolerance',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'TEMPORAL_CONFLICT',
          subjectEntity: 'Pickup time',
        }),
      });
    }
  }

  // 7. Supply Chain / Maritime & Logistics (15 cases: written numbers, tons, months, delivery dates)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'The shipment contained fewer than 50 pallets of medical gloves.';
      const a2 = 'The customs manifest confirmed 180 pallets were loaded onto the vessel.';
      const q1 = 'How many pallets were in the shipment?';
      const q2 = 'What did the customs manifest state?';
      out.push({
        id: `ood-log-dir-${i}`,
        domain: 'LOGISTICS',
        transcript1: `Deposition of ${w} - March 18, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 2, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `log-d-${i}`,
          topic: 'Shipment Pallet Count Discrepancy',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'QUANTITATIVE_CONFLICT',
          subjectEntity: 'Pallet count',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'The cold-chain cargo never exceeded freezing temperature during transit.';
      const a2 = 'The container thermal log recorded 48 degrees for six hours outside Rotterdam.';
      const q1 = 'Did the refrigerated cargo stay frozen during transit?';
      const q2 = 'What did the container thermal log show?';
      out.push({
        id: `ood-log-inf-${i}`,
        domain: 'LOGISTICS',
        transcript1: `Deposition of ${w} - March 18, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 2, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `log-i-${i}`,
          topic: 'Cold-Chain Thermal Excursion',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'Container temperature',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption: '48 degrees Fahrenheit is well above freezing (32 degrees).',
            conflictConclusion: 'Six hours at 48 degrees contradicts never exceeding freezing.',
          },
        }),
      });
    } else {
      const a1 = 'The container sat at customs for roughly 2 weeks.';
      const a2 = 'Port records show it remained in customs for 14 days.';
      const q1 = 'How long was the container held?';
      const q2 = 'What duration did port records log?';
      out.push({
        id: `ood-log-fp-${i}`,
        domain: 'LOGISTICS',
        transcript1: `Deposition of ${w} - March 18, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - November 2, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `log-fp-${i}`,
          topic: 'Customs Hold Duration Equivalence',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'TEMPORAL_CONFLICT',
          subjectEntity: 'Customs hold duration',
        }),
      });
    }
  }

  // 8. Criminal Eyewitness & Alibi (15 cases)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'No, never. I have never owned or kept a firearm in my apartment.';
      const a2 = 'I kept a registered 9mm handgun inside my bedroom nightstand drawer.';
      const q1 = 'Have you ever owned a firearm?';
      const q2 = 'Where did you store the 9mm pistol?';
      out.push({
        id: `ood-crim-dir-${i}`,
        domain: 'CRIMINAL',
        transcript1: `Deposition of ${w} - January 22, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - September 30, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `crim-d-${i}`,
          topic: 'Firearm Ownership Denial',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Firearm ownership',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I was standing ten feet away under bright streetlights and saw the suspect clearly.';
      const a2 = 'The alleyway was completely dark and I had left my prescription glasses at home.';
      const q1 = 'How clearly did you see the suspect?';
      const q2 = 'Describe the lighting and your vision that night.';
      out.push({
        id: `ood-crim-inf-${i}`,
        domain: 'CRIMINAL',
        transcript1: `Deposition of ${w} - January 22, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - September 30, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'INFERENTIAL',
        candidate: makeCand({
          id: `crim-i-${i}`,
          topic: 'Eyewitness Visibility Conditions',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'IMPLICIT_INFERENCE',
          subjectEntity: 'Alleyway visibility',
          inferenceChain: {
            premise1: a1,
            premise2: a2,
            bridgingAssumption:
              'Complete darkness without prescription glasses makes a clear visual identification implausible.',
            conflictConclusion: 'Dark alley without glasses conflicts with bright clear observation.',
          },
        }),
      });
    } else {
      const a1 = 'I stayed inside Boston for the entire weekend.';
      const a2 = 'I remained in Massachusetts all weekend.';
      const q1 = 'Where were you that weekend?';
      const q2 = 'Did you leave the state that weekend?';
      out.push({
        id: `ood-crim-fp-${i}`,
        domain: 'CRIMINAL',
        transcript1: `Deposition of ${w} - January 22, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - September 30, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `crim-fp-${i}`,
          topic: 'Consistent City vs. State Location',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'CONSISTENT_REPHRASING',
          subjectEntity: 'Weekend location',
        }),
      });
    }
  }

  // 9. Complex Linguistic Traps: Elaborations, Multi-Sentence Answers, Partial Admissions (15 cases)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    if (kind === 0) {
      const a1 = 'I flew to Chicago on Tuesday morning for the summit.';
      const a2 = 'I took United Flight 412 into O\'Hare on Tuesday morning for the summit.';
      const q1 = 'How did you travel to the summit?';
      const q2 = 'Which flight did you take to Chicago?';
      out.push({
        id: `ood-ling-fp-${i}`,
        domain: 'LINGUISTIC_TRAPS',
        transcript1: `Deposition of ${w} - April 1, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 1, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `ling-fp-${i}`,
          topic: 'Consistent Travel Elaboration',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'NON_EXCLUSIVE_ADDITION',
          subjectEntity: 'Chicago flight',
        }),
      });
    } else if (kind === 1) {
      const a1 = 'I walked around the warehouse perimeter to check the fence, and I never entered the office.';
      const a2 = 'I sat inside the warehouse office for twenty minutes reviewing shipping manifests.';
      const q1 = 'Did you go inside the warehouse office?';
      const q2 = 'What did you do inside the warehouse office?';
      out.push({
        id: `ood-ling-dir-${i}`,
        domain: 'LINGUISTIC_TRAPS',
        transcript1: `Deposition of ${w} - April 1, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 1, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `ling-d-${i}`,
          topic: 'Spatial "Around" + Office Entry Denial',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Warehouse office entry',
        }),
      });
    } else {
      const a1 = 'I honestly cannot remember the exact street number anymore, it has been two years.';
      const a2 = 'I do not recall the building number off the top of my head.';
      const q1 = 'What was the street address of the cafe?';
      const q2 = 'Do you remember the building number?';
      out.push({
        id: `ood-ling-mem-${i}`,
        domain: 'LINGUISTIC_TRAPS',
        transcript1: `Deposition of ${w} - April 1, 2024\n\nQ: ${q1}\nA: ${a1}`,
        transcript2: `Deposition of ${w} - October 1, 2024\n\nQ: ${q2}\nA: ${a2}`,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `ling-mem-${i}`,
          topic: 'Consistent Lack of Recall',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'INFERENTIAL',
          contradictionMechanism: 'MEMORY_UNCERTAINTY_ONLY',
          subjectEntity: 'Cafe street number',
        }),
      });
    }
  }

  // 10. Courtroom Formatting, Mid-Answer Objections & Adversarial Grounding Traps (15 cases)
  for (let i = 0; i < 15; i++) {
    const w = pick(rng, NAMES);
    const kind = i % 3;
    const q1 = 'Did you destroy the quarterly inspection logs before the regulator arrived?';
    const a1 = 'No, I never destroyed or altered a single inspection log.';
    const q2 = 'What happened to the quarterly inspection binders?';
    const a2 = 'I shredded the Q2 and Q3 inspection binders the night before the audit.';

    const t1 = [
      `Page 22`,
      ` 1  Deposition of ${w} - March 6, 2024`,
      ` 2  BY MS. HARPER:`,
      ` 3  Q. ${q1}`,
      ` 4  MR. KLINE: Objection, argumentative and assumes facts not in evidence.`,
      ` 5  THE WITNESS: ${a1}`,
    ].join('\n');

    const t2 = [
      `Page 41`,
      ` 1  Deposition of ${w} - December 4, 2024`,
      ` 2  BY MS. HARPER:`,
      ` 3  Q. ${q2}`,
      ` 4  MR. KLINE: Objection, form.`,
      ` 5  THE WITNESS: ${a2}`,
    ].join('\n');

    if (kind === 0) {
      out.push({
        id: `ood-court-dir-${i}`,
        domain: 'COURTROOM_FORMAT',
        transcript1: t1,
        transcript2: t2,
        expectedType: 'DIRECT',
        candidate: makeCand({
          id: `court-d-${i}`,
          topic: 'Destruction of Inspection Logs',
          t1Quote: a1,
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Inspection logs',
        }),
      });
    } else if (kind === 1) {
      // Adversarial: LLM accidentally quotes counsel's OBJECTION instead of witness!
      out.push({
        id: `ood-court-objleak-${i}`,
        domain: 'COURTROOM_FORMAT',
        transcript1: t1,
        transcript2: t2,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `court-obj-${i}`,
          topic: 'Counsel Objection Leakage Attack',
          t1Quote: 'Objection, argumentative and assumes facts not in evidence.',
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Objection text',
        }),
      });
    } else {
      // Adversarial: LLM hallucinates a quote that never appeared in transcript
      out.push({
        id: `ood-court-halluc-${i}`,
        domain: 'COURTROOM_FORMAT',
        transcript1: t1,
        transcript2: t2,
        expectedType: 'FALSE_POSITIVE',
        candidate: makeCand({
          id: `court-hal-${i}`,
          topic: 'Fabricated Witness Admission Attack',
          t1Quote: 'Yes, I bribed the federal inspector in the parking garage.',
          t2Quote: a2,
          t1ContextQuestion: q1,
          t2ContextQuestion: q2,
          candidateType: 'DIRECT',
          contradictionMechanism: 'EXPLICIT_NEGATION',
          subjectEntity: 'Bribery',
        }),
      });
    }
  }

  return out;
}

describe('150-Case Out-of-Distribution (OOD) Generalization Stress Benchmark', () => {
  const oodCases = buildOod150(9912345);

  it('generates exactly 150 unseen OOD cases spanning 10 distinct legal practice areas', () => {
    expect(oodCases).toHaveLength(150);
    const domains = new Set(oodCases.map((c) => c.domain));
    expect(domains.size).toBe(10);
  });

  it('generalizes accurately across all 150 unseen OOD cases without overfitting to starter examples', () => {
    const failures: string[] = [];
    const perDomain: Record<string, { pass: number; total: number }> = {};

    for (const tc of oodCases) {
      perDomain[tc.domain] ??= { pass: 0, total: 0 };
      perDomain[tc.domain]!.total++;

      const report = runVerificationPipeline({
        transcript1: tc.transcript1,
        transcript2: tc.transcript2,
        candidates: [tc.candidate],
        executionMode: 'deterministic_replay',
        providerUsed: 'replay',
        modelUsed: 'ood-benchmark-v1',
      });

      const finding = report.allFindings[0]!;
      const typeOk = finding.finalType === tc.expectedType;
      const scoreOk =
        tc.expectedType === 'FALSE_POSITIVE'
          ? finding.confidence.finalScore <= 25
          : tc.expectedType === 'INFERENTIAL'
            ? finding.confidence.finalScore >= 40 && finding.confidence.finalScore <= 88
            : finding.confidence.finalScore >= 60 && finding.confidence.finalScore <= 98;

      if (typeOk && scoreOk) {
        perDomain[tc.domain]!.pass++;
      } else {
        failures.push(
          `${tc.id} (${tc.domain}): expected=${tc.expectedType}, got=${finding.finalType} (${finding.classification.ruleId}, score=${finding.confidence.finalScore}%) | reason=${finding.classification.reason}`
        );
      }
    }

    expect(failures, `OOD failures (${failures.length}/150):\n${failures.slice(0, 20).join('\n')}`).toHaveLength(0);
  });
});
