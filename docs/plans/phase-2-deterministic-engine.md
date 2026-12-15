# Phase 2 — 100% Deterministic Verification, Adjudication & Confidence Engine

**GitHub Issues:** `#2`, `#3`, `#5` | **Batches:** Batch 1 (`#2`, `#3`) & Batch 2 (`#5`)

---

## Objective
Build a pure TypeScript, zero-LLM, mathematically transparent neuro-symbolic verification engine (`src/engine/`) that audits every candidate surfaced by Claude, verifies verbatim witness grounding, analyzes epistemic hedging and temporal/numeric tolerances, enforces strict `DIRECT` / `INFERENTIAL` / `FALSE_POSITIVE` classification boundaries with auditable overrides, and computes an explainable 6-factor confidence score (`5–98%`).

---

## Issue #2 (Batch 1) — Transcript Parser & Exact Quote Grounding

**Branch:** `feat/issue-2-parser-and-grounding` | **Files:** `src/engine/parser.ts`, `src/engine/grounding.ts`

### Task 2.1 — Multi-Format Legal Transcript Parser (`src/engine/parser.ts`)
- [ ] **2.1.1** Metadata header extractor:
  - Detect witness name (`Deposition of [Full Name]`, `WITNESS: [Name]`, `EXAMINATION OF [Name]`).
  - Detect deposition date (`March 14, 2023`, `Sep 9, 2023`, `03/14/2023`, `2023-03-14`) and parse ISO date + human label + compute elapsed time label between T1 and T2 (e.g., `"6 months apart"`).
  - Detect optional case caption (`State v. Webb`, `Apex Corp. v. Vance`).
- [ ] **2.1.2** Line-by-line scanner with exact character offset tracking (`lineNumber`, `pageNumber`, `rawText`, `cleanText`, `charStart`, `charEnd`, `speakerRole`: `'HEADER' | 'QUESTION' | 'ANSWER' | 'OBJECTION' | 'COLLOQUY' | 'NARRATIVE'`).
- [ ] **2.1.3** Handle all legal transcript syntaxes:
  - `Q:` / `A:` and `Q.` / `A.`
  - Courtroom labels: `BY MR. [NAME]:`, `BY MS. [NAME]:`, `THE WITNESS:`, `WITNESS:`, `DEPONENT:`
  - Left-margin line numbers (`12  Q. Where were you...`) and page markers (`Page 14`, `--- PAGE 14 ---`)
  - Multi-line wrapped answers and continuation lines
  - Attorney objections (`MR. CHEN: Objection...`, `MS. LEE: Form.`, `OBJECTION:`) isolated into `turn.objections[]` and excluded from `turn.answer`!
- [ ] **2.1.4** Fallback narrative parser: if no Q/A labels exist, segment by non-empty paragraphs into numbered narrative turns so arbitrary pasted text always works cleanly.
- [ ] **2.1.5** Formal legal citation formatter: generates `P14:L6–L9` when page numbers exist, or `Q1/A1 · L4–L5` when line-numbered without page headers.

### Task 2.2 — Exact Quote Grounding & Span Alignment Engine (`src/engine/grounding.ts`)
- [ ] **2.2.1** Build index-preserving text normalizer (maps normalized lowercase/ASCII-quote indices cleanly back to exact original `rawText` character offsets `charStart..charEnd`).
- [ ] **2.2.2** Implement 3-tier witness-answer matcher:
  - Tier 1: Exact verbatim substring match (`groundingScore = 1.00`, `matchType = 'EXACT'`).
  - Tier 2: Case & punctuation-insensitive normalized match (`groundingScore = 0.95`, `matchType = 'NORMALIZED'`).
  - Tier 3: Token-level sliding window (`0.7×` to `1.4×` quote length) scored via Dice-Sørensen + LCS overlap ratio (`matchType = 'FUZZY'` if `>= 0.60`, else `'UNGROUNDED'`).
- [ ] **2.2.3** Prefer the candidate's cited `turnId` first; if not found there, scan all witness answers in the same transcript to recover misaligned turn IDs cleanly.
- [ ] **2.2.4** Implement **Question-Leakage Guard**: if quote fails witness answer match (`< 0.60`) but matches an attorney `Q:` line (`>= 0.80`), return `questionLeakage = true` and `groundingScore = 0.00`.
- [ ] **2.2.5** Implement **Cross-Transcript Swap Guard**: if quote fails its assigned transcript (`< 0.55`) but matches the opposite transcript (`>= 0.80`), return `transcriptSwap = true` and `groundingScore = 0.00`.
- [ ] **2.2.6** Map matched `charStart..charEnd` back to exact `lineStart..lineEnd` and formal `citation`.

---

## Issue #3 (Batch 1) — Hedging, Temporal/Numeric Intervals, Polarity & Scope Alignment

**Branch:** `feat/issue-3-linguistic-analyzers` | **Files:** `src/engine/hedging.ts`, `src/engine/temporalNumeric.ts`, `src/engine/polarity.ts`, `src/engine/scopeAlignment.ts`

### Task 2.3 — Epistemic Hedging & Absolutist Analyzer (`src/engine/hedging.ts`)
- [ ] **2.3.1** Curate structured pattern dictionaries for 5 marker categories: `ABSOLUTIST`, `WEAK_MODAL`, `COGNITIVE_HEDGE`, `APPROXIMATOR`, `MEMORY_DISCLAIMER`.
- [ ] **2.3.2** Implement **Context-Aware `"around"` Disambiguation**: only flag `"around"` as an `APPROXIMATOR` when followed within 3 words by a digit, written number, time word (`midnight`, `noon`, `seven`), currency, or time-of-day (`evening`, `morning`) — NOT spatial uses (`"drove around the block"`, `"walked around the building"`).
- [ ] **2.3.3** Deduplicate overlapping phrase matches (longest-match-wins so `"might have"` doesn't double-penalize `"might"`, and `"don't remember exactly"` doesn't double-penalize `"don't remember"`).
- [ ] **2.3.4** Compute deterministic `commitmentScore = clamp(0.75 + absolutistBoost - hedgePenalty, 0.10, 1.00)` with exact character spans for inline UI highlighting.

### Task 2.4 — Temporal & Numeric Interval Tolerance Engine (`src/engine/temporalNumeric.ts`)
- [ ] **2.4.1** **Clock Time Parser:**
  - Parse `7pm`, `7:30`, `8:05 AM`, `around 8`, `10, maybe 10:30`, `midnight`, `noon`, `half past 9`, `quarter to 8`, `5:00 PM sharp`, `2:00 to 4:30 PM`.
  - Context-aware AM/PM resolution across the quote pair (if evening/night/sleep/midnight/PM appears, bare `10`/`10:30` anchors to PM; `midnight` maps to `24:00` / `1440m` relative to evening times, and `11:55 PM` vs `12:05 AM` wraps cleanly to `10m` delta).
  - Approximator expansion: `sharp`/`exact` → `±0m`; unhedged exact minute (`8:05`) → `±0m`; bare unhedged hour (`at 8`) → `±5m`; single hedge (`around`, `about`, `maybe`, `roughly`) → `±15m`; double hedge (`maybe around`) → `±20m`.
  - Range union: `"around 10, maybe 10:30"` → `[9:45 PM, 10:45 PM]`.
- [ ] **2.4.2** **Duration & Unit Equivalence Parser:**
  - Parse seconds, minutes, hours, days, weeks, months, years + spoken idioms (`half an hour` = `30m`, `quarter hour` = `15m`, `three weeks` = `21d`, `two hours` = `120m`), normalizing to common base unit before interval comparison.
- [ ] **2.4.3** **Currency, Count & Percentage Parser:**
  - Parse `$50,000`, `$50k`, `$1.5 million`, `half a million`, `a dozen` (`12`), `couple` (`2`), `100`, `40%`, plus bounded quantifiers (`over 100` → `[100, ∞)`, `at least 50` → `[50, ∞)`, `fewer than 10` → `[0, 10)`, `nearly 100` → `[85, 100]`).
  - Expand hedged quantities (`roughly`, `about`, `around`, `approximately`, `maybe`, `ballpark`) by `±15%` (min `±1` for counts).
- [ ] **2.4.4** **Date & Chronology Order Checker:**
  - Parse month+day (`September 15`, `October`, `November 3rd`, `Sunday evening`, `Monday morning`) and ordering markers (`before`, `after`, `until after`) to detect chronological inversions.
- [ ] **2.4.5** **Interval Comparison Output:** Return exact `overlaps`, `gapValue`, `midpointDelta`, `toleranceUsed`, human-readable `summary` (e.g., `"5 min variance inside 'around 8' (±15m) tolerance window"` vs `"60 min disjoint gap (105 min midpoint shift) between [9:45–10:45 PM] and [11:45 PM–12:15 AM]"`), and `severityScore ∈ [0, 1]`.

### Task 2.5 — Polarity & Legal Antonym Matrix (`src/engine/polarity.ts`)
- [ ] **2.5.1** Clause-level polarity detector (`AFFIRMATIVE` | `NEGATIVE` | `MIXED`) handling contractions (`didn't`, `hadn't`, `don't`, `never`, `none`, `no,`) and ignoring double-negative rhetorical framing (`"I didn't say I'd never been"`).
- [ ] **2.5.2** Curated 5-domain legal deposition antonym clusters (Spatial/Alibi, Solitude/Contact, Knowledge/Ignorance, Sleep/Wakefulness, Action/Authorization) with directional pair matching.
- [ ] **2.5.3** Compute deterministic `polarityInversion` and `oppositionScore ∈ [0, 1]`.

### Task 2.6 — Entity Overlap & Question-Scope Alignment (`src/engine/scopeAlignment.ts`)
- [ ] **2.6.1** Stopword-filtered salient term & proper-noun extractor for `(Q1 + A1)` and `(Q2 + A2)`.
- [ ] **2.6.2** Compute `entityTopicOverlap` using Szymkiewicz–Simpson + Jaccard blend with proper-noun boost.
- [ ] **2.6.3** Detect 3 legal **Question Scope Shifts**:
  - Specific → General (`warehouse` → `area` / `part of town`, `building` → `neighborhood`)
  - Modality shift (`speak to` → `see`, `meet` → `know of`)
  - Role/Capacity shift (`department chair` / `CEO` / `official` → `private clinic` / `individual` / `personal`)
- [ ] **2.6.4** Output `scopeShiftDetected`, `scopeShiftDetail`, `questionScopeMatch`, and `scopeScore ∈ [0, 1]`.

---

## Issue #5 (Batch 2) — Taxonomy Adjudicator, 6-Factor Confidence Engine & Pipeline

**Branch:** `feat/issue-5-classifier-confidence-pipeline` | **Files:** `src/engine/classifier.ts`, `src/engine/confidence.ts`, `src/engine/localFallback.ts`, `src/engine/pipeline.ts`

### Task 2.7 — Deterministic Taxonomy Adjudicator (`src/engine/classifier.ts`)
- [ ] **2.7.1** Implement all 8 ordered deterministic rules:
  1. `FP-UNGROUNDED` (grounding `< 0.55` or Q-leakage or swap → `FALSE_POSITIVE`)
  2. `FP-TOLERANCE-OVERLAP` (overlapping temporal/numeric intervals with no separate non-numeric opposition → `FALSE_POSITIVE`)
  3. `FP-NON-EXCLUSIVE` (`NON_EXCLUSIVE_ADDITION`, `CONSISTENT_REPHRASING`, `MEMORY_UNCERTAINTY_ONLY` without polarity/interval clash → `FALSE_POSITIVE`)
  4. `FP-SAME-POLARITY` (same-polarity consistent statements with no antonym/interval clash → `FALSE_POSITIVE`)
  5. `INF-TEMPORAL-ESTIMATE` (disjoint hedged temporal estimates without explicit syntactic negation → `INFERENTIAL`)
  6. `INF-BRIDGING-CHAIN` (non-empty `bridgingAssumption` or `IMPLICIT_INFERENCE`/`SCOPE_SHIFT_EQUIVOCATION` → `INFERENTIAL`)
  7. `INF-SCOPE-DEMOTION` (LLM suggested `DIRECT`, but `scopeShiftDetected` without verbatim absolutist violation → `INFERENTIAL`)
  8. `DIR-VERIFIED` (verified grounding `>= 0.65`, 0 bridging hops, polarity/antonym/disjoint opposition → `DIRECT`)
- [ ] **2.7.2** Record `overridden = (finalType !== llmCandidateType)` with exact `ruleId`, human-readable `reason`, and `suppressionCategory` for false positives.

### Task 2.8 — 6-Factor Explainable Confidence Calculator (`src/engine/confidence.ts`)
- [ ] **2.8.1** Compute exact weighted points summing strictly to `baseScore`:
  - `S_ground` (20 pts)
  - `S_commit` (22 pts)
  - `S_oppose` (25 pts)
  - `S_scope` (15 pts)
  - `S_direct` (10 pts)
  - `S_prec` (8 pts)
- [ ] **2.8.2** Apply documented deterministic guardrails (`FP ≤ 25%`, `Ungrounded ≤ 35%`, `Inferential ≤ 88%`, `Global [5, 98]`) and record every triggered guardrail in `guardrailsApplied[]`.
- [ ] **2.8.3** Compute deterministic `impeachmentStrength` (`HIGH` | `MEDIUM` | `LOW`) from materiality + type + absolutist breach + confidence band, with a crisp `impeachmentRationale`.
- [ ] **2.8.4** Guarantee exact arithmetic transparency: the UI can show every factor's raw score, weight, weighted points, and exact sum to `baseScore` + guardrail delta = `finalScore`.

### Task 2.9 — Local Heuristic Extractor (`src/engine/localFallback.ts`) & Master Pipeline (`src/engine/pipeline.ts`)
- [ ] **2.9.1** Implement `localFallback.ts` so even custom user-pasted transcripts without an API key get real turn-alignment + deterministic contradiction detection (clearly badged as Local Heuristic Mode).
- [ ] **2.9.2** Implement `pipeline.ts` orchestrating Stage 1 → Stage 2 (Live Claude / Replay Fixture / Local Fallback) → Stage 3 (all 7 deterministic analyzers) → sorted `AnalysisReport` (active findings sorted by confidence descending; suppressed false positives separated into `suppressedFindings[]`; full `auditSummary` with timing, override count, and average confidence).
