import { adjudicateCandidate, synthesizeDefenseRebuttal } from './adjudicator';
import { computeConfidence } from './confidence';
import { groundQuote } from './grounding';
import { analyzeHedging } from './hedging';
import { extractLocalHeuristicCandidates } from './localFallback';
import { computeElapsedLabel, parseTranscript } from './parser';
import { analyzePolarity } from './polarity';
import { analyzeScopeAlignment } from './scopeAlignment';
import { compareTemporalNumeric } from './temporalNumeric';
import {
  DefenseRebuttalSchema,
  LlmCandidateSchema,
  type AnalysisReport,
  type AnalyzedFinding,
  type DefenseRebuttal,
  type ExecutionMode,
  type LlmCandidate,
  type ParsedTranscript,
  type PipelineAuditSummary,
} from './types';

// ============================================================================
// PUBLIC PIPELINE CONTRACT
// ============================================================================

export interface PipelineInput {
  transcript1: string;
  transcript2: string;
  parsedTranscript1?: ParsedTranscript;
  parsedTranscript2?: ParsedTranscript;
  candidates?: LlmCandidate[];
  defenseRebuttals?: DefenseRebuttal[];
  executionMode: ExecutionMode;
  providerUsed?: 'openai' | 'anthropic' | 'replay' | 'local';
  modelUsed?: string | null;
  defenseReconcilerUsed?: boolean;
  startedAtMs?: number;
  transcript1Label?: string;
  transcript2Label?: string;
}

// ============================================================================
// HELPERS
// ============================================================================

function inferProviderUsed(
  executionMode: ExecutionMode,
): PipelineAuditSummary['providerUsed'] {
  switch (executionMode) {
    case 'live_openai':
      return 'openai';
    case 'live_claude':
      return 'anthropic';
    case 'deterministic_replay':
      return 'replay';
    case 'local_heuristic':
      return 'local';
  }
}

function generateReportId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const timestamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `cc-${timestamp}-${rand}`;
}

function resolveTurnQuestion(
  transcript: ParsedTranscript,
  explicitQuestion: string | null,
  turnId: string | null,
): string | null {
  const cleanedExplicit = explicitQuestion?.trim();
  if (cleanedExplicit) {
    return cleanedExplicit;
  }
  if (!turnId) {
    return null;
  }
  const matchedTurn = transcript.turns.find((t) => t.turnId === turnId);
  const turnQuestion = matchedTurn?.question.trim();
  return turnQuestion && turnQuestion.length > 0 ? turnQuestion : null;
}

function compareActiveFindings(a: AnalyzedFinding, b: AnalyzedFinding): number {
  const scoreDiff = b.confidence.finalScore - a.confidence.finalScore;
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  if (a.finalType !== b.finalType) {
    return a.finalType === 'DIRECT' ? -1 : 1;
  }
  const baseDiff = b.confidence.rawTotal - a.confidence.rawTotal;
  if (Math.abs(baseDiff) > 1e-6) {
    return baseDiff;
  }
  return a.id.localeCompare(b.id);
}

function compareSuppressedFindings(a: AnalyzedFinding, b: AnalyzedFinding): number {
  const scoreDiff = b.confidence.finalScore - a.confidence.finalScore;
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  const baseDiff = b.confidence.rawTotal - a.confidence.rawTotal;
  if (Math.abs(baseDiff) > 1e-6) {
    return baseDiff;
  }
  return a.id.localeCompare(b.id);
}

// ============================================================================
// MASTER VERIFICATION PIPELINE ORCHESTRATOR
// ============================================================================

/**
 * Orchestrates the complete deterministic CrossCheck verification pipeline:
 * - Stage 1: Multi-format legal transcript parsing, metadata & elapsed time
 * - Stage 2 validation: Strict Zod enforcement (zero LLM confidence fields)
 *   with automatic Local Heuristic extraction when candidates are omitted
 * - Stage 3: for each candidate the model proposed, the narrow deterministic
 *   checks (quote grounding, hedging, time/figure overlap, opposite wording,
 *   question scope); then the adjudicator (adjudicator.ts) applies its rules in
 *   order, and the first that applies sets the final type; then confidence.ts
 *   takes the starting point for that type and adds visible point adjustments,
 *   kept within the type's range. Opposing counsel's review (live, or a
 *   rule-based stand-in) is attached; a live one can cost points but never
 *   changes the type.
 * - Stage 4: Partitioned & ranked `AnalysisReport` with full audit telemetry
 */
export function runVerificationPipeline(input: PipelineInput): AnalysisReport {
  const pipelineStartMs = input.startedAtMs ?? Date.now();

  // Stage 1: Parse both transcripts (reusing pre-parsed instances if provided)
  const transcript1 =
    input.parsedTranscript1 ??
    parseTranscript(input.transcript1, input.transcript1Label ?? 'Transcript 1');
  const transcript2 =
    input.parsedTranscript2 ??
    parseTranscript(input.transcript2, input.transcript2Label ?? 'Transcript 2');

  // Stage 2: Strictly validate incoming candidates, or run local heuristic extractor
  const validatedCandidates: LlmCandidate[] =
    input.candidates !== undefined
      ? input.candidates.map((candidate) => LlmCandidateSchema.parse(candidate))
      : extractLocalHeuristicCandidates(transcript1, transcript2);

  // Index optional live Defense Reconciler rebuttals by candidateId
  const liveRebuttalMap = new Map<string, DefenseRebuttal>();
  if (input.defenseRebuttals && input.defenseRebuttals.length > 0) {
    for (const rawRebuttal of input.defenseRebuttals) {
      const validatedRebuttal = DefenseRebuttalSchema.parse(rawRebuttal);
      liveRebuttalMap.set(validatedRebuttal.candidateId, validatedRebuttal);
    }
  }

  // Stage 3: Run all deterministic verification analyzers on every candidate
  const analyzedFindings: AnalyzedFinding[] = validatedCandidates.map((candidate) => {
    const t1Grounding = groundQuote(
      candidate.t1Quote,
      transcript1,
      transcript2,
      candidate.t1TurnId,
    );
    const t2Grounding = groundQuote(
      candidate.t2Quote,
      transcript2,
      transcript1,
      candidate.t2TurnId,
    );

    const t1Text = t1Grounding.verifiedQuote || candidate.t1Quote;
    const t2Text = t2Grounding.verifiedQuote || candidate.t2Quote;

    const t1ContextQuestion = resolveTurnQuestion(
      transcript1,
      candidate.t1ContextQuestion,
      t1Grounding.turnId ?? candidate.t1TurnId,
    );
    const t2ContextQuestion = resolveTurnQuestion(
      transcript2,
      candidate.t2ContextQuestion,
      t2Grounding.turnId ?? candidate.t2TurnId,
    );

    const t1Hedging = analyzeHedging(t1Text);
    const t2Hedging = analyzeHedging(t2Text);

    const intervalComparison = compareTemporalNumeric(
      t1Text,
      t2Text,
      t1ContextQuestion,
      t2ContextQuestion,
    );

    const polarity = analyzePolarity(t1Text, t2Text);

    const scopeAlignment = analyzeScopeAlignment(
      t1ContextQuestion,
      t1Text,
      t2ContextQuestion,
      t2Text,
      candidate.subjectEntity,
    );

    const liveRebuttal = liveRebuttalMap.get(candidate.id) ?? null;

    const classification = adjudicateCandidate({
      candidate,
      t1Grounding,
      t2Grounding,
      t1Hedging,
      t2Hedging,
      intervalComparison,
      polarity,
      scopeAlignment,
      defenseRebuttal: liveRebuttal,
    });

    const defenseRebuttal =
      liveRebuttal ??
      synthesizeDefenseRebuttal(
        candidate,
        t1Hedging,
        t2Hedging,
        intervalComparison,
        scopeAlignment,
        classification,
      );

    const confidence = computeConfidence({
      candidate,
      t1Grounding,
      t2Grounding,
      t1Hedging,
      t2Hedging,
      intervalComparison,
      polarity,
      scopeAlignment,
      decision: classification,
      defenseRebuttal: liveRebuttal,
      isLiveDefenseRebuttal: liveRebuttal !== null,
      t1Question: t1ContextQuestion,
      t2Question: t2ContextQuestion,
    });

    return {
      id: candidate.id,
      topic: candidate.topic,
      subjectEntity: candidate.subjectEntity,
      contradictionMechanism: candidate.contradictionMechanism,
      finalType: classification.finalType,
      llmCandidateType: classification.llmCandidateType,
      overridden: classification.overridden,
      t1Grounding,
      t2Grounding,
      t1ContextQuestion,
      t2ContextQuestion,
      t1Hedging,
      t2Hedging,
      intervalComparison,
      polarity,
      scopeAlignment,
      classification,
      confidence,
      inferenceChain: candidate.inferenceChain,
      legalSignificance: candidate.legalSignificance,
      impeachmentScript: candidate.impeachmentScript,
      defenseRebuttal,
    };
  });

  // Partition active vs suppressed findings and rank deterministically
  const activeFindings = analyzedFindings
    .filter((finding) => finding.finalType !== 'FALSE_POSITIVE')
    .sort(compareActiveFindings);

  const suppressedFindings = analyzedFindings
    .filter((finding) => finding.finalType === 'FALSE_POSITIVE')
    .sort(compareSuppressedFindings);

  const allFindings = [...activeFindings, ...suppressedFindings];

  const directCount = activeFindings.filter((f) => f.finalType === 'DIRECT').length;
  const inferentialCount = activeFindings.filter((f) => f.finalType === 'INFERENTIAL').length;
  const deterministicOverrideCount = allFindings.filter((f) => f.overridden).length;

  const averageActiveConfidence =
    activeFindings.length > 0
      ? Math.round(
          (activeFindings.reduce((sum, f) => sum + f.confidence.finalScore, 0) /
            activeFindings.length) *
            10,
        ) / 10
      : null;

  const elapsedBetweenDepositions = computeElapsedLabel(
    transcript1.metadata.isoDate,
    transcript2.metadata.isoDate,
  );

  const audit: PipelineAuditSummary = {
    executionMode: input.executionMode,
    providerUsed: input.providerUsed ?? inferProviderUsed(input.executionMode),
    modelUsed: input.modelUsed ?? null,
    defenseReconcilerUsed: input.defenseReconcilerUsed ?? liveRebuttalMap.size > 0,
    durationMs: Math.max(1, Math.round(Date.now() - pipelineStartMs)),
    totalCandidatesExtracted: validatedCandidates.length,
    activeCount: activeFindings.length,
    directCount,
    inferentialCount,
    suppressedCount: suppressedFindings.length,
    deterministicOverrideCount,
    averageActiveConfidence,
    elapsedBetweenDepositions,
  };

  return {
    reportId: generateReportId(),
    generatedAt: new Date().toISOString(),
    transcript1,
    transcript2,
    activeFindings,
    suppressedFindings,
    allFindings,
    audit,
  };
}
