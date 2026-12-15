# CrossCheck — Master Engineering Plan & Batch PR Orchestration

> **Mission:** Deliver a production-grade, lawyer-ready Deposition Contradiction Detector that runs with **one command on the first try**, nails the **Direct / Inferential / Quarantined False Positive** distinction, computes **100% deterministic, explainable confidence scores** (zero LLM pass-through), and achieves exhaustive test coverage across 5 legal cases and 100+ automated tests.

---

## Plan Files (Split by Phase)

| Phase | Plan Document | GitHub Issues | PR Batch |
|---|---|---|---|
| **Research** | [legal-impeachment-and-nlp.md](../research/legal-impeachment-and-nlp.md) | — | Foundation |
| **Phase 1** | [phase-1-infrastructure.md](./phase-1-infrastructure.md) | Issue `#1` | **Batch 0** (Foundation PR) |
| **Phase 2** | [phase-2-deterministic-engine.md](./phase-2-deterministic-engine.md) | Issues `#2`, `#3`, `#5` | **Batch 1 & Batch 2** |
| **Phase 3** | [phase-3-backend-and-cases.md](./phase-3-backend-and-cases.md) | Issues `#4`, `#6` | **Batch 1 & Batch 2** |
| **Phase 4** | [phase-4-test-suite.md](./phase-4-test-suite.md) | Issue `#10` | **Batch 3** |
| **Phase 5** | [phase-5-lawyer-ui.md](./phase-5-lawyer-ui.md) | Issues `#7`, `#8`, `#9` | **Batch 2 & Batch 3** |
| **Phase 6** | [phase-6-verification-and-polish.md](./phase-6-verification-and-polish.md) | Issue `#11` | **Final QA PR** |

---

## Parallel Subagent & Batched PR Execution Graph

Every batch contains **100% file-disjoint issues** so parallel subagents never conflict on merges:

```text
[Batch 0 - Foundation]
  └── PR #1 (Issue #1): Scaffold + Vite/Hono/Tailwind v4 + Shared Types & Zod Contracts
        │ (merge to main)
        ▼
[Batch 1 - 3 Parallel Subagents -> 3 Parallel PRs]
  ├── PR #2 (Issue #2): Engine Core A — Transcript Parser & Exact Quote Grounding
  ├── PR #3 (Issue #3): Engine Core B — Hedging, Temporal/Numeric Intervals, Polarity & Scope
  └── PR #4 (Issue #4): Legal Benchmark Cases (5 Cases), Offline Replay Fixtures & File Parser
        │ (verify & merge all 3 to main)
        ▼
[Batch 2 - 3 Parallel Subagents -> 3 Parallel PRs]
  ├── PR #5 (Issue #5): Engine Adjudicator — Classifier, 6-Factor Confidence Engine & Pipeline
  ├── PR #6 (Issue #6): Backend API — Claude Structured Extractor, Hono Routes & Prod Server
  └── PR #7 (Issue #7): UI Shell & Synchronized Dual-Pane Transcript Viewer
        │ (verify & merge all 3 to main)
        ▼
[Batch 3 - 3 Parallel Subagents -> 3 Parallel PRs]
  ├── PR #8 (Issue #8): Findings Panel, FRE 613 Cards, Confidence Drawer & Suppressed Tray
  ├── PR #9 (Issue #9): Modals (Upload/Edit, Audit Log, Export Brief, Settings) + Master App.tsx
  └── PR #10 (Issue #10): Exhaustive 100+ Vitest Unit, Adversarial Override & API Test Suite
        │ (verify & merge all 3 to main)
        ▼
[Phase 6 - Integration & Live Browser QA]
  └── PR #11 (Issue #11): Live Chrome Visual/UX QA, Edge-Case Hardening, README & Video Script
```

---

## Grading Rubric Compliance Matrix

| Rubric Item | Acceptance Criteria | Verified By |
|---|---|---|
| **1. Runs with one command, first try** | `npm install && npm run dev` boots fullstack app on port `5173` in `<2s` with zero errors (with OR without `ANTHROPIC_API_KEY`); `npm run build && npm start` runs single prod server | Phase 1 & Phase 6 live test |
| **2. Three types right; FPs out of the way** | Direct vs Inferential strictly separated by deterministic rules + overrides; False Positives quarantined into collapsed auditable drawer | Phase 2, Phase 4 (`classifier.test.ts`), Phase 5 |
| **3. Own confidence logic; explain every number** | Zero confidence fields in Claude schema; 6-factor weighted formula + documented guardrails; clickable per-point visual breakdown drawer in UI | Phase 2 (`confidence.ts`), Phase 4 (`confidence.test.ts`), Phase 5 (`ConfidenceBreakdown.tsx`) |
| **4. Finished, lawyer-grade UI** | Editorial legal-tech aesthetic, click-to-highlight synced transcripts, FRE 613 cross-exam scripts, triage, `.txt`/`.docx`/`.pdf` upload, Print/PDF/MD/JSON Impeachment Brief | Phase 5 & Phase 6 live browser QA |
| **5. Engineering judgment** | Clear documentation of what changed, what stayed (Marcus Webb default, Claude for semantics), and why in `README.md` & `PipelineAuditModal` | Phase 6 (`README.md`) |
| **6. Video walkthrough readiness** | Modular codebase + interactive Pipeline Audit Modal + 7-minute walkthrough beat sheet in [phase-6-verification-and-polish.md](./phase-6-verification-and-polish.md) | Phase 6 |
