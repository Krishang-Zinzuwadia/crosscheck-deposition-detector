import { describe, expect, it } from 'vitest';
import { analyzeHedging } from '@/engine/hedging';

describe('Stage 3 — Epistemic Hedging & Absolutist Commitment Analyzer', () => {
  it('returns baseline commitmentScore 0.75 with zero markers on neutral factual prose', () => {
    const res = analyzeHedging('I signed the mutual confidentiality agreement on June 2nd.');

    expect(res.commitmentScore).toBe(0.75);
    expect(res.absolutistCount).toBe(0);
    expect(res.hedgeCount).toBe(0);
    expect(res.markers).toEqual([]);
  });

  it('boosts commitmentScore to 1.00 on stacked absolutist denials ("No, never" + "don\'t even know")', () => {
    const res = analyzeHedging("No, never. I don't even know where that is.");

    expect(res.commitmentScore).toBe(1.0);
    expect(res.absolutistCount).toBe(2);
    expect(res.hedgeCount).toBe(0);
    expect(res.markers.map((m) => m.category)).toEqual([
      'ABSOLUTIST',
      'ABSOLUTIST',
    ]);
    expect(res.markers.map((m) => m.text)).toEqual([
      'No, never',
      "don't even know",
    ]);
  });

  it('detects absolutist temporal/alibi boosters ("all evening", "5:00 PM sharp")', () => {
    const alibi = analyzeHedging('I was at home all evening.');
    expect(alibi.absolutistCount).toBe(1);
    expect(alibi.hedgeCount).toBe(0);
    expect(alibi.commitmentScore).toBe(0.9);
    expect(alibi.markers[0].text).toBe('all evening');

    const sharp = analyzeHedging('I left the office at 5:00 PM sharp and drove straight home.');
    expect(sharp.absolutistCount).toBe(1);
    expect(sharp.hedgeCount).toBe(0);
    expect(sharp.commitmentScore).toBe(0.9);
    expect(sharp.markers[0].text).toBe('sharp');
  });

  it('detects weak modals ("might have", "could have") without double-counting nested sub-tokens', () => {
    const res = analyzeHedging('My neighbor, Tom, might have seen me in the lot.');

    expect(res.hedgeCount).toBe(1);
    expect(res.markers).toHaveLength(1);
    expect(res.markers[0].category).toBe('WEAK_MODAL');
    expect(res.markers[0].text).toBe('might have');
    expect(res.markers[0].impact).toBe(-0.16);
    expect(res.commitmentScore).toBe(0.59);
  });

  it('detects cognitive hedges ("I think", "I believe", "to my knowledge")', () => {
    const res = analyzeHedging('I think he arrived later, to my knowledge.');

    expect(res.hedgeCount).toBe(2);
    expect(res.markers.map((m) => m.category)).toEqual([
      'COGNITIVE_HEDGE',
      'COGNITIVE_HEDGE',
    ]);
    expect(res.commitmentScore).toBe(0.45);
  });

  it('detects approximators ("roughly", "maybe", "approximately", "about")', () => {
    const res = analyzeHedging('It was roughly $50,000, maybe slightly less.');

    expect(res.hedgeCount).toBe(2);
    expect(res.markers.map((m) => m.category)).toEqual([
      'APPROXIMATOR',
      'APPROXIMATOR',
    ]);
    expect(res.commitmentScore).toBe(0.51);
  });

  it('detects memory disclaimers ("don\'t remember exactly", "almost a year ago") with deduplication', () => {
    const res = analyzeHedging(
      "I might have done both. I don't remember exactly, it was almost a year ago.",
    );

    // Expects: "might have" (-0.16), "don't remember exactly" (-0.22), "almost a year ago" (-0.22)
    expect(res.hedgeCount).toBe(3);
    expect(res.markers.map((m) => m.text)).toEqual([
      'might have',
      "don't remember exactly",
      'almost a year ago',
    ]);
    expect(res.markers.map((m) => m.category)).toEqual([
      'WEAK_MODAL',
      'MEMORY_DISCLAIMER',
      'MEMORY_DISCLAIMER',
    ]);
    // 0.75 - 0.16 - 0.22 - 0.22 = 0.15
    expect(res.commitmentScore).toBe(0.15);
  });

  it('flags temporal/quantitative "around" ("around 8pm", "around $50,000") as APPROXIMATOR', () => {
    const t = analyzeHedging('I ordered pizza around 8pm and watched TV.');
    expect(t.hedgeCount).toBe(1);
    expect(t.markers[0].text).toBe('around');
    expect(t.markers[0].category).toBe('APPROXIMATOR');

    const money = analyzeHedging('The fee was around $50,000.');
    expect(money.hedgeCount).toBe(1);
    expect(money.markers[0].text).toBe('around');
    expect(money.markers[0].category).toBe('APPROXIMATOR');

    const wordNum = analyzeHedging('There were around ten people in the lobby.');
    expect(wordNum.hedgeCount).toBe(1);
    expect(wordNum.markers[0].category).toBe('APPROXIMATOR');
  });

  it('does NOT flag spatial "around" ("walked around the building") as a hedge', () => {
    const spatial1 = analyzeHedging('I walked around the building and checked the locks.');
    expect(spatial1.hedgeCount).toBe(0);
    expect(spatial1.markers).toEqual([]);
    expect(spatial1.commitmentScore).toBe(0.75);

    const spatial2 = analyzeHedging('We drove around town before heading back.');
    expect(spatial2.hedgeCount).toBe(0);
    expect(spatial2.markers).toEqual([]);

    // Clause boundary stops "around" from scanning into next sentence's time
    const crossClause = analyzeHedging('I walked around the yard. At 8pm I went inside.');
    expect(crossClause.hedgeCount).toBe(0);
  });

  it('does NOT flag calendar month "May" as a weak modal, while flagging modal "may"', () => {
    const inMay = analyzeHedging('Looking at the export, there were 11 emails in May.');
    expect(inMay.hedgeCount).toBe(0);
    expect(inMay.markers).toEqual([]);

    const mayDate = analyzeHedging('We signed the addendum on May 15 at headquarters.');
    expect(mayDate.hedgeCount).toBe(0);
    expect(mayDate.markers).toEqual([]);

    const modalMay = analyzeHedging('I may call him tomorrow to confirm.');
    expect(modalMay.hedgeCount).toBe(1);
    expect(modalMay.markers[0].category).toBe('WEAK_MODAL');
    expect(modalMay.markers[0].text).toBe('may');
  });

  it('deduplicates overlapping phrases using longest-match-wins ("somewhere around", "No, never")', () => {
    const text = 'No, never. It was somewhere around 7:30 PM.';
    const res = analyzeHedging(text);

    expect(res.absolutistCount).toBe(1);
    expect(res.hedgeCount).toBe(1);
    expect(res.markers.map((m) => m.text)).toEqual([
      'No, never',
      'somewhere around',
    ]);
  });

  it('returns exact character span bounds matching text.slice(start, end) for every marker', () => {
    const text =
      "I think I went out briefly to get some groceries, maybe around 7:30, or something, and I don't recall every single detail.";
    const res = analyzeHedging(text);

    expect(res.markers.length).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < res.markers.length; i += 1) {
      const m = res.markers[i];
      expect(text.slice(m.start, m.end)).toBe(m.text);
      if (i > 0) {
        expect(m.start).toBeGreaterThanOrEqual(res.markers[i - 1].end);
      }
    }
  });

  it('clamps commitmentScore strictly within [0.10, 1.00] under extreme hedging or absolutism', () => {
    const extremeHedge = analyzeHedging(
      "I think I believe I guess maybe perhaps I might have could have roughly about don't remember don't recall can't be sure hard to say sort of kind of.",
    );
    expect(extremeHedge.commitmentScore).toBe(0.1);

    const extremeAbsolutist = analyzeHedging(
      'No, never. Always, 100%, definitely, certainly, absolutely, without question, at no point, not once.',
    );
    expect(extremeAbsolutist.commitmentScore).toBe(1.0);
  });

  it('handles curly apostrophes and empty/whitespace strings safely', () => {
    const curly = analyzeHedging('I don\u2019t remember exactly.');
    expect(curly.hedgeCount).toBe(1);
    expect(curly.markers[0].category).toBe('MEMORY_DISCLAIMER');

    const empty = analyzeHedging('   ');
    expect(empty.commitmentScore).toBe(0.75);
    expect(empty.markers).toEqual([]);
  });
});
