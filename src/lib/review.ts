'use client';

import { useCallback, useState } from 'react';
import type { AnalysisReport, AnalyzedFinding, SampleCase } from '@/engine/types';
import { reportFingerprint } from '@/lib/session';

/**
 * A reviewer's decision about one finding:
 * - 'dismissed': a contradiction the reviewer moved to the dismissed group
 * - 'restored':  an item CrossCheck dismissed that the reviewer brought back
 */
export type ReviewOverride = 'dismissed' | 'restored';
export type ReviewOverrides = Record<string, ReviewOverride>;

export interface DismissedItem {
  finding: AnalyzedFinding;
  dismissedBy: 'crosscheck' | 'reviewer';
}

export interface Review {
  /** Findings shown as cards, in report order (already sorted by confidence). */
  active: AnalyzedFinding[];
  /** Reviewer-dismissed first, then the ones CrossCheck checked and dismissed. */
  dismissed: DismissedItem[];
}

export function buildReview(report: AnalysisReport | null, overrides: ReviewOverrides): Review {
  if (!report) return { active: [], dismissed: [] };

  const active = [
    ...report.activeFindings.filter((f) => overrides[f.id] !== 'dismissed'),
    ...report.suppressedFindings.filter((f) => overrides[f.id] === 'restored'),
  ];

  const dismissed: DismissedItem[] = [
    ...report.activeFindings
      .filter((f) => overrides[f.id] === 'dismissed')
      .map((finding) => ({ finding, dismissedBy: 'reviewer' as const })),
    ...report.suppressedFindings
      .filter((f) => overrides[f.id] !== 'restored')
      .map((finding) => ({ finding, dismissedBy: 'crosscheck' as const })),
  ];

  return { active, dismissed };
}

const STORAGE_PREFIX = 'crosscheck:review:v2:';

/**
 * Where a report's decisions are kept. Built-in examples are keyed by case;
 * your own depositions by a hash of the report's content, which stays the
 * same when the report is restored after a reload.
 */
export function reviewStorageKey(
  report: AnalysisReport | null,
  example: SampleCase | null,
): string | null {
  if (!report) return null;
  if (report.audit.executionMode === 'deterministic_replay' && example) {
    return `example:${example.id}`;
  }
  return `report:${reportFingerprint(report)}`;
}

/**
 * Examples are public samples, so their decisions are remembered across
 * visits (localStorage). Decisions about your own depositions last only as
 * long as the report itself: this tab (sessionStorage).
 */
function storeFor(key: string): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return key.startsWith('example:') ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Parses stored decisions, keeping only well-formed entries. */
export function parseOverrides(raw: string | null): ReviewOverrides {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ReviewOverrides = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === 'dismissed' || value === 'restored') result[id] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function readOverrides(key: string): ReviewOverrides {
  try {
    return parseOverrides(storeFor(key)?.getItem(STORAGE_PREFIX + key) ?? null);
  } catch {
    return {};
  }
}

export function writeOverrides(key: string, overrides: ReviewOverrides): void {
  try {
    const store = storeFor(key);
    if (!store) return;
    if (Object.keys(overrides).length === 0) {
      store.removeItem(STORAGE_PREFIX + key);
    } else {
      store.setItem(STORAGE_PREFIX + key, JSON.stringify(overrides));
    }
  } catch {
    // Storage full or unavailable: decisions still apply for this visit.
  }
}

/**
 * Earlier versions kept decisions about your own reports in localStorage
 * under a random report id that could never be looked up again. Remove them.
 */
export function forgetOldReportDecisions(): void {
  try {
    const store = window.localStorage;
    const stale: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(`${STORAGE_PREFIX}report:`)) stale.push(key);
    }
    for (const key of stale) store.removeItem(key);
  } catch {
    // Storage unavailable: nothing to clean up.
  }
}

/**
 * Dismiss/restore decisions for the report on screen (see reviewStorageKey
 * and storeFor). Only finding ids are stored, never transcript text.
 */
export function useReviewOverrides(storageKey: string | null) {
  const [state, setState] = useState<{ key: string | null; overrides: ReviewOverrides }>({
    key: null,
    overrides: {},
  });

  // Read saved decisions in the same render the key changes, so the results
  // view never mounts with a dismissed finding still counted as active.
  // (The key is only non-null after a comparison has run in the browser.)
  if (state.key !== storageKey) {
    setState({
      key: storageKey,
      overrides: storageKey && typeof window !== 'undefined' ? readOverrides(storageKey) : {},
    });
  }

  const setOverride = useCallback((id: string, value: ReviewOverride | null) => {
    setState((prev) => {
      const next = { ...prev.overrides };
      if (value) next[id] = value;
      else delete next[id];
      if (prev.key) writeOverrides(prev.key, next);
      return { key: prev.key, overrides: next };
    });
  }, []);

  const overrides = state.key === storageKey ? state.overrides : {};
  return { overrides, setOverride };
}
