import { describe, expect, it } from 'vitest';
import {
  matchFindings,
  normalizeQuote,
  overlapScore,
  pairScore,
  quotesOverlap,
  type FindingQuotes,
  type LabelType,
} from '../../eval/lib/match';
import {
  itemConsistency,
  overrideDirection,
  scoreCase,
  topicRelations,
  type ExpectedItem,
  type FindingRecord,
} from '../../eval/lib/metrics';
import { parseDotEnv } from '../../eval/lib/env';

function finding(finalType: LabelType, t1: string, t2: string): FindingQuotes {
  return { finalType, t1, t2 };
}

function record(
  id: string,
  finalType: LabelType,
  llmType: LabelType,
  t1: string,
  t2: string,
  turns: [string | null, string | null] = [null, null],
): FindingRecord {
  const side = (quote: string, turnId: string | null) => ({
    requested: quote,
    verified: quote,
    matchType: 'EXACT',
    score: 1,
    citation: '',
    turnId,
  });
  return {
    id,
    topic: id,
    finalType,
    llmType,
    overridden: finalType !== llmType,
    ruleId: 'TEST',
    reason: '',
    confidence: 70,
    mechanism: 'EXPLICIT_NEGATION',
    t1: side(t1, turns[0]),
    t2: side(t2, turns[1]),
    defense: null,
  };
}

describe('Eval matcher: normalisation and quote overlap', () => {
  it('normalises case, curly quotes, punctuation, whitespace, contractions and thousands separators', () => {
    expect(normalizeQuote('  “I DIDN’T sign it,”   he said.  ')).toBe('i didnt sign it he said');
    expect(normalizeQuote('$1,940, according to the count sheet.')).toBe('1940 according to the count sheet');
    expect(normalizeQuote('The receipt says 8:05.')).toBe('the receipt says 8 05');
    expect(normalizeQuote('...')).toBe('');
  });

  it('treats whole-phrase containment in either direction as a full overlap', () => {
    expect(overlapScore('I was home all night.', 'i was HOME all night')).toBe(1);
    expect(overlapScore('Yes, I was up until midnight watching the game.', 'I was up until midnight')).toBe(1);
    expect(overlapScore('I did', 'I did, since Derek had gone home sick')).toBe(1);
    expect(overlapScore('$1,940', '$1,940, according to the count sheet.')).toBe(1);
  });

  it('only counts containment on word boundaries', () => {
    expect(overlapScore('no', 'nothing happened that night')).toBe(0);
    expect(overlapScore('at 10', 'at 100 degrees')).toBe(0);
  });

  it('accepts partial wording via the content-token overlap coefficient (>= 0.6)', () => {
    // content tokens: {walked, over, loading, dock} vs {around, three, walked, over, dock}: 3/min(4,5)
    expect(overlapScore('I walked over to the loading dock', 'around three I walked over to the dock')).toBeCloseTo(0.75);
    expect(quotesOverlap('I walked over to the loading dock', 'around three I walked over to the dock')).toBe(true);
    // {signed, shipping, manifest, never} vs {signed, manifest, derek, out}: 2/4
    expect(quotesOverlap('I have never signed a shipping manifest', 'I signed the manifest because Derek was out')).toBe(false);
  });

  it('does not match on function words alone or on single shared content words', () => {
    expect(quotesOverlap('I was home.', 'I was up until midnight')).toBe(false);
    // one content token ("derek") is too little evidence for the coefficient path
    expect(quotesOverlap('it was Derek', 'Derek locked up. He always does.')).toBe(false);
    // {never, night} vs {never, signed, shipping, manifest}: 1/2
    expect(quotesOverlap('Never at night.', 'I have never signed a shipping manifest')).toBe(false);
    expect(overlapScore('', 'anything')).toBe(0);
  });

  it('pairScore requires both depositions to overlap and averages the two sides', () => {
    const exp = { t1: 'I was home all night.', t2: 'I stepped out around 7' };
    expect(pairScore(exp, { t1: 'I was home all night', t2: 'I stepped out around 7 to get gas' })).toBe(1);
    expect(pairScore(exp, { t1: 'I was home all night', t2: 'I went to sleep at 10' })).toBe(0);
    // Swapped orientation (D2 quote in the D1 slot) is not a match.
    expect(pairScore(exp, { t1: 'I stepped out around 7', t2: 'I was home all night' })).toBe(0);
  });
});

describe('Eval matcher: one-to-one greedy assignment', () => {
  const expected = [
    { t1: 'I was home all night.', t2: 'I stepped out around 7' },
    { t1: 'I went to sleep at 10.', t2: 'I was up until midnight' },
  ];

  it('assigns each finding to at most one expected item and each item to at most one finding', () => {
    const findings = [
      finding('INFERENTIAL', 'I went to sleep at 10', 'Yes, I was up until midnight watching the game.'),
      finding('DIRECT', 'I was home all night.', 'I stepped out around 7 to get gas, then came back.'),
      finding('DIRECT', 'I was home all night.', 'I stepped out around 7'),
    ];
    const m = matchFindings(expected, findings);
    expect(m.expectedToFinding).toEqual([1, 0]);
    expect(m.findingToExpected).toEqual([1, 0, null]);
    expect(m.duplicateOf).toEqual([null, null, 0]);
    expect(m.scores[0]).toBe(1);
  });

  it('prefers an active finding over a suppressed one for the same item', () => {
    const findings = [
      finding('FALSE_POSITIVE', 'I was home all night.', 'I stepped out around 7'),
      finding('INFERENTIAL', 'I was home all night', 'I stepped out around 7 to get gas'),
    ];
    const m = matchFindings([expected[0]], findings);
    expect(m.expectedToFinding).toEqual([1]);
    expect(m.duplicateOf).toEqual([0, null]);
  });

  it('prefers the higher-overlap finding among equally active ones', () => {
    const findings = [
      // {home, all, evening} vs {home, all, night}: 2/3
      finding('DIRECT', 'I was home all evening', 'I stepped out around 7'),
      finding('DIRECT', 'I was home all night', 'I stepped out around 7'),
    ];
    const m = matchFindings([expected[0]], findings);
    expect(m.expectedToFinding).toEqual([1]);
  });

  it('leaves findings that overlap nothing unmatched (not duplicates)', () => {
    const m = matchFindings(expected, [finding('DIRECT', 'It came around 8.', 'The receipt says 8:05.')]);
    expect(m.expectedToFinding).toEqual([null, null]);
    expect(m.findingToExpected).toEqual([null]);
    expect(m.duplicateOf).toEqual([null]);
  });
});

describe('Eval scoring', () => {
  const expected: ExpectedItem[] = [
    { type: 'DIRECT', t1: 'I was home all night.', t2: 'I stepped out around 7', t1TurnId: 'T1', t2TurnId: 'T1' },
    { type: 'INFERENTIAL', t1: 'I went to sleep at 10.', t2: 'I was up until midnight', t1TurnId: 'T2', t2TurnId: 'T2' },
    { type: 'FALSE_POSITIVE', t1: 'It came around 8.', t2: 'The receipt says 8:05.', t1TurnId: 'T3', t2TurnId: 'T3' },
  ];

  it('computes recall, type accuracy, FP handling, confusion and override direction', () => {
    const findings = [
      record('f1', 'DIRECT', 'DIRECT', 'I was home all night.', 'I stepped out around 7 to get gas'),
      // LLM said DIRECT, rules demoted to INFERENTIAL = the label: toward
      record('f2', 'INFERENTIAL', 'DIRECT', 'I went to sleep at 10.', 'I was up until midnight watching the game.'),
      // LLM said DIRECT, rules kept it active as INFERENTIAL, label FP: toward but still a failure
      record('f3', 'INFERENTIAL', 'DIRECT', 'It came around 8.', 'The receipt says 8:05.'),
      // Unlabelled active finding sharing the answers of item #1
      record('f4', 'INFERENTIAL', 'INFERENTIAL', 'all night', 'to get gas, then came back', ['T1', 'T1']),
    ];
    const s = scoreCase(expected, findings);

    expect(s.negativeControl).toBe(false);
    expect(s.counts.positives).toBe(2);
    expect(s.counts.found).toBe(2);
    expect(s.counts.matched).toBe(3);
    expect(s.counts.typeCorrect).toBe(2);
    expect(s.counts.llmTypeCorrect).toBe(1);
    expect(s.counts.fpItems).toBe(1);
    expect(s.counts.fpPass).toBe(0);
    expect(s.counts.active).toBe(4);
    expect(s.counts.activeMatchedPositive).toBe(2);
    expect(s.counts.confusion.FALSE_POSITIVE.INFERENTIAL).toBe(1);
    expect(s.counts.confusion.DIRECT.DIRECT).toBe(1);
    expect(s.counts.overrides).toEqual({ toward: 2, away: 0, lateral: 0, unlabeled: 0 });

    expect(s.unmatchedActive).toHaveLength(1);
    expect(s.unmatchedActive[0].findingId).toBe('f4');
    expect(s.unmatchedActive[0].related).toEqual([{ index: 0, via: ['t1-quote', 't1-answer', 't2-answer'] }]);
    expect(s.counts.sameTopicActive).toBe(1);
    expect(s.counts.topicFound).toBe(2);
    expect(s.items[2].pass).toBe(false);
  });

  it('reports a different pair on a labelled topic as same-topic and credits it only in topic-level recall', () => {
    const findings = [
      // Shares the D1 quote of item #1 but pairs it with another D2 answer (T5).
      record('f1', 'DIRECT', 'DIRECT', 'I was home all night', 'I came back after midnight', ['T1', 'T5']),
      // Shares only the D2 witness answer of item #2.
      record('f2', 'INFERENTIAL', 'INFERENTIAL', 'I never watch football', 'watching the game', ['T9', 'T2']),
      // Unrelated to any label: a plain extra.
      record('f3', 'DIRECT', 'DIRECT', 'The car is blue', 'The car is red', ['T7', 'T7']),
    ];
    const s = scoreCase(expected, findings);
    expect(s.counts.found).toBe(0);
    expect(s.counts.topicFound).toBe(2);
    expect(s.counts.unmatchedActive).toBe(3);
    expect(s.counts.sameTopicActive).toBe(2);
    expect(s.unmatchedActive.map((u) => u.related)).toEqual([
      [{ index: 0, via: ['t1-quote', 't1-answer'] }],
      [{ index: 1, via: ['t2-answer'] }],
      [],
    ]);
  });

  it('topicRelations ignores labels whose quotes could not be located', () => {
    const unlocated: ExpectedItem[] = [{ type: 'DIRECT', t1: 'a b c', t2: 'd e f', t1TurnId: null, t2TurnId: null }];
    expect(topicRelations(record('f', 'DIRECT', 'DIRECT', 'x y', 'z w', [null, null]), unlocated)).toEqual([]);
  });

  it('counts misses, passes absent or suppressed FALSE_POSITIVE labels, and flags harmful overrides', () => {
    const findings = [
      // LLM had it right (DIRECT); rules suppressed it: away
      record('f1', 'FALSE_POSITIVE', 'DIRECT', 'I was home all night.', 'I stepped out around 7'),
    ];
    const s = scoreCase(expected, findings);
    expect(s.counts.found).toBe(0);
    expect(s.items.map((i) => i.actual)).toEqual(['FALSE_POSITIVE', 'MISSING', 'MISSING']);
    expect(s.counts.confusion.INFERENTIAL.MISSING).toBe(1);
    expect(s.counts.fpPass).toBe(1);
    expect(s.overrides[0].direction).toBe('away');
  });

  it('uses the verified quote when present and falls back to the requested quote', () => {
    const f = record('f1', 'DIRECT', 'DIRECT', 'x', 'y');
    f.t1 = { ...f.t1, requested: 'I was home all night', verified: '' };
    f.t2 = { ...f.t2, requested: 'nonsense', verified: 'I stepped out around 7' };
    expect(scoreCase(expected, [f]).items[0].findingId).toBe('f1');
  });

  it('treats a case without DIRECT/INFERENTIAL labels as a negative control', () => {
    const neg: ExpectedItem[] = [{ type: 'FALSE_POSITIVE', t1: 'It came around 8.', t2: 'The receipt says 8:05.' }];
    const s = scoreCase(neg, [
      record('f1', 'DIRECT', 'DIRECT', 'I was home', 'I stepped out'),
      record('f2', 'FALSE_POSITIVE', 'INFERENTIAL', 'I slept', 'I was awake'),
    ]);
    expect(s.negativeControl).toBe(true);
    expect(s.counts.negativeControls).toBe(1);
    expect(s.counts.negativeControlActive).toBe(1);
    expect(s.overrides[0]).toMatchObject({ label: 'FALSE_POSITIVE', labelSource: 'negative-control', direction: 'toward' });
    expect(scoreCase([], []).negativeControl).toBe(true);
  });

  it('measures override direction on the FP < INFERENTIAL < DIRECT scale', () => {
    expect(overrideDirection('INFERENTIAL', 'DIRECT', 'DIRECT')).toBe('toward');
    expect(overrideDirection('DIRECT', 'FALSE_POSITIVE', 'INFERENTIAL')).toBe('lateral');
    expect(overrideDirection('INFERENTIAL', 'FALSE_POSITIVE', 'DIRECT')).toBe('away');
    expect(overrideDirection('DIRECT', 'INFERENTIAL', null)).toBe('unlabeled');
  });

  it('reports per-item consistency across runs', () => {
    const run1 = scoreCase(expected, [record('a', 'DIRECT', 'DIRECT', 'I was home all night.', 'I stepped out around 7')]);
    const run2 = scoreCase(expected, []);
    const c = itemConsistency([run1.items, run2.items]);
    expect(c[0]).toMatchObject({ actuals: ['DIRECT', 'MISSING'], consistent: false, passes: 1 });
    expect(c[1]).toMatchObject({ actuals: ['MISSING', 'MISSING'], consistent: true, passes: 0 });
    expect(c[2]).toMatchObject({ consistent: true, passes: 2 });
  });
});

describe('Eval .env parser', () => {
  it('parses keys, quotes, comments and export prefixes', () => {
    const env = parseDotEnv(
      ['# comment', 'A=1', 'export B="two words"', "C='x # y'", 'D=plain # trailing', '', 'bad line'].join('\n'),
    );
    expect(env).toEqual({ A: '1', B: 'two words', C: 'x # y', D: 'plain' });
  });
});
