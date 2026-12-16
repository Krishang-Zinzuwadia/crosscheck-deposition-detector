import type { ConfidenceBreakdownResult } from '@/engine/types';
import { cn } from '@/lib/cn';
import { STRENGTH_LABEL, formatPoints, plainRationale } from '@/lib/format';
import { readLedger } from '@/lib/ledger';

/**
 * The confidence score as a receipt: a starting point, one line per
 * adjustment with the evidence behind it, and the total. Every number here
 * comes from CrossCheck's own rules; none comes from the AI.
 */
export function ConfidenceLedger({
  confidence,
  compact = false,
}: {
  confidence: ConfidenceBreakdownResult;
  /** Smaller type for the printed report. */
  compact?: boolean;
}) {
  const ledger = readLedger(confidence);
  const strength = STRENGTH_LABEL[confidence.impeachmentStrength];
  const labelSize = compact ? 'text-[10.5pt]' : 'text-[15px]';
  const detailSize = compact ? 'text-[9.5pt]' : 'text-[14px]';

  return (
    <div>
      {ledger ? (
        <table className={cn('w-full max-w-[560px] border-collapse', labelSize)}>
          <caption className="sr-only">How the confidence score was calculated</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            <LedgerRow
              label="Starting point"
              detail={ledger.startingReason}
              value={String(ledger.startingPoint)}
              detailSize={detailSize}
            />
            {ledger.adjustments.map((a, i) => (
              <LedgerRow
                key={`${a.key}-${i}`}
                label={a.label}
                detail={a.detail}
                value={formatPoints(a.points)}
                detailSize={detailSize}
              />
            ))}
          </tbody>
          <tfoot>
            {ledger.limit ? (
              <>
                <tr className="border-t border-ink-2/50">
                  <th scope="row" className="py-1.5 pr-4 text-left font-medium text-ink">
                    Total
                  </th>
                  <td className="py-1.5 text-right tabular-nums text-ink">{ledger.rawTotal}</td>
                </tr>
                <tr className="border-t border-ink-2/50">
                  <th scope="row" className="py-1.5 pr-4 text-left align-top font-semibold text-ink">
                    Confidence, kept within {ledger.limit.min}&ndash;{ledger.limit.max}
                    {ledger.limit.reason && (
                      <span className={cn('block font-normal text-muted', detailSize)}>
                        {ledger.limit.reason}
                      </span>
                    )}
                  </th>
                  <td className="py-1.5 text-right align-top font-semibold tabular-nums text-ink">
                    {ledger.finalScore}
                  </td>
                </tr>
              </>
            ) : (
              <tr className="border-t border-ink-2/50">
                <th scope="row" className="py-1.5 pr-4 text-left font-semibold text-ink">
                  Confidence
                </th>
                <td className="py-1.5 text-right font-semibold tabular-nums text-ink">
                  {ledger.finalScore}
                </td>
              </tr>
            )}
          </tfoot>
        </table>
      ) : (
        <p className={cn('text-ink', labelSize)}>
          Confidence <span className="font-semibold tabular-nums">{confidence.finalScore}</span>.
          A line-by-line breakdown is not available for this analysis.
        </p>
      )}

      <p className={cn('mt-3 max-w-[60ch] text-ink-2', labelSize)}>
        <span className="font-semibold text-ink">{strength}.</span>{' '}
        {plainRationale(confidence.impeachmentRationale)}
      </p>
      {!compact && (
        <p className="mt-2 text-[14px] text-muted">
          Calculated by CrossCheck’s fixed rules. No number here comes from the AI; its reading only decides the type, which sets the starting point.
        </p>
      )}
    </div>
  );
}

function LedgerRow({
  label,
  detail,
  value,
  detailSize,
}: {
  label: string;
  detail: string | null | undefined;
  value: string;
  detailSize: string;
}) {
  return (
    <tr className="border-t border-rule first:border-t-0">
      <th scope="row" className="py-1.5 pr-4 text-left align-top font-normal text-ink">
        {label}
        {detail && <span className={cn('block text-muted', detailSize)}>{detail}</span>}
      </th>
      <td className="w-14 py-1.5 text-right align-top tabular-nums text-ink">{value}</td>
    </tr>
  );
}
