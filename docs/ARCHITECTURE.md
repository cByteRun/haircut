# Architecture

Where each number on the screen comes from, and where the files are. Why the number can be trusted is in [Accuracy](ACCURACY.md).

## From CoinGecko to the screen

One row is one thing the reader sees, followed from the source to the test that guards it.

| The reader sees | CoinGecko API | Core: rules and math | Screen | Server and storage | Checked by |
| --- | --- | --- | --- | --- | --- |
| **Dollars back and the haircut** | `pools/multi`: reserve, price of SOL. `tokens/{mint}/pools`: the main pool now, when the snapshot lacks it | [exit-cost.ts](../shared/exit-cost.ts), [sol-price.ts](../server/universe/sol-price.ts), [methodology.ts](../shared/methodology.ts) | [TokenCase.tsx](../web/src/screens/TokenCase.tsx), [sale.tsx](../web/src/components/sale.tsx), [coin.tsx](../web/src/components/coin.tsx) | [case.ts](../server/views/case.ts), `GET /api/tokens/{mint}` | Unit: [exit-cost](../test/exit-cost.test.ts). Real sales: [sales-accuracy](../test/sales-accuracy.test.ts). Solana accounts: [pool-accuracy](../test/pool-accuracy.test.ts). Later sales: [forward-check](../test/forward-check.test.ts). The right pool: [case](../test/case.test.ts) |
| **The change in six hours** | The same pools, read again each snapshot | [liquidity.ts](../server/lifecycle/liquidity.ts) | [exit.tsx](../web/src/components/exit.tsx), [pool.tsx](../web/src/components/pool.tsx) | [snapshot.ts](../server/snapshot.ts), [storage/](../server/storage) in `data/store` | [liquidity](../test/liquidity.test.ts), [store](../test/store.test.ts) |
| **The verdict** | Trades, volume and wallets of the pool | [zombie.ts](../server/detectors/zombie.ts), [classify.ts](../server/lifecycle/classify.ts), [exit-cost.ts](../server/lifecycle/exit-cost.ts) | [exit.tsx](../web/src/components/exit.tsx) | Stored with each token in the snapshot | A second version of the rules: [invariants](../test/invariants.test.ts). Frozen real cases: [cases](../test/cases.test.ts). Established tokens: [controls](../test/controls.test.ts) |
| **The rank and the worst cases** | `trending_pools`, `new_pools`, `megafilter` | [exit-cost.ts](../server/lifecycle/exit-cost.ts) | [Cases.tsx](../web/src/screens/Cases.tsx), [Landing.tsx](../web/src/screens/Landing.tsx) | [cases.ts](../server/views/cases.ts), `GET /api/cases` | [exit-cost](../test/exit-cost.test.ts), [api](../test/api.test.ts) |
| **The transactions behind it** | `pools/{pool}/trades`, `liquidity_events`, `top_holders` | [strip.ts](../server/lifecycle/strip.ts), [traders.ts](../server/lifecycle/traders.ts) | [pool.tsx](../web/src/components/pool.tsx) | [case.ts](../server/views/case.ts) | [strip](../test/strip.test.ts), [traders](../test/traders.test.ts), [links](../test/links.test.tsx) |
| **What a wallet sells for** | `wallets/{address}/balances` | [exit-cost.ts](../shared/exit-cost.ts) for each position | [Wallet.tsx](../web/src/screens/Wallet.tsx) | [wallet.ts](../server/wallet.ts), `POST /api/wallet`, nothing stored | [wallet](../test/wallet.test.ts), [security](../test/security.test.ts) |
| **How far it was checked** | None | [methodology.ts](../shared/methodology.ts): `salesCheck`, `poolCheck`, `laterCheck` | [Method.tsx](../web/src/screens/Method.tsx), [proof.tsx](../web/src/components/proof.tsx): a dot for each sale or pool | [validation/](../validation) | The page, the documents and the scripts must give the same numbers |
| **The sentence and the card** | None | [templates.ts](../server/copy/templates.ts), [render.ts](../server/copy/render.ts) | [share.tsx](../web/src/components/share.tsx) | [card.ts](../server/media/card.ts), `…/card.png` | [copy](../test/copy.test.ts), [unfurl](../test/unfurl.test.ts) |

Search crawlers get the four main screens as finished HTML. [prerender.ts](../scripts/prerender.ts) writes them at build time from the newest snapshot, with a sitemap; titles are in [pages.ts](../web/src/lib/pages.ts), and [prerender](../test/prerender.test.ts) checks them. Any other address gets an empty page marked `noindex`.

A current PumpSwap Token Case on Analyst can request the same pool again after 15 minutes. [case.ts](../server/views/case.ts) checks the mint, pool, DEX and SOL quote. The estimate uses the response time, with a five-minute cache. The signals keep their snapshot time. A failed refresh leaves the dated snapshot in place. A pinned case keeps its original estimate. [Wallet Exposure](../server/wallet.ts) dates balances and each pool separately.

[forward-v016.ts](../scripts/forward-v016.ts) records the plan and minimal evidence under `validation/forward-v016/`. The local SQLite journal under `data/forward-v016/` reserves attempts before dispatch. If the collector stops, resume the same plan with `node --env-file=.env scripts/forward-v016.ts --run --dir validation/forward-v016 --work data/forward-v016` on the original host. It requires the recorded runtime, file hashes and journal. Expired slots remain gaps. [score-v016.ts](../scripts/score-v016.ts) compares both formulas on the same inputs. [forward-check.ts](../scripts/forward-check.ts) still replays the original v0.15 result.

Every CoinGecko call goes through [coingecko.ts](../server/coingecko.ts), which holds the key, the pace and the cache. The browser talks to `/api` only.

## File map

| Folder | What is there | Open first |
| --- | --- | --- |
| [shared/](../shared) | The formula, every parameter and the shapes used by server and browser | [exit-cost.ts](../shared/exit-cost.ts), [methodology.ts](../shared/methodology.ts) |
| [server/](../server) | The CoinGecko client, collection, routes, security and Wallet Exposure | [app.ts](../server/app.ts), [coingecko.ts](../server/coingecko.ts), [snapshot.ts](../server/snapshot.ts) |
| [server/universe/](../server/universe) | Reads pools, picks the main one, finds the price of SOL | [pools.ts](../server/universe/pools.ts) |
| [server/lifecycle/](../server/lifecycle), [server/detectors/](../server/detectors) | Verdict, rank, states and their signals. Pure functions, no network | [exit-cost.ts](../server/lifecycle/exit-cost.ts), [classify.ts](../server/lifecycle/classify.ts) |
| [server/storage/](../server/storage) | Snapshots as compressed JSON files, instead of a database | [format.ts](../server/storage/format.ts) |
| [server/views/](../server/views) | Puts together the answer for each screen | [case.ts](../server/views/case.ts), [cases.ts](../server/views/cases.ts) |
| [server/copy/](../server/copy), [server/media/](../server/media) | All wording of findings, PNG cards and share pages | [templates.ts](../server/copy/templates.ts) |
| [web/src/screens/](../web/src/screens) | One file per screen | [TokenCase.tsx](../web/src/screens/TokenCase.tsx) |
| [web/src/components/](../web/src/components), [web/src/components/ui/](../web/src/components/ui) | The cut coin, the sale and its proof, charts, header, search, base controls | [sale.tsx](../web/src/components/sale.tsx), [shell.tsx](../web/src/components/shell.tsx) |
| [web/src/lib/](../web/src/lib), [web/src/styles/](../web/src/styles) | Requests, formats, theme, colors and type. [main.tsx](../web/src/main.tsx) holds the routes | [api.ts](../web/src/lib/api.ts), [globals.css](../web/src/styles/globals.css) |
| [api/](../api) | Entry point on Vercel | [index.ts](../api/index.ts) |
| [scripts/](../scripts) | Collect once, check the accuracy, replay cases, audit the store and the screens | [sales-accuracy.ts](../scripts/sales-accuracy.ts), [pool-accuracy.ts](../scripts/pool-accuracy.ts), [forward-check.ts](../scripts/forward-check.ts) |
| [validation/](../validation) | The evidence: executed sales, pools read on chain, the [plan](../validation/forward/plan.json), [sales](../validation/forward/sales.json) and [result](../validation/forward/result.json) of the later check, frozen cases, controls | [compared.csv](../validation/sales/compared.csv) |
| [test/](../test) | Unit, API, security and document tests, and the published numbers rebuilt from their data | [docs.test.ts](../test/docs.test.ts) |
| [.github/workflows/](../.github/workflows) | Takes a snapshot at most once in 300 minutes and deploys it | [snapshot.yml](../.github/workflows/snapshot.yml) |
