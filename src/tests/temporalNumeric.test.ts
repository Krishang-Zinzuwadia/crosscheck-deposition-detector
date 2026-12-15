import { describe, expect, it } from 'vitest';
import { compareTemporalNumeric } from '@/engine/temporalNumeric';

describe('Stage 3 — Temporal & Numeric Interval Tolerance Comparator', () => {
  // --------------------------------------------------------------------------
  // CLOCK TIME TESTS
  // --------------------------------------------------------------------------

  it('treats "around 8" vs "8:05" as OVERLAP within ±15m tolerance', () => {
    const res = compareTemporalNumeric('I arrived around 8.', 'I got in at 8:05.');
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(true);
    expect(res.gapValue).toBe(0);
    expect(res.midpointDelta).toBe(5);
    expect(res.severityScore).toBe(0);
  });

  it('treats "around 8:00 PM" vs "8:12 PM" as OVERLAP within ±15m tolerance', () => {
    const res = compareTemporalNumeric(
      'I got home around 8:00 PM.',
      'The alarm log shows 8:12 PM.',
    );
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(12);
    expect(res.severityScore).toBe(0);
  });

  it('treats "around 8" vs "8:45" as DISJOINT (30 min gap beyond ±15m tolerance)', () => {
    const res = compareTemporalNumeric('I arrived around 8.', 'I got in at 8:45.');
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(false);
    expect(res.gapValue).toBe(30);
    expect(res.midpointDelta).toBe(45);
    expect(res.severityScore).toBeGreaterThan(0.4);
  });

  it('treats "8:00 sharp" vs "8:15" as DISJOINT because "sharp" enforces ±0m exactness', () => {
    const res = compareTemporalNumeric(
      'I left at 8:00 sharp.',
      'The badge reader logged me at 8:15.',
    );
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(false);
    expect(res.t1Parsed?.isExact).toBe(true);
    expect(res.t1Parsed?.toleranceApplied).toBe(0);
    expect(res.gapValue).toBe(15);
    expect(res.midpointDelta).toBe(15);
  });

  it('detects Marcus Webb bedtime conflict ("Around 10, maybe 10:30." vs "It was late. Midnight maybe.") as DISJOINT', () => {
    const res = compareTemporalNumeric(
      'Around 10, maybe 10:30.',
      'It was late. Midnight maybe.',
      'What time did you go to sleep?',
      'What time did you go to sleep?',
    );
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(false);
    expect(res.gapValue).toBeGreaterThanOrEqual(55);
    expect(res.midpointDelta).toBeGreaterThanOrEqual(90);
    expect(res.t1Parsed?.isHedged).toBe(true);
    expect(res.t2Parsed?.isHedged).toBe(true);
  });

  it('handles midnight wrap-around ("around 11:55 PM" vs "12:05 AM") as OVERLAP with 10 min delta', () => {
    const res = compareTemporalNumeric(
      'I left the bar around 11:55 PM.',
      'The receipt timestamp says 12:05 AM.',
    );
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(true);
    expect(res.gapValue).toBe(0);
    expect(res.midpointDelta).toBe(10);
    expect(res.severityScore).toBe(0);
  });

  it('treats "noon" vs "12:00 PM" as EXACT equivalence (0 min delta)', () => {
    const res = compareTemporalNumeric(
      'We met at noon for lunch.',
      'The calendar invite was for 12:00 PM.',
    );
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(0);
    expect(res.summary).toMatch(/Exact clock-time equivalence/i);
  });

  it('recognizes simultaneous time ranges ("2:00 PM to 4:30 PM" vs "3:15 PM") as overlapping window', () => {
    const res = compareTemporalNumeric(
      'I remained inside Surgery Suite B from 2:00 PM to 4:30 PM.',
      'I stepped down to the nurses station at 3:15 PM.',
    );
    expect(res.domain).toBe('TIME');
    expect(res.overlaps).toBe(true);
    expect(res.gapValue).toBe(0);
  });

  // --------------------------------------------------------------------------
  // CURRENCY TESTS
  // --------------------------------------------------------------------------

  it('treats "roughly $50,000" vs "$48,500" as OVERLAP within ±15% currency tolerance', () => {
    const res = compareTemporalNumeric(
      'It was roughly $50,000.',
      'The final invoice came to $48,500.',
    );
    expect(res.domain).toBe('CURRENCY');
    expect(res.overlaps).toBe(true);
    expect(res.gapValue).toBe(0);
    expect(res.midpointDelta).toBe(1500);
    expect(res.severityScore).toBe(0);
  });

  it('treats "roughly $50,000" vs "$185,000" as DISJOINT with $127,500 gap', () => {
    const res = compareTemporalNumeric(
      'The total payment was roughly $50,000.',
      'The ledger shows we wired $185,000.',
    );
    expect(res.domain).toBe('CURRENCY');
    expect(res.overlaps).toBe(false);
    expect(res.gapValue).toBe(127500);
    expect(res.midpointDelta).toBe(135000);
    expect(res.severityScore).toBeGreaterThanOrEqual(0.85);
  });

  it('treats "$1.5 million" vs "$1,500,000" as EXACT currency overlap', () => {
    const res = compareTemporalNumeric(
      'The valuation was $1.5 million.',
      'The wire transfer was $1,500,000.',
    );
    expect(res.domain).toBe('CURRENCY');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(0);
  });

  it('treats "exactly $10,000" vs "$9,200" as DISJOINT ($800 gap)', () => {
    const res = compareTemporalNumeric(
      'The retainer was exactly $10,000.',
      'The check was written for $9,200.',
    );
    expect(res.domain).toBe('CURRENCY');
    expect(res.overlaps).toBe(false);
    expect(res.gapValue).toBe(800);
    expect(res.t1Parsed?.isExact).toBe(true);
  });

  it('treats "about $200" vs "$215" (Horizon Logistics control) as OVERLAP', () => {
    const res = compareTemporalNumeric(
      'The dispatch office approved about $200 for the courier.',
      'The receipt came to $215 for the same-day courier.',
    );
    expect(res.domain).toBe('CURRENCY');
    expect(res.overlaps).toBe(true);
    expect(res.severityScore).toBe(0);
  });

  // --------------------------------------------------------------------------
  // DURATION TESTS
  // --------------------------------------------------------------------------

  it('treats "about three weeks" vs "21 days" as OVERLAP (0 day midpoint delta)', () => {
    const res = compareTemporalNumeric(
      'The review took about three weeks.',
      'It ran for 21 days from start to finish.',
    );
    expect(res.domain).toBe('DURATION');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(0);
    expect(res.unit).toBe('days');
  });

  it('treats "half an hour" vs "30 minutes" as OVERLAP (0 min midpoint delta)', () => {
    const res = compareTemporalNumeric(
      'The meeting lasted half an hour.',
      'We met for 30 minutes.',
    );
    expect(res.domain).toBe('DURATION');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(0);
    expect(res.unit).toBe('min');
  });

  it('treats "roughly 45 minutes" vs "40 minutes" as OVERLAP within ±15% duration tolerance', () => {
    const res = compareTemporalNumeric(
      'The inspection took roughly 45 minutes.',
      'It lasted 40 minutes from start to sign-off.',
    );
    expect(res.domain).toBe('DURATION');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(5);
  });

  // --------------------------------------------------------------------------
  // COUNT & BOUND MODIFIER TESTS
  // --------------------------------------------------------------------------

  it('treats "maybe a dozen emails" vs "11 emails" as OVERLAP', () => {
    const res = compareTemporalNumeric(
      'I sent maybe a dozen emails in May.',
      'There were 11 emails in the export.',
    );
    expect(res.domain).toBe('COUNT');
    expect(res.overlaps).toBe(true);
    expect(res.midpointDelta).toBe(1);
    expect(res.severityScore).toBe(0);
  });

  it('treats "nearly 100" vs "92" as OVERLAP', () => {
    const res = compareTemporalNumeric(
      'Nearly 100 investors attended the presentation.',
      'The sign-in sheet recorded 92 investors.',
    );
    expect(res.domain).toBe('COUNT');
    expect(res.overlaps).toBe(true);
    expect(res.severityScore).toBe(0);
  });

  it('treats "over 100" vs "140" as OVERLAP', () => {
    const res = compareTemporalNumeric(
      'Over 100 pallets were shipped that week.',
      'Warehouse records show 140 pallets shipped.',
    );
    expect(res.domain).toBe('COUNT');
    expect(res.overlaps).toBe(true);
    expect(res.severityScore).toBe(0);
  });

  it('treats "fewer than 10" vs "25" as DISJOINT (15 count gap)', () => {
    const res = compareTemporalNumeric(
      'I made fewer than 10 calls to the vendor.',
      'Phone records show 25 calls to the vendor.',
    );
    expect(res.domain).toBe('COUNT');
    expect(res.overlaps).toBe(false);
    expect(res.gapValue).toBe(15);
    expect(res.severityScore).toBeGreaterThan(0.5);
  });

  it('enforces exclusive boundary on "fewer than 10" vs "10" as DISJOINT', () => {
    const res = compareTemporalNumeric(
      'Fewer than 10 employees had keycards.',
      'Exactly 10 employees held active keycards.',
    );
    expect(res.domain).toBe('COUNT');
    expect(res.overlaps).toBe(false);
  });

  // --------------------------------------------------------------------------
  // DATE ORDER / CHRONOLOGY TESTS
  // --------------------------------------------------------------------------

  it('detects DATE_ORDER conflict between "after October" and "September 15"', () => {
    const res = compareTemporalNumeric(
      'I did not sign the agreement until after October.',
      'The notarized contract is dated September 15.',
    );
    expect(res.domain).toBe('DATE_ORDER');
    expect(res.overlaps).toBe(false);
    expect(res.severityScore).toBe(0.85);
    expect(res.summary).toMatch(/Chronology conflict/i);
  });

  it('detects DATE_ORDER conflict between "after Monday morning rounds" and "Sunday evening"', () => {
    const res = compareTemporalNumeric(
      'I did not learn of any allergic reaction until after Monday morning rounds.',
      'I ordered epinephrine Sunday evening after seeing the rash.',
    );
    expect(res.domain).toBe('DATE_ORDER');
    expect(res.overlaps).toBe(false);
    expect(res.severityScore).toBe(0.85);
  });

  // --------------------------------------------------------------------------
  // PERCENTAGE & NONE FALLBACK TESTS
  // --------------------------------------------------------------------------

  it('compares PERCENTAGE intervals for overlap vs disjoint conflict', () => {
    const overlap = compareTemporalNumeric(
      'Our margin was roughly 50 percent.',
      'The audited margin came to 48%.',
    );
    expect(overlap.domain).toBe('PERCENTAGE');
    expect(overlap.overlaps).toBe(true);

    const disjoint = compareTemporalNumeric(
      'We owned 10% of the subsidiary.',
      'Tax filings list 75% ownership.',
    );
    expect(disjoint.domain).toBe('PERCENTAGE');
    expect(disjoint.overlaps).toBe(false);
    expect(disjoint.gapValue).toBe(65);
  });

  it('returns domain NONE when quotes contain no comparable temporal or numeric expressions', () => {
    const res = compareTemporalNumeric(
      'I was at home watching television.',
      'I walked my dog in the park.',
    );
    expect(res.domain).toBe('NONE');
    expect(res.overlaps).toBeNull();
    expect(res.t1Parsed).toBeNull();
    expect(res.t2Parsed).toBeNull();
    expect(res.severityScore).toBe(0);
  });
});
