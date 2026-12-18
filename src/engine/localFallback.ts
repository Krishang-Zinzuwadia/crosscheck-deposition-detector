import { analyzeHedging } from './hedging';
import { formatCitation } from './parser';
import { analyzePolarity } from './polarity';
import { analyzeScopeAlignment } from './scopeAlignment';
import { compareTemporalNumeric } from './temporalNumeric';
import {
  LlmCandidateSchema,
  type ContradictionMechanism,
  type ContradictionType,
  type IntervalComparisonResult,
  type LlmCandidate,
  type ParsedTranscript,
  type PolarityLabel,
  type TranscriptTurn,
} from './types';

// ============================================================================
// OFFLINE CANDIDATE FINDER (used when no API key is available)
// ============================================================================
//
// A language model normally proposes the candidate contradictions. Without one,
// this file proposes them with plain rules. Every candidate still goes through
// the same checks afterwards (quote grounding, hedging, polarity, figures,
// scope, adjudicator, confidence), so this file only has to do two things well:
//
//   1. Pick the right two clauses. Quotes are exact substrings of witness
//      answers (never questions, objections or headers), cut down to the
//      clause that carries the claim, so grounding can verify them.
//   2. Be conservative. Each rule below fires only on a narrow, recognisable
//      pattern and says why it is safe. Precision matters more than recall:
//      a missed contradiction costs less than a false one shown to a lawyer.
//
// How it works:
//   - Split every answer into clauses and describe each clause with a few
//     features (what it denies, what absolute claim it makes, where the
//     witness moved, what figure it gives, ...).
//   - Run small detectors over clause pairs from the two depositions. Each
//     detector looks for one pattern: a denied act later affirmed, an
//     "all afternoon" claim with a later exception, a different person doing
//     the same act, two ways of making the same trip, figures that differ, ...
//   - Keep the strongest finding per clause and per question pair, then write
//     the candidate in plain English. No confidence values anywhere.

// ============================================================================
// 1. WORDS: tokens, stems and small vocabularies
// ============================================================================

interface Token {
  text: string;
  lower: string;
  stem: string;
  start: number;
  end: number;
}

/** Grammar words that never show two answers are about the same thing. */
const FUNCTION_WORDS = new Set(
  (
    'a an the and or but nor so yet if then than that this these those there here ' +
    'of to in on at by for with from into onto over under about around after before during until since ' +
    'through across along up down out off again once ever never not no yes yeah well okay ok um uh oh ' +
    'just really actually basically very too also only even still all any some every each both either ' +
    'neither other another such same own what which who whom whose when where why how ' +
    'i me my mine myself we us our ours you your yours he him his she her hers it its they them their ' +
    "theirs i'm i've i'd i'll we're we've he's she's it's that's there's they're let's " +
    'be am is are was were been being have has had having do does did doing done will would shall ' +
    'should can could may might must sir maam ma\'am mr ms mrs dr anyone anybody anything someone ' +
    'somebody something everyone everything nobody nothing none maybe perhaps probably approximately ' +
    'roughly like as because while though although whether'
  ).split(/\s+/),
);

/** Common verbs and filler nouns: real words, but too common to link two answers. */
const GENERIC_SURFACE = (
  'go went gone get got say said tell told think thought know knew mean meant see saw seen come came ' +
  'make made take took want look let put give use try need seem feel happen recall remember recollect ' +
  'guess believe testify testified deposition question answer correct right sure thing things way lot ' +
  'part kind sort today earlier later whole entire start started point back last next first'
).split(/\s+/);

/** Time-of-day, calendar and number words. Handled as time anchors, not as topic words. */
const TIME_WORDS = new Set(
  (
    'morning afternoon evening night tonight overnight noon midnight midday lunch lunchtime day days ' +
    'week weeks month months year years hour hours minute minutes am pm oclock time ' +
    'january february march april may june july august september october november december ' +
    'jan feb mar apr jun jul aug sep sept oct nov dec ' +
    'monday tuesday wednesday thursday friday saturday sunday ' +
    'zero one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty ' +
    'fifty sixty hundred thousand million dozen half quarter several few couple'
  ).split(/\s+/),
);

const MONTHS: Record<string, string> = {
  jan: 'jan', january: 'jan', feb: 'feb', february: 'feb', mar: 'mar', march: 'mar', apr: 'apr',
  april: 'apr', may: 'may', jun: 'jun', june: 'jun', jul: 'jul', july: 'jul', aug: 'aug',
  august: 'aug', sep: 'sep', sept: 'sep', september: 'sep', oct: 'oct', october: 'oct',
  nov: 'nov', november: 'nov', dec: 'dec', december: 'dec',
};

const IRREGULAR_STEMS: Record<string, string> = {
  went: 'go', gone: 'go', goes: 'go', left: 'leave', knew: 'know', known: 'know', met: 'meet',
  spoke: 'speak', spoken: 'speak', told: 'tell', drove: 'drive', driven: 'drive', took: 'take',
  taken: 'take', saw: 'see', seen: 'see', heard: 'hear', paid: 'pay', sent: 'send', got: 'get',
  gotten: 'get', came: 'come', ran: 'run', flew: 'fly', flown: 'fly', bought: 'buy', brought: 'bring',
  thought: 'think', did: 'do', done: 'do', had: 'have', has: 'have', made: 'make', wrote: 'write',
  written: 'write', gave: 'give', given: 'give', sat: 'sit', kept: 'keep', found: 'find', held: 'hold',
  felt: 'feel', slept: 'sleep', asleep: 'sleep', woke: 'wake', woken: 'wake', rode: 'ride',
  ridden: 'ride', ate: 'eat', was: 'be', were: 'be', been: 'be', is: 'be', are: 'be', am: 'be',
  signature: 'sign', signatures: 'sign', approval: 'approve', payment: 'pay', payments: 'pay',
  bedtime: 'bed', arrival: 'arrive', departure: 'depart', lost: 'lose', stood: 'stand', sold: 'sell',
  spent: 'spend', caught: 'catch', began: 'begin', begun: 'begin', threw: 'throw', thrown: 'throw',
};

/** Past-tense forms that read as verbs (used to tell "I signed" from "the signature"). */
const IRREGULAR_PAST = new Set(Object.keys(IRREGULAR_STEMS).filter((w) => !/^(?:signatures?|approval|payments?|bedtime|arrival|departure|asleep|is|are|am|has|goes)$/.test(w)));

/**
 * Words that name the same act, grouped under one key, so "never authorized"
 * meets "approved", "spoke with" meets "phone calls", and so on.
 */
const CONCEPTS: Record<string, string> = {
  sign: 'sign', execut: 'sign', cosign: 'sign',
  authoriz: 'authorize', approv: 'authorize',
  speak: 'contact', talk: 'contact', call: 'contact', phon: 'contact', email: 'contact',
  text: 'contact', contact: 'contact', communicat: 'contact', messag: 'contact',
  correspond: 'contact', chat: 'contact',
  know: 'know', hear: 'know', familiar: 'know', awar: 'know', recogniz: 'know',
  pay: 'pay', wir: 'pay', transfer: 'pay', reimburs: 'pay', invoic: 'pay', fee: 'pay', charg: 'pay',
  sleep: 'sleep', bed: 'sleep', wak: 'wake',
  surgery: 'procedure', procedur: 'procedure', operat: 'procedure',
  arriv: 'arrive', reach: 'arrive',
  leav: 'leave', depart: 'leave',
};

function normalizeQuotes(text: string): string {
  // Same length as the input, so character offsets stay valid.
  return text.replace(/[‘’‛`´]/g, "'");
}

function undouble(word: string): string {
  return /([bdgmnprt])\1$/.test(word) ? word.slice(0, -1) : word;
}

/** A small, predictable stemmer: "signed" / "signing" / "signs" -> "sign". */
function stem(raw: string): string {
  let w = raw.toLowerCase().replace(/'s$/, '').replace(/'/g, '');
  const irregular = IRREGULAR_STEMS[w];
  if (irregular !== undefined) {
    w = irregular;
  } else if (w.length > 4 && w.endsWith('ies')) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.length > 5 && w.endsWith('ing')) {
    w = undouble(w.slice(0, -3));
  } else if (w.length > 4 && w.endsWith('ied')) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.length > 4 && w.endsWith('ed')) {
    w = undouble(w.slice(0, -2));
  } else if (w.length > 4 && /(?:ch|sh|x|ss|z)es$/.test(w)) {
    w = w.slice(0, -2);
  } else if (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) {
    w = w.slice(0, -1);
  }
  if (w.length > 7 && w.endsWith('ization')) w = w.slice(0, -5);
  else if (w.length > 7 && w.endsWith('ication')) w = w.slice(0, -3);
  else if (w.length > 6 && w.endsWith('ation')) w = w.slice(0, -3);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

const GENERIC_STEMS = new Set(GENERIC_SURFACE.map(stem));

function conceptOf(stemmed: string): string {
  return CONCEPTS[stemmed] ?? stemmed;
}

const WORD_RE = /[A-Za-z]+(?:'[A-Za-z]+)*|\$?\d[\d,]*(?:\.\d+)?%?(?:st|nd|rd|th)?/g;

function tokenize(text: string): Token[] {
  const normalized = normalizeQuotes(text);
  const tokens: Token[] = [];
  for (const m of normalized.matchAll(WORD_RE)) {
    const start = m.index ?? 0;
    tokens.push({
      text: m[0],
      lower: m[0].toLowerCase(),
      stem: stem(m[0]),
      start,
      end: start + m[0].length,
    });
  }
  return tokens;
}

/** True for words that carry topic: not grammar, not generic, not time/number words. */
function isContentToken(token: Token): boolean {
  if (!/^[a-z]/.test(token.lower) || token.lower.length < 3) return false;
  if (FUNCTION_WORDS.has(token.lower) || TIME_WORDS.has(token.lower)) return false;
  return !GENERIC_STEMS.has(token.stem) && !TIME_WORDS.has(token.stem);
}

function contentConcepts(tokens: readonly Token[]): Set<string> {
  const out = new Set<string>();
  for (const t of tokens) {
    if (isContentToken(t)) out.add(conceptOf(t.stem));
  }
  return out;
}

const HONORIFICS = new Set(['mr', 'ms', 'mrs', 'dr', 'miss', 'officer', 'detective', 'judge']);

/**
 * Named things: runs of capitalised words such as "Elm Street", "Derek",
 * "Caymus Holdings". Months, weekdays and capitalised sentence openers
 * ("Around", "Looking") are left out.
 */
function extractEntities(text: string): Set<string> {
  const normalized = normalizeQuotes(text);
  const entities = new Set<string>();
  const re = /[A-Z][A-Za-z'-]*(?:\s+(?:[A-Z][A-Za-z'-]*|\d+[A-Za-z]*))*/g;
  for (const m of normalized.matchAll(re)) {
    const start = m.index ?? 0;
    const before = normalized.slice(0, start).trimEnd();
    const sentenceStart = before.length === 0 || /[.!?:;\u2014-]$/.test(before);
    const words = m[0]
      .split(/\s+/)
      .map((w) => w.replace(/'s$/i, '').replace(/[^A-Za-z0-9-]/g, '').toLowerCase())
      .filter(
        (w) =>
          w.length > 1 &&
          !HONORIFICS.has(w) &&
          !FUNCTION_WORDS.has(w) &&
          !TIME_WORDS.has(w) &&
          !GENERIC_STEMS.has(stem(w)) &&
          w !== 'i',
      );
    // "June 14th" leaves only "14th": a date, not a name. "Floor 4" keeps its word and stays.
    if (words.every((w) => /^\d/.test(w))) continue;
    // A lone capitalised word at the start of a sentence is usually just an opener.
    if (sentenceStart && words.length === 1 && /(?:ing|ed|ly)$/.test(words[0])) continue;
    entities.add(words.join(' '));
  }
  return entities;
}

function sharedEntities(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
  const shared: string[] = [];
  for (const x of a) {
    for (const y of b) {
      // "victor alvarez" matches "victor alvarez"; "mercer" matches "ms mercer" after honorifics are dropped.
      const xs = x.split(' ');
      const ys = y.split(' ');
      const subset = xs.every((w) => ys.includes(w)) || ys.every((w) => xs.includes(w));
      if (subset) shared.push(x.length >= y.length ? x : y);
    }
  }
  return Array.from(new Set(shared));
}

function intersect<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): T[] {
  const out: T[] = [];
  for (const x of a) if (b.has(x)) out.push(x);
  return out;
}

/** Overlap of two sets, 0..1 (blend of overlap-over-smaller and Jaccard). */
function overlapScore(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const shared = intersect(a, b).length;
  if (shared === 0) return 0;
  return 0.55 * (shared / Math.min(a.size, b.size)) + 0.45 * (shared / (a.size + b.size - shared));
}

// ============================================================================
// 2. TIME ANCHORS: dates and parts of the day
// ============================================================================

interface Anchors {
  dates: Set<string>; // "apr-4", "weekday:monday"
  parts: Set<string>; // "morning" | "afternoon" | "evening" | "day"
}

const PART_OF_DAY: Record<string, string> = {
  morning: 'morning', breakfast: 'morning',
  afternoon: 'afternoon', lunch: 'afternoon', lunchtime: 'afternoon',
  evening: 'evening', night: 'evening', tonight: 'evening', overnight: 'evening', dinner: 'evening',
  day: 'day',
};

function extractAnchors(text: string): Anchors {
  const lower = normalizeQuotes(text).toLowerCase();
  const dates = new Set<string>();
  const monthDay = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/g;
  for (const m of lower.matchAll(monthDay)) dates.add(`${MONTHS[m[1]] ?? m[1]}-${Number(m[2])}`);
  const dayOfMonth = /\b(\d{1,2})(?:st|nd|rd|th)?\s+of\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/g;
  for (const m of lower.matchAll(dayOfMonth)) dates.add(`${MONTHS[m[2]] ?? m[2]}-${Number(m[1])}`);
  for (const m of lower.matchAll(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g)) {
    dates.add(`weekday:${m[1]}`);
  }
  const parts = new Set<string>();
  for (const m of lower.matchAll(/\b(morning|breakfast|afternoon|lunch(?:time)?|evening|night|tonight|overnight|dinner|day)\b/g)) {
    parts.add(PART_OF_DAY[m[1]] ?? m[1]);
  }
  return { dates, parts };
}

function partsCompatible(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size === 0 || b.size === 0) return true;
  for (const x of a) {
    for (const y of b) {
      if (x === y) return true;
      const pair = [x, y].sort().join('+');
      if (pair === 'afternoon+day' || pair === 'day+morning') return true;
    }
  }
  return false;
}

// ============================================================================
// 3. CLAUSES: splitting answers into exact-substring clauses
// ============================================================================

interface Span {
  start: number;
  end: number;
}

/** Splits an answer into sentences, without breaking on "Mr.", "St.", "a.m." or "No. 5". */
function splitSentences(text: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  // A closing quote or bracket may follow the full stop: 'air-dried." I never signed ...'
  const boundary = /[.!?;]+["'”’)]*(?=\s|$)|\s[\u2014–]\s|\s--\s/g;
  for (const m of text.matchAll(boundary)) {
    const at = m.index ?? 0;
    if (m[0].startsWith('.')) {
      const before = text.slice(Math.max(0, at - 5), at);
      const after = text.slice(at + m[0].length).trimStart();
      if (/(?:^|[\s(])(?:Mr|Ms|Mrs|Dr|St|Jr|Sr|Inc|Co|Ltd|vs|Mt|Ave|Blvd|Rd|[ap]\.m)$/i.test(before)) continue;
      if (/(?:^|\s)No$/i.test(before) && /^\d/.test(after)) continue;
    }
    spans.push({ start, end: at });
    start = at + m[0].length;
  }
  spans.push({ start, end: text.length });
  return spans;
}

/**
 * Inside a sentence, a new clause starts at a linking word ("because",
 * "but", ", since", ", then", ", which", ", according to") or at a comma
 * followed by a new subject (", I ..."). "No, I was alone" becomes
 * "No" + "I was alone"; "I did, since Derek had gone home" becomes "I did" +
 * "since Derek had gone home". "since"/"so" only split after a comma, because
 * "I haven't seen him since March" must stay whole.
 */
const CLAUSE_BREAK_RE =
  /,\s+(?=(?:but|though|although|because|since|so|then|and\s+then|which|while|whereas|except|unless|according\s+to|plus)\b)|,\s+(?=(?:I|I'm|I've|I'd|I'll|we|he|she|they|it|there)\b)|\s+(?=(?:but|because|although|whereas)\s)/gi;
/** A trailing hedge stays with its claim: "I was home all night, I think" is one clause. */
const HEDGE_TAIL_RE =
  /^(?:I\s+(?:think|believe|guess|suppose|assume)|I'm\s+(?:not\s+)?(?:sure|positive|certain)|I\s+(?:don't|do\s+not)\s+(?:know|remember|recall)|if\s+I\s+(?:recall|remember)(?:\s+correctly)?)\s*[.!?]*\s*$/i;

function splitClauses(text: string, sentence: Span): Span[] {
  const piece = text.slice(sentence.start, sentence.end);
  const spans: Span[] = [];
  let start = 0;
  for (const m of normalizeQuotes(piece).matchAll(CLAUSE_BREAK_RE)) {
    const at = m.index ?? 0;
    if (HEDGE_TAIL_RE.test(piece.slice(at + m[0].length))) continue;
    spans.push({ start: sentence.start + start, end: sentence.start + at });
    start = at + m[0].length;
  }
  spans.push({ start: sentence.start + start, end: sentence.end });
  return spans;
}

/** Trims whitespace and edge punctuation so the clause starts and ends on a word. */
function trimSpan(text: string, span: Span): Span | null {
  let { start, end } = span;
  while (start < end && /[\s,;:"'(\[“‘\u2014\u2013-]/.test(text[start])) start += 1;
  while (end > start && /[\s,.;:!?"')\]”’\u2014\u2013-]/.test(text[end - 1])) end -= 1;
  // Keep a closing quote or "%"-style character only if it belongs to a word; a trailing "$" never does.
  if (end <= start) return null;
  if (!/[A-Za-z0-9]/.test(text.slice(start, end))) return null;
  return { start, end };
}

// ============================================================================
// 4. CLAUSE FEATURES
// ============================================================================

interface Denial {
  concept: string; // what is denied, e.g. "sign", "presence", "contact"
  word: string; // the denied word as written, e.g. "signed"
  objectText: string; // e.g. "a shipping manifest"
  objectConcepts: Set<string>;
  pronounObject: boolean; // "him", "it", "there"
  hedged: boolean; // "I don't think I signed it"
  memoryOnly: boolean; // "I don't remember signing it"
  limited: boolean; // "before this lawsuit", "until Monday"
}

interface Presence {
  objectText: string;
  objectConcepts: Set<string>;
  negated: boolean;
}

interface AbsoluteClaim {
  kind: 'STAYED' | 'NEVER_LEFT' | 'STRAIGHT';
  period: string | null; // "afternoon", "night", ...
  placeText: string;
  placeConcepts: Set<string>;
}

interface Movement {
  phrase: string; // "walked over to"
  departure: boolean; // clearly leaves ("left", "stepped out", "flew")
  destinationText: string;
  destinationConcepts: Set<string>;
  modal: boolean; // "might have stepped out"
  onTheWay: boolean; // "on the way home I stopped at ..."
}

interface Clause {
  id: string;
  side: 1 | 2;
  transcript: ParsedTranscript;
  turn: TranscriptTurn;
  index: number;
  start: number; // offset inside turn.answer
  end: number;
  text: string;
  tokens: Token[];
  concepts: Set<string>;
  entities: Set<string>;
  subject: string | null;
  polarity: PolarityLabel;
  hedged: boolean;
  isMeta: boolean;
  denials: Denial[];
  presences: Presence[];
  absolute: AbsoluteClaim | null;
  movement: Movement | null;
  transport: string | null;
  transportDestination: string | null;
  transportDestinationText: string | null;
  alone: boolean;
  companion: string | null;
  hasFigure: boolean;
  sleepOnset: boolean;
  awakeLate: boolean;
  yesNo: 'YES' | 'NO' | null;
  habitual: boolean;
  parts: Set<string>; // parts of the day named in the clause itself ("afternoon")
}

const SUBJECT_PRONOUNS: Record<string, string> = {
  i: 'witness', "i'm": 'witness', "i've": 'witness', "i'd": 'witness', "i'll": 'witness',
  we: 'we', "we're": 'we', "we've": 'we', "we'd": 'we',
  he: 'he', "he's": 'he', "he'd": 'he', she: 'she', "she's": 'she', "she'd": 'she',
  they: 'they', "they're": 'they', "they'd": 'they', you: 'you',
};

/** Who the clause is about: "I" -> witness, "Derek locked up" -> derek, unknown -> null. */
function findSubject(tokens: readonly Token[]): string | null {
  for (let i = 0; i < Math.min(tokens.length, 8); i += 1) {
    const t = tokens[i];
    const pronoun = SUBJECT_PRONOUNS[normalizeQuotes(t.lower)];
    if (pronoun) return pronoun;
    if (/^(?:nobody|no one|none|nothing|everyone|everybody|someone|somebody)$/.test(t.lower)) return t.lower;
    const isName =
      /^[A-Z][a-z]+$/.test(t.text) &&
      !FUNCTION_WORDS.has(t.lower) &&
      !TIME_WORDS.has(t.lower) &&
      !GENERIC_STEMS.has(t.stem) &&
      !HONORIFICS.has(t.lower);
    const next = tokens[i + 1];
    if (isName && next && /^[a-z]/.test(next.text)) return t.lower;
    // "Dustin's lived with us" ("Dustin has lived"), but not "Dustin's car".
    const possessive = /^([A-Z][a-z]+)'s$/.exec(normalizeQuotes(t.text));
    if (possessive && next && (IRREGULAR_PAST.has(next.lower) || /ed$/.test(next.lower)) && !HONORIFICS.has(possessive[1].toLowerCase())) {
      return possessive[1].toLowerCase();
    }
  }
  return null;
}

const NEGATOR_RE = /^(?:never|not|without|n't|nor)$|n't$/;
const NEG_SKIP = new Set(['ever', 'even', 'once', 'actually', 'really', 'personally', 'directly', 'have', 'has', 'had', 'again', 'yet', 'at', 'all', 'once', 'i', 'we', 'he', 'she', 'they', "i'd", "i've", 'that', 'if', 'whether', 'be', 'been']);
const COPULAS = new Set(['be', 'been', 'was', 'were', 'is', 'are', 'am']);
const PRONOUN_OBJECTS = new Set(['him', 'her', 'them', 'it', 'that', 'there', 'this', 'those', 'these', 'anyone', 'anything', 'any']);
const NOUN_DENIALS: Record<string, string> = {
  contact: 'contact', communication: 'contact', idea: 'know', knowledge: 'know', involvement: 'involve',
  part: 'involve', role: 'involve', access: 'access', relationship: 'relationship', dealings: 'contact',
  plan: 'plan', plans: 'plan', intention: 'intend', intentions: 'intend',
};
const OBJECT_STOPPERS = new Set(['to', 'for', 'because', 'before', 'after', 'since', 'until', 'when', 'while', 'and', 'but', 'that', 'which', 'with', 'at', 'on', 'in', 'from', 'of', 'during', 'around', 'like', 'or', 'so', 'then', 'by', 'near', 'next', 'behind', 'across']);
const LEADING_PARTICLES = new Set(['off', 'on', 'up', 'out', 'of', 'to', 'at', 'in', 'into', 'with', 'by', 'about', 'over', 'through', 'onto', 'for']);
const LIMITER_RE = /\b(?:before|prior\s+to|until|till|since|after|anymore|any\s+more)\b/i;

/** "the manifest to Derek" -> "the manifest": a short object phrase starting at token i. */
function readObject(text: string, tokens: readonly Token[], from: number): { text: string; concepts: Set<string>; pronoun: boolean } {
  let i = from;
  while (i < tokens.length && LEADING_PARTICLES.has(tokens[i].lower)) i += 1;
  const picked: Token[] = [];
  for (; i < tokens.length && picked.length < 5; i += 1) {
    const t = tokens[i];
    if (picked.length > 0 && OBJECT_STOPPERS.has(t.lower)) break;
    if (picked.length > 0 && text.slice(picked[picked.length - 1].end, t.start).includes(',')) break;
    picked.push(t);
  }
  if (picked.length === 0) return { text: '', concepts: new Set(), pronoun: false };
  const phrase = text.slice(picked[0].start, picked[picked.length - 1].end);
  const concepts = contentConcepts(picked);
  for (const e of extractEntities(phrase)) concepts.add(e);
  const pronoun = concepts.size === 0 && picked.some((t) => PRONOUN_OBJECTS.has(t.lower));
  return { text: phrase, concepts, pronoun };
}

/**
 * Finds what a clause denies: "I have never signed a shipping manifest" ->
 * {sign, "a shipping manifest"}; "zero contact with Victor Alvarez" ->
 * {contact, "Victor Alvarez"}. "I don't remember signing it" is recorded as
 * memory-only, and "I don't think I met him" as hedged, so neither is ever
 * treated as a flat denial. "That is not my job" (negated "to be" + noun)
 * is ignored: there is no act to compare.
 */
function findDenials(text: string, tokens: readonly Token[]): Denial[] {
  const denials: Denial[] = [];
  const limited = LIMITER_RE.test(text);
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const lower = normalizeQuotes(tok.lower);

    // "no contact", "zero contact", "no idea" (only a short list of nouns that name an act or knowledge)
    if ((lower === 'no' || lower === 'zero') && tokens[i + 1]) {
      const between = text.slice(tok.end, tokens[i + 1].start);
      const concept = NOUN_DENIALS[tokens[i + 1].lower];
      if (!between.includes(',') && concept) {
        const obj = readObject(text, tokens, i + 2);
        denials.push({ concept, word: tokens[i + 1].text, objectText: obj.text, objectConcepts: obj.concepts, pronounObject: obj.pronoun, hedged: false, memoryOnly: false, limited });
      }
      continue;
    }
    if (!NEGATOR_RE.test(lower)) continue;

    let j = i + 1;
    let hedged = false;
    let memoryOnly = false;
    // A copula with n't ("wasn't", "isn't") or "not" right after one: presence is handled elsewhere.
    // ("I am not aware" is kept: it denies knowledge.)
    const nextWord = tokens[i + 1]?.lower ?? '';
    const awareness = /^(?:aware|familiar)$/.test(nextWord);
    if (/^(?:wasn't|weren't|isn't|aren't|ain't)$/.test(lower) && !awareness) continue;
    if (lower === 'not' && i > 0 && COPULAS.has(tokens[i - 1].lower) && !awareness) continue;
    while (j < tokens.length) {
      const w = tokens[j].lower;
      if (w === 'think' || w === 'believe') { hedged = true; j += 1; continue; }
      if (w === 'remember' || w === 'recall' || w === 'recollect') { memoryOnly = true; j += 1; continue; }
      if (NEG_SKIP.has(w)) { j += 1; continue; }
      break;
    }
    const pred = tokens[j];
    if (!pred || !/^[a-z]/i.test(pred.text)) continue;
    if (COPULAS.has(pred.lower) || FUNCTION_WORDS.has(pred.lower) || PRONOUN_OBJECTS.has(pred.lower)) continue;
    const obj = readObject(text, tokens, j + 1);
    denials.push({
      concept: conceptOf(pred.stem),
      word: pred.text,
      objectText: obj.text,
      objectConcepts: obj.concepts,
      pronounObject: obj.pronoun,
      hedged,
      memoryOnly,
      limited,
    });
  }
  return denials;
}

const PRESENCE_RE = /\b(?:been|went|gone|go|going|visited|visit|stopped|stop|dropped|popped|swung|was|were|walked|drove|came|got|set\s+foot)\s+(?:(?:in|by|over|back|briefly|once|twice|ever)\s+)?(?:to|at|by|in|into|inside|over\s+to|on)\s+|\bvisited\s+/gi;

/**
 * Places the witness says they were or went: "stopped at the Elm Street
 * pharmacy", "never been to the Elm Street pharmacy" (negated).
 */
function findPresences(text: string, tokens: readonly Token[]): Presence[] {
  const out: Presence[] = [];
  const normalized = normalizeQuotes(text);
  for (const m of normalized.matchAll(PRESENCE_RE)) {
    const at = m.index ?? 0;
    const afterIdx = tokens.findIndex((t) => t.start >= at + m[0].length);
    if (afterIdx < 0) continue;
    const obj = readObject(text, tokens, afterIdx);
    if (obj.concepts.size === 0) continue;
    const before = tokens.filter((t) => t.end <= at).slice(-3);
    const negated = before.some((t) => NEGATOR_RE.test(normalizeQuotes(t.lower)));
    out.push({ objectText: obj.text, objectConcepts: obj.concepts, negated });
  }
  return out;
}

const WHOLE_PERIOD_RE =
  /\b(?:the\s+(?:entire|whole)\s+(afternoon|morning|evening|night|day|time|shift|weekend|meeting|procedure|trip)|all\s+(afternoon|morning|evening|night|day|weekend)(?:\s+long)?|(afternoon|morning|evening|night|day)\s+long|from\s+start\s+to\s+finish|continuously|nonstop)\b/i;
const STAYED_RE = /\b(?:was|were|stayed|remained|sat|worked|been)\s+(?:[a-z]+\s+){0,2}?(at|in|inside|on|home)\b/i;
const NEVER_LEFT_RE =
  /\b(?:never|didn't|did\s+not|not\s+once|haven't|hadn't)\s+(?:once\s+|even\s+|ever\s+)?(?:left|leave|stepped\s+out|step\s+out|went\s+out|go\s+out|went\s+outside)\b|\bwithout\s+(?:ever\s+|once\s+)?(?:stepping|going|walking|leaving)\b|\bstayed\s+(?:home|in|inside|put)\b/i;
const STRAIGHT_RE = /\b(?:went|drove|walked|came|headed|got)\s+(?:straight|directly|right)\s+(home|back|to\s+(?:the\s+)?[a-z]+)/i;
const QUALIFIED_RE = /\b(?:mostly|most\s+of|pretty\s+much|basically|generally|almost|nearly|for\s+the\s+most\s+part|largely|usually)\b/i;

/**
 * Absolute claims about staying put: "I was at my desk the entire afternoon",
 * "I was home all night", "I never left the building", "I went straight
 * home". A qualified claim ("mostly at my desk") is not absolute and is
 * ignored, because an exception does not contradict it.
 */
function findAbsoluteClaim(text: string, tokens: readonly Token[]): AbsoluteClaim | null {
  const normalized = normalizeQuotes(text);
  if (QUALIFIED_RE.test(normalized)) return null;
  const period = WHOLE_PERIOD_RE.exec(normalized);
  const periodWord = period ? (period[1] ?? period[2] ?? period[3] ?? null) : null;

  const stayed = STAYED_RE.exec(normalized);
  if (stayed && period) {
    const beforeStay = tokens.filter((t) => t.end <= stayed.index).slice(-2);
    if (!beforeStay.some((t) => NEGATOR_RE.test(normalizeQuotes(t.lower)))) {
      const prep = stayed[1].toLowerCase();
      let place: { text: string; concepts: Set<string> };
      if (prep === 'home') {
        place = { text: 'home', concepts: new Set(['home']) };
      } else {
        const idx = tokens.findIndex((t) => t.start >= stayed.index + stayed[0].length);
        const obj = idx >= 0 ? readObject(text, tokens, idx) : { text: '', concepts: new Set<string>() };
        place = { text: obj.text.replace(WHOLE_PERIOD_RE, '').trim(), concepts: obj.concepts };
      }
      return { kind: 'STAYED', period: periodWord, placeText: place.text, placeConcepts: place.concepts };
    }
  }

  const neverLeft = NEVER_LEFT_RE.exec(normalized);
  if (neverLeft) {
    const idx = tokens.findIndex((t) => t.start >= neverLeft.index + neverLeft[0].length);
    const obj = idx >= 0 ? readObject(text, tokens, idx) : { text: '', concepts: new Set<string>() };
    const homeLike = /\bhome\b/i.test(neverLeft[0]);
    return {
      kind: 'NEVER_LEFT',
      period: periodWord,
      placeText: homeLike ? 'home' : obj.text,
      placeConcepts: homeLike ? new Set(['home']) : obj.concepts,
    };
  }

  const straight = STRAIGHT_RE.exec(normalized);
  if (straight) {
    const dest = straight[1].replace(/^to\s+(?:the\s+)?/i, '').toLowerCase();
    return { kind: 'STRAIGHT', period: periodWord, placeText: dest, placeConcepts: new Set([conceptOf(stem(dest))]) };
  }
  return null;
}

const MOVEMENT_RE =
  /\b(?:(?:walked|went|ran|stepped|headed|drove|flew|rode|biked|hopped|popped|ducked|slipped|snuck|wandered|stopped|dropped|swung|came|got)\s+(?:(?:back|briefly|quickly|over|down|up|across|away|off|just)\s+){0,2}(?:to|into|by|at|out|outside|over\s+to|away|downstairs|upstairs)|left\b(?!\s+(?:it|them|him|her|a\s+(?:message|note|voicemail|copy)|the\s+(?:message|note|door|light|lights|keys?|car|room\s+(?:open|unlocked))\b))|took\s+(?:a|the)\s+(?:bus|train|cab|taxi|subway|walk|drive|trip)|badged\s+(?:in|into)|arrived\s+at|flew\s+(?:into|in))/gi;
const DEPARTURE_WORDS_RE = /\b(?:left|out|outside|away|flew|drove|took|rode|biked|badged)\b/i;
/** "went to bed" / "went to sleep" are not movements ("bed" is grouped under "sleep"). */
const NOT_MOVEMENT_DESTINATIONS = new Set(['sleep']);
const ROOMS = new Set(['kitchen', 'bedroom', 'bathroom', 'restroom', 'living', 'basement', 'garage', 'porch', 'backyard', 'yard', 'upstair', 'downstair', 'couch', 'bed', 'shower', 'room', 'den', 'office', 'patio', 'deck']);
const HOME_LIKE = new Set(['home', 'house', 'apartment', 'condo', 'place', 'flat']);

/**
 * A movement the witness describes: "walked over to the loading dock",
 * "stepped out", "flew into Miami", "stopped at the pharmacy". Negated
 * movements ("never walked over") and "went to bed/sleep" are not movements.
 */
function findMovement(text: string, tokens: readonly Token[]): Movement | null {
  const normalized = normalizeQuotes(text);
  for (const m of normalized.matchAll(MOVEMENT_RE)) {
    const at = m.index ?? 0;
    const prev = tokens.filter((t) => t.end <= at);
    const last = prev[prev.length - 1];
    if (last && /^(?:the|my|to|on|his|her|a)$/.test(last.lower) && /^left/i.test(m[0])) continue; // "on the left"
    if (prev.slice(-3).some((t) => NEGATOR_RE.test(normalizeQuotes(t.lower)))) continue;
    const modal = /\b(?:might|may|could)(?:\s+have|'ve)\s+$|\b(?:might|could)\s+$/i.test(normalized.slice(Math.max(0, at - 16), at));
    const idx = tokens.findIndex((t) => t.start >= at + m[0].length);
    const obj = idx >= 0 && !/\b(?:out|outside|away)$/i.test(m[0]) ? readObject(text, tokens, idx) : { text: '', concepts: new Set<string>() };
    const destStems = new Set(Array.from(obj.concepts));
    if (Array.from(destStems).some((d) => NOT_MOVEMENT_DESTINATIONS.has(d)) && !/^(?:left|flew|drove)/i.test(m[0])) continue;
    return {
      phrase: m[0].replace(/\s+/g, ' '),
      departure: DEPARTURE_WORDS_RE.test(m[0]),
      destinationText: obj.text,
      destinationConcepts: destStems,
      modal,
      onTheWay: /\b(?:on\s+the\s+way|en\s+route|on\s+my\s+way|first)\b/i.test(normalized),
    };
  }
  return null;
}

const TRANSPORT_MODES: ReadonlyArray<[string, RegExp]> = [
  ['a ride from someone', /\b(?:got\s+a\s+ride|gave\s+me\s+a\s+ride|drove\s+me|picked\s+me\s+up)\b/i],
  ['car', /\b(?:drove|drive|driving|my\s+car|by\s+car|in\s+the\s+car)\b/i],
  ['bus', /\bbus\b/i],
  ['train', /\b(?:train|subway|metro|light\s+rail|tram)\b/i],
  ['taxi', /\b(?:taxi|cab|uber|lyft|rideshare)\b/i],
  ['bicycle', /\b(?:bike|biked|bicycle|cycled|biking)\b/i],
  ['on foot', /\b(?:walked|on\s+foot|walking)\b/i],
];
const HABITUAL_RE = /\b(?:usually|normally|typically|generally|often|sometimes|most\s+days|tend\s+to|every\s+(?:day|morning|week))\b/i;

/**
 * How the witness travelled, if the clause names exactly one way ("I took the
 * bus to work"). `destination` is for comparing ("airport"); `destinationText`
 * is for writing ("the airport").
 */
function findTransport(text: string): { mode: string; destination: string | null; destinationText: string | null } | null {
  const normalized = normalizeQuotes(text);
  const modes = TRANSPORT_MODES.filter(([, re]) => re.test(normalized)).map(([mode]) => mode);
  // "drove me" also matches "drove": a ride from someone wins over "car".
  const distinct = modes.includes('a ride from someone') ? ['a ride from someone'] : modes;
  if (distinct.length !== 1) return null;
  const dest = /\b(?:to|into)\s+(work|school|the\s+[a-z]+(?:\s+[a-z]+)?|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b|\b(home)\b/.exec(normalized);
  const destinationText = dest ? (dest[1] ?? dest[2]) : null;
  const destination = destinationText ? destinationText.replace(/^the\s+/i, '').toLowerCase() : null;
  return { mode: distinct[0], destination, destinationText };
}

const ALONE_RE = /\b(?:alone|by\s+myself|on\s+my\s+own|nobody\s+else|no\s+one\s+else)\b/i;
const COMPANION_RE =
  /\bwith\s+(my\s+(?:wife|husband|partner|girlfriend|boyfriend|fianc[ée]e?|sister|brother|mother|mom|father|dad|son|daughter|kids|children|friend|friends|neighbor|roommate|cousin|family))\b|\b(together)\b|\bjoined\s+(me)\b|\b([A-Z][a-z]+)\s+came\s+over\b/;

const FIGURE_RE = /\d|\$|\b(?:noon|midnight|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|thousand|million|dozen|half)\b/i;
const SLEEP_ONSET_RE = /\b(?:went\s+to\s+(?:sleep|bed)|fell\s+asleep|was\s+asleep|got\s+to\s+sleep|turned\s+in|in\s+bed\s+by)\b/i;
const AWAKE_LATE_RE = /\b(?:(?:was|stayed|still|been)\s+(?:up|awake)|up\s+until|awake\s+(?:until|at|when)|couldn't\s+sleep\s+until)\b/i;
const META_RE = /\b(?:didn't|did\s+not|never|don't|do\s+not)\s+(?:say|claim|mean|testify|state|suggest)\b/i;
/** "I may have signed it", "I might've": a possibility, not an admission. ("May 1st" is not a modal.) */
const MODAL_RE = /\b(?:might|may|could)(?:\s+(?:have|well|possibly)\b|'ve\b)/i;
const YES_RE = /^(?:yes|yeah|yep|yup|correct|that's\s+(?:right|correct)|that\s+is\s+(?:right|correct)|right|absolutely|definitely|i\s+(?:did|do|have|had|was|were))(?:,?\s+(?:sir|ma'am|i\s+did|i\s+have|i\s+was))?$/i;
const NO_RE = /^(?:no|nope|never|no,?\s+never|no,?\s+(?:sir|ma'am)|no,?\s+(?:absolutely|definitely|certainly)\s+not|absolutely\s+not|definitely\s+not|not\s+at\s+all|not\s+once|i\s+(?:did\s+not|didn't|have\s+not|haven't|had\s+not|hadn't|was\s+not|wasn't|do\s+not|don't))(?:,?\s+(?:sir|ma'am|never))?$/i;

function buildClause(transcript: ParsedTranscript, turn: TranscriptTurn, side: 1 | 2, span: Span, index: number): Clause {
  const text = turn.answer.slice(span.start, span.end);
  const normalized = normalizeQuotes(text);
  const tokens = tokenize(text);
  const isMeta = META_RE.test(normalized);
  const transport = findTransport(text);
  const companion = COMPANION_RE.exec(text);
  return {
    id: `${side}:${turn.turnId}:${index}`,
    side,
    transcript,
    turn,
    index,
    start: span.start,
    end: span.end,
    text,
    tokens,
    concepts: contentConcepts(tokens),
    entities: extractEntities(text),
    subject: findSubject(tokens),
    polarity: analyzePolarity(text, '').t1Polarity,
    hedged: analyzeHedging(text).hedgeCount > 0,
    isMeta,
    denials: isMeta ? [] : findDenials(text, tokens),
    presences: isMeta ? [] : findPresences(text, tokens),
    absolute: findAbsoluteClaim(text, tokens),
    movement: findMovement(text, tokens),
    transport: transport?.mode ?? null,
    transportDestination: transport?.destination ?? null,
    transportDestinationText: transport?.destinationText ?? null,
    alone: ALONE_RE.test(normalized) && !/\bnot\s+alone\b|n't\s+alone\b/i.test(normalized),
    companion: companion ? (companion[1] ?? companion[2] ?? companion[3] ?? companion[4] ?? null) : null,
    hasFigure: FIGURE_RE.test(normalized),
    sleepOnset: SLEEP_ONSET_RE.test(normalized),
    awakeLate: AWAKE_LATE_RE.test(normalized),
    yesNo: index === 0 ? (YES_RE.test(normalized) ? 'YES' : NO_RE.test(normalized) ? 'NO' : null) : null,
    habitual: HABITUAL_RE.test(normalized),
    parts: extractAnchors(text).parts,
  };
}

function buildClauses(transcript: ParsedTranscript, side: 1 | 2): Clause[] {
  const clauses: Clause[] = [];
  for (const turn of transcript.turns) {
    let index = 0;
    for (const sentence of splitSentences(turn.answer)) {
      for (const raw of splitClauses(turn.answer, sentence)) {
        const span = trimSpan(turn.answer, raw);
        if (span) {
          clauses.push(buildClause(transcript, turn, side, span, index));
          index += 1;
        }
      }
    }
  }
  return clauses;
}

// ============================================================================
// 5. LINKING: are two clauses about the same thing and the same time?
// ============================================================================

interface TurnInfo {
  question: string; // without a leading "Ms. Alvarez," address
  concepts: Set<string>;
  entities: Set<string>;
  anchors: Anchors; // from the question and the whole answer
  isYesNo: boolean;
  isWho: boolean;
  asksFigure: boolean;
  isNegativeQuestion: boolean;
}

interface LinkedTurns {
  turn1: TranscriptTurn; // deposition 1
  turn2: TranscriptTurn; // deposition 2
  link: number; // 0..1
}

interface Context {
  t1: ParsedTranscript;
  t2: ParsedTranscript;
  turnInfo: Map<TranscriptTurn, TurnInfo>;
  linkedTurns: LinkedTurns[]; // question pairs that share at least one word or name
  links: Map<TranscriptTurn, Map<TranscriptTurn, number>>; // the same, for lookup
  clausesByTurn: Map<TranscriptTurn, Clause[]>;
}

function stripAddress(question: string): string {
  // "Ms. Alvarez, where were you ..." -> "where were you ..."
  return question.replace(/^\s*(?:(?:and|so|now|okay|ok|well)\s*,?\s+)?(?:(?:Mr|Ms|Mrs|Dr|Miss)\.?\s+)?[A-Z][a-z]+\s*,\s*/, '');
}

/** "You can answer." / "Go ahead." after an objection: the real question is the one before it. */
const PROCEDURAL_QUESTION_RE =
  /^(?:(?:you\s+(?:can|may)\s+(?:go\s+ahead\s+and\s+)?answer(?:\s+the\s+question)?)|go\s+ahead|please\s+answer(?:\s+the\s+question)?|answer\s+the\s+question|you\s+can\s+go\s+ahead)[.!]?$/i;

function describeTurn(turn: TranscriptTurn, askedQuestion: string): TurnInfo {
  const question = stripAddress(normalizeQuotes(askedQuestion));
  const tokens = tokenize(question);
  return {
    question,
    concepts: contentConcepts(tokens),
    entities: extractEntities(question),
    anchors: extractAnchors(`${askedQuestion} ${turn.answer}`),
    isYesNo: /\b(?:did|do|does|have|has|had|were|was|are|is|could|would|will|can)\s+you\b/i.test(question) && question.includes('?'),
    isWho: /\bwho\b/i.test(question) && !/\bwho\s+else\b/i.test(question),
    asksFigure: /\b(?:when|what\s+time|how\s+(?:much|many|long|often|far)|amount|total|number|time|price|cost)\b/i.test(question),
    isNegativeQuestion: /n't\b|\bnot\b|\bnever\b/i.test(question),
  };
}

/** How strongly two questions are about the same subject, 0..1 (0 for narrative paragraphs). */
function scoreQuestionLink(a: TurnInfo, b: TurnInfo): number {
  if (!a.question.trim() || !b.question.trim()) return 0;
  const shared = sharedEntities(a.entities, b.entities);
  const setA = new Set([...a.concepts, ...a.entities]);
  const setB = new Set([...b.concepts, ...b.entities]);
  return Math.min(1, overlapScore(setA, setB) + (shared.length > 0 ? 0.2 : 0));
}

function buildContext(t1: ParsedTranscript, t2: ParsedTranscript, clauses: Clause[]): Context {
  const turnInfo = new Map<TranscriptTurn, TurnInfo>();
  for (const transcript of [t1, t2]) {
    let lastRealQuestion = '';
    for (const turn of transcript.turns) {
      const procedural = PROCEDURAL_QUESTION_RE.test(turn.question.trim());
      if (!procedural) lastRealQuestion = turn.question;
      turnInfo.set(turn, describeTurn(turn, procedural ? lastRealQuestion : turn.question));
    }
  }

  // Only score question pairs that share at least one word or name (inverted index keeps this fast).
  const index = new Map<string, TranscriptTurn[]>();
  for (const turn of t2.turns) {
    const info = turnInfo.get(turn)!;
    for (const key of [...info.concepts, ...Array.from(info.entities).flatMap((e) => e.split(' '))]) {
      const list = index.get(key) ?? [];
      list.push(turn);
      index.set(key, list);
    }
  }
  const linkedTurns: LinkedTurns[] = [];
  const links = new Map<TranscriptTurn, Map<TranscriptTurn, number>>();
  for (const turn1 of t1.turns) {
    const info = turnInfo.get(turn1)!;
    const row = new Map<TranscriptTurn, number>();
    for (const key of [...info.concepts, ...Array.from(info.entities).flatMap((e) => e.split(' '))]) {
      for (const turn2 of index.get(key) ?? []) {
        if (row.has(turn2)) continue;
        const link = scoreQuestionLink(info, turnInfo.get(turn2)!);
        row.set(turn2, link);
        linkedTurns.push({ turn1, turn2, link });
      }
    }
    links.set(turn1, row);
  }

  const clausesByTurn = new Map<TranscriptTurn, Clause[]>();
  for (const c of clauses) {
    const list = clausesByTurn.get(c.turn) ?? [];
    list.push(c);
    clausesByTurn.set(c.turn, list);
  }
  return { t1, t2, turnInfo, linkedTurns, links, clausesByTurn };
}

/** For each first-deposition question, its `limit` closest second-deposition questions (highest link first). */
function closestPerQuestion(pairs: readonly LinkedTurns[], limit: number): LinkedTurns[] {
  const byTurn = new Map<TranscriptTurn, LinkedTurns[]>();
  for (const p of pairs) {
    const list = byTurn.get(p.turn1) ?? [];
    list.push(p);
    byTurn.set(p.turn1, list);
  }
  return Array.from(byTurn.values()).flatMap((list) => list.sort((x, y) => y.link - x.link).slice(0, limit));
}

function questionLink(ctx: Context, a: Clause, b: Clause): number {
  const [x, y] = a.side === 1 ? [a, b] : [b, a];
  return ctx.links.get(x.turn)?.get(y.turn) ?? 0;
}

function isNarrative(clause: Clause): boolean {
  return clause.turn.question.trim().length === 0;
}

/**
 * Do the two clauses talk about the same occasion?
 *   'conflict' - they name different dates, or incompatible parts of the day
 *   'same'     - same date, near-identical questions, or matching parts of the day
 *   'unknown'  - nothing either way
 */
function timeframe(ctx: Context, a: Clause, b: Clause): 'same' | 'unknown' | 'conflict' {
  const ta = ctx.turnInfo.get(a.turn)!.anchors;
  const tb = ctx.turnInfo.get(b.turn)!.anchors;
  if (ta.dates.size > 0 && tb.dates.size > 0) {
    return intersect(ta.dates, tb.dates).length > 0 ? 'same' : 'conflict';
  }
  if (!partsCompatible(a.parts, b.parts)) return 'conflict';
  const link = questionLink(ctx, a, b);
  if (link >= 0.6) return 'same';
  if (ta.parts.size > 0 && tb.parts.size > 0) {
    if (!partsCompatible(ta.parts, tb.parts)) return 'conflict';
    if (link >= 0.3 || (isNarrative(a) && isNarrative(b))) return 'same';
  }
  return 'unknown';
}

/** A subject that is a name ("derek"), not a pronoun or "nobody". */
function isPersonName(subject: string | null): boolean {
  return subject !== null && !Object.values(SUBJECT_PRONOUNS).includes(subject) && !/^(?:nobody|no one|none|nothing|everyone|everybody|someone|somebody)$/.test(subject);
}

function subjectsCompatible(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return true;
  const norm = (s: string) => (s === 'we' ? 'witness' : s);
  return norm(a) === norm(b);
}

// ============================================================================
// 6. FINDINGS
// ============================================================================

type FindingKind =
  | 'DENIAL_REVERSED'
  | 'YES_NO_REVERSED'
  | 'ABSOLUTE_EXCEPTION'
  | 'ACTOR_CHANGED'
  | 'TRANSPORT_CHANGED'
  | 'COMPANY_CHANGED'
  | 'SLEEP_WAKE'
  | 'LEFT_THEN_INSIDE'
  | 'FIGURES'
  | 'OPPOSITE_TERMS'
  | 'MEMORY_ONLY';

interface Finding {
  kind: FindingKind;
  a: Clause; // from deposition 1
  b: Clause; // from deposition 2
  type: ContradictionType;
  mechanism: ContradictionMechanism;
  rank: number; // how much this rule's pattern can be trusted; used only to order findings
  link: number; // topical link; used only to order findings
  topic: string;
  subject: string;
  bridge: string | null;
  conclusion: string;
}

/** Detectors are written for one direction (x = the denying / absolute side); this puts deposition 1 first. */
function ordered(x: Clause, y: Clause): { a: Clause; b: Clause } {
  return x.side === 1 ? { a: x, b: y } : { a: y, b: x };
}

/** A question-scope shift ("the warehouse" vs "that part of town"; official role vs private practice). */
function scopeShift(ctx: Context, a: Clause, b: Clause): { detected: boolean; detail: string | null; kind: string | null } {
  const qa = ctx.turnInfo.get(a.turn)!.question;
  const qb = ctx.turnInfo.get(b.turn)!.question;
  const s = analyzeScopeAlignment(qa || null, a.text, qb || null, b.text);
  return { detected: s.scopeShiftDetected, detail: s.scopeShiftDetail, kind: s.scopeShiftKind };
}

const GERUNDS: Record<string, string> = {
  sign: 'Signing', authorize: 'Authorizing', contact: 'Contact with', know: 'Knowing', meet: 'Meeting',
  pay: 'Paying', presence: 'Visiting', leave: 'Leaving', involve: 'Involvement in', access: 'Access to',
  relationship: 'Relationship with', sleep: 'Sleeping', plan: 'Plans to', intend: 'Intending to',
};

function gerund(concept: string, word: string): string {
  const known = GERUNDS[concept];
  if (known) return known;
  const base = stem(word);
  // "step" -> "Stepping" (short consonant-vowel-consonant verbs double the last letter).
  const verb = /^[^aeiou]*[aeiou][bdgmnprt]$/.test(base) ? `${base}${base.slice(-1)}` : base;
  return `${verb.charAt(0).toUpperCase()}${verb.slice(1)}ing`;
}

/**
 * Rewrites the witness's words for a label written about them: "a shipping
 * manifest" -> "the shipping manifest"; "my desk" -> "their desk", or "the
 * witness's apartment" when someone else is the one acting ("He didn't leave
 * my apartment").
 */
function tidyObject(objectText: string, witnessActs = true): string {
  return objectText
    .replace(/^(?:a|an|any|some)\s+/i, 'the ')
    .replace(/\bmy\b/gi, witnessActs ? 'their' : "the witness's")
    .replace(/\bmyself\b/gi, 'themselves')
    .trim();
}

/** How to name the person a clause is about: "the witness", "he", "Derek". */
function actorLabel(subject: string | null): string {
  if (subject === null || subject === 'witness' || subject === 'we') return 'the witness';
  if (/^(?:he|she|they)$/.test(subject)) return subject;
  return isPersonName(subject) ? titleCase(subject) : 'the witness';
}

/**
 * RULE 1 - A denied act, later affirmed.
 * "I have never signed a shipping manifest" / "I signed off on the manifest".
 * Safe because all of these must hold: the same act (same word family), the
 * same object (a shared word or name, or for "him"/"it" a shared name in
 * both questions), the same person doing it, the later clause has no
 * negation, neither answer contains its own correction, the dates do not
 * differ, and a limited denial ("before the lawsuit") is not compared with a
 * dated act. "I don't remember signing it" is not a denial (see MEMORY_ONLY).
 */
function findDenialReversals(ctx: Context, clauses: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const affirmByConcept = new Map<string, Clause[]>();
  for (const c of clauses) {
    if (c.polarity !== 'AFFIRMATIVE' || c.isMeta) continue;
    for (const t of c.tokens) {
      const key = `${c.side}:${conceptOf(t.stem)}`;
      const list = affirmByConcept.get(key) ?? [];
      if (!list.includes(c)) list.push(c);
      affirmByConcept.set(key, list);
    }
  }

  for (const neg of clauses) {
    for (const denial of neg.denials) {
      const otherSide = neg.side === 1 ? 2 : 1;
      for (const pos of affirmByConcept.get(`${otherSide}:${denial.concept}`) ?? []) {
        const verbToken = pos.tokens.find((t) => conceptOf(t.stem) === denial.concept && looksLikeVerb(t, pos.tokens));
        if (!verbToken) continue;
        if (!subjectsCompatible(neg.subject, pos.subject)) continue;
        if (timeframe(ctx, neg, pos) === 'conflict') continue;

        const posObject = readObject(pos.text, pos.tokens, pos.tokens.indexOf(verbToken) + 1);
        const objectOverlap = [
          ...intersect(denial.objectConcepts, new Set([...pos.concepts, ...pos.entities])),
          ...sharedEntities(denial.objectConcepts, pos.entities),
        ].filter((x) => x !== denial.concept);
        const negInfo = ctx.turnInfo.get(neg.turn)!;
        const posInfo = ctx.turnInfo.get(pos.turn)!;
        const questionNames = sharedEntities(negInfo.entities, posInfo.entities);
        // "never heard of him" / "I knew of him": only when both questions name the same person,
        // and for "know" only when "him/her/them" is the object (not "I don't know where that is").
        const personPronoun = /^(?:him|her|them)$/i.test(denial.objectText.trim());
        const bothPronounObjects =
          (denial.pronounObject || denial.objectConcepts.size === 0) && (posObject.pronoun || posObject.concepts.size === 0);
        const pronounMatch =
          bothPronounObjects &&
          questionNames.length > 0 &&
          (!GENERIC_STEMS.has(denial.concept) || (denial.concept === 'know' && personPronoun));
        // "Dustin doesn't live with us" / "Dustin's lived with us": the same named person does the act in both.
        const sameNamedActor =
          bothPronounObjects && !GENERIC_STEMS.has(denial.concept) && isPersonName(neg.subject) && neg.subject === pos.subject;
        if (objectOverlap.length === 0 && !pronounMatch && !sameNamedActor) continue;

        // The answer containing the denial must not also affirm the act, and vice versa.
        if (answerAlsoAffirms(ctx, neg, denial.concept)) continue;
        if (answerAlsoDenies(ctx, pos, denial.concept)) continue;
        // "never ... before this lawsuit" vs "in March 2023": cannot tell without the lawsuit date.
        if (denial.limited && hasDateOrTime(pos.text)) continue;

        const { a, b } = ordered(neg, pos);
        // "the revised order dated June" -> "the revised order": drop a cut-off trailing date phrase.
        const objectText = denial.objectText.replace(/\s+(?:dated|on|in|from)(?:\s+\S+)?$/i, '');
        const objectLabel = tidyObject(objectText) || questionNames[0] || tidyObject(posObject.text);
        const pronounOnly =
          (objectOverlap.length === 0 || /^(?:us|me|him|her|them|you)$/i.test(objectText.trim())) &&
          !(denial.pronounObject && questionNames[0]);
        const aboutWitness = (q: string | null) =>
          q && q.replace(/\byour\b/gi, "the witness's").replace(/\byou\b/gi, 'the witness');
        const topic = pronounOnly
          ? // "Marco doesn't live with us": the question says it better ("Who lives in the apartment with the witness").
            (aboutWitness(shortWhQuestion(negInfo.question, true)) ??
            aboutWitness(shortWhQuestion(posInfo.question, true)) ??
            `${gerund(denial.concept, denial.word)} ${objectLabel}`)
          : `${gerund(denial.concept, denial.word)} ${denial.pronounObject && questionNames[0] ? titleCase(questionNames[0]) : objectLabel}`;

        if (denial.memoryOnly) {
          findings.push({
            kind: 'MEMORY_ONLY', a, b, type: 'FALSE_POSITIVE', mechanism: 'MEMORY_UNCERTAINTY_ONLY',
            rank: 1, link: 0.5, topic, subject: objectLabel || 'the act',
            bridge: null,
            conclusion: 'Not remembering an act is not the same as denying it, so the later answer does not reverse the earlier one.',
          });
          continue;
        }

        const posModal = MODAL_RE.test(pos.text);
        const shift = scopeShift(ctx, a, b);
        const negAbsolute = analyzeHedging(neg.text).absolutistCount > 0;
        const shiftMatters = shift.detected && !(negAbsolute && shift.kind !== 'role');
        let type: ContradictionType = 'DIRECT';
        let mechanism: ContradictionMechanism = denial.concept === 'know' ? 'KNOWLEDGE_REVERSAL' : 'EXPLICIT_NEGATION';
        let bridge: string | null = null;
        if (posModal) {
          type = 'INFERENTIAL';
          mechanism = 'IMPLICIT_INFERENCE';
          bridge = 'A witness who flatly denied an act would not later say they may have done it unless the earlier denial overstated what they knew.';
        } else if (denial.hedged) {
          // "I don't think I signed it" is softer than "I never signed it".
          type = 'INFERENTIAL';
          mechanism = 'IMPLICIT_INFERENCE';
          bridge = 'When the witness said they did not think it happened, they meant it as a denial.';
        } else if (shiftMatters) {
          type = 'INFERENTIAL';
          mechanism = 'SCOPE_SHIFT_EQUIVOCATION';
          bridge = `The two questions cover the same ground, even though ${shift.detail ?? 'they were worded differently'}.`;
        }
        findings.push({
          kind: 'DENIAL_REVERSED', a, b, type, mechanism,
          // "remained in Suite B ... without stepping out once": RULE 3 describes this better, so let it win.
          rank: neg.absolute ? 7 : 9,
          link: Math.max(0.5, questionLink(ctx, neg, pos)), topic,
          subject: objectLabel || 'the act',
          bridge,
          conclusion:
            type === 'DIRECT'
              ? `One answer denies ${lowerFirst(topic)}; the other says it happened. Both cannot be true.`
              : `The later answer moves away from the earlier denial of ${lowerFirst(topic)}.`,
        });
      }
    }
  }
  return findings;
}

function looksLikeVerb(token: Token, tokens: readonly Token[]): boolean {
  if (IRREGULAR_PAST.has(token.lower) || /ed$/.test(token.lower)) return true;
  const prev = tokens[tokens.indexOf(token) - 1];
  if (prev && /ing$/.test(token.lower) && /^(?:been|was|were|am|is|are|we're|i'm)$/.test(normalizeQuotes(prev.lower))) return true; // "been planning"
  return Boolean(prev && /^(?:i|we|he|she|they|to|did|do|does|will|would|could|can|had|have|has|also|then|personally|actually)$/.test(normalizeQuotes(prev.lower)));
}

function answerAlsoAffirms(ctx: Context, clause: Clause, concept: string): boolean {
  return (ctx.clausesByTurn.get(clause.turn) ?? []).some(
    (c) => c !== clause && c.polarity === 'AFFIRMATIVE' && !c.isMeta && c.tokens.some((t) => conceptOf(t.stem) === concept && looksLikeVerb(t, c.tokens)),
  );
}

function answerAlsoDenies(ctx: Context, clause: Clause, concept: string): boolean {
  return (ctx.clausesByTurn.get(clause.turn) ?? []).some(
    (c) => c !== clause && c.denials.some((d) => d.concept === concept && !d.memoryOnly),
  );
}

function hasDateOrTime(text: string): boolean {
  const anchors = extractAnchors(text);
  return anchors.dates.size > 0 || /\b(?:19|20)\d{2}\b|\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\blast\s+(?:week|month|year)\b|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b/i.test(text);
}

/**
 * Presence denied, later affirmed: "I've never been to the Elm Street
 * pharmacy" / "I stopped at the Elm Street pharmacy". Safe because the place
 * phrase itself must match (shared name or word inside the place phrase, not
 * just anywhere in the sentence), and the person must be the same.
 */
function findPresenceReversals(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const check = (neg: Clause, pos: Clause) => {
    for (const denied of neg.presences.filter((p) => p.negated)) {
      for (const visited of pos.presences.filter((p) => !p.negated)) {
        const shared = [
          ...sharedEntities(denied.objectConcepts, visited.objectConcepts),
          ...intersect(denied.objectConcepts, visited.objectConcepts),
        ];
        if (shared.length === 0) continue;
        if (!subjectsCompatible(neg.subject, pos.subject)) continue;
        if (pos.polarity !== 'AFFIRMATIVE' || timeframe(ctx, neg, pos) === 'conflict') continue;
        if (LIMITER_RE.test(neg.text) && hasDateOrTime(pos.text)) continue;
        const { a, b } = ordered(neg, pos);
        const place = tidyObject(denied.objectText);
        const shift = scopeShift(ctx, a, b);
        const shiftMatters = shift.detected && analyzeHedging(neg.text).absolutistCount === 0;
        findings.push({
          kind: 'DENIAL_REVERSED', a, b,
          type: shiftMatters ? 'INFERENTIAL' : 'DIRECT',
          mechanism: shiftMatters ? 'SCOPE_SHIFT_EQUIVOCATION' : 'EXPLICIT_NEGATION',
          rank: 9, link: 0.8,
          topic: `Being at ${place}`,
          subject: place,
          bridge: shiftMatters ? `The two questions cover the same place, even though ${shift.detail ?? 'they were worded differently'}.` : null,
          conclusion: `One answer says the witness has never been to ${place}; the other places the witness there. Both cannot be true.`,
        });
      }
    }
  };
  for (const x of clauses1) {
    for (const y of clauses2) {
      if (x.presences.length === 0 || y.presences.length === 0) continue;
      check(x, y);
      check(y, x);
    }
  }
  return findings;
}

/**
 * RULE 2 - A one-word "No" later becomes "Yes" to the same yes/no question.
 * Safe because both questions must be plain (not negative) yes/no questions
 * about the same act and the same name or object, and the answer must not
 * go on with "but ..." to qualify itself.
 */
function findYesNoReversals(ctx: Context): Finding[] {
  const findings: Finding[] = [];
  for (const { turn1, turn2, link } of ctx.linkedTurns) {
    if (link < 0.45) continue;
    const q1 = ctx.turnInfo.get(turn1)!;
    const q2 = ctx.turnInfo.get(turn2)!;
    if (!q1.isYesNo || !q2.isYesNo || q1.isNegativeQuestion || q2.isNegativeQuestion) continue;
    const lead1 = ctx.clausesByTurn.get(turn1)?.[0];
    const lead2 = ctx.clausesByTurn.get(turn2)?.[0];
    if (!lead1 || !lead2 || !lead1.yesNo || !lead2.yesNo || lead1.yesNo === lead2.yesNo) continue;
    const sharedAct = intersect(q1.concepts, q2.concepts);
    const names = sharedEntities(q1.entities, q2.entities);
    if (sharedAct.length === 0 || (names.length === 0 && sharedAct.length < 2)) continue;
    // Both questions must ask about the witness's own act ("did you sign"), so
    // "Did you see your partner sign it?" is never set against "Did you sign it?".
    if (!askedAboutWitness(q1.question, sharedAct) || !askedAboutWitness(q2.question, sharedAct)) continue;
    if (answerQualifies(ctx, turn1) || answerQualifies(ctx, turn2)) continue;
    if (timeframe(ctx, lead1, lead2) === 'conflict') continue;

    const shift = scopeShift(ctx, lead1, lead2);
    const topic = topicFromYesNoQuestion(q1.question, sharedAct);
    // Quote the sentence that says it in full ("I never authorized any wire transfer ...")
    // when the answer has one; otherwise the bare "No" / "Yes".
    findings.push({
      kind: 'YES_NO_REVERSED',
      a: restatingClause(ctx, turn1, q1, lead1.yesNo) ?? lead1,
      b: restatingClause(ctx, turn2, q2, lead2.yesNo) ?? lead2,
      type: shift.detected ? 'INFERENTIAL' : 'DIRECT',
      mechanism: shift.detected ? 'SCOPE_SHIFT_EQUIVOCATION' : 'EXPLICIT_NEGATION',
      rank: 7, link,
      topic,
      subject: names[0] ? titleCase(names[0]) : topic,
      bridge: shift.detected ? `The two questions cover the same ground, even though ${shift.detail ?? 'they were worded differently'}.` : null,
      conclusion: `Asked essentially the same yes-or-no question, the witness answered "${lead1.text}" the first time and "${lead2.text}" the second.`,
    });
  }
  return findings;
}

/**
 * The clause after a bare "No" / "Yes" that restates it in full: it shares a
 * word or name with the question and leans the same way ("No, never. I had
 * zero contact with Victor Alvarez ...").
 */
function restatingClause(ctx: Context, turn: TranscriptTurn, question: TurnInfo, answer: 'YES' | 'NO'): Clause | null {
  const rest = (ctx.clausesByTurn.get(turn) ?? []).slice(1);
  return (
    rest.find((c) => {
      const onTopic = intersect(c.concepts, question.concepts).length > 0 || sharedEntities(c.entities, question.entities).length > 0;
      const denies = c.denials.length > 0 || c.polarity === 'NEGATIVE';
      return onTopic && !c.isMeta && !c.hedged && (answer === 'NO' ? denies : !denies);
    }) ?? null
  );
}

/** True when a shared act word in the question comes right after "you" ("did you ever sign", "had you communicated"). */
function askedAboutWitness(question: string, sharedAct: readonly string[]): boolean {
  const tokens = tokenize(question);
  return tokens.some((t, i) => {
    if (!sharedAct.includes(conceptOf(t.stem))) return false;
    let j = i - 1;
    while (j >= 0 && /^(?:ever|personally|actually|really|also|once|then|directly|yourself)$/.test(tokens[j].lower)) j -= 1;
    return j >= 0 && tokens[j].lower === 'you';
  });
}

function answerQualifies(ctx: Context, turn: TranscriptTurn): boolean {
  return (ctx.clausesByTurn.get(turn) ?? []).slice(1).some((c) => /^(?:but|although|though|however|except|unless)\b/i.test(c.text));
}

function topicFromYesNoQuestion(question: string, sharedAct: readonly string[]): string {
  const tokens = tokenize(question);
  const verbIdx = tokens.findIndex((t) => sharedAct.includes(conceptOf(t.stem)) && isContentToken(t));
  if (verbIdx >= 0) {
    const verb = tokens[verbIdx];
    const obj = readObject(question, tokens, verbIdx + 1);
    return `${gerund(conceptOf(verb.stem), verb.text)} ${tidyObject(obj.text)}`.trim();
  }
  return sentenceCase(question.replace(/\?$/, ''));
}

/**
 * RULE 3 - An absolute claim with a specific exception.
 * "I was at my desk on the fourth floor the entire afternoon" / "Around three
 * I walked over to the loading dock". Safe because: the absolute claim must be
 * unqualified ("mostly at my desk" is ignored); both answers must be about the
 * same occasion (same date, or near-identical questions, or matching parts of
 * the day); the exception must be an un-negated movement to somewhere other
 * than the claimed place (not "went to bed", not a room of the home the
 * witness said they stayed in); and if the claim gives clock times, the
 * exception's time must fall inside them. If the same answer qualifies the
 * claim itself ("..., though I may have stepped out"), nothing is flagged.
 * "I never left the building" with "walked over to the dock" is only
 * INFERENTIAL, because the dock may be inside the building; so is a claim
 * the witness hedged ("I was home all night, I think").
 */
function findAbsoluteExceptions(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const check = (abs: Clause, exc: Clause) => {
    const claim = abs.absolute;
    const move = exc.movement;
    if (!claim || !move) return;
    if (exc.polarity === 'NEGATIVE' && !/\bwithout\b/i.test(exc.text)) return;
    if (answerQualifiesClaim(ctx, abs)) return;
    const when = timeframe(ctx, abs, exc);
    if (when === 'conflict') return;
    if (claim.kind === 'STRAIGHT') {
      // "went straight home" is only contradicted by a stop on that same trip.
      if (!move.onTheWay || !exc.text.toLowerCase().includes(claim.placeText)) return;
    } else if (when !== 'same') {
      return;
    }
    if (intersect(claim.placeConcepts, move.destinationConcepts).length > 0) return;
    if (sharedEntities(claim.placeConcepts, move.destinationConcepts).length > 0) return;
    const homeLike = Array.from(claim.placeConcepts).some((p) => HOME_LIKE.has(p));
    const insideHome = Array.from(move.destinationConcepts).some((d) => ROOMS.has(d)) || /stairs$/i.test(move.phrase);
    if (homeLike && insideHome) return;
    const figures = compareTemporalNumeric(abs.text, exc.text);
    if (figures.domain === 'TIME' && figures.overlaps === false) return;

    const certainExit = claim.kind !== 'NEVER_LEFT' || move.departure;
    const { a, b } = ordered(abs, exc);
    const who = actorLabel(abs.subject); // "He never left the house" is about him, not the witness
    const where = claim.placeText ? tidyObject(claim.placeText, who === 'the witness') : 'one place';
    const period = claim.period && !['time', 'procedure', 'meeting', 'trip', 'shift'].includes(claim.period) ? claim.period : null;
    const destination = move.destinationText ? ` to ${tidyObject(move.destinationText)}` : '';
    let type: ContradictionType = 'DIRECT';
    let bridge: string | null = null;
    if (!certainExit) {
      type = 'INFERENTIAL';
      bridge = `${sentenceCase(tidyObject(move.destinationText) || 'Where the witness went')} is outside ${where}.`;
    } else if (abs.hedged) {
      type = 'INFERENTIAL';
      bridge = 'The witness gave the first account as a firm one, despite the hedge.';
    } else if (move.modal) {
      type = 'INFERENTIAL';
      bridge = `The later answer only allows that ${who} may have left; it conflicts if that possibility is taken seriously.`;
    }
    findings.push({
      kind: 'ABSOLUTE_EXCEPTION', a, b, type, mechanism: 'MUTUALLY_EXCLUSIVE_STATE',
      rank: claim.kind === 'NEVER_LEFT' ? 6 : 8, link: Math.max(0.6, questionLink(ctx, abs, exc)),
      topic:
        claim.kind === 'STRAIGHT'
          ? `Whether ${who} went straight ${claim.placeText}`
          : period
            ? `Where ${who} was that ${period === 'day' ? 'day' : period}`
            : `Whether ${who} left ${where}`,
      subject: where,
      bridge,
      conclusion: `One answer says ${who} stayed ${claim.kind === 'STRAIGHT' ? `on the way ${claim.placeText} without stopping` : `at ${where}${period ? ` the whole ${period}` : ''}`}; the other describes ${move.departure ? 'leaving' : 'going'}${destination} during that time.`,
    });
  };
  for (const x of clauses1) {
    for (const y of clauses2) {
      if (x.absolute && y.movement) check(x, y);
      if (y.absolute && x.movement) check(y, x);
    }
  }
  return findings;
}

/** Openers before the name in a "who" answer: "Well, it was Derek", "I think Derek did". */
/** Another clause of the same answer that admits an exception ("though I may have stepped out", "except to ..."). */
function answerQualifiesClaim(ctx: Context, clause: Clause): boolean {
  return (ctx.clausesByTurn.get(clause.turn) ?? []).some(
    (c) =>
      c !== clause &&
      ((c.movement !== null && subjectsCompatible(c.subject, clause.subject)) || // not "My wife went to the store"
        /^(?:but|though|although|however|except|unless|other\s+than|apart\s+from)\b/i.test(c.text)),
  );
}

const ACTOR_LEAD_RE =
  /^(?:(?:well|um|uh|honestly|yes|no|actually|oh),?\s+)?((?:i\s+think|i\s+believe|probably|maybe|i\s+guess|i'm\s+pretty\s+sure)\s+)?(?:it\s+was\s+|that\s+was\s+)?/i;
/** Case-sensitive on purpose: a name must be capitalised, so "Derek locked up" reads as "Derek". */
const ACTOR_NAME_RE = /^(I|[Mm]e|[Mm]yself|[Ww]e|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?(?:\s+(?:and|&)\s+(?:I|me|[A-Z][a-z]+))?)\b(.*)$/;

/** "Derek locked up" -> {derek}; "I did" -> {witness}; "Derek and I" -> {derek, witness}. */
function readActor(clause: Clause, questionStems: ReadonlySet<string>): { actors: Set<string>; hedged: boolean } | null {
  const text = normalizeQuotes(clause.text);
  const lead = ACTOR_LEAD_RE.exec(text);
  const m = ACTOR_NAME_RE.exec(text.slice(lead ? lead[0].length : 0));
  if (!m) return null;
  const names = m[1].split(/\s+(?:and|&)\s+/i);
  const actors = new Set<string>();
  for (const name of names) {
    const lower = name.toLowerCase();
    if (/^(?:i|me|myself)$/.test(lower)) actors.add('witness');
    else if (lower === 'we') return null; // "we" could include anyone
    else if (/^[A-Z]/.test(name) && !FUNCTION_WORDS.has(lower) && !GENERIC_STEMS.has(stem(lower)) && !TIME_WORDS.has(lower)) actors.add(lower);
    else return null;
  }
  // What follows the name must be the question's act ("locked up") or a stand-in ("did", "was").
  const rest = tokenize(m[2]);
  const firstWord = rest[0];
  const okRest =
    !firstWord ||
    /^(?:did|does|was|were|had|has|always|usually)$/.test(firstWord.lower) ||
    questionStems.has(conceptOf(firstWord.stem));
  if (!okRest) return null;
  return { actors, hedged: Boolean(lead?.[1]) || clause.hedged };
}

/**
 * RULE 4 - A different person for the same act.
 * "Who locked up that night?" - "Derek locked up." / "I did."
 * Safe because it only runs on "who" questions that ask about the same act,
 * and only when the two answers name people with no overlap ("Derek and I"
 * vs "I did" is not a conflict; "we" is never compared).
 */
function findActorChanges(ctx: Context): Finding[] {
  const findings: Finding[] = [];
  for (const { turn1, turn2, link } of ctx.linkedTurns) {
    if (link < 0.5) continue;
    const q1 = ctx.turnInfo.get(turn1)!;
    const q2 = ctx.turnInfo.get(turn2)!;
    if (!q1.isWho || !q2.isWho || intersect(q1.concepts, q2.concepts).length === 0) continue;
    const lead1 = ctx.clausesByTurn.get(turn1)?.[0];
    const lead2 = ctx.clausesByTurn.get(turn2)?.[0];
    if (!lead1 || !lead2) continue;
    const actor1 = readActor(lead1, q1.concepts);
    const actor2 = readActor(lead2, q2.concepts);
    if (!actor1 || !actor2) continue;
    if (intersect(actor1.actors, actor2.actors).length > 0) continue;
    if (timeframe(ctx, lead1, lead2) === 'conflict') continue;
    const who = (s: Set<string>) => Array.from(s).map((x) => (x === 'witness' ? 'the witness' : titleCase(x))).join(' and ');
    const act = sentenceCase(q1.question.replace(/\?\s*$/, ''));
    findings.push({
      kind: 'ACTOR_CHANGED', a: lead1, b: lead2, type: 'DIRECT', mechanism: 'MUTUALLY_EXCLUSIVE_STATE',
      rank: 8, link,
      topic: act,
      subject: act,
      bridge: null,
      conclusion: `Asked the same "who" question, the witness named ${who(actor1.actors)} the first time and ${who(actor2.actors)} the second.`,
    });
  }
  return findings;
}

/**
 * RULE 5 - Two different ways of making the same trip.
 * "I drove my car to work" / "I took the bus to work".
 * Safe because each clause must name exactly one way of travelling, both
 * must name the same destination, neither may describe a habit ("usually",
 * "most days"), and the occasions must not differ. DIRECT only when the
 * occasion is clearly the same; otherwise INFERENTIAL.
 */
function findTransportChanges(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const travel1 = clauses1.filter((c) => c.transport && c.transportDestination && c.polarity === 'AFFIRMATIVE' && !c.habitual);
  const travel2 = clauses2.filter((c) => c.transport && c.transportDestination && c.polarity === 'AFFIRMATIVE' && !c.habitual);
  for (const a of travel1) {
    for (const b of travel2) {
      if (a.transport === b.transport || a.transportDestination !== b.transportDestination) continue;
      if (a.transport === 'on foot' || b.transport === 'on foot') {
        // "walked" alone is too common ("walked over", "walked the rest of the way") to compare on its own.
        if (!/\bwalked\s+to\b|\bon\s+foot\b/i.test(a.text + ' ' + b.text)) continue;
      }
      const when = timeframe(ctx, a, b);
      if (when === 'conflict') continue;
      const dest = a.transportDestinationText ?? 'there';
      const destPhrase = dest === 'home' ? 'home' : `to ${dest}`;
      findings.push({
        kind: 'TRANSPORT_CHANGED', a, b,
        type: when === 'same' ? 'DIRECT' : 'INFERENTIAL',
        mechanism: 'MUTUALLY_EXCLUSIVE_STATE',
        rank: 7, link: 0.7,
        topic: `How the witness got ${destPhrase}`,
        subject: `the trip ${destPhrase}`,
        bridge: when === 'same' ? null : `Both answers describe the same trip ${destPhrase}.`,
        conclusion: `The same trip ${destPhrase} is described once by ${modeLabel(a.transport!)} and once by ${modeLabel(b.transport!)}.`,
      });
    }
  }
  return findings;
}

function modeLabel(mode: string): string {
  return mode === 'car' ? 'car' : mode === 'on foot' ? 'walking' : mode;
}

/**
 * RULE 6 - Alone, then with someone.
 * "I was alone" / "I was at home with my sister". Requires the same occasion
 * (same date or near-identical questions). INFERENTIAL, because "alone"
 * often covers a shorter moment than the whole occasion - unless both
 * clauses describe the same act ("I closed alone" / "Kayla and I closed
 * together"), which is a flat change of story and so DIRECT.
 */
function findCompanyChanges(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const acts = (c: Clause) => new Set(c.tokens.filter((t) => isContentToken(t) && looksLikeVerb(t, c.tokens)).map((t) => conceptOf(t.stem)));
  const check = (lone: Clause, company: Clause) => {
    if (!lone.alone || !company.companion || company.polarity !== 'AFFIRMATIVE') return;
    if (timeframe(ctx, lone, company) !== 'same') return;
    const { a, b } = ordered(lone, company);
    const who = tidyObject(company.companion);
    const sameAct = intersect(acts(lone), acts(company)).length > 0;
    findings.push({
      kind: 'COMPANY_CHANGED', a, b,
      type: sameAct ? 'DIRECT' : 'INFERENTIAL',
      mechanism: sameAct ? 'MUTUALLY_EXCLUSIVE_STATE' : 'IMPLICIT_INFERENCE',
      rank: 5, link: questionLink(ctx, lone, company),
      topic: 'Whether the witness was alone',
      subject: who,
      bridge: sameAct ? null : `The time the witness spent with ${who} is the time they said they were alone.`,
      conclusion: sameAct
        ? `The same act is described once as done alone and once as done ${who === 'together' ? 'together with someone' : `with ${who}`}.`
        : `One answer says the witness was alone; the other puts ${who} with the witness on the same occasion.`,
    });
  };
  for (const x of clauses1) {
    for (const y of clauses2) {
      check(x, y);
      check(y, x);
    }
  }
  return findings;
}

/**
 * RULE 7 - Asleep at one time, awake later that night.
 * "I went to sleep at 10" / "I was up until midnight watching the game".
 * INFERENTIAL: the everyday assumption is that someone asleep from 10 was not
 * also up at midnight. Only fires when the awake time is after the sleep time.
 */
function findSleepWakeConflicts(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const check = (sleep: Clause, awake: Clause) => {
    if (!sleep.sleepOnset || !awake.awakeLate || sleep.awakeLate || awake.sleepOnset) return;
    if (!sleep.hasFigure || !awake.hasFigure || timeframe(ctx, sleep, awake) === 'conflict') return;
    if (sleep.polarity !== 'AFFIRMATIVE' || awake.polarity !== 'AFFIRMATIVE') return;
    const figures = compareTemporalNumeric(sleep.text, awake.text, sleep.turn.question, awake.turn.question);
    if (figures.domain !== 'TIME' || figures.overlaps !== false || !figures.t1Parsed || !figures.t2Parsed) return;
    const later = (figures.t2Parsed.midpoint - figures.t1Parsed.midpoint + 1440) % 1440;
    if (later <= 0 || later >= 720) return;
    const { a, b } = ordered(sleep, awake);
    findings.push({
      kind: 'SLEEP_WAKE', a, b, type: 'INFERENTIAL', mechanism: 'TEMPORAL_CONFLICT',
      rank: 6, link: 0.6,
      topic: 'When the witness went to sleep',
      subject: 'when the witness went to sleep',
      bridge: `Someone who went to sleep at ${figures.t1Parsed.rawText} was not still awake at ${figures.t2Parsed.rawText} the same night.`,
      conclusion: `Asleep at ${figures.t1Parsed.rawText} and awake at ${figures.t2Parsed.rawText} cannot both describe the same night.`,
    });
  };
  for (const x of clauses1) {
    for (const y of clauses2) {
      check(x, y);
      check(y, x);
    }
  }
  return findings;
}

const WORKPLACE_STEMS = new Set(
  ['office', 'building', 'headquarters', 'floor', 'server', 'lab', 'plant', 'warehouse', 'store', 'branch', 'site', 'campus', 'facility', 'desk', 'work', 'shop', 'clinic', 'hospital'].map(stem),
);
const LEFT_PLACE_RE = /\bleft\s+(?!it\b|them\b|him\b|her\b)/i;
const ENTRY_RE = /\b(?:badged\s+(?:in\s+)?(?:into|in\s+at|at)|(?:was|were)\s+(?:in|at|inside)|entered|walked\s+into|went\s+into|logged\s+in(?:to)?\s+at|signed\s+in\s+at)\s+/i;

function workplaceAfter(clause: Clause, re: RegExp): string | null {
  const m = re.exec(normalizeQuotes(clause.text));
  if (!m) return null;
  const idx = clause.tokens.findIndex((t) => t.start >= (m.index ?? 0) + m[0].length);
  if (idx < 0) return null;
  const obj = readObject(clause.text, clause.tokens, idx);
  const isWorkplace = clause.tokens.slice(idx, idx + 5).some((t) => WORKPLACE_STEMS.has(t.stem));
  return isWorkplace ? obj.text : null;
}

/**
 * RULE 8 - Left the workplace, but placed inside it later the same day.
 * "I left the office at 5:00 PM sharp and drove straight home" / "I badged
 * into the Floor 4 server room at 7:15 PM". Always INFERENTIAL: the witness
 * could have gone back, so the conflict rests on the assumption that leaving
 * meant leaving for the day. Safe because the first clause must say the
 * witness left a workplace at a clock time, the second must put the witness
 * inside a workplace at a clearly later clock time on the same date, and a
 * second answer that admits going "back" is left alone (nothing is hidden).
 */
function findLeftThenInside(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  // Work out each clause's "left <place>" / "inside <place>" once, then pair only those.
  const leftPlaces = new Map<Clause, string>();
  const insidePlaces = new Map<Clause, string>();
  for (const c of [...clauses1, ...clauses2]) {
    if (c.polarity !== 'AFFIRMATIVE' || !c.hasFigure) continue;
    const left = workplaceAfter(c, LEFT_PLACE_RE);
    if (left) leftPlaces.set(c, left);
    const inside = /\b(?:back|returned|again)\b/i.test(c.text) ? null : workplaceAfter(c, ENTRY_RE);
    if (inside) insidePlaces.set(c, inside);
  }
  const check = (left: Clause, inside: Clause) => {
    const leftPlace = leftPlaces.get(left);
    const insidePlace = insidePlaces.get(inside);
    if (!leftPlace || !insidePlace || timeframe(ctx, left, inside) !== 'same') return;
    const figures = compareTemporalNumeric(left.text, inside.text);
    if (figures.domain !== 'TIME' || figures.overlaps !== false || !figures.t1Parsed || !figures.t2Parsed) return;
    const gap = figures.t2Parsed.midpoint - figures.t1Parsed.midpoint;
    if (gap < 30 || gap > 12 * 60) return;
    const { a, b } = ordered(left, inside);
    const from = tidyObject(leftPlace);
    findings.push({
      kind: 'LEFT_THEN_INSIDE', a, b, type: 'INFERENTIAL', mechanism: 'MUTUALLY_EXCLUSIVE_STATE',
      rank: 6, link: Math.max(0.6, questionLink(ctx, left, inside)),
      topic: `Whether the witness went back to ${from}`,
      subject: from,
      bridge: `Leaving ${from} at ${figures.t1Parsed.rawText} meant leaving for the day; the witness did not go back before ${figures.t2Parsed.rawText}.`,
      conclusion: `One answer has the witness leaving ${from} at ${figures.t1Parsed.rawText}; the other puts the witness in ${tidyObject(insidePlace)} at ${figures.t2Parsed.rawText} the same day.`,
    });
  };
  for (const x of clauses1) {
    if (!leftPlaces.has(x) && !insidePlaces.has(x)) continue;
    for (const y of clauses2) {
      check(x, y);
      check(y, x);
    }
  }
  return findings;
}

/**
 * RULE 9 - The same figure given twice (times, amounts, counts, durations).
 * Uses compareTemporalNumeric, which already knows that "around 8" covers
 * "8:05" and "about $2,000" covers "$1,940". Numbers are everywhere in
 * testimony and most pairs of them are about different things, so this rule
 * is deliberately strict. Two figures are compared only when:
 *   - both are answers to questions that ask for the same kind of figure
 *     ("what time" / "what time", "how much" / "what was the total");
 *   - each is the first figure in its answer, i.e. the one that answers the
 *     question ("Around midnight", not "I had to be up at four" after it);
 *   - the two questions closely match once shared names are set aside, so
 *     "When did Building B get its certificate?" is not set against "When
 *     was Building B's podium poured?" - or they share a word and the words
 *     attached to the two numbers match ("$50,000 payment" / "wired $185,000");
 *   - if both numbers carry words ("12,000 board feet", "eleven orders"),
 *     those words match;
 *   - the events are not opposites (leaving vs arriving) and the dates agree.
 * Narrative statements have no questions to anchor a number, so they are
 * never compared here.
 *   - overlapping estimates   -> FALSE_POSITIVE (shown as checked and dismissed)
 *   - clearly different       -> DIRECT, or INFERENTIAL when both are estimates
 */
function findFigureComparisons(ctx: Context, clauses1: readonly Clause[], clauses2: readonly Clause[]): Finding[] {
  const findings: Finding[] = [];
  const answers1 = figureAnswers(ctx, clauses1);
  const answers2 = figureAnswers(ctx, clauses2);
  for (const a of answers1) {
    const qa = ctx.turnInfo.get(a.turn)!;
    for (const b of answers2) {
      const qb = ctx.turnInfo.get(b.turn)!;
      if (figureKind(qa.question) !== figureKind(qb.question)) continue;
      const focus = sharedQuestionFocus(qa, qb);
      if (focus.shared === 0) continue;
      if (eventsOpposed(ctx, a, b) || timeframe(ctx, a, b) === 'conflict') continue;
      const figures = compareTemporalNumeric(a.text, b.text, qa.question, qb.question);
      if (figures.domain === 'NONE' || figures.overlaps === null || !figures.t1Parsed || !figures.t2Parsed) continue;
      const wordsA = wordsAttachedToFigure(a, figures.t1Parsed.rawText);
      const wordsB = wordsAttachedToFigure(b, figures.t2Parsed.rawText);
      const bothCarryWords = wordsA.size > 0 && wordsB.size > 0;
      const wordsMatch = bothCarryWords && intersect(wordsA, wordsB).length > 0;
      if (bothCarryWords && !wordsMatch) continue; // "12,000 board feet" vs "eleven kitchen orders"
      if (focus.ratio < 0.5 && !wordsMatch) continue;
      const link = questionLink(ctx, a, b);
      const topic = figureTopic(qa, qb, figures, a, intersect(qa.concepts, qb.concepts));
      if (figures.overlaps) {
        if (figures.midpointDelta === 0 && figures.t1Parsed.rawText === figures.t2Parsed.rawText) continue;
        findings.push({
          kind: 'FIGURES', a, b, type: 'FALSE_POSITIVE', mechanism: 'APPROXIMATE_VARIANCE',
          rank: 2, link, topic, subject: topic, bridge: null,
          conclusion: `'${figures.t1Parsed.rawText}' and '${figures.t2Parsed.rawText}' are within normal estimating range, so both answers can be true.`,
        });
        continue;
      }
      const hedgedA = a.hedged || figures.t1Parsed.isHedged;
      const hedgedB = b.hedged || figures.t2Parsed.isHedged;
      const bothEstimates = hedgedA && hedgedB;
      const isTime = figures.domain === 'TIME' || figures.domain === 'DATE_ORDER';
      findings.push({
        kind: 'FIGURES', a, b,
        type: bothEstimates ? 'INFERENTIAL' : 'DIRECT',
        mechanism: isTime ? 'TEMPORAL_CONFLICT' : 'QUANTITATIVE_CONFLICT',
        rank: 7, link, topic, subject: topic,
        bridge: bothEstimates ? 'The witness meant both estimates as roughly accurate, so a gap this large is a real change.' : null,
        conclusion: `'${figures.t1Parsed.rawText}' and '${figures.t2Parsed.rawText}' do not overlap even allowing for normal estimating (${figures.summary}).`,
      });
    }
  }
  return findings;
}

/** What kind of figure a question asks for, if any. */
function figureKind(question: string): 'TIME' | 'DURATION' | 'AMOUNT' | 'COUNT' | null {
  if (/\bhow\s+long\b|\bhow\s+(?:many\s+(?:minutes|hours|days|weeks|months|years)|much\s+time)\b/i.test(question)) return 'DURATION';
  if (/\bwhat\s+time\b|\bwhen\s+(?:did|was|were)\b|\btime\s+did\b|\b(?:arrival|departure)\s+time\b/i.test(question)) return 'TIME';
  if (/\bhow\s+much\b|\b(?:amount|total|cost|price|charge|fee)\b/i.test(question)) return 'AMOUNT';
  if (/\bhow\s+many\b/i.test(question)) return 'COUNT';
  return null;
}

/**
 * For each answer to a figure question, the clause holding the first figure:
 * that is the one answering the question. Narrative paragraphs are skipped.
 */
function figureAnswers(ctx: Context, clauses: readonly Clause[]): Clause[] {
  const out: Clause[] = [];
  const seen = new Set<TranscriptTurn>();
  for (const c of clauses) {
    if (seen.has(c.turn) || !c.hasFigure || isNarrative(c)) continue;
    if (figureKind(ctx.turnInfo.get(c.turn)!.question) === null) continue;
    const parsed = compareTemporalNumeric(c.text, c.text);
    if (parsed.domain === 'NONE' || !parsed.t1Parsed) continue; // "no one" is not a figure
    seen.add(c.turn);
    if (!c.isMeta) out.push(c);
  }
  return out;
}

/** Words that only say a figure is wanted ("how long", "the total amount"), not what it is about. */
const FIGURE_QUESTION_FILLER = new Set(['long', 'many', 'much', 'exact', 'exactly', 'actual', 'actually', 'total', 'amount', 'number', 'figure']);

/**
 * How closely two questions match on what they ask about, after setting aside
 * names they share ("Building B") and words that only ask for a figure.
 * `shared` = words in common; `ratio` = shared / the shorter question's words.
 */
function sharedQuestionFocus(qa: TurnInfo, qb: TurnInfo): { shared: number; ratio: number } {
  const names = new Set(sharedEntities(qa.entities, qb.entities).flatMap((e) => e.split(' ').map((w) => conceptOf(stem(w)))));
  const focus = (s: ReadonlySet<string>) => new Set(Array.from(s).filter((w) => !names.has(w) && !FIGURE_QUESTION_FILLER.has(w)));
  const a = focus(qa.concepts);
  const b = focus(qb.concepts);
  const shared = intersect(a, b).length;
  return { shared, ratio: shared / Math.max(1, Math.min(a.size, b.size)) };
}

/** Skipped when looking for the word in front of a number: "deposit of $30,000", "payment was roughly $50,000". */
const BEFORE_FIGURE_SKIP = new Set([
  'about', 'around', 'roughly', 'approximately', 'maybe', 'nearly', 'almost', 'only', 'just', 'exactly', 'some',
  'was', 'were', 'is', 'are', 'be', 'been', 'of', 'at', 'to', 'for', 'a', 'an', 'the', 'came', 'come', 'by', 'until', 'total',
]);

/**
 * The words attached to a figure: what follows it ("12,000 board feet",
 * "11 emails") and the word in front of it ("deposit of $30,000", "wired
 * $185,000"). Empty when nothing is attached ("June 2022", "around 8").
 */
function wordsAttachedToFigure(clause: Clause, rawText: string): Set<string> {
  const out = new Set<string>();
  const at = clause.text.toLowerCase().indexOf(rawText.toLowerCase());
  if (at < 0) return out;
  const end = at + rawText.length;
  const after = clause.tokens.filter((t) => t.start >= end);
  for (const t of after.slice(0, 3)) {
    if (clause.text.slice(end, t.start).includes(',') || FUNCTION_WORDS.has(t.lower)) break;
    if (isContentToken(t)) out.add(conceptOf(t.stem));
  }
  const before = clause.tokens.filter((t) => t.end <= at).reverse();
  for (const t of before.slice(0, 5)) {
    if (BEFORE_FIGURE_SKIP.has(t.lower)) continue;
    if (isContentToken(t)) out.add(conceptOf(t.stem));
    break;
  }
  return out;
}

/** Pairs of events that can carry different times: leaving vs arriving, falling asleep vs waking. */
const OPPOSED_EVENTS: ReadonlyArray<[string, string]> = [
  ['arrive', 'leave'],
  ['sleep', 'wake'],
  ['begin', 'end'],
  ['pay', 'sell'],
  ['buy', 'sell'],
];

/** True when one side is about arriving (say) and the other about leaving, so their times differ by nature. */
function eventsOpposed(ctx: Context, a: Clause, b: Clause): boolean {
  const words = (c: Clause) => new Set([...c.concepts, ...ctx.turnInfo.get(c.turn)!.concepts]);
  const wa = words(a);
  const wb = words(b);
  return OPPOSED_EVENTS.some(
    ([x, y]) => (wa.has(x) && !wa.has(y) && wb.has(y) && !wb.has(x)) || (wa.has(y) && !wa.has(x) && wb.has(x) && !wb.has(y)),
  );
}

/**
 * Topic for a figure: the question itself when it is a short "what time /
 * how many / how much" question ("How many emails did you exchange"),
 * otherwise a label plus the shared word ("Amount for the courier").
 */
function figureTopic(qa: TurnInfo, qb: TurnInfo, figures: IntervalComparisonResult, a: Clause, topicWords: readonly string[]): string {
  for (const question of [qa.question, qb.question]) {
    const short = shortWhQuestion(question);
    if (short) return short;
  }
  // Use the word as the witness said it ("emails"), not its grouped concept ("contact").
  // With no shared answer word, fall back to a word both questions share ("inspection").
  const words = topicWords.length > 0 ? topicWords : intersect(qa.concepts, qb.concepts);
  const candidates = [...a.tokens, ...tokenize(qa.question)];
  const isNoun = (t: Token) => !IRREGULAR_PAST.has(t.lower) && !/ed$/.test(t.lower);
  const surface = candidates.find((t) => isContentToken(t) && isNoun(t) && words.includes(conceptOf(t.stem)))?.lower ?? 'figure';
  const label: Record<string, string> = {
    TIME: `Time given for the ${surface}`,
    DATE_ORDER: `Date given for the ${surface}`,
    CURRENCY: `Amount for the ${surface}`,
    COUNT: `Number of ${surface}`,
    DURATION: `How long the ${surface} took`,
    PERCENTAGE: `Percentage for the ${surface}`,
  };
  return label[figures.domain] ?? `Figure for the ${surface}`;
}

/** "Mr. Morales, ..., what time did you enter the downtown branch?" -> "What time did you enter the downtown branch". */
function shortWhQuestion(question: string, allowWho = false): string | null {
  const pieces = question.split(/[.?!;]\s+|,\s+/).map((p) => p.replace(/[?.!]+$/, '').trim());
  for (const piece of pieces.reverse()) {
    if (!(allowWho ? /^(?:when|what|how|where|who)\b/i : /^(?:when|what|how|where)\b/i).test(piece)) continue;
    let words = piece.split(/\s+/);
    // Drop trailing "on June 14th" / "before the seal was broken" phrases until the question is short enough.
    while (words.length > 8) {
      const lastPrep = words.findLastIndex((w, i) => i >= 3 && /^(?:at|on|in|for|to|of|during|from|with|before|after|while)$/i.test(w));
      if (lastPrep < 3) break;
      words = words.slice(0, lastPrep);
    }
    if (words.length >= 3 && words.length <= 8) return sentenceCase(words.join(' '));
  }
  return null;
}

/** Word pairs from polarity.ts that we trust enough to reuse (see RULE 10). */
const UNEVENTFUL_TERMS = new Set(['none whatsoever', 'completely normal', 'nothing unusual', 'no complications', 'no issues', 'no incident']);
const EVENT_TERMS = new Set(['dropped sharply', 'adverse reaction', 'allergic reaction', 'complication', 'emergency']);

/**
 * RULE 10 - Opposite wording on the same question, using the word lists in
 * polarity.ts ("I don't even know where that is" / "I've driven through
 * that part of town"; "no complications" / "blood pressure dropped sharply").
 * Always INFERENTIAL, because word lists are coarse. Safe because it only
 * runs when the two questions are strongly linked (same named person or
 * place, or near-identical wording), and only for the knowledge, contact and
 * "nothing happened vs something happened" lists. The place and sleep lists
 * are left to RULES 3 and 7, which check the details. Each question is
 * compared only with its few closest re-asks, which also keeps long
 * transcripts fast.
 */
function findOppositeTerms(ctx: Context): Finding[] {
  const findings: Finding[] = [];
  const strong = ctx.linkedTurns.filter(({ turn1, turn2, link }) => {
    const names = sharedEntities(ctx.turnInfo.get(turn1)!.entities, ctx.turnInfo.get(turn2)!.entities);
    return link >= 0.6 || (names.length > 0 && link >= 0.4);
  });
  for (const { turn1, turn2, link } of closestPerQuestion(strong, 3)) {
    const q1 = ctx.turnInfo.get(turn1)!;
    const q2 = ctx.turnInfo.get(turn2)!;
    const names = sharedEntities(q1.entities, q2.entities);
    for (const a of ctx.clausesByTurn.get(turn1) ?? []) {
      for (const b of ctx.clausesByTurn.get(turn2) ?? []) {
        if (a.isMeta || b.isMeta || timeframe(ctx, a, b) === 'conflict') continue;
        const pairs = analyzePolarity(a.text, b.text).matchedAntonymPairs.filter(
          (p) =>
            p.domain === 'Knowledge/Ignorance' ||
            p.domain === 'Solitude/Contact' ||
            (p.domain === 'Action/Authorization' &&
              ((UNEVENTFUL_TERMS.has(p.term1) && EVENT_TERMS.has(p.term2)) || (UNEVENTFUL_TERMS.has(p.term2) && EVENT_TERMS.has(p.term1)))),
        );
        const pair = pairs[0];
        if (!pair) continue;
        const shift = scopeShift(ctx, a, b);
        const omission = pair.domain === 'Action/Authorization';
        const name = names[0] ? titleCase(names[0]) : null;
        findings.push({
          kind: 'OPPOSITE_TERMS', a, b, type: 'INFERENTIAL',
          mechanism: shift.detected ? 'SCOPE_SHIFT_EQUIVOCATION' : omission ? 'OMISSION_CONTRADICTION' : 'IMPLICIT_INFERENCE',
          rank: 4, link,
          topic:
            pair.domain === 'Knowledge/Ignorance'
              ? `What the witness knew${name ? ` about ${name}` : ''}`
              : pair.domain === 'Solitude/Contact'
                ? `Whether the witness was alone${name ? ` or saw ${name}` : ''}`
                : 'Whether anything went wrong',
          subject: name ?? (omission ? 'what happened' : 'the witness'),
          bridge: shift.detected
            ? `The two questions cover the same ground, even though ${shift.detail ?? 'they were worded differently'}.`
            : `'${pair.term1}' and '${pair.term2}' describe the same occasion, so both cannot be true.`,
          conclusion: `The first answer says '${pair.term1}'; the second says '${pair.term2}'.`,
        });
      }
    }
  }
  return findings;
}

// ============================================================================
// 7. SELECTION: one finding per clause, strongest first
// ============================================================================

const TYPE_ORDER: Record<ContradictionType, number> = { DIRECT: 3, INFERENTIAL: 2, FALSE_POSITIVE: 1 };
const MAX_CANDIDATES = 15;

/**
 * Keeps the strongest finding for each clause and each question pair:
 * - a clause is quoted at most once;
 * - a question-and-answer pair gets at most one real finding (one conflict is
 *   usually visible through several clause pairs; we keep the clearest), and
 *   no dismissed figure next to a real finding;
 * - narrative paragraphs (no questions) may hold up to three findings.
 */
function selectFindings(findings: Finding[]): Finding[] {
  const sorted = [...findings].sort(
    (x, y) =>
      TYPE_ORDER[y.type] - TYPE_ORDER[x.type] ||
      y.rank - x.rank ||
      y.link - x.link ||
      x.a.turn.index - y.a.turn.index ||
      x.b.turn.index - y.b.turn.index,
  );
  const usedClauses = new Set<string>();
  const perTurnPair = new Map<string, { active: number; total: number }>();
  const chosen: Finding[] = [];
  for (const f of sorted) {
    if (chosen.length >= MAX_CANDIDATES) break;
    if (usedClauses.has(f.a.id) || usedClauses.has(f.b.id)) continue;
    const key = `${f.a.turn.turnId}|${f.b.turn.turnId}`;
    const counts = perTurnPair.get(key) ?? { active: 0, total: 0 };
    const narrative = isNarrative(f.a) && isNarrative(f.b);
    if (narrative ? counts.total >= 3 : f.type === 'FALSE_POSITIVE' ? counts.total >= 1 : counts.active >= 1) continue;
    usedClauses.add(f.a.id);
    usedClauses.add(f.b.id);
    perTurnPair.set(key, { active: counts.active + (f.type === 'FALSE_POSITIVE' ? 0 : 1), total: counts.total + 1 });
    chosen.push(f);
  }
  // Present in transcript order.
  return chosen.sort((x, y) => x.a.turn.index - y.a.turn.index || x.a.index - y.a.index);
}

// ============================================================================
// 8. WRITING THE CANDIDATE
// ============================================================================

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function sentenceCase(text: string): string {
  const t = text.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function titleCase(text: string): string {
  return text.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** Topic labels are 3-8 plain words. */
function clampTopic(topic: string): string {
  let words = topic.replace(/[?.]+$/, '').replace(/\s+/g, ' ').trim().split(' ');
  if (words.length > 8) {
    words = words.slice(0, 8);
    while (words.length > 3 && /^(?:the|a|an|of|to|at|on|in|for|and|or|with|by)$/i.test(words[words.length - 1])) words.pop();
  }
  const result = sentenceCase(words.join(' '));
  return words.length < 3 ? `Testimony about ${lowerFirst(result)}` : result;
}

/** Page:line citation of the clause itself, e.g. "14:3–4" or "lines 4–5". */
function clauseCitation(clause: Clause): string {
  const lines = clause.transcript.lines.filter(
    (l) => l.turnId === clause.turn.turnId && (l.role === 'ANSWER' || l.role === 'NARRATIVE') && l.cleanText.length > 0,
  );
  let offset = 0;
  const hit = [];
  for (const line of lines) {
    const start = offset;
    const end = offset + line.cleanText.length;
    if (end > clause.start && start < clause.end) hit.push(line);
    offset = end + 1; // lines are joined with one space in turn.answer
  }
  if (hit.length === 0) return clause.turn.citation;
  const first = hit[0];
  const last = hit[hit.length - 1];
  return formatCitation({ pageStart: first.pageNumber, pageEnd: last.pageNumber, lineStart: first.lineNumber, lineEnd: last.lineNumber });
}

function spokenCitation(citation: string): string {
  const m = /^(\d+):(\d+)(?:–(\d+))?$/.exec(citation);
  if (m) return m[3] ? `page ${m[1]}, lines ${m[2]} to ${m[3]}` : `page ${m[1]}, line ${m[2]}`;
  return citation.replace('–', ' to ');
}

function depositionLabel(transcript: ParsedTranscript, ordinal: 'first' | 'second'): string {
  return transcript.metadata.depositionDate ? `the ${transcript.metadata.depositionDate} deposition` : `the ${ordinal} deposition`;
}

function writeCandidate(f: Finding, i: number, ctx: Context): LlmCandidate {
  const witness = ctx.t1.metadata.witnessName ?? ctx.t2.metadata.witnessName ?? 'the witness';
  const dep1 = depositionLabel(ctx.t1, 'first');
  const dep2 = depositionLabel(ctx.t2, 'second');
  const cite1 = clauseCitation(f.a);
  const cite2 = clauseCitation(f.b);
  const topic = clampTopic(f.topic);

  const legalSignificance =
    f.type === 'FALSE_POSITIVE'
      ? 'Not worth raising: the two answers are consistent once ordinary estimating or memory is allowed for. Listed so the check is visible.'
      : f.type === 'DIRECT'
        ? `A plain change of story on ${lowerFirst(topic)}; reading the earlier answer back is enough to show it.`
        : `Usable on ${lowerFirst(topic)}, but only after the witness accepts the link between the two answers${f.bridge ? `: ${lowerFirst(f.bridge.replace(/\.$/, ''))}` : ''}.`;

  const candidate: LlmCandidate = {
    id: `local-${i + 1}`,
    topic,
    t1TurnId: f.a.turn.turnId,
    t2TurnId: f.b.turn.turnId,
    t1Quote: f.a.text,
    t2Quote: f.b.text,
    t1ContextQuestion: f.a.turn.question.trim() || null,
    t2ContextQuestion: f.b.turn.question.trim() || null,
    candidateType: f.type,
    contradictionMechanism: f.mechanism,
    inferenceChain: {
      premise1: `In ${dep1} (${cite1}), ${witness} said: "${f.a.text}".`,
      premise2: `In ${dep2} (${cite2}), ${witness} said: "${f.b.text}".`,
      bridgingAssumption: f.type === 'INFERENTIAL' ? f.bridge : null,
      conflictConclusion: f.conclusion,
    },
    subjectEntity: f.subject,
    legalSignificance,
    impeachmentScript: {
      commit: `In ${dep2} you told us, "${f.b.text}" - that is your testimony, correct?`,
      credit: `You also gave ${dep1} under oath, with a court reporter taking down your answers, and you told the truth that day, correct?`,
      confront: `At ${spokenCitation(cite1)} of ${dep1} you said, "${f.a.text}" - did I read that correctly?`,
    },
  };
  // The schema check guarantees there are no confidence or score fields.
  return LlmCandidateSchema.parse(candidate);
}

// ============================================================================
// PUBLIC ENTRY POINT
// ============================================================================

/**
 * Offline stand-in for the language model: proposes candidate contradictions
 * between two depositions by the same witness, using the rules above. Every
 * quote is an exact clause from a witness answer.
 */
export function extractLocalHeuristicCandidates(
  t1: ParsedTranscript,
  t2: ParsedTranscript,
): LlmCandidate[] {
  if (t1.turns.length === 0 || t2.turns.length === 0) {
    return [];
  }

  const clauses1 = buildClauses(t1, 1);
  const clauses2 = buildClauses(t2, 2);
  const ctx = buildContext(t1, t2, [...clauses1, ...clauses2]);

  const findings: Finding[] = [
    ...findDenialReversals(ctx, [...clauses1, ...clauses2]),
    ...findPresenceReversals(ctx, clauses1, clauses2),
    ...findYesNoReversals(ctx),
    ...findAbsoluteExceptions(ctx, clauses1, clauses2),
    ...findActorChanges(ctx),
    ...findTransportChanges(ctx, clauses1, clauses2),
    ...findCompanyChanges(ctx, clauses1, clauses2),
    ...findSleepWakeConflicts(ctx, clauses1, clauses2),
    ...findLeftThenInside(ctx, clauses1, clauses2),
    ...findFigureComparisons(ctx, clauses1, clauses2),
    ...findOppositeTerms(ctx),
  ];

  return selectFindings(findings).map((f, i) => writeCandidate(f, i, ctx));
}
