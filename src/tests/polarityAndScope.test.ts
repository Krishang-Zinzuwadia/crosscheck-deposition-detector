import { describe, expect, it } from 'vitest';
import { analyzePolarity } from '@/engine/polarity';
import { analyzeScopeAlignment } from '@/engine/scopeAlignment';

describe('Stage 3 — Polarity Inversion & 5-Domain Antonym Analyzer', () => {
  it('detects explicit negation flip with high opposition score', () => {
    const res = analyzePolarity(
      'No, never. I never signed any non-disclosure agreement with Meridian.',
      'I signed the mutual confidentiality agreement with Meridian on June 2nd.',
    );

    expect(res.t1Polarity).toBe('NEGATIVE');
    expect(res.t2Polarity).toBe('AFFIRMATIVE');
    expect(res.polarityInversion).toBe(true);
    expect(res.t1NegationMarkers.length).toBeGreaterThan(0);
    expect(res.t2NegationMarkers).toEqual([]);
    expect(res.matchedAntonymPairs.some((p) => p.domain === 'Action/Authorization')).toBe(true);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.9);
  });

  it('recognizes consistent negative polarity ("No." vs "I don\'t think I\'d met him face to face.") with zero inversion', () => {
    const res = analyzePolarity(
      "No. I'd never heard of him before this whole thing started.",
      "I don't think I'd met him face to face.",
    );

    expect(res.t1Polarity).toBe('NEGATIVE');
    expect(res.t2Polarity).toBe('NEGATIVE');
    expect(res.polarityInversion).toBe(false);
    expect(res.matchedAntonymPairs).toEqual([]);
    expect(res.oppositionScore).toBe(0);
  });

  it('handles rhetorical meta-denial ("I didn\'t say I\'d never been") without treating it as a negative denial', () => {
    const res = analyzePolarity(
      "No, never. I don't even know where that is.",
      "I mean, I've driven through that part of town. I didn't say I'd never been in that general area.",
    );

    expect(res.t1Polarity).toBe('NEGATIVE');
    expect(res.t2Polarity).toBe('AFFIRMATIVE');
    expect(res.polarityInversion).toBe(true);
    expect(res.t2NegationMarkers).toEqual([]);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.65);
  });

  it('detects Spatial/Alibi antonym opposition ("at home all evening" vs "went out ... groceries")', () => {
    const res = analyzePolarity(
      'I was at home all evening.',
      'I think I went out briefly to get some groceries, maybe around 7:30.',
    );

    expect(res.matchedAntonymPairs.some((p) => p.domain === 'Spatial/Alibi')).toBe(true);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.55);
  });

  it('detects Solitude/Contact antonym opposition ("No, I was alone" vs "neighbor Tom ... spoke with")', () => {
    const res = analyzePolarity(
      'No, I was alone. My wife was visiting her sister in Portland.',
      'I spoke with my neighbor Tom in the parking lot.',
    );

    expect(res.polarityInversion).toBe(true);
    expect(res.matchedAntonymPairs.some((p) => p.domain === 'Solitude/Contact')).toBe(true);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.9);
  });

  it('detects Knowledge/Ignorance antonym opposition ("never heard of" vs "familiar with" / "knew him")', () => {
    const res = analyzePolarity(
      "No. I'd never heard of Daniel Cho before November.",
      'I knew him from mutual friends and was familiar with his business.',
    );

    expect(res.polarityInversion).toBe(true);
    expect(res.matchedAntonymPairs.some((p) => p.domain === 'Knowledge/Ignorance')).toBe(true);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.9);
  });

  it('detects Sleep/Wakefulness antonym opposition ("fast asleep" vs "trouble sleeping")', () => {
    const res = analyzePolarity(
      'I was fast asleep in bed by 10 PM.',
      'I had trouble sleeping and stayed up watching TV.',
    );

    expect(res.matchedAntonymPairs.some((p) => p.domain === 'Sleep/Wakefulness')).toBe(true);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.55);
  });

  it('detects Action/Authorization antonym opposition ("vitals were textbook" vs "dropped sharply")', () => {
    const res = analyzePolarity(
      "None whatsoever. The patient's vitals were textbook from start to finish.",
      'Well, blood pressure dropped sharply for four minutes, which is why we paused the incision.',
    );

    expect(res.polarityInversion).toBe(true);
    expect(res.matchedAntonymPairs.some((p) => p.domain === 'Action/Authorization')).toBe(true);
    expect(res.oppositionScore).toBeGreaterThanOrEqual(0.9);
  });

  it('suppresses sideB action terms preceded by local negation ("didn\'t sign" must not clash with "never signed")', () => {
    const res = analyzePolarity(
      'I never signed the addendum.',
      "I didn't sign the addendum at all.",
    );

    expect(res.t1Polarity).toBe('NEGATIVE');
    expect(res.t2Polarity).toBe('NEGATIVE');
    expect(res.polarityInversion).toBe(false);
    expect(res.matchedAntonymPairs).toEqual([]);
    expect(res.oppositionScore).toBe(0);
  });
});

describe('Stage 3 — Entity & Question-Scope Alignment Analyzer', () => {
  it('computes strong shared-entity and topic overlap when both exchanges anchor on the same named person', () => {
    const res = analyzeScopeAlignment(
      'Had you ever communicated with Victor Alvarez of Caymus Holdings prior to April 4, 2023?',
      'No, never. I had zero contact with Victor Alvarez before this lawsuit was filed.',
      'And what about Victor Alvarez — did you speak with him before April 4, 2023?',
      'Yes, I exchanged several phone calls with Victor Alvarez in March 2023.',
      'Victor Alvarez',
    );

    expect(res.sharedEntities.some((e) => e.toLowerCase().includes('victor alvarez'))).toBe(true);
    expect(res.entityTopicOverlap).toBeGreaterThanOrEqual(0.45);
    expect(res.scopeShiftDetected).toBe(false);
    expect(res.scopeScore).toBeGreaterThanOrEqual(0.6);
  });

  it('detects Specific-to-General location scope shift (Hargrove Street "warehouse" -> "area")', () => {
    const res = analyzeScopeAlignment(
      'Have you ever been to the Hargrove Street warehouse?',
      "No, never. I don't even know where that is.",
      'Had you ever visited the Hargrove Street area?',
      "I mean, I've driven through that part of town. I didn't say I'd never been in that general area.",
      'Hargrove Street',
    );

    expect(res.scopeShiftDetected).toBe(true);
    expect(res.scopeShiftDetail).toMatch(/location scope shift/i);
    expect(res.sharedEntities.some((e) => e.toLowerCase().includes('hargrove'))).toBe(true);
    expect(res.questionScopeMatch).toBeLessThanOrEqual(0.45);
  });

  it('detects Modality scope shift (verbal "speak to" -> visual "see")', () => {
    const res = analyzeScopeAlignment(
      'Did you speak to anyone that night?',
      'No, I was alone. My wife was visiting her sister in Portland.',
      'Did anyone see you that evening?',
      'My neighbor, Tom, might have seen me. We waved or something in the parking lot.',
      'Neighbor Tom',
    );

    expect(res.scopeShiftDetected).toBe(true);
    expect(res.scopeShiftDetail).toMatch(/modality scope shift/i);
    expect(res.questionScopeMatch).toBeLessThanOrEqual(0.45);
  });

  it('detects Role/Capacity scope shift ("department chair" -> "private clinic")', () => {
    const res = analyzeScopeAlignment(
      'As department chair, did you ever approve off-label dosing protocols for post-operative recovery?',
      'As department chair, I never approved off-label dosing protocols at St. Jude.',
      'Counsel has produced records from your private practice showing off-label adjustments. Did you authorize those?',
      'In my private clinic consultations, I occasionally adjusted protocols for complex patients.',
      'Off-label dosing protocols',
    );

    expect(res.scopeShiftDetected).toBe(true);
    expect(res.scopeShiftDetail).toMatch(/role\/capacity scope shift/i);
    expect(res.questionScopeMatch).toBeLessThanOrEqual(0.45);
  });

  it('reports high questionScopeMatch and no scope shift on identical unshifted questions', () => {
    const res = analyzeScopeAlignment(
      'What time did you go to sleep?',
      'Around 10, maybe 10:30.',
      'What time did you go to sleep?',
      'It was late. Midnight maybe.',
      'bedtime',
    );

    expect(res.scopeShiftDetected).toBe(false);
    expect(res.scopeShiftDetail).toBeNull();
    expect(res.questionScopeMatch).toBeGreaterThanOrEqual(0.85);
  });
});
