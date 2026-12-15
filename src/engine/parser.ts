import type {
  ParsedTranscript,
  TranscriptLine,
  TranscriptMetadata,
  TranscriptRole,
  TranscriptTurn,
} from './types';

// ============================================================================
// CONSTANTS & REGULAR EXPRESSIONS
// ============================================================================

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const PAGE_HEADER_RE =
  /^\s*(?:[-=*\[\s]{0,6})(?:PAGE|Pg\.?)\s+(\d{1,5})(?:\s+(?:OF|\/)\s+\d{1,5})?(?:[-=*\]\s]{0,6})$/i;

const DIVIDER_RE = /^\s*[-=_*~]{3,}\s*$/;

const PARENTHETICAL_RE = /^\s*\([^)]+\)\s*$/;

const FOOTER_RE =
  /^\s*(?:END\s+OF\s+(?:DEPOSITION|TRANSCRIPT|EXAMINATION)|CERTIFICATE\s+OF\s+(?:SHORTHAND\s+)?REPORTER|REPORTER'?S\s+CERTIFICATE|DEPOSITION\s+CONCLUDED|PROCEEDINGS\s+CONCLUDED)\b/i;

const HEADER_KEYWORD_RE =
  /^\s*(?:(?:VIDEOTAPED|CONTINUED|SWORN|TELEPHONIC|REMOTE)\s+)?(?:DEPOSITION\s+OF|EXAMINATION\s+OF|TESTIMONY\s+OF|TRANSCRIPT\s+OF|DEPOSITION\s+TRANSCRIPT|DIRECT\s+EXAMINATION|CROSS-?EXAMINATION|REDIRECT\s+EXAMINATION|RECROSS-?EXAMINATION|EXAMINATION\s+BY|DATE\s*:|TAKEN(?:\s+ON)?\s*:|CASE(?:\s+NO\.?|\s+NUMBER)?\s*:|DOCKET(?:\s+NO\.?)?\s*:|MATTER\s*:|CAPTION\s*:|APPEARANCES\s*:|FOR\s+THE\s+(?:PLAINTIFF|DEFENDANT|STATE|PEOPLE|RESPONDENT|PETITIONER)\s*:|BEFORE\s*:|LOCATION\s*:|SUPERIOR\s+COURT|IN\s+THE\s+.*COURT|UNITED\s+STATES\s+DISTRICT\s+COURT|STATE\s+OF\s+[A-Z]|COUNTY\s+OF\s+[A-Z]|INDEX\b)/i;

const QUESTION_MARKER_RE = /^(?:Q:(?:\s*(.*))|Q\.(?:\s+(.*)|$)|QUESTION\s*[:.]\s*(.*))$/;

const ANSWER_MARKER_RE = /^(?:A:(?:\s*(.*))|A\.(?:\s+(.*)|$)|ANSWER\s*[:.]\s*(.*))$/;

const BY_EXAMINER_RE =
  /^BY\s+((?:MR|MS|MRS|MISS|DR)\.?\s+[A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*)?)\s*:\s*(.*)$/i;

const WITNESS_SPEAKER_RE = /^(?:THE\s+WITNESS|WITNESS|THE\s+DEPONENT|DEPONENT)\s*:\s*(.*)$/i;

const EXPLICIT_OBJECTION_RE = /^OBJECTION\s*[:,.\s]\s*(.*)$/i;

const COURT_OFFICIAL_RE =
  /^(?:THE\s+COURT|THE\s+REPORTER|COURT\s+REPORTER|THE\s+VIDEOGRAPHER|VIDEOGRAPHER|THE\s+BAILIFF|THE\s+CLERK)\s*:\s*(.*)$/i;

const COUNSEL_SPEAKER_RE =
  /^((?:MR|MS|MRS|MISS|DR)\.\s+[A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*)?|(?:DEFENSE|PLAINTIFF'?S?|OPPOSING|WITNESS'?S?)?\s*COUNSEL|PROSECUTOR|ATTORNEY\s+[A-Z][A-Za-z'.-]*)\s*:\s*(.*)$/i;

const OBJECTION_KEYWORDS_RE =
  /\b(?:objection|object(?:ing|s)?|form|foundation|speculat(?:ion|ive)|asked\s+and\s+answered|leading|compound|vague|ambiguous|hearsay|relevan(?:ce|t)|argumentative|misstates?|assumes\s+facts|move\s+to\s+strike|calls\s+for|lack\s+of\s+foundation|outside\s+the\s+scope|privilege[d]?|instruct(?:ing)?\s+the\s+witness|same\s+objection|narrative|non-?responsive|legal\s+conclusion|overbroad|harassing|badgering)\b/i;

const NON_NAME_PHRASES = new Set([
  'direct examination',
  'cross examination',
  'cross-examination',
  'redirect examination',
  'superior court',
  'district court',
  'united states',
  'exhibit',
  'transcript',
  'deposition',
  'case no',
  'appearances',
]);

// ============================================================================
// CITATION & ELAPSED TIME FORMATTERS
// ============================================================================

export interface CitationFormatOptions {
  pageStart: number | null;
  pageEnd: number | null;
  lineStart: number;
  lineEnd: number;
  turnIndex?: number | null;
  isNarrative?: boolean;
}

/**
 * Formats a formal legal transcript citation:
 * - Page-numbered: `P14:L6–L9`, `P14:L6`, or `P14:L24–P15:L2`
 * - Q/A line-numbered: `Q1/A1 · L4–L5` or `Q1/A1 · L4`
 * - Narrative line-numbered: `L4–L5` or `L4`
 */
export function formatCitation(opts: CitationFormatOptions): string {
  const { pageStart, pageEnd, lineStart, lineEnd, turnIndex = null, isNarrative = false } = opts;

  if (pageStart !== null) {
    if (pageEnd !== null && pageEnd !== pageStart) {
      return `P${pageStart}:L${lineStart}\u2013P${pageEnd}:L${lineEnd}`;
    }
    if (lineStart === lineEnd) {
      return `P${pageStart}:L${lineStart}`;
    }
    return `P${pageStart}:L${lineStart}\u2013L${lineEnd}`;
  }

  const lineSpan = lineStart === lineEnd ? `L${lineStart}` : `L${lineStart}\u2013L${lineEnd}`;
  if (!isNarrative && turnIndex !== null && turnIndex >= 0) {
    const n = turnIndex + 1;
    return `Q${n}/A${n} \u00B7 ${lineSpan}`;
  }
  return lineSpan;
}

function parseStrictIsoDate(iso: string | null): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utcMs;
}

/**
 * Computes a human-readable elapsed duration between two ISO dates
 * (e.g., `"Same day"`, `"10 days apart"`, `"6 months apart"`, `"14 months apart"`).
 */
export function computeElapsedLabel(
  isoDate1: string | null,
  isoDate2: string | null,
): string | null {
  const ms1 = parseStrictIsoDate(isoDate1);
  const ms2 = parseStrictIsoDate(isoDate2);
  if (ms1 === null || ms2 === null) return null;

  const diffDays = Math.round(Math.abs(ms2 - ms1) / 86_400_000);
  if (diffDays === 0) return 'Same day';
  if (diffDays === 1) return '1 day apart';
  if (diffDays < 30) return `${diffDays} days apart`;

  const diffMonths = Math.round(diffDays / 30.4375);
  if (diffMonths <= 1) return '1 month apart';
  if (diffMonths < 24) return `${diffMonths} months apart`;

  const years = Math.floor(diffMonths / 12);
  const remMonths = diffMonths % 12;
  if (remMonths === 0) {
    return `${years} ${years === 1 ? 'year' : 'years'} apart`;
  }
  return `${years} ${years === 1 ? 'year' : 'years'}, ${remMonths} ${
    remMonths === 1 ? 'month' : 'months'
  } apart`;
}

// ============================================================================
// DATE & METADATA EXTRACTION HELPERS
// ============================================================================

interface ExtractedDate {
  isoDate: string;
  humanDate: string;
}

function buildValidatedDate(year: number, month: number, day: number): ExtractedDate | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    isoDate: `${year}-${mm}-${dd}`,
    humanDate: `${MONTH_NAMES[month - 1]} ${day}, ${year}`,
  };
}

function extractDateFromText(text: string): ExtractedDate | null {
  // 1. Month Day, Year (e.g., "March 14, 2023", "Sep 9, 2023", "Sept. 9th, 2023")
  const mdyTextRe =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember|t)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i;
  const mdyText = mdyTextRe.exec(text);
  if (mdyText) {
    const monthKey = mdyText[1].toLowerCase().replace(/\.$/, '');
    const month = MONTH_MAP[monthKey];
    const day = Number(mdyText[2]);
    const year = Number(mdyText[3]);
    if (month !== undefined) {
      const validated = buildValidatedDate(year, month, day);
      if (validated) return validated;
    }
  }

  // 2. Day Month Year (e.g., "14 March 2023", "9 Sep 2023")
  const dmyTextRe =
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember|t)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?,?\s+(\d{4})\b/i;
  const dmyText = dmyTextRe.exec(text);
  if (dmyText) {
    const day = Number(dmyText[1]);
    const monthKey = dmyText[2].toLowerCase().replace(/\.$/, '');
    const month = MONTH_MAP[monthKey];
    const year = Number(dmyText[3]);
    if (month !== undefined) {
      const validated = buildValidatedDate(year, month, day);
      if (validated) return validated;
    }
  }

  // 3. ISO YYYY-MM-DD (e.g., "2023-03-14")
  const isoRe = /\b(\d{4})-(\d{2})-(\d{2})\b/;
  const isoMatch = isoRe.exec(text);
  if (isoMatch) {
    const validated = buildValidatedDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
    );
    if (validated) return validated;
  }

  // 4. Numeric US MM/DD/YYYY or MM-DD-YYYY (e.g., "03/14/2023")
  const slashRe = /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/;
  const slashMatch = slashRe.exec(text);
  if (slashMatch) {
    const validated = buildValidatedDate(
      Number(slashMatch[3]),
      Number(slashMatch[1]),
      Number(slashMatch[2]),
    );
    if (validated) return validated;
  }

  return null;
}

function normalizeWitnessName(raw: string): string | null {
  let cleaned = raw
    .replace(/\s*(?:[\u2014\u2013|]|--|\s-\s).*$/, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s*,?\s*(?:taken\s+on|dated|on\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|transcript\b).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove trailing punctuation except standard abbreviations/initials
  cleaned = cleaned.replace(/[,;:\-]+$/, '').trim();
  if (cleaned.length < 2 || cleaned.length > 80) return null;

  const words = cleaned.split(/\s+/);
  if (words.length === 0 || words.length > 6) return null;

  const lower = cleaned.toLowerCase();
  for (const banned of NON_NAME_PHRASES) {
    if (lower === banned || lower.startsWith(`${banned} `)) return null;
  }

  // Reject full sentences masquerading as names
  if (/[?!]/.test(cleaned)) return null;

  // Title-case if the entire name is ALL CAPS (e.g., "CARLOS MORALES" -> "Carlos Morales")
  const hasLowercase = /[a-z]/.test(cleaned);
  if (!hasLowercase && /[A-Z]/.test(cleaned)) {
    cleaned = words
      .map((w) => {
        if (/^(?:II|III|IV|V|M\.D\.|PH\.D\.|ESQ\.|JR\.|SR\.)$/i.test(w)) {
          return w.toUpperCase() === 'PH.D.' ? 'Ph.D.' : w;
        }
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      })
      .join(' ');
  }

  return cleaned;
}

function looksLikeHeaderWitnessLine(text: string): boolean {
  const match = /^\s*(?:WITNESS|DEPONENT)\s*:\s*(.+)$/i.exec(text);
  if (!match) return false;
  const candidate = match[1].trim();
  if (!candidate || candidate.length > 65 || /[?!]/.test(candidate)) return false;

  // Spoken witness sentences typically contain verbs, pronouns, or > 5 words
  const words = candidate.split(/\s+/);
  if (words.length > 5) return false;
  if (/\b(?:i|i'm|i've|i'd|yes|no|well|um|uh|we|they|it|was|were|did|didn't|do|don't|never|cannot|can't)\b/i.test(candidate)) {
    return false;
  }
  return /^[A-Z]/.test(candidate);
}

function extractWitnessNameFromLines(headerTexts: string[]): string | null {
  // Priority 1: "Deposition of [Name]" / "Examination of [Name]" / "Testimony of [Name]"
  const depOfRe = /(?:DEPOSITION|EXAMINATION|TESTIMONY)\s+OF\s+([^\r\n\u2014\u2013|()]+)/i;
  for (const line of headerTexts) {
    const match = depOfRe.exec(line);
    if (match) {
      const normalized = normalizeWitnessName(match[1]);
      if (normalized) return normalized;
    }
  }

  // Priority 2: "WITNESS: [Name]" or "DEPONENT: [Name]"
  const witnessLabelRe = /^\s*(?:WITNESS|DEPONENT|EXAMINEE)\s*:\s*(.+)$/i;
  for (const line of headerTexts) {
    const match = witnessLabelRe.exec(line);
    if (match && looksLikeHeaderWitnessLine(line)) {
      const normalized = normalizeWitnessName(match[1]);
      if (normalized) return normalized;
    }
  }

  return null;
}

function extractCaseCaptionFromLines(headerTexts: string[]): string | null {
  // Priority 1: Explicit "Case: ..." / "Matter: ..." / "Caption: ..."
  const explicitRe = /^\s*(?:CASE|MATTER|CAPTION|ACTION)\s*:\s*(.+)$/i;
  for (const line of headerTexts) {
    if (/^\s*CASE\s+(?:NO\.?|NUMBER)\s*:/i.test(line)) continue;
    const match = explicitRe.exec(line);
    if (match) {
      const cleaned = match[1]
        .replace(/\s*(?:[\u2014\u2013|]|,?\s*Case\s+No\.?).*$/i, '')
        .trim();
      if (cleaned.length >= 3) return cleaned;
    }
  }

  // Priority 2: "X v. Y" or "X vs. Y"
  const versusRe =
    /\b([A-Z][A-Za-z0-9.,'&\-\s]{1,45}?\s+v(?:s)?\.\s+[A-Z][A-Za-z0-9.,'&\-\s]{1,45}?)(?=\s*(?:[\u2014\u2013|]|--|\(|,?\s*Case\s+No\.?|,?\s*No\.?|,?\s*Docket|$))/;
  for (const line of headerTexts) {
    const match = versusRe.exec(line);
    if (match) {
      const cleaned = match[1].replace(/[,;:\-]+$/, '').trim();
      if (cleaned.length >= 5) return cleaned;
    }
  }

  // Priority 3: "In re <Matter>"
  const inRePattern =
    /\b(In\s+[Rr]e:?\s+[A-Z][A-Za-z0-9.,'&\-\s]{1,50}?)(?=\s*(?:[\u2014\u2013|]|--|\(|,?\s*Case\s+No\.?|,?\s*No\.?|,?\s*Docket|$))/;
  for (const line of headerTexts) {
    const match = inRePattern.exec(line);
    if (match) {
      const cleaned = match[1].replace(/[,;:\-]+$/, '').trim();
      if (cleaned.length >= 5) return cleaned;
    }
  }

  return null;
}

function extractMetadata(headerTexts: string[], label: string): TranscriptMetadata {
  const witnessName = extractWitnessNameFromLines(headerTexts);
  const caseCaption = extractCaseCaptionFromLines(headerTexts);

  let depositionDate: string | null = null;
  let isoDate: string | null = null;

  // Prefer explicit DATE: / TAKEN: lines first, then any header line
  const prioritizedDateLines = [
    ...headerTexts.filter((l) => /^\s*(?:DATE|TAKEN|DEPOSITION|TRANSCRIPT)\b/i.test(l)),
    ...headerTexts,
  ];
  for (const line of prioritizedDateLines) {
    const parsed = extractDateFromText(line);
    if (parsed) {
      depositionDate = parsed.humanDate;
      isoDate = parsed.isoDate;
      break;
    }
  }

  // Build a clean title
  const meaningfulHeaders = headerTexts
    .map((h) => h.trim())
    .filter((h) => h.length > 0 && !PAGE_HEADER_RE.test(h) && !DIVIDER_RE.test(h));

  let title = label;
  const depositionTitleLine = meaningfulHeaders.find((h) =>
    /\b(?:DEPOSITION|EXAMINATION|TRANSCRIPT)\b/i.test(h),
  );
  if (depositionTitleLine && depositionTitleLine.length <= 120) {
    title = depositionTitleLine;
  } else if (witnessName && depositionDate) {
    title = `Deposition of ${witnessName} (${depositionDate})`;
  } else if (witnessName) {
    title = `Deposition of ${witnessName}`;
  } else if (meaningfulHeaders.length > 0 && meaningfulHeaders[0].length <= 100) {
    title = meaningfulHeaders[0];
  }

  return {
    witnessName,
    depositionDate,
    isoDate,
    caseCaption,
    title,
  };
}

// ============================================================================
// RAW LINE SCANNING & MARGIN NUMBER STRIPPING
// ============================================================================

interface RawLineSlice {
  text: string;
  charStart: number;
  charEnd: number;
  physicalLineNumber: number;
}

function splitRawLines(rawText: string): RawLineSlice[] {
  if (rawText.length === 0) return [];

  const slices: RawLineSlice[] = [];
  let lineStart = 0;
  let physicalLineNumber = 1;

  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    if (ch === '\r' || ch === '\n') {
      slices.push({
        text: rawText.slice(lineStart, i),
        charStart: lineStart,
        charEnd: i,
        physicalLineNumber,
      });
      if (ch === '\r' && i + 1 < rawText.length && rawText[i + 1] === '\n') {
        i += 1;
      }
      lineStart = i + 1;
      physicalLineNumber += 1;
    }
  }

  if (lineStart <= rawText.length) {
    // Emit final line unless rawText ended with a newline and there's nothing after it
    if (lineStart < rawText.length) {
      slices.push({
        text: rawText.slice(lineStart),
        charStart: lineStart,
        charEnd: rawText.length,
        physicalLineNumber,
      });
    }
  }

  return slices;
}

interface MarginStripResult {
  marginLineNumber: number | null;
  afterMargin: string;
  contentOffsetInLine: number;
}

const SPEAKER_LOOKAHEAD_RE =
  /^\s*(\d{1,2})\s+(?=(?:Q[:.]|A[:.]|QUESTION\s*[:.]|ANSWER\s*[:.]|BY\s+(?:MR|MS|MRS|MISS|DR)\.?\s+|THE\s+WITNESS\s*:|WITNESS\s*:|THE\s+DEPONENT\s*:|DEPONENT\s*:|(?:MR|MS|MRS|MISS|DR)\.\s+[A-Z]|OBJECTION\b|THE\s+COURT\s*:|THE\s+VIDEOGRAPHER\s*:|COURT\s+REPORTER\s*:))/i;

const WIDE_MARGIN_RE = /^\s*(\d{1,2})(?:\s{2,}|\t)(.*)$/;

const SEQUENTIAL_MARGIN_RE = /^\s*(\d{1,2})\s+(\S.*)$/;

const BLANK_MARGIN_RE = /^\s*(\d{1,2})\s*$/;

function stripMarginLineNumber(
  rawLine: string,
  inPagedContext: boolean,
  lastMarginNum: number | null,
): MarginStripResult {
  // 1. Margin number followed directly by a legal speaker tag (even with 1 space)
  const speakerMatch = SPEAKER_LOOKAHEAD_RE.exec(rawLine);
  if (speakerMatch) {
    const num = Number(speakerMatch[1]);
    if (num >= 1 && num <= 99) {
      const prefixLen = speakerMatch[0].length;
      return {
        marginLineNumber: num,
        afterMargin: rawLine.slice(prefixLen),
        contentOffsetInLine: prefixLen,
      };
    }
  }

  // 2. Margin number followed by 2+ spaces or tab (standard court reporter format)
  const wideMatch = WIDE_MARGIN_RE.exec(rawLine);
  if (wideMatch) {
    const num = Number(wideMatch[1]);
    if (num >= 1 && num <= 99) {
      const rest = wideMatch[2];
      const prefixLen = rawLine.length - rest.length;
      // Avoid stripping leading numbers in prose like "10  % of sales" or "12  pm"
      if (!/^(?:%|am\b|pm\b|a\.m\.|p\.m\.)/i.test(rest.trim())) {
        return {
          marginLineNumber: num,
          afterMargin: rest,
          contentOffsetInLine: prefixLen,
        };
      }
    }
  }

  // 3. Single-space continuation inside an active margin-numbered page
  if (lastMarginNum !== null) {
    const seqMatch = SEQUENTIAL_MARGIN_RE.exec(rawLine);
    if (seqMatch) {
      const num = Number(seqMatch[1]);
      if (num === lastMarginNum + 1 && num <= 40) {
        const rest = seqMatch[2];
        const prefixLen = rawLine.length - rest.length;
        return {
          marginLineNumber: num,
          afterMargin: rest,
          contentOffsetInLine: prefixLen,
        };
      }
    }
  }

  // 4. Empty numbered line inside a paged court transcript
  if (inPagedContext || lastMarginNum !== null) {
    const blankNumMatch = BLANK_MARGIN_RE.exec(rawLine);
    if (blankNumMatch) {
      const num = Number(blankNumMatch[1]);
      if (num >= 1 && num <= 35 && (lastMarginNum === null || num === lastMarginNum + 1)) {
        return {
          marginLineNumber: num,
          afterMargin: '',
          contentOffsetInLine: rawLine.length,
        };
      }
    }
  }

  const leadingSpaces = rawLine.length - rawLine.trimStart().length;
  return {
    marginLineNumber: null,
    afterMargin: rawLine.slice(leadingSpaces),
    contentOffsetInLine: leadingSpaces,
  };
}

// ============================================================================
// FORMAT DETECTION & TURN BUILDER
// ============================================================================

function detectQaTranscript(rawLines: RawLineSlice[]): {
  isQaMode: boolean;
  hasExplicitQaPrefixes: boolean;
} {
  let hasExplicitQa = false;
  let hasWitnessSpeaker = false;
  let hasExaminerOrCounsel = false;
  let witnessLabelCount = 0;

  for (const slice of rawLines) {
    const { afterMargin } = stripMarginLineNumber(slice.text, false, null);
    const trimmed = afterMargin.trim();
    if (!trimmed) continue;

    if (QUESTION_MARKER_RE.test(trimmed) || ANSWER_MARKER_RE.test(trimmed)) {
      hasExplicitQa = true;
    }
    if (BY_EXAMINER_RE.test(trimmed)) {
      hasExaminerOrCounsel = true;
    }
    if (/^(?:THE\s+WITNESS|THE\s+DEPONENT|DEPONENT)\s*:/i.test(trimmed)) {
      hasWitnessSpeaker = true;
    }
    if (/^WITNESS\s*:/i.test(trimmed)) {
      witnessLabelCount += 1;
      if (!looksLikeHeaderWitnessLine(trimmed)) {
        hasWitnessSpeaker = true;
      }
    }
    if (COUNSEL_SPEAKER_RE.test(trimmed)) {
      hasExaminerOrCounsel = true;
    }
  }

  const isQaMode =
    hasExplicitQa ||
    hasWitnessSpeaker ||
    (hasExaminerOrCounsel && witnessLabelCount > 0) ||
    witnessLabelCount >= 2;

  return { isQaMode, hasExplicitQaPrefixes: hasExplicitQa };
}

interface ContentSpan {
  cleanText: string;
  contentCharStart: number;
  contentCharEnd: number;
  lineNumber: number;
  pageNumber: number | null;
}

interface TurnBuilder {
  turnId: string;
  index: number;
  questionSpans: ContentSpan[];
  answerSpans: ContentSpan[];
  objections: string[];
  allLineRefs: Array<{ lineNumber: number; pageNumber: number | null }>;
}

function finalizeTurn(builder: TurnBuilder, isNarrative: boolean): TranscriptTurn {
  const question = builder.questionSpans.map((s) => s.cleanText).join(' ').trim();
  const answer = builder.answerSpans.map((s) => s.cleanText).join(' ').trim();

  const questionCharStart =
    builder.questionSpans.length > 0 ? builder.questionSpans[0].contentCharStart : 0;
  const questionCharEnd =
    builder.questionSpans.length > 0
      ? builder.questionSpans[builder.questionSpans.length - 1].contentCharEnd
      : 0;

  const answerCharStart =
    builder.answerSpans.length > 0 ? builder.answerSpans[0].contentCharStart : 0;
  const answerCharEnd =
    builder.answerSpans.length > 0
      ? builder.answerSpans[builder.answerSpans.length - 1].contentCharEnd
      : 0;

  const spanRefs =
    builder.allLineRefs.length > 0
      ? builder.allLineRefs
      : [...builder.questionSpans, ...builder.answerSpans];

  const firstRef = spanRefs[0];
  const lastRef = spanRefs[spanRefs.length - 1];
  const lineStart = firstRef ? firstRef.lineNumber : 1;
  const lineEnd = lastRef ? lastRef.lineNumber : lineStart;
  const pageStart = firstRef ? firstRef.pageNumber : null;
  const pageEnd = lastRef ? lastRef.pageNumber : pageStart;

  const citation = formatCitation({
    pageStart,
    pageEnd,
    lineStart,
    lineEnd,
    turnIndex: builder.index,
    isNarrative: isNarrative || question.length === 0,
  });

  return {
    turnId: builder.turnId,
    index: builder.index,
    question,
    answer,
    objections: builder.objections,
    questionCharStart,
    questionCharEnd,
    answerCharStart,
    answerCharEnd,
    lineStart,
    lineEnd,
    pageStart,
    pageEnd,
    citation,
  };
}

function computeContentBounds(
  rawLine: string,
  lineCharStart: number,
  cleanText: string,
  minOffsetInLine: number,
): { start: number; end: number } {
  if (cleanText.length === 0) {
    const pos = lineCharStart + Math.min(minOffsetInLine, rawLine.length);
    return { start: pos, end: pos };
  }

  const trimmedEndLen = rawLine.trimEnd().length;
  const candidateStart = trimmedEndLen - cleanText.length;
  if (
    candidateStart >= minOffsetInLine &&
    rawLine.slice(candidateStart, trimmedEndLen) === cleanText
  ) {
    return {
      start: lineCharStart + candidateStart,
      end: lineCharStart + trimmedEndLen,
    };
  }

  const idx = rawLine.indexOf(cleanText, minOffsetInLine);
  if (idx !== -1) {
    return {
      start: lineCharStart + idx,
      end: lineCharStart + idx + cleanText.length,
    };
  }

  const fallbackStart = lineCharStart + Math.min(minOffsetInLine, rawLine.length);
  return {
    start: fallbackStart,
    end: lineCharStart + trimmedEndLen,
  };
}

function normalizeSpeakerKey(name: string): string {
  return name.toUpperCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

// ============================================================================
// MAIN PARSER
// ============================================================================

/**
 * Parses a deposition transcript in any standard legal format (`Q:`/`A:`, `Q.`/`A.`,
 * courtroom `BY MS. X:` / `THE WITNESS:`, page/line-numbered reporter transcripts,
 * or raw narrative fallback) with exact character offsets, isolated counsel objections,
 * metadata extraction, and formal legal citations.
 */
export function parseTranscript(rawText: string, label: string): ParsedTranscript {
  const rawLines = splitRawLines(rawText);

  if (rawText.trim().length === 0) {
    return {
      label,
      rawText,
      metadata: {
        witnessName: null,
        depositionDate: null,
        isoDate: null,
        caseCaption: null,
        title: label,
      },
      lines: [],
      turns: [],
      totalLines: 0,
      totalTurns: 0,
      totalObjections: 0,
    };
  }

  const { isQaMode, hasExplicitQaPrefixes } = detectQaTranscript(rawLines);
  const parsedLines: TranscriptLine[] = [];
  const turnBuilders: TurnBuilder[] = [];
  const headerTexts: string[] = [];

  let currentPage: number | null = null;
  let pageLineCounter = 0;
  let lastMarginNum: number | null = null;
  let totalObjections = 0;

  if (isQaMode) {
    let currentExaminerKey: string | null = null;
    let activeRole: 'NONE' | 'QUESTION' | 'ANSWER' | 'OBJECTION' | 'COLLOQUY' = 'NONE';
    let hasSeenTurn = false;
    let currentTurn: TurnBuilder | null = null;

    const createNewTurn = (): TurnBuilder => {
      const idx = turnBuilders.length;
      const builder: TurnBuilder = {
        turnId: `T${idx + 1}`,
        index: idx,
        questionSpans: [],
        answerSpans: [],
        objections: [],
        allLineRefs: [],
      };
      turnBuilders.push(builder);
      hasSeenTurn = true;
      return builder;
    };

    for (const slice of rawLines) {
      const trimmedRaw = slice.text.trim();

      // 1. Page header marker (e.g., "Page 14", "--- PAGE 14 ---", "PAGE 14 OF 82")
      const pageMatch = PAGE_HEADER_RE.exec(trimmedRaw);
      if (pageMatch) {
        currentPage = Number(pageMatch[1]);
        pageLineCounter = 0;
        lastMarginNum = null;
        parsedLines.push({
          lineNumber: slice.physicalLineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedRaw,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      // 2. Strip optional left-margin line numbers
      const stripped = stripMarginLineNumber(slice.text, currentPage !== null, lastMarginNum);
      if (stripped.marginLineNumber !== null) {
        lastMarginNum = stripped.marginLineNumber;
      }

      const trimmedAfterMargin = stripped.afterMargin.trim();

      // Compute lineNumber for this line
      let lineNumber: number;
      if (stripped.marginLineNumber !== null) {
        lineNumber = stripped.marginLineNumber;
      } else if (currentPage !== null && trimmedAfterMargin.length > 0) {
        pageLineCounter += 1;
        lineNumber = pageLineCounter;
      } else {
        lineNumber = slice.physicalLineNumber;
      }

      // 3. Blank or divider line
      if (trimmedAfterMargin.length === 0 || DIVIDER_RE.test(trimmedAfterMargin)) {
        if (activeRole === 'OBJECTION' || activeRole === 'COLLOQUY') {
          activeRole = 'NONE';
        }
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      // 4. Footer / closing certificate line
      if (FOOTER_RE.test(trimmedAfterMargin)) {
        activeRole = 'NONE';
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      // 5. Parenthetical reporter notes (e.g., "(Exhibit 7 marked for identification.)")
      if (PARENTHETICAL_RE.test(trimmedAfterMargin)) {
        const role: TranscriptRole = hasSeenTurn ? 'COLLOQUY' : 'HEADER';
        if (role === 'HEADER') headerTexts.push(trimmedAfterMargin);
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role,
          turnId: hasSeenTurn && currentTurn ? currentTurn.turnId : null,
        });
        continue;
      }

      // 6. Explicit header metadata lines before any turn begins
      if (!hasSeenTurn) {
        if (
          HEADER_KEYWORD_RE.test(trimmedAfterMargin) ||
          looksLikeHeaderWitnessLine(trimmedAfterMargin) ||
          (extractDateFromText(trimmedAfterMargin) !== null &&
            trimmedAfterMargin.length <= 60 &&
            !QUESTION_MARKER_RE.test(trimmedAfterMargin) &&
            !ANSWER_MARKER_RE.test(trimmedAfterMargin) &&
            !BY_EXAMINER_RE.test(trimmedAfterMargin) &&
            !COUNSEL_SPEAKER_RE.test(trimmedAfterMargin))
        ) {
          headerTexts.push(trimmedAfterMargin);
          parsedLines.push({
            lineNumber,
            pageNumber: currentPage,
            rawText: slice.text,
            cleanText: trimmedAfterMargin,
            charStart: slice.charStart,
            charEnd: slice.charEnd,
            role: 'HEADER',
            turnId: null,
          });
          continue;
        }
      }

      // 7. "BY MR./MS./MRS./DR. X:" examiner marker
      const byExaminerMatch = BY_EXAMINER_RE.exec(trimmedAfterMargin);
      if (byExaminerMatch) {
        currentExaminerKey = normalizeSpeakerKey(byExaminerMatch[1]);
        let remainder = byExaminerMatch[2].trim();

        // Handle inline "BY MS. PATEL: Q. Did you..."
        const nestedQ = QUESTION_MARKER_RE.exec(remainder);
        if (nestedQ) {
          remainder = (nestedQ[1] ?? nestedQ[2] ?? nestedQ[3] ?? '').trim();
        }

        if (remainder.length > 0) {
          currentTurn = createNewTurn();
          const bounds = computeContentBounds(
            slice.text,
            slice.charStart,
            remainder,
            stripped.contentOffsetInLine,
          );
          currentTurn.questionSpans.push({
            cleanText: remainder,
            contentCharStart: bounds.start,
            contentCharEnd: bounds.end,
            lineNumber,
            pageNumber: currentPage,
          });
          currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });
          activeRole = 'QUESTION';
          parsedLines.push({
            lineNumber,
            pageNumber: currentPage,
            rawText: slice.text,
            cleanText: remainder,
            charStart: slice.charStart,
            charEnd: slice.charEnd,
            role: 'QUESTION',
            turnId: currentTurn.turnId,
          });
        } else {
          // Standalone "BY MS. PATEL:" line introducing examination
          activeRole = 'COLLOQUY';
          parsedLines.push({
            lineNumber,
            pageNumber: currentPage,
            rawText: slice.text,
            cleanText: trimmedAfterMargin,
            charStart: slice.charStart,
            charEnd: slice.charEnd,
            role: 'COLLOQUY',
            turnId: null,
          });
        }
        continue;
      }

      // 8. Explicit Q: / Q. / QUESTION: marker
      const qMatch = QUESTION_MARKER_RE.exec(trimmedAfterMargin);
      if (qMatch) {
        const cleanQ = (qMatch[1] ?? qMatch[2] ?? qMatch[3] ?? '').trim();
        currentTurn = createNewTurn();
        if (cleanQ.length > 0) {
          const bounds = computeContentBounds(
            slice.text,
            slice.charStart,
            cleanQ,
            stripped.contentOffsetInLine,
          );
          currentTurn.questionSpans.push({
            cleanText: cleanQ,
            contentCharStart: bounds.start,
            contentCharEnd: bounds.end,
            lineNumber,
            pageNumber: currentPage,
          });
        }
        currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });
        activeRole = 'QUESTION';
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: cleanQ,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'QUESTION',
          turnId: currentTurn.turnId,
        });
        continue;
      }

      // 9. Explicit OBJECTION: marker
      const explicitObjMatch = EXPLICIT_OBJECTION_RE.exec(trimmedAfterMargin);
      if (explicitObjMatch) {
        totalObjections += 1;
        if (currentTurn) {
          currentTurn.objections.push(trimmedAfterMargin);
        }
        activeRole = 'OBJECTION';
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'OBJECTION',
          turnId: currentTurn ? currentTurn.turnId : null,
        });
        continue;
      }

      // 10. Witness answer markers (A:, A., ANSWER:, THE WITNESS:, WITNESS:, DEPONENT:)
      const aMatch = ANSWER_MARKER_RE.exec(trimmedAfterMargin);
      const witnessMatch = !aMatch ? WITNESS_SPEAKER_RE.exec(trimmedAfterMargin) : null;
      if (aMatch || witnessMatch) {
        const cleanA = aMatch
          ? (aMatch[1] ?? aMatch[2] ?? aMatch[3] ?? '').trim()
          : (witnessMatch?.[1] ?? '').trim();

        if (!currentTurn) {
          currentTurn = createNewTurn();
        }

        if (cleanA.length > 0) {
          const bounds = computeContentBounds(
            slice.text,
            slice.charStart,
            cleanA,
            stripped.contentOffsetInLine,
          );
          currentTurn.answerSpans.push({
            cleanText: cleanA,
            contentCharStart: bounds.start,
            contentCharEnd: bounds.end,
            lineNumber,
            pageNumber: currentPage,
          });
        }
        currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });
        activeRole = 'ANSWER';
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: cleanA,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'ANSWER',
          turnId: currentTurn.turnId,
        });
        continue;
      }

      // 11. Court official colloquy (THE COURT:, COURT REPORTER:, THE VIDEOGRAPHER:)
      if (COURT_OFFICIAL_RE.test(trimmedAfterMargin)) {
        activeRole = 'COLLOQUY';
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'COLLOQUY',
          turnId: currentTurn ? currentTurn.turnId : null,
        });
        continue;
      }

      // 12. Named counsel speaker (e.g., "MR. CHEN: Objection, form." or "MS. PATEL: Did you...")
      const counselMatch = COUNSEL_SPEAKER_RE.exec(trimmedAfterMargin);
      if (counselMatch) {
        const speakerKey = normalizeSpeakerKey(counselMatch[1]);
        const spokenText = counselMatch[2].trim();

        // Always isolate objections so they NEVER pollute witness answers
        if (OBJECTION_KEYWORDS_RE.test(spokenText)) {
          totalObjections += 1;
          if (currentTurn) {
            currentTurn.objections.push(trimmedAfterMargin);
          }
          activeRole = 'OBJECTION';
          parsedLines.push({
            lineNumber,
            pageNumber: currentPage,
            rawText: slice.text,
            cleanText: trimmedAfterMargin,
            charStart: slice.charStart,
            charEnd: slice.charEnd,
            role: 'OBJECTION',
            turnId: currentTurn ? currentTurn.turnId : null,
          });
          continue;
        }

        // If transcript does NOT use Q:/Q. markers and this speaker is the examiner
        // (or no examiner is set yet and they are asking a question), treat as QUESTION
        const isDirectExaminerQuestion =
          !hasExplicitQaPrefixes &&
          (currentExaminerKey === speakerKey ||
            (currentExaminerKey === null &&
              (spokenText.endsWith('?') || !hasSeenTurn || activeRole === 'ANSWER')));

        if (isDirectExaminerQuestion) {
          if (currentExaminerKey === null) {
            currentExaminerKey = speakerKey;
          }
          currentTurn = createNewTurn();
          if (spokenText.length > 0) {
            const bounds = computeContentBounds(
              slice.text,
              slice.charStart,
              spokenText,
              stripped.contentOffsetInLine,
            );
            currentTurn.questionSpans.push({
              cleanText: spokenText,
              contentCharStart: bounds.start,
              contentCharEnd: bounds.end,
              lineNumber,
              pageNumber: currentPage,
            });
          }
          currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });
          activeRole = 'QUESTION';
          parsedLines.push({
            lineNumber,
            pageNumber: currentPage,
            rawText: slice.text,
            cleanText: spokenText,
            charStart: slice.charStart,
            charEnd: slice.charEnd,
            role: 'QUESTION',
            turnId: currentTurn.turnId,
          });
          continue;
        }

        // Otherwise counsel banter / instruction ("Go ahead if you know") -> COLLOQUY
        activeRole = 'COLLOQUY';
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'COLLOQUY',
          turnId: currentTurn ? currentTurn.turnId : null,
        });
        continue;
      }

      // 13. Unlabeled continuation or pre-turn header line
      if (!hasSeenTurn) {
        headerTexts.push(trimmedAfterMargin);
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      if (activeRole === 'QUESTION' && currentTurn) {
        const bounds = computeContentBounds(
          slice.text,
          slice.charStart,
          trimmedAfterMargin,
          stripped.contentOffsetInLine,
        );
        currentTurn.questionSpans.push({
          cleanText: trimmedAfterMargin,
          contentCharStart: bounds.start,
          contentCharEnd: bounds.end,
          lineNumber,
          pageNumber: currentPage,
        });
        currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'QUESTION',
          turnId: currentTurn.turnId,
        });
      } else if (activeRole === 'ANSWER' && currentTurn) {
        const bounds = computeContentBounds(
          slice.text,
          slice.charStart,
          trimmedAfterMargin,
          stripped.contentOffsetInLine,
        );
        currentTurn.answerSpans.push({
          cleanText: trimmedAfterMargin,
          contentCharStart: bounds.start,
          contentCharEnd: bounds.end,
          lineNumber,
          pageNumber: currentPage,
        });
        currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'ANSWER',
          turnId: currentTurn.turnId,
        });
      } else if (activeRole === 'OBJECTION') {
        if (currentTurn && currentTurn.objections.length > 0) {
          currentTurn.objections[currentTurn.objections.length - 1] = `${
            currentTurn.objections[currentTurn.objections.length - 1]
          } ${trimmedAfterMargin}`;
        }
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'OBJECTION',
          turnId: currentTurn ? currentTurn.turnId : null,
        });
      } else {
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedAfterMargin,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'COLLOQUY',
          turnId: currentTurn ? currentTurn.turnId : null,
        });
      }
    }
  } else {
    // ========================================================================
    // NARRATIVE PARAGRAPH FALLBACK MODE (No Q/A markers found)
    // ========================================================================
    let currentTurn: TurnBuilder | null = null;
    let seenNarrativeBody = false;

    for (const slice of rawLines) {
      const trimmedRaw = slice.text.trim();

      const pageMatch = PAGE_HEADER_RE.exec(trimmedRaw);
      if (pageMatch) {
        currentPage = Number(pageMatch[1]);
        pageLineCounter = 0;
        lastMarginNum = null;
        currentTurn = null;
        parsedLines.push({
          lineNumber: slice.physicalLineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmedRaw,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      const stripped = stripMarginLineNumber(slice.text, currentPage !== null, lastMarginNum);
      if (stripped.marginLineNumber !== null) {
        lastMarginNum = stripped.marginLineNumber;
      }
      const trimmed = stripped.afterMargin.trim();

      let lineNumber: number;
      if (stripped.marginLineNumber !== null) {
        lineNumber = stripped.marginLineNumber;
      } else if (currentPage !== null && trimmed.length > 0) {
        pageLineCounter += 1;
        lineNumber = pageLineCounter;
      } else {
        lineNumber = slice.physicalLineNumber;
      }

      if (trimmed.length === 0 || DIVIDER_RE.test(trimmed)) {
        currentTurn = null;
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmed,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      // Recognize top-of-document metadata lines before narrative body starts
      const isTopHeader =
        !seenNarrativeBody &&
        (HEADER_KEYWORD_RE.test(trimmed) ||
          looksLikeHeaderWitnessLine(trimmed) ||
          (extractCaseCaptionFromLines([trimmed]) !== null && trimmed.length <= 90) ||
          (extractDateFromText(trimmed) !== null && trimmed.length <= 50));

      if (isTopHeader) {
        headerTexts.push(trimmed);
        parsedLines.push({
          lineNumber,
          pageNumber: currentPage,
          rawText: slice.text,
          cleanText: trimmed,
          charStart: slice.charStart,
          charEnd: slice.charEnd,
          role: 'HEADER',
          turnId: null,
        });
        continue;
      }

      seenNarrativeBody = true;
      if (!currentTurn) {
        const idx = turnBuilders.length;
        currentTurn = {
          turnId: `T${idx + 1}`,
          index: idx,
          questionSpans: [],
          answerSpans: [],
          objections: [],
          allLineRefs: [],
        };
        turnBuilders.push(currentTurn);
      }

      const bounds = computeContentBounds(
        slice.text,
        slice.charStart,
        trimmed,
        stripped.contentOffsetInLine,
      );
      currentTurn.answerSpans.push({
        cleanText: trimmed,
        contentCharStart: bounds.start,
        contentCharEnd: bounds.end,
        lineNumber,
        pageNumber: currentPage,
      });
      currentTurn.allLineRefs.push({ lineNumber, pageNumber: currentPage });

      parsedLines.push({
        lineNumber,
        pageNumber: currentPage,
        rawText: slice.text,
        cleanText: trimmed,
        charStart: slice.charStart,
        charEnd: slice.charEnd,
        role: 'NARRATIVE',
        turnId: currentTurn.turnId,
      });
    }
  }

  const turns = turnBuilders.map((b) => finalizeTurn(b, !isQaMode));
  const metadata = extractMetadata(headerTexts, label);

  return {
    label,
    rawText,
    metadata,
    lines: parsedLines,
    turns,
    totalLines: parsedLines.length,
    totalTurns: turns.length,
    totalObjections,
  };
}
