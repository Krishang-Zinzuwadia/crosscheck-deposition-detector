import { describe, expect, it } from 'vitest';
import { SAMPLE_CASES, getSampleCaseById } from '@/data/sampleCases';
import {
  computeElapsedLabel,
  formatCitation,
  parseTranscript,
} from '@/engine/parser';

describe('Stage 1 — Legal Transcript Parser', () => {
  it('parses standard Q:/A: format (Marcus Webb Deposition 1) with exact metadata and 6 turns', () => {
    const webb = getSampleCaseById('state-v-webb')!;
    const parsed = parseTranscript(webb.transcript1, 'Deposition 1');

    expect(parsed.metadata.witnessName).toBe('Marcus Webb');
    expect(parsed.metadata.depositionDate).toBe('March 14, 2023');
    expect(parsed.metadata.isoDate).toBe('2023-03-14');
    expect(parsed.totalTurns).toBe(6);
    expect(parsed.totalObjections).toBe(0);
    expect(parsed.turns[0].turnId).toBe('T1');
    expect(parsed.turns[0].question).toBe(
      'Where were you on the evening of November 3rd?',
    );
    expect(parsed.turns[0].answer).toBe(
      'I was at home all evening. I ordered pizza around 7pm and watched TV.',
    );
    expect(parsed.turns[5].turnId).toBe('T6');
    expect(parsed.turns[5].answer).toBe(
      "No. I'd never heard of him before this whole thing started.",
    );
    // No page numbers in this transcript, so turns are cited by line only.
    expect(parsed.turns[0].citation).toBe('lines 3–4');
  });

  it('parses Marcus Webb Deposition 2 and computes 6 months apart elapsed duration', () => {
    const webb = getSampleCaseById('state-v-webb')!;
    const t1 = parseTranscript(webb.transcript1, 'Deposition 1');
    const t2 = parseTranscript(webb.transcript2, 'Deposition 2');

    expect(t2.metadata.witnessName).toBe('Marcus Webb');
    expect(t2.metadata.depositionDate).toBe('September 9, 2023');
    expect(t2.metadata.isoDate).toBe('2023-09-09');
    expect(t2.totalTurns).toBe(6);
    expect(computeElapsedLabel(t1.metadata.isoDate, t2.metadata.isoDate)).toBe(
      '6 months apart',
    );
  });

  it('parses Q. / A. period-delimited transcript format accurately', () => {
    const raw = [
      'Deposition of Sarah Jenkins — 05/20/2024',
      '',
      'Q. Did you review the quarterly audit report?',
      'A. Yes, I read every page on Monday.',
      '',
      'Q. Did you sign the cover sheet?',
      'A. No, I never signed it.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Deposition 1');
    expect(parsed.metadata.witnessName).toBe('Sarah Jenkins');
    expect(parsed.metadata.isoDate).toBe('2024-05-20');
    expect(parsed.totalTurns).toBe(2);
    expect(parsed.turns[0].question).toBe(
      'Did you review the quarterly audit report?',
    );
    expect(parsed.turns[0].answer).toBe('Yes, I read every page on Monday.');
    expect(parsed.turns[1].answer).toBe('No, I never signed it.');
  });

  it('parses courtroom BY MS. PATEL: / THE WITNESS: format with Page 14 headers and page:line citations (14:8–12)', () => {
    const morales = getSampleCaseById('sterling-bank-morales')!;
    const parsed = parseTranscript(morales.transcript1, 'Deposition 1');

    expect(parsed.metadata.witnessName).toBe('Carlos Morales');
    expect(parsed.metadata.caseCaption).toBe('Sterling Bank v. Morales');
    expect(parsed.metadata.depositionDate).toBe('May 12, 2023');
    expect(parsed.metadata.isoDate).toBe('2023-05-12');
    expect(parsed.totalTurns).toBe(5);

    expect(parsed.turns[0].pageStart).toBe(14);
    expect(parsed.turns[0].pageEnd).toBe(14);
    expect(parsed.turns[0].citation).toMatch(/^14:\d+\u2013\d+$/);
    expect(parsed.turns[1].citation).toBe('14:8\u201312');
    expect(parsed.turns[1].answer).toBe(
      'No, absolutely not. I never authorized any wire transfer to Caymus Holdings.',
    );
  });

  it('isolates attorney objections (MR. CHEN: Objection...) from witness answers', () => {
    const morales = getSampleCaseById('sterling-bank-morales')!;
    const t1 = parseTranscript(morales.transcript1, 'Deposition 1');
    const t2 = parseTranscript(morales.transcript2, 'Deposition 2');

    expect(t1.totalObjections).toBe(3);
    expect(t2.totalObjections).toBe(3);

    expect(t1.turns[0].objections).toEqual(['MR. CHEN:  Objection, form.']);
    expect(t1.turns[1].objections).toEqual([
      'MR. CHEN:  Objection, assumes facts not in evidence.',
    ]);
    expect(t1.turns[3].objections).toEqual([
      'MR. CHEN:  Objection, foundation.',
    ]);

    for (const turn of [...t1.turns, ...t2.turns]) {
      expect(turn.answer).not.toMatch(/MR\. CHEN/i);
      expect(turn.answer).not.toMatch(/Objection/i);
    }

    const objectionLines = t1.lines.filter((l) => l.role === 'OBJECTION');
    expect(objectionLines).toHaveLength(3);
  });

  it('tracks multi-page spans across Page 14 and Page 15 with cross-page citations', () => {
    const raw = [
      'Deposition of Dana Park — 2024-01-10',
      'Page 14',
      '23  Q.  Can you explain why the invoice was modified after closing?',
      '24  THE WITNESS:  I believe the accounting team',
      '25  revised the tax line item.',
      'Page 15',
      ' 1  We sent the updated version to the client.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Depo');
    expect(parsed.totalTurns).toBe(1);
    expect(parsed.turns[0].pageStart).toBe(14);
    expect(parsed.turns[0].pageEnd).toBe(15);
    expect(parsed.turns[0].lineStart).toBe(23);
    expect(parsed.turns[0].lineEnd).toBe(1);
    expect(parsed.turns[0].citation).toBe('14:23\u201315:1');
    expect(parsed.turns[0].answer).toBe(
      'I believe the accounting team revised the tax line item. We sent the updated version to the client.',
    );
  });

  it('handles multi-line wrapped questions and answers with exact character offsets in rawText', () => {
    const raw = [
      'Deposition of Liam O’Connor — April 5, 2024',
      '',
      'Q: When you entered the loading dock on Tuesday,',
      'did you notice any broken security seals?',
      'A: No, every single seal was intact when I arrived,',
      'and I logged the serial numbers on the clipboard.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Depo');
    expect(parsed.totalTurns).toBe(1);
    const turn = parsed.turns[0];
    expect(turn.question).toBe(
      'When you entered the loading dock on Tuesday, did you notice any broken security seals?',
    );
    expect(turn.answer).toBe(
      'No, every single seal was intact when I arrived, and I logged the serial numbers on the clipboard.',
    );

    const slicedQ = raw.slice(turn.questionCharStart, turn.questionCharEnd);
    const slicedA = raw.slice(turn.answerCharStart, turn.answerCharEnd);
    expect(slicedQ).toContain('When you entered the loading dock');
    expect(slicedQ).toContain('broken security seals?');
    expect(slicedA).toContain('No, every single seal was intact');
    expect(slicedA).toContain('serial numbers on the clipboard.');
  });

  it('preserves Unicode smart quotes and curly apostrophes verbatim', () => {
    const raw = [
      'Deposition of Nora Lind — June 1, 2024',
      'Q: Did you hear Mr. Hayes say \u201Cship it anyway\u201D?',
      'A: No, I didn\u2019t hear him say \u201Cship it anyway\u201D at all.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Depo');
    expect(parsed.totalTurns).toBe(1);
    expect(parsed.turns[0].answer).toBe(
      'No, I didn\u2019t hear him say \u201Cship it anyway\u201D at all.',
    );
    expect(
      raw.slice(parsed.turns[0].answerCharStart, parsed.turns[0].answerCharEnd),
    ).toBe(parsed.turns[0].answer);
  });

  it('extracts ALL CAPS witness names into Title Case and handles WITNESS: header lines', () => {
    const raw = [
      'SUPERIOR COURT OF CALIFORNIA',
      'CASE: Smith v. Acme Corp.',
      'WITNESS: CARLOS MORALES',
      'DATE: 14 March 2023',
      '',
      'Q: State your occupation.',
      'A: Financial controller.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Depo');
    expect(parsed.metadata.witnessName).toBe('Carlos Morales');
    expect(parsed.metadata.caseCaption).toBe('Smith v. Acme Corp.');
    expect(parsed.metadata.isoDate).toBe('2023-03-14');
    expect(parsed.metadata.depositionDate).toBe('March 14, 2023');
  });

  it('handles explicit OBJECTION: lines and multi-line objection continuations without leaking into answers', () => {
    const raw = [
      'Q: Did you backdate the contract?',
      'OBJECTION: Form and foundation.',
      'Counsel is misstating the prior record.',
      'A: No, I never backdated any contract.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Depo');
    expect(parsed.totalObjections).toBe(1);
    expect(parsed.turns[0].objections[0]).toContain('OBJECTION: Form and foundation.');
    expect(parsed.turns[0].objections[0]).toContain(
      'Counsel is misstating the prior record.',
    );
    expect(parsed.turns[0].answer).toBe('No, I never backdated any contract.');
  });

  it('supports courtroom transcripts using counsel speaker labels without explicit Q:/A. prefixes', () => {
    const raw = [
      'Deposition of Priya Nair — August 12, 2024',
      '',
      'BY MS. PATEL:',
      'MS. PATEL: Did you attend the July 3rd safety briefing?',
      'THE WITNESS: Yes, I sat in the front row for the entire hour.',
      'MS. PATEL: Did you sign the attendance sheet?',
      'MR. CHEN: Objection, leading.',
      'THE WITNESS: No, nobody passed a sheet around.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Depo');
    expect(parsed.totalTurns).toBe(2);
    expect(parsed.totalObjections).toBe(1);
    expect(parsed.turns[0].question).toBe(
      'Did you attend the July 3rd safety briefing?',
    );
    expect(parsed.turns[0].answer).toBe(
      'Yes, I sat in the front row for the entire hour.',
    );
    expect(parsed.turns[1].answer).toBe('No, nobody passed a sheet around.');
  });

  it('falls back gracefully to narrative paragraph mode when no Q/A labels exist', () => {
    const raw = [
      'Testimony of Jordan Ellis — November 2, 2023',
      '',
      'On the evening of October 4th, I left the office promptly at 6:00 PM.',
      'I drove straight to my residence without making any stops.',
      '',
      'I never met with any representative from Northstar Ventures.',
    ].join('\n');

    const parsed = parseTranscript(raw, 'Statement 1');
    expect(parsed.metadata.witnessName).toBe('Jordan Ellis');
    expect(parsed.metadata.isoDate).toBe('2023-11-02');
    expect(parsed.totalTurns).toBe(2);
    expect(parsed.turns[0].question).toBe('');
    expect(parsed.turns[0].answer).toContain('left the office promptly at 6:00 PM.');
    expect(parsed.turns[1].answer).toBe(
      'I never met with any representative from Northstar Ventures.',
    );
    expect(parsed.turns[0].citation).toMatch(/^lines \d+\u2013\d+$/);
    expect(parsed.lines.some((l) => l.role === 'NARRATIVE')).toBe(true);
  });

  it('handles empty and whitespace-only transcripts safely', () => {
    const empty = parseTranscript('', 'Empty');
    expect(empty.totalLines).toBe(0);
    expect(empty.totalTurns).toBe(0);
    expect(empty.totalObjections).toBe(0);
    expect(empty.metadata.title).toBe('Empty');
    expect(empty.metadata.witnessName).toBeNull();

    const whitespace = parseTranscript('   \n\r\n\t  ', 'Blank');
    expect(whitespace.totalLines).toBe(0);
    expect(whitespace.totalTurns).toBe(0);
    expect(whitespace.lines).toEqual([]);
  });

  it('computes elapsed labels across days, months, years, same day, and invalid dates', () => {
    expect(computeElapsedLabel('2023-03-14', '2023-03-14')).toBe('Same day');
    expect(computeElapsedLabel('2023-03-14', '2023-03-15')).toBe('1 day apart');
    expect(computeElapsedLabel('2023-03-14', '2023-03-24')).toBe('10 days apart');
    expect(computeElapsedLabel('2023-03-14', '2023-04-14')).toBe('1 month apart');
    expect(computeElapsedLabel('2023-04-03', '2024-06-12')).toBe('14 months apart');
    expect(computeElapsedLabel('2021-01-01', '2023-01-01')).toBe('2 years apart');
    expect(computeElapsedLabel('2021-01-01', '2023-04-05')).toBe(
      '2 years, 3 months apart',
    );
    expect(computeElapsedLabel(null, '2023-03-14')).toBeNull();
    expect(computeElapsedLabel('2023-02-30', '2023-03-14')).toBeNull();
  });

  it('formats citations the way deposition testimony is cited (page:line, en dash ranges)', () => {
    // With page numbers: page:line
    expect(
      formatCitation({ pageStart: 14, pageEnd: 14, lineStart: 6, lineEnd: 6 }),
    ).toBe('14:6');
    expect(
      formatCitation({ pageStart: 14, pageEnd: 14, lineStart: 6, lineEnd: 9 }),
    ).toBe('14:6\u20139');
    expect(
      formatCitation({ pageStart: 14, pageEnd: 15, lineStart: 24, lineEnd: 2 }),
    ).toBe('14:24\u201315:2');
    // A missing end page means the span stays on the start page.
    expect(
      formatCitation({ pageStart: 14, pageEnd: null, lineStart: 6, lineEnd: 9 }),
    ).toBe('14:6\u20139');
  });

  it('formats page-less citations as "line N" / "lines N\u2013M", regardless of turn index or narrative mode', () => {
    expect(
      formatCitation({ pageStart: null, pageEnd: null, lineStart: 4, lineEnd: 4 }),
    ).toBe('line 4');
    expect(
      formatCitation({
        pageStart: null,
        pageEnd: null,
        lineStart: 4,
        lineEnd: 5,
        turnIndex: 0,
      }),
    ).toBe('lines 4\u20135');
    expect(
      formatCitation({
        pageStart: null,
        pageEnd: null,
        lineStart: 4,
        lineEnd: 5,
        isNarrative: true,
      }),
    ).toBe('lines 4\u20135');
  });

  it('cites every turn of every sample case in lawyer format only (no P14:L6 / Q1/A1 styles, en dash not hyphen)', () => {
    for (const sample of SAMPLE_CASES) {
      for (const raw of [sample.transcript1, sample.transcript2]) {
        for (const turn of parseTranscript(raw, 'Depo').turns) {
          expect(turn.citation).toMatch(/^(\d+:\d+(\u2013(\d+:)?\d+)?|line \d+|lines \d+\u2013\d+)$/);
        }
      }
    }
  });

  it('parses all 5 built-in legal benchmark cases with non-empty witness metadata and turns', () => {
    expect(SAMPLE_CASES).toHaveLength(5);
    for (const sample of SAMPLE_CASES) {
      const p1 = parseTranscript(sample.transcript1, 'Deposition 1');
      const p2 = parseTranscript(sample.transcript2, 'Deposition 2');
      expect(p1.totalTurns).toBeGreaterThanOrEqual(5);
      expect(p2.totalTurns).toBeGreaterThanOrEqual(5);
      expect(p1.metadata.witnessName).toBe(sample.witnessName);
      expect(p2.metadata.witnessName).toBe(sample.witnessName);
      expect(p1.metadata.isoDate).not.toBeNull();
      expect(p2.metadata.isoDate).not.toBeNull();
    }
  });
});

describe('Witness name in the heading', () => {
  it.each([
    ['DEPOSITION OF DANA WHITFIELD, taken June 2, 2024', 'Dana Whitfield'],
    ['Deposition of Dana Whitfield, given on March 3, 2024', 'Dana Whitfield'],
    ['DEPOSITION OF CARLOS MORALES', 'Carlos Morales'],
  ])('%s -> %s', (heading, name) => {
    const t = parseTranscript(`${heading}\n\nQ: Where were you?\nA: At home.\n`, 'Deposition 1');
    expect(t.metadata.witnessName).toBe(name);
  });
});