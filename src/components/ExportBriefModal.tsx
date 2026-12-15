'use client';

import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  BookmarkSimple,
  Check,
  Copy,
  DownloadSimple,
  FileText,
  GitBranch,
  Printer,
  Scales,
  ShieldCheck,
  SlidersHorizontal,
  WarningOctagon,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { AnalysisReport, AnalyzedFinding, ConfidenceFactor } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface ExportBriefModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: AnalysisReport | null;
  caseTitle?: string;
  pinnedIds: Set<string>;
  dismissedIds: Set<string>;
  promotedIds: Set<string>;
  notes: Record<string, string>;
}

type ExportScope = 'ALL_ACTIVE' | 'PINNED_ONLY';

const FACTOR_KEYS: Array<{ key: ConfidenceFactor['key']; short: string; weight: number }> = [
  { key: 'grounding', short: 'G', weight: 20 },
  { key: 'commitment', short: 'C', weight: 22 },
  { key: 'opposition', short: 'O', weight: 25 },
  { key: 'scope', short: 'S', weight: 15 },
  { key: 'directness', short: 'D', weight: 10 },
  { key: 'precision', short: 'P', weight: 8 },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'deposition-brief';
}

function getFactorPoints(finding: AnalyzedFinding, key: ConfidenceFactor['key']): string {
  const factor = finding.confidence.factors.find((item) => item.key === key);
  return factor ? factor.weightedPoints.toFixed(1) : '0.0';
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

interface BriefOptions {
  scope: ExportScope;
  includeFre613: boolean;
  includeDefenseRebuttals: boolean;
  includeScoringAppendix: boolean;
}

function buildMarkdownBrief(
  report: AnalysisReport,
  title: string,
  directFindings: AnalyzedFinding[],
  inferentialFindings: AnalyzedFinding[],
  excludedSuppressedCount: number,
  pinnedIds: Set<string>,
  promotedIds: Set<string>,
  notes: Record<string, string>,
  options: BriefOptions,
): string {
  const witness =
    report.transcript1.metadata.witnessName ??
    report.transcript2.metadata.witnessName ??
    'Deponent';
  const dep1Date = report.transcript1.metadata.depositionDate ?? 'Deposition 1';
  const dep2Date = report.transcript2.metadata.depositionDate ?? 'Deposition 2';
  const allIncluded = [...directFindings, ...inferentialFindings];

  const lines: string[] = [
    `# COURTROOM IMPEACHMENT BRIEF — ${title}`,
    '',
    `- **Witness:** ${witness}`,
    `- **Depositions Compared:** ${dep1Date} vs. ${dep2Date}${report.audit.elapsedBetweenDepositions ? ` (${report.audit.elapsedBetweenDepositions})` : ''}`,
    `- **Brief Scope:** ${options.scope === 'PINNED_ONLY' ? 'Pinned for Cross-Examination Only' : 'All Active Contradictions'}`,
    `- **Included Findings:** ${allIncluded.length} (${directFindings.length} Direct, ${inferentialFindings.length} Inferential)`,
    `- **Excluded Suppressed False Positives:** ${excludedSuppressedCount}`,
    `- **Verification Engine:** CrossCheck Neuro-Symbolic Verifier (${report.audit.executionMode}, 0% LLM Score Pass-Through)`,
    `- **Generated:** ${formatDateTime(report.generatedAt)} | Report ID: \`${report.reportId}\``,
    '',
    '---',
    '',
  ];

  const appendFindingSection = (
    heading: string,
    items: AnalyzedFinding[],
    startIndex: number,
  ) => {
    lines.push(`## ${heading}`);
    lines.push('');
    if (items.length === 0) {
      lines.push('_None included under the selected scope._');
      lines.push('');
      return;
    }

    items.forEach((finding, idx) => {
      const num = startIndex + idx;
      const tags: string[] = [
        finding.finalType,
        `Confidence: ${finding.confidence.finalScore}%`,
        `Strength: ${finding.confidence.impeachmentStrength}`,
        `Rule: ${finding.classification.ruleId}`,
      ];
      if (pinnedIds.has(finding.id)) {
        tags.push('PINNED');
      }
      if (promotedIds.has(finding.id)) {
        tags.push('ATTORNEY PROMOTED');
      }
      if (finding.overridden) {
        tags.push(`OVERRIDDEN FROM ${finding.llmCandidateType}`);
      }

      lines.push(`### ${num}. ${finding.topic}`);
      lines.push(`> ${tags.join(' | ')}`);
      lines.push('');
      lines.push(`- **Deposition 1 (${finding.t1Grounding.citation}):** "${finding.t1Grounding.verifiedQuote}"`);
      lines.push(`- **Deposition 2 (${finding.t2Grounding.citation}):** "${finding.t2Grounding.verifiedQuote}"`);
      lines.push(`- **Legal Significance:** ${finding.legalSignificance}`);

      if (finding.finalType === 'INFERENTIAL' || finding.inferenceChain.bridgingAssumption) {
        lines.push(
          `- **Inference Chain:** Premise 1 (${finding.inferenceChain.premise1}) + Premise 2 (${finding.inferenceChain.premise2})${
            finding.inferenceChain.bridgingAssumption
              ? ` -> Bridging Assumption (${finding.inferenceChain.bridgingAssumption})`
              : ''
          } -> Conflict: ${finding.inferenceChain.conflictConclusion}`,
        );
      }

      if (options.includeFre613) {
        lines.push('');
        lines.push('**FRE 613(b) Cross-Examination Script:**');
        lines.push(`1. **Commit:** ${finding.impeachmentScript.commit}`);
        lines.push(`2. **Credit:** ${finding.impeachmentScript.credit}`);
        lines.push(`3. **Confront:** ${finding.impeachmentScript.confront}`);
      }

      if (options.includeDefenseRebuttals) {
        lines.push('');
        lines.push(
          `**Anticipated Defense Rebuttal (${finding.defenseRebuttal.reconciliationBasis.replace(/_/g, ' ')}):** ${finding.defenseRebuttal.defenseArgument}`,
        );
        lines.push(
          `**Counter-Impeachment Tip:** ${finding.defenseRebuttal.counterImpeachmentTip}`,
        );
      }

      const attorneyNote = notes[finding.id]?.trim();
      if (attorneyNote) {
        lines.push('');
        lines.push(`**Attorney Trial Note:** ${attorneyNote}`);
      }

      lines.push('');
    });
  };

  appendFindingSection('Section I. Direct Contradictions', directFindings, 1);
  appendFindingSection(
    'Section II. Inferential Contradictions',
    inferentialFindings,
    directFindings.length + 1,
  );

  if (options.includeScoringAppendix) {
    lines.push('---');
    lines.push('');
    lines.push('## Appendix A. Deterministic 6-Factor Scoring Proof');
    lines.push('');
    lines.push(
      'All scores are computed deterministically without LLM confidence pass-through: `G(20) + C(22) + O(25) + S(15) + D(10) + P(8) = 100 pts`, subject to auditable guardrails `[5–98%]`.',
    );
    lines.push('');
    lines.push('| # | Topic | Verdict | Rule ID | G(20) | C(22) | O(25) | S(15) | D(10) | P(8) | Base -> Final | Guardrails |');
    lines.push('|---|-------|---------|---------|------:|------:|------:|------:|------:|-----:|--------------:|------------|');
    allIncluded.forEach((finding, index) => {
      const guardrails =
        finding.confidence.guardrailsApplied.length > 0
          ? finding.confidence.guardrailsApplied.map((g) => g.id).join(', ')
          : 'None';
      lines.push(
        `| ${index + 1} | ${finding.topic.replace(/\|/g, '\\|')} | ${finding.finalType} | \`${finding.classification.ruleId}\` | ${getFactorPoints(finding, 'grounding')} | ${getFactorPoints(finding, 'commitment')} | ${getFactorPoints(finding, 'opposition')} | ${getFactorPoints(finding, 'scope')} | ${getFactorPoints(finding, 'directness')} | ${getFactorPoints(finding, 'precision')} | ${finding.confidence.baseScore.toFixed(1)} -> **${finding.confidence.finalScore}%** | ${guardrails} |`,
      );
    });
    lines.push('');
    lines.push(
      `_Note: ${excludedSuppressedCount} suppressed false-positive candidate${excludedSuppressedCount === 1 ? '' : 's'} were automatically quarantined and excluded from this trial brief._`,
    );
  }

  return lines.join('\n');
}

function buildPrintableHtml(
  report: AnalysisReport,
  title: string,
  directFindings: AnalyzedFinding[],
  inferentialFindings: AnalyzedFinding[],
  excludedSuppressedCount: number,
  pinnedIds: Set<string>,
  promotedIds: Set<string>,
  notes: Record<string, string>,
  options: BriefOptions,
): string {
  const witness =
    report.transcript1.metadata.witnessName ??
    report.transcript2.metadata.witnessName ??
    'Deponent';
  const dep1Date = report.transcript1.metadata.depositionDate ?? 'Deposition 1';
  const dep2Date = report.transcript2.metadata.depositionDate ?? 'Deposition 2';
  const allIncluded = [...directFindings, ...inferentialFindings];

  const renderItem = (finding: AnalyzedFinding, num: number) => {
    const isDirect = finding.finalType === 'DIRECT';
    const noteText = notes[finding.id]?.trim();
    return `
      <article class="finding">
        <div class="finding-header">
          <div>
            <h3>${num}. ${escapeHtml(finding.topic)}</h3>
            <div class="meta-row">
              <span class="badge ${isDirect ? 'badge-direct' : 'badge-inferential'}">${escapeHtml(finding.finalType)}</span>
              <span class="meta-pill">Confidence: ${finding.confidence.finalScore}%</span>
              <span class="meta-pill">Strength: ${escapeHtml(finding.confidence.impeachmentStrength)}</span>
              <span class="meta-pill mono">${escapeHtml(finding.classification.ruleId)}</span>
              ${pinnedIds.has(finding.id) ? '<span class="meta-pill">PINNED</span>' : ''}
              ${promotedIds.has(finding.id) ? '<span class="meta-pill">ATTORNEY PROMOTED</span>' : ''}
            </div>
          </div>
        </div>
        <div class="quotes">
          <div class="quote-box">
            <div class="quote-label">Deposition 1 · ${escapeHtml(finding.t1Grounding.citation)}</div>
            <p class="quote-text">&ldquo;${escapeHtml(finding.t1Grounding.verifiedQuote)}&rdquo;</p>
          </div>
          <div class="quote-box">
            <div class="quote-label">Deposition 2 · ${escapeHtml(finding.t2Grounding.citation)}</div>
            <p class="quote-text">&ldquo;${escapeHtml(finding.t2Grounding.verifiedQuote)}&rdquo;</p>
          </div>
        </div>
        <p class="detail"><strong>Legal Significance:</strong> ${escapeHtml(finding.legalSignificance)}</p>
        ${
          !isDirect || finding.inferenceChain.bridgingAssumption
            ? `<p class="detail"><strong>Inference Chain:</strong> ${escapeHtml(finding.inferenceChain.premise1)} + ${escapeHtml(finding.inferenceChain.premise2)}${
                finding.inferenceChain.bridgingAssumption
                  ? ` &rarr; <em>${escapeHtml(finding.inferenceChain.bridgingAssumption)}</em>`
                  : ''
              } &rarr; ${escapeHtml(finding.inferenceChain.conflictConclusion)}</p>`
            : ''
        }
        ${
          options.includeFre613
            ? `<div class="script-box">
                <div class="section-sub">FRE 613(b) Cross-Examination Script</div>
                <p><strong>1. Commit:</strong> ${escapeHtml(finding.impeachmentScript.commit)}</p>
                <p><strong>2. Credit:</strong> ${escapeHtml(finding.impeachmentScript.credit)}</p>
                <p><strong>3. Confront:</strong> ${escapeHtml(finding.impeachmentScript.confront)}</p>
              </div>`
            : ''
        }
        ${
          options.includeDefenseRebuttals
            ? `<div class="rebuttal-box">
                <p><strong>Anticipated Defense Rebuttal (${escapeHtml(finding.defenseRebuttal.reconciliationBasis.replace(/_/g, ' '))}):</strong> ${escapeHtml(finding.defenseRebuttal.defenseArgument)}</p>
                <p><strong>Counter-Impeachment Tip:</strong> ${escapeHtml(finding.defenseRebuttal.counterImpeachmentTip)}</p>
              </div>`
            : ''
        }
        ${
          noteText
            ? `<p class="note-box"><strong>Attorney Trial Note:</strong> ${escapeHtml(noteText)}</p>`
            : ''
        }
      </article>
    `;
  };

  const appendixHtml = options.includeScoringAppendix
    ? `
      <section class="appendix">
        <h2>Appendix A. Deterministic 6-Factor Scoring Proof</h2>
        <p class="appendix-intro">Formula: G(20) + C(22) + O(25) + S(15) + D(10) + P(8) = 100 pts. Zero LLM score pass-through. Clamped to [5–98%]. ${excludedSuppressedCount} suppressed false positives excluded.</p>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Topic</th>
              <th>Rule ID</th>
              <th>G</th>
              <th>C</th>
              <th>O</th>
              <th>S</th>
              <th>D</th>
              <th>P</th>
              <th>Base &rarr; Final</th>
            </tr>
          </thead>
          <tbody>
            ${allIncluded
              .map(
                (f, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td>${escapeHtml(f.topic)}</td>
                <td class="mono">${escapeHtml(f.classification.ruleId)}</td>
                <td class="num">${getFactorPoints(f, 'grounding')}</td>
                <td class="num">${getFactorPoints(f, 'commitment')}</td>
                <td class="num">${getFactorPoints(f, 'opposition')}</td>
                <td class="num">${getFactorPoints(f, 'scope')}</td>
                <td class="num">${getFactorPoints(f, 'directness')}</td>
                <td class="num">${getFactorPoints(f, 'precision')}</td>
                <td class="num"><strong>${f.confidence.baseScore.toFixed(1)} &rarr; ${f.confidence.finalScore}%</strong></td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </section>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Impeachment Brief — ${escapeHtml(title)}</title>
  <style>
    @page { size: letter portrait; margin: 0.7in 0.75in; }
    * { box-sizing: border-box; }
    body { font-family: Georgia, "Times New Roman", serif; color: #111827; margin: 0; line-height: 1.45; font-size: 10.5pt; }
    .header { border-bottom: 2px solid #1b365d; padding-bottom: 12px; margin-bottom: 18px; }
    .eyebrow { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 8.5pt; letter-spacing: 0.14em; text-transform: uppercase; color: #4b5563; }
    h1 { font-size: 18pt; margin: 4px 0 6px; color: #0f172a; }
    .submeta { font-family: system-ui, -apple-system, sans-serif; font-size: 9pt; color: #374151; }
    h2 { font-size: 13pt; color: #1b365d; border-bottom: 1px solid #d1d5db; padding-bottom: 4px; margin: 20px 0 10px; }
    h3 { font-size: 11.5pt; margin: 0 0 6px; color: #111827; }
    .finding { border: 1px solid #d1d5db; border-radius: 6px; padding: 11px 13px; margin-bottom: 12px; break-inside: avoid; page-break-inside: avoid; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; font-family: system-ui, sans-serif; font-size: 8.2pt; }
    .badge { padding: 1px 6px; border-radius: 3px; font-weight: 700; letter-spacing: 0.04em; }
    .badge-direct { background: #fef2f2; color: #991b1b; border: 1px solid #fca5a5; }
    .badge-inferential { background: #fffbeb; color: #92400e; border: 1px solid #fcd34d; }
    .meta-pill { padding: 1px 6px; border-radius: 3px; border: 1px solid #d1d5db; color: #374151; }
    .mono { font-family: ui-monospace, SFMono-Regular, monospace; }
    .quotes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 8px 0; }
    .quote-box { border: 1px solid #e5e7eb; background: #f9fafb; padding: 7px 9px; border-radius: 4px; }
    .quote-label { font-family: ui-monospace, monospace; font-size: 8pt; color: #4b5563; margin-bottom: 3px; }
    .quote-text { margin: 0; font-style: italic; font-size: 9.8pt; }
    .detail { margin: 6px 0; font-family: system-ui, sans-serif; font-size: 9.2pt; }
    .script-box, .rebuttal-box, .note-box { margin-top: 8px; padding: 7px 9px; border-left: 3px solid #1b365d; background: #f8fafc; font-family: system-ui, sans-serif; font-size: 9pt; }
    .rebuttal-box { border-left-color: #92400e; }
    .note-box { border-left-color: #047857; }
    .section-sub { font-weight: 700; margin-bottom: 4px; text-transform: uppercase; font-size: 8pt; letter-spacing: 0.08em; color: #1b365d; }
    .script-box p, .rebuttal-box p { margin: 3px 0; }
    .appendix { break-before: page; page-break-before: always; }
    .appendix-intro { font-family: system-ui, sans-serif; font-size: 8.8pt; color: #374151; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; font-family: system-ui, sans-serif; font-size: 8.3pt; }
    th, td { border: 1px solid #d1d5db; padding: 5px 6px; text-align: left; }
    th { background: #f3f4f6; font-weight: 700; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <header class="header">
    <div class="eyebrow">CrossCheck Courtroom Impeachment Brief &middot; Deterministic Verification</div>
    <h1>${escapeHtml(title)}</h1>
    <div class="submeta">
      <strong>Witness:</strong> ${escapeHtml(witness)} &middot;
      <strong>Depositions:</strong> ${escapeHtml(dep1Date)} vs. ${escapeHtml(dep2Date)} &middot;
      <strong>Included:</strong> ${allIncluded.length} (${directFindings.length} Direct, ${inferentialFindings.length} Inferential) &middot;
      <strong>Excluded False Positives:</strong> ${excludedSuppressedCount} &middot;
      <strong>Generated:</strong> ${escapeHtml(formatDateTime(report.generatedAt))}
    </div>
  </header>
  <section>
    <h2>Section I. Direct Contradictions (${directFindings.length})</h2>
    ${directFindings.length > 0 ? directFindings.map((f, i) => renderItem(f, i + 1)).join('') : '<p class="detail"><em>No direct contradictions included under the selected scope.</em></p>'}
  </section>
  <section>
    <h2>Section II. Inferential Contradictions (${inferentialFindings.length})</h2>
    ${inferentialFindings.length > 0 ? inferentialFindings.map((f, i) => renderItem(f, directFindings.length + i + 1)).join('') : '<p class="detail"><em>No inferential contradictions included under the selected scope.</em></p>'}
  </section>
  ${appendixHtml}
</body>
</html>`;
}

export function ExportBriefModal({
  open,
  onOpenChange,
  report,
  caseTitle,
  pinnedIds,
  dismissedIds,
  promotedIds,
  notes,
}: ExportBriefModalProps) {
  const [scope, setScope] = useState<ExportScope>('ALL_ACTIVE');
  const [includeFre613, setIncludeFre613] = useState(true);
  const [includeDefenseRebuttals, setIncludeDefenseRebuttals] = useState(true);
  const [includeScoringAppendix, setIncludeScoringAppendix] = useState(true);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);

  const resolvedTitle =
    caseTitle?.trim() ||
    report?.transcript1.metadata.caseCaption ||
    report?.transcript1.metadata.title ||
    'Deposition Impeachment Brief';

  const witnessName =
    report?.transcript1.metadata.witnessName ??
    report?.transcript2.metadata.witnessName ??
    'Deponent';

  const {
    allActiveFindings,
    pinnedActiveFindings,
    directFindings,
    inferentialFindings,
    excludedSuppressedCount,
  } = useMemo(() => {
    if (!report) {
      return {
        allActiveFindings: [] as AnalyzedFinding[],
        pinnedActiveFindings: [] as AnalyzedFinding[],
        directFindings: [] as AnalyzedFinding[],
        inferentialFindings: [] as AnalyzedFinding[],
        excludedSuppressedCount: 0,
      };
    }

    const active: AnalyzedFinding[] = [];
    let excludedCount = 0;

    for (const finding of report.allFindings) {
      const isDismissed = dismissedIds.has(finding.id);
      const isSuppressedFp =
        finding.finalType === 'FALSE_POSITIVE' && !promotedIds.has(finding.id);

      if (isDismissed || isSuppressedFp) {
        excludedCount += 1;
      } else {
        active.push(finding);
      }
    }

    const pinned = active.filter((item) => pinnedIds.has(item.id));
    const scoped = scope === 'PINNED_ONLY' ? pinned : active;

    const direct = scoped.filter((item) => item.finalType === 'DIRECT');
    const inferential = scoped.filter((item) => item.finalType !== 'DIRECT');

    return {
      allActiveFindings: active,
      pinnedActiveFindings: pinned,
      directFindings: direct,
      inferentialFindings: inferential,
      excludedSuppressedCount: excludedCount,
    };
  }, [report, dismissedIds, promotedIds, pinnedIds, scope]);

  const includedFindings = useMemo(
    () => [...directFindings, ...inferentialFindings],
    [directFindings, inferentialFindings],
  );

  const options: BriefOptions = {
    scope,
    includeFre613,
    includeDefenseRebuttals,
    includeScoringAppendix,
  };

  const handleCopyMarkdown = async () => {
    if (!report) {
      return;
    }
    const markdown = buildMarkdownBrief(
      report,
      resolvedTitle,
      directFindings,
      inferentialFindings,
      excludedSuppressedCount,
      pinnedIds,
      promotedIds,
      notes,
      options,
    );

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(markdown);
      } else {
        const helper = document.createElement('textarea');
        helper.value = markdown;
        helper.setAttribute('readonly', 'true');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopiedMarkdown(true);
      window.setTimeout(() => setCopiedMarkdown(false), 1800);
      toast.success('Copied courtroom brief as Markdown to clipboard.');
    } catch {
      toast.error('Unable to access clipboard. Try downloading the JSON bundle instead.');
    }
  };

  const handleDownloadJson = () => {
    if (!report) {
      return;
    }

    const bundle = {
      schemaVersion: 'crosscheck-brief-v1',
      exportedAt: new Date().toISOString(),
      caseTitle: resolvedTitle,
      witnessName,
      reportId: report.reportId,
      generatedAt: report.generatedAt,
      exportOptions: options,
      auditSummary: report.audit,
      excludedSuppressedCount,
      triageState: {
        pinnedIds: Array.from(pinnedIds),
        dismissedIds: Array.from(dismissedIds),
        promotedIds: Array.from(promotedIds),
        notes,
      },
      includedFindings: includedFindings.map((finding) => ({
        ...finding,
        attorneyNote: notes[finding.id] ?? null,
        isPinned: pinnedIds.has(finding.id),
        isAttorneyPromoted: promotedIds.has(finding.id),
      })),
    };

    try {
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `crosscheck-${slugify(resolvedTitle)}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      toast.success('Downloaded JSON audit bundle with full scoring metadata.');
    } catch {
      toast.error('Failed to generate JSON audit bundle.');
    }
  };

  const handlePrintPdf = () => {
    if (!report) {
      return;
    }

    const html = buildPrintableHtml(
      report,
      resolvedTitle,
      directFindings,
      inferentialFindings,
      excludedSuppressedCount,
      pinnedIds,
      promotedIds,
      notes,
      options,
    );

    const printWindow = window.open('', '_blank', 'width=960,height=780');
    if (printWindow) {
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
      window.setTimeout(() => {
        printWindow.print();
      }, 220);
      toast.info('Opened courtroom print dialog — choose "Save as PDF" to export.');
      return;
    }

    window.print();
    toast.info('Triggered browser print dialog for courtroom brief.');
  };

  const renderPreviewFinding = (finding: AnalyzedFinding, ordinal: number) => {
    const isDirect = finding.finalType === 'DIRECT';
    const isPinned = pinnedIds.has(finding.id);
    const isPromoted = promotedIds.has(finding.id);
    const attorneyNote = notes[finding.id]?.trim();

    return (
      <article
        key={finding.id}
        className={cn(
          'print-avoid-break rounded-xl border bg-[#0E131E] p-4',
          isDirect ? 'border-[#EF4444]/25' : 'border-[#F59E0B]/25',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em]',
                  isDirect
                    ? 'print-badge-direct border-[#EF4444]/35 bg-[#EF4444]/12 text-[#FCA5A5]'
                    : 'print-badge-inferential border-[#F59E0B]/35 bg-[#F59E0B]/12 text-[#FCD34D]',
                )}
              >
                {finding.finalType}
              </span>
              <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                {finding.classification.ruleId}
              </span>
              <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-[#9BA4B5]">
                Strength: {finding.confidence.impeachmentStrength}
              </span>
              {isPinned && (
                <span className="inline-flex items-center gap-1 rounded border border-[#34D399]/30 bg-[#10B981]/10 px-1.5 py-0.5 font-mono text-[9.5px] text-[#6EE7B7]">
                  <BookmarkSimple size={10} weight="fill" />
                  <span>Pinned</span>
                </span>
              )}
              {isPromoted && (
                <span className="rounded border border-[#C9A45A]/35 bg-[#C9A45A]/10 px-1.5 py-0.5 font-mono text-[9.5px] text-[#D8B56D]">
                  Attorney Promoted
                </span>
              )}
            </div>
            <h4 className="mt-1.5 font-serif text-[16.5px] font-medium text-[#F2EFE9]">
              {ordinal}. {finding.topic}
            </h4>
          </div>

          <div className="shrink-0 rounded-lg border border-[#C9A45A]/35 bg-[#C9A45A]/10 px-2.5 py-1 text-right font-mono tabular-nums">
            <span className="block text-[9px] uppercase tracking-[0.12em] text-[#C9A45A]">
              Deterministic
            </span>
            <span className="text-[15px] font-semibold text-[#F3D79B]">
              {finding.confidence.finalScore}%
            </span>
          </div>
        </div>

        {/* Verbatim Quotes */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="rounded-lg border border-white/[0.07] bg-[#090C13] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#C9A45A]/85">
              Deposition 1 · {finding.t1Grounding.citation}
            </p>
            <p className="mt-1.5 font-serif text-[13.5px] italic leading-relaxed text-[#F2EFE9]">
              &ldquo;{finding.t1Grounding.verifiedQuote}&rdquo;
            </p>
          </div>
          <div className="rounded-lg border border-white/[0.07] bg-[#090C13] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#93C5FD]/85">
              Deposition 2 · {finding.t2Grounding.citation}
            </p>
            <p className="mt-1.5 font-serif text-[13.5px] italic leading-relaxed text-[#F2EFE9]">
              &ldquo;{finding.t2Grounding.verifiedQuote}&rdquo;
            </p>
          </div>
        </div>

        <p className="mt-3 text-[12.5px] leading-relaxed text-[#CBD5E1]">
          <strong className="font-medium text-[#F2EFE9]">Legal Significance: </strong>
          {finding.legalSignificance}
        </p>

        {(!isDirect || finding.inferenceChain.bridgingAssumption) && (
          <div className="mt-2.5 rounded-lg border border-[#F59E0B]/20 bg-[#F59E0B]/[0.05] px-3 py-2 text-[12px] leading-relaxed text-[#E2E8F0]">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#FBBF24]">
              Inference Chain:{' '}
            </span>
            <span>
              {finding.inferenceChain.premise1} + {finding.inferenceChain.premise2}
              {finding.inferenceChain.bridgingAssumption
                ? ` → [${finding.inferenceChain.bridgingAssumption}]`
                : ''}
              {' → '}
              <strong className="text-[#F2EFE9]">
                {finding.inferenceChain.conflictConclusion}
              </strong>
            </span>
          </div>
        )}

        {includeFre613 && (
          <div className="mt-3 rounded-lg border border-[#C9A45A]/20 bg-[#121724] p-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C9A45A]">
              FRE 613(b) Cross-Examination Script
            </p>
            <ol className="mt-1.5 space-y-1.5 text-[12px] leading-relaxed text-[#CBD5E1]">
              <li>
                <strong className="text-[#F2EFE9]">1. Commit: </strong>
                {finding.impeachmentScript.commit}
              </li>
              <li>
                <strong className="text-[#F2EFE9]">2. Credit: </strong>
                {finding.impeachmentScript.credit}
              </li>
              <li>
                <strong className="text-[#F2EFE9]">3. Confront: </strong>
                {finding.impeachmentScript.confront}
              </li>
            </ol>
          </div>
        )}

        {includeDefenseRebuttals && (
          <div className="mt-2.5 rounded-lg border border-white/[0.07] bg-[#0B0F18] p-3 text-[12px] leading-relaxed text-[#9BA4B5]">
            <p>
              <strong className="text-[#D8B56D]">
                Anticipated Defense Rebuttal (
                {finding.defenseRebuttal.reconciliationBasis.replace(/_/g, ' ')}):{' '}
              </strong>
              {finding.defenseRebuttal.defenseArgument}
            </p>
            <p className="mt-1.5">
              <strong className="text-[#6EE7B7]">Counter-Impeachment Tip: </strong>
              {finding.defenseRebuttal.counterImpeachmentTip}
            </p>
          </div>
        )}

        {attorneyNote && (
          <div className="mt-2.5 rounded-lg border border-[#34D399]/25 bg-[#10B981]/[0.06] px-3 py-2 text-[12px] text-[#D1FAE5]">
            <strong className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6EE7B7]">
              Attorney Note:{' '}
            </strong>
            <span>{attorneyNote}</span>
          </div>
        )}
      </article>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-md" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[95vw] max-w-[1120px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#12100E] text-[#F2EFE9] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.06)] focus:outline-none">
          {/* Champagne top specular accent */}
          <div
            aria-hidden="true"
            className="no-print pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#C9A45A]/50 to-transparent"
          />

          {/* Header */}
          <div className="no-print flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#C9A45A]">
                  <Scales size={13} weight="duotone" />
                  <span>Courtroom Work Product</span>
                </span>
                <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9.5px] text-[#9BA4B5]">
                  {excludedSuppressedCount} False Positives Auto-Excluded
                </span>
              </div>
              <Dialog.Title className="mt-1 font-serif text-[21px] font-medium tracking-[-0.015em] text-[#F2EFE9]">
                Export Courtroom Impeachment Brief
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[12.5px] text-[#9BA4B5]">
                Configure scope and courtroom appendices, preview the formatted trial brief, and
                export as Markdown, structured JSON audit bundle, or print-ready PDF.
              </Dialog.Description>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close export brief modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9BA4B5] transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-[#F2EFE9]"
              >
                <X size={15} weight="bold" />
              </button>
            </Dialog.Close>
          </div>

          {!report ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <FileText size={36} weight="duotone" className="text-[#667085]" />
              <p className="mt-3 font-serif text-[18px] text-[#F2EFE9]">
                No Analysis Report Ready for Export
              </p>
              <p className="mt-1 max-w-md text-[13px] text-[#9BA4B5]">
                Run a deposition comparison first to assemble a trial-ready impeachment brief.
              </p>
            </div>
          ) : (
            <>
              {/* Configuration Controls Strip */}
              <div className="no-print border-b border-white/[0.07] bg-[#0A0E16] px-5 py-3.5 sm:px-6">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  {/* Scope Toggle */}
                  <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#0C0A08] p-1">
                    <button
                      type="button"
                      onClick={() => setScope('ALL_ACTIVE')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors',
                        scope === 'ALL_ACTIVE'
                          ? 'bg-[#171E2E] text-[#F2EFE9] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                          : 'text-[#8B95A9] hover:text-[#CBD5E1]',
                      )}
                    >
                      <span>All Active Contradictions</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-[#C9A45A] tabular-nums">
                        {allActiveFindings.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setScope('PINNED_ONLY')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors',
                        scope === 'PINNED_ONLY'
                          ? 'bg-[#171E2E] text-[#F2EFE9] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                          : 'text-[#8B95A9] hover:text-[#CBD5E1]',
                      )}
                    >
                      <BookmarkSimple size={13} weight="duotone" className="text-[#34D399]" />
                      <span>Pinned for Cross-Exam Only</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-[#6EE7B7] tabular-nums">
                        {pinnedActiveFindings.length}
                      </span>
                    </button>
                  </div>

                  {/* Section Toggles */}
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      {
                        label: 'FRE 613 Scripts',
                        checked: includeFre613,
                        onToggle: () => setIncludeFre613((prev) => !prev),
                      },
                      {
                        label: 'Defense Rebuttals',
                        checked: includeDefenseRebuttals,
                        onToggle: () => setIncludeDefenseRebuttals((prev) => !prev),
                      },
                      {
                        label: 'Deterministic Scoring Appendix',
                        checked: includeScoringAppendix,
                        onToggle: () => setIncludeScoringAppendix((prev) => !prev),
                      },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        role="switch"
                        aria-checked={opt.checked}
                        onClick={opt.onToggle}
                        className={cn(
                          'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                          opt.checked
                            ? 'border-[#C9A45A]/40 bg-[#C9A45A]/[0.10] text-[#F3D79B]'
                            : 'border-white/[0.08] bg-white/[0.02] text-[#8B95A9] hover:border-white/[0.15] hover:text-[#CBD5E1]',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-3.5 w-3.5 items-center justify-center rounded border transition-colors',
                            opt.checked
                              ? 'border-[#C9A45A] bg-[#C9A45A] text-[#0C0A08]'
                              : 'border-white/[0.2] bg-transparent',
                          )}
                        >
                          {opt.checked && <Check size={10} weight="bold" />}
                        </span>
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Live Dark-Obsidian Courtroom Brief Preview */}
              <div
                data-print-brief="true"
                className="print-brief-root min-h-0 flex-1 overflow-y-auto bg-[#080B11] px-5 py-5 obsidian-scroll sm:px-7"
              >
                <div className="mx-auto max-w-[920px] space-y-6 rounded-xl border border-white/[0.08] bg-[#0B0F18] p-5 sm:p-7">
                  {/* Brief Masthead */}
                  <div className="border-b border-white/[0.09] pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#C9A45A]">
                        CrossCheck Courtroom Impeachment Brief
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#6EE7B7]">
                        <ShieldCheck size={12} weight="duotone" />
                        <span>Verified · Zero LLM Score Pass-Through</span>
                      </span>
                    </div>

                    <h2 className="mt-2 font-serif text-[24px] font-medium leading-tight text-[#F2EFE9]">
                      {resolvedTitle}
                    </h2>

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#9BA4B5]">
                      <span>
                        <strong className="text-[#CBD5E1]">Witness:</strong> {witnessName}
                      </span>
                      <span>
                        <strong className="text-[#CBD5E1]">Depositions:</strong>{' '}
                        {report.transcript1.metadata.depositionDate ?? 'Deposition 1'} vs.{' '}
                        {report.transcript2.metadata.depositionDate ?? 'Deposition 2'}
                      </span>
                      <span>
                        <strong className="text-[#CBD5E1]">Findings:</strong>{' '}
                        {includedFindings.length} included ({excludedSuppressedCount} FP excluded)
                      </span>
                    </div>
                  </div>

                  {includedFindings.length === 0 ? (
                    <div className="rounded-xl border border-white/[0.07] bg-[#0E131E] px-6 py-10 text-center">
                      <BookmarkSimple
                        size={28}
                        weight="duotone"
                        className="mx-auto text-[#667085]"
                      />
                      <p className="mt-2.5 font-serif text-[17px] text-[#F2EFE9]">
                        {scope === 'PINNED_ONLY'
                          ? 'No findings are pinned for cross-examination yet'
                          : 'No active contradictions in this report'}
                      </p>
                      <p className="mt-1 text-[12.5px] text-[#8B95A9]">
                        {scope === 'PINNED_ONLY'
                          ? 'Switch scope to "All Active Contradictions" or pin key findings from the workbench first.'
                          : 'Consistent testimony verified with zero impeachable contradictions.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Section I: Direct Contradictions */}
                      <section className="space-y-3">
                        <div className="flex items-center gap-2 border-b border-white/[0.07] pb-2">
                          <WarningOctagon
                            size={16}
                            weight="duotone"
                            className="text-[#F87171]"
                          />
                          <h3 className="font-serif text-[18px] font-medium text-[#F2EFE9]">
                            Section I. Direct Contradictions
                          </h3>
                          <span className="rounded border border-[#EF4444]/30 bg-[#EF4444]/10 px-1.5 py-0.5 font-mono text-[10.5px] text-[#FCA5A5] tabular-nums">
                            {directFindings.length}
                          </span>
                        </div>

                        {directFindings.length === 0 ? (
                          <p className="text-[12.5px] italic text-[#7D879B]">
                            No direct contradictions included under the selected scope.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {directFindings.map((finding, idx) =>
                              renderPreviewFinding(finding, idx + 1),
                            )}
                          </div>
                        )}
                      </section>

                      {/* Section II: Inferential Contradictions */}
                      <section className="space-y-3">
                        <div className="flex items-center gap-2 border-b border-white/[0.07] pb-2">
                          <GitBranch size={16} weight="duotone" className="text-[#FBBF24]" />
                          <h3 className="font-serif text-[18px] font-medium text-[#F2EFE9]">
                            Section II. Inferential Contradictions
                          </h3>
                          <span className="rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1.5 py-0.5 font-mono text-[10.5px] text-[#FCD34D] tabular-nums">
                            {inferentialFindings.length}
                          </span>
                        </div>

                        {inferentialFindings.length === 0 ? (
                          <p className="text-[12.5px] italic text-[#7D879B]">
                            No inferential contradictions included under the selected scope.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {inferentialFindings.map((finding, idx) =>
                              renderPreviewFinding(finding, directFindings.length + idx + 1),
                            )}
                          </div>
                        )}
                      </section>

                      {/* Appendix A: Deterministic Scoring Proof Table */}
                      {includeScoringAppendix && (
                        <section className="print-page-break space-y-3 pt-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2">
                            <div className="flex items-center gap-2">
                              <SlidersHorizontal
                                size={16}
                                weight="duotone"
                                className="text-[#C9A45A]"
                              />
                              <h3 className="font-serif text-[18px] font-medium text-[#F2EFE9]">
                                Appendix A. Deterministic 6-Factor Scoring Proof
                              </h3>
                            </div>
                            <span className="font-mono text-[10px] text-[#8B95A9]">
                              G(20) + C(22) + O(25) + S(15) + D(10) + P(8) = 100 pts
                            </span>
                          </div>

                          <div className="overflow-x-auto rounded-lg border border-white/[0.07]">
                            <table className="w-full min-w-[680px] border-collapse text-left font-mono text-[11px]">
                              <thead className="border-b border-white/[0.08] bg-[#0F1420] text-[10px] uppercase tracking-[0.08em] text-[#8B95A9]">
                                <tr>
                                  <th className="px-3 py-2">#</th>
                                  <th className="px-3 py-2">Finding</th>
                                  <th className="px-2.5 py-2">Rule</th>
                                  {FACTOR_KEYS.map((col) => (
                                    <th key={col.key} className="px-2 py-2 text-right">
                                      {col.short}({col.weight})
                                    </th>
                                  ))}
                                  <th className="px-3 py-2 text-right">Base → Final</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06] bg-[#090C13] tabular-nums">
                                {includedFindings.map((finding, idx) => (
                                  <tr key={finding.id}>
                                    <td className="px-3 py-2 text-[#667085]">{idx + 1}</td>
                                    <td className="max-w-[210px] truncate px-3 py-2 font-sans text-[12px] text-[#F2EFE9]">
                                      {finding.topic}
                                    </td>
                                    <td className="px-2.5 py-2 text-[#CBD5E1]">
                                      {finding.classification.ruleId}
                                    </td>
                                    {FACTOR_KEYS.map((col) => (
                                      <td
                                        key={col.key}
                                        className="px-2 py-2 text-right text-[#9BA4B5]"
                                      >
                                        {getFactorPoints(finding, col.key)}
                                      </td>
                                    ))}
                                    <td className="px-3 py-2 text-right font-semibold text-[#D8B56D]">
                                      {finding.confidence.baseScore.toFixed(1)} →{' '}
                                      {finding.confidence.finalScore}%
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Export Actions Footer */}
              <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0A0D14] px-5 py-3.5 sm:px-6">
                <p className="font-mono text-[11px] text-[#7D879B]">
                  {includedFindings.length} finding{includedFindings.length === 1 ? '' : 's'} ready
                  for courtroom export
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdown()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#121724] px-3.5 text-[12.5px] font-medium text-[#F2EFE9] transition-colors hover:border-[#C9A45A]/45 hover:bg-[#171F30]"
                  >
                    {copiedMarkdown ? (
                      <Check size={15} weight="bold" className="text-[#34D399]" />
                    ) : (
                      <Copy size={15} weight="regular" className="text-[#C9A45A]" />
                    )}
                    <span>{copiedMarkdown ? 'Copied Markdown' : 'Copy Markdown Brief'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#121724] px-3.5 text-[12.5px] font-medium text-[#F2EFE9] transition-colors hover:border-[#C9A45A]/45 hover:bg-[#171F30]"
                  >
                    <DownloadSimple size={15} weight="regular" className="text-[#C9A45A]" />
                    <span>Download JSON Audit Bundle</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C9A45A] px-4 text-[12.5px] font-semibold text-[#0C0A08] transition-colors',
                      'hover:bg-[#D8B56D] active:bg-[#C6A15D]',
                      'shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_-8px_rgba(214,178,110,0.55)]',
                    )}
                  >
                    <Printer size={15} weight="bold" className="text-[#0C0A08]" />
                    <span>Print / Save as PDF</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
