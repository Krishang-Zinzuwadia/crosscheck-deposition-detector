import { z } from 'zod';

// ============================================================================
// 1. TRANSCRIPT PARSING TYPES (Stage 1 - Deterministic)
// ============================================================================

export type TranscriptRole =
  | 'HEADER'
  | 'QUESTION'
  | 'ANSWER'
  | 'OBJECTION'
  | 'COLLOQUY'
  | 'NARRATIVE';

export interface TranscriptLine {
  lineNumber: number;
  pageNumber: number | null;
  rawText: string;
  cleanText: string;
  charStart: number;
  charEnd: number;
  role: TranscriptRole;
  turnId: string | null;
}

export interface TranscriptMetadata {
  witnessName: string | null;
  depositionDate: string | null;
  isoDate: string | null;
  caseCaption: string | null;
  title: string;
}

export interface TranscriptTurn {
  turnId: string;
  index: number;
  question: string;
  answer: string;
  objections: string[];
  questionCharStart: number;
  questionCharEnd: number;
  answerCharStart: number;
  answerCharEnd: number;
  lineStart: number;
  lineEnd: number;
  pageStart: number | null;
  pageEnd: number | null;
  citation: string;
}

export interface ParsedTranscript {
  label: string;
  rawText: string;
  metadata: TranscriptMetadata;
  lines: TranscriptLine[];
  turns: TranscriptTurn[];
  totalLines: number;
  totalTurns: number;
  totalObjections: number;
}

// ============================================================================
// 2. STAGE 2 LLM EXTRACTION SCHEMAS (HARD RULE: ZERO CONFIDENCE FIELDS!)
// ============================================================================

export const ContradictionTypeSchema = z.enum([
  'DIRECT',
  'INFERENTIAL',
  'FALSE_POSITIVE',
]);
export type ContradictionType = z.infer<typeof ContradictionTypeSchema>;

export const ContradictionMechanismSchema = z.enum([
  'EXPLICIT_NEGATION',
  'MUTUALLY_EXCLUSIVE_STATE',
  'TEMPORAL_CONFLICT',
  'QUANTITATIVE_CONFLICT',
  'KNOWLEDGE_REVERSAL',
  'IMPLICIT_INFERENCE',
  'SCOPE_SHIFT_EQUIVOCATION',
  'OMISSION_CONTRADICTION',
  'APPROXIMATE_VARIANCE',
  'NON_EXCLUSIVE_ADDITION',
  'CONSISTENT_REPHRASING',
  'MEMORY_UNCERTAINTY_ONLY',
]);
export type ContradictionMechanism = z.infer<typeof ContradictionMechanismSchema>;

export const InferenceChainSchema = z
  .object({
    premise1: z.string().min(1),
    premise2: z.string().min(1),
    bridgingAssumption: z.string().nullable(),
    conflictConclusion: z.string().min(1),
  })
  .strict();
export type InferenceChain = z.infer<typeof InferenceChainSchema>;

export const ImpeachmentScriptSchema = z
  .object({
    commit: z.string().min(1),
    credit: z.string().min(1),
    confront: z.string().min(1),
  })
  .strict();
export type ImpeachmentScript = z.infer<typeof ImpeachmentScriptSchema>;

/**
 * HARD RULE ENFORCEMENT:
 * `.strict()` guarantees that Claude CANNOT pass through any `confidence`, `score`,
 * `probability`, or `certainty` field. All confidence math is 100% deterministic
 * in `src/engine/confidence.ts`.
 */
export const LlmCandidateSchema = z
  .object({
    id: z.string().min(1),
    topic: z.string().min(1),
    t1TurnId: z.string().nullable(),
    t2TurnId: z.string().nullable(),
    t1Quote: z.string().min(1),
    t2Quote: z.string().min(1),
    t1ContextQuestion: z.string().nullable(),
    t2ContextQuestion: z.string().nullable(),
    candidateType: ContradictionTypeSchema,
    contradictionMechanism: ContradictionMechanismSchema,
    inferenceChain: InferenceChainSchema,
    subjectEntity: z.string().min(1),
    legalSignificance: z.string().min(1),
    impeachmentScript: ImpeachmentScriptSchema,
  })
  .strict();
export type LlmCandidate = z.infer<typeof LlmCandidateSchema>;

export const LlmExtractionResponseSchema = z
  .object({
    candidates: z.array(LlmCandidateSchema),
  })
  .strict();
export type LlmExtractionResponse = z.infer<typeof LlmExtractionResponseSchema>;

// ============================================================================
// 3. DETERMINISTIC CHECKS, ADJUDICATION RULES & CONFIDENCE LEDGER TYPES
// ============================================================================

export type QuoteMatchType = 'EXACT' | 'NORMALIZED' | 'FUZZY' | 'UNGROUNDED';

export interface QuoteGroundingResult {
  requestedQuote: string;
  verifiedQuote: string;
  matchType: QuoteMatchType;
  groundingScore: number; // [0, 1]
  charStart: number;
  charEnd: number;
  lineStart: number;
  lineEnd: number;
  pageStart: number | null;
  pageEnd: number | null;
  citation: string;
  turnId: string | null;
  questionLeakage: boolean;
  transcriptSwap: boolean;
}

export type HedgingCategory =
  | 'ABSOLUTIST'
  | 'WEAK_MODAL'
  | 'COGNITIVE_HEDGE'
  | 'APPROXIMATOR'
  | 'MEMORY_DISCLAIMER';

export interface HedgingMarker {
  text: string;
  category: HedgingCategory;
  impact: number; // positive for absolutist, negative for hedge
  start: number;
  end: number;
}

export interface HedgingAnalysis {
  commitmentScore: number; // [0.10, 1.00]
  absolutistCount: number;
  hedgeCount: number;
  markers: HedgingMarker[];
}

export type IntervalDomain =
  | 'TIME'
  | 'DURATION'
  | 'CURRENCY'
  | 'COUNT'
  | 'PERCENTAGE'
  | 'DATE_ORDER'
  | 'NONE';

export interface ParsedInterval {
  rawText: string;
  domain: Exclude<IntervalDomain, 'NONE'>;
  min: number;
  max: number;
  midpoint: number;
  toleranceApplied: number;
  unit: string;
  isHedged: boolean;
  isExact: boolean;
}

export interface IntervalComparisonResult {
  domain: IntervalDomain;
  t1Parsed: ParsedInterval | null;
  t2Parsed: ParsedInterval | null;
  overlaps: boolean | null; // null when domain === 'NONE'
  gapValue: number;
  midpointDelta: number;
  toleranceUsed: number;
  unit: string;
  summary: string;
  severityScore: number; // [0, 1]; 0 if overlapping
}

export type PolarityLabel = 'AFFIRMATIVE' | 'NEGATIVE' | 'MIXED';

export interface PolarityAnalysis {
  t1Polarity: PolarityLabel;
  t2Polarity: PolarityLabel;
  polarityInversion: boolean;
  t1NegationMarkers: string[];
  t2NegationMarkers: string[];
  matchedAntonymPairs: Array<{ domain: string; term1: string; term2: string }>;
  oppositionScore: number; // [0, 1]
}

export interface ScopeAlignmentAnalysis {
  sharedEntities: string[];
  entityTopicOverlap: number; // [0, 1]
  scopeShiftDetected: boolean;
  scopeShiftDetail: string | null;
  scopeShiftKind: 'role' | 'location' | 'modality' | null;
  /** The later question asked about less than the first, so an absolute first answer covers it. */
  laterQuestionNarrower: boolean | null;
  questionScopeMatch: number; // [0, 1]
  scopeScore: number; // [0, 1]
}

/** The rule in src/engine/adjudicator.ts that decided the final type (checked in this order). */
export type AdjudicationRuleId =
  | 'FP-QUOTE-NOT-FOUND'
  | 'FP-WITHIN-ESTIMATE'
  | 'FP-COMPATIBLE'
  | 'DIR-SAME-QUESTION-FIGURES'
  | 'INF-NEEDS-ASSUMPTION'
  | 'INF-BOTH-ESTIMATES'
  | 'INF-DIFFERENT-QUESTIONS'
  | 'DIR-CONFIRMED'
  | 'DIR-AS-READ';

export interface ClassificationDecision {
  llmCandidateType: ContradictionType;
  finalType: ContradictionType;
  overridden: boolean;
  ruleId: AdjudicationRuleId;
  reason: string;
  suppressionCategory: string | null;
}

/**
 * One line of the confidence ledger. Every point that moves a score away from
 * its starting value is one of these, with the evidence that triggered it.
 */
export interface ScoreAdjustment {
  key: 'quotes' | 'certainty' | 'hedging' | 'confirmed' | 'unconfirmed' | 'question' | 'defense' | 'compatible' | 'flagged';
  label: string; // plain English, e.g. "Witness spoke in absolutes"
  points: number; // signed integer
  detail: string; // the evidence, e.g. '"never" (Deposition 1)'
}

export type ImpeachmentStrength = 'HIGH' | 'MEDIUM' | 'LOW';

/**
 * Confidence = starting point for the verified type + adjustments, clamped to
 * the range allowed for that type. Computed entirely in src/engine/confidence.ts;
 * the language model never supplies a number.
 */
export interface ConfidenceBreakdownResult {
  startingPoint: number;
  startingReason: string;
  adjustments: ScoreAdjustment[];
  rawTotal: number; // startingPoint + sum(adjustments.points)
  range: { min: number; max: number; reason: string };
  finalScore: number; // integer, clamp(rawTotal, range.min, range.max)
  impeachmentStrength: ImpeachmentStrength; // HIGH >= 80, MEDIUM >= 60, else LOW
  impeachmentRationale: string; // one plain-English sentence for the lawyer
}

// ============================================================================
// 4. FINAL REPORT, CASES & API CONTRACTS
// ============================================================================

export type ReconciliationBasis =
  | 'IMPRECISE_APPROXIMATION'
  | 'NON_EXCLUSIVE_COMPATIBLE'
  | 'QUESTION_SCOPE_SHIFT'
  | 'MEMORY_FADE_ONLY'
  | 'GENUINELY_IRRECONCILABLE';

export const DefenseRebuttalSchema = z
  .object({
    candidateId: z.string().min(1),
    reconcilable: z.boolean(),
    reconciliationBasis: z.enum([
      'IMPRECISE_APPROXIMATION',
      'NON_EXCLUSIVE_COMPATIBLE',
      'QUESTION_SCOPE_SHIFT',
      'MEMORY_FADE_ONLY',
      'GENUINELY_IRRECONCILABLE',
    ]),
    defenseArgument: z.string().min(1),
    counterImpeachmentTip: z.string().min(1),
  })
  .strict();
export type DefenseRebuttal = z.infer<typeof DefenseRebuttalSchema>;

export const DefenseReconcilerResponseSchema = z
  .object({
    rebuttals: z.array(DefenseRebuttalSchema),
  })
  .strict();
export type DefenseReconcilerResponse = z.infer<typeof DefenseReconcilerResponseSchema>;

export interface AnalyzedFinding {
  id: string;
  topic: string;
  subjectEntity: string;
  contradictionMechanism: ContradictionMechanism;
  finalType: ContradictionType;
  llmCandidateType: ContradictionType;
  overridden: boolean;
  t1Grounding: QuoteGroundingResult;
  t2Grounding: QuoteGroundingResult;
  t1ContextQuestion: string | null;
  t2ContextQuestion: string | null;
  t1Hedging: HedgingAnalysis;
  t2Hedging: HedgingAnalysis;
  intervalComparison: IntervalComparisonResult;
  polarity: PolarityAnalysis;
  scopeAlignment: ScopeAlignmentAnalysis;
  classification: ClassificationDecision;
  confidence: ConfidenceBreakdownResult;
  inferenceChain: InferenceChain;
  legalSignificance: string;
  impeachmentScript: ImpeachmentScript;
  defenseRebuttal: DefenseRebuttal;
}

export type ExecutionMode =
  | 'live_openai'
  | 'live_claude'
  | 'deterministic_replay'
  | 'local_heuristic';

export type LlmProviderPreference = 'auto' | 'openai' | 'anthropic';

export interface PipelineAuditSummary {
  executionMode: ExecutionMode;
  providerUsed: 'openai' | 'anthropic' | 'replay' | 'local';
  modelUsed: string | null;
  defenseReconcilerUsed: boolean;
  durationMs: number;
  totalCandidatesExtracted: number;
  activeCount: number;
  directCount: number;
  inferentialCount: number;
  suppressedCount: number;
  deterministicOverrideCount: number;
  averageActiveConfidence: number | null;
  elapsedBetweenDepositions: string | null;
}

export interface AnalysisReport {
  reportId: string;
  generatedAt: string;
  transcript1: ParsedTranscript;
  transcript2: ParsedTranscript;
  activeFindings: AnalyzedFinding[];
  suppressedFindings: AnalyzedFinding[];
  allFindings: AnalyzedFinding[];
  audit: PipelineAuditSummary;
}

export interface SampleCase {
  id: string;
  title: string;
  shortTitle: string;
  witnessName: string;
  caseNumber: string;
  category: string;
  description: string;
  expectedHighlights: string[];
  transcript1: string;
  transcript2: string;
}

/** Longest deposition accepted, in characters (roughly 150 transcript pages). */
export const MAX_TRANSCRIPT_CHARS = 250_000;

export const AnalyzeRequestSchema = z.object({
  transcript1: z.string().min(20, 'Transcript 1 must be at least 20 characters').max(MAX_TRANSCRIPT_CHARS),
  transcript2: z.string().min(20, 'Transcript 2 must be at least 20 characters').max(MAX_TRANSCRIPT_CHARS),
  mode: z.enum(['auto', 'live', 'replay', 'local']).optional().default('auto'),
  provider: z.enum(['auto', 'openai', 'anthropic']).optional().default('auto'),
  enableDefenseReconciler: z.boolean().optional().default(true),
  caseId: z.string().optional(),
  model: z.string().optional(),
});
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export interface HealthResponse {
  status: 'ok';
  hasOpenAiKey: boolean;
  hasAnthropicKey: boolean;
  hasServerApiKey: boolean;
  activeDefaultProvider: 'openai' | 'anthropic' | 'replay';
  defaultOpenAiModel: string;
  defaultAnthropicModel: string;
  defaultModel: string;
  engineVersion: string;
}

export interface ParsedFileResponse {
  text: string;
  filename: string;
  fileType: 'txt' | 'docx' | 'pdf';
  charCount: number;
  pageCount: number | null;
}
