import type { ScopeAlignmentAnalysis } from './types';

interface ExtractedTerms {
  readonly stems: Map<string, string>; // stem -> display form
  readonly properNouns: Map<string, string>; // lowercase -> display form
}

interface ScopeShiftCheckResult {
  readonly detected: boolean;
  readonly detail: string | null;
  readonly kind?: 'role' | 'location' | 'modality';
  /** true: the later question is a narrower version of the first; false: broader; null: neither. */
  readonly laterNarrower?: boolean | null;
}

const STOPWORDS = new Set<string>([
  'the',
  'and',
  'for',
  'are',
  'but',
  'not',
  'you',
  'all',
  'any',
  'can',
  'had',
  'her',
  'was',
  'one',
  'our',
  'out',
  'day',
  'get',
  'has',
  'him',
  'his',
  'how',
  'its',
  'may',
  'now',
  'off',
  'see',
  'two',
  'way',
  'who',
  'did',
  'let',
  'put',
  'say',
  'she',
  'too',
  'use',
  'that',
  'this',
  'with',
  'have',
  'from',
  'they',
  'will',
  'what',
  'when',
  'where',
  'which',
  'there',
  'their',
  'about',
  'would',
  'could',
  'should',
  'were',
  'been',
  'being',
  'into',
  'then',
  'than',
  'them',
  'some',
  'very',
  'just',
  'like',
  'only',
  'also',
  'more',
  'most',
  'much',
  'many',
  'here',
  'well',
  'okay',
  'yeah',
  'yes',
  'really',
  'think',
  'thought',
  'know',
  'knew',
  'known',
  'remember',
  'recall',
  'maybe',
  'around',
  'pretty',
  'sure',
  'kind',
  'sort',
  'thing',
  'things',
  'time',
  'times',
  'ever',
  'never',
  'even',
  'still',
  'over',
  'under',
  'after',
  'before',
  'during',
  'until',
  'while',
  'since',
  'because',
  'through',
  'between',
  'does',
  'doing',
  'done',
  'said',
  'saying',
  'tell',
  'told',
  'ask',
  'asked',
  'went',
  'going',
  'gone',
  'come',
  'came',
  'take',
  'took',
  'make',
  'made',
  'give',
  'gave',
  'got',
  'getting',
  'might',
  'must',
  'actually',
  'basically',
  'probably',
  'roughly',
  'approximately',
  'exactly',
  'precisely',
  'sharp',
  'none',
  'nothing',
  'nobody',
  'nowhere',
  'someone',
  'anyone',
  'everyone',
  'something',
  'anything',
  'everything',
  'somewhere',
  'anywhere',
  'yourself',
  'myself',
  'himself',
  'herself',
  'themselves',
  'didn',
  'don',
  'doesn',
  'wasn',
  'weren',
  'isn',
  'aren',
  'hadn',
  'haven',
  'hasn',
  'couldn',
  'wouldn',
  'shouldn',
  'won',
  'can',
  'cannot',
  'witness',
  'deposition',
  'testify',
  'testified',
  'question',
  'answer',
  'sir',
  'maam',
]);

const NON_PROPER_CAPITALIZED = new Set<string>([
  'i',
  'no',
  'yes',
  'well',
  'around',
  'maybe',
  'the',
  'a',
  'an',
  'on',
  'in',
  'at',
  'as',
  'by',
  'to',
  'for',
  'of',
  'from',
  'with',
  'without',
  'did',
  'do',
  'does',
  'were',
  'was',
  'is',
  'are',
  'have',
  'has',
  'had',
  'can',
  'could',
  'would',
  'should',
  'will',
  'might',
  'may',
  'what',
  'where',
  'when',
  'who',
  'why',
  'how',
  'which',
  'my',
  'our',
  'your',
  'his',
  'her',
  'its',
  'their',
  'we',
  'you',
  'he',
  'she',
  'it',
  'they',
  'that',
  'this',
  'these',
  'those',
  'there',
  'here',
  'after',
  'before',
  'during',
  'until',
  'since',
  'about',
  'roughly',
  'exactly',
  'precisely',
  'none',
  'never',
  'not',
  'only',
  'just',
  'still',
  'actually',
  'however',
  'but',
  'and',
  'or',
  'so',
  'if',
  'then',
  'midnight',
  'noon',
  'morning',
  'afternoon',
  'evening',
  'night',
  'mr',
  'ms',
  'mrs',
  'dr',
  'am',
  'pm',
]);

const IRREGULAR_STEMS: Record<string, string> = {
  drove: 'drive',
  driven: 'drive',
  driving: 'drive',
  groceries: 'grocery',
  emails: 'email',
  emailed: 'email',
  emailing: 'email',
  vitals: 'vital',
  protocols: 'protocol',
  consultations: 'consultation',
  dosing: 'dose',
  doses: 'dose',
  signed: 'sign',
  signing: 'sign',
  approved: 'approve',
  approving: 'approve',
  ordered: 'order',
  ordering: 'order',
  prescribed: 'prescribe',
  prescribing: 'prescribe',
  adjusted: 'adjust',
  adjusting: 'adjust',
  meetings: 'meet',
  meeting: 'meet',
  met: 'meet',
  spoke: 'speak',
  spoken: 'speak',
  speaking: 'speak',
  talked: 'talk',
  talking: 'talk',
  saw: 'see',
  seen: 'see',
  seeing: 'see',
  badged: 'badge',
  stepping: 'step',
  stepped: 'step',
  sleeping: 'sleep',
  asleep: 'sleep',
  slept: 'sleep',
  complications: 'complication',
  allergic: 'allergy',
  allergies: 'allergy',
  antibiotics: 'antibiotic',
  agreements: 'agreement',
  confidentiality: 'confidential',
  nurses: 'nurse',
  rounds: 'round',
};

const SPECIFIC_LOCATION_TERMS: readonly string[] = [
  'surgery suite',
  'server room',
  "nurses' station",
  'nurses station',
  'warehouse',
  'building',
  'office',
  'store',
  'house',
  'apartment',
  'suite',
  'room',
  'facility',
  'plant',
  'factory',
  'premises',
  'address',
  'clinic',
  'hospital',
  'bar',
  'restaurant',
  'garage',
];

const GENERAL_LOCATION_TERMS: readonly string[] = [
  'that part of town',
  'part of town',
  'side of town',
  'general area',
  'neighborhood',
  'district',
  'vicinity',
  'region',
  'area',
  'around there',
  'over there',
  'nearby',
  'corridor',
];

const VERBAL_MODALITY_TERMS: readonly string[] = [
  'had a conversation',
  'conversation with',
  'speak with',
  'speak to',
  'spoke with',
  'spoke to',
  'talk with',
  'talk to',
  'talked with',
  'talked to',
  'phone call',
  'called',
];

const VISUAL_MODALITY_TERMS: readonly string[] = [
  'passed by',
  'spotted',
  'glimpsed',
  'observed',
  'noticed',
  'seen',
  'saw',
  'see',
];

const DIRECT_MEETING_TERMS: readonly string[] = [
  'face to face',
  'face-to-face',
  'sat down with',
  'in person',
  'met with',
  'meet with',
  'ever met',
  'met him',
  'met her',
  'met them',
  'meeting',
  'meet',
  'met',
];

const INDIRECT_AWARENESS_TERMS: readonly string[] = [
  'know of',
  'knew of',
  'heard about',
  'aware of',
  'read about',
  'copied on',
  "cc'd",
];

const AWARENESS_DENIAL_TERMS: readonly string[] = [
  ...INDIRECT_AWARENESS_TERMS,
  'heard of',
  'know who',
  'knew who',
  'never heard',
];

/**
 * Whether an answer already speaks to the broader of two question scopes, so
 * an absolute answer covers a broader later question too. Asked "had you met
 * him?", "I'd never heard of him" also denies knowing of him; asked about "the
 * warehouse", "I don't even know where that is" says nothing about the area.
 */
/** questionScopeMatch at or above this means the two questions asked about the same thing. */
export const SAME_QUESTION_THRESHOLD = 0.75;

export function answerCoversBroaderScope(
  answer: string,
  kind: ScopeAlignmentAnalysis['scopeShiftKind'],
): boolean {
  const text = answer.toLowerCase();
  const mentions = (terms: readonly string[]) =>
    terms.some((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text));
  if (kind === 'modality') return mentions(AWARENESS_DENIAL_TERMS);
  if (kind === 'location') return mentions(GENERAL_LOCATION_TERMS);
  return false;
}

const OFFICIAL_ROLE_TERMS: readonly string[] = [
  'department chair',
  'chief executive',
  'official capacity',
  'professional capacity',
  'corporate capacity',
  'in my role as',
  'on behalf of',
  'hospital policy',
  'board member',
  'as director',
  'chairman',
  'chair',
  'ceo',
  'officially',
  'official',
  'director',
  'executive',
  'corporate',
  'supervisor',
  'manager',
];

const PERSONAL_ROLE_TERMS: readonly string[] = [
  'private consultations',
  'private practice',
  'private clinic',
  'personal capacity',
  'individual capacity',
  'on my own',
  'as a friend',
  'off-duty',
  'privately',
  'private',
  'personally',
  'personal',
  'individually',
  'individual',
  'informally',
  'informal',
];

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function normalizeApostrophes(text: string): string {
  return text.replace(/[’‘`]/g, "'");
}

function stemWord(word: string): string {
  const lower = word.toLowerCase();
  const irregular = IRREGULAR_STEMS[lower];
  if (irregular !== undefined) {
    return irregular;
  }
  if (lower.length >= 6 && lower.endsWith('ies')) {
    return `${lower.slice(0, -3)}y`;
  }
  if (lower.length >= 6 && lower.endsWith('ing')) {
    return lower.slice(0, -3);
  }
  if (lower.length >= 5 && lower.endsWith('ed')) {
    return lower.slice(0, -2);
  }
  if (
    lower.length >= 4 &&
    lower.endsWith('s') &&
    !lower.endsWith('ss') &&
    !lower.endsWith('us') &&
    !lower.endsWith('is')
  ) {
    return lower.slice(0, -1);
  }
  return lower;
}

function extractSalientTerms(text: string): ExtractedTerms {
  const normalized = normalizeApostrophes(text);
  const stems = new Map<string, string>();
  const properNouns = new Map<string, string>();

  // 1. Extract capitalized proper-noun spans (e.g., "Daniel Cho", "Hargrove Street", "Tom")
  const properRegex = /\b([A-Z][a-zA-Z0-9.'-]*(?:\s+[A-Z][a-zA-Z0-9.'-]*)*)\b/g;
  let m: RegExpExecArray | null = properRegex.exec(normalized);
  while (m !== null) {
    const rawSpan = m[1].replace(/[.,]+$/, '');
    const words = rawSpan.split(/\s+/).filter((w) => w.length > 0);
    const filteredWords = words.filter(
      (w) => !NON_PROPER_CAPITALIZED.has(w.toLowerCase().replace(/\./g, '')),
    );

    if (filteredWords.length > 0) {
      const fullPhrase = filteredWords.join(' ');
      if (fullPhrase.length >= 2) {
        properNouns.set(fullPhrase.toLowerCase(), fullPhrase);
      }
      for (const word of filteredWords) {
        const cleanWord = word.replace(/[^a-zA-Z0-9]/g, '');
        if (cleanWord.length >= 2 && !NON_PROPER_CAPITALIZED.has(cleanWord.toLowerCase())) {
          properNouns.set(cleanWord.toLowerCase(), cleanWord);
        }
      }
    }
    m = properRegex.exec(normalized);
  }

  // 2. Extract stopword-filtered salient tokens
  const tokenRegex = /[a-zA-Z][a-zA-Z0-9'-]{1,}/g;
  m = tokenRegex.exec(normalized);
  while (m !== null) {
    const raw = m[0].replace(/^['-]+|['-]+$/g, '');
    const lower = raw.toLowerCase().replace(/'s$/, '');
    if (lower.length >= 3 && !STOPWORDS.has(lower)) {
      const stemmed = stemWord(lower);
      if (stemmed.length >= 3 && !STOPWORDS.has(stemmed)) {
        if (!stems.has(stemmed)) {
          stems.set(stemmed, lower);
        }
      }
    }
    m = tokenRegex.exec(normalized);
  }

  return { stems, properNouns };
}

function computeSetOverlapBlend(set1: ReadonlySet<string>, set2: ReadonlySet<string>): number {
  if (set1.size === 0 || set2.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const item of set1) {
    if (set2.has(item)) {
      intersection += 1;
    }
  }

  if (intersection === 0) {
    return 0;
  }

  const union = set1.size + set2.size - intersection;
  const minSize = Math.min(set1.size, set2.size);
  const szymkiewiczSimpson = intersection / minSize;
  const jaccard = intersection / union;

  return 0.55 * szymkiewiczSimpson + 0.45 * jaccard;
}

function findMatchedPhrases(text: string, phrases: readonly string[]): string[] {
  const normalized = normalizeApostrophes(text);
  const matched: string[] = [];

  for (const phrase of phrases) {
    const escaped = phrase
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s+');
    const regex = new RegExp(`(?<![a-zA-Z0-9_])${escaped}(?![a-zA-Z0-9_])`, 'i');
    if (regex.test(normalized)) {
      matched.push(phrase);
    }
  }

  return matched;
}

function detectScopeShift(text1: string, text2: string): ScopeShiftCheckResult {
  // 1. Role / Capacity Shift (Official/Institutional vs Personal/Private)
  const t1Official = findMatchedPhrases(text1, OFFICIAL_ROLE_TERMS);
  const t1Personal = findMatchedPhrases(text1, PERSONAL_ROLE_TERMS);
  const t2Official = findMatchedPhrases(text2, OFFICIAL_ROLE_TERMS);
  const t2Personal = findMatchedPhrases(text2, PERSONAL_ROLE_TERMS);

  if (t1Official.length > 0 && t1Personal.length === 0 && t2Personal.length > 0 && t2Official.length === 0) {
    return {
      detected: true,
      kind: 'role',
      laterNarrower: null,
      detail: `one question was about an official role ('${t1Official[0]}'), the other about personal dealings ('${t2Personal[0]}')`,
    };
  }
  if (t2Official.length > 0 && t2Personal.length === 0 && t1Personal.length > 0 && t1Official.length === 0) {
    return {
      detected: true,
      kind: 'role',
      laterNarrower: null,
      detail: `one question was about personal dealings ('${t1Personal[0]}'), the other about an official role ('${t2Official[0]}')`,
    };
  }

  // 2. Specific -> General Location Scope Shift
  const t1Specific = findMatchedPhrases(text1, SPECIFIC_LOCATION_TERMS);
  const t1General = findMatchedPhrases(text1, GENERAL_LOCATION_TERMS);
  const t2Specific = findMatchedPhrases(text2, SPECIFIC_LOCATION_TERMS);
  const t2General = findMatchedPhrases(text2, GENERAL_LOCATION_TERMS);

  if (t1Specific.length > 0 && t2General.length > 0 && !t2Specific.some((s) => t1Specific.includes(s))) {
    return {
      detected: true,
      kind: 'location',
      laterNarrower: false,
      detail: `one question named a specific place ('${t1Specific[0]}'), the other a general area ('${t2General[0]}')`,
    };
  }
  if (t2Specific.length > 0 && t1General.length > 0 && !t1Specific.some((s) => t2Specific.includes(s))) {
    return {
      detected: true,
      kind: 'location',
      laterNarrower: true,
      detail: `one question was about a general area ('${t1General[0]}'), the other a specific place ('${t2Specific[0]}')`,
    };
  }

  // 3. Modality Scope Shift (Verbal vs Visual, or Direct Meeting vs Indirect Awareness)
  const t1Verbal = findMatchedPhrases(text1, VERBAL_MODALITY_TERMS);
  const t1Visual = findMatchedPhrases(text1, VISUAL_MODALITY_TERMS);
  const t2Verbal = findMatchedPhrases(text2, VERBAL_MODALITY_TERMS);
  const t2Visual = findMatchedPhrases(text2, VISUAL_MODALITY_TERMS);

  if (t1Verbal.length > 0 && t1Visual.length === 0 && t2Visual.length > 0 && t2Verbal.length === 0) {
    return {
      detected: true,
      kind: 'modality',
      laterNarrower: null,
      detail: `one question was about being told ('${t1Verbal[0]}'), the other about seeing ('${t2Visual[0]}')`,
    };
  }
  if (t2Verbal.length > 0 && t2Visual.length === 0 && t1Visual.length > 0 && t1Verbal.length === 0) {
    return {
      detected: true,
      kind: 'modality',
      laterNarrower: null,
      detail: `one question was about seeing ('${t1Visual[0]}'), the other about being told ('${t2Verbal[0]}')`,
    };
  }

  const t1DirectMeet = findMatchedPhrases(text1, DIRECT_MEETING_TERMS);
  const t1Indirect = findMatchedPhrases(text1, INDIRECT_AWARENESS_TERMS);
  const t2DirectMeet = findMatchedPhrases(text2, DIRECT_MEETING_TERMS);
  const t2Indirect = findMatchedPhrases(text2, INDIRECT_AWARENESS_TERMS);

  if (
    t1DirectMeet.length > 0 &&
    t1Indirect.length === 0 &&
    t2Indirect.length > 0 &&
    t2DirectMeet.length === 0
  ) {
    return {
      detected: true,
      kind: 'modality',
      laterNarrower: false,
      detail: `one question was about meeting in person ('${t1DirectMeet[0]}'), the other about indirect contact ('${t2Indirect[0]}')`,
    };
  }
  if (
    t2DirectMeet.length > 0 &&
    t2Indirect.length === 0 &&
    t1Indirect.length > 0 &&
    t1DirectMeet.length === 0
  ) {
    return {
      detected: true,
      kind: 'modality',
      laterNarrower: true,
      detail: `one question was about indirect contact ('${t1Indirect[0]}'), the other about meeting in person ('${t2DirectMeet[0]}')`,
    };
  }

  return { detected: false, detail: null };
}

/**
 * Evaluates entity/topic overlap and detects legal question-scope shifts
 * (Specific->General, Modality, Role/Capacity) between two deposition exchanges.
 */
export function analyzeScopeAlignment(
  q1: string | null,
  a1: string,
  q2: string | null,
  a2: string,
  subjectEntity?: string,
): ScopeAlignmentAnalysis {
  const combined1 = `${q1 ?? ''} ${a1 ?? ''}`.trim();
  const combined2 = `${q2 ?? ''} ${a2 ?? ''}`.trim();

  const terms1 = extractSalientTerms(combined1);
  const terms2 = extractSalientTerms(combined2);

  // Shared proper nouns (prefer multi-word phrases over redundant sub-tokens)
  const sharedProperRaw: string[] = [];
  for (const [key, display] of terms1.properNouns) {
    if (terms2.properNouns.has(key)) {
      sharedProperRaw.push(display);
    }
  }
  sharedProperRaw.sort((a, b) => b.length - a.length);
  const sharedProper: string[] = [];
  for (const prop of sharedProperRaw) {
    const lowerProp = prop.toLowerCase();
    const subsumed = sharedProper.some((existing) =>
      existing.toLowerCase().split(/\s+/).includes(lowerProp),
    );
    if (!subsumed) {
      sharedProper.push(prop);
    }
  }

  // Check explicit subjectEntity anchoring across both sides
  let subjectEntityMatchedBoth = false;
  if (subjectEntity && subjectEntity.trim().length > 0) {
    const subjectTerms = extractSalientTerms(subjectEntity);
    const subjectStems = Array.from(subjectTerms.stems.keys());
    const in1 =
      combined1.toLowerCase().includes(subjectEntity.trim().toLowerCase()) ||
      subjectStems.some((st) => terms1.stems.has(st));
    const in2 =
      combined2.toLowerCase().includes(subjectEntity.trim().toLowerCase()) ||
      subjectStems.some((st) => terms2.stems.has(st));

    if (in1 && in2) {
      subjectEntityMatchedBoth = true;
      const trimmedEntity = subjectEntity.trim();
      if (!sharedProper.some((p) => p.toLowerCase() === trimmedEntity.toLowerCase())) {
        sharedProper.unshift(trimmedEntity);
      }
    }
  }

  // Shared salient content terms
  const sharedStems: string[] = [];
  for (const [stem, display] of terms1.stems) {
    if (terms2.stems.has(stem)) {
      sharedStems.push(display);
    }
  }

  const sharedEntities: string[] = [...sharedProper];
  for (const term of sharedStems) {
    const lowerTerm = term.toLowerCase();
    const alreadyCovered = sharedEntities.some((existing) =>
      existing.toLowerCase().split(/\s+/).includes(lowerTerm),
    );
    if (!alreadyCovered) {
      sharedEntities.push(term);
    }
  }

  const baseOverlap = computeSetOverlapBlend(
    new Set(terms1.stems.keys()),
    new Set(terms2.stems.keys()),
  );

  const properMatchCount = sharedProper.length;
  const properBoost =
    properMatchCount >= 2 ? 0.2 : properMatchCount === 1 || subjectEntityMatchedBoth ? 0.15 : 0;

  const entityTopicOverlap = round3(Math.min(1.0, Math.max(0.0, baseOverlap + properBoost)));

  // Detect question/exchange scope shifts
  const shiftResult = detectScopeShift(combined1, combined2);

  // Compute questionScopeMatch
  let questionScopeMatch: number;
  const hasQ1 = q1 !== null && q1.trim().length > 0;
  const hasQ2 = q2 !== null && q2.trim().length > 0;

  if (hasQ1 && hasQ2) {
    const q1Terms = extractSalientTerms(q1);
    const q2Terms = extractSalientTerms(q2);
    const qOverlap = computeSetOverlapBlend(
      new Set(q1Terms.stems.keys()),
      new Set(q2Terms.stems.keys()),
    );
    const qSharedProper = Array.from(q1Terms.properNouns.keys()).some((k) =>
      q2Terms.properNouns.has(k),
    );
    const boostedQOverlap = Math.min(1.0, qOverlap + (qSharedProper ? 0.15 : 0));

    if (shiftResult.detected) {
      questionScopeMatch = Math.max(0.15, Math.min(0.45, 0.25 + 0.3 * boostedQOverlap));
    } else if (boostedQOverlap === 0 && entityTopicOverlap === 0) {
      questionScopeMatch = 0.2;
    } else {
      questionScopeMatch = Math.min(1.0, 0.5 + 0.5 * boostedQOverlap);
    }
  } else if (shiftResult.detected) {
    questionScopeMatch = 0.35;
  } else {
    questionScopeMatch = Math.max(0.45, Math.min(0.85, 0.45 + 0.4 * entityTopicOverlap));
  }

  questionScopeMatch = round3(Math.min(1.0, Math.max(0.0, questionScopeMatch)));
  const scopeScore = round3(
    Math.min(1.0, Math.max(0.0, 0.6 * entityTopicOverlap + 0.4 * questionScopeMatch)),
  );

  return {
    sharedEntities: sharedEntities.slice(0, 12),
    entityTopicOverlap,
    scopeShiftDetected: shiftResult.detected,
    scopeShiftDetail: shiftResult.detail,
    scopeShiftKind: shiftResult.kind ?? null,
    laterQuestionNarrower: shiftResult.laterNarrower ?? null,
    questionScopeMatch,
    scopeScore,
  };
}
