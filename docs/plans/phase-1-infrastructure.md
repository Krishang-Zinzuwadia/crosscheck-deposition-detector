# Phase 1 — Infrastructure, Single-Process Fullstack & Shared Contracts

**GitHub Issue:** `#1` | **Batch:** Batch 0 (Foundation) | **Branch:** `feat/issue-1-scaffold-and-contracts`

---

## Objective
Establish a bulletproof, zero-CORS, cross-platform (Windows/macOS/Linux) single-process fullstack foundation (`Vite 6 + Hono + React 19 + Tailwind CSS v4 + TypeScript 5 + Vitest`) and lock down the shared TypeScript & Zod data contracts (`src/engine/types.ts`) so all downstream parallel subagents compile cleanly against identical interfaces.

---

## Tasks & Subtasks

### Task 1.1 — Package & Build Tooling Configuration
- [ ] **1.1.1** Initialize `package.json` with `"type": "module"` and scripts:
  - `"dev": "vite"` (single-command fullstack dev server on `http://localhost:5173`)
  - `"build": "vite build && tsc --noEmit"`
  - `"start": "tsx src/server/prod.ts"` (production server serving `/api/*` + `dist/`)
  - `"test": "vitest run"`
  - `"test:watch": "vitest"`
  - `"typecheck": "tsc --noEmit"`
- [ ] **1.1.2** Install production dependencies: `react`, `react-dom`, `hono`, `@hono/node-server`, `@anthropic-ai/sdk`, `zod`, `lucide-react`, `mammoth`, `unpdf`, `dotenv`.
- [ ] **1.1.3** Install dev dependencies: `vite`, `@vitejs/plugin-react`, `@hono/vite-dev-server`, `@tailwindcss/vite`, `tailwindcss`, `typescript`, `@types/react`, `@types/react-dom`, `@types/node`, `vitest`, `tsx`.
- [ ] **1.1.4** Configure `tsconfig.json` (strict mode, `ESNext`, `bundler` module resolution, `react-jsx`, path aliases if helpful, clean separation for Vitest & Vite).
- [ ] **1.1.5** Configure `vite.config.ts`:
  - Mount `@vitejs/plugin-react`
  - Mount `@tailwindcss/vite`
  - Mount `@hono/vite-dev-server` pointing to `src/server/app.ts` with `exclude: [/^(?!\/api\/).*/]` so `/api/*` goes directly to Hono in-process and all SPA/HMR assets stay with Vite.
  - Configure Vitest (`test.environment = 'node'`, `include: ['src/tests/**/*.test.ts']`).
- [ ] **1.1.6** Create `.env.example` (`ANTHROPIC_API_KEY=`, `ANTHROPIC_MODEL=claude-sonnet-5-5`, `PORT=3000`) and `.gitignore` (`node_modules`, `dist`, `.env`, `.env.local`, `coverage`, `.DS_Store`).
- [ ] **1.1.7** Create `index.html` loading Google Fonts (`Newsreader`, `Inter`, `JetBrains Mono`) with crisp fallback stacks, legal-tech title `"CrossCheck — Deposition Contradiction Workbench"`, and SVG scales-of-justice favicon.

### Task 1.2 — Shared Domain Types & Strict Zod Schemas (`src/engine/types.ts`)
- [ ] **1.2.1** Define **Transcript Parsing Types**: `TranscriptMetadata`, `TranscriptLine`, `TranscriptTurn` (with `turnId`, `index`, `question`, `answer`, `questionLines`, `answerLines`, `objections`, `pageStart`, `pageEnd`, `lineStart`, `lineEnd`, `citation`, `answerCharStart`, `answerCharEnd`), `ParsedTranscript`.
- [ ] **1.2.2** Define **Stage 2 LLM Extraction Schema (`LlmCandidateSchema` & `LlmExtractionResponseSchema`)** using Zod:
  - Strictly includes: `id`, `topic`, `t1TurnId`, `t2TurnId`, `t1Quote`, `t2Quote`, `t1ContextQuestion`, `t2ContextQuestion`, `candidateType` (`DIRECT` | `INFERENTIAL` | `FALSE_POSITIVE`), `contradictionMechanism` (12 explicit enum values), `inferenceChain` (`premise1`, `premise2`, `bridgingAssumption`, `conflictConclusion`), `subjectEntity`, `legalSignificance`, `impeachmentScript` (`commit`, `credit`, `confront`).
  - **HARD INVARIANT:** Strictly `.strict()` or explicitly omits any `confidence`, `score`, `probability`, or `certainty` keys so LLM score pass-through is structurally impossible!
- [ ] **1.2.3** Define **Stage 3 Deterministic Analysis Types**:
  - `QuoteGroundingResult` (`verifiedQuote`, `matchType`, `groundingScore`, `charStart`, `charEnd`, `lineStart`, `lineEnd`, `citation`, `questionLeakage`, `transcriptSwap`, `turnId`)
  - `HedgingMarker` (`text`, `category`: `'ABSOLUTIST' | 'WEAK_MODAL' | 'COGNITIVE_HEDGE' | 'APPROXIMATOR' | 'MEMORY_DISCLAIMER'`, `impact`, `start`, `end`)
  - `HedgingAnalysis` (`commitmentScore`, `absolutistCount`, `hedgeCount`, `markers`)
  - `IntervalComparisonResult` (`domain`: `'TIME' | 'DURATION' | 'CURRENCY' | 'COUNT' | 'PERCENTAGE' | 'DATE_ORDER' | 'NONE'`, `t1Parsed`, `t2Parsed`, `overlaps`, `gapValue`, `midpointDelta`, `toleranceUsed`, `unit`, `summary`, `severityScore`)
  - `PolarityAnalysis` (`t1Polarity`, `t2Polarity`, `polarityInversion`, `matchedAntonymPairs`, `oppositionScore`)
  - `ScopeAlignmentAnalysis` (`sharedEntities`, `entityTopicOverlap`, `scopeShiftDetected`, `scopeShiftDetail`, `questionScopeMatch`, `scopeScore`)
  - `ClassificationDecision` (`llmCandidateType`, `finalType`, `overridden`, `ruleId`, `reason`, `suppressionCategory`)
  - `ConfidenceFactor` (`key`, `label`, `weight`, `rawScore`, `weightedPoints`, `explanation`, `evidenceTags`)
  - `ConfidenceBreakdownResult` (`baseScore`, `finalScore`, `guardrailsApplied`, `factors`, `impeachmentStrength`: `'HIGH' | 'MEDIUM' | 'LOW'`, `impeachmentRationale`)
- [ ] **1.2.4** Define **Final API Report & Case Types**: `AnalyzedFinding`, `PipelineAuditSummary`, `AnalysisReport`, `SampleCase`, `AnalyzeRequest`, `HealthResponse`.

### Task 1.3 — Minimal Smoke Stubs & Verification
- [ ] **1.3.1** Create minimal placeholder `src/server/app.ts` (`/api/health`) and `src/client/main.tsx` + `src/client/index.css` so PR #1 builds and passes `tsc --noEmit` cleanly on its own.
- [ ] **1.3.2** Verify `npm install`, `npm run typecheck`, and `npm run build` succeed with zero errors.
