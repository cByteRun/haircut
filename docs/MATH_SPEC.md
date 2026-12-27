# Haircut math spec

Every number a reader sees, from its CoinGecko field to its screen. One row per result: the input, the rule, the screen that shows it and the test that pins it. Exact cutoffs are in the [methodology parameters](METHODOLOGY.md#parameters).

R is the main pool's `reserve_in_usd`, Q = R ÷ 2 its quote side, S the dollars sold.

## Exit

| Result | Input and rule | Where it shows | Code | Test |
| --- | --- | --- | --- | --- |
| <a id="exit-01"></a> **EXIT-01 · Sale return.** What S dollars of a token pay | S × Q ÷ (Q + S). Exact before fees on constant-product pools, rough elsewhere, unavailable on a launch curve or without R | Token Case → the dollars and the sale-size control; every case card; PNG | [exit-cost.ts](../shared/exit-cost.ts) | [exit-cost.test.ts](../test/exit-cost.test.ts) |
| <a id="exit-02"></a> **EXIT-02 · Baseline rank.** How the return compares | Return against constant-product pools of the same snapshot whose state is Golden, Alive or Reviving. Pools join by state, never by return | Token Case → "return more" line and strip; case cards | [exit-cost.ts](../server/lifecycle/exit-cost.ts) | [exit-cost.test.ts](../test/exit-cost.test.ts) |
| <a id="exit-03"></a> **EXIT-03 · Study.** Active against dead pools | Median return of a $1,000 sale in each group, and the count returning less than half | Explore Cases → study | [exit-cost.ts](../server/lifecycle/exit-cost.ts) | [exit-cost.test.ts](../test/exit-cost.test.ts) |
| <a id="exit-04"></a> **EXIT-04 · Ready cases.** The sharpest falls | Draining or Dead tokens ordered by the fall of EXIT-01 over the LIQ-01 window | Explore Cases → headline case and case list | [cases.ts](../server/views/cases.ts) | [exit-cost.test.ts](../test/exit-cost.test.ts) |
| <a id="exit-05"></a> **EXIT-05 · Haircut.** The part that does not come back | 1 − EXIT-01 ÷ S. Unavailable when EXIT-01 is | Every case, the calculator, the wallet total, PNG and X draft | [exit-cost.ts](../shared/exit-cost.ts) | [exit-cost.test.ts](../test/exit-cost.test.ts) |
| <a id="verdict-01"></a> **VERDICT-01 · Verdict.** Healthy, Draining or Dead | First matching rule over the state, LIQ-01, LIQ-02 and S ÷ R | Every screen and PNG | [exit-cost.ts](../server/lifecycle/exit-cost.ts) | [exit-cost.test.ts](../test/exit-cost.test.ts) |
| <a id="wallet-01"></a> **WALLET-01 · Wallet exposure.** What the positions pay | EXIT-01 per holding with S = its CoinGecko USD value; totals over positions with an estimate | Wallet Exposure → totals and rows | [wallet.ts](../server/wallet.ts) | [wallet.test.ts](../test/wallet.test.ts) |

## Pool

| Result | Input and rule | Where it shows | Code | Test |
| --- | --- | --- | --- | --- |
| <a id="pool-01"></a> **POOL-01 · Main pool.** The pool that stands for the token | Largest pool with trades in 24h and at least 5% of the largest reserve, else the largest reserve | Token Case → pool link and DEX; every result above | [pools.ts](../server/universe/pools.ts) | [pools.test.ts](../test/pools.test.ts) |
| <a id="liq-01"></a> **LIQ-01 · Reserve change.** Did dollars leave the pool? | R now ÷ R of the same pool about 6h earlier − 1. Unknown when the pool changed or a reading is missing | Token Case → reserve chart and text; the earlier return in EXIT-01; PNG | [liquidity.ts](../server/lifecycle/liquidity.ts) | [liquidity.test.ts](../test/liquidity.test.ts) |
| <a id="liq-02"></a> **LIQ-02 · Liquidity removed.** Was it withdrawn, or did the price move? | On constant-product pools, the change minus the part √(price now ÷ price then) − 1 explains | Token Case → verdict reason and reserve text | [liquidity.ts](../server/lifecycle/liquidity.ts) | [liquidity.test.ts](../test/liquidity.test.ts) |

## Trading

| Result | Input and rule | Where it shows | Code | Test |
| --- | --- | --- | --- | --- |
| <a id="trade-01"></a> **TRADE-01 · Wallet map.** Who made the volume | Wallets of the 24h trade window grouped by what they bought, sold and kept | Token Case → wallet map; PNG | [strip.ts](../server/lifecycle/strip.ts) | [strip.test.ts](../test/strip.test.ts) |
| <a id="trade-02"></a> **TRADE-02 · Top wallets.** The busiest wallets and their net | USD bought and sold per wallet in the window, matched to CoinGecko's top ten holders | Token Case → top wallets | [traders.ts](../server/lifecycle/traders.ts) | [traders.test.ts](../test/traders.test.ts) |
| <a id="trade-03"></a> **TRADE-03 · Transactions.** What can be opened onchain | Largest trades and liquidity events with `tx_hash` | Token Case → transactions, with Solscan links | [case.ts](../server/views/case.ts) | [links.test.tsx](../test/links.test.tsx) |

## State under the verdict

| Result | Input and rule | Where it shows | Code | Test |
| --- | --- | --- | --- | --- |
| <a id="state-01"></a> **STATE-01 · Zombie signals.** Is the trading a narrow circle? | Five signals over 24h counts, wallets, volume and R; a signal without its input is unavailable, not failed | Token Case → signals behind the state | [zombie.ts](../server/detectors/zombie.ts) | [methodology.test.ts](../test/methodology.test.ts) |
| <a id="state-02"></a> **STATE-02 · Lifecycle state.** Seven states in a fixed order | Dormant, Unknown, Zombie, Reviving, Declining, Golden, Alive over STATE-01, volume rates and the 24h reserve high | Token Case → state and state history; input of VERDICT-01 | [classify.ts](../server/lifecycle/classify.ts) | [invariants.test.ts](../test/invariants.test.ts) |
| <a id="gold-01"></a> **GOLD-01 · Golden.** A stronger Alive | Six checks on 6h trades and holders, confirmed at the next snapshot | Token Case → state; read as Healthy | [golden-read.ts](../server/golden-read.ts) | [golden.test.ts](../test/golden.test.ts) |

## Proof

| Result | Input and rule | Where it shows | Code | Test |
| --- | --- | --- | --- | --- |
| <a id="val-02"></a> **VAL-02 · Controls.** Does the rule stay quiet on healthy markets? | EXIT-01 on eight deep Solana markets recorded from CoinGecko | Explore Cases → control coins | [controls.ts](../server/controls.ts) | [controls.test.ts](../test/controls.test.ts) |

## Keeping this spec current

Add or change a row in the same commit as the calculation. A row needs a unique ID, its inputs with units, the rule with what happens when an input is missing, the exact place on screen, the code and a test. `pnpm test` fails when a row has no code or test file.
