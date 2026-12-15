# Phase 3 — Backend API, Claude Structured Extractor, File Parsing & Benchmark Cases

**GitHub Issues:** `#4`, `#6` | **Batches:** Batch 1 (`#4`) & Batch 2 (`#6`)

---

## Objective
Build the secure server-side Claude extraction pipeline (with zero confidence fields in its Zod schema), multi-format deposition file parsing (`.txt`, `.docx`, `.pdf`), 5 comprehensive legal benchmark cases, authentic offline replay fixtures, and clean Hono REST routes running inside the same Node process as Vite (dev) and `@hono/node-server` (prod).

---

## Issue #4 (Batch 1) — 5 Legal Benchmark Cases, Replay Fixtures & File Parser

**Branch:** `feat/issue-4-cases-fixtures-fileparser` | **Files:** `src/data/sampleCases.ts`, `src/server/replayFixtures.ts`, `src/server/fileParser.ts`

### Task 3.1 — 5 Realistic Legal Benchmark Cases (`src/data/sampleCases.ts`)
- [ ] **3.1.1** **Case 1 — *State v. Webb* (Marcus Webb, Original Take-Home Case):** Preserves verbatim the exact two transcripts from Edward's artifact (March 14, 2023 & September 9, 2023) with case metadata, description, and expected edge-case tags.
- [ ] **3.1.2** **Case 2 — *Apex Corp. v. Vance* (False-Positive Numeric & Temporal Tolerance Stress Test):** Carefully authored realistic corporate fraud deposition testing:
  - `"around 8:00 AM"` vs `"8:05 AM"` (FP overlap)
  - `"roughly $50,000"` vs `"$48,500"` (FP ±15% tolerance)
  - `"about three weeks"` vs `"21 days"` (FP unit equivalence)
  - `"maybe a dozen emails"` vs `"11 emails"` (FP count tolerance)
  - `"roughly $50,000"` vs `"$185,000"` (DIRECT financial clash)
  - `"left the office at 5:00 PM sharp"` vs `"badged into the Floor 4 server room at 7:15 PM"` (INFERENTIAL physical impossibility)
  - `"I never signed any non-disclosure agreement"` vs `"I signed the mutual confidentiality agreement on June 2nd"` (DIRECT absolutist negation)
- [ ] **3.1.3** **Case 3 — *Mercer v. St. Jude Medical* (Inferential, Chronology & Omission Masterclass):** Medical malpractice deposition testing:
  - Simultaneous physical location impossibility (`Surgery Suite B 2:00–4:30 PM without stepping out` vs `3rd-floor nurses' station at 3:15 PM`)
  - Chronology inversion (`didn't learn of allergic reaction until after Monday morning rounds` vs `ordered epinephrine Sunday evening after seeing the rash`)
  - Impeachment by Omission (`"None whatsoever, the vitals were textbook"` vs `"blood pressure dropped sharply for four minutes, so we paused"`)
  - Role/Capacity Scope Shift (`"As department chair, I never approved off-label dosing"` vs `"In my private clinic consultations, I occasionally adjusted protocols"`)
  - Compatible specification (`"prescribed antibiotics"` vs `"prescribed 500mg amoxicillin twice daily"` → FP)
- [ ] **3.1.4** **Case 4 — *In re Horizon Logistics* (Clean Control Witness — Elena Rostova):** Two consistent depositions 14 months apart with minor harmless approximations (`"around 2pm"` vs `"2:10pm"`, `"about $200"` vs `"$215"`) and honest memory fade. Must yield `0` active contradictions!
- [ ] **3.1.5** **Case 5 — *Sterling Bank v. Morales* (Courtroom Reporter Format & Objections Stress Test):** Authentic `Page 14` / line-numbered `1–25` / `BY MS. PATEL:` / `MR. CHEN: Objection, form.` / `THE WITNESS:` / `Exhibit 7` transcript testing objection stripping and formal `P14:L6–L9` citations.

### Task 3.2 — Authentic Stage 2 Replay Fixtures (`src/server/replayFixtures.ts`)
- [ ] **3.2.1** Author realistic raw Stage 2 (`LlmCandidate[]`) extractions for all 5 cases **strictly matching `LlmExtractionResponseSchema`** (zero confidence fields!).
- [ ] **3.2.2** Deliberately include realistic LLM misclassifications (e.g., LLM initially tagging Marcus Webb's `10/10:30` vs `midnight` as `DIRECT` just like the broken app did, and tagging Vance's `around 8` vs `8:05` as `DIRECT`) so that **Stage 3 runs LIVE** and demonstrates deterministic overrides catching real LLM mistakes!
- [ ] **3.2.3** Fingerprint matcher: normalize & hash `(transcript1, transcript2)` so replay triggers ONLY when the input matches a built-in case verbatim (if the user edits even one sentence, it automatically uses Live Claude or Local Heuristic Mode instead of stale cache!).

### Task 3.3 — Multi-Format File Parser (`src/server/fileParser.ts`)
- [ ] **3.3.1** Support `.txt` / `.md` (UTF-8 decode, BOM strip, size cap `5 MB`).
- [ ] **3.3.2** Support `.docx` using `mammoth.extractRawText({ buffer })`.
- [ ] **3.3.3** Support `.pdf` using `unpdf` (`getDocumentProxy` + `extractText`, preserving page markers as `--- Page N ---` so our Stage 1 parser extracts real `Page:Line` citations from uploaded PDFs!).
- [ ] **3.3.4** Validate MIME/extension, non-empty extracted content, and return structured `{ text, filename, fileType, charCount, pageCount }`.

---

## Issue #6 (Batch 2) — Claude Structured Extractor, Hono API Routes & Prod Server

**Branch:** `feat/issue-6-backend-api-and-claude` | **Files:** `src/server/claudeExtractor.ts`, `src/server/app.ts`, `src/server/prod.ts`

### Task 3.4 — Server-Side Claude Structured Extractor (`src/server/claudeExtractor.ts`)
- [ ] **3.4.1** Initialize `@anthropic-ai/sdk` strictly server-side using `requestApiKey || process.env.ANTHROPIC_API_KEY`. Never log or return the API key.
- [ ] **3.4.2** Build a carefully engineered legal extraction prompt that receives the Stage 1 parsed turns (with explicit `turnId`, `Q`, `A` labels and stripped objections) and instructs Claude to:
  - Return **verbatim** witness quotes ONLY from `A:` spans (never `Q:` spans).
  - Surface ALL potential discrepancies including borderline approximate-time/number variations and compatible additions (tagging them with the appropriate `contradictionMechanism` so Stage 3 can audit & suppress false positives transparently).
  - Decompose every candidate into an explicit `inferenceChain` (`premise1`, `premise2`, `bridgingAssumption`, `conflictConclusion`) and an FRE 613 `impeachmentScript` (`commit`, `credit`, `confront`).
  - **NEVER** include confidence or probability scores.
- [ ] **3.4.3** Enforce strict JSON output via tool-use `strict: true` / structured JSON schema + `LlmExtractionResponseSchema.parse(...)` validation (automatically stripping any unexpected keys or failing cleanly if invalid).
- [ ] **3.4.4** Resilient execution:
  - Model fallback chain: `[configuredModel, 'claude-sonnet-5-5', 'claude-sonnet-4-6']` (if a model returns 404/not_found, seamlessly tries the next).
  - Exponential backoff retry (up to 2 retries on `429` / `529` / transient 5xx).
  - Clean structured error classification (`INVALID_API_KEY`, `RATE_LIMITED`, `TIMEOUT`, `NETWORK_ERROR`) so the UI shows actionable messages instead of raw stack traces.

### Task 3.5 — Hono REST API (`src/server/app.ts`) & Production Server (`src/server/prod.ts`)
- [ ] **3.5.1** Load `.env` and `.env.local` via `dotenv` at startup.
- [ ] **3.5.2** `GET /api/health` → `{ status: 'ok', hasServerApiKey: boolean, defaultModel: string, engineVersion: string }`.
- [ ] **3.5.3** `GET /api/cases` → returns the 5 sample cases with summaries and metadata.
- [ ] **3.5.4** `POST /api/analyze` → validates request via Zod (`transcript1`, `transcript2`, optional `mode`: `'auto' | 'live' | 'replay' | 'local'`, optional `caseId`), reads optional `x-anthropic-api-key` header (server-side only), runs the full 4-stage pipeline, and returns `AnalysisReport`.
- [ ] **3.5.5** `POST /api/parse-file` → accepts `multipart/form-data` file upload (`.txt`, `.docx`, `.pdf`), invokes `fileParser.ts`, returns extracted transcript text + metadata.
- [ ] **3.5.6** `src/server/prod.ts` → serves both `/api/*` and built static frontend (`dist/`) on `PORT || 3000` via `@hono/node-server` with SPA fallback to `index.html`.
