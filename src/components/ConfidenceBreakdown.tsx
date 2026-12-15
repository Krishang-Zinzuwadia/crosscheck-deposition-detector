'use client';

import { motion } from 'motion/react';
import { Calculator, Clock, ShieldCheck } from '@phosphor-icons/react';
import type { AnalyzedFinding } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface ConfidenceBreakdownProps {
  finding: AnalyzedFinding;
}

export function ConfidenceBreakdown({ finding }: ConfidenceBreakdownProps) {
  const { confidence, intervalComparison, classification } = finding;
  const factorSum = confidence.factors.reduce((sum, f) => sum + f.weightedPoints, 0);

  return (
    <div className="space-y-4">
      {/* Top verification strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#221E1A]">
        <div className="flex items-center gap-2 text-[12.5px] text-[#B8B2A9]">
          <ShieldCheck size={15} weight="duotone" className="text-[#C9A45A] shrink-0" />
          <span>Deterministic 6-factor score (no LLM probability pass-through)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[#8E8880]">Impeachment:</span>
          <span
            className={cn(
              'text-[12px] font-medium px-2 py-0.5 rounded-[4px] border',
              confidence.impeachmentStrength === 'HIGH'
                ? 'bg-[#261414] text-[#F18B8B] border-[#4A2222]'
                : confidence.impeachmentStrength === 'MEDIUM'
                  ? 'bg-[#251D10] text-[#EBB85E] border-[#4A381A]'
                  : 'bg-[#191613] text-[#A29C94] border-[#2E2923]'
            )}
          >
            {confidence.impeachmentStrength === 'HIGH'
              ? 'High impact'
              : confidence.impeachmentStrength === 'MEDIUM'
                ? 'Medium impact'
                : 'Low impact'}
          </span>
        </div>
      </div>

      {/* Conditional Interval Math callout */}
      {intervalComparison.domain !== 'NONE' && (
        <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-[6px] bg-[#141210] border border-[#25211C]">
          <Clock size={15} weight="regular" className="text-[#C9A45A] mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1 text-[12.5px] leading-[1.5]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[#F2EFE9]">
                Interval tolerance check ({intervalComparison.domain.toLowerCase()})
              </span>
              <span
                className={cn(
                  'font-mono text-[11px] tabular-nums',
                  intervalComparison.overlaps ? 'text-[#3FB984]' : 'text-[#EBB85E]'
                )}
              >
                {intervalComparison.overlaps ? 'Overlapping' : 'Disjoint'}
              </span>
            </div>
            <p className="text-[#9E9890] mt-0.5">{intervalComparison.summary}</p>
          </div>
        </div>
      )}

      {/* 6 weighted factors */}
      <div className="space-y-3">
        {confidence.factors.map((factor, idx) => {
          const pct = Math.max(0, Math.min(100, Math.round(factor.rawScore * 100)));
          return (
            <div key={factor.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-[13px] font-medium text-[#EDE8DF]">
                    {factor.label}
                  </span>
                  <span className="font-mono text-[11px] text-[#78726A] tabular-nums">
                    {pct}%
                  </span>
                </div>
                <span className="font-mono text-[12px] tabular-nums text-[#F2EFE9] shrink-0">
                  {factor.weightedPoints.toFixed(1)}
                  <span className="text-[#6E6860]"> / {factor.weight}</span>
                </span>
              </div>

              {/* Ultra-clean 3px precision meter */}
              <div className="h-[3px] w-full rounded-full bg-[#221E1A] overflow-hidden">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.max(0.02, factor.rawScore) }}
                  transition={{
                    duration: 0.45,
                    delay: idx * 0.04,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ transformOrigin: 'left' }}
                  className={cn(
                    'h-full rounded-full',
                    factor.rawScore >= 0.8
                      ? 'bg-[#C9A45A]'
                      : factor.rawScore >= 0.55
                        ? 'bg-[#9E9484]'
                        : 'bg-[#6F6860]'
                  )}
                />
              </div>

              <p className="text-[12.5px] text-[#9A948C] leading-[1.5]">
                {factor.explanation}
              </p>

              {factor.evidenceTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {factor.evidenceTags.slice(0, 6).map((tag, tagIdx) => (
                    <span
                      key={`${factor.key}-${tagIdx}`}
                      className="font-mono text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[#161310] border border-[#26221C] text-[#BDB7AE]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Arithmetic proof & guardrails */}
      <div className="pt-3 border-t border-[#221E1A] space-y-2">
        <div className="flex items-center justify-between text-[12.5px]">
          <span className="inline-flex items-center gap-1.5 text-[#9A948C]">
            <Calculator size={14} weight="regular" className="text-[#8E8880]" />
            <span>Arithmetic proof</span>
          </span>
          <span className="font-mono text-[12.5px] tabular-nums text-[#F2EFE9]">
            Base {factorSum.toFixed(1)}
            {confidence.guardrailsApplied.length > 0 ? ' → Guardrails → ' : ' → '}
            <strong className="text-[#C9A45A] font-semibold">{confidence.finalScore}%</strong>
          </span>
        </div>

        {confidence.guardrailsApplied.length > 0 && (
          <div className="space-y-1">
            {confidence.guardrailsApplied.map((g) => (
              <div
                key={g.id}
                className="flex items-start justify-between gap-3 text-[12px] text-[#9E9890] px-2.5 py-1.5 rounded-[5px] bg-[#141210] border border-[#24201B]"
              >
                <span>
                  <span className="font-medium text-[#D6D0C6]">{g.label}:</span> {g.reason}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#C9A45A] shrink-0">
                  {g.beforeScore}→{g.afterScore}%
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="text-[12px] text-[#8A847C] leading-[1.5]">
          <span className="text-[#B8B2A9] font-medium">Adjudication rule:</span>{' '}
          <span className="font-mono text-[11.5px] text-[#C9A45A]">{classification.ruleId}</span> ·{' '}
          {classification.reason}
        </div>
      </div>
    </div>
  );
}
