# Phase 6 — End-to-End Verification, Live Browser QA, README & Walkthrough Script

**GitHub Issue:** `#11` | **Batch:** Final QA PR | **Branch:** `feat/issue-11-qa-polish-and-readme`

---

## Objective
Prove that every single requirement in the grading rubric works flawlessly on the first try — zero broken builds, 100% test pass rate, live visual & functional verification across all 5 cases in a real Chrome browser, crisp engineering documentation in `README.md`, and a clear 7-minute YouTube walkthrough script.

---

## Tasks & Subtasks

### Task 6.1 — Full Automated & Build Verification
- [ ] **6.1.1** Run `npm run typecheck` — must pass with `0` TypeScript errors.
- [ ] **6.1.2** Run `npm test` — all 100+ Vitest tests must pass with `100%` green status in `< 3s`.
- [ ] **6.1.3** Run `npm run build` — production client bundle + typecheck must succeed cleanly.
- [ ] **6.1.4** Verify one-command startup (`npm run dev`) starts cleanly on port `5173` and responds to `/api/health`, `/api/cases`, `/api/analyze`.

### Task 6.2 — Live Browser Visual & Interactive QA (Headless Chrome)
- [ ] **6.2.1** Load `http://localhost:5173` and verify zero console errors, zero layout overflow, crisp warm editorial typography, and immediate first-paint polish.
- [ ] **6.2.2** Test **Case 1 (Marcus Webb)**:
  - Verify `2 Direct` (`Daniel Cho`, `Home All Evening vs Groceries`) and `3 Inferential` (`Hargrove St`, `Bedtime`, `Neighbor Tom`) in active list, and `2 False Positives` (`Pizza+Groceries`, `Met Face-to-Face`) quarantined inside the collapsed Suppressed drawer.
  - Click finding cards → verify BOTH transcripts auto-scroll and highlight exact quotes.
  - Expand `ConfidenceBreakdown` → verify all 6 factors sum cleanly to the displayed score.
  - Expand `Logic & FRE 613 Script` → verify Commit/Credit/Confront script renders cleanly.
  - Expand `SuppressedDrawer` → verify deterministic suppression rule badges + Restore button.
- [ ] **6.2.3** Test **Case 2 (Apex v. Vance)** → verify `"around 8"` vs `"8:05"` and `"roughly $50,000"` vs `"$48,500"` are quarantined as False Positives while `"$50k"` vs `"$185k"` is `DIRECT`.
- [ ] **6.2.4** Test **Case 4 (Clean Control Witness)** → verify `0` active contradictions green empty state.
- [ ] **6.2.5** Test **Pipeline Audit Modal**, **Edit / Upload Modal**, and **Export Brief Modal** (Markdown copy & print preview layout).
- [ ] **6.2.6** Fix any visual spacing, contrast, overflow, or interaction defects immediately.

### Task 6.3 — Documentation & Walkthrough Readiness
- [ ] **6.3.1** Write crisp, authoritative root `README.md` covering:
  - One-command Quick Start (`npm install && npm run dev`, plus `.env` setup for live Claude API and zero-key replay note)
  - Architectural Judgment: What We Changed, What We Kept, and Why
  - Complete 6-Factor Deterministic Confidence Formula & Guardrails Table
  - Deterministic Taxonomy Override Rules Table
  - Test Coverage Summary (`npm test`)
- [ ] **6.3.2** Update root `plan.md` to index all phase docs and record final completion metrics.
- [ ] **6.3.3** Include a tight 7-minute YouTube Walkthrough Beat Sheet so Krishang can record a killer presentation in one take.
