# Haircut repository instructions

**The hypothesis:** before a sale, Haircut can tell how many dollars come back, close enough to rely on. It is the product's one feature, and [Accuracy](docs/ACCURACY.md) is its proof.

Before adding anything, say how it helps a reader **see** that number or **trust** it. If it does neither, leave it out.

## Rules that keep the number honest

- Answer in dollars for a stated sale, with the haircut in percent. Call every sale figure an estimate.
- Missing input means unavailable, never zero or a guess. Name the real number of pools in a comparison.
- Say how far a figure was checked, and publish the misses with the hits.
- Write the rules of a check before its data is seen. Do not change them after, and publish the result either way.
- Do not predict, advise, or infer wallet roles, intent or manipulation.
- Real CoinGecko data only, through `server/coingecko.ts`.
- A wallet address travels in a POST body and is never logged, stored, returned or put in a URL.

The screens are Landing, Explore Cases, Token Case, Wallet Exposure and How it works. Do not add another.

## Changing the formula or a rule

1. Change the value in `shared/methodology.ts`, where every parameter lives with its meaning, and raise the version there and in Accuracy.
2. Recompute with `node scripts/sales-accuracy.ts --write` and `node scripts/pool-accuracy.ts --write`.
3. Run `pnpm validate:replay --write` and read which frozen cases moved.
4. Update the numbers in Accuracy and the README. `pnpm test` fails when they differ from the data.

**Fixed files.** Until `validation/forward/result.json` exists, do not edit the files hashed in `validation/forward/plan.json`: a check is running on them.

## Development

Node.js 24 and pnpm 11.25.0. `pnpm install --frozen-lockfile`, then `pnpm dev`. Before finishing, run `pnpm typecheck`, `pnpm test` and `pnpm build`, and look at the changed screen at 390 and 1440 px. Keep credentials in `.env` and `data/` out of Git.

`data/store` holds the snapshots, described in [format.ts](server/storage/format.ts). Never edit its files by hand and never delete the lock of a live process. To try a change on real data, copy the directory and pass `STORE_DIR=<copy>`.

Before the release that brings v0.15 to the site, run `node --env-file-if-exists=.env scripts/sol-price.ts`: snapshots taken by the older code hold no price of SOL.

## What to commit

- **Commit** code, tests, the documents below, and evidence that a test or a published number reads from `validation/`.
- **Keep local:** research, briefs and drafts (`ТЗ/`, `research/`, `notes/`), video and renders (`video/`, `out/`), agent settings, `data/` and `.env`. A raw export stays local too; commit only the rows a check needs.
- Look at `git status` and at the size of new files before a commit. Anything over 1 MB needs a reason in the commit message.
- One commit is one topic. Do not push, merge or deploy unless asked.

## Documents

| Document | Answers | Update when |
| --- | --- | --- |
| [README](README.md) | What is it, and why believe it? | A screen, a command or a check changes |
| [Accuracy](docs/ACCURACY.md) | How is the number made, how was it checked, where does it fail? | The formula, a check or its numbers change |
| [Architecture](docs/ARCHITECTURE.md) | Where does each number come from, and in which file? | A folder, a route or the path of a number changes |
| [Design](DESIGN.md) | How does a screen show the number? | A color, a type size or a layout rule changes |

No other documents. Everything else is a comment next to the code. Findings are worded only in `server/copy/templates.ts`. Write in plain English and describe what the code does now. Keep the README headings `How CoinGecko API is used` and `How Solana is used`.
