'use client';

import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { ArrowCounterClockwise, CaretUp, FunnelSimple } from '@phosphor-icons/react';
import type { AnalyzedFinding } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface SuppressedDrawerProps {
  suppressedFindings: AnalyzedFinding[];
  dismissedActiveFindings: AnalyzedFinding[];
  isOpen: boolean;
  onToggleOpen: () => void;
  onSelectFinding: (id: string) => void;
  onRestoreDismissed: (id: string) => void;
  onPromoteSuppressed: (id: string) => void;
}

export function SuppressedDrawer({
  suppressedFindings,
  dismissedActiveFindings,
  isOpen,
  onToggleOpen,
  onSelectFinding,
  onRestoreDismissed,
  onPromoteSuppressed,
}: SuppressedDrawerProps) {
  const totalCount = suppressedFindings.length + dismissedActiveFindings.length;
  if (totalCount === 0) return null;

  return (
    <div className="shrink-0 border-t border-[#25211C] bg-[#110F0D]">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="w-full h-11 px-5 flex items-center justify-between gap-3 text-left hover:bg-[#171411] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-[13px] text-[#A29C94]">
          <FunnelSimple size={15} weight="regular" className="text-[#807A72]" />
          <span className="font-medium text-[#D6D0C6]">
            Suppressed false positives ({totalCount})
          </span>
          <span className="hidden sm:inline text-[12px] text-[#767069]">
            Kept out of active brief
          </span>
        </div>
        <CaretUp
          size={14}
          weight="bold"
          className={cn(
            'text-[#8A847C] transition-transform duration-200',
            isOpen && 'rotate-180 text-[#C9A45A]'
          )}
        />
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden border-t border-[#221E1A]"
          >
            <div className="max-h-[280px] overflow-y-auto thin-scroll divide-y divide-[#201C18]">
              {suppressedFindings.map((f) => (
                <div
                  key={f.id}
                  onClick={() => onSelectFinding(f.id)}
                  className="px-5 py-3 hover:bg-[#161310] transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        <span className="font-mono text-[11px] text-[#9E9890] px-1.5 py-0.5 rounded-[4px] bg-[#1A1714] border border-[#2A2520]">
                          {f.classification.ruleId}
                        </span>
                        <span className="text-[#8E8880]">
                          {f.classification.suppressionCategory ?? 'Filtered noise'}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[#767069]">
                          {f.confidence.finalScore}%
                        </span>
                      </div>
                      <p className="text-[13.5px] font-medium text-[#D6D0C6] mt-1">
                        {f.topic}
                      </p>
                      <p className="text-[12.5px] text-[#8E8880] mt-0.5 leading-[1.45]">
                        {f.intervalComparison.domain !== 'NONE' && f.intervalComparison.overlaps
                          ? f.intervalComparison.summary
                          : f.classification.reason}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPromoteSuppressed(f.id);
                        toast.success('Restored to active review');
                      }}
                      className="btn-tactile shrink-0 h-7 px-2.5 rounded-[5px] border border-[#2B2620] bg-[#171411] hover:border-[#413930] text-[12px] font-medium text-[#C8C2B9] inline-flex items-center gap-1"
                    >
                      <ArrowCounterClockwise size={12} />
                      <span>Restore</span>
                    </button>
                  </div>
                </div>
              ))}

              {dismissedActiveFindings.map((f) => (
                <div
                  key={`dismissed-${f.id}`}
                  onClick={() => onSelectFinding(f.id)}
                  className="px-5 py-3 hover:bg-[#161310] transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[12px]">
                        <span className="font-mono text-[11px] text-[#9E9890] px-1.5 py-0.5 rounded-[4px] bg-[#1A1714] border border-[#2A2520]">
                          ATTORNEY_DISMISSED
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[#767069]">
                          {f.confidence.finalScore}%
                        </span>
                      </div>
                      <p className="text-[13.5px] font-medium text-[#D6D0C6] mt-1">
                        {f.topic}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRestoreDismissed(f.id);
                        toast.success('Restored dismissed finding');
                      }}
                      className="btn-tactile shrink-0 h-7 px-2.5 rounded-[5px] border border-[#2B2620] bg-[#171411] hover:border-[#413930] text-[12px] font-medium text-[#C8C2B9] inline-flex items-center gap-1"
                    >
                      <ArrowCounterClockwise size={12} />
                      <span>Restore</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
