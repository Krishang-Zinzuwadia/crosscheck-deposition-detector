# Phase 4 — Exhaustive Automated Test Suite (100+ Vitest Cases)

**GitHub Issue:** `#10` | **Batch:** Batch 3 | **Branch:** `feat/issue-10-comprehensive-test-suite`

---

## Objective
Achieve exhaustive deterministic test coverage across every parser edge case, quote grounding trap, hedging context, temporal/numeric interval boundary, taxonomy override rule, confidence mathematical invariant, adversarial LLM failure mode, and Hono API endpoint — running in `< 3 seconds` with zero API spend.

---

## Tasks & Subtasks

### Task 4.1 — Transcript Parser Tests (`src/tests/parser.test.ts` — 15+ tests)
- [ ] Standard `Q:`/`A:` (Marcus Webb), `Q.`/`A.`, courtroom `BY MS. PATEL:`/`THE WITNESS:`
- [ ] Left-margin line numbers & `Page 14` headers → formal `P14:L6–L9` citations
- [ ] Attorney objection isolation (`MR. CHEN: Objection, form.`) excluded from witness `answer`
- [ ] Witness name, deposition date, and elapsed time calculation (`6 months apart`)
- [ ] Multi-line wrapped answers, Unicode curly quotes, narrative fallback without Q/A labels, empty/whitespace inputs

### Task 4.2 — Exact Quote Grounding Tests (`src/tests/grounding.test.ts` — 12+ tests)
- [ ] Exact verbatim match (`1.00`), smart-quote/punctuation normalized match (`0.95`)
- [ ] Minor LLM paraphrase fuzzy alignment (`0.65–0.92`) with accurate `charStart..charEnd` & `lineStart..lineEnd`
- [ ] Severe hallucination rejection (`< 0.55`, `matchType = 'UNGROUNDED'`)
- [ ] **Question-leakage trap:** LLM quotes attorney's `Q:` line → `questionLeakage = true`, `groundingScore = 0`
- [ ] **Cross-transcript swap trap:** LLM puts T2 quote into `t1Quote` → `transcriptSwap = true`, `groundingScore = 0`
- [ ] Wrong `turnId` recovery when quote exists in a different witness answer in the same transcript

### Task 4.3 — Hedging & Absolutist Marker Tests (`src/tests/hedging.test.ts` — 12+ tests)
- [ ] Unhedged absolutist claims (`"No, never"`, `"all evening"`, `"5:00 PM sharp"`) → `commitmentScore = 1.00`
- [ ] Single hedge (`"around 7:30"`), double hedge (`"I think maybe around 7:30"`), memory disclaimer (`"I don't remember exactly"`)
- [ ] **Context-sensitive `"around"` disambiguation:** `"around 8pm"` flagged as `APPROXIMATOR`, while `"walked around the warehouse"` is NOT flagged as a hedge!
- [ ] Overlap deduplication (`"might have"` counted once, `"don't remember exactly"` counted once)
- [ ] Exact span offsets verified against source quote substring

### Task 4.4 — Temporal & Numeric Interval Math Tests (`src/tests/temporalNumeric.test.ts` — 24+ tests)
- [ ] Clock times: `"around 8"` vs `"8:05"` (OVERLAP → FP), `"around 8:00 PM"` vs `"8:12 PM"` (OVERLAP), `"around 8"` vs `"8:45"` (DISJOINT), `"8:00 sharp"` vs `"8:15"` (DISJOINT)
- [ ] Marcus Webb bedtime: `"Around 10, maybe 10:30"` vs `"Midnight maybe"` (DISJOINT: 60m gap, 105m midpoint delta)
- [ ] Midnight wrap-around: `"around 11:55 PM"` vs `"12:05 AM"` (OVERLAP, 10m delta, NOT 23h50m!)
- [ ] Noon equivalence: `"noon"` vs `"12:00 PM"` (EXACT)
- [ ] Currencies: `"roughly $50,000"` vs `"$48,500"` (OVERLAP), `"roughly $50,000"` vs `"$185,000"` (DISJOINT), `"$1.5 million"` vs `"$1,500,000"` (EQUIVALENT), `"exactly $10,000"` vs `"$9,200"` (DISJOINT)
- [ ] Durations & counts: `"about three weeks"` vs `"21 days"` (EQUIVALENT), `"half an hour"` vs `"30 minutes"` (EQUIVALENT), `"maybe a dozen emails"` vs `"11 emails"` (OVERLAP), `"nearly 100"` vs `"92"` (OVERLAP), `"over 100"` vs `"140"` (OVERLAP), `"fewer than 10"` vs `"25"` (DISJOINT)
- [ ] Chronology order: `"not until after Monday morning rounds"` vs `"Sunday evening"` (DISJOINT), `"after October"` vs `"September 15"` (DISJOINT)

### Task 4.5 — Polarity & Scope Alignment Tests (`src/tests/polarityAndScope.test.ts` — 12+ tests)
- [ ] Explicit negation flip, rhetorical double-negative handling, domain antonym clusters (alibi, solitude, knowledge, sleep, action)
- [ ] Entity overlap scoring + scope shifts (`warehouse`→`area`, `speak`→`see`, `department chair`→`private clinic`)

### Task 4.6 — Taxonomy Adjudicator & Adversarial Override Tests (`src/tests/classifier.test.ts` — 15+ tests)
- [ ] Every rule (`FP-UNGROUNDED`, `FP-TOLERANCE-OVERLAP`, `FP-NON-EXCLUSIVE`, `FP-SAME-POLARITY`, `INF-TEMPORAL-ESTIMATE`, `INF-BRIDGING-CHAIN`, `INF-SCOPE-DEMOTION`, `DIR-VERIFIED`) tested directly
- [ ] **Adversarial LLM misclassifications:**
  - LLM calls `"around 8"` vs `"8:05"` `DIRECT` → overridden to `FALSE_POSITIVE` (`FP-TOLERANCE-OVERLAP`)
  - LLM calls `"10/10:30"` vs `"midnight"` `DIRECT` → overridden to `INFERENTIAL` (`INF-TEMPORAL-ESTIMATE`)
  - LLM hallucinates quote → overridden to `FALSE_POSITIVE` (`FP-UNGROUNDED`)
  - LLM calls consistent `"No"` vs `"don't think I met him"` `INFERENTIAL` → overridden to `FALSE_POSITIVE` (`FP-SAME-POLARITY`)

### Task 4.7 — Confidence Mathematical Invariant Tests (`src/tests/confidence.test.ts` — 12+ tests)
- [ ] **Schema guard test:** Verify `LlmCandidateSchema` rejects or strips any `confidence`/`score` field
- [ ] **Determinism:** Two identical runs produce bitwise-identical `finalScore` and factor breakdowns
- [ ] **Exact arithmetic sum:** `sum(factors.map(f => f.weightedPoints)) === baseScore` within floating tolerance `0.1`
- [ ] **Monotonicity:** Adding hedges strictly lowers score; adding absolutist language raises score
- [ ] **Bounds:** `FALSE_POSITIVE ≤ 25`, `INFERENTIAL ≤ 88`, `DIRECT ≤ 98`, `UNGROUNDED ≤ 35`
- [ ] **Marcus Webb ranking invariant:** `Daniel Cho (DIRECT) > Groceries (DIRECT) > Hargrove St (INFERENTIAL) > Bedtime (INFERENTIAL) > Neighbor Tom (INFERENTIAL) >> Pizza (FP) > Face-to-Face (FP)`

### Task 4.8 — End-to-End Pipeline & Hono API Tests (`src/tests/pipelineAndApi.test.ts` — 12+ tests)
- [ ] All 5 built-in legal cases end-to-end (including Case 4 clean witness returning `0` active contradictions and Case 5 courtroom objections cleanly isolated)
- [ ] `GET /api/health`, `GET /api/cases`, `POST /api/analyze` (valid, empty error 400, local fallback on edited custom text), `POST /api/parse-file` (`.txt` upload)
- [ ] Mocked Anthropic client verifying 404 model fallback and 429 retry behavior
