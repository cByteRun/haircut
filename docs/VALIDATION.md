# Validation

What has been checked, how, and what has not.

| Question | Method | Result |
| --- | --- | --- |
| Is the sale arithmetic right? | The formula against hand-worked pools, its limits and every verdict rule in order, [exit-cost.test.ts](../test/exit-cost.test.ts) | Passes in `pnpm test`. **Not compared with executed sales** |
| Do real observations reproduce? | 11 observations frozen with their inputs and replayed, [cases.test.ts](../test/cases.test.ts) | 11 of 11 |
| Do the rules match their description? | An oracle written from the methodology against the classifier on 6,000 boundary inputs and every frozen case, [invariants.test.ts](../test/invariants.test.ts) | Passes in `pnpm test`. Synthetic inputs |
| Do the rules stay quiet on healthy markets? | [Controls](#controls) | 8 of 8 as expected |
| Does the text match the data? | Checks on every generated clause, [copy.test.ts](../test/copy.test.ts) | Runs on every request and in `pnpm test` |
| Do external links open the right page? | One link builder, tested on every token in cases and controls, [links.test.tsx](../test/links.test.tsx) | Passes in `pnpm test`. `pnpm validate:links` checks a live snapshot |
| Is a state right in the eyes of a person? | Blind hand labels | None yet |
| Does a state predict what comes next? | Forward tests in [Token Pulse](https://github.com/cByteRun/coingecko-long-tail-analytics/blob/main/docs/VALIDATION_FORWARD.md) | Not supported for Zombie and Declining, so Haircut makes no forecast |

## Controls

Eight deep Solana markets, from JUP to ORCA. The expected reading was written and hashed before scoring, in [expected.json](../validation/controls/expected.json) and [expected.sha256](../validation/controls/expected.sha256). Recordings of the CoinGecko responses are in [recordings](../validation/controls/recordings/). The first read gave 7 of 8 under v0.10, because ORCA read Reviving. The rule was corrected in v0.11, which gives 8 of 8 on the same recording and on a fresh one. A $1,000 sale returned $989 to $1,000.

## Frozen cases

Each file in [validation/cases](../validation/cases/) holds a real observation, its inputs, evidence links and the stored output. A change that moves any output fails `pnpm test`. When the change is intended, run `pnpm validate:replay --write` and say why in the changelog. The cases were recorded in Token Pulse before the split and are kept unedited.

## Text faithfulness

A generated clause is dropped when it has an empty value, a number that is not one of its measured values, or a forbidden word such as scam, rug or manipulated. [render.ts](../server/copy/render.ts)

## Format check

`pnpm validate:formats <mint>` compares the case, the card and the X draft of one token against the running server.
