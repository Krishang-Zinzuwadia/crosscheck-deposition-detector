# Deep Research Dossier: Legal Deposition Impeachment, Deterministic NLI Verification & Legal-Tech UX

This dossier synthesizes domain research across **evidence law**, **computational linguistics**, **neuro-symbolic contradiction verification**, **Anthropic Claude API engineering**, and **enterprise legal-tech interface design** that directly governs every architectural decision in **CrossCheck**.

---

## 1. Evidentiary Law Foundation (FRE 613 & FRE 801(d)(1)(A))

### 1.1 Why Contradiction Taxonomy Matters in Court
Under the Federal Rules of Evidence:
- **FRE 613(a)–(b) (Prior Inconsistent Statements):** Permits cross-examination on a witness's prior inconsistent statement. Because a deposition is given **under oath**, FRE **801(d)(1)(A)** elevates a prior inconsistent deposition statement from mere credibility impeachment to **substantive evidence** (truth of the matter asserted).
- **Direct Contradiction vs. Inferential Contradiction vs. Impeachment by Omission:**
  1. **Direct Contradiction:** Explicit propositional negation or mutually exclusive factual assertions (*"I was at home all evening"* vs *"I went out around 7:30"*). Allows immediate **Commit → Credit → Confront** impeachment with zero setup friction.
  2. **Inferential Contradiction:** Neither statement literally negates the other word-for-word, yet both cannot simultaneously hold without violating physical, temporal, or epistemic logic (*"Around 10, maybe 10:30"* bedtime vs *"Midnight maybe, trouble sleeping"*; *"I don't even know where that is"* vs *"I've driven through that part of town"*). Requires the cross-examiner to lay a bridging foundation question before confronting.
  3. **Impeachment by Omission:** Silence or *"none whatsoever"* in an earlier deposition when the question explicitly called for disclosure, contrasted with detailed later testimony.
  4. **Non-Impeachable Noise (False Positives):** Harmless memory approximations (*"around 8"* vs *"8:05"*), unit conversions (*"three weeks"* vs *"21 days"*), compatible elaborations (*"ordered pizza"* vs *"might have done both"*), and consistent restatements (*"No"* to meeting vs *"don't think I met him face to face"*). Presenting these in court destroys the examining attorney's credibility with the judge and jury.

### 1.2 The "Commit, Credit, Confront" Cross-Examination Structure
Every active finding in CrossCheck generates a tailored **FRE 613 Impeachment Script** following the trial advocacy gold standard:
1. **COMMIT:** Lock the witness into their later/current testimony so they cannot backpedal.
2. **CREDIT:** Establish the solemnity of the prior deposition (sworn under oath, court reporter present, counsel present, closer in time to the event).
3. **CONFRONT:** Read the verbatim `Page:Line` quote from the prior deposition and stop — never argue with the witness.

---

## 2. Deterministic Confidence Scoring Without LLM Probability Pass-Through

### 2.1 Why LLM Confidence Scores Fail in Legal Tech
- **Unanchored & Uncalibrated:** Asking an LLM `"return confidence 0-1"` yields uncalibrated verbal heuristics that drift across model snapshots and prompt wording.
- **Non-Auditable ("Black Box"):** A partner preparing for trial cannot explain to a supervising attorney why an AI said `"0.87"`.
- **Hard Rule Enforcement:** CrossCheck enforces a **structural impossibility** of LLM score pass-through: no `confidence`, `score`, `certainty`, or `probability` field exists anywhere in the Zod schema sent to Claude.

### 2.2 Neuro-Symbolic Verification Blueprint
Drawing on neuro-symbolic NLI literature (AMR/ASP contradiction pipelines and ALICE formal verification), CrossCheck splits responsibilities cleanly:
- **Neural Layer (Claude):** Semantic candidate extraction, cross-turn coreference resolution, mechanism categorization, and explicit premise-to-conclusion inference chain extraction.
- **Symbolic / Deterministic Layer (Pure TypeScript):**
  1. **Verbatim Quote Grounding:** 3-tier exact/normalized/fuzzy token-window alignment + attorney `Q:` leakage detection + cross-transcript swap guard.
  2. **Epistemic Modality & Hedging Lexicon:** Scores categorical commitment (`never`, `all evening`, `sharp`) vs uncertainty markers (`might`, `I think`, `around`, `maybe`, `don't recall`), including **syntactic context disambiguation** for `"around"` (temporal/numeric approximator vs spatial preposition `"around the corner"`).
  3. **Interval Temporal & Quantitative Logic (Allen-Inspired):** Maps clock times, durations, currencies, counts, and percentages to fuzzy intervals `[min, max]` expanded by linguistic approximators (`±15m` for hedged times, `±15%` for hedged quantities, `±0` for `"sharp"`/`"exactly"`). Overlap (`gap == 0`) deterministically proves approximation compatibility (`FALSE_POSITIVE`); disjoint intervals (`gap > 0`) quantify contradiction magnitude.
  4. **Polarity & Legal Antonym Matrix:** Detects clause-level negation flips plus curated deposition opposition clusters (Spatial/Alibi, Solitude/Contact, Knowledge/Ignorance, Sleep/Wakefulness, Action/Execution).
  5. **Question-Scope & Entity Alignment:** Computes salient entity overlap and detects subtle scope shifts (`warehouse` → `area`, `speak to` → `see`, `as department chair` → `private clinic`).
  6. **Auditable Override Adjudicator:** 8 ordered deterministic rules (`FP-UNGROUNDED`, `FP-TOLERANCE-OVERLAP`, `FP-NON-EXCLUSIVE`, `FP-SAME-POLARITY`, `INF-TEMPORAL-ESTIMATE`, `INF-BRIDGING-CHAIN`, `INF-SCOPE-DEMOTION`, `DIR-VERIFIED`) that can overrule Claude's preliminary label and log every override transparently.

---

## 3. Enterprise Legal-Tech UI/UX Patterns (Harvey, CoCounsel, Everlaw Storybuilder)

Key design principles synthesized from top litigation review software:
1. **Dual-Pane Source-of-Truth Layout:** Immutable, line-numbered transcripts on the left; structured, filterable analysis on the right — eliminating tab-switching friction.
2. **Live Citation Anchoring:** Clicking any finding or `Page:Line` citation pill smoothly scrolls BOTH transcript panes simultaneously and highlights the exact verbatim verified character spans with a clear visual focus pulse.
3. **Zero Noise in Active Briefs:** False positives are quarantined into a collapsed, muted audit tray at the bottom — keeping the lawyer's active workspace laser-focused while preserving 100% transparency and a 1-click "Restore" escape hatch.
4. **Eliminating Hallucination Anxiety:** Every finding displays its verbatim grounding badge (`Exact Match · L4–L5`), matched absolutist/hedge inline cues, and an expandable **6-Factor Score Breakdown** where the weighted points sum visibly to the final score.
5. **Print & Trial-Binder Export:** One-click Impeachment Brief formatted cleanly for Print/PDF (`@media print`), Markdown, and JSON Audit Bundle — containing only active or pinned contradictions.
6. **Warm Archival Editorial Aesthetic:** Alabaster parchment `#F8F7F4` canvas, crisp `#FFFFFF` cards, Federal Navy `#1B365D` authority accents, `Newsreader` editorial serif headers + `Inter` UI sans + `JetBrains Mono` line numbers/citations/math.

---

## 4. Anthropic API Production Engineering (2026)

- **Active Models:** `claude-sonnet-4-20250514` (used in the original broken artifact) was retired in June 2026. Current flagship model is `claude-sonnet-5-5` with `claude-sonnet-4-6` as resilient fallback, configurable via `ANTHROPIC_MODEL`.
- **Structured Outputs:** Use `@anthropic-ai/sdk` with native JSON Schema constrained decoding (`output_config.format`) and strict Zod validation, avoiding fragile markdown fence stripping and deprecated assistant prefills.
- **Resilience:** Exponential backoff on `429`/`529` rate limits, automatic model fallback on `404`, strict server-side key isolation, plus full offline deterministic replay mode when no API key is configured.
