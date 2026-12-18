import type { IntervalComparisonResult, IntervalDomain, ParsedInterval } from './types';

interface InternalInterval extends ParsedInterval {
  exclusiveMin?: boolean;
  exclusiveMax?: boolean;
  scaleTag?: string;
}

interface TimeMention {
  rawText: string;
  start: number;
  end: number;
  hour: number; // 0..23 if resolved, or 1..12 if ambiguous
  minute: number;
  hasMinutes: boolean;
  meridiem: 'AM' | 'PM' | 'MIDNIGHT' | 'NONE';
  isExact: boolean;
  hedgeCount: number;
}

const WORD_UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const HOUR_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const EXACT_MARKER_REGEX = /\b(?:sharp|exact|exactly|precisely|on\s+the\s+dot)\b/i;

const HEDGE_CUES: readonly RegExp[] = [
  /\bsomewhere\s+around\b/i,
  /\bgive\s+or\s+take\b/i,
  /\bi\s+think\b/i,
  /\bi\s+believe\b/i,
  /\bi\s+guess\b/i,
  /\bapproximately\b/i,
  /\broughly\b/i,
  /\bballpark\b/i,
  /\baround\b/i,
  /\babout\b/i,
  /\bmaybe\b/i,
  /\bperhaps\b/i,
  /\bprobably\b/i,
  /\bor\s+so\b/i,
  /\bish\b/i,
];

const MONTH_META: Record<string, { index: number; startDay: number; days: number }> = {
  january: { index: 0, startDay: 1, days: 31 },
  jan: { index: 0, startDay: 1, days: 31 },
  february: { index: 1, startDay: 32, days: 28 },
  feb: { index: 1, startDay: 32, days: 28 },
  march: { index: 2, startDay: 60, days: 31 },
  mar: { index: 2, startDay: 60, days: 31 },
  april: { index: 3, startDay: 91, days: 30 },
  apr: { index: 3, startDay: 91, days: 30 },
  may: { index: 4, startDay: 121, days: 31 },
  june: { index: 5, startDay: 152, days: 30 },
  jun: { index: 5, startDay: 152, days: 30 },
  july: { index: 6, startDay: 182, days: 31 },
  jul: { index: 6, startDay: 182, days: 31 },
  august: { index: 7, startDay: 213, days: 31 },
  aug: { index: 7, startDay: 213, days: 31 },
  september: { index: 8, startDay: 244, days: 30 },
  sept: { index: 8, startDay: 244, days: 30 },
  sep: { index: 8, startDay: 244, days: 30 },
  october: { index: 9, startDay: 274, days: 31 },
  oct: { index: 9, startDay: 274, days: 31 },
  november: { index: 10, startDay: 305, days: 30 },
  nov: { index: 10, startDay: 305, days: 30 },
  december: { index: 11, startDay: 335, days: 31 },
  dec: { index: 11, startDay: 335, days: 31 },
};

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const SUBDAY_OFFSET: Record<string, number> = {
  morning: 0.25,
  noon: 0.5,
  midday: 0.5,
  afternoon: 0.55,
  evening: 0.75,
  night: 0.9,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) {
    return '∞';
  }
  const rounded = round2(n);
  return Number.isInteger(rounded) ? rounded.toLocaleString('en-US') : rounded.toString();
}

function formatClockMinutes(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute.toString().padStart(2, '0')} ${period}`;
}

function countLocalHedges(
  text: string,
  start: number,
  end: number,
  leftLimit = 0,
  rightLimit = text.length,
): { hedgeCount: number; isExact: boolean } {
  const rawLeft = text.slice(Math.max(leftLimit, start - 36), start);
  // Keep only the segment after the last sentence boundary
  const leftParts = rawLeft.split(/[.!?;]/);
  const leftWindow = leftParts[leftParts.length - 1] ?? '';

  const rawRight = text.slice(end, Math.min(rightLimit, end + 24));
  // Clip right window at sentence or comma boundary so hedges on a subsequent clause don't bleed back
  const rightWindow = (rawRight.split(/[.!?;,]/)[0] ?? '');

  const combined = `${leftWindow} ${rightWindow}`;
  const isExact = EXACT_MARKER_REGEX.test(combined);
  if (isExact) {
    return { hedgeCount: 0, isExact: true };
  }

  let hedgeCount = 0;
  let masked = combined;
  for (const cue of HEDGE_CUES) {
    if (cue.test(masked)) {
      hedgeCount += 1;
      masked = masked.replace(cue, ' ');
    }
  }

  return { hedgeCount, isExact: false };
}

function parseWrittenNumber(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/-/g, ' ');
  if (/^\d+(?:,\d{3})*(?:\.\d+)?$/.test(cleaned)) {
    return Number(cleaned.replace(/,/g, ''));
  }

  const tokens = cleaned.split(/\s+/).filter((t) => t.length > 0 && t !== 'and');
  if (tokens.length === 0) {
    return null;
  }

  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const token of tokens) {
    if (token === 'a' || token === 'an') {
      if (!matchedAny) {
        current = 1;
      }
      continue;
    }
    const unit = WORD_UNITS[token];
    if (unit !== undefined) {
      current += unit;
      matchedAny = true;
    } else if (token === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      matchedAny = true;
    } else if (token === 'thousand' || token === 'grand') {
      total += (current === 0 ? 1 : current) * 1000;
      current = 0;
      matchedAny = true;
    } else if (token === 'million') {
      total += (current === 0 ? 1 : current) * 1_000_000;
      current = 0;
      matchedAny = true;
    } else if (token === 'billion') {
      total += (current === 0 ? 1 : current) * 1_000_000_000;
      current = 0;
      matchedAny = true;
    } else {
      return null;
    }
  }

  return matchedAny ? total + current : null;
}

function normalizeMultiplier(suffix: string | undefined): number {
  if (!suffix) {
    return 1;
  }
  const s = suffix.toLowerCase();
  if (s === 'k' || s === 'thousand' || s === 'grand') {
    return 1_000;
  }
  if (s === 'm' || s === 'mil' || s === 'million') {
    return 1_000_000;
  }
  if (s === 'b' || s === 'billion') {
    return 1_000_000_000;
  }
  return 1;
}

type BoundKind = 'OVER' | 'AT_LEAST' | 'UNDER' | 'AT_MOST' | 'NEARLY' | 'NONE';

function detectLeadingBound(text: string, start: number): BoundKind {
  const rawLeft = text.slice(Math.max(0, start - 28), start);
  const leftParts = rawLeft.split(/[.!?;,]/);
  const left = (leftParts[leftParts.length - 1] ?? '').trim().toLowerCase();

  if (/(?:^|\s)(?:nearly|almost|just\s+under|close\s+to)$/.test(left)) {
    return 'NEARLY';
  }
  if (/(?:^|\s)(?:at\s+least|no\s+less\s+than|minimum\s+of)$/.test(left)) {
    return 'AT_LEAST';
  }
  if (/(?:^|\s)(?:over|more\s+than|above|exceeding|upwards\s+of|greater\s+than)$/.test(left)) {
    return 'OVER';
  }
  if (/(?:^|\s)(?:fewer\s+than|less\s+than|under|below)$/.test(left)) {
    return 'UNDER';
  }
  if (/(?:^|\s)(?:at\s+most|no\s+more\s+than|up\s+to|maximum\s+of)$/.test(left)) {
    return 'AT_MOST';
  }
  return 'NONE';
}

function applyQuantityBoundsAndTolerance(
  value: number,
  rawText: string,
  domain: Exclude<IntervalDomain, 'NONE'>,
  unit: string,
  bound: BoundKind,
  hedgeCount: number,
  isExact: boolean,
  minHedgeTolerance = 0,
): InternalInterval {
  if (bound === 'OVER') {
    return {
      rawText,
      domain,
      min: value,
      max: Infinity,
      midpoint: value,
      toleranceApplied: 0,
      unit,
      isHedged: false,
      isExact: false,
      exclusiveMin: true,
    };
  }
  if (bound === 'AT_LEAST') {
    return {
      rawText,
      domain,
      min: value,
      max: Infinity,
      midpoint: value,
      toleranceApplied: 0,
      unit,
      isHedged: false,
      isExact: false,
    };
  }
  if (bound === 'UNDER') {
    return {
      rawText,
      domain,
      min: 0,
      max: value,
      midpoint: round2(value / 2),
      toleranceApplied: 0,
      unit,
      isHedged: false,
      isExact: false,
      exclusiveMax: true,
    };
  }
  if (bound === 'AT_MOST') {
    return {
      rawText,
      domain,
      min: 0,
      max: value,
      midpoint: round2(value / 2),
      toleranceApplied: 0,
      unit,
      isHedged: false,
      isExact: false,
    };
  }
  if (bound === 'NEARLY') {
    const lower = round2(Math.max(0, value * 0.85));
    const tol = round2(value - lower);
    return {
      rawText,
      domain,
      min: lower,
      max: value,
      midpoint: round2((lower + value) / 2),
      toleranceApplied: tol,
      unit,
      isHedged: true,
      isExact: false,
    };
  }

  const isHedged = !isExact && hedgeCount > 0;
  const tol = isHedged ? round2(Math.max(minHedgeTolerance, value * 0.15)) : 0;
  const min = round2(Math.max(0, value - tol));
  const max = round2(value + tol);

  return {
    rawText,
    domain,
    min,
    max,
    midpoint: round2(value),
    toleranceApplied: tol,
    unit,
    isHedged,
    isExact: isExact || !isHedged,
  };
}

// ============================================================================
// 1. CURRENCY PARSER
// ============================================================================

function parseCurrency(text: string, allowBareMonetaryIdioms: boolean): InternalInterval | null {
  const candidates: Array<{
    start: number;
    end: number;
    rawText: string;
    value: number;
  }> = [];

  // $50,000, $50k, $1.5 million, €200, £50
  const symbolRegex =
    /[$€£]\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*(k|thousand|m|mil|million|b|billion|grand))?(?![a-zA-Z0-9])/gi;
  let m: RegExpExecArray | null = symbolRegex.exec(text);
  while (m !== null) {
    const base = Number(m[1].replace(/,/g, ''));
    const mult = normalizeMultiplier(m[2]);
    candidates.push({
      start: m.index,
      end: m.index + m[0].length,
      rawText: m[0].trim(),
      value: base * mult,
    });
    m = symbolRegex.exec(text);
  }

  // "50 thousand dollars", "200 dollars", "50 grand", "two hundred dollars"
  const wordMoneyRegex =
    /\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?|(?:half\s+a|a\s+quarter|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine|hundred|thousand|million|billion))*)[\s-]+(?:(thousand|million|billion|grand)\s+)?(dollars|bucks|usd|grand)\b/gi;
  m = wordMoneyRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!candidates.some((c) => start < c.end && end > c.start)) {
      const rawNum = m[1].toLowerCase().trim();
      let val: number | null = null;
      if (rawNum === 'half a' && m[2]?.toLowerCase() === 'million') {
        val = 500_000;
      } else if (rawNum === 'half a' && m[2]?.toLowerCase() === 'thousand') {
        val = 500;
      } else {
        const parsed = parseWrittenNumber(rawNum);
        if (parsed !== null) {
          const mult = m[3].toLowerCase() === 'grand' ? 1_000 : normalizeMultiplier(m[2]);
          val = parsed * mult;
        }
      }
      if (val !== null) {
        candidates.push({ start, end, rawText: m[0].trim(), value: val });
      }
    }
    m = wordMoneyRegex.exec(text);
  }

  // "half a million" / "a quarter million" / "a million" (especially when partner has explicit $)
  const idiomRegex = /\b(half\s+a\s+million|a\s+quarter\s+million|a\s+million|one\s+million)\b/gi;
  m = idiomRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const phrase = m[1].toLowerCase().replace(/\s+/g, ' ');
    const isStrongIdiom = phrase === 'half a million' || phrase === 'a quarter million';
    if (
      (isStrongIdiom || allowBareMonetaryIdioms) &&
      !candidates.some((c) => start < c.end && end > c.start)
    ) {
      const val =
        phrase === 'half a million'
          ? 500_000
          : phrase === 'a quarter million'
            ? 250_000
            : 1_000_000;
      candidates.push({ start, end, rawText: m[0].trim(), value: val });
    }
    m = idiomRegex.exec(text);
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => a.start - b.start);

  const intervals: InternalInterval[] = candidates.map((cand, idx) => {
    const leftLimit = idx > 0 ? candidates[idx - 1].end : 0;
    const rightLimit = idx + 1 < candidates.length ? candidates[idx + 1].start : text.length;
    const bound = detectLeadingBound(text, cand.start);
    const { hedgeCount, isExact } = countLocalHedges(text, cand.start, cand.end, leftLimit, rightLimit);
    return applyQuantityBoundsAndTolerance(
      cand.value,
      cand.rawText,
      'CURRENCY',
      'USD',
      bound,
      hedgeCount,
      isExact,
    );
  });

  return mergeIntervals(intervals);
}

// ============================================================================
// 2. PERCENTAGE PARSER
// ============================================================================

function parsePercentage(text: string): InternalInterval | null {
  const candidates: Array<{ start: number; end: number; rawText: string; value: number }> = [];

  const pctRegex =
    /\b(\d+(?:\.\d+)?)\s*(?:%|percent\b)|\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|twenty-five|thirty|forty|fifty|sixty|seventy|seventy-five|eighty|ninety|a\s+hundred|one\s+hundred)\s+percent\b/gi;
  let m: RegExpExecArray | null = pctRegex.exec(text);
  while (m !== null) {
    const val = m[1] !== undefined ? Number(m[1]) : parseWrittenNumber(m[2] ?? '');
    if (val !== null) {
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        rawText: m[0].trim(),
        value: val,
      });
    }
    m = pctRegex.exec(text);
  }

  if (candidates.length === 0) {
    return null;
  }

  const intervals = candidates.map((cand, idx) => {
    const leftLimit = idx > 0 ? candidates[idx - 1].end : 0;
    const rightLimit = idx + 1 < candidates.length ? candidates[idx + 1].start : text.length;
    const bound = detectLeadingBound(text, cand.start);
    const { hedgeCount, isExact } = countLocalHedges(text, cand.start, cand.end, leftLimit, rightLimit);
    return applyQuantityBoundsAndTolerance(
      cand.value,
      cand.rawText,
      'PERCENTAGE',
      '%',
      bound,
      hedgeCount,
      isExact,
      1,
    );
  });

  return mergeIntervals(intervals);
}

// ============================================================================
// 3. DURATION PARSER
// ============================================================================

interface RawDuration {
  start: number;
  end: number;
  rawText: string;
  minutes: number;
  granularity: 'sec' | 'min' | 'days';
  bound: BoundKind;
  hedgeCount: number;
  isExact: boolean;
}

function extractRawDurations(text: string): RawDuration[] {
  const found: Array<{
    start: number;
    end: number;
    rawText: string;
    minutes: number;
    granularity: 'sec' | 'min' | 'days';
  }> = [];

  // Spoken idioms first
  const idiomPatterns: Array<{ regex: RegExp; minutes: number; granularity: 'sec' | 'min' | 'days' }> = [
    { regex: /\b(?:an?\s+)?hour\s+and\s+a\s+half\b/gi, minutes: 90, granularity: 'min' },
    { regex: /\bone\s+and\s+a\s+half\s+hours\b/gi, minutes: 90, granularity: 'min' },
    { regex: /\b(?:a\s+)?half\s+(?:an\s+)?hour\b/gi, minutes: 30, granularity: 'min' },
    { regex: /\b(?:a\s+)?quarter\s+(?:of\s+an\s+)?hour\b/gi, minutes: 15, granularity: 'min' },
    { regex: /\b(?:a\s+)?couple\s+(?:of\s+)?hours\b/gi, minutes: 120, granularity: 'min' },
    { regex: /\b(?:a\s+)?couple\s+(?:of\s+)?minutes\b/gi, minutes: 2, granularity: 'min' },
    { regex: /\b(?:a\s+)?couple\s+(?:of\s+)?days\b/gi, minutes: 2 * 1440, granularity: 'days' },
    { regex: /\b(?:a\s+)?couple\s+(?:of\s+)?weeks\b/gi, minutes: 14 * 1440, granularity: 'days' },
    { regex: /\b(?:a\s+)?couple\s+(?:of\s+)?months\b/gi, minutes: 60 * 1440, granularity: 'days' },
  ];

  for (const spec of idiomPatterns) {
    const re = new RegExp(spec.regex.source, spec.regex.flags);
    let m: RegExpExecArray | null = re.exec(text);
    while (m !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (!found.some((f) => start < f.end && end > f.start)) {
        found.push({
          start,
          end,
          rawText: m[0].trim(),
          minutes: spec.minutes,
          granularity: spec.granularity,
        });
      }
      m = re.exec(text);
    }
  }

  // Standard <number/word> <unit>
  const unitRegex =
    /\b(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|ninety|hundred|(?:twenty|thirty|forty|fifty)[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))\s+(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?)\b/gi;
  let m: RegExpExecArray | null = unitRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!found.some((f) => start < f.end && end > f.start)) {
      const numStr = m[1].toLowerCase().trim();
      const val = numStr === 'a' || numStr === 'an' ? 1 : parseWrittenNumber(numStr);
      const unitRaw = m[2].toLowerCase();
      if (val !== null) {
        let minutes = val;
        let granularity: 'sec' | 'min' | 'days' = 'min';
        if (unitRaw.startsWith('sec')) {
          minutes = val / 60;
          granularity = 'sec';
        } else if (unitRaw.startsWith('min')) {
          minutes = val;
          granularity = 'min';
        } else if (unitRaw.startsWith('hour') || unitRaw.startsWith('hr')) {
          minutes = val * 60;
          granularity = 'min';
        } else if (unitRaw.startsWith('day')) {
          minutes = val * 1440;
          granularity = 'days';
        } else if (unitRaw.startsWith('week') || unitRaw.startsWith('wk')) {
          minutes = val * 7 * 1440;
          granularity = 'days';
        } else if (unitRaw.startsWith('month') || unitRaw.startsWith('mo')) {
          minutes = val * 30 * 1440;
          granularity = 'days';
        } else if (unitRaw.startsWith('year') || unitRaw.startsWith('yr')) {
          minutes = val * 365 * 1440;
          granularity = 'days';
        }
        found.push({
          start,
          end,
          rawText: m[0].trim(),
          minutes,
          granularity,
        });
      }
    }
    m = unitRegex.exec(text);
  }

  found.sort((a, b) => a.start - b.start);

  return found.map((item, idx) => {
    const leftLimit = idx > 0 ? found[idx - 1].end : 0;
    const rightLimit = idx + 1 < found.length ? found[idx + 1].start : text.length;
    const bound = detectLeadingBound(text, item.start);
    const { hedgeCount, isExact } = countLocalHedges(text, item.start, item.end, leftLimit, rightLimit);
    return {
      ...item,
      bound,
      hedgeCount,
      isExact,
    };
  });
}

function buildDurationInterval(raws: RawDuration[], targetUnit: 'sec' | 'min' | 'days'): InternalInterval {
  const divisor = targetUnit === 'sec' ? 1 / 60 : targetUnit === 'days' ? 1440 : 1;
  const intervals = raws.map((item) => {
    const scaled = round2(item.minutes / divisor);
    return applyQuantityBoundsAndTolerance(
      scaled,
      item.rawText,
      'DURATION',
      targetUnit,
      item.bound,
      item.hedgeCount,
      item.isExact,
    );
  });
  return mergeIntervals(intervals);
}

// ============================================================================
// 4. CLOCK TIME PARSER
// ============================================================================

const EVENING_CONTEXT_REGEX =
  /\b(?:p\.?m\.?|evening|night|tonight|midnight|sleep|asleep|sleeping|bed|bedtime|dinner|supper|late)\b/i;
const MORNING_CONTEXT_REGEX = /\b(?:a\.?m\.?|morning|breakfast|dawn|sunrise|rounds|wake|woke)\b/i;
const AFTERNOON_CONTEXT_REGEX = /\b(?:afternoon|lunch|noon|midday)\b/i;

const NON_TIME_FOLLOWING_UNIT =
  /^\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?|dollars?|bucks?|grand|thousand|million|billion|hundred|percent|%|emails?|messages?|calls?|people|persons?|times?|miles?|feet|ft|meters?|mg|ml|kg|lbs?|floor|floors?|dozen|st\b|nd\b|rd\b|th\b|k\b)/i;

const NON_TIME_PRECEDING_NOUN =
  /\b(?:floor|suite|room|exhibit|page|line|section|chapter|part|item|step|building|unit|apt|apartment|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+$/i;

function extractTimeMentions(text: string): TimeMention[] {
  const rawMentions: Array<Omit<TimeMention, 'isExact' | 'hedgeCount'>> = [];

  const overlapsExisting = (start: number, end: number): boolean =>
    rawMentions.some((r) => start < r.end && end > r.start);

  // 1. Spoken relative times: "half past 9", "quarter to 8", "quarter past 8"
  const relativeRegex =
    /\b(half\s+past|(?:a\s+)?quarter\s+(?:past|after|to|of|till|before))\s+(1[0-2]|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s*(a\.?m\.?|p\.?m\.?))?\b/gi;
  let m: RegExpExecArray | null = relativeRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const relation = m[1].toLowerCase();
      const rawH = m[2].toLowerCase();
      const parsedH = /^\d+$/.test(rawH) ? Number(rawH) : HOUR_WORDS[rawH];
      const merRaw = m[3]?.toLowerCase().replace(/\./g, '') ?? '';
      const meridiem: TimeMention['meridiem'] =
        merRaw === 'am' ? 'AM' : merRaw === 'pm' ? 'PM' : 'NONE';

      if (parsedH !== undefined) {
        let hour = parsedH;
        let minute = 0;
        if (relation.includes('half')) {
          minute = 30;
        } else if (relation.includes('past') || relation.includes('after')) {
          minute = 15;
        } else {
          hour = parsedH === 1 ? 12 : parsedH - 1;
          minute = 45;
        }
        rawMentions.push({
          rawText: m[0].trim(),
          start,
          end,
          hour,
          minute,
          hasMinutes: true,
          meridiem,
        });
      }
    }
    m = relativeRegex.exec(text);
  }

  // 2. Named times: midnight, noon, midday
  const namedRegex = /\b(midnight|noon|midday)\b/gi;
  m = namedRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const word = m[1].toLowerCase();
      if (word === 'midnight') {
        rawMentions.push({
          rawText: m[0].trim(),
          start,
          end,
          hour: 0,
          minute: 0,
          hasMinutes: true,
          meridiem: 'MIDNIGHT',
        });
      } else {
        rawMentions.push({
          rawText: m[0].trim(),
          start,
          end,
          hour: 12,
          minute: 0,
          hasMinutes: true,
          meridiem: 'PM',
        });
      }
    }
    m = namedRegex.exec(text);
  }

  // 3. Explicit HH:MM with optional AM/PM
  const hhmmRegex = /(?<![\d$€£.,])\b([01]?\d|2[0-3]):([0-5]\d)(?:\s*(a\.?m\.?|p\.?m\.?))?(?![a-zA-Z0-9:])/gi;
  m = hhmmRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const hour = Number(m[1]);
      const minute = Number(m[2]);
      const merRaw = m[3]?.toLowerCase().replace(/\./g, '') ?? '';
      const meridiem: TimeMention['meridiem'] =
        merRaw === 'am' ? 'AM' : merRaw === 'pm' ? 'PM' : hour >= 13 ? 'PM' : 'NONE';
      rawMentions.push({
        rawText: m[0].trim(),
        start,
        end,
        hour,
        minute,
        hasMinutes: true,
        meridiem,
      });
    }
    m = hhmmRegex.exec(text);
  }

  // 4. Bare hour with explicit AM/PM or o'clock ("7pm", "8 AM", "7 o'clock", "eight o'clock")
  const hourMeridiemRegex =
    /(?<![\d$€£.,])\b(1[0-2]|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(a\.?m\.?|p\.?m\.?|o['’]?clock)(?![a-zA-Z0-9])/gi;
  m = hourMeridiemRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const rawH = m[1].toLowerCase();
      const hour = /^\d+$/.test(rawH) ? Number(rawH) : HOUR_WORDS[rawH];
      const suffix = m[2].toLowerCase().replace(/[.]/g, '');
      const meridiem: TimeMention['meridiem'] =
        suffix === 'am' ? 'AM' : suffix === 'pm' ? 'PM' : 'NONE';
      if (hour !== undefined) {
        rawMentions.push({
          rawText: m[0].trim(),
          start,
          end,
          hour,
          minute: 0,
          hasMinutes: false,
          meridiem,
        });
      }
    }
    m = hourMeridiemRegex.exec(text);
  }

  // 5. Spoken hour + minutes ("seven thirty", "eight fifteen", "nine forty-five")
  const spokenMinRegex =
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(fifteen|thirty|forty[\s-]+five)(?:\s*(a\.?m\.?|p\.?m\.?))?\b/gi;
  m = spokenMinRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const hour = HOUR_WORDS[m[1].toLowerCase()];
      const minWord = m[2].toLowerCase();
      const minute = minWord === 'fifteen' ? 15 : minWord === 'thirty' ? 30 : 45;
      const merRaw = m[3]?.toLowerCase().replace(/\./g, '') ?? '';
      const meridiem: TimeMention['meridiem'] =
        merRaw === 'am' ? 'AM' : merRaw === 'pm' ? 'PM' : 'NONE';
      if (hour !== undefined) {
        rawMentions.push({
          rawText: m[0].trim(),
          start,
          end,
          hour,
          minute,
          hasMinutes: true,
          meridiem,
        });
      }
    }
    m = spokenMinRegex.exec(text);
  }

  // 6. Bare hour preceded by temporal cue ("around 8", "at 8", "Around 10", "maybe 9")
  const bareCueRegex =
    /\b(?:at|around|about|by|before|after|until|til|till|from|to|between|maybe|roughly|approximately|nearly|probably)\s+(?:(?:maybe|around|about)\s+)?(1[0-2]|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi;
  m = bareCueRegex.exec(text);
  while (m !== null) {
    const numStr = m[1];
    const numStart = m.index + m[0].lastIndexOf(numStr);
    const numEnd = numStart + numStr.length;

    if (!overlapsExisting(numStart, numEnd)) {
      const before = text.slice(Math.max(0, numStart - 20), numStart);
      const after = text.slice(numEnd, numEnd + 24);
      const isCurrency = /[$€£]\s*$/.test(before);
      const isNonTimeBefore = NON_TIME_PRECEDING_NOUN.test(before);
      const isNonTimeAfter = NON_TIME_FOLLOWING_UNIT.test(after);
      const isDecimalOrComma = /^[.,]\d/.test(after);

      if (!isCurrency && !isNonTimeBefore && !isNonTimeAfter && !isDecimalOrComma) {
        const rawH = numStr.toLowerCase();
        const hour = /^\d+$/.test(rawH) ? Number(rawH) : HOUR_WORDS[rawH];
        if (hour !== undefined) {
          rawMentions.push({
            rawText: numStr,
            start: numStart,
            end: numEnd,
            hour,
            minute: 0,
            hasMinutes: false,
            meridiem: 'NONE',
          });
        }
      }
    }
    m = bareCueRegex.exec(text);
  }

  rawMentions.sort((a, b) => a.start - b.start);

  // Propagate trailing AM/PM across ranges like "2:00 to 4:30 PM" or "2:00–4:30 PM"
  for (let i = 0; i + 1 < rawMentions.length; i += 1) {
    const curr = rawMentions[i];
    const next = rawMentions[i + 1];
    if (curr.meridiem === 'NONE' && (next.meridiem === 'AM' || next.meridiem === 'PM')) {
      const between = text.slice(curr.end, next.start).trim().toLowerCase();
      if (/^(?:to|-|–|\u2014|through|until|til|till|or|and)$/.test(between)) {
        if (curr.hour <= next.hour || curr.hour === 12) {
          curr.meridiem = next.meridiem;
        } else {
          curr.meridiem = next.meridiem === 'PM' ? 'AM' : 'PM';
        }
      }
    }
  }

  return rawMentions.map((item, idx) => {
    const leftLimit = idx > 0 ? rawMentions[idx - 1].end : 0;
    const rightLimit = idx + 1 < rawMentions.length ? rawMentions[idx + 1].start : text.length;
    const { hedgeCount, isExact } = countLocalHedges(text, item.start, item.end, leftLimit, rightLimit);
    return {
      ...item,
      hedgeCount,
      isExact,
    };
  });
}

function resolveClockMinutes(
  mention: TimeMention,
  eveningBias: boolean,
  afternoonBias: boolean,
  anchorMinute: number | null,
): number {
  if (mention.meridiem === 'MIDNIGHT') {
    return eveningBias || (anchorMinute !== null && anchorMinute >= 720) ? 1440 : 0;
  }

  if (mention.meridiem === 'AM') {
    const h = mention.hour === 12 ? 0 : mention.hour;
    return h * 60 + mention.minute;
  }

  if (mention.meridiem === 'PM') {
    if (mention.hour >= 13) {
      return mention.hour * 60 + mention.minute;
    }
    const h = mention.hour === 12 ? 12 : mention.hour + 12;
    return h * 60 + mention.minute;
  }

  // Ambiguous bare hour 1..12
  if (eveningBias && mention.hour >= 1 && mention.hour <= 11) {
    return (mention.hour + 12) * 60 + mention.minute;
  }
  if (afternoonBias && mention.hour >= 1 && mention.hour <= 6) {
    return (mention.hour + 12) * 60 + mention.minute;
  }
  if (anchorMinute !== null && mention.hour >= 1 && mention.hour <= 12) {
    const amCandidate = (mention.hour === 12 ? 0 : mention.hour) * 60 + mention.minute;
    const pmCandidate = (mention.hour === 12 ? 12 : mention.hour + 12) * 60 + mention.minute;
    const amDist = Math.min(
      Math.abs(amCandidate - anchorMinute),
      1440 - Math.abs(amCandidate - anchorMinute),
    );
    const pmDist = Math.min(
      Math.abs(pmCandidate - anchorMinute),
      1440 - Math.abs(pmCandidate - anchorMinute),
    );
    return pmDist < amDist ? pmCandidate : amCandidate;
  }

  return mention.hour * 60 + mention.minute;
}

function buildClockInterval(
  mentions: TimeMention[],
  eveningBias: boolean,
  afternoonBias: boolean,
  anchorMinute: number | null,
): InternalInterval {
  const expanded = mentions.map((mention) => {
    const center = resolveClockMinutes(mention, eveningBias, afternoonBias, anchorMinute);
    let tol: number;
    if (mention.isExact) {
      tol = 0;
    } else if (mention.hedgeCount >= 2) {
      tol = 20;
    } else if (mention.hedgeCount === 1) {
      tol = 15;
    } else if (mention.hasMinutes) {
      tol = 0;
    } else {
      tol = 5;
    }

    return {
      rawText: mention.rawText,
      min: center - tol,
      max: center + tol,
      tol,
      isHedged: !mention.isExact && mention.hedgeCount > 0,
      isExact: mention.isExact || (mention.hedgeCount === 0 && mention.hasMinutes),
    };
  });

  const min = Math.min(...expanded.map((e) => e.min));
  const max = Math.max(...expanded.map((e) => e.max));
  const midpoint = round2((min + max) / 2);
  const toleranceApplied = Math.max(...expanded.map((e) => e.tol));

  return {
    rawText: expanded.map((e) => e.rawText).join(' – '),
    domain: 'TIME',
    min,
    max,
    midpoint,
    toleranceApplied,
    unit: 'min',
    isHedged: expanded.some((e) => e.isHedged),
    isExact: expanded.every((e) => e.isExact),
  };
}

// ============================================================================
// 5. DATE & CHRONOLOGY ORDER PARSER
// ============================================================================

type OrderConstraint = 'AFTER' | 'NOT_UNTIL' | 'BEFORE' | 'BY' | 'NONE';

function detectDateOrderConstraint(text: string, start: number): OrderConstraint {
  const rawLeft = text.slice(Math.max(0, start - 32), start);
  const leftParts = rawLeft.split(/[.!?;,]/);
  const left = (leftParts[leftParts.length - 1] ?? '').trim().toLowerCase();

  if (/(?:^|\s)(?:not\s+until\s+after|until\s+after|after|following|subsequent\s+to)$/.test(left)) {
    return 'AFTER';
  }
  if (/(?:^|\s)(?:not\s+until|no\s+earlier\s+than|until|since|starting)$/.test(left)) {
    return 'NOT_UNTIL';
  }
  if (/(?:^|\s)(?:before|prior\s+to|earlier\s+than)$/.test(left)) {
    return 'BEFORE';
  }
  if (/(?:^|\s)(?:no\s+later\s+than|by)$/.test(left)) {
    return 'BY';
  }
  return 'NONE';
}

function parseDateOrder(text: string): InternalInterval | null {
  // Scale A: Month + optional Day ("September 15", "after October", "November 3rd")
  const monthRegex =
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?)?\b/gi;
  let m: RegExpExecArray | null = monthRegex.exec(text);
  while (m !== null) {
    const rawMonth = m[1];
    const dayStr = m[2];
    const start = m.index;
    const constraint = detectDateOrderConstraint(text, start);

    // Guard against lowercase modal verb "may" without a day or date constraint
    if (
      rawMonth.toLowerCase() === 'may' &&
      rawMonth !== 'May' &&
      dayStr === undefined &&
      constraint === 'NONE'
    ) {
      m = monthRegex.exec(text);
      continue;
    }

    const meta = MONTH_META[rawMonth.toLowerCase()];
    if (meta !== undefined) {
      const dayNum = dayStr !== undefined ? Number(dayStr) : null;
      if (dayNum !== null && (dayNum < 1 || dayNum > 31)) {
        m = monthRegex.exec(text);
        continue;
      }
      const dateMin = dayNum !== null ? meta.startDay + dayNum - 1 : meta.startDay;
      const dateMax = dayNum !== null ? dateMin : meta.startDay + meta.days - 1;

      return buildDateConstraintInterval(
        m[0].trim(),
        dateMin,
        dateMax,
        constraint,
        'MONTH_DATE',
      );
    }

    m = monthRegex.exec(text);
  }

  // Scale B: Weekday + optional sub-day ("Monday morning", "Sunday evening")
  const weekdayRegex =
    /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)(?:\s+(morning|noon|midday|afternoon|evening|night))?\b/gi;
  m = weekdayRegex.exec(text);
  if (m !== null) {
    const dayIdx = WEEKDAY_INDEX[m[1].toLowerCase()];
    const subDay = m[2] ? SUBDAY_OFFSET[m[2].toLowerCase()] : null;
    const start = m.index;
    const constraint = detectDateOrderConstraint(text, start);

    if (dayIdx !== undefined) {
      const dateMin = subDay !== null ? dayIdx + subDay : dayIdx;
      const dateMax = subDay !== null ? dayIdx + subDay : dayIdx + 0.99;
      return buildDateConstraintInterval(
        m[0].trim(),
        dateMin,
        dateMax,
        constraint,
        'WEEKDAY',
      );
    }
  }

  return null;
}

function buildDateConstraintInterval(
  rawDate: string,
  dateMin: number,
  dateMax: number,
  constraint: OrderConstraint,
  scaleTag: 'MONTH_DATE' | 'WEEKDAY',
): InternalInterval {
  if (constraint === 'AFTER') {
    return {
      rawText: `after ${rawDate}`,
      domain: 'DATE_ORDER',
      min: dateMax,
      max: Infinity,
      midpoint: dateMax,
      toleranceApplied: 0,
      unit: 'days',
      isHedged: false,
      isExact: true,
      exclusiveMin: true,
      scaleTag,
    };
  }
  if (constraint === 'NOT_UNTIL') {
    return {
      rawText: `not until ${rawDate}`,
      domain: 'DATE_ORDER',
      min: dateMin,
      max: Infinity,
      midpoint: dateMin,
      toleranceApplied: 0,
      unit: 'days',
      isHedged: false,
      isExact: true,
      scaleTag,
    };
  }
  if (constraint === 'BEFORE') {
    return {
      rawText: `before ${rawDate}`,
      domain: 'DATE_ORDER',
      min: 0,
      max: dateMin,
      midpoint: dateMin,
      toleranceApplied: 0,
      unit: 'days',
      isHedged: false,
      isExact: true,
      exclusiveMax: true,
      scaleTag,
    };
  }
  if (constraint === 'BY') {
    return {
      rawText: `by ${rawDate}`,
      domain: 'DATE_ORDER',
      min: 0,
      max: dateMax,
      midpoint: dateMax,
      toleranceApplied: 0,
      unit: 'days',
      isHedged: false,
      isExact: true,
      scaleTag,
    };
  }

  return {
    rawText: rawDate,
    domain: 'DATE_ORDER',
    min: dateMin,
    max: dateMax,
    midpoint: round2((dateMin + dateMax) / 2),
    toleranceApplied: 0,
    unit: 'days',
    isHedged: false,
    isExact: true,
    scaleTag,
  };
}

// ============================================================================
// 6. COUNT PARSER
// ============================================================================

const COUNT_DISQUALIFY_AFTER =
  /^\s*(?:a\.?m\.?|p\.?m\.?|o['’]?clock|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?|dollars?|bucks?|usd|percent|%|mg\b|ml\b|kg\b|lbs?\b|st\b|nd\b|rd\b|th\b|-\s*floor)/i;

const COUNT_DISQUALIFY_BEFORE =
  /(?:[$€£]\s*|\b(?:floor|suite|room|exhibit|page|line|section|chapter|street|st\.|ave\.|avenue|road|rd\.|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+)$/i;

function parseCount(text: string): InternalInterval | null {
  const candidates: Array<{
    start: number;
    end: number;
    rawText: string;
    value: number;
    fixedRange?: [number, number];
  }> = [];

  const overlapsExisting = (start: number, end: number): boolean =>
    candidates.some((c) => start < c.end && end > c.start);

  // Idiomatic counts
  const idiomPatterns: Array<{
    regex: RegExp;
    value: number;
    fixedRange?: [number, number];
  }> = [
    { regex: /\bhalf\s+a\s+dozen\b/gi, value: 6 },
    { regex: /\btwo\s+dozen\b/gi, value: 24 },
    { regex: /\b(?:a\s+)?dozen\b/gi, value: 12 },
    { regex: /\b(?:a\s+)?couple(?:\s+of)?\b/gi, value: 2 },
    { regex: /\ba\s+pair(?:\s+of)?\b/gi, value: 2 },
    { regex: /\ba\s+few\b/gi, value: 3.5, fixedRange: [2, 5] },
    { regex: /\bseveral\b/gi, value: 5, fixedRange: [3, 7] },
  ];

  for (const spec of idiomPatterns) {
    const re = new RegExp(spec.regex.source, spec.regex.flags);
    let m: RegExpExecArray | null = re.exec(text);
    while (m !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const after = text.slice(end, end + 24);
      if (!overlapsExisting(start, end) && !COUNT_DISQUALIFY_AFTER.test(after)) {
        candidates.push({
          start,
          end,
          rawText: m[0].trim(),
          value: spec.value,
          fixedRange: spec.fixedRange,
        });
      }
      m = re.exec(text);
    }
  }

  // Numeric digits (excluding times HH:MM, years 1900-2099, currencies, dosages, ordinals)
  const digitRegex = /(?<![\d:.$€£])\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\b(?!:\d)/g;
  let m: RegExpExecArray | null = digitRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const before = text.slice(Math.max(0, start - 24), start);
      const after = text.slice(end, end + 24);
      const val = Number(m[1].replace(/,/g, ''));
      const looksLikeYear = Number.isInteger(val) && val >= 1900 && val <= 2099;

      if (
        !looksLikeYear &&
        !COUNT_DISQUALIFY_BEFORE.test(before) &&
        !COUNT_DISQUALIFY_AFTER.test(after)
      ) {
        candidates.push({
          start,
          end,
          rawText: m[0].trim(),
          value: val,
        });
      }
    }
    m = digitRegex.exec(text);
  }

  // Written numbers ("zero emails", "eleven", "twenty-five", "a hundred")
  const writtenRegex =
    /\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|a\s+hundred|one\s+hundred|a\s+thousand|one\s+thousand)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\b/gi;
  m = writtenRegex.exec(text);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!overlapsExisting(start, end)) {
      const before = text.slice(Math.max(0, start - 24), start);
      const after = text.slice(end, end + 24);
      if (!COUNT_DISQUALIFY_BEFORE.test(before) && !COUNT_DISQUALIFY_AFTER.test(after)) {
        const val = parseWrittenNumber(m[0]);
        if (val !== null) {
          candidates.push({
            start,
            end,
            rawText: m[0].trim(),
            value: val,
          });
        }
      }
    }
    m = writtenRegex.exec(text);
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => a.start - b.start);

  const intervals = candidates.map((cand, idx): InternalInterval => {
    if (cand.fixedRange) {
      return {
        rawText: cand.rawText,
        domain: 'COUNT',
        min: cand.fixedRange[0],
        max: cand.fixedRange[1],
        midpoint: cand.value,
        toleranceApplied: round2((cand.fixedRange[1] - cand.fixedRange[0]) / 2),
        unit: 'count',
        isHedged: true,
        isExact: false,
      };
    }
    const leftLimit = idx > 0 ? candidates[idx - 1].end : 0;
    const rightLimit = idx + 1 < candidates.length ? candidates[idx + 1].start : text.length;
    const bound = detectLeadingBound(text, cand.start);
    const { hedgeCount, isExact } = countLocalHedges(text, cand.start, cand.end, leftLimit, rightLimit);
    return applyQuantityBoundsAndTolerance(
      cand.value,
      cand.rawText,
      'COUNT',
      'count',
      bound,
      hedgeCount,
      isExact,
      1,
    );
  });

  return mergeIntervals(intervals);
}

// ============================================================================
// INTERVAL MERGING & COMPARISON HELPERS
// ============================================================================

function mergeIntervals(intervals: InternalInterval[]): InternalInterval {
  if (intervals.length === 1) {
    return intervals[0];
  }

  const first = intervals[0];
  const min = Math.min(...intervals.map((i) => i.min));
  const max = Math.max(...intervals.map((i) => i.max));
  const midpoint = Number.isFinite(max) ? round2((min + max) / 2) : min;
  const toleranceApplied = Math.max(...intervals.map((i) => i.toleranceApplied));

  return {
    rawText: intervals.map((i) => i.rawText).join(' – '),
    domain: first.domain,
    min,
    max,
    midpoint,
    toleranceApplied,
    unit: first.unit,
    isHedged: intervals.some((i) => i.isHedged),
    isExact: intervals.every((i) => i.isExact),
    exclusiveMin: intervals.some((i) => i.min === min && i.exclusiveMin),
    exclusiveMax: intervals.some((i) => i.max === max && i.exclusiveMax),
    scaleTag: first.scaleTag,
  };
}

function toPublicInterval(interval: InternalInterval): ParsedInterval {
  return {
    rawText: interval.rawText,
    domain: interval.domain,
    min: interval.min,
    max: interval.max,
    midpoint: interval.midpoint,
    toleranceApplied: interval.toleranceApplied,
    unit: interval.unit,
    isHedged: interval.isHedged,
    isExact: interval.isExact,
  };
}

function checkLinearOverlap(
  a: InternalInterval,
  b: InternalInterval,
): { overlaps: boolean; gapValue: number } {
  if (a.max < b.min) {
    return { overlaps: false, gapValue: round2(b.min - a.max) };
  }
  if (b.max < a.min) {
    return { overlaps: false, gapValue: round2(a.min - b.max) };
  }
  // Touching boundary with exclusivity (e.g., "fewer than 10" vs "10", or "after Monday morning" vs "Monday morning")
  if (a.max === b.min && (a.exclusiveMax || b.exclusiveMin)) {
    return { overlaps: false, gapValue: 0 };
  }
  if (b.max === a.min && (b.exclusiveMax || a.exclusiveMin)) {
    return { overlaps: false, gapValue: 0 };
  }
  return { overlaps: true, gapValue: 0 };
}

function computeLinearSeverity(
  a: InternalInterval,
  b: InternalInterval,
  gapValue: number,
): number {
  const denom = Math.max(
    1,
    Math.min(
      Number.isFinite(a.midpoint) && a.midpoint > 0 ? a.midpoint : Math.max(a.min, 1),
      Number.isFinite(b.midpoint) && b.midpoint > 0 ? b.midpoint : Math.max(b.min, 1),
    ),
  );
  const ratio = gapValue / denom;
  const exactBonus = a.isExact || b.isExact ? 0.12 : 0;
  const score = Math.min(1.0, Math.max(0.35, 0.35 + Math.min(0.55, ratio * 0.6) + exactBonus));
  return round2(score);
}

function buildLinearComparison(a: InternalInterval, b: InternalInterval): IntervalComparisonResult {
  const { overlaps, gapValue } = checkLinearOverlap(a, b);
  const midpointDelta = round2(Math.abs(b.midpoint - a.midpoint));
  const toleranceUsed = round2(a.toleranceApplied + b.toleranceApplied);

  if (overlaps) {
    let summary: string;
    if (midpointDelta === 0) {
      summary = `Exact equivalence (0 ${a.unit} delta between '${a.rawText}' and '${b.rawText}')`;
    } else if (toleranceUsed > 0) {
      summary = `${formatNumber(midpointDelta)} ${a.unit} variance inside ±${formatNumber(toleranceUsed)} ${a.unit} tolerance window`;
    } else {
      summary = `Compatible intervals ('${a.rawText}' overlaps '${b.rawText}')`;
    }

    return {
      domain: a.domain,
      t1Parsed: toPublicInterval(a),
      t2Parsed: toPublicInterval(b),
      overlaps: true,
      gapValue: 0,
      midpointDelta,
      toleranceUsed,
      unit: a.unit,
      summary,
      severityScore: 0,
    };
  }

  const severityScore =
    a.domain === 'DATE_ORDER' ? 0.85 : computeLinearSeverity(a, b, gapValue);

  const summary =
    a.domain === 'DATE_ORDER'
      ? `Chronology conflict: '${a.rawText}' is disjoint from '${b.rawText}'`
      : `${formatNumber(gapValue)} ${a.unit} disjoint gap (${formatNumber(midpointDelta)} ${a.unit} midpoint shift) between '${a.rawText}' and '${b.rawText}'`;

  return {
    domain: a.domain,
    t1Parsed: toPublicInterval(a),
    t2Parsed: toPublicInterval(b),
    overlaps: false,
    gapValue,
    midpointDelta,
    toleranceUsed,
    unit: a.unit,
    summary,
    severityScore,
  };
}

function compareClockIntervals(a: InternalInterval, b: InternalInterval): IntervalComparisonResult {
  const shifts = [0, 1440, -1440];
  let bestShift = 0;
  let bestGap = Infinity;
  let bestMidDelta = Infinity;

  for (const shift of shifts) {
    const bMin = b.min + shift;
    const bMax = b.max + shift;
    const bMid = b.midpoint + shift;
    const gap = Math.max(0, a.min - bMax, bMin - a.max);
    const midDelta = Math.abs(bMid - a.midpoint);

    if (gap < bestGap || (gap === bestGap && midDelta < bestMidDelta)) {
      bestGap = gap;
      bestMidDelta = midDelta;
      bestShift = shift;
    }
  }

  const alignedB: InternalInterval = {
    ...b,
    min: b.min + bestShift,
    max: b.max + bestShift,
    midpoint: b.midpoint + bestShift,
  };

  const overlaps = bestGap === 0;
  const gapValue = round2(bestGap);
  const midpointDelta = round2(bestMidDelta);
  const toleranceUsed = round2(a.toleranceApplied + b.toleranceApplied);

  if (overlaps) {
    let summary: string;
    if (midpointDelta === 0) {
      summary = `Exact clock-time equivalence ('${a.rawText}' and '${b.rawText}')`;
    } else if (toleranceUsed > 0) {
      const hedgedSource = a.toleranceApplied >= b.toleranceApplied ? a : b;
      summary = `${formatNumber(midpointDelta)} min variance inside '${hedgedSource.rawText}' (±${formatNumber(hedgedSource.toleranceApplied)}m) tolerance window`;
    } else {
      summary = `Overlapping time ranges (${formatNumber(midpointDelta)} min midpoint delta)`;
    }

    return {
      domain: 'TIME',
      t1Parsed: toPublicInterval(a),
      t2Parsed: toPublicInterval(alignedB),
      overlaps: true,
      gapValue: 0,
      midpointDelta,
      toleranceUsed,
      unit: 'min',
      summary,
      severityScore: 0,
    };
  }

  const exactBonus = a.isExact || b.isExact ? 0.12 : 0;
  const severityScore = round2(
    Math.min(1.0, Math.max(0.35, 0.35 + (gapValue / 90) * 0.55 + exactBonus)),
  );

  const rangeA = `[${formatClockMinutes(a.min)}–${formatClockMinutes(a.max)}]`;
  const rangeB = `[${formatClockMinutes(alignedB.min)}–${formatClockMinutes(alignedB.max)}]`;
  const summary = `${formatNumber(gapValue)} min disjoint gap (${formatNumber(midpointDelta)} min midpoint shift) between ${rangeA} and ${rangeB}`;

  return {
    domain: 'TIME',
    t1Parsed: toPublicInterval(a),
    t2Parsed: toPublicInterval(alignedB),
    overlaps: false,
    gapValue,
    midpointDelta,
    toleranceUsed,
    unit: 'min',
    summary,
    severityScore,
  };
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Deterministic temporal and numeric interval tolerance comparator.
 * Evaluates Currency, Percentage, Duration, Clock Time (with midnight wrap-around
 * and AM/PM context resolution), Date/Chronology Ordering, and Counts.
 */
export function compareTemporalNumeric(
  quote1: string,
  quote2: string,
  context1?: string | null,
  context2?: string | null,
): IntervalComparisonResult {
  const q1 = quote1 ?? '';
  const q2 = quote2 ?? '';

  // 1. CURRENCY
  const hasExplicitCurrency1 = /[$€£]|\b(?:dollars?|bucks|usd|grand)\b/i.test(q1);
  const hasExplicitCurrency2 = /[$€£]|\b(?:dollars?|bucks|usd|grand)\b/i.test(q2);
  const curr1 = parseCurrency(q1, hasExplicitCurrency2);
  const curr2 = parseCurrency(q2, hasExplicitCurrency1);
  if (curr1 !== null && curr2 !== null) {
    return buildLinearComparison(curr1, curr2);
  }

  // 2. PERCENTAGE
  const pct1 = parsePercentage(q1);
  const pct2 = parsePercentage(q2);
  if (pct1 !== null && pct2 !== null) {
    return buildLinearComparison(pct1, pct2);
  }

  // 3. DURATION
  const rawDur1 = extractRawDurations(q1);
  const rawDur2 = extractRawDurations(q2);
  if (rawDur1.length > 0 && rawDur2.length > 0) {
    const allGrans = [...rawDur1, ...rawDur2].map((d) => d.granularity);
    let targetUnit: 'sec' | 'min' | 'days' = 'min';
    if (allGrans.every((g) => g === 'sec')) {
      targetUnit = 'sec';
    } else if (allGrans.every((g) => g === 'days')) {
      targetUnit = 'days';
    }
    const dur1 = buildDurationInterval(rawDur1, targetUnit);
    const dur2 = buildDurationInterval(rawDur2, targetUnit);
    return buildLinearComparison(dur1, dur2);
  }

  // 4. CLOCK TIME
  const timeMentions1 = extractTimeMentions(q1);
  const timeMentions2 = extractTimeMentions(q2);
  if (timeMentions1.length > 0 && timeMentions2.length > 0) {
    const combinedContext = `${q1} ${q2} ${context1 ?? ''} ${context2 ?? ''}`;
    const hasEvening = EVENING_CONTEXT_REGEX.test(combinedContext);
    const hasMorning = MORNING_CONTEXT_REGEX.test(combinedContext);
    const hasAfternoon = AFTERNOON_CONTEXT_REGEX.test(combinedContext);

    const eveningBias = hasEvening && !hasMorning;
    const afternoonBias = hasAfternoon && !hasMorning && !hasEvening;

    // Look for an explicit AM/PM mention to anchor ambiguous bare hours
    const allMentions = [...timeMentions1, ...timeMentions2];
    const explicitMention = allMentions.find((tm) => tm.meridiem === 'AM' || tm.meridiem === 'PM');
    const anchorMinute =
      explicitMention !== undefined
        ? resolveClockMinutes(explicitMention, eveningBias, afternoonBias, null)
        : null;

    const t1Interval = buildClockInterval(timeMentions1, eveningBias, afternoonBias, anchorMinute);
    const t2Interval = buildClockInterval(timeMentions2, eveningBias, afternoonBias, anchorMinute);
    return compareClockIntervals(t1Interval, t2Interval);
  }

  // 5. DATE / CHRONOLOGY ORDER
  const date1 = parseDateOrder(q1);
  const date2 = parseDateOrder(q2);
  if (date1 !== null && date2 !== null && date1.scaleTag === date2.scaleTag) {
    return buildLinearComparison(date1, date2);
  }

  // 6. COUNT
  const count1 = parseCount(q1);
  const count2 = parseCount(q2);
  if (count1 !== null && count2 !== null) {
    return buildLinearComparison(count1, count2);
  }

  return {
    domain: 'NONE',
    t1Parsed: null,
    t2Parsed: null,
    overlaps: null,
    gapValue: 0,
    midpointDelta: 0,
    toleranceUsed: 0,
    unit: '',
    summary: 'No comparable temporal or numeric intervals detected.',
    severityScore: 0,
  };
}
