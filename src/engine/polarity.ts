import type { PolarityAnalysis, PolarityLabel } from './types';

interface AntonymCluster {
  readonly domain: string;
  readonly sideA: readonly string[];
  readonly sideB: readonly string[];
  /**
   * Only count a pair when both sides name the same act ("never signed" / "signed"),
   * so "I refused to discuss it" is not the opposite of "I paid the invoice".
   */
  readonly sameActOnly?: boolean;
}

interface ClausePolarityInfo {
  readonly text: string;
  readonly polarity: 'AFFIRMATIVE' | 'NEGATIVE';
  readonly markers: string[];
  readonly isMetaDenial: boolean;
  readonly isPureMemoryDisclaimer: boolean;
  readonly hasContrastivePivot: boolean;
}

const META_DENIAL_PATTERNS: readonly RegExp[] = [
  /\bi\s+(?:didn't|did\s+not|never|don't|do\s+not)\s+(?:say|claim|mean|suggest|testify|state)\s+(?:that\s+)?(?:i'd|i\s+had|i\s+have|i|we)\s+(?:never|not|didn't|hadn't|haven't)\b/i,
  /\bnot\s+that\s+i\s+(?:never|didn't|haven't|hadn't|don't)\b/i,
  /\bi\s+(?:can't|cannot)\s+say\s+(?:that\s+)?(?:i\s+)?never\b/i,
];

const PURE_MEMORY_DISCLAIMER_PATTERNS: readonly RegExp[] = [
  /^\s*(?:well,?\s+)?i\s+(?:don't|do\s+not)\s+(?:remember|recall)(?:\s+(?:it|that|the\s+exact\s+\w+|exactly))?\s*$/i,
  /^\s*(?:well,?\s+)?i\s+(?:can't|cannot)\s+(?:be\s+sure|remember|recall)(?:\s+exactly)?\s*$/i,
  /^\s*(?:it's\s+|it\s+is\s+)?hard\s+to\s+say\s*$/i,
];

const NEGATION_MARKER_REGEX =
  /(?<![a-zA-Z0-9_])(?:no(?=[,.!?;]|\s+(?:never|sir|ma'am|one|idea|contact|knowledge|recollection|complications?|issues?|incident|point|way|visitors?|evidence|records?|emails?|calls?)\b|$)|never|none\s+whatsoever|none|not\s+once|at\s+no\s+point|not|nobody|no\s+one|nothing|nowhere|neither|nor|without|didn't|don't|doesn't|hadn't|haven't|hasn't|wasn't|weren't|isn't|aren't|can't|cannot|couldn't|wouldn't|shouldn't|won't|refused|declined|denied)(?![a-zA-Z0-9_])/gi;

const SELF_NEGATED_PHRASE_REGEX =
  /\b(?:no|not|never|none|nobody|nothing|nowhere|without|unfamiliar|unaware|didn't|don't|doesn't|hadn't|haven't|wasn't|weren't|can't|cannot|couldn't|refused|declined|rejected)\b/i;

const LOCAL_NEGATION_BEFORE_REGEX =
  /(?:\b(?:not|never|without|nobody|nothing|none|didn't|don't|doesn't|hadn't|haven't|hasn't|wasn't|weren't|isn't|aren't|can't|cannot|couldn't|wouldn't|shouldn't|won't)(?:\s+(?:think|believe|recall|remember|even|ever|really|actually|once|at\s+all|i|we|he|she|they)){0,3}\s+)$/i;

const ANTONYM_CLUSTERS: readonly AntonymCluster[] = [
  {
    domain: 'Spatial/Alibi',
    sideA: [
      'without stepping out',
      'at home all evening',
      'home all evening',
      'remained at home',
      'stayed at home',
      'stayed home',
      'stayed inside',
      'stayed in',
      'at home',
      'all evening',
      'all night',
      'the entire time',
      'the whole time',
      'never left',
      "didn't leave",
      'did not leave',
      'never went',
      'never been',
      'nowhere near',
      'left the office',
      'left work',
      'out of town',
      'out of the country',
      'surgery suite',
      'operating room',
      'in surgery',
    ],
    sideB: [
      'went out',
      'gone out',
      'stepped out',
      'left the house',
      'left home',
      'driven through',
      'drove through',
      'drove to',
      'went to',
      'visited',
      'stopped by',
      'grab groceries',
      'pick up groceries',
      'bought groceries',
      'went shopping',
      'at the store',
      'at the warehouse',
      'at the bar',
      'at the restaurant',
      'badged into',
      'server room',
      "nurses' station",
      'nurses station',
      'walked into',
      'entered',
      'showed up',
      'arrived at',
    ],
  },
  {
    domain: 'Solitude/Contact',
    sideA: [
      "didn't see anyone",
      'did not see anyone',
      "didn't talk to anyone",
      'did not talk to anyone',
      'never spoke',
      'never met',
      "didn't speak",
      'did not speak',
      'zero contact',
      'no contact',
      'nobody else',
      'no visitors',
      'by myself',
      'on my own',
      'alone',
      'nobody',
      'no one',
      'isolated',
    ],
    sideB: [
      'had a conversation',
      'ran into',
      'bumped into',
      'met with',
      'met him',
      'met her',
      'met them',
      'spoke with',
      'spoke to',
      'talked with',
      'talked to',
      'chatted with',
      'conferred with',
      'saw my neighbor',
      'saw him',
      'saw her',
      'neighbor',
      'together',
      'joined by',
      'visited by',
      'called him',
      'called her',
      'lunch with',
      'dinner with',
      'drinks with',
      'texted',
      'emailed',
    ],
  },
  {
    domain: 'Knowledge/Ignorance',
    sideA: [
      'never heard of',
      "don't even know",
      'do not even know',
      "don't know",
      'do not know',
      "didn't know",
      'did not know',
      "hadn't heard",
      'had not heard',
      "didn't learn",
      'did not learn',
      "couldn't tell you",
      'no recollection',
      'no knowledge',
      'no idea',
      'never knew',
      'not aware',
      'unfamiliar',
      'unaware',
      'stranger',
    ],
    sideB: [
      'familiar with',
      'aware of',
      'aware that',
      'learned of',
      'learned that',
      'know where',
      'know the area',
      'know him',
      'know her',
      'know them',
      'knew him',
      'knew her',
      'recognized',
      'friends with',
      'worked with',
      'business partner',
      'colleague',
      'driven through',
      'been there',
      'seeing the',
      'saw the',
      'reviewed',
      'noticed',
    ],
  },
  {
    domain: 'Sleep/Wakefulness',
    sideA: [
      'sleeping soundly',
      'fast asleep',
      'fell asleep',
      'went to sleep',
      'went to bed',
      'asleep',
      'sleeping',
      'in bed',
      'passed out',
    ],
    sideB: [
      'trouble sleeping',
      "couldn't sleep",
      'could not sleep',
      'wide awake',
      'stayed up',
      'still up',
      'up late',
      'awake',
      'insomnia',
      'watching tv',
      'watching television',
      'on my phone',
      'making calls',
      'sending emails',
      'working late',
      'out driving',
    ],
  },
  {
    domain: 'Uneventful/Event',
    sideA: ['none whatsoever', 'completely normal', 'nothing unusual', 'no complications', 'no issues', 'no incident'],
    sideB: ['dropped sharply', 'adverse reaction', 'allergic reaction', 'complication', 'emergency'],
  },
  {
    domain: 'Action/Authorization',
    sameActOnly: true,
    sideA: [
      'never signed',
      "didn't sign",
      'did not sign',
      'never approved',
      "didn't approve",
      'did not approve',
      'never authorized',
      "didn't authorize",
      'did not authorize',
      'never ordered',
      "didn't order",
      'did not order',
      'never sent',
      "didn't send",
      'did not send',
      'never received',
      "didn't receive",
      'did not receive',
      'never adjusted',
      'never prescribed',
      'never paid',
      "didn't pay",
      'refused',
      'declined',
      'rejected',
    ],
    sideB: [
      'signed',
      'executed',
      'approved',
      'authorized',
      'ordered',
      'prescribed',
      'administered',
      'adjusted',
      'paused',
      'intervened',
      'transferred',
      'wired',
      'paid',
      'sent',
      'emailed',
      'received',
      'completed',
      'submitted',
      'filed',
      'altered',
      'deleted',
    ],
  },
];

const IRREGULAR_PAST: Readonly<Record<string, string>> = { paid: 'pay', sent: 'send' };
const REFUSALS = new Set(['refused', 'declined', 'rejected']);

/** "never signed" -> "sign", "didn't approve" -> "approv", "paid" -> "pay". */
function actStem(term: string): string {
  const verb = term.replace(/^(?:never|didn't|did not|don't|do not)\s+/i, '').trim().toLowerCase();
  return (IRREGULAR_PAST[verb] ?? verb).replace(/ed$/, '').replace(/e$/, '');
}

/** Does the denial ("never signed", or "refused to sign") name the act the other side affirms? */
function sameAct(denial: string, affirmation: string, denialQuote: string): boolean {
  const affirmed = actStem(affirmation);
  if (REFUSALS.has(denial)) {
    return new RegExp(`\\b${affirmed}`, 'i').test(denialQuote);
  }
  return actStem(denial) === affirmed;
}

function normalizeApostrophes(text: string): string {
  return text.replace(/[’‘`]/g, "'");
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function escapePhrase(phrase: string): RegExp {
  const escaped = phrase
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![a-zA-Z0-9_])${escaped}(?![a-zA-Z0-9_])`, 'gi');
}

function splitClauses(normalized: string): Array<{ text: string; hasContrastivePivot: boolean }> {
  const sentences = normalized
    .split(/[.!?;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const clauses: Array<{ text: string; hasContrastivePivot: boolean }> = [];

  for (const sentence of sentences) {
    const parts = sentence.split(/\b(?=but\b|however\b|although\b|though\b|yet\b|actually\b)/i);
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i].trim();
      if (part.length === 0) {
        continue;
      }
      const hasContrastivePivot =
        i > 0 || /^(?:but|however|although|though|yet|actually)\b/i.test(part);
      clauses.push({ text: part, hasContrastivePivot });
    }
  }

  return clauses;
}

function analyzeSingleQuotePolarity(rawQuote: string): {
  polarity: PolarityLabel;
  markers: string[];
  clauses: ClausePolarityInfo[];
} {
  const normalized = normalizeApostrophes(rawQuote).trim();
  if (normalized.length === 0) {
    return { polarity: 'AFFIRMATIVE', markers: [], clauses: [] };
  }

  const rawClauses = splitClauses(normalized);
  const clauseInfos: ClausePolarityInfo[] = rawClauses.map(({ text, hasContrastivePivot }) => {
    const isMetaDenial = META_DENIAL_PATTERNS.some((pattern) => pattern.test(text));
    if (isMetaDenial) {
      return {
        text,
        polarity: 'AFFIRMATIVE',
        markers: [],
        isMetaDenial: true,
        isPureMemoryDisclaimer: false,
        hasContrastivePivot,
      };
    }

    const isPureMemoryDisclaimer = PURE_MEMORY_DISCLAIMER_PATTERNS.some((pattern) =>
      pattern.test(text),
    );

    const markers: string[] = [];
    const regex = new RegExp(NEGATION_MARKER_REGEX.source, NEGATION_MARKER_REGEX.flags);
    let m: RegExpExecArray | null = regex.exec(text);
    while (m !== null) {
      markers.push(m[0].toLowerCase().trim());
      m = regex.exec(text);
    }

    return {
      text,
      polarity: markers.length > 0 ? 'NEGATIVE' : 'AFFIRMATIVE',
      markers,
      isMetaDenial: false,
      isPureMemoryDisclaimer,
      hasContrastivePivot,
    };
  });

  // Ignore pure memory-precision disclaimers when other substantive factual clauses exist
  const substantive = clauseInfos.filter((c) => !c.isPureMemoryDisclaimer);
  const effectiveClauses = substantive.length > 0 ? substantive : clauseInfos;

  const allMarkers: string[] = [];
  for (const clause of effectiveClauses) {
    for (const marker of clause.markers) {
      if (!allMarkers.includes(marker)) {
        allMarkers.push(marker);
      }
    }
  }

  const negCount = effectiveClauses.filter((c) => c.polarity === 'NEGATIVE').length;
  const affCount = effectiveClauses.filter((c) => c.polarity === 'AFFIRMATIVE').length;

  let polarity: PolarityLabel;
  if (negCount > 0 && affCount === 0) {
    polarity = 'NEGATIVE';
  } else if (affCount > 0 && negCount === 0) {
    polarity = 'AFFIRMATIVE';
  } else if (negCount > 0 && affCount > 0) {
    // Check if the first clause is a short leading denial ("No, never.") elaborated
    // by a supporting factual sentence without a contrastive pivot ("but"/"however").
    const first = effectiveClauses[0];
    const hasContrastiveAffirmative = effectiveClauses.some(
      (c, idx) => idx > 0 && c.polarity === 'AFFIRMATIVE' && c.hasContrastivePivot,
    );
    const isLeadingDenial =
      first !== undefined &&
      first.polarity === 'NEGATIVE' &&
      /^(?:no|never|none\s+whatsoever|not\s+at\s+all|not\s+once)\b/i.test(first.text) &&
      first.text.split(/\s+/).length <= 4;

    if (isLeadingDenial && !hasContrastiveAffirmative) {
      polarity = 'NEGATIVE';
    } else {
      polarity = 'MIXED';
    }
  } else {
    polarity = 'AFFIRMATIVE';
  }

  return { polarity, markers: allMarkers, clauses: clauseInfos };
}

function extractActiveAntonymTerms(
  clauses: readonly ClausePolarityInfo[],
  phrases: readonly string[],
): string[] {
  const matched: string[] = [];

  for (const clause of clauses) {
    // Skip meta-denial framing clauses when harvesting factual state assertions
    if (clause.isMetaDenial) {
      continue;
    }

    for (const phrase of phrases) {
      const regex = escapePhrase(phrase);
      let m: RegExpExecArray | null = regex.exec(clause.text);
      while (m !== null) {
        const isSelfNegated = SELF_NEGATED_PHRASE_REGEX.test(phrase);
        if (!isSelfNegated) {
          const before = clause.text.slice(Math.max(0, m.index - 42), m.index);
          if (LOCAL_NEGATION_BEFORE_REGEX.test(before)) {
            m = regex.exec(clause.text);
            continue;
          }
        }
        if (!matched.includes(phrase)) {
          matched.push(phrase);
        }
        break;
      }
    }
  }

  return matched;
}

/**
 * Analyzes clause-level polarity, negation inversion (ignoring meta-denials),
 * and 5-domain legal antonym opposition across a pair of witness quotes.
 */
export function analyzePolarity(quote1: string, quote2: string): PolarityAnalysis {
  const q1Info = analyzeSingleQuotePolarity(quote1 ?? '');
  const q2Info = analyzeSingleQuotePolarity(quote2 ?? '');

  const polarityInversion =
    (q1Info.polarity === 'AFFIRMATIVE' && q2Info.polarity === 'NEGATIVE') ||
    (q1Info.polarity === 'NEGATIVE' && q2Info.polarity === 'AFFIRMATIVE');

  const matchedAntonymPairs: Array<{ domain: string; term1: string; term2: string }> = [];

  for (const cluster of ANTONYM_CLUSTERS) {
    const q1A = extractActiveAntonymTerms(q1Info.clauses, cluster.sideA);
    const q1B = extractActiveAntonymTerms(q1Info.clauses, cluster.sideB);
    const q2A = extractActiveAntonymTerms(q2Info.clauses, cluster.sideA);
    const q2B = extractActiveAntonymTerms(q2Info.clauses, cluster.sideB);

    // Side A is the denial or "nothing happened" side; find the first pairing that counts.
    const fits = (denial: string, affirmation: string, denialQuote: string) =>
      !cluster.sameActOnly || sameAct(denial, affirmation, denialQuote);
    const forward = q1A.flatMap((a) => q2B.filter((b) => fits(a, b, quote1 ?? '')).map((b) => [a, b] as const));
    const backward = q1B.flatMap((b) => q2A.filter((a) => fits(a, b, quote2 ?? '')).map((a) => [b, a] as const));
    const pair = forward[0] ?? backward[0];
    if (pair) {
      matchedAntonymPairs.push({ domain: cluster.domain, term1: pair[0], term2: pair[1] });
    }
  }

  let oppositionScore = 0;
  const pairCount = matchedAntonymPairs.length;

  if (polarityInversion) {
    oppositionScore = 0.65;
    if (pairCount === 1) {
      oppositionScore += 0.25;
    } else if (pairCount >= 2) {
      oppositionScore += 0.35;
    }
  } else if (
    (q1Info.polarity === 'MIXED' && q2Info.polarity !== 'MIXED') ||
    (q2Info.polarity === 'MIXED' && q1Info.polarity !== 'MIXED')
  ) {
    oppositionScore = 0.25;
    if (pairCount === 1) {
      oppositionScore += 0.35;
    } else if (pairCount >= 2) {
      oppositionScore += 0.5;
    }
  } else if (pairCount > 0) {
    // Same syntactic polarity (e.g., both AFFIRMATIVE) but semantic antonym clash
    oppositionScore = Math.min(0.85, 0.55 + (pairCount - 1) * 0.15);
  }

  return {
    t1Polarity: q1Info.polarity,
    t2Polarity: q2Info.polarity,
    polarityInversion,
    t1NegationMarkers: q1Info.markers,
    t2NegationMarkers: q2Info.markers,
    matchedAntonymPairs,
    oppositionScore: round2(Math.min(1.0, Math.max(0.0, oppositionScore))),
  };
}
