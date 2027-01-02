<div align="center">
  <img src="web/public/assets/haircut-mark.svg" width="84" height="84" alt="Haircut logo: a coin with a slice cut off">
  <h1>Haircut</h1>
  <p><strong>Can you sell it before the liquidity is gone?</strong></p>
  <p>Before you sell a Solana token, see how many dollars really come back.</p>
  <p><a href="https://haircut-phi.vercel.app">Open the app</a> · <a href="docs/ACCURACY.md">Accuracy</a> · <a href="docs/ARCHITECTURE.md">Architecture</a> · <a href="https://www.coingecko.com/en/api">Powered by CoinGecko API</a></p>
</div>

![Landing page after a guess: the coin is cut, a $1,000 sale of ELON returns an estimated $467, a 53% haircut](docs/screenshots/landing.png)

The price on a chart holds only for a tiny sale. A real one moves its own pool, and the part that does not come back is the **haircut**. Haircut estimates it before you sell, from the pool reserve that CoinGecko reports.

**The hypothesis:** that estimate is close enough to rely on. The product shows the number, and the repository shows how far it holds.

## Why you can trust the number

| Check | Result |
| --- | --- |
| **Real sales** | In 1,451 of 1,456 executed PumpSwap sales the estimate was within 3 percentage points of what the pool paid, before fees |
| **Large haircuts** | In 166 of 179 trading PumpSwap pools with a haircut of 20% or more, the reserves on Solana give the same answer within 3 points |
| **Later sales** | **v0.15 had too few sales.** For estimated haircuts of 20% or more, [10 of 18 sales across 13 pools](docs/ACCURACY.md#sales-made-later) were within 3 points. The [plan](validation/forward/plan.json) required at least 30 sales. [Why 8 missed](docs/ACCURACY.md#why-the-8-large-sales-missed) |

**Where it is weak.** Of the 1,457 sales with a recent reading, v0.16 issued 1,456 estimates across 59 pools. Just one estimate showed a haircut of at least 20%, and it missed. The original sales cover one day on PumpSwap. A small, busy pool can change within minutes of its reading. A pool without trades for a day can have an outdated reserve. The seller also pays a fee, 1.0% of the payout at the median.

**What changed in v0.16.** When the estimated PumpSwap balance is zero or negative, Haircut shows unavailable. On the same 18 later sales, that removes three false $0 estimates. The same 10 sales were within 3 points. [See the limits of this replay](docs/ACCURACY.md#sales-made-later).

Check it yourself: [every sale with its transaction](validation/sales/compared.csv), or [one sale worked out by hand](docs/ACCURACY.md#check-one-yourself).

## See it in two minutes

| Open | Your question | What you see |
| --- | --- | --- |
| **Explore Cases** | How bad can it get? | Real tokens where the same $1,000 sale lost the most in six hours |
| **Token Case** | What if I sell this one? | $1,000 of DOOM returned $867, a 13% haircut. Move **You sell** to $5,000: $2,835, a 43% haircut. A dot chart shows the real sales behind the estimate. The transactions are linked below |
| **Wallet Exposure** | What is my wallet worth in cash? | Press **Try an example wallet**: dollars back for each position |
| **How it works** | Why believe it? | The formula and its three checks, with their misses |

Tokens change with every snapshot, so each figure carries its time. When an input is missing, the screen says unavailable instead of guessing. Nothing here predicts a price.

| Explore Cases | Token Case | Wallet Exposure |
| --- | --- | --- |
| ![Explore Cases: a $1,000 sale of ELON returns $467, a 53% haircut](docs/screenshots/explore-cases.png) | ![Token Case for DOOM: selling $1,000 returns $867, drawn as a coin with a 13% slice cut off, and a slider for the size of the sale](docs/screenshots/token-case.png) | ![Wallet Exposure: what a whole wallet would return, and each position as a coin cut to its haircut](docs/screenshots/wallet-exposure.png) |

## How CoinGecko API is used

CoinGecko supplies every market number in the product. `{solana}` is `/onchain/networks/solana`.

| Endpoint | What it gives the reader |
| --- | --- |
| `{solana}/pools/multi/{pools}` | **The reserve, which decides the haircut**, read again each snapshot, so a drain is visible |
| `{solana}/pools/{pool}` | A current PumpSwap case can refresh an older reserve. The estimate shows its own time |
| `{solana}/tokens/{mint}/pools` | The main pool of a token now, when the newest snapshot does not hold it or follows a pool under $1,000 |
| `{solana}/trending_pools`, `new_pools`, `/onchain/pools/megafilter` | The tokens each snapshot covers |
| `{solana}/pools/{pool}/trades`, `/liquidity_events` | The transactions behind a case |
| `/onchain/wallets/{address}/balances` | The positions Wallet Exposure sells |

Token pages, holders and images come from CoinGecko too. [From CoinGecko to the screen](docs/ARCHITECTURE.md#from-coingecko-to-the-screen) follows each number through the code.

## How Solana is used

- **Proof.** The estimate is checked against executed PumpSwap sales and against the reserves in pool accounts on Solana.
- **Pools.** The formula follows the pool type, and on PumpSwap it approximates the program's [virtual reserve](docs/ACCURACY.md#the-virtual-reserve).
- **Transactions.** Every trade behind a case opens on Solscan.
- **Wallets.** Phantom, Solflare and Backpack share only the public address. Nothing is signed or stored.

## Run it

Node.js 24 and pnpm 11.25.0:

```sh
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173`. The first snapshot takes a few minutes, and cases need a second one about six hours later.

| Key in `.env` | What works |
| --- | --- |
| `COINGECKO_API`, Analyst | Everything |
| `COINGECKO_DEMO_API`, free | Snapshots, cases and the formula. No Wallet Exposure |
| None | The same from the slower public GeckoTerminal API |

`pnpm test` also rebuilds the published numbers from their data. Preview the [v0.16 forward protocol](docs/ACCURACY.md#independent-check-for-v016) offline with `node scripts/forward-v016.ts --dry-run --dir validation/forward-v016 --work data/forward-v016`.

## Documents

- [Accuracy](docs/ACCURACY.md): the formula, the checks and where the number fails.
- [Architecture](docs/ARCHITECTURE.md): each number from the API to its test, and the file map.
