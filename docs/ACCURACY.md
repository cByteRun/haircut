# Accuracy

**The hypothesis:** before you sell, Haircut can tell how many dollars a sale returns, close enough to rely on. This page shows how the number is made, how it was checked and where it fails.

| What you see | How far it holds |
| --- | --- |
| A haircut below 20% on PumpSwap | Checked on [real sales](#real-sales): 1,451 of 1,455 within 3 points |
| A haircut of 20% or more, in a pool that trades | Within 3 points in 169 of 183 [pool comparisons](#large-haircuts) and 10 of 18 [later sales](#sales-made-later) |
| A pool without trades for a day | Often wrong: the reported reserve can be out of date |
| Another DEX | Not checked on sales |

A point (pp) is one percent of the value sold. Numbers are before swap fees unless they say otherwise.

## The formula

Version `v0.15`. **S** is the sale in dollars. **Q** is half of the pool reserve that CoinGecko reports, plus on PumpSwap a [virtual reserve](#the-virtual-reserve).

```text
return  = S × Q ÷ (Q + S), and never more than the pool holds
haircut = 1 − return ÷ S
```

This is how x·y=k pools pay: PumpSwap, Raydium AMM and Raydium CP. It is as good as the reported reserve. Orca, Raydium CLMM, Meteora and others get a rough figure with a notice and enter no comparison. Without a reserve or a price of SOL the result is unavailable, never zero. The code is [exit-cost.ts](../shared/exit-cost.ts), every parameter is in [methodology.ts](../shared/methodology.ts).

### The virtual reserve

PumpSwap sets its price as if the pool held 17.58 more SOL, which nobody can withdraw. CoinGecko counts half of it, so Q gets the other half, and the payout stops at what the pool really holds. About 60% of 900 pools read have this amount, and CoinGecko does not say which. The misses this causes are inside the counts below.

## Real sales

1,457 PumpSwap sales from 60 pools on 2026-12-18. The median miss is 0.01 pp before fees and 0.85 pp after, the 90th percentile 0.18 pp and 1.17 pp. Each sale was estimated from the last snapshot before it and set against what the pool paid.

| Haircut shown | Sales | Pools | Within 3 pp | Worst miss |
| --- | ---: | ---: | ---: | ---: |
| Below 5% | 1,396 | 57 | 1,396 | 2.25 pp |
| 5% to 20% | 59 | 26 | 55 | 16.11 pp |
| 20% or more | 2 | 2 | 0 | 25.66 pp |

| From the export to the comparison | Sales |
| --- | ---: |
| In tracked pools until 15:08 UTC | 35,147 |
| Random sample of them | 10,000 |
| Worth $100 to $5,000 | 5,950 |
| With a snapshot at most 15 minutes older than the sale | 1,457 |
| Within 3 pp | 1,451 |

**Every compared sale is in [compared.csv](../validation/sales/compared.csv)**, largest haircut first: the transaction, the estimate, what the pool paid and the miss.

**Fees.** The seller also pays a fee, 1.0% of the payout at the median. It is named beside the estimate and not taken off, because CoinGecko data gives the right fee for only 58 of 64 pools and the bar was 95%.

## Large haircuts

Real sales with a large haircut are rare, so the pools were read instead: 1,065 of them on December 29, 2026, the reserve from CoinGecko and the reserves on Solana within a second. The table counts pools where a hypothetical $1,000 sale differs by at most 3 pp.

| Pools | Haircut shown below 20% | 20% or more |
| --- | ---: | ---: |
| PumpSwap, traded in 24h | 34 of 35 | 169 of 183 |
| PumpSwap, no trade in 24h | 2 of 60 | 519 of 610 |
| Raydium, traded in 24h | 45 of 45 | 23 of 23 |
| Raydium, no trade in 24h | 0 of 6 | 76 of 89 |

The bar was 90% at 20% or more. PumpSwap pools that trade pass it with 92%. Together the PumpSwap pools give 688 of 793, 87%, and do not. The split by trades was made after the reading.

## Sales made later

Both checks above helped to find the formula, so they cannot confirm it. A third one uses sales made after the formula was fixed. [plan.json](../validation/forward/plan.json) was written first, with the rules and the hash of the formula. It passes when at least 90% of sales with a haircut of 20% or more are within 3 pp, over at least 30 sales from 10 pools. **[Not enough data](../validation/forward/result.json) to decide.**

The check recorded [627 sales](../validation/forward/sales.json) on December 29–30, 2026. Of these, 514 fell within the planned range of $100 to $5,000. Only 18 sales across 13 pools had an estimated haircut of at least 20%. Of those, 10 were within 3 pp and 8 missed. The largest miss was 83.83 pp. The sample fell short of 30 sales, so the check could neither pass nor fail.

| Haircut shown | Sales | Pools | Within 3 pp | With the formula before, v0.14 |
| --- | ---: | ---: | ---: | ---: |
| Below 5% | 396 | 86 | 396 | 396 |
| 5% to 20% | 100 | 45 | 89 | 78 |
| 20% to 50% | 13 | 11 | 10 | 8 |
| 50% or more | 5 | 3 | 0 | 3 |

On the 18 large sales v0.15 did no better than v0.14: 10 within 3 pp against 11.

### Why the 8 large sales missed

This was looked up after the score and does not change it. With the reserves the pool really had at the sale, the formula gives what all 8 paid.

- **3 misses: no virtual reserve.** These 2 pools held none of the 17.58 virtual SOL that the formula adds. It showed $0 back, and the pools paid 14% to 84% of the value. All 3 readings were below 17.58 SOL, about $1,040, which a pool with that virtual reserve cannot fall to. The formula does not use this yet.
- **5 misses: the reserve had changed.** The readings of these 3 pools were 3 to 5 minutes old. In 4 sales the pool was 1.5 to 2.6 times larger than its reading, in 1 it was 17% smaller. Trades in between are the likely reason, but purchases were not stored, so a late reading cannot be ruled out.

The same holds for every sale from a pool with a virtual reserve where SOL is the quote. When the reserve was within 15% of its reading, 399 of 399 were within 3 pp. When it was further off, 33 of 49.

## Check one yourself

The middle miss among the 59 sales with a haircut of 5% to 20%, picked by rank:

1. Open [the transaction](https://solscan.io/tx/9VRgBUzzy1YzEdgu1QUXe3aT3PXWQpHtRj5HCtTjmYCK275BdEKgt891wGCSoc975oKXUK7XB36ZQxmUjcGLHgr). Tokens worth $1,121.39 at the pool price were sold on 2026-12-18 at 15:05 UTC.
2. The snapshot three minutes earlier had a reserve of $21,455 and SOL at $55.80. So Q = 21,455 ÷ 2 + 17.58 ÷ 2 × 55.80 = 11,218.
3. The estimate is 1,121.39 × 11,218 ÷ (11,218 + 1,121.39) = **$1,019**, a 9.1% haircut.
4. The pool paid 18.08 SOL, **$1,009**. The miss is 0.94 pp. After fees the seller got $997.

`node scripts/sales-accuracy.ts` and `node scripts/pool-accuracy.ts` recompute every number on this page from [validation](../validation).

## What this does not show

- **Holders who could not sell.** Only sales that went through are in the data, and some are made by bots.
- **Other days and DEXes.** The original sales and the later check each cover one day on PumpSwap.
- **A pool that changes.** In the worst miss it had shrunk since its snapshot. With snapshots about five hours old, all 392 sales that still had a reading, from 33 pools, stayed within 3 pp, but only pools that lasted are in that count.
- **Routes through other pools.** The sale goes into the main pool only: the largest one with trades in 24 hours.
- **The future.** The estimate and the verdict describe the pool now, not its price later.
