import { describe, expect, it } from 'vitest';
import { getSampleCaseById } from '@/data/sampleCases';
import { groundQuote } from '@/engine/grounding';
import { parseTranscript } from '@/engine/parser';

const webb = getSampleCaseById('state-v-webb')!;
const webbT1 = parseTranscript(webb.transcript1, 'Deposition 1');
const webbT2 = parseTranscript(webb.transcript2, 'Deposition 2');

const morales = getSampleCaseById('sterling-bank-morales')!;
const moralesT1 = parseTranscript(morales.transcript1, 'Deposition 1');
const moralesT2 = parseTranscript(morales.transcript2, 'Deposition 2');

describe('Stage 3 — Exact Quote Grounding & Anti-Hallucination Guards', () => {
  it('grounds an exact verbatim witness quote with score 1.00 and exact rawText slice', () => {
    const quote = "No. I'd never heard of him before this whole thing started.";
    const result = groundQuote(quote, webbT1, webbT2, 'T6');

    expect(result.matchType).toBe('EXACT');
    expect(result.groundingScore).toBe(1.0);
    expect(result.turnId).toBe('T6');
    expect(result.questionLeakage).toBe(false);
    expect(result.transcriptSwap).toBe(false);
    expect(result.verifiedQuote).toBe(quote);
    expect(webbT1.rawText.slice(result.charStart, result.charEnd)).toBe(quote);
    expect(result.lineStart).toBeGreaterThan(0);
    expect(result.lineEnd).toBeGreaterThanOrEqual(result.lineStart);
  });

  it('grounds smart-quote, casing, and punctuation variations via NORMALIZED tier (0.95)', () => {
    const smartQuote = 'no, never! i don\u2019t even know where that is';
    const result = groundQuote(smartQuote, webbT1, webbT2, 'T4');

    expect(result.matchType).toBe('NORMALIZED');
    expect(result.groundingScore).toBe(0.95);
    expect(result.turnId).toBe('T4');
    expect(result.verifiedQuote).toBe("No, never. I don't even know where that is");
    expect(webbT1.rawText.slice(result.charStart, result.charEnd)).toBe(
      result.verifiedQuote,
    );
  });

  it('strips accidental LLM outer quotes and speaker prefixes (Transcript 1: A: "...") cleanly', () => {
    const prefixedQuote = 'Transcript 1: A: "I was at home all evening."';
    const result = groundQuote(prefixedQuote, webbT1, webbT2, 'T1');

    expect(result.matchType).toBe('EXACT');
    expect(result.groundingScore).toBe(1.0);
    expect(result.verifiedQuote).toBe('I was at home all evening.');
    expect(webbT1.rawText.slice(result.charStart, result.charEnd)).toBe(
      'I was at home all evening.',
    );
  });

  it('aligns minor LLM paraphrases via FUZZY token-window scoring (0.60–0.92) with accurate offsets', () => {
    const paraphrased =
      'I think I went out quickly to get groceries, maybe around 7:30, then came back.';
    const result = groundQuote(paraphrased, webbT2, webbT1, 'T1');

    expect(result.matchType).toBe('FUZZY');
    expect(result.groundingScore).toBeGreaterThanOrEqual(0.6);
    expect(result.groundingScore).toBeLessThanOrEqual(0.92);
    expect(result.turnId).toBe('T1');
    expect(result.questionLeakage).toBe(false);
    expect(result.transcriptSwap).toBe(false);
    expect(webbT2.rawText.slice(result.charStart, result.charEnd)).toBe(
      result.verifiedQuote,
    );
  });

  it('rejects severe hallucinations (< 0.55) as UNGROUNDED with score 0', () => {
    const hallucinated =
      'I flew to Chicago on a private charter jet with three suitcases of cash.';
    const result = groundQuote(hallucinated, webbT1, webbT2, 'T1');

    expect(result.matchType).toBe('UNGROUNDED');
    expect(result.groundingScore).toBe(0);
    expect(result.charStart).toBe(-1);
    expect(result.charEnd).toBe(-1);
    expect(result.turnId).toBeNull();
    expect(result.questionLeakage).toBe(false);
    expect(result.transcriptSwap).toBe(false);
    expect(result.citation).toBe('Not found in transcript');
  });

  it('triggers the Question-Leakage Guard when an attorney Q: line is quoted as witness testimony', () => {
    const examinerQuestion =
      'Have you ever been to the Hargrove Street warehouse?';
    const result = groundQuote(examinerQuestion, webbT1, webbT2, 'T4');

    expect(result.matchType).toBe('UNGROUNDED');
    expect(result.groundingScore).toBe(0);
    expect(result.questionLeakage).toBe(true);
    expect(result.transcriptSwap).toBe(false);
    expect(result.verifiedQuote).toBe('');
    expect(result.citation).toBe('From a question, not an answer');
  });

  it('triggers the Cross-Transcript Swap Guard when a T2 quote is mistakenly assigned to T1', () => {
    const t2Answer =
      'My neighbor, Tom, might have seen me. We waved or something in the parking lot.';
    const result = groundQuote(t2Answer, webbT1, webbT2, 'T2');

    expect(result.matchType).toBe('UNGROUNDED');
    expect(result.groundingScore).toBe(0);
    expect(result.transcriptSwap).toBe(true);
    expect(result.questionLeakage).toBe(false);
    expect(result.citation).toBe('From the other deposition');
  });

  it('recovers from a misaligned preferredTurnId by scanning all witness turns in the target transcript', () => {
    const quoteInT6 = "No. I'd never heard of him before this whole thing started.";
    // Deliberately point to T1 instead of T6
    const result = groundQuote(quoteInT6, webbT1, webbT2, 'T1-Q1');

    expect(result.matchType).toBe('EXACT');
    expect(result.groundingScore).toBe(1.0);
    expect(result.turnId).toBe('T6');
    expect(webbT1.rawText.slice(result.charStart, result.charEnd)).toBe(
      quoteInT6,
    );
  });

  it('normalizes canonical turn ID variants like "T1-Q4", "Q4", and "4" to match T4', () => {
    const quote = "No, never. I don't even know where that is.";
    const r1 = groundQuote(quote, webbT1, webbT2, 'T1-Q4');
    const r2 = groundQuote(quote, webbT1, webbT2, 'Q4');
    const r3 = groundQuote(quote, webbT1, webbT2, '4');

    for (const r of [r1, r2, r3]) {
      expect(r.matchType).toBe('EXACT');
      expect(r.groundingScore).toBe(1.0);
      expect(r.turnId).toBe('T4');
    }
  });

  it('refuses to ground stripped attorney objection lines in courtroom transcripts', () => {
    const objectionText = 'Objection, assumes facts not in evidence.';
    const result = groundQuote(objectionText, moralesT1, moralesT2, 'T2');

    expect(result.matchType).toBe('UNGROUNDED');
    expect(result.groundingScore).toBe(0);
    expect(result.turnId).toBeNull();
  });

  it('grounds multi-line wrapped courtroom answers with page:line citations (14:11–12)', () => {
    const quote =
      'No, absolutely not. I never authorized any wire transfer to Caymus Holdings.';
    const result = groundQuote(quote, moralesT1, moralesT2, 'T1-Q2');

    expect(result.matchType).toBe('EXACT');
    expect(result.groundingScore).toBe(1.0);
    expect(result.pageStart).toBe(14);
    expect(result.pageEnd).toBe(14);
    expect(result.lineStart).toBe(11);
    expect(result.lineEnd).toBe(12);
    expect(result.citation).toBe('14:11\u201312');
    const rawSlice = moralesT1.rawText.slice(result.charStart, result.charEnd);
    expect(rawSlice).toContain('No, absolutely not. I never authorized any');
    expect(rawSlice).toContain('wire transfer to Caymus Holdings.');
  });

  it('prevents short exact substring matches inside unrelated words ("No" must not match "Nothing")', () => {
    const t1 = parseTranscript(
      'Q: What happened?\nA: Nothing unusual happened that night.',
      'T1',
    );
    const t2 = parseTranscript('Q: What happened?\nA: Something else.', 'T2');

    const result = groundQuote('No', t1, t2, 'T1');
    expect(result.matchType).toBe('UNGROUNDED');
    expect(result.groundingScore).toBe(0);
  });

  it('returns UNGROUNDED cleanly for empty or whitespace-only quotes', () => {
    const r1 = groundQuote('', webbT1, webbT2, 'T1');
    const r2 = groundQuote('   \n\t  ', webbT1, webbT2, 'T1');

    for (const r of [r1, r2]) {
      expect(r.matchType).toBe('UNGROUNDED');
      expect(r.groundingScore).toBe(0);
      expect(r.charStart).toBe(-1);
      expect(r.charEnd).toBe(-1);
    }
  });

  it('verifies exact charStart..charEnd substring alignment for every Webb witness answer', () => {
    for (const turn of webbT1.turns) {
      const res = groundQuote(turn.answer, webbT1, webbT2, turn.turnId);
      expect(res.matchType).toBe('EXACT');
      expect(res.groundingScore).toBe(1.0);
      expect(webbT1.rawText.slice(res.charStart, res.charEnd)).toBe(
        res.verifiedQuote,
      );
    }
  });
});
