# Phase 5 — Lawyer-Grade Editorial Workbench UI ("CrossCheck")

**GitHub Issues:** `#7`, `#8`, `#9` | **Batches:** Batch 2 (`#7`) & Batch 3 (`#8`, `#9`)

---

## Objective
Craft an unmistakable, finished, partner-ready legal-tech application inspired by **Harvey**, **CoCounsel**, and **Everlaw Storybuilder** — warm archival editorial aesthetics, zero clutter, click-to-highlight synchronized transcripts, interactive per-point confidence formula auditing, courtroom FRE 613 cross-examination scripts, quarantined false positives, and print-ready Impeachment Brief export.

---

## Visual Design System (`src/client/index.css`)
- **Palette:**
  - Canvas: `#F8F7F4` (Warm Alabaster) | Surfaces: `#FFFFFF` | Hairline Borders: `#E5E2DC`
  - Primary Ink: `#14181F` | Secondary: `#4B5563` | Muted: `#6B7280`
  - Brand Authority: `#1B365D` (Federal Navy) & `#132743` hover
  - `DIRECT` Contradiction: Crimson `#B91C1C` ink / `#FEF2F2` wash / `#DC2626` accent bar
  - `INFERENTIAL` Contradiction: Deep Amber `#B45309` ink / `#FFFBEB` wash / `#D97706` accent bar
  - `FALSE_POSITIVE` (Quarantined): Slate `#475569` ink / `#F1F5F9` wash
  - Pinned / Verified: Emerald `#047857` / `#ECFDF5`
- **Typography:** `Newsreader` (case titles & legal headings), `Inter` (controls & prose), `JetBrains Mono` (line numbers, `Page:Line` citations, math formulas).
- **Print Stylesheet:** Dedicated `@media print` rules so clicking "Print / Save as PDF" from the Export Brief modal outputs a crisp, paginated, black-and-navy courtroom brief with zero UI chrome!

---

## Issue #7 (Batch 2) — Design System, API Client, Header Shell & Synchronized Transcript Viewer

**Branch:** `feat/issue-7-ui-shell-and-transcript-viewer` | **Files:** `src/client/index.css`, `src/client/api.ts`, `src/client/components/TopBar.tsx`, `src/client/components/CaseSummaryBar.tsx`, `src/client/components/TranscriptViewer.tsx`

### Task 5.1 — Editorial Theme & Typed API Client
- [ ] **5.1.1** Craft `src/client/index.css` with Tailwind v4 theme variables, font families, subtle custom scrollbars, pulse highlight keyframe animation for clicked citations, and `@media print` brief styles.
- [ ] **5.1.2** Build `src/client/api.ts` wrapping `/api/health`, `/api/cases`, `/api/analyze` (forwarding optional user-entered `x-anthropic-api-key` header), and `/api/parse-file`.

### Task 5.2 — Navigation & Case Summary Shell
- [ ] **5.2.1** `TopBar.tsx`: Brand mark (**CrossCheck** with Scales icon), rich Case Selector dropdown (showing all 5 legal cases with short descriptions + "Custom Transcript"), **"Edit / Upload"** button, clickable **Engine Status Pill** (`● Claude Live` / `◐ Deterministic Replay` / `◐ Local Heuristic`), **"Audit Log"** button (with badge count of deterministic overrides!), and primary Navy **"Export Brief"** CTA.
- [ ] **5.2.2** `CaseSummaryBar.tsx`: Witness name (editorial serif), deposition dates & elapsed span (`Mar 14, 2023 vs Sep 9, 2023 · 6 months apart`), 4 interactive KPI filter tiles (`Direct`, `Inferential`, `Avg. Deterministic Confidence`, `Suppressed Noise`), and **"Analyze Transcripts"** button with live 3-stage pipeline progress indicator.

### Task 5.3 — Synchronized Dual-Pane Transcript Viewer (`TranscriptViewer.tsx`)
- [ ] **5.3.1** Render `Deposition 1` and `Deposition 2` side by side with sticky headers (date, turn count, witness name), inline search input with match highlight, and optional **"Sync Scroll"** toggle (loop-safe via `requestAnimationFrame` lock).
- [ ] **5.3.2** Locked left-margin line numbers (`L1`, `L2`... or `P14:L6`), distinct `Q:` vs `A:` typographic hierarchy, visually dimmed/collapsed counsel objections (`MR. CHEN: Objection...`) labeled `Counsel Objection (Excluded)`.
- [ ] **5.3.3** **Exact Span Highlighting:** Overlay exact `charStart..charEnd` verified spans inside witness answers with semantic color underlines/tints (`crimson` for Direct, `amber` for Inferential).
- [ ] **5.3.4** **Bidirectional Smooth Jump:**
  - When `selectedFindingId` changes, smoothly scroll BOTH panes (`scrollIntoView({ behavior: 'smooth', block: 'center' })`) to the exact highlighted quote spans and trigger a clean focus ring + floating pill (`#1 · DIRECT · 95%`).
  - Clicking any highlighted span inside either transcript selects that finding in the right panel.

---

## Issue #8 (Batch 3) — Findings Panel, FRE 613 Cards, Interactive Confidence Drawer & Suppressed Tray

**Branch:** `feat/issue-8-findings-and-confidence-ui` | **Files:** `src/client/components/FindingsPanel.tsx`, `src/client/components/FindingCard.tsx`, `src/client/components/ConfidenceBreakdown.tsx`, `src/client/components/SuppressedDrawer.tsx`

### Task 5.4 — Actionable Findings Panel (`FindingsPanel.tsx`)
- [ ] **5.4.1** Tab bar strictly scoped to active impeachment items: `All Active (N)` | `Direct (N)` | `Inferential (N)` | `Pinned (N)` — **False Positives never appear here!**
- [ ] **5.4.2** Sort dropdown (`Confidence: High → Low`, `Impeachment Strength`, `Transcript Order`), live filter input, and keyboard shortcut hint (`J`/`K` to step through findings).
- [ ] **5.4.3** Dedicated green **"No Impeachable Contradictions Detected"** empty state for clean consistent witnesses (Case 4 — Elena Rostova), showing verified consistency summary!

### Task 5.5 — Rich Finding Card (`FindingCard.tsx`)
- [ ] **5.5.1** Crisp scannable header: 3px semantic left border, Type badge (`DIRECT` / `INFERENTIAL`), Mechanism tag (`Knowledge Reversal`, `Alibi Conflict`, `Temporal Shift`, `Scope Shift`), Impeachment Strength badge (`HIGH`/`MEDIUM`/`LOW`), **Deterministic Override badge** (if our rules corrected the LLM!), and **Interactive Confidence Score Pill (`95% ▾`)**.
- [ ] **5.5.2** Side-by-side compact verbatim quotes with exact `Page:Line` citation badges (clickable to re-center transcripts) and inline visual markers highlighting **absolutist commitments** (bold navy underline) and **epistemic hedges** (amber dashed underline with hover tooltips!).
- [ ] **5.5.3** Compact 3-tab drawer inside expanded card:
  - **Score Breakdown** → renders `ConfidenceBreakdown.tsx`
  - **Logic & FRE 613 Script** → visual `Premise 1 + Premise 2 → [Bridging Assumption] → Conflict` chain + courtroom-ready **Commit / Credit / Confront** cross-examination script with 1-click Copy button!
  - **Attorney Notes** → persistent note textarea for trial prep.
- [ ] **5.5.4** Quick triage buttons: `Pin for Cross-Exam` (emerald bookmark) and `Dismiss as Noise` (moves item cleanly to Suppressed Drawer with undo).

### Task 5.6 — Interactive 6-Factor Confidence Breakdown (`ConfidenceBreakdown.tsx`)
- [ ] **5.6.1** Explicit zero-LLM-score badge: `"100% Deterministic Engine — Zero LLM Score Pass-Through"`.
- [ ] **5.6.2** Visual progress bars for all 6 signals (`Quote Grounding 20pt`, `Commitment 22pt`, `Logical Opposition 25pt`, `Topic & Scope 15pt`, `Directness 10pt`, `Temporal/Quant Precision 8pt`) showing `weightedPoints / maxWeight` and exact evidence tags (`Absolutists: ["never"]`, `Hedges: ["I think", "maybe around"]`, `Interval Gap: 60m disjoint`).
- [ ] **5.6.3** Formula arithmetic footer showing exact sum (`Base: 87.8 → Guardrails: none → Final: 88%`) and any triggered cap/floor rules!

### Task 5.7 — Quarantined Suppressed False Positives Tray (`SuppressedDrawer.tsx`)
- [ ] **5.7.1** Collapsed by default at the bottom of the Findings panel (`Suppressed False Positives (N) — Kept out of active brief ▾`).
- [ ] **5.7.2** Expanding reveals each filtered item in muted slate styling with its exact deterministic suppression rule (`Rule FP-TOLERANCE-OVERLAP: 5 min delta inside "around 8" ±15m tolerance`), capped score (`≤ 25%`), and a **"Restore to Active"** attorney override button.

---

## Issue #9 (Batch 3) — Interactive Modals & Master Workbench Assembly

**Branch:** `feat/issue-9-modals-and-app-assembly` | **Files:** `src/client/components/TranscriptInputModal.tsx`, `src/client/components/PipelineAuditModal.tsx`, `src/client/components/ExportBriefModal.tsx`, `src/client/components/SettingsModal.tsx`, `src/client/App.tsx`, `src/client/main.tsx`

### Task 5.8 — Modals & Master State Integration
- [ ] **5.8.1** `TranscriptInputModal.tsx`: Side-by-side custom transcript editor + drag-and-drop / file-picker upload for `.txt`, `.docx`, and `.pdf` files via `/api/parse-file`, with live character/turn preview and **"Run Contradiction Analysis"** button.
- [ ] **5.8.2** `PipelineAuditModal.tsx`: Full transparency table comparing Stage 2 (LLM Raw Hypothesis) vs Stage 3 (Deterministic Final Classification + Rule ID + Confidence), highlighting every deterministic override so lawyers and graders see the engine catching LLM mistakes in real time!
- [ ] **5.8.3** `ExportBriefModal.tsx`: Toggle between `All Active Contradictions` and `Pinned Only`, toggle `Include Deterministic Scoring Appendix`, preview formatted courtroom brief, and export via **Print / Save PDF** (`window.print()`), **Copy Markdown**, or **Download JSON Audit Bundle**.
- [ ] **5.8.4** `SettingsModal.tsx`: Shows server API key status, allows entering an optional session-only `ANTHROPIC_API_KEY` (stored only in React memory, sent over header to local backend, never persisted to disk), selects mode (`Auto` / `Live Claude` / `Offline Replay`), and links directly to confidence methodology.
- [ ] **5.8.5** `App.tsx` & `main.tsx`: Connects all state cleanly (active case, transcripts, live analysis report, active tab/filter/sort, selected finding, attorney triage pins/dismissals/notes persisted in `localStorage` per case, keyboard navigation `j`/`k`/`Escape`, smooth loading pipeline state, crisp error recovery).
