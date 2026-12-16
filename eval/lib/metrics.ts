/**
 * Pure scoring of one case run (labels vs findings) plus aggregation helpers.
 * Works on plain JSON-friendly records so results files can be re-scored later.
 */
import { matchFindings, quotesOverlap, type LabelType } from './match';

export type { LabelType } from './match';
export type ActualType = LabelType | 'MISSING';

export const LABEL_TYPES: readonly LabelType[] = ['DIRECT', 'INFERENTIAL', 'FALSE_POSITIVE'];
export const ACTUAL_TYPES: readonly ActualType[] = ['DIRECT', 'INFERENTIAL', 'FALSE_POSITIVE', 'MISSING'];

export interface ExpectedItem {
  type: LabelType;
  t1: string;
  t2: string;
  why?: string;
  /** Witness-answer turn containing t1 / t2, when the label could be located (for same-topic hints). */
  t1TurnId?: string | null;
  t2TurnId?: string | null;
}

export interface QuoteSide {
  requested: string;
  verified: string;
  matchType: string;
  score: number;
  citation: string;
  turnId: string | null;
}

export interface FindingRecord {
  id: string;
  topic: string;
  finalType: LabelType;
  llmType: LabelType;
  overridden: boolean;
  ruleId: string;
  reason: string;
  confidence: number | null;
  mechanism: string;
  t1: QuoteSide;
  t2: QuoteSide;
  defense: { reconcilable: boolean; basis: string } | null;
}

/** The quote used for matching: the grounded text, else what the extractor asked for. */
export function quoteText(side: QuoteSide): string {
  return side.verified || side.requested;
}

export function isActive(type: LabelType): boolean {
  return type !== 'FALSE_POSITIVE';
}

export interface ItemOutcome {
  index: number;
  type: LabelType;
  t1: string;
  t2: string;
  why: string;
  actual: ActualType;
  findingId: string | null;
  llmType: LabelType | null;
  ruleId: string | null;
  confidence: number | null;
  matchScore: number;
  duplicateIds: string[];
  /** finalType === label; null when nothing matched. */
  typeCorrect: boolean | null;
  /** DIRECT/INFERENTIAL label: found as an active finding. FALSE_POSITIVE label: not active. */
  pass: boolean;
}

export interface UnmatchedFinding {
  findingId: string;
  topic: string;
  finalType: LabelType;
  llmType: LabelType;
  ruleId: string;
  confidence: number | null;
  t1: string;
  t2: string;
  /** Expected items on the same topic (see topicRelations). Empty = a plain extra. */
  related: TopicRelation[];
}

/**
 * How an unmatched finding relates to a labelled item: one of its quotes overlaps
 * the label's quote, or sits in the same witness answer as it, in either deposition.
 */
export type RelationVia = 't1-quote' | 't2-quote' | 't1-answer' | 't2-answer';

export interface TopicRelation {
  index: number;
  via: RelationVia[];
}

export type OverrideDirection = 'toward' | 'away' | 'lateral' | 'unlabeled';

export interface OverrideRecord {
  findingId: string;
  from: LabelType;
  to: LabelType;
  label: LabelType | null;
  labelSource: 'item' | 'negative-control' | null;
  expectedIndex: number | null;
  direction: OverrideDirection;
  ruleId: string;
}

export interface Counts {
  /** Expected DIRECT + INFERENTIAL items. */
  positives: number;
  /** ...of which matched by an active finding. */
  found: number;
  /** Expected items (any type) matched by some finding. */
  matched: number;
  /** ...of which finalType equals the label. */
  typeCorrect: number;
  /** ...of which the extractor's own type equals the label. */
  llmTypeCorrect: number;
  fpItems: number;
  fpPass: number;
  active: number;
  activeMatchedPositive: number;
  /** Active findings matching no expected item (strict). */
  unmatchedActive: number;
  /** ...of which "same topic, different pair": related to an expected item on one side. */
  sameTopicActive: number;
  duplicateActive: number;
  /** Expected DIRECT/INFERENTIAL items found strictly or by a same-topic active finding (lenient recall). */
  topicFound: number;
  negativeControls: number;
  negativeControlActive: number;
  overrides: Record<OverrideDirection, number>;
  confusion: Record<LabelType, Record<ActualType, number>>;
}

export interface CaseScore {
  negativeControl: boolean;
  items: ItemOutcome[];
  unmatchedActive: UnmatchedFinding[];
  unmatchedSuppressed: number;
  duplicates: Array<{ findingId: string; expectedIndex: number; finalType: LabelType }>;
  overrides: OverrideRecord[];
  counts: Counts;
}

function emptyConfusion(): Record<LabelType, Record<ActualType, number>> {
  const row = (): Record<ActualType, number> => ({ DIRECT: 0, INFERENTIAL: 0, FALSE_POSITIVE: 0, MISSING: 0 });
  return { DIRECT: row(), INFERENTIAL: row(), FALSE_POSITIVE: row() };
}

export function emptyCounts(): Counts {
  return {
    positives: 0,
    found: 0,
    matched: 0,
    typeCorrect: 0,
    llmTypeCorrect: 0,
    fpItems: 0,
    fpPass: 0,
    active: 0,
    activeMatchedPositive: 0,
    unmatchedActive: 0,
    sameTopicActive: 0,
    duplicateActive: 0,
    topicFound: 0,
    negativeControls: 0,
    negativeControlActive: 0,
    overrides: { toward: 0, away: 0, lateral: 0, unlabeled: 0 },
    confusion: emptyConfusion(),
  };
}

/** Adds b into a (mutates and returns a). */
export function addCounts(a: Counts, b: Counts): Counts {
  const numericKeys = [
    'positives', 'found', 'matched', 'typeCorrect', 'llmTypeCorrect', 'fpItems', 'fpPass', 'active',
    'activeMatchedPositive', 'unmatchedActive', 'sameTopicActive', 'duplicateActive', 'topicFound',
    'negativeControls', 'negativeControlActive',
  ] as const;
  for (const k of numericKeys) a[k] += b[k];
  for (const d of Object.keys(a.overrides) as OverrideDirection[]) a.overrides[d] += b.overrides[d];
  for (const e of LABEL_TYPES) {
    for (const x of ACTUAL_TYPES) a.confusion[e][x] += b.confusion[e][x];
  }
  return a;
}

const SEVERITY: Record<LabelType, number> = { FALSE_POSITIVE: 0, INFERENTIAL: 1, DIRECT: 2 };

/** Did changing `from` -> `to` move the type closer to `label` on the FP < INFERENTIAL < DIRECT scale? */
export function overrideDirection(from: LabelType, to: LabelType, label: LabelType | null): OverrideDirection {
  if (label === null) return 'unlabeled';
  const before = Math.abs(SEVERITY[from] - SEVERITY[label]);
  const after = Math.abs(SEVERITY[to] - SEVERITY[label]);
  if (after < before) return 'toward';
  if (after > before) return 'away';
  return 'lateral';
}

/** Labelled items an (unmatched) finding shares a quote or a witness answer with, on either side. */
export function topicRelations(f: FindingRecord, expected: readonly ExpectedItem[]): TopicRelation[] {
  const t1 = quoteText(f.t1);
  const t2 = quoteText(f.t2);
  const out: TopicRelation[] = [];
  expected.forEach((e, index) => {
    const via: RelationVia[] = [];
    if (quotesOverlap(t1, e.t1)) via.push('t1-quote');
    if (quotesOverlap(t2, e.t2)) via.push('t2-quote');
    if (e.t1TurnId && f.t1.turnId === e.t1TurnId) via.push('t1-answer');
    if (e.t2TurnId && f.t2.turnId === e.t2TurnId) via.push('t2-answer');
    if (via.length > 0) out.push({ index, via });
  });
  return out;
}

export function isNegativeControl(expected: readonly Pick<ExpectedItem, 'type'>[]): boolean {
  return expected.every((e) => e.type === 'FALSE_POSITIVE');
}

export function scoreCase(expected: readonly ExpectedItem[], findings: readonly FindingRecord[]): CaseScore {
  const match = matchFindings(
    expected,
    findings.map((f) => ({ finalType: f.finalType, t1: quoteText(f.t1), t2: quoteText(f.t2) })),
  );
  const negativeControl = isNegativeControl(expected);
  const counts = emptyCounts();
  counts.negativeControls = negativeControl ? 1 : 0;

  const items: ItemOutcome[] = expected.map((e, ei) => {
    const fi = match.expectedToFinding[ei];
    const f = fi === null ? null : findings[fi];
    const actual: ActualType = f ? f.finalType : 'MISSING';
    const duplicateIds = findings.filter((_, j) => match.duplicateOf[j] === ei).map((d) => d.id);
    const typeCorrect = f ? f.finalType === e.type : null;
    const pass = e.type === 'FALSE_POSITIVE' ? !f || !isActive(f.finalType) : f !== null && isActive(f.finalType);

    counts.confusion[e.type][actual] += 1;
    if (e.type === 'FALSE_POSITIVE') {
      counts.fpItems += 1;
      if (pass) counts.fpPass += 1;
    } else {
      counts.positives += 1;
      if (pass) counts.found += 1;
    }
    if (f) {
      counts.matched += 1;
      if (typeCorrect) counts.typeCorrect += 1;
      if (f.llmType === e.type) counts.llmTypeCorrect += 1;
    }

    return {
      index: ei,
      type: e.type,
      t1: e.t1,
      t2: e.t2,
      why: e.why ?? '',
      actual,
      findingId: f?.id ?? null,
      llmType: f?.llmType ?? null,
      ruleId: f?.ruleId ?? null,
      confidence: f?.confidence ?? null,
      matchScore: match.scores[ei],
      duplicateIds,
      typeCorrect,
      pass,
    };
  });

  const unmatchedActive: UnmatchedFinding[] = [];
  const duplicates: CaseScore['duplicates'] = [];
  const overrides: OverrideRecord[] = [];
  let unmatchedSuppressed = 0;

  findings.forEach((f, fi) => {
    const active = isActive(f.finalType);
    const assigned = match.findingToExpected[fi];
    const dupOf = match.duplicateOf[fi];
    const labelIndex = assigned ?? dupOf;

    if (active) {
      counts.active += 1;
      if (assigned !== null && expected[assigned].type !== 'FALSE_POSITIVE') counts.activeMatchedPositive += 1;
    }

    if (assigned === null && dupOf !== null) {
      duplicates.push({ findingId: f.id, expectedIndex: dupOf, finalType: f.finalType });
      if (active) counts.duplicateActive += 1;
    } else if (assigned === null) {
      if (active) {
        const related = topicRelations(f, expected);
        counts.unmatchedActive += 1;
        if (related.length > 0) counts.sameTopicActive += 1;
        unmatchedActive.push({
          findingId: f.id,
          topic: f.topic,
          finalType: f.finalType,
          llmType: f.llmType,
          ruleId: f.ruleId,
          confidence: f.confidence,
          t1: quoteText(f.t1),
          t2: quoteText(f.t2),
          related,
        });
      } else {
        unmatchedSuppressed += 1;
      }
    }

    if (f.llmType !== f.finalType) {
      let label: LabelType | null = null;
      let labelSource: OverrideRecord['labelSource'] = null;
      if (labelIndex !== null) {
        label = expected[labelIndex].type;
        labelSource = 'item';
      } else if (negativeControl) {
        label = 'FALSE_POSITIVE';
        labelSource = 'negative-control';
      }
      const direction = overrideDirection(f.llmType, f.finalType, label);
      counts.overrides[direction] += 1;
      overrides.push({
        findingId: f.id,
        from: f.llmType,
        to: f.finalType,
        label,
        labelSource,
        expectedIndex: labelIndex,
        direction,
        ruleId: f.ruleId,
      });
    }
  });

  if (negativeControl) counts.negativeControlActive = counts.active;

  const coveredByTopic = new Set(unmatchedActive.flatMap((u) => u.related.map((r) => r.index)));
  counts.topicFound = items.filter((it) => it.type !== 'FALSE_POSITIVE' && (it.pass || coveredByTopic.has(it.index))).length;

  return { negativeControl, items, unmatchedActive, unmatchedSuppressed, duplicates, overrides, counts };
}

export interface ItemConsistency {
  index: number;
  type: LabelType;
  t1: string;
  t2: string;
  actuals: ActualType[];
  consistent: boolean;
  passes: number;
}

/** Per-item outcomes across repeated runs of the same case (runs[r][i] = item i in run r). */
export function itemConsistency(runs: readonly (readonly ItemOutcome[])[]): ItemConsistency[] {
  if (runs.length === 0) return [];
  return runs[0].map((first, i) => {
    const actuals = runs.map((r) => r[i]?.actual ?? 'MISSING');
    return {
      index: i,
      type: first.type,
      t1: first.t1,
      t2: first.t2,
      actuals,
      consistent: actuals.every((a) => a === actuals[0]),
      passes: runs.filter((r) => r[i]?.pass).length,
    };
  });
}

export function ratio(n: number, d: number): number | null {
  return d === 0 ? null : n / d;
}
