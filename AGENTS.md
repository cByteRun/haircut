# Haircut repository instructions

**Haircut shows what a Solana token really sells for.** The question is: *can you sell it before the liquidity is gone?* [Concept](docs/CONCEPT.md) owns the question, the users and the scope. Before adding anything, ask whether it helps a holder see what a sale returns. If not, leave it out.

## Scope

- Three tabs, Explore Cases, Token Case and Wallet Exposure, one landing page that explains the problem, and one method page. No sidebar, feed or screener. Research belongs in Token Pulse.
- Every screen answers in dollars for a stated sale, with the haircut in percent.
- Label every sale figure as an estimate. Name the real number of pools in a baseline. Show unavailable when an input is missing, never zero or a guess.
- Do not predict, advise, or infer wallet roles, intent or manipulation.
- Wallet Exposure is read-only. The address travels in a POST body and is never logged, stored, returned or put in a URL.
- Real CoinGecko data only. Every CoinGecko call goes through `server/coingecko.ts`.

## Development

Node.js 24 and pnpm 11.25.0. `pnpm install --frozen-lockfile`, then `pnpm dev`. Before finishing, run `pnpm typecheck`, `pnpm test` and `pnpm build`, and look at the changed screen at 390 and 1440 px. Keep credentials in `.env`. Keep `data/` out of Git.

**Local database.** `data/pglite` allows one process. Never open it from a script while the server runs, and never delete the lock of a live process. Stop the server, copy the directory and pass `PGLITE_DIR=<copy>`.

## Keeping documents true

| Document | Owns | Update when |
| --- | --- | --- |
| [README](README.md) | Problem, route, setup, integrations | A screen or a command changes |
| [Concept](docs/CONCEPT.md) | Question, users, scope | The scope changes |
| [Brand](docs/BRAND.md) | Logo, color, type, cut bar | A token or an asset changes |
| [Methodology](docs/METHODOLOGY.md) | Formula, verdicts, states, parameters | A rule or a value in `shared/methodology.ts` changes; raise the version when results move |
| [Math spec](docs/MATH_SPEC.md) | Each result with its code and test | A calculation changes |
| [Generated text](docs/GENERATED_TEXT.md) | Template families | A code or context is added in `server/copy/templates.ts` |
| [Sharing](docs/SHARING.md) | Export catalog | A card or draft changes |
| [Validation](docs/VALIDATION.md) | What was checked and what was not | A check runs or a result changes |
| [Architecture](docs/ARCHITECTURE.md) | Data flow, files, API, security, storage | A route, table or limit changes |
| [Changelog](CHANGELOG.md) | What changed for the reader | In the same change as the work |

Write in English, in plain words. Describe what the code does now. `pnpm test` checks parameters, template codes, math spec links and documentation links. Keep the README headings `How CoinGecko API is used` and `How Solana is used`.
