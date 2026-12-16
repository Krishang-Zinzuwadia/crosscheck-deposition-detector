import type { AnalysisReport, SampleCase } from '@/engine/types';
import { exampleCaseName } from '@/lib/examples';
import {
  CROSS_EXAM_STEPS,
  STRENGTH_LABEL,
  TYPE_LABEL,
  bridgingAssumption,
  depositionDate,
  formatCitation,
  formatGeneratedAt,
  plainRationale,
  plainReason,
  provenanceNote,
  rebuttalCopy,
  reportEngine,
  summarizeFindings,
  witnessName,
} from '@/lib/format';
import { ledgerToText, readLedger } from '@/lib/ledger';
import type { Review } from '@/lib/review';

export const OFFLINE_NOTICE_SHORT =
  'No AI key was set up, so CrossCheck ran a basic offline check. It catches only obvious contradictions and will miss most. For a full analysis, enter an API key in CrossCheck for this session, or ask whoever set up CrossCheck to add one.';

export const OFFLINE_NOTICE = `Offline check only. ${OFFLINE_NOTICE_SHORT}`;

export const SCORING_NOTE =
  'Confidence scores are calculated by CrossCheck’s own fixed rules, not by the AI.';

/** The full report as plain text, for pasting into an email or memo. */
export function buildPlainTextReport(
  report: AnalysisReport,
  review: Review,
  example: SampleCase | null,
): string {
  const earlierDate = depositionDate(report.transcript1);
  const laterDate = depositionDate(report.transcript2);
  const engine = reportEngine(report);
  const out: string[] = [];

  out.push(`Deposition comparison: ${witnessName(report, example?.witnessName)}`);
  if (example) out.push(`${exampleCaseName(example)}, ${example.caseNumber} (example case)`);
  out.push(`Earlier deposition: ${earlierDate}`);
  out.push(
    `Later deposition: ${laterDate}${report.audit.elapsedBetweenDepositions ? ` (${report.audit.elapsedBetweenDepositions})` : ''}`,
  );
  out.push(`Prepared ${formatGeneratedAt(report.generatedAt)}. ${engine.label}.`);
  out.push(SCORING_NOTE);
  if (engine.kind === 'offline') {
    out.push('');
    out.push(OFFLINE_NOTICE);
  }
  out.push('');
  out.push(summarizeFindings(review.active, review.dismissed.length));

  review.active.forEach((f, index) => {
    const c = f.confidence;
    out.push('');
    out.push(`${index + 1}. ${TYPE_LABEL[f.finalType]}: ${f.topic}`);
    out.push(
      `   Confidence ${c.finalScore} (${STRENGTH_LABEL[c.impeachmentStrength]}). ${plainRationale(c.impeachmentRationale)}`,
    );
    out.push(`   Earlier, ${earlierDate}, ${formatCitation(f.t1Grounding)}:`);
    out.push(`     “${f.t1Grounding.verifiedQuote}”`);
    out.push(`   Later, ${laterDate}, ${formatCitation(f.t2Grounding)}:`);
    out.push(`     “${f.t2Grounding.verifiedQuote}”`);
    out.push(`   Why: ${plainReason(f.classification.reason)}`);
    const bridge = bridgingAssumption(f);
    if (bridge) out.push(`   This depends on: ${bridge}`);

    const ledger = readLedger(c);
    if (ledger) {
      out.push('   How the score was calculated:');
      out.push(...ledgerToText(ledger, '     '));
    }

    if (f.finalType !== 'FALSE_POSITIVE') {
      out.push('   Suggested cross-examination:');
      for (const step of CROSS_EXAM_STEPS) {
        out.push(`     ${step.label}: ${f.impeachmentScript[step.key]}`);
      }
    }

    if (f.finalType !== 'FALSE_POSITIVE' && f.defenseRebuttal?.defenseArgument) {
      const copy = rebuttalCopy(f.defenseRebuttal);
      if (copy.reconcilable) {
        out.push(`   ${copy.heading}: ${f.defenseRebuttal.defenseArgument}`);
      } else {
        out.push(`   ${copy.heading}. ${copy.intro}`);
        out.push(`   ${copy.textLabel}: ${f.defenseRebuttal.defenseArgument}`);
      }
      if (f.defenseRebuttal.counterImpeachmentTip) {
        out.push(`   ${copy.tipLabel}: ${f.defenseRebuttal.counterImpeachmentTip}`);
      }
    }
  });

  if (review.dismissed.length > 0) {
    out.push('');
    out.push(`Checked and dismissed (${review.dismissed.length})`);
    for (const { finding, dismissedBy } of review.dismissed) {
      out.push('');
      out.push(`- ${finding.topic}`);
      out.push(
        dismissedBy === 'reviewer'
          ? `  Dismissed by the reviewer. CrossCheck had rated it a ${TYPE_LABEL[finding.finalType].toLowerCase()} with confidence ${finding.confidence.finalScore}.`
          : `  ${plainReason(finding.classification.reason)}`,
      );
      out.push(`  Earlier: “${finding.t1Grounding.verifiedQuote}”`);
      out.push(`  Later: “${finding.t2Grounding.verifiedQuote}”`);
    }
  }

  const provenance = provenanceNote(report);
  if (provenance) {
    out.push('');
    out.push(provenance);
  }

  return out.join('\n');
}
