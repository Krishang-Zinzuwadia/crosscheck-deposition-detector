import type { AnalysisReport, AnalyzedFinding } from '@/engine/types';

/**
 * The last comparison, kept in sessionStorage so a reload does not throw
 * away a report that took a minute and cost money to make. sessionStorage
 * belongs to this browser tab only and is cleared when the tab is closed;
 * depositions are confidential, so nothing here ever goes to localStorage.
 */
export const SAVED_SESSION_KEY = 'crosscheck:last-comparison:v1';

export interface SavedSession {
  report: AnalysisReport;
  /** The two texts the report was run on, to put back in the inputs. */
  earlier: string;
  later: string;
  /** Set when the report is a built-in example opened from the list. */
  exampleId: string | null;
}

interface StoredSessionV1 {
  v: 1;
  report: AnalysisReport;
  /** null when identical to the report's own copy of the text, to save space. */
  earlier: string | null;
  later: string | null;
  exampleId: string | null;
}

// ---------------------------------------------------------------------------
// Pure parts (tested)
// ---------------------------------------------------------------------------

export function serializeSession(session: SavedSession): string {
  const { report } = session;
  const stored: StoredSessionV1 = {
    v: 1,
    report,
    earlier: session.earlier === report.transcript1.rawText ? null : session.earlier,
    later: session.later === report.transcript2.rawText ? null : session.later,
    exampleId: session.exampleId,
  };
  return JSON.stringify(stored);
}

/** Reads a stored value back. Anything corrupt or in an older shape gives null. */
export function parseSavedSession(raw: string | null | undefined): SavedSession | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.v !== 1) return null;
  if (!isRestorableReport(data.report)) return null;

  const report = data.report;
  const earlier = data.earlier === null ? report.transcript1.rawText : data.earlier;
  const later = data.later === null ? report.transcript2.rawText : data.later;
  if (typeof earlier !== 'string' || typeof later !== 'string') return null;

  return {
    report,
    earlier,
    later,
    exampleId: typeof data.exampleId === 'string' ? data.exampleId : null,
  };
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const FINDING_TYPES = new Set(['DIRECT', 'INFERENTIAL', 'FALSE_POSITIVE']);

function isTranscript(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.rawText === 'string' &&
    isRecord(value.metadata) &&
    Array.isArray(value.lines)
  );
}

function isGrounding(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.verifiedQuote === 'string' &&
    typeof value.charStart === 'number' &&
    typeof value.charEnd === 'number'
  );
}

function isFinding(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { confidence, classification } = value;
  return (
    typeof value.id === 'string' &&
    typeof value.topic === 'string' &&
    FINDING_TYPES.has(value.finalType as string) &&
    isGrounding(value.t1Grounding) &&
    isGrounding(value.t2Grounding) &&
    isRecord(confidence) &&
    typeof confidence.finalScore === 'number' &&
    typeof confidence.impeachmentRationale === 'string' &&
    isRecord(classification) &&
    typeof classification.reason === 'string' &&
    isRecord(value.impeachmentScript)
  );
}

/**
 * A shape check of everything the results screen reads, so a stored report
 * from an older version of CrossCheck is ignored instead of breaking the page.
 */
export function isRestorableReport(value: unknown): value is AnalysisReport {
  return (
    isRecord(value) &&
    typeof value.reportId === 'string' &&
    typeof value.generatedAt === 'string' &&
    isTranscript(value.transcript1) &&
    isTranscript(value.transcript2) &&
    Array.isArray(value.activeFindings) &&
    Array.isArray(value.suppressedFindings) &&
    value.activeFindings.every(isFinding) &&
    value.suppressedFindings.every(isFinding) &&
    isRecord(value.audit) &&
    typeof value.audit.executionMode === 'string'
  );
}

/** A short, stable, non-cryptographic hash (cyrb53), in base 36. */
export function shortHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Identifies a report by its content: the two transcripts and the findings
 * it lists. The same report gives the same value after a reload. Finding ids
 * are numbered per run ("c1", "c2", ...), so the findings are part of the
 * hash: re-running the same depositions and getting a different list gives a
 * new value, and a decision about one finding never lands on another.
 */
export function reportFingerprint(report: AnalysisReport): string {
  const finding = (f: AnalyzedFinding) =>
    `${f.id}\u0001${f.t1Grounding.verifiedQuote}\u0001${f.t2Grounding.verifiedQuote}`;
  return shortHash(
    [
      report.transcript1.rawText,
      report.transcript2.rawText,
      ...report.activeFindings.map(finding),
      '\u0002',
      ...report.suppressedFindings.map(finding),
    ].join('\u0000'),
  );
}

// ---------------------------------------------------------------------------
// Browser storage
// ---------------------------------------------------------------------------

function sessionStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    // Storage can be switched off in the browser.
    return null;
  }
}

/** The saved comparison for this tab, or null. A value that cannot be used is removed. */
export function loadSavedSession(): SavedSession | null {
  const store = sessionStore();
  if (!store) return null;
  try {
    const raw = store.getItem(SAVED_SESSION_KEY);
    const session = parseSavedSession(raw);
    if (raw && !session) store.removeItem(SAVED_SESSION_KEY);
    return session;
  } catch {
    return null;
  }
}

/**
 * Saves the comparison for this tab. Returns false if it could not be kept
 * (for example, too large for the browser's storage). An older saved
 * comparison is then removed, so a reload never brings back the wrong report.
 */
export function saveSession(session: SavedSession): boolean {
  const store = sessionStore();
  if (!store) return false;
  try {
    store.setItem(SAVED_SESSION_KEY, serializeSession(session));
    return true;
  } catch {
    try {
      store.removeItem(SAVED_SESSION_KEY);
    } catch {
      // Nothing more to do.
    }
    return false;
  }
}

export function clearSavedSession(): void {
  try {
    sessionStore()?.removeItem(SAVED_SESSION_KEY);
  } catch {
    // Nothing more to do.
  }
}
