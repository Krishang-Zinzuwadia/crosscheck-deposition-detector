import { describe, expect, it } from 'vitest';
import { getSampleCaseById } from '@/data/sampleCases';
import { runVerificationPipeline } from '@/engine/pipeline';
import { MAX_TRANSCRIPT_CHARS, type AnalysisReport, type SampleCase } from '@/engine/types';
import { provenanceNote, rebuttalCopy, reportEngine } from '@/lib/format';
import { LIMIT_PHRASE, approxPages, overLimitNote, sizeProblem } from '@/lib/limits';
import { OFFLINE_NOTICE, buildPlainTextReport } from '@/lib/reportText';
import { buildReview, parseOverrides, reviewStorageKey } from '@/lib/review';
import {
  isRestorableReport,
  parseSavedSession,
  reportFingerprint,
  serializeSession,
  shortHash,
} from '@/lib/session';
import { RECORDED_EXAMPLES } from '@/server/recordedExamples';

const CASE_ID = 'mercer-v-st-jude';

function sampleCase(): SampleCase {
  const sample = getSampleCaseById(CASE_ID);
  if (!sample) throw new Error(`Sample case not found: ${CASE_ID}`);
  return sample;
}

/** A real report built from the recorded model output for one example. */
function buildReport(
  executionMode: AnalysisReport['audit']['executionMode'] = 'live_openai',
  modelUsed: string | null = 'gpt-test-model',
): AnalysisReport {
  const sample = sampleCase();
  const recorded = RECORDED_EXAMPLES[CASE_ID];
  return runVerificationPipeline({
    transcript1: sample.transcript1,
    transcript2: sample.transcript2,
    candidates: recorded.candidates,
    defenseRebuttals: recorded.rebuttals,
    executionMode,
    modelUsed,
  });
}

const roundTrip = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('size limit', () => {
  it('states the engine limit in characters and rough pages', () => {
    expect(MAX_TRANSCRIPT_CHARS).toBe(250_000);
    expect(approxPages(MAX_TRANSCRIPT_CHARS)).toBe(150);
    expect(LIMIT_PHRASE).toBe('up to 250,000 characters, about 150 pages');
  });

  it('allows text exactly at the limit and flags one character over', () => {
    const atLimit = 'a'.repeat(MAX_TRANSCRIPT_CHARS);
    const over = 'a'.repeat(MAX_TRANSCRIPT_CHARS + 1);
    expect(sizeProblem(atLimit, atLimit)).toBeNull();
    expect(overLimitNote(atLimit)).toBeNull();
    expect(overLimitNote(over)).toBe(
      'Too long: 250,001 characters, about 150 pages. The limit is 250,000 characters, about 150 pages.',
    );
  });

  it('names which deposition is too long, in plain words', () => {
    const ok = 'Q: Where were you?\nA: At home.';
    const long = 'a'.repeat(312_450);
    expect(sizeProblem(long, ok)).toBe(
      'The earlier deposition is too long: 312,450 characters, about 190 pages. CrossCheck can compare up to 250,000 characters, about 150 pages, per deposition. Remove pages you do not need, then compare.',
    );
    expect(sizeProblem(ok, long)).toMatch(/^The later deposition is too long: 312,450 characters/);
    expect(sizeProblem(long, 'b'.repeat(260_100))).toMatch(
      /^Both depositions are too long \(312,450 and 260,100 characters\)\./,
    );
  });
});

describe('saved comparison (sessionStorage value)', () => {
  it('round-trips a report and the transcripts it was run on', () => {
    const report = buildReport();
    const sample = sampleCase();
    const raw = serializeSession({
      report,
      earlier: sample.transcript1,
      later: sample.transcript2,
      exampleId: null,
    });
    const restored = parseSavedSession(raw);
    expect(restored).not.toBeNull();
    expect(restored?.report.reportId).toBe(report.reportId);
    expect(restored?.report.activeFindings.length).toBe(report.activeFindings.length);
    expect(restored?.earlier).toBe(sample.transcript1);
    expect(restored?.later).toBe(sample.transcript2);
    expect(restored?.exampleId).toBeNull();
  });

  it('stores the input text once when it matches the report’s own copy', () => {
    const report = buildReport();
    const stored = JSON.parse(
      serializeSession({
        report,
        earlier: report.transcript1.rawText,
        later: `${report.transcript2.rawText}\n`,
        exampleId: CASE_ID,
      }),
    ) as { earlier: string | null; later: string | null };
    expect(stored.earlier).toBeNull();
    expect(stored.later).toBe(`${report.transcript2.rawText}\n`);
  });

  it('ignores missing, corrupt and old-shape values', () => {
    const report = buildReport();
    const valid = JSON.parse(
      serializeSession({ report, earlier: 'x', later: 'y', exampleId: null }),
    ) as Record<string, unknown>;

    expect(parseSavedSession(null)).toBeNull();
    expect(parseSavedSession('')).toBeNull();
    expect(parseSavedSession('{not json')).toBeNull();
    expect(parseSavedSession('[]')).toBeNull();
    expect(parseSavedSession('"a string"')).toBeNull();
    // No version, or a version this build does not know.
    expect(parseSavedSession(JSON.stringify({ ...valid, v: undefined }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...valid, v: 2 }))).toBeNull();
    // A bare report, as an older build might have stored it.
    expect(parseSavedSession(JSON.stringify(report))).toBeNull();
    // Input text of the wrong type.
    expect(parseSavedSession(JSON.stringify({ ...valid, earlier: 42 }))).toBeNull();
  });

  it('rejects reports missing what the results screen reads', () => {
    const report = roundTrip(buildReport());
    expect(isRestorableReport(report)).toBe(true);

    const noTranscriptLines = roundTrip(report) as unknown as { transcript1: { lines?: unknown } };
    delete noTranscriptLines.transcript1.lines;
    expect(isRestorableReport(noTranscriptLines)).toBe(false);

    const badType = roundTrip(report);
    (badType.activeFindings[0] as unknown as { finalType: string }).finalType = 'MAYBE';
    expect(isRestorableReport(badType)).toBe(false);

    const noScript = roundTrip(report) as unknown as {
      activeFindings: Array<{ impeachmentScript?: unknown }>;
    };
    delete noScript.activeFindings[0].impeachmentScript;
    expect(isRestorableReport(noScript)).toBe(false);

    const noAudit = roundTrip(report) as unknown as { audit?: unknown };
    delete noAudit.audit;
    expect(isRestorableReport(noAudit)).toBe(false);
  });
});

describe('review decisions key', () => {
  it('is a short, stable hash', () => {
    expect(shortHash('abc')).toBe(shortHash('abc'));
    expect(shortHash('abc')).not.toBe(shortHash('abd'));
    expect(shortHash('')).toMatch(/^[0-9a-z]{1,11}$/);
    expect(shortHash('x'.repeat(500_000))).toMatch(/^[0-9a-z]{1,11}$/);
  });

  it('stays the same for the same report after a reload', () => {
    const report = buildReport();
    const restored = parseSavedSession(
      serializeSession({ report, earlier: 'a', later: 'b', exampleId: null }),
    );
    expect(restored).not.toBeNull();
    const key = reviewStorageKey(report, null);
    expect(key).toMatch(/^report:[0-9a-z]+$/);
    expect(reviewStorageKey(restored!.report, null)).toBe(key);
    // The random report id plays no part.
    expect(reviewStorageKey({ ...report, reportId: 'another-id' }, null)).toBe(key);
  });

  it('changes when the same finding id points at a different contradiction', () => {
    const report = buildReport();
    const rerun = roundTrip(report);
    const [first, second] = rerun.activeFindings;
    // A re-run that numbers its findings differently.
    rerun.activeFindings[0] = { ...second, id: first.id };
    rerun.activeFindings[1] = { ...first, id: second.id };
    expect(reportFingerprint(rerun)).not.toBe(reportFingerprint(report));
  });

  it('changes when either transcript changes', () => {
    const report = buildReport();
    const edited = roundTrip(report);
    edited.transcript2.rawText += ' ';
    expect(reportFingerprint(edited)).not.toBe(reportFingerprint(report));
  });

  it('uses the case id for a saved example', () => {
    const report = buildReport('deterministic_replay');
    expect(reviewStorageKey(report, sampleCase())).toBe(`example:${CASE_ID}`);
    expect(reviewStorageKey(null, null)).toBeNull();
  });

  it('reads stored decisions defensively', () => {
    expect(parseOverrides(null)).toEqual({});
    expect(parseOverrides('{oops')).toEqual({});
    expect(parseOverrides('["dismissed"]')).toEqual({});
    expect(parseOverrides('{"a":"dismissed","b":"restored","c":"maybe","d":1}')).toEqual({
      a: 'dismissed',
      b: 'restored',
    });
  });
});

describe('opposing counsel’s review', () => {
  it('labels an irreconcilable finding as having no innocent explanation', () => {
    const copy = rebuttalCopy({ reconcilable: false });
    expect(copy.heading).toBe('Opposing counsel’s review: no innocent explanation found');
    expect(copy.intro).toMatch(/no honest reading/);
    expect(rebuttalCopy({ reconcilable: true }).heading).toBe('What opposing counsel may say');
  });

  it('does not present an irreconcilable review as an argument in the plain-text report', () => {
    const report = buildReport();
    const review = buildReview(report, {});
    const irreconcilable = review.active.find((f) => f.defenseRebuttal?.reconcilable === false);
    const reconcilable = review.active.find((f) => f.defenseRebuttal?.reconcilable === true);
    expect(irreconcilable).toBeDefined();
    expect(reconcilable).toBeDefined();

    const text = buildPlainTextReport(report, review, null);
    const argument = irreconcilable!.defenseRebuttal.defenseArgument;
    expect(text).toContain(`Reasoning: ${argument}`);
    expect(text).not.toContain(`What opposing counsel may say: ${argument}`);
    expect(text).toContain(
      `What opposing counsel may say: ${reconcilable!.defenseRebuttal.defenseArgument}`,
    );
  });
});

describe('plain-English report text', () => {
  it('keeps model ids out of the on-screen label but in the report’s provenance line', () => {
    const report = buildReport('live_openai', 'gpt-test-model');
    expect(reportEngine(report).label).toBe('Analysed with OpenAI');
    expect(provenanceNote(report)).toBe('AI model used: gpt-test-model.');
    const text = buildPlainTextReport(report, buildReview(report, {}), null);
    expect(text.split('\n').at(-1)).toBe('AI model used: gpt-test-model.');
    expect(provenanceNote(buildReport('local_heuristic', null))).toBeNull();
  });

  it('tells the reader how to get a full analysis without file or setting names', () => {
    expect(OFFLINE_NOTICE).not.toMatch(/ANTHROPIC|OPENAI|API_KEY|\.env|LLM/);
    expect(OFFLINE_NOTICE).toMatch(/enter an API key/);
    expect(OFFLINE_NOTICE).toMatch(/whoever set up CrossCheck/);
  });
});
