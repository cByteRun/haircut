# Accuracy

**The hypothesis:** before you sell, Haircut can tell how many dollars a sale returns, close enough to rely on. This page shows how the number is made, how it was checked and where it fails.

| What you see | How far it holds |
| --- | --- |
| A haircut below 20% on PumpSwap | Checked on [real sales](#real-sales): 1,451 of 1,455 within 3 points |
| A haircut of 20% or more, in a pool that trades | Within 3 points in 166 of 179 [pool comparisons](#large-haircuts). The earlier v0.15 estimate was within 3 points on 10 of 18 [later sales](#sales-made-later) |
| A pool without trades for a day | Often wrong: the reported reserve can be out of date |
| Another DEX | Not checked on sales |

A point (pp) is one percent of the value sold. Numbers are before swap fees unless they say otherwise.

## The formula

Version `v0.16`. **S** is the sale in dollars. **Q** is half of the pool reserve that CoinGecko reports, plus on PumpSwap a [virtual reserve](#the-virtual-reserve).

```text
return  = S × Q ÷ (Q + S), capped at the estimated payout limit
haircut = 1 − return ÷ S
```

This is how x·y=k pools pay: PumpSwap, Raydium AMM and Raydium CP. It is as good as the reported reserve. Orca, Raydium CLMM, Meteora and others get a rough figure with a notice and enter no comparison. Without a reserve or a price of SOL the result is unavailable, never zero. The code is [exit-cost.ts](../shared/exit-cost.ts), every parameter is in [methodology.ts](../shared/methodology.ts).

### The virtual reserve

[PumpSwap](https://github.com/pump-fun/pump-public-docs/blob/main/docs/NEGATIVE_VIRTUAL_QUOTE_RESERVES.md) prices trades with the quote balance plus a signed adjustment. It can be negative. Haircut approximates that adjustment with 17.58 SOL. For a reported reserve R and the dollar value V of 17.58 SOL, Q = (R + V) / 2 and the estimated payout limit is (R − V) / 2. If that limit is nonpositive, v0.16 shows unavailable. A positive limit cannot establish that the swap will execute.

[CoinGecko pool composition](https://docs.coingecko.com/reference/pools-addresses) provides balances. It does not establish the signed adjustment or when the reserve last changed. Even a recent response can lag the pool. A current Token Case can refresh an older reading, while a pinned case keeps its snapshot.

## Real sales

1,456 PumpSwap sales from 59 pools on 2026-12-18. The median miss is 0.01 pp before fees and 0.85 pp after, the 90th percentile 0.18 pp and 1.17 pp. Each sale was estimated from the last snapshot before it and set against what the pool paid.

| Haircut shown | Sales | Pools | Within 3 pp | Worst miss |
| --- | ---: | ---: | ---: | ---: |
| Below 5% | 1,396 | 57 | 1,396 | 2.25 pp |
| 5% to 20% | 59 | 26 | 55 | 16.11 pp |
| 20% or more | 1 | 1 | 0 | 25.66 pp |

| From the export to the comparison | Sales |
| --- | ---: |
| In tracked pools until 15:08 UTC | 35,147 |
| Random sample of them | 10,000 |
| Worth $100 to $5,000 | 5,950 |
| With a snapshot at most 15 minutes older than the sale | 1,457 |
| With a fresh reading but no usable estimate | 1 |
| Compared under v0.16 | 1,456 |
| Within 3 pp | 1,451 |

**Every compared sale is in [compared.csv](../validation/sales/compared.csv)**, largest haircut first: the transaction, the estimate, what the pool paid and the miss.

**Fees.** The seller also pays a fee, 1.0% of the payout at the median. It is named beside the estimate and not taken off, because CoinGecko data gives the right fee for only 58 of 64 pools and the bar was 95%.

## Large haircuts

Real sales with a large haircut are rare, so the pools were read instead: 1,065 of them on December 29, 2026, the reserve from CoinGecko and the reserves on Solana within a second. The table counts pools where a hypothetical $1,000 sale differs by at most 3 pp.

| Pools | Haircut shown below 20% | 20% or more |
| --- | ---: | ---: |
| PumpSwap, traded in 24h | 34 of 35 | 166 of 179 |
| PumpSwap, no trade in 24h | 2 of 60 | 260 of 339 |
| Raydium, traded in 24h | 45 of 45 | 23 of 23 |
| Raydium, no trade in 24h | 0 of 6 | 76 of 89 |

Together the PumpSwap pools give 426 of 518 within 3 pp for haircuts of at least 20%. The split by trades was made after the reading. These counts cover issued estimates only. Across all 1,065 pools, v0.16 gives 776 estimates against 1,051 for v0.15. Of 275 estimates withdrawn, 4 came from trading PumpSwap pools and 271 from idle ones. On the original 183 trading pools with large haircuts, 166 estimates were within 3 pp, 13 missed and 4 became unavailable. The earlier estimate had 169 hits.

## Sales made later

Both checks above helped to find the formula, so they cannot confirm it. A third one tested v0.15 on sales made after the formula was fixed. [plan.json](../validation/forward/plan.json) was written first, with the rules and the hash of the formula. It passes when at least 90% of sales with a haircut of 20% or more are within 3 pp, over at least 30 sales from 10 pools. **[Not enough data](../validation/forward/result.json) to decide.**

The check recorded [627 sales](../validation/forward/sales.json) on December 29–30, 2026. Of these, 514 fell within the planned range of $100 to $5,000. Only 18 sales across 13 pools had an estimated haircut of at least 20%. Of those, 10 were within 3 pp and 8 missed. The largest miss was 83.83 pp. The sample fell short of 30 sales, so the check could neither pass nor fail.

| Haircut shown | Sales | Pools | Within 3 pp | With the formula before, v0.14 |
| --- | ---: | ---: | ---: | ---: |
| Below 5% | 396 | 86 | 396 | 396 |
| 5% to 20% | 100 | 45 | 89 | 78 |
| 20% to 50% | 13 | 11 | 10 | 8 |
| 50% or more | 5 | 3 | 0 | 3 |

On the 18 large sales v0.15 did no better than v0.14: 10 within 3 pp against 11.

### Why the 8 large sales missed

The following diagnosis was made after scoring. All eight events had SOL on the quote side.

- **Three small negative adjustments in two pools.** The recorded values were about −0.014916, −0.001132 and −0.000610 SOL. The v0.15 estimate was $0 in all three cases. For a sale valued at $100.84, the estimated haircut was 100% and the pool paid $84.54 before fees.
- **Five reserve mismatches in three pools.** The readings were 3 to 5 minutes old. The data cannot distinguish changes in the pool from a reporting delay. For a sale valued at $452.29, both versions estimate $92.75 back, a 79.5% haircut. The pool paid $372.99 before fees.

Among sales with SOL as quote and a positive adjustment, 397 of 397 were within 3 pp when the reserve differed by less than 15%. At larger differences, 33 of 49 were within 3 pp. The difference is only known after the sale.

**Replay with v0.16.** On the same 514 sales across 112 pools, v0.16 issues 511 estimates and retains all 495 hits. In the original group of 18 sales from 13 pools it issues 15 estimates across 11 pools. Ten are within 3 pp, five miss and three are unavailable. Withdrawing the three false zeros adds no hits. Both checks reconstruct the sale size from the event. Only the pool reading predates the sale. A new test is needed to assess the revised rule.

## Independent check for v0.16

The [collector](../scripts/forward-v016.ts) records a fixed 14-day period. The [scorer](../scripts/score-v016.ts) compares both versions before fees on PumpSwap sales valued at $100 to $5,000 with SOL as quote. The same reading and reconstructed dollar size go to each formula. This checks the estimate at a given sale size. It cannot measure the exact quote a visitor saw, prove that a sale was possible or establish how often a page refresh helps.

The primary group uses the v0.15 estimate of at least 20% haircut. It requires 100 sales across 10 pools and 90% within 3 pp, counting unavailable estimates against that rate. The report separates coverage, sampling, missing references, concentration and changes in the smaller group. The cutoff is a test criterion, not an error bound for a single sale. No independent result yet.

The [frozen plan](../validation/forward-v016/plan.json) covers December 30, 2026 at 20:47:12.919 UTC through January 13, 2027 at the same time. Membership is fixed at 100 historically active pools. Every five minutes the collector requests reserves. For a secondary comparison it also keeps every sixtieth scheduled reading to simulate a five-hour interval. Each sale uses the same dollar size and reference payout in both comparisons. Gaps remain visible.

The sample favors larger estimated haircuts and excludes trades without a recent reading. It cannot give a market-wide hit rate. Each version is scored on the original large group and separately on its own group. The main target also requires at least 95% coverage overall and for large sales, at least 95% of scheduled pool readings, no more than 5% missing references and at most 5% incomplete pool-hours. One pool can account for at most 25% of large sales. The smaller group must be present and its hit rate may fall by at most one percentage point.

With identical inputs the new rule only withdraws estimates. It cannot add hits. Improved accuracy from more frequent readings is a separate question. To verify the published arithmetic once the period and payout collection finish, run `node scripts/forward-v016.ts --verify --dir validation/forward-v016 --work data/forward-v016` with the recorded Node version. Rebuilding the selection also requires the local collection journal.

## Check one yourself

The middle miss among the 59 sales with a haircut of 5% to 20%, picked by rank:

1. Open [the transaction](https://solscan.io/tx/9VRgBUzzy1YzEdgu1QUXe3aT3PXWQpHtRj5HCtTjmYCK275BdEKgt891wGCSoc975oKXUK7XB36ZQxmUjcGLHgr). Tokens worth $1,121.39 at the pool price were sold on 2026-12-18 at 15:05 UTC.
2. The snapshot three minutes earlier had a reserve of $21,455 and SOL at $55.80. So Q = 21,455 ÷ 2 + 17.58 ÷ 2 × 55.80 = 11,218.
3. The estimate is 1,121.39 × 11,218 ÷ (11,218 + 1,121.39) = **$1,019**, a 9.1% haircut.
4. The pool paid 18.08 SOL, **$1,009**. The miss is 0.94 pp. After fees the seller got $997.

`node scripts/sales-accuracy.ts` and `node scripts/pool-accuracy.ts` recompute the historical checks. Run `node scripts/forward-check.ts` to reproduce the original later-sales score from [validation](../validation).

## What this does not show

- **Holders who could not sell.** Only sales that went through are in the data, and some are made by bots.
- **Other days and DEXes.** The original sales and the later check each cover one day on PumpSwap.
- **A pool that changes.** In the worst miss it had shrunk since its snapshot. With snapshots about five hours old, all 392 sales that still had a reading, from 33 pools, stayed within 3 pp, but only pools that lasted are in that count.
- **Routes through other pools.** The sale goes into the main pool only: the largest one with trades in 24 hours.
- **The future.** The estimate and the verdict describe the pool now, not its price later.
