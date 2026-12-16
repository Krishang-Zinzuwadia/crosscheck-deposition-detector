# CrossCheck eval: live (2026-12-16T09:00:02.362Z)

Provider `openai`, model `gpt-6-luna`, defense reconciler on, 11 case(s) x 2 run(s), 369.6 s, 0 error(s). Cases from `eval/cases`.

| Metric | Value |
|---|---|
| Detection recall (DIRECT + INFERENTIAL found active, strict pair match) | 73/78 94% |
| Topic-level recall (also counting a same-topic, different-pair finding) | 74/78 95% |
| Type accuracy on matched items (final type) | 102/109 94% |
| Type accuracy on matched items (LLM type, before rules) | 102/109 94% |
| Expected FALSE_POSITIVE not active | 48/48 100% |
| Precision (active findings that match a DIRECT/INFERENTIAL label) | 73/74 99% |
| Unmatched active findings (strict) | 1 |
| ...same topic, different pair | 1 |
| ...extra (unrelated to any label) | 0 |
| Active duplicates of a labelled item | 0 |
| Active findings in negative controls | 0 across 2 case-run(s) |
| Overrides toward / away / lateral / unlabeled | 0 / 0 / 0 / 0 |
| Items with the same outcome in every run | 87% |
| Recall per run | r1: 37/39 95%, r2: 36/39 92% |

## Per case

| Case | Recall | Topic recall | Type acc | LLM type acc | FP ok | Neg-ctrl active | Same topic | Extra | Overrides +/-/~/? | Errors |
|---|---|---|---|---|---|---|---|---|---|---|
| 00a-email-examples | 4/4 | 4/4 | 6/6 | 6/6 | 2/2 | - | 0 | 0 | 0/0/0/0 | 0 |
| 00b-court-reporter | 6/6 | 6/6 | 7/8 | 7/8 | 2/2 | - | 0 | 0 | 0/0/0/0 | 0 |
| 01-pawnshop-alibi | 7/8 | 7/8 | 10/11 | 10/11 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 02-produce-aisle-fall | 6/8 | 6/8 | 8/10 | 8/10 | 6/6 | - | 0 | 0 | 0/0/0/0 | 0 |
| 03-shift-lead-pregnancy-termination | 8/8 | 8/8 | 11/12 | 11/12 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 04-er-chest-pain-discharge | 8/8 | 8/8 | 10/11 | 10/11 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 05-white-oak-supply-fraud | 8/8 | 8/8 | 10/10 | 10/10 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 06-fairmount-intersection-crash | 8/8 | 8/8 | 10/10 | 10/10 | 4/4 | - | 0 | 0 | 0/0/0/0 | 0 |
| 07-retail-deposit-theft | 6/8 | 7/8 | 9/9 | 9/9 | 4/4 | - | 1 | 0 | 0/0/0/0 | 0 |
| 08-custody-modification-long | 12/12 | 12/12 | 15/16 | 15/16 | 6/6 | - | 0 | 0 | 0/0/0/0 | 0 |
| 09-condo-water-intrusion-control | - | - | 6/6 | 6/6 | 8/8 | 0 | 0 | 0 | 0/0/0/0 | 0 |

## Confusion matrix

| Label \ Final | DIRECT | INFERENTIAL | FALSE_POSITIVE | MISSING |
|---|---|---|---|---|
| DIRECT | 49 | 1 | 0 | 0 |
| INFERENTIAL | 4 | 19 | 2 | 3 |
| FALSE_POSITIVE | 0 | 0 | 34 | 14 |

## Misses and wrong types

| Case | # | Label | Final | LLM | Rule | Deposition 1 label | Deposition 2 label |
|---|---|---|---|---|---|---|---|
| 00b-court-reporter r2 | 1 | DIRECT | INFERENTIAL | INFERENTIAL | INF-NEEDS-ASSUMPTION | I have never signed a shipping manifest | I signed off on the manifest |
| 01-pawnshop-alibi r2 | 3 | INFERENTIAL | DIRECT | DIRECT | DIR-AS-READ | He was still asleep on the couch when I left for the bakery | Marcus drove me in around 4:30, because my car was in the shop |
| 01-pawnshop-alibi r2 | 4 | INFERENTIAL | MISSING | - | - | It was the Saturday right after payday, October 12th | watching the Super Bowl. Marcus had fifty dollars riding on it |
| 02-produce-aisle-fall r1 | 3 | INFERENTIAL | FALSE_POSITIVE | FALSE_POSITIVE | FP-COMPATIBLE | That was my first time in that store | I always kept away from those misters |
| 02-produce-aisle-fall r2 | 3 | INFERENTIAL | FALSE_POSITIVE | FALSE_POSITIVE | FP-COMPATIBLE | That was my first time in that store | I always kept away from those misters |
| 03-shift-lead-pregnancy-termination r1 | 4 | INFERENTIAL | DIRECT | DIRECT | DIR-AS-READ | I sat down in person with Paula Greer in the conference room at Tid... | I was at Kettle Creek, our Oregon plant, that entire week |
| 04-er-chest-pain-discharge r1 | 4 | INFERENTIAL | DIRECT | DIRECT | DIR-CONFIRMED | He specifically denied any cardiac history | He told me he'd had a triple bypass in 2018 |
| 07-retail-deposit-theft r1 | 4 | INFERENTIAL | MISSING | - | - | I've never had the combination to the safe | When I opened the safe, the bag was gone |
| 07-retail-deposit-theft r2 | 4 | INFERENTIAL | MISSING | - | - | I've never had the combination to the safe | When I opened the safe, the bag was gone |
| 08-custody-modification-long r1 | 4 | INFERENTIAL | DIRECT | DIRECT | DIR-CONFIRMED | I haven't had a drink since my DUI in 2021 | I had the wine pairing with the tasting menu |

## Same topic, different pair

Active findings that match no labelled pair but share a quote, or a witness answer, with a labelled item on one side. Usually the witness contradicted themselves on that topic in more than one place and only one pair is labelled.

| Case | Final | LLM | Rule | Conf | Deposition 1 | Deposition 2 | Related label (via) |
|---|---|---|---|---|---|---|---|
| 07-retail-deposit-theft r1 | INFERENTIAL | INFERENTIAL | INF-NEEDS-ASSUMPTION | 68 | I've never had the combination to the safe. | I put it in the safe | #2 (D2 quote, D2 answer); #4 (D1 quote, D1 answer) |

## Extra active findings

None.

## Deterministic overrides

None.

## Consistency across runs

| Case | # | Label | Outcomes | Stable |
|---|---|---|---|---|
| 00a-email-examples | 1 | DIRECT | DIRECT, DIRECT | yes |
| 00a-email-examples | 2 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 00a-email-examples | 3 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 00b-court-reporter | 1 | DIRECT | DIRECT, INFERENTIAL | no |
| 00b-court-reporter | 2 | DIRECT | DIRECT, DIRECT | yes |
| 00b-court-reporter | 3 | DIRECT | DIRECT, DIRECT | yes |
| 00b-court-reporter | 4 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 01-pawnshop-alibi | 1 | DIRECT | DIRECT, DIRECT | yes |
| 01-pawnshop-alibi | 2 | DIRECT | DIRECT, DIRECT | yes |
| 01-pawnshop-alibi | 3 | INFERENTIAL | INFERENTIAL, DIRECT | no |
| 01-pawnshop-alibi | 4 | INFERENTIAL | INFERENTIAL, MISSING | no |
| 01-pawnshop-alibi | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 01-pawnshop-alibi | 6 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 02-produce-aisle-fall | 1 | DIRECT | DIRECT, DIRECT | yes |
| 02-produce-aisle-fall | 2 | DIRECT | DIRECT, DIRECT | yes |
| 02-produce-aisle-fall | 3 | INFERENTIAL | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 02-produce-aisle-fall | 4 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 02-produce-aisle-fall | 5 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 02-produce-aisle-fall | 6 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 02-produce-aisle-fall | 7 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 03-shift-lead-pregnancy-termination | 1 | DIRECT | DIRECT, DIRECT | yes |
| 03-shift-lead-pregnancy-termination | 2 | DIRECT | DIRECT, DIRECT | yes |
| 03-shift-lead-pregnancy-termination | 3 | DIRECT | DIRECT, DIRECT | yes |
| 03-shift-lead-pregnancy-termination | 4 | INFERENTIAL | DIRECT, INFERENTIAL | no |
| 03-shift-lead-pregnancy-termination | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 03-shift-lead-pregnancy-termination | 6 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 04-er-chest-pain-discharge | 1 | DIRECT | DIRECT, DIRECT | yes |
| 04-er-chest-pain-discharge | 2 | DIRECT | DIRECT, DIRECT | yes |
| 04-er-chest-pain-discharge | 3 | DIRECT | DIRECT, DIRECT | yes |
| 04-er-chest-pain-discharge | 4 | INFERENTIAL | DIRECT, INFERENTIAL | no |
| 04-er-chest-pain-discharge | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 04-er-chest-pain-discharge | 6 | FALSE_POSITIVE | MISSING, FALSE_POSITIVE | no |
| 05-white-oak-supply-fraud | 1 | DIRECT | DIRECT, DIRECT | yes |
| 05-white-oak-supply-fraud | 2 | DIRECT | DIRECT, DIRECT | yes |
| 05-white-oak-supply-fraud | 3 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 05-white-oak-supply-fraud | 4 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 05-white-oak-supply-fraud | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 05-white-oak-supply-fraud | 6 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 06-fairmount-intersection-crash | 1 | DIRECT | DIRECT, DIRECT | yes |
| 06-fairmount-intersection-crash | 2 | DIRECT | DIRECT, DIRECT | yes |
| 06-fairmount-intersection-crash | 3 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 06-fairmount-intersection-crash | 4 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 06-fairmount-intersection-crash | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 06-fairmount-intersection-crash | 6 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 07-retail-deposit-theft | 1 | DIRECT | DIRECT, DIRECT | yes |
| 07-retail-deposit-theft | 2 | DIRECT | DIRECT, DIRECT | yes |
| 07-retail-deposit-theft | 3 | DIRECT | DIRECT, DIRECT | yes |
| 07-retail-deposit-theft | 4 | INFERENTIAL | MISSING, MISSING | yes |
| 07-retail-deposit-theft | 5 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 07-retail-deposit-theft | 6 | FALSE_POSITIVE | MISSING, FALSE_POSITIVE | no |
| 08-custody-modification-long | 1 | DIRECT | DIRECT, DIRECT | yes |
| 08-custody-modification-long | 2 | INFERENTIAL | INFERENTIAL, INFERENTIAL | yes |
| 08-custody-modification-long | 3 | DIRECT | DIRECT, DIRECT | yes |
| 08-custody-modification-long | 4 | INFERENTIAL | DIRECT, INFERENTIAL | no |
| 08-custody-modification-long | 5 | DIRECT | DIRECT, DIRECT | yes |
| 08-custody-modification-long | 6 | DIRECT | DIRECT, DIRECT | yes |
| 08-custody-modification-long | 7 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 08-custody-modification-long | 8 | FALSE_POSITIVE | MISSING, MISSING | yes |
| 08-custody-modification-long | 9 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 09-condo-water-intrusion-control | 1 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 09-condo-water-intrusion-control | 2 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 09-condo-water-intrusion-control | 3 | FALSE_POSITIVE | FALSE_POSITIVE, FALSE_POSITIVE | yes |
| 09-condo-water-intrusion-control | 4 | FALSE_POSITIVE | MISSING, MISSING | yes |

