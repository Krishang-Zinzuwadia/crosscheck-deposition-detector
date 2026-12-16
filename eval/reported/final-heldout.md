# CrossCheck eval: live (2026-12-16T08:56:41.842Z)

Provider `openai`, model `gpt-6-luna`, defense reconciler on, 5 case(s) x 2 run(s), 197.0 s, 0 error(s). Cases from `eval/cases-heldout`.

| Metric | Value |
|---|---|
| Detection recall (DIRECT + INFERENTIAL found active, strict pair match) | 28/32 88% |
| Topic-level recall (also counting a same-topic, different-pair finding) | 30/32 94% |
| Type accuracy on matched items (final type) | 47/49 96% |
| Type accuracy on matched items (LLM type, before rules) | 47/49 96% |
| Expected FALSE_POSITIVE not active | 24/24 100% |
| Precision (active findings that match a DIRECT/INFERENTIAL label) | 28/30 93% |
| Unmatched active findings (strict) | 2 |
| ...same topic, different pair | 2 |
| ...extra (unrelated to any label) | 0 |
| Active duplicates of a labelled item | 0 |
| Active findings in negative controls | 0 across 2 case-run(s) |
| Overrides toward / away / lateral / unlabeled | 0 / 0 / 0 / 0 |
| Items with the same outcome in every run | 89% |
| Recall per run | r1: 14/16 88%, r2: 14/16 88% |

## Per case

| Case | Recall | Topic recall | Type acc | LLM type acc | FP ok | Neg-ctrl active | Same topic | Extra | Overrides +/-/~/? | Errors |
|---|---|---|---|---|---|---|---|---|---|---|
| 10-biotech-trial-readout-trades | 7/8 | 7/8 | 9/10 | 9/10 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 11-fourplex-heat-and-deposit | 8/8 | 8/8 | 12/12 | 12/12 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 12-pressure-cooker-burn | 7/8 | 7/8 | 11/12 | 11/12 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 13-alley-taser-use-of-force | 6/8 | 8/8 | 8/8 | 8/8 | 4/4 | - | 2 | 0 | 0/0/0/0 | 0 |
| 14-firmware-trade-secret-control | - | - | 7/7 | 7/7 | 8/8 | 0 | 0 | 0 | 0/0/0/0 | 0 |

## Confusion matrix

| Label \ Final | DIRECT | INFERENTIAL | FALSE_POSITIVE | MISSING |
|---|---|---|---|---|
| DIRECT | 16 | 0 | 0 | 0 |
| INFERENTIAL | 0 | 12 | 2 | 2 |
| FALSE_POSITIVE | 0 | 0 | 19 | 5 |

## Misses and wrong types

| Case | # | Label | Final | LLM | Rule | Deposition 1 label | Deposition 2 label |
|---|---|---|---|---|---|---|---|
| 10-biotech-trial-readout-trades r1 | 4 | INFERENTIAL | FALSE_POSITIVE | FALSE_POSITIVE | FP-COMPATIBLE | We needed cash for the down payment on a lake house | We backed out of the lake house deal in April |
| 12-pressure-cooker-burn r2 | 4 | INFERENTIAL | FALSE_POSITIVE | FALSE_POSITIVE | FP-COMPATIBLE | I was home alone. Dale was at work at the depot | Dale pulled me over to the sink and ran cold water |
| 13-alley-taser-use-of-force r1 | 4 | INFERENTIAL | MISSING | - | - | I'd never dealt with him before that day | I recognized him right away from a traffic stop I made on him that ... |
| 13-alley-taser-use-of-force r2 | 4 | INFERENTIAL | MISSING | - | - | I'd never dealt with him before that day | I recognized him right away from a traffic stop I made on him that ... |

## Same topic, different pair

Active findings that match no labelled pair but share a quote, or a witness answer, with a labelled item on one side. Usually the witness contradicted themselves on that topic in more than one place and only one pair is labelled.

| Case | Final | LLM | Rule | Conf | Deposition 1 | Deposition 2 | Related label (via) |
|---|---|---|---|---|---|---|---|
| 13-alley-taser-use-of-force r1 | DIRECT | DIRECT | DIR-CONFIRMED | 80 | Never seen him. | I recognized him right away from a traffic stop I made on him that April. | #4 (D2 quote, D1 answer, D2 answer) |
| 13-alley-taser-use-of-force r2 | DIRECT | DIRECT | DIR-CONFIRMED | 88 | Never seen him. | I recognized him right away from a traffic stop I made on him that April. | #4 (D2 quote, D1 answer, D2 answer) |

## Extra active findings

None.

## Deterministic overrides

None.

## Consistency across runs

| Case | # | Label | Outcomes | Stable |
|---|---|---|---|---|
| 10-biotech-trial-readout-trades | 1 | DIRECT | DIRECT, DIRECT | yes |
| 10-biotech-trial-readout-trades | 2 | DIRECT | DIRECT, DIRECT | yes |
| 10-biotech-trial-readout-trades | 3 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 10-biotech-trial-readout-trades | 4 | INFERENTIAL | FALSE_POSITIVE, INFERENTIAL | no |
| 10-biotech-trial-readout-trades | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 10-biotech-trial-readout-trades | 6 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 11-fourplex-heat-and-deposit | 1 | DIRECT | DIRECT, DIRECT | yes |
| 11-fourplex-heat-and-deposit | 2 | DIRECT | DIRECT, DIRECT | yes |
| 11-fourplex-heat-and-deposit | 3 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 11-fourplex-heat-and-deposit | 4 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 11-fourplex-heat-and-deposit | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 11-fourplex-heat-and-deposit | 6 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 12-pressure-cooker-burn | 1 | DIRECT | DIRECT, DIRECT | yes |
| 12-pressure-cooker-burn | 2 | DIRECT | DIRECT, DIRECT | yes |
| 12-pressure-cooker-burn | 3 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 12-pressure-cooker-burn | 4 | INFERENTIAL | INFERENTIAL, FALSE_POSITIVE | no |
| 12-pressure-cooker-burn | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 12-pressure-cooker-burn | 6 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 13-alley-taser-use-of-force | 1 | DIRECT | DIRECT, DIRECT | yes |
| 13-alley-taser-use-of-force | 2 | DIRECT | DIRECT, DIRECT | yes |
| 13-alley-taser-use-of-force | 3 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 13-alley-taser-use-of-force | 4 | INFERENTIAL | MISSING, MISSING | yes |
| 13-alley-taser-use-of-force | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 13-alley-taser-use-of-force | 6 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 14-firmware-trade-secret-control | 1 | FALSE_POSITIVE | MISSING, FALSE_POSITIVE | no |
| 14-firmware-trade-secret-control | 2 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 14-firmware-trade-secret-control | 3 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 14-firmware-trade-secret-control | 4 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |

