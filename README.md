# CrossCheck

CrossCheck compares two depositions given by the same witness and lists where the testimony changed. Each finding is one of three types:

- **Direct**: the two answers can't both be true as stated. "I was home all night" / "I stepped out around 7."
- **Inferential**: the answers conflict once you accept one everyday assumption. "I went to sleep at 10" / "I was up until midnight watching the game."
- **Dismissed**: it looks like a change but isn't one a lawyer should use. "Around 8" / "8:05." These are kept out of the list, under "Checked and dismissed", where they can be restored.

Every finding quotes both answers with page:line citations, shows a confidence score with the arithmetic behind it, and suggests how to put it to the witness.

## Run it

Requires Node 22 or later.

```bash
npm install && npm run dev
```

Open http://localhost:3000. The five example cases open immediately, without an API key.

To analyse your own transcripts, copy `.env.example` to `.env.local` and add one key:

- `ANTHROPIC_API_KEY`: uses Claude Opus 5.5 (`claude-opus-5-5`). Used whenever this key is set.
- `OPENAI_API_KEY`: uses `gpt-6-luna`.

Keys in `.env.local` stay on the server. A key can also be typed into the app; it is kept in memory for that browser tab only and sent with each comparison. Without a key, your own transcripts get an offline check that finds far fewer contradictions. The app says so when that happens.

Paste text, or upload `.txt`, `.docx` or `.pdf`. Plain "Q:/A:" transcripts, court-reporter transcripts with page and line numbers, and narrative statements all work.

## How a finding is decided

1. **Parse.** Each transcript is split into question/answer turns with page:line citations. Objections and colloquy are kept apart from the witness's answers.
2. **Propose.** The model reads both depositions and proposes pairs of answers that may conflict, with a type and, for inferential ones, the assumption that connects them. It returns structured JSON with no score field: the schema doesn't allow one.
3. **Verify.** Our own code checks each pair:
   - **Quotes:** is each quote actually in the witness's answers in the right deposition, and not taken from a question?
   - **Figures:** do two times or amounts still differ once normal estimating is allowed for?
   - **Opposing words:** does one answer deny the same act the other affirms ("never signed" / "signed")?
   - **Certainty:** did the witness hedge or speak in absolutes?
   - **Questions:** were the two questions about the same thing?
4. **Decide the type.** The model's type stands unless one of these checks gives a concrete reason to change it (`src/engine/adjudicator.ts`, applied in order):
   - A quote can't be found in the witness's answers: dismissed.
   - The disagreement is about a figure, and the figures overlap as estimates: dismissed.
   - The model itself described the two answers as compatible: dismissed. The rules never bring a dismissed pair back.
   - Two figures given to the same question that can't be the same estimate, from a witness who expressed no doubt: direct, even if the model offered a connecting assumption. ("The total payment was roughly $50,000" / "we wired $185,000", both about the June total.)
   - The conflict needs an outside assumption, both figures are estimates, or the two questions asked about different things: inferential. An absolute first answer still covers a narrower later question.
   - Otherwise: direct.
5. **Score it.** See the next section.
6. **Second opinion.** A separate "opposing counsel" request looks for an innocent explanation of each finding. It can lower a score, and its argument is shown to the lawyer, but it can't dismiss a finding: it is told to argue for the witness, so it usually finds something.

## How confidence is calculated

The score answers one question: how safely can this be put to the witness? It is computed by `src/engine/confidence.ts`. The model never supplies a number.

The score is the starting point for the type, plus the adjustments that apply, kept within the type's range. The app shows every line.

| Type | Start | Range |
|---|---|---|
| Direct | 75 | 50–97 |
| Inferential | 55 | 30–85 |
| Dismissed | 15 | 5–25 |

| Adjustment | Points |
|---|---|
| A quote matched the transcript only approximately (below 70%) | −10 (−20) |
| Witness spoke in absolutes ("never", "the entire afternoon"), per deposition | +5 |
| Witness hedged ("I think", "I don't recall"), per deposition. "Around 7" only counts when the time itself is disputed, and "roughly $50,000" doesn't count against $185,000 | −6 |
| Our own check confirms the conflict (opposite wording, or figures that don't overlap) | +8, then +4 for a second check |
| Direct, but our checks found no opposite wording | −5 |
| Same question asked both times | +4 |
| The questions asked about different things (−5 if an absolute first answer still covers both) | −10 |
| Opposing counsel found a plausible explanation. Nothing if the argument contradicts a line above: "it was an estimate" when the figures can't overlap and the witness voiced no doubt, "different questions" when the questions were counted as the same, "both can be true" when one answer denies the other | −8 (0) |
| Dismissed: our checks agree / a quote is missing / the model had flagged it | −5 / −10 / +5 |

Strength follows the score: 80 or more is strong, 60–79 is usable, below 60 is weak. All the numbers are in two tables at the top of `confidence.ts`.

## Accuracy

`eval/cases/` holds hand-labelled deposition pairs, and `npm run eval` scores the app against them. The cases cover criminal alibi, slip-and-fall, employment, medical malpractice, contract fraud, a car accident, workplace theft, a long custody case, and a consistent witness who should produce no findings. Several conflicts can only be caught with outside knowledge: the Super Bowl is in February; a westbound driver at 8:45 a.m. has the sun behind him.

Live results with `gpt-6-luna`, two runs per case. The files are in `eval/reported/`.

| | Development (11 cases) | Held-out, blind run | Held-out, final code |
|---|---|---|---|
| Real contradictions found | 94% (73/78) | 94% (30/32) | 88% (28/32) |
| Reported findings that are real | 99% (73/74) | 88% (30/34) | 93% (28/30) |
| Look-alikes kept out of the list | 100% (48/48) | 92% (22/24) | 100% (24/24) |
| Findings on the consistent-witness control | 0 | 1 per run | 0 |
| Direct contradictions given the right type | 98% (49/50) | 100% (16/16) | 100% (16/16) |
| Inferential contradictions given the right type | 76% (19/25) | 93% (13/14) | 86% (12/14) |

The prompt and rules were tuned on the development cases only. The held-out cases were first run once, blind, and that run found a real problem: the 2 extra findings on the consistent witness came from a rule that brought the model's own dismissals back as inferential. That rule was removed, so the held-out cases are no longer blind, and the last column is a re-run, not a fresh test.

What the numbers say:

- **Missed contradictions are the model's, not the rules'.** In the final runs the rules changed no type at all; the model's reading stood every time. The drop from 30 to 28 found on the held-out cases is the model varying between runs (87–89% of items came out the same in both runs of a case): the changes since the blind run didn't touch the prompt or the quote checks. Counting findings that quote a different pair of lines about the same labelled contradiction, 30 of 32 were found.
- **Inferential is the weak type.** The usual mistake is calling a one-step inference direct. "I haven't had a drink since 2021" against "I had the wine pairing" needs you to know that a wine pairing means drinking.
- **The score is about how safely a finding can be used, not whether its type is right.** On the development cases the 5 findings with the wrong type averaged 75, the same as the correct ones (74). A strong score means the quotes are verified and the conflict is clear, so read the type label as the model's reading.
- **The rule that makes two different figures for the same question direct was added for the Apex example** ("roughly $50,000" / "$185,000") and didn't fire on any labelled case. It has its own tests, but no measured effect yet.

```bash
npm run eval -- --mode live --provider openai                       # needs a key; about 2 minutes
npm run eval -- --mode live --provider openai --dir eval/cases-heldout
npm run eval -- --mode local                                        # offline check only, no key
```

## What changed from the starter, and why

- **The rules no longer override the model on weak evidence.** Before, a Direct finding was demoted to Inferential whenever a fixed word list found no opposite terms, so "Derek locked up" vs "I did" came out Inferential. Now the type changes only for one of the concrete reasons above.
- **The opposing-counsel review can't dismiss findings.** In testing it explained away real conflicts, such as "asleep on the couch" vs "drove me to work at 4:30".
- **Confidence is a short ledger instead of six weighted factors with caps.** Each number can be explained to a lawyer in one sentence.
- **Accuracy is measured on labelled cases the app never saw while being built.** The starter's "150/150" stress test fed the classifier its own expected answers, so it couldn't fail. It is kept as a robustness test only, as is a second generated 150-case test (`src/tests/oodGeneralization.test.ts`) built the same way.
- **The prompt is rewritten.** It gives clearer definitions of the types and a second pass for conflicts that need world knowledge. Output is validated per finding, so one malformed item no longer fails the whole comparison.
- **The interface was rebuilt** around the lawyer's task: two inputs, one Compare button, findings beside the transcripts, and print-ready output. Engine terms and rule IDs no longer appear in it. The last report is kept in the browser tab, so a reload doesn't lose a paid comparison; it is never stored on the server and is gone when the tab closes.
- **The examples are saved model runs.** The five built-in cases replay a recorded `gpt-6-luna` run (extraction and opposing-counsel review, in `src/server/recordedExamples.ts`), so they open instantly with real output. Re-recording (`npx jiti eval/record-examples.ts`) makes about 10 paid model requests.
- **The examples' expected results now describe what the app reports.** The starter listed Webb's "No, I was alone" / "we waved in the parking lot" and "never been to Hargrove" / "driven through that part of town" as inferential; the recorded model dismisses both (a wave isn't speaking to anyone, and knowing an area isn't knowing a building), and that is defensible. Where the app and a litigator would disagree, the example says so rather than hiding it.
- **The offline check was rewritten.** The starter's version only compared numbers. The new one (`src/engine/localFallback.ts`) adds narrow rules for flat reversals, absolute claims against later exceptions, and the same figure given twice. It was developed against the development cases, and the gap between its development and held-out results (below) shows how far that generalises.
- **Cancel stops the paid request.** Before, cancelling only stopped the browser waiting; the server finished the model call and paid for it. The request's abort signal now reaches both model calls, and a cancelled comparison ends without an error or a retry. The report also names the model that actually answered, which can differ when Claude's server-side fallback takes over.
- **Housekeeping:** current models and SDKs (Claude Opus 5.5, gpt-6-luna); packages the starter installed as `latest` are pinned to exact versions, and four unused ones removed; the AI planning documents removed.

**Kept:** the parser, quote matching and the individual checks (hedging, figures, opposing words, question scope). They each do one narrow job and were already tested, so they were fixed rather than rewritten. The Cloudflare deployment config (`npm run build:vinext`, `deploy:vinext`) is unchanged.

## Limitations

- **The model can miss things.** A missed contradiction isn't shown, so the app supports careful reading rather than replacing it.
- **Direct vs inferential can be a judgment call.** Cases that need one everyday fact sometimes come back as direct.
- **A dismissal by the model stands unless the figures disagree.** In the Apex example, "I left the office at 5:00 PM sharp and drove straight home" against "I badged into the server room at 7:15 PM" is dismissed as compatible. A litigator would still raise the undisclosed return. It stays one click away in the dismissed list.
- **Opposing counsel's argument costs a flat 8 points**, however thin it is. That keeps "ordered epinephrine Sunday evening" (Mercer) one point below usable. This and the Apex dismissal are kept as failing tests (`it.fails` in `src/tests/pipelineAndApi.test.ts`) so they stay visible.
- **The offline check finds far fewer contradictions.** Without a key, fixed rules look for flat reversals ("never signed" / "signed"), an absolute claim against a later exception ("the entire afternoon" / "walked over to the dock"), and different figures given to the same question. On the labelled cases it found 31% of the development contradictions (12/39) and 13% of the held-out ones (2/16). Everything it reported was real (14/14), and it kept every look-alike out. It is for trying the app without a key, not for a real case.
- **Claude is used whenever `ANTHROPIC_API_KEY` is set, but the accuracy numbers are for `gpt-6-luna`.** The Claude request is covered by a mocked test, not by a run against the labelled cases.
- **Each deposition can be up to 250,000 characters** (about 150 pages). Longer transcripts need to be split.
- **Cancel is verified on the Node server** (`npm run dev`, `npm start`). On the Cloudflare deployment it depends on the Workers runtime passing the browser's disconnect through to the request, which hasn't been tested.
- **There is no login.** Anyone who can reach a deployment can run comparisons on the server's key, so don't expose one publicly without putting it behind your own access control.
- **Each comparison costs two requests** (extraction plus the opposing-counsel review). With `gpt-6-luna` it took 13 to 80 seconds in testing, typically under a minute; most of that is the model reasoning through both depositions.

## Commands

```bash
npm run dev         # development server
npm test            # unit tests
npm run typecheck
npm run eval        # accuracy against eval/cases (see above)
npm run build && npm start
```
