# Haircut methodology

How a CoinGecko pool reading becomes a sale estimate, a verdict and a comparison. The [Math spec](MATH_SPEC.md) lists every shipped result with its input and screen; the [validation ledger](VALIDATION.md) records how the rules hold up.

## At a glance

| | |
| --- | --- |
| Version | `v0.14`, set in [shared/methodology.ts](../shared/methodology.ts) |
| Calibration | None. Every parameter is a judgment value |
| Labels | 0 hand labels. 11 frozen real cases replay in `pnpm test`, see [validation ledger](VALIDATION.md#frozen-cases) |
| Checked | An oracle restates the state path from this page and `pnpm test` compares it with the classifier on 6,000 boundary inputs and every frozen case |
| Claims | Estimates from a reported reserve, signal counts and observed values. No probabilities, forecasts or statements of intent |
| Predictive value | Not shown. The [forward tests](VALIDATION.md) did not support that Zombie or Declining tokens fade more often than Alive ones |

## Exit cost

Selling tokens worth **S** dollars into a balanced x·y=k pool, where **Q** is the quote side, half of the USD reserve CoinGecko reports ([exit-cost.ts](../shared/exit-cost.ts)):

```text
return      = S × Q ÷ (Q + S)
haircut     = S ÷ (Q + S)
price after = (Q ÷ (Q + S))² of the price before
```

| Pool | Reading |
| --- | --- |
| PumpSwap, Raydium AMM, Raydium CP (`liquidityPools`) | Exact before fees, given the reported reserve |
| Other DEX pools (Orca, Raydium CLMM, Meteora) | Rough: liquidity near the price can differ from the reserve. Shown with that notice and left out of every baseline and study |
| Launch curve (Pump.fun, LaunchLab and similar) | Unavailable. The curve prices from virtual reserves |
| No reserve reported | Unavailable, never zero |

**Not included:** swap fees, token transfer taxes, routes through other pools, and other traders. The reserve is the main pool's, so a token with several deep pools can return more. The sale estimate moves no state.

**Baseline.** Every token is compared with the constant-product pools of the same snapshot whose state is Golden, Alive or Reviving. A pool joins by its state, never by its return. Above `exitCost.baselinePools` pools, a sample ordered by `SHA-256(mint|snapshot time)` is taken, so anyone can draw the same one. Below `exitCost.minPools` no comparison is shown. Active states already need `minLifecycleReserve`, so a baseline pool cannot be empty: the gap between active and dead pools is partly by rule.

**Study.** The first screen sells `exitCost.saleUsd` into every constant-product pool of the newest snapshot and compares the median of active pools with the median of dead ones (Zombie or Dormant), with the count returning less than half.

**Cases.** Explore Cases lists up to `exitCost.cases` Draining or Dead tokens whose sale return fell most over the [Liquidity Flow](#liquidity-flow) window. When the newest snapshot has no reading about six hours earlier, the cases come from the last snapshot that has one and carry its date.

## Verdicts

Seven [internal states](#lifecycle-states) and the pool reading fold into one answer. The first row that matches decides.

| Verdict | Rule | Code |
| --- | --- | --- |
| Dead / Zombie | State Zombie | `VERDICT_ZOMBIE` |
| Dead / Zombie | State Dormant | `VERDICT_DORMANT` |
| Not enough data | State Unknown | `VERDICT_UNKNOWN` |
| Draining / Trap | [Liquidity removed](#liquidity-flow) from the pool | `VERDICT_LP_REMOVED` |
| Draining / Trap | Liquidity Flow Outflow | `VERDICT_OUTFLOW` |
| Draining / Trap | State Declining | `VERDICT_DECLINING` |
| Draining / Trap | `exitCost.saleUsd` above `exit.medium` of the reserve | `VERDICT_THIN` |
| Healthy | Nothing above applies | `VERDICT_HEALTHY` |

Healthy describes the pool at the snapshot. It is not a view on the price. When no earlier reading exists, the text says that draining was not checked.

## Liquidity Flow

The main-pool reserve against the same pool's reading in the stored snapshot nearest `liquidityFlow.hours` earlier, at most `liquidityFlow.toleranceHours` off ([liquidity.ts](../server/lifecycle/liquidity.ts)).

| Step | Rule | Blind spot |
| --- | --- | --- |
| Level | Change = reserve now ÷ reserve then − 1. **Inflow** at `liquidityFlow.move` or more, **Outflow** at −`liquidityFlow.move` or less, **Steady** between | A price move of the token or of SOL changes the USD reserve without anyone adding or removing liquidity |
| Price and depth | On a constant-product pool swaps alone move the reserve with √price. Price part = √(price now ÷ price then) − 1; the depth part is the rest | Concentrated-liquidity pools are not split (`COV_LIQ_NO_SPLIT`) |
| Liquidity added or removed | Depth beyond ±`liquidityFlow.lpMove` | A withdrawal and a deposit in the same window cancel out |

A changed pool, a missing reading or a zero reserve gives Unknown. It names the movement, never who caused it or why, and no state rule reads it.

## Wallets in the trade window

A Token Case reads the main pool's trades of the `tradeWindow.hours` before the reading from CoinGecko `trades/range`, at most `tradeWindow.pages` pages. A past snapshot reads the window that ended at it. If the range cannot be read for the newest snapshot, the latest trades stand in and are named a sample.

- **Wallet map** ([strip.ts](../server/lifecycle/strip.ts)). Each wallet joins one group: large entry held (bought at least `golden.entryShare` of the reserve and kept `golden.holdConviction` of it), bought and sold, bought only, sold only. A group leads when it made at least `strip.leadShare` of the volume. The map draws the `strip.mapWallets` busiest wallets.
- **Top wallets** ([traders.ts](../server/lifecycle/traders.ts)). The `traders.rows` wallets with the largest window volume, their net USD, and their rank among the ten largest holders when CoinGecko lists them now. A net within `traders.evenShare` of a wallet's own volume reads as two-way.
- **Transactions.** The largest trades and liquidity events, each with its Solscan link. Without CoinGecko liquidity events the page shows reserve changes of at least `liquidityEvent` between snapshots, and never calls one a removal.

These are counts of observed trading. A wallet address is a route, not a person, and no role, intent or profit is inferred.

## Data model

A Solana mint identifies the token. Each snapshot stores the selected pool address, metrics, state and rule reason for that mint. A transition records the earlier and current states when they differ. Compare by snapshot `as_of`; Liquidity Flow requires the same pool on both sides. See [main pool selection](MATH_SPEC.md#pool-01) and [storage](ARCHITECTURE.md#storage).

## Metrics from CoinGecko fields

Endpoint paths, TTLs and caching are described in [Architecture](ARCHITECTURE.md#coingecko-api-and-caching).

| Metric | Built from | Endpoint |
| --- | --- | --- |
| Reserve | `reserve_in_usd` of the main pool | `trending_pools`, `new_pools`, `pools/multi` |
| Volume, trades, wallets for 5m, 1h, 6h, 24h | `volume_usd`, `transactions` (buys, sells, buyers, sellers) | same |
| Hourly rate | window volume ÷ window hours. "Earlier 18h" = (24h − 6h) ÷ 18 | derived |
| Pool age | snapshot time − `pool_created_at` | same |
| Trades and wallets of the window | `tx_from_address`, `volume_in_usd`, `kind`, `tx_hash` | `pools/{pool}/trades/range`, `pools/{pool}/trades` |
| Sector | `categories` | `tokens/{mint}/info` |
| Largest holders (Analyst key) | `value`, `percentage`, `label` | `tokens/{mint}/top_holders` |
| Liquidity events (Analyst key) | amounts, prices, `kind`, `tx_hash` | `pools/{pool}/liquidity_events` |

## Zombie Detector

[Calculation map and UI evidence for STATE-01](MATH_SPEC.md#state-01).

Five signals ask one question: is the activity coming from a broad market or from a small circle of wallets? A signal fires when its value reaches its parameter. **Anomaly Score** is the number of signals that fired.

| Signal | Value | Fires at | Evidence line | Blind spot |
| --- | --- | --- | --- | --- |
| Repeating trades | 24h trades ÷ 24h wallets | ≥ `signals.repetition` | `SIG_REPETITION` | Market-making and DCA bots on healthy pools |
| Same wallets buy and sell | (buyers + sellers − wallets) ÷ wallets, 24h | ≥ `signals.cycling` | `SIG_CYCLING` | Active scalping on a genuinely popular token |
| Top-5 wallets dominate volume | top-5 sender USD ÷ sample USD | ≥ `signals.concentration` | `SIG_CONCENTRATION` | Routers and aggregators appear as one sender |
| Turnover far above liquidity | 24h volume ÷ reserve | ≥ `signals.turnover` | `SIG_TURNOVER` | The first hours of a small but real launch |
| No new participants | 6h wallets ÷ 24h wallets, when the pool has a creation time and is at least `expansionAgeHours` old, 24h wallets ≥ `expansionWallets` and 6h volume ≥ `expansionVolume` of 24h | ≥ `signals.noExpansion` | `SIG_NO_EXPANSION` | A fresh burst of demand also crowds the recent window. On a younger pool every wallet sits inside the last 6h, so the signal stays empty, and so does it without a pool creation time |

Top-5 concentration needs single trades, which a snapshot does not hold, so in the product the score tops out at 4. The frozen cases replay all five signals on their stored trade sample.

## Lifecycle states

[Calculation map and UI evidence for STATE-02](MATH_SPEC.md#state-02).

The [classifier](../server/lifecycle/classify.ts) walks this path and stops at the first state that matches. The rule that matched is stored as a code.

```mermaid
flowchart TD
  O[Observation] --> Q1{Reserve and 24h trades reported?}
  Q1 -- no --> U1[Unknown · STATE_UNKNOWN_NO_DATA]
  Q1 -- yes --> Q2{Any trade in 24h?}
  Q2 -- no --> D[Dormant · STATE_DORMANT]
  Q2 -- yes --> QR{Reserve at least minLifecycleReserve?}
  QR -- no --> UR[Unknown · STATE_UNKNOWN_THIN_RESERVE]
  QR -- yes --> Q3{At least minTrades24h?}
  Q3 -- no --> U2[Unknown · STATE_UNKNOWN_FEW_TRADES]
  Q3 -- yes --> Q4{Score at least zombieScore?}
  Q4 -- yes --> Z[Zombie · STATE_ZOMBIE]
  Q4 -- no --> Q5{Revival conditions?}
  Q5 -- yes --> R[Reviving · STATE_REVIVING]
  Q5 -- no --> Q6{Reserve reserveDrop below its 24h high?}
  Q6 -- yes --> DR[Declining · STATE_DECLINING_RESERVE]
  Q6 -- no --> Q7{Volume rate decayed now and at the previous reading?}
  Q7 -- yes --> DV[Declining · STATE_DECLINING_VOLUME]
  Q7 -- no --> Q8{Was Declining and still below declineHoldRate?}
  Q8 -- yes --> DH[Declining · STATE_DECLINING_HOLD]
  Q8 -- no --> QG{Previous reading Golden setup or Golden?}
  QG -- yes --> QH{Hold read whole, large entries held, reserve within golden.reserveDrop, no signal, reserve at least golden.minReserve?}
  QH -- yes --> G[Golden · STATE_GOLDEN]
  QH -- no --> GL[Alive · STATE_ALIVE_GOLDEN_LOST]
  QG -- no --> Q9{Fresh setup read and all six Golden checks pass?}
  Q9 -- yes --> GS[Alive · STATE_ALIVE_GOLDEN_SETUP]
  Q9 -- no --> A[Alive · STATE_ALIVE]
```

| State | Exact condition |
| --- | --- |
| Unknown, thin reserve | At least one trade in the rolling 24h window and current main-pool reserve below `minLifecycleReserve`. Trade counts can include activity from before the pool emptied |
| Reviving | Previous state Dormant or Declining, or, without a previous state, an earlier 18h with no volume and pool age ≥ `revivalAgeHours` (a rising rate alone does not show the pool was weak). 6h hourly rate ≥ `revivalRate` × earlier-18h rate, or volume in the last 6h after an earlier 18h with none (a return from silence, where no ratio exists), 6h wallets ≥ `revivalWallets` of 24h wallets, and age ≥ `revivalAgeHours`. A Dormant pool that trades again has all its 24h volume inside the last 6h, so without the silence clause it could never be Reviving. The reason then names the 6h volume and the silent 18h, never a ratio |
| Declining, reserve | Reserve ÷ highest stored reserve over the last `reserveWindowHours` (previous reading included) − 1 ≤ −`reserveDrop` |
| Declining, volume | Age ≥ `declineAgeHours`, 6h hourly rate ≤ `declineRate` × 24h hourly rate, and either the previous state was Declining or the previous observation met the same rate condition |
| Declining, no 6h volume | Same rules. A 6h window without volume is written as no volume with the trades and wallets that fell earlier in the 24h window, not as a −100% rate |
| Golden setup | Every rule above failed, the previous reading was neither a Golden setup nor Golden, a setup read of this snapshot exists (read within the last minute of classification) and all six [Golden checks](#golden-setup-and-confirmation) pass. The token reads Alive with code `STATE_ALIVE_GOLDEN_SETUP`: a setup is not yet Golden (since v0.14) |
| Golden | Every rule above failed, the previous reading was a Golden setup or Golden, and at this snapshot: a whole hold read of the trades since the previous read, at least `golden.minEntries` of the setup's large entries still keep `golden.holdConviction` of their buys, the reserve fell no more than `golden.reserveDrop` since the previous reading, score ≤ `golden.maxSignals` and reserve ≥ `golden.minReserve` (since v0.14) |
| Golden lost | Previous reading a Golden setup or Golden and any Golden condition above fails. Reads Alive with `STATE_ALIVE_GOLDEN_LOST`; the reason names each failed condition (`GFAIL_*`). A new setup needs all six checks again |
| Declining, hold | Previous state Declining, age ≥ `declineAgeHours` and 6h hourly rate ≤ `declineHoldRate` × 24h hourly rate. Entering takes a 50% slowdown seen twice; leaving takes a recovery to within 25% of the average, so a rate near the cutoff does not flip the state each snapshot |

**Golden** is a stronger Alive: it takes a setup and a confirmation at the next snapshot, see [Golden setup and confirmation](#golden-setup-and-confirmation). A reader sees it as Healthy.

## Wallet Exposure

What a wallet's tokens return if each position is sold into its own main pool ([wallet.ts](../server/wallet.ts)).

1. **Holdings.** CoinGecko `onchain/wallets/{address}/balances`, up to `wallet.holdingsRead` Solana holdings by USD value. The address arrives in a POST body and is never logged, stored or returned. Balances are cached for 10 minutes under a SHA-256 of the address.
2. **Left out.** SOL and stablecoins (`walletBase`), and tokens with less than `wallet.minReserve` in all pools, because a few dollars can set their price. Both are counted in the notes.
3. **Checked.** The `wallet.tokensMax` largest remaining tokens. One in the latest snapshot keeps its stored reading; any other is read live and classified without history.
4. **Priced.** [Exit cost](#exit-cost) with S = the position's value, against the reserve now and at the earlier reading. Positions are ordered by the dollars left in the pool.
5. **Totals.** Only positions with an estimate are summed. Launch curves and unread pools are listed apart.

Each position is sold on its own. Staked, lent and LP positions are not in the wallet's balances.

## When data is missing

An absent value stays absent: it is not read as zero, a rule that needs it does not fire, and a sentence that needs it is not written.

| Situation | Result | Text code |
| --- | --- | --- |
| No reserve or 24h trade count | Unknown | `STATE_UNKNOWN_NO_DATA` |
| Reserve below `minLifecycleReserve` with trades in 24h | Unknown | `STATE_UNKNOWN_THIN_RESERVE` |
| 1 to `minTrades24h` − 1 trades | Unknown | `STATE_UNKNOWN_FEW_TRADES` |
| A signal input absent | That signal stays empty | `COV_NO_TRADE_COUNTS`, `COV_NO_BUYERS_SELLERS`, `COV_NO_RESERVE`, `COV_FEW_WALLETS` |
| Pool younger than `expansionAgeHours` | No new participants stays empty | `COV_YOUNG_POOL` |
| No pool creation time | No new participants stays empty. Reviving and Declining by volume need an age, so they do not fire | `COV_NO_POOL_AGE` |
| No single trades in a snapshot | Concentration empty, score ≤ 4 | `COV_NEEDS_TRADE_SAMPLE` |
| Launch curve, or no reserve | No sale estimate, shown as unavailable | `EXIT_CASE_CURVE`, `EXIT_CASE_NONE`, `EXIT_LIMIT_NONE` |
| No reading of the same pool about 6h earlier | No earlier return; draining not checked | `LIQ_UNKNOWN`, `VERDICT_HEALTHY_NO_FLOW` |
| Fewer than `exitCost.minPools` baseline pools | No comparison, no study | None |
| Wallet holding outside the snapshot | Read live: the first-observation rules apply | None |
| Wallet holding with a thin pool or no pool | Left out of the totals and counted in the notes | `WALLET_THIN`, `WALLET_UNREAD` |
| First observation of a token | Reviving needs an earlier 18h without volume. The reserve rule and volume Declining cannot fire: both need a previous reading | Reason omits the previous state |
| Keyless mode | No holder ranks or liquidity events; Wallet Exposure is unavailable | `EVID_RESERVE_*` for reserve changes, never named a removal |
| No Analyst key, or a Golden read stopped at the page limit | No Golden setup: the flow, two-way and entry checks are not read and never pass. A Golden token whose hold read is incomplete reads Alive | `STATE_ALIVE_GOLDEN_LOST`, `GFAIL_READ` |

## Exit Capacity

Position ÷ main pool reserve: High up to `exit.high`, Medium up to `exit.medium`, Low above. The [controls](VALIDATION.md#controls) use the `positionProbeUsd` reference position with it, and the [verdict](#verdicts) uses the Medium limit to call a pool a trap.

## Text generation

Every analytical sentence comes from a template with typed slots, see the [text contract](GENERATED_TEXT.md).

## Golden setup and confirmation

[Calculation map and UI evidence for TRADE-03](MATH_SPEC.md#trade-03).

Golden asks one question: did a clean, broad entry by large wallets into a deep pool survive the next snapshot? It takes two snapshots ([flow.ts](../server/lifecycle/flow.ts), reads in [golden-read.ts](../server/golden-read.ts)). Both reads need an Analyst key; in keyless mode no token can be Golden.

**Candidates.** Only a token that would read Alive, with score ≤ `golden.maxSignals`, reserve ≥ `golden.minReserve` and at least `minTrades24h` trades, is read. Up to `golden.candidates` of them per snapshot, largest 24h volume first, are read at most every `golden.setupEveryMinutes`: the main pool's last `golden.flowHours` of trades from CoinGecko `trades/range` (at most `golden.pages` pages of 100) and the holder count from `holders_chart`. Between reads the previous setup evidence is shown but cannot make a new setup.

**Groups.** Wallets are grouped by what they did in the window, never by a role. A wallet that both bought and sold is **two-way**: it is counted and left out of the flow sums. A wallet that bought at least `golden.entryShare` of the reserve is a **large entry**. CoinGecko `top_traders` answered 404 for this key on 2026-12-14, so the groups come from the trades read.

| Check | Met when | Missing input |
| --- | --- | --- |
| No Zombie signal | score ≤ `golden.maxSignals` | Signals without a value do not fire |
| Reserve | Main pool reserve ≥ `golden.minReserve`, so a `positionProbeUsd` position is about 3% of it | No reserve: not met |
| Clean flow | In both the last hour and the last `golden.flowHours`, USD bought by one-way buyers ≥ (1 + `golden.flowEdge`) × USD sold by one-way sellers | No read, a read stopped at the page limit, or no one-way volume: not read |
| Two-way share | Two-way wallets < `golden.maxTwoWay` of the window's wallets | Same |
| Large entries | At least `golden.minEntries` large entries keep `golden.holdConviction` of their buys: sold at most 15% of what they bought | Same |
| Holder growth | Holder count up at least `golden.holderGrowth` against the newest reading at least `golden.holderHours` old | No holder series: not read |

**Setup** (`STATE_ALIVE_GOLDEN_SETUP`, state Alive): all six checks pass on a fresh setup read of this snapshot. A check that was not read never passes.

**Confirmation** (`STATE_GOLDEN`): at the next snapshot the trades since the setup read are read again for the same large entries. The token reads Golden when the read is whole, at least `golden.minEntries` entries still keep `golden.holdConviction` of their buys across both reads, the reserve fell no more than `golden.reserveDrop` since the previous reading, and the score and reserve checks still pass. The same test repeats at each later snapshot, so Golden lasts while the entries hold. Otherwise the token reads Alive with `STATE_ALIVE_GOLDEN_LOST` and the failed conditions (`GFAIL_SIGNALS`, `GFAIL_EXIT`, `GFAIL_READ`, `GFAIL_ENTRIES`, `GFAIL_RESERVE`).

Blind spots. A wallet address is a route, not a person: one trader can split an entry across wallets, and an aggregator can make many traders look like one two-way wallet. A busy pool hits the page limit, and an incomplete read is not read rather than failed. The holder count is CoinGecko's and updates about every 15 minutes. The cutoffs are judgment values, not calibrated.

## Parameters

The table keeps analytical cutoffs and sample gates. [shared/methodology.ts](../shared/methodology.ts) also defines fetch budgets, chart sizes and display limits. For changes that move results, record validation figures before and after, raise the version and update [Version history](#version-history).

| Component | Key | Value | Reason | Calibrated |
| --- | --- | --- | --- | --- |
| Classification floor | `minTrades24h` | 10 | Ratios on fewer trades swing too much | No |
| Classification floor | `minLifecycleReserve` | $1,000 | An almost empty main pool can retain trades from before the reserve fell in its rolling window | No |
| Zombie | `zombieScore` of `signalCount` | 3 of 5 | A single noisy signal cannot flag a pool | No |
| Zombie | `signals.repetition` | 6 trades per wallet | Several round trips per wallet a day exceed retail behavior | No |
| Zombie | `signals.cycling` | 50% | Half the wallets on both sides | No |
| Zombie | `signals.concentration` | 70% | Five wallets carry most of the sample | No |
| Zombie | `signals.turnover` | 10× | The reserve turns over ten times a day | No |
| Zombie | `signals.noExpansion` | 70% | The day's wallets are mostly the recent ones | No |
| Zombie | `expansionWallets`, `expansionVolume` | 5 wallets, 25% | Enough wallets and recent volume to compare windows | No |
| Zombie | `expansionAgeHours` | 24h | The 6h and 24h windows only differ once the pool has lived a full day | By definition |
| Reviving | `revivalRate` | 2× | Hourly rate doubles | No |
| Reviving | `revivalWallets`, `revivalAgeHours` | 40%, 24h | Recent wallets are a real share. A launch day is not a revival | No |
| Declining | `reserveDrop`, `reserveWindowHours` | 30%, 24h | Liquidity withdrawn from its level of the last day; measured against the 24h high so the state lasts as long as the drop (v0.11) | No |
| Declining | `declineRate`, `declineAgeHours` | 0.5×, 12h | Recent rate halves, in two consecutive readings. Young pools fade from their launch peak | No |
| Declining | `declineHoldRate` | 0.75× | Stay Declining until the 6h rate is back within 25% of the 24h average | Checked on 2.2h persistence |
| Exit cost | `exitCost.saleUsd` | $1,000 | A retail position; the same size as `positionProbeUsd` | No |
| Exit cost | `exitCost.baselinePools`, `exitCost.minPools` | 100, 20 pools | A hundred pools give a stable median; under twenty a rank says little | No |
| Exit Capacity | `exit.high`, `exit.medium` | 10%, 35% | Share of reserve a position may take | No |
| Exit Capacity | `positionProbeUsd` | $1,000 | A small retail position, sized against the reserve in the controls | No |
| Token Case | `liquidityEvent` | 10% | Smaller reserve moves are price noise | No |
| Liquidity Flow | `liquidityFlow.hours`, `liquidityFlow.toleranceHours` | 6h, 1h | A window long enough for a pool to fill or drain and short enough to say where liquidity is moving now; snapshots come every 15 minutes | No |
| Liquidity Flow | `liquidityFlow.move` | 10% | The same size as `liquidityEvent`, so a flow and a reserve event agree | No |
| Liquidity Flow | `liquidityFlow.lpMove` | 5% | Price-adjusted depth of 90% of classified constant-product and other pools moved less than 5% either way over 6h on 2026-12-14 (84 pools read twice) | No |
| Liquidity Flow | `liquidityPools` | PumpSwap, Raydium AMM, Raydium CP | CoinGecko DEX ids of constant-product pools, where the reserve splits into price and depth | No |
| Top wallets | `traders.rows`, `traders.evenShare` | 8 wallets, 5% | Eight rows fit the card and cover most window volume in a thin pool; a net within 5% of the wallet's own volume is turnover, not a position change. Text and display only | No |
| Trade window | `tradeWindow.hours`, `tradeWindow.pages` | 24h, 10 pages | 24h matches the other windows; ten pages bound the CoinGecko calls of one case | No |
| Wallet map | `strip.leadShare`, `strip.mapWallets` | 50% of window volume, 150 wallets | A group that made half the volume leads; 150 points stay legible | No |
| Golden | `golden.maxSignals` | 0 signals | Golden means no Zombie signal at all; one signal is still Clean | No |
| Golden | `golden.minReserve` | $30,000 | A $1,000 position is about 3% of the reserve, well inside Exit High | No |
| Golden | `golden.flowHours`, `golden.flowEdge` | 6h, 20% | One-way buying beats one-way selling by a fifth in the last hour and the last six, so neither a single burst nor an old trend passes alone | No |
| Golden | `golden.maxTwoWay` | 30% | Below a third of the wallets trading both ways, the flow is not mostly turnover | No |
| Golden | `golden.entryShare`, `golden.minEntries`, `golden.holdConviction` | 1.5% of the reserve, 2 wallets, 85% | A buy of 1.5% of a $30,000 reserve is $450, several retail positions; two wallets rule out one buyer alone; keeping 85% allows a small trim | No |
| Golden | `golden.holderGrowth`, `golden.holderHours` | 3%, 6h | Holders grow beside the flow over the same six hours, so the buying spreads to new wallets | No |
| Golden | `golden.reserveDrop` | 5% | A smaller reserve change between snapshots is price noise; a larger one at confirmation undoes the depth check | No |
| Main pool | `mainPoolActiveShare` | 5% of the largest reserve | An active pool smaller than this is dust, not the token's market | Checked on 2 wallets |
| Wallet Exposure | `wallet.holdingsRead` | 100 | One CoinGecko page of holdings, largest first | No |
| Wallet Exposure | `wallet.tokensMax` | 20 | Live reads stay within one request's time | No |
| Wallet Exposure | `wallet.minReserve` | $1,000 total reserve | Below it a price can be set by a few dollars | No |
| Wallet Exposure | `walletBase` | Native SOL, wrapped SOL, USDC, USDT | Base and settlement assets have no exit to estimate | By definition |

### Collection and display limits

| Component | Key | Value |
| --- | --- | --- |
| Explore Cases | `exitCost.cases` | 5 |
| Stored history | `history.days`, `history.hostedRows`, `history.hostedHotHours` | 35 days, 350,000 token states, 72h minimum hot window under optional hosted daily retention |
| Golden holder growth | `holders.days`, `holders.cacheMinutes` | 7 days, 60 minutes |
| Golden reads | `golden.pages`, `golden.candidates`, `golden.setupEveryMinutes` | 20 pages, 40 tokens, 60 minutes |

With [hosted daily retention](ARCHITECTURE.md#storage), dates wholly outside the 72h hot window retain the latest stored snapshot of each UTC day. Historical comparisons and past cases use the remaining observations at their original timestamps. A previous state for a rarely sampled mint can be older or unavailable after pruning. The comparison windows and classification formulas keep their existing thresholds.

## Version history

Versions up to v0.14 were written in [Token Pulse](https://github.com/cByteRun/coingecko-long-tail-analytics/blob/main/docs/METHODOLOGY.md#version-history), which keeps their full history.

| Date | Version | What changed | Validation |
| --- | --- | --- | --- |
| 2026-12-15 | v0.14 | The rules Haircut starts from | Eleven frozen cases and eight controls, see [Validation](VALIDATION.md) |
