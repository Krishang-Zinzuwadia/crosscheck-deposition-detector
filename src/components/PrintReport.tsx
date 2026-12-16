import type { AnalysisReport, DefenseRebuttal, SampleCase } from '@/engine/types';
import { exampleCaseName } from '@/lib/examples';
import {
  CROSS_EXAM_STEPS,
  STRENGTH_LABEL,
  TYPE_LABEL,
  bridgingAssumption,
  depositionDate,
  plainReason,
  formatCitation,
  formatGeneratedAt,
  provenanceNote,
  rebuttalCopy,
  reportEngine,
  summarizeFindings,
  witnessName,
} from '@/lib/format';
import { OFFLINE_NOTICE, SCORING_NOTE } from '@/lib/reportText';
import type { Review } from '@/lib/review';
import { ConfidenceLedger } from '@/components/ConfidenceLedger';

/**
 * The printable report. Hidden on screen; when printing, the app hides
 * itself and this takes its place, so "Save as PDF" gives a clean memo.
 */
export function PrintReport({
  report,
  review,
  example,
}: {
  report: AnalysisReport;
  review: Review;
  example: SampleCase | null;
}) {
  const earlierDate = depositionDate(report.transcript1);
  const laterDate = depositionDate(report.transcript2);
  const engine = reportEngine(report);
  const provenance = provenanceNote(report);

  return (
    <article className="hidden font-serif text-[11pt] leading-[1.45] text-black print:block">
      <header className="border-b border-black pb-3">
        <p className="font-sans text-[10pt]">CrossCheck deposition comparison</p>
        <h1 className="mt-1 text-[20pt] font-semibold leading-tight">
          {witnessName(report, example?.witnessName)}
        </h1>
        {example && (
          <p className="mt-0.5">
            <i>{exampleCaseName(example)}</i>, {example.caseNumber} (example case)
          </p>
        )}
        <table className="mt-2 font-sans text-[10pt]">
          <tbody>
            <tr>
              <th className="pr-4 text-left font-normal">Earlier deposition</th>
              <td>{earlierDate}</td>
            </tr>
            <tr>
              <th className="pr-4 text-left font-normal">Later deposition</th>
              <td>
                {laterDate}
                {report.audit.elapsedBetweenDepositions
                  ? ` (${report.audit.elapsedBetweenDepositions})`
                  : ''}
              </td>
            </tr>
            <tr>
              <th className="pr-4 text-left font-normal">Prepared</th>
              <td>
                {formatGeneratedAt(report.generatedAt)}. {engine.label}.
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mt-1.5 font-sans text-[9.5pt]">{SCORING_NOTE}</p>
      </header>

      {engine.kind === 'offline' && (
        <p className="mt-3 border border-black px-3 py-2 font-sans text-[10pt]">{OFFLINE_NOTICE}</p>
      )}

      <p className="mt-4 text-[12.5pt]">{summarizeFindings(review.active, review.dismissed.length)}</p>
      <p className="mt-1 font-sans text-[9.5pt]">
        Direct: the answers cannot both be true as stated. Inferential: they conflict once you accept
        one everyday assumption. Strength: Strong, Usable or Weak for impeachment.
      </p>

      {review.active.map((f, index) => {
        const bridge = bridgingAssumption(f);
        return (
          <section key={f.id} className="mt-6 border-t border-black/50 pt-3">
            <div className="print-avoid-break">
              <p className="font-sans text-[10pt] font-semibold">
                {TYPE_LABEL[f.finalType]}
                {f.finalType === 'FALSE_POSITIVE' ? ' (restored for review)' : ''} · Confidence{' '}
                {f.confidence.finalScore} ({STRENGTH_LABEL[f.confidence.impeachmentStrength]})
              </p>
              <h2 className="mt-0.5 text-[13.5pt] font-semibold leading-snug">
                {index + 1}. {f.topic}
              </h2>

              <table className="mt-2 w-full border-collapse">
                <tbody>
                  <tr className="align-top">
                    <td className="w-1/2 pr-4">
                      <p className="font-sans text-[9.5pt]">
                        <b>Earlier deposition</b>, {earlierDate}, {formatCitation(f.t1Grounding)}
                      </p>
                      <p className="mt-0.5">“{f.t1Grounding.verifiedQuote}”</p>
                    </td>
                    <td className="w-1/2 pl-4">
                      <p className="font-sans text-[9.5pt]">
                        <b>Later deposition</b>, {laterDate}, {formatCitation(f.t2Grounding)}
                      </p>
                      <p className="mt-0.5">“{f.t2Grounding.verifiedQuote}”</p>
                    </td>
                  </tr>
                </tbody>
              </table>

              <p className="mt-2">
                <b>Why:</b> {plainReason(f.classification.reason)}
              </p>
              {bridge && (
                <p className="mt-1">
                  <b>This depends on:</b> {bridge}
                </p>
              )}
            </div>

            <div className="mt-2 print-avoid-break font-sans">
              <p className="text-[10pt] font-semibold">How the score was calculated</p>
              <div className="mt-1">
                <ConfidenceLedger confidence={f.confidence} compact />
              </div>
            </div>

            {f.finalType !== 'FALSE_POSITIVE' && (
              <div className="mt-3 print-avoid-break">
                <p className="font-sans text-[10pt] font-semibold">Suggested cross-examination</p>
                <ol className="mt-1 space-y-1">
                  {CROSS_EXAM_STEPS.map((step) => (
                    <li key={step.key}>
                      <b>{step.label}.</b> {f.impeachmentScript[step.key]}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {f.finalType !== 'FALSE_POSITIVE' && f.defenseRebuttal?.defenseArgument && (
              <Rebuttal rebuttal={f.defenseRebuttal} />
            )}
          </section>
        );
      })}

      {review.dismissed.length > 0 && (
        <section className="mt-8 border-t border-black pt-3">
          <h2 className="text-[13.5pt] font-semibold">Checked and dismissed ({review.dismissed.length})</h2>
          <p className="mt-0.5 font-sans text-[9.5pt]">
            These looked like changes in the testimony but were judged not to be contradictions, or
            were dismissed by the reviewer.
          </p>
          <ul className="mt-2 space-y-3">
            {review.dismissed.map(({ finding, dismissedBy }) => (
              <li key={finding.id} className="print-avoid-break">
                <p className="font-semibold">{finding.topic}</p>
                <p>
                  {dismissedBy === 'reviewer'
                    ? `Dismissed by the reviewer. CrossCheck had rated it a ${TYPE_LABEL[finding.finalType].toLowerCase()} with confidence ${finding.confidence.finalScore}.`
                    : plainReason(finding.classification.reason)}
                </p>
                <p className="font-sans text-[9.5pt]">
                  Earlier: “{finding.t1Grounding.verifiedQuote}” Later: “
                  {finding.t2Grounding.verifiedQuote}”
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {provenance && (
        <footer className="mt-8 border-t border-black/50 pt-2 font-sans text-[8.5pt]">
          Prepared with CrossCheck. {provenance}
        </footer>
      )}
    </article>
  );
}

function Rebuttal({ rebuttal }: { rebuttal: DefenseRebuttal }) {
  const copy = rebuttalCopy(rebuttal);
  return (
    <div className="mt-3 print-avoid-break">
      <p className="font-sans text-[10pt] font-semibold">{copy.heading}</p>
      {copy.reconcilable ? (
        <p className="mt-1">{rebuttal.defenseArgument}</p>
      ) : (
        <>
          <p className="mt-1">{copy.intro}</p>
          <p className="mt-1">
            <b>{copy.textLabel}:</b> {rebuttal.defenseArgument}
          </p>
        </>
      )}
      {rebuttal.counterImpeachmentTip && (
        <p className="mt-1">
          <b>{copy.tipLabel}:</b> {rebuttal.counterImpeachmentTip}
        </p>
      )}
    </div>
  );
}
