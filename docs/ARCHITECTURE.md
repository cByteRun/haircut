# Haircut architecture

One Hono server collects Solana pool observations from CoinGecko, stores them as snapshots and answers three screens. [Concept](CONCEPT.md) · [Methodology](METHODOLOGY.md) · [Run it](../README.md#run-it)

## Stack

| Layer | Implementation | Purpose |
| --- | --- | --- |
| Runtime | Node.js 24, strict TypeScript and Hono | Shared types across the API and browser. Local Node runs server TypeScript directly. Vercel calls the same Hono app |
| CoinGecko | Official `@coingecko/coingecko-typescript` SDK and public GeckoTerminal HTTP API | Analyst access when configured, with a keyless public fallback |
| Storage | Drizzle and Postgres via Neon or embedded PGlite | Durable observations and transitions with shared SQL migrations |
| Client | React, React Router, Vite and TanStack Query | Five routes, query state and dev API proxy |
| UI | Tailwind CSS, Radix and Recharts | Controls, tables and evidence charts |
| Media | Satori and `@resvg/resvg-js` | Server-rendered 1200 × 675 PNGs |
| Validation | Zod | Base58-shaped Solana address inputs |
| Deployment | Vercel static output, Hono function, daily Vercel cron and an hourly GitHub Actions call | One deployment for browser, API and hosted snapshots |

## Data flow

```text
CoinGecko ──► server client (key, pacing, cache) ──► snapshot ──► Postgres
                       │                                            │
                       ├── trades, holders, liquidity events ──► Token Case ◄──┤
                       └── wallet balances ──► Wallet Exposure ◄───────────────┤
                                                              Explore Cases ◄──┘
```

1. **Collect.** The collector pages through trending and new pools, adds age-sampled pools with an Analyst key and re-reads known pools in batches. It groups pools by mint and picks the [main pool](MATH_SPEC.md#pool-01).
2. **Classify.** Rules turn the metrics and earlier observations into a state with its reason. The snapshot, its states and its transitions are written in one transaction.
3. **Price.** Pure functions turn a reserve into the [sale return, the baseline rank and the verdict](METHODOLOGY.md#exit-cost). Explore Cases reads stored data only.
4. **Open a case.** A Token Case adds trades, holders and liquidity events on request. Evidence that does not arrive within 4.5 seconds is shown as unavailable. A past snapshot reads the trades of its own window and goes without holders and liquidity events, because CoinGecko gives those as they stand now.
5. **Check a wallet.** Balances are read on request and priced against the latest snapshot or a live pool read. Nothing is stored.

The local scheduler takes its interval from `SNAPSHOT_INTERVAL_MINUTES` in `.env` ahead of the inherited value. The default is 15 minutes. Set it to 0 to disable automatic collection. Restart the server after changing the value. It checks frequently and skips a snapshot if the last one is recent. On Vercel, `.github/workflows/snapshot.yml` calls `/api/cron/snapshot?scheduled=1`, once the repository variable `SNAPSHOTS` is `on`, with `CRON_SECRET` at minutes 07 and 47 each hour. Scheduled calls skip if a snapshot is less than 50 minutes old, so the second slot can recover a missed run without collecting twice in a normal hour. A scheduled request retries a transient HTTP failure once; the Vercel cron in `vercel.json` runs once a day as a fallback, the most the Hobby plan allows. Concurrent collection calls in one process reuse the active snapshot task.

After collection the workflow reads `/api/cases` and warns when the snapshot has no reading about six hours earlier to compare with.

## File map

```text
api/index.ts          hosted entry point
server/app.ts         routes, caching headers, rate limits
server/coingecko.ts   the only CoinGecko client: key, pacing, retry, LRU
server/snapshot.ts    collection and storage of a snapshot
server/universe/      pool normalization and the main pool
server/detectors/     Zombie signals
server/lifecycle/     state, liquidity flow, exit cost, wallet groups, top wallets
server/views/         Explore Cases, Token Case and their cached reads
server/wallet.ts      Wallet Exposure
server/copy/          text templates and their checks
server/media/         PNG cards, X drafts, share pages
server/db/            schema, client, history retention
shared/               sale formula, parameters, types, links; used by server and browser
web/src/screens/      Landing, Cases, TokenCase, Wallet, Method
web/src/components/   exit bars and verdicts, pool evidence, search, share dialog
scripts/              snapshot, frozen cases, controls and audits
validation/           frozen cases and controls
test/                 unit, contract and documentation tests
```

## CoinGecko API and caching

Successful responses are held in a process-local LRU of up to 2,000 entries. The cache key is the API mode, upstream path and normalized query. Identical pending calls share a promise. Analyst has up to four requests in flight with 150 ms between starts. Public calls are serial with 2.6 seconds between starts. Both modes back off on rate limits. Runtime instances keep independent caches. Postgres persists product observations independently of the response TTLs. [Implementation](../server/coingecko.ts)

Successful collection records outbound CoinGecko attempts in snapshot `payload.requests` and returns `requests` from the collection endpoint. The count includes retries and enrichment and excludes cache hits and reads started by visitor requests. Older snapshots wrote a zero placeholder. `pnpm usage` reads account-wide CoinGecko credits across all keys and workloads.

| API call | Cache TTL | Access or caller |
| --- | --- | --- |
| `/onchain/networks/solana/trending_pools`, `new_pools` and `pools/multi/{pools}` | 5 min | Snapshot collector |
| `/onchain/pools/megafilter` | 5 min | Snapshot collector with Analyst |
| `tokens/{mint}/pools` | 10 min | Token Case and Wallet Exposure when resolving an unsnapshotted mint |
| `/onchain/wallets/{address}/balances` | 10 min, cached without the address | Wallet Exposure with Analyst |
| `pools/{pool}/trades/range`, `pools/{pool}/trades` | 5 min, 6 h for a past snapshot | Token Case and the Golden check |
| `pools/{pool}/liquidity_events` | 30 min | Token Case with Analyst |
| `tokens/{mint}/info` | 6 hours | Metadata enrichment |
| `tokens/{mint}/holders_chart` | 60 min | Golden check with Analyst |
| `tokens/{mint}/top_holders` | 60 min | Token Case with Analyst |
| `/key` | No useful cross-run cache | One request in the Analyst quota CLI, which exits after printing usage |

Short paths in the table are relative to `/onchain/networks/solana`. Keyless mode maps `/onchain/…` to the public GeckoTerminal endpoint. The browser uses the application API. [What each endpoint gives the reader](../README.md#how-coingecko-api-is-used)

## Application API

| Endpoint | Behavior |
| --- | --- |
| `GET /api/cases` | The study, verdict counts, ready cases and control coins |
| `GET /api/tokens` | Symbol, name, mint, image and verdict of every token in the newest snapshot, for search |
| `GET /api/tokens/{mint}` | One case: sale return now and earlier, baseline, verdict, reserve history, wallets, transactions. `snapshot` opens a stored observation |
| `GET /api/tokens/{mint}/share` | PNG and X draft. `topic` is `exit`, `liquidity` or `wallets`; `snapshot` pins the reading |
| `GET /api/share/token/{mint}`, `…/card.png` | Public share page with Open Graph tags, and its image |
| `GET /api/tokens/{mint}/icon` | Token image, see [Token icons](#token-icons) |
| `POST /api/wallet` | Body `{"address": "…"}`, an address or an explorer link. 400 for an invalid address. The address is not returned |
| `POST /api/snapshots/refresh`, `GET /api/cron/snapshot` | Collection. Refresh is local only, 4 an hour. The cron needs `CRON_SECRET` |

`/api/cases` and `/api/tokens` are fresh for 20 minutes at the edge and two minutes in the browser, with a weak ETag. 

## External links

[shared/links.ts](../shared/links.ts) builds every link to Solscan, GeckoTerminal and CoinGecko, and only from an address or signature that decodes to the right length.

## Token icons

Every avatar tries three sources in order: the `image` stored with the token, `/api/tokens/{mint}/icon`, then a monogram drawn in the browser. A source that fails or does not load within `iconTimeoutMs` (6 s) counts as failed. CoinGecko image URLs are rewritten from `coin-images.coingecko.com` to `assets.coingecko.com`, which serves the same paths. On networks without working IPv6 the first host never answers, and this left avatars empty.

The icon route tries:

1. The stored CoinGecko image.
2. CoinGecko's token record (`/onchain/networks/solana/tokens/{mint}`, 24 h).
3. The token's onchain metadata. This is the Token-2022 metadata extension or the Metaplex metadata account, read with `@solana/kit` from `SOLANA_RPC_URL` (public mainnet RPC by default). The route uses the `image` of that metadata JSON.

Images on CoinGecko, `gmgn.ai` or `pbs.twimg.com` get a redirect. Images on IPFS (through the Pinata and Filebase gateways, since `ipfs.io` no longer serves files), Arweave or Irys are fetched by the server and served from the app's origin. Any other host gets an SVG monogram.

A CoinGecko image found this way is saved to `tokens.image`. Results are cached 6 h in memory, and at most four onchain lookups run at once. In the snapshot of 2026-12-12, 251 of 3,366 tokens had no CoinGecko image. In a sample of 30 of them, 8 pointed to `gmgn.ai`, `pbs.twimg.com` or Irys, 2 to unusable links and 5 to metadata without an image.

## Security and privacy

The [track brief](BRIEF.md#what-to-submit) disqualifies leaked API keys, and its access terms forbid sharing the key or working around rate limits. Wallet Exposure handles visitors' addresses. Each control below is tested in [security.test.ts](../test/security.test.ts), which runs in `pnpm test`.

| Requirement | Control | Test |
| --- | --- | --- |
| Never commit API keys (brief) | `.env` and `/data/` are ignored. `.env.example` keeps `COINGECKO_API`, `DATABASE_URL` and `CRON_SECRET` empty. No tracked file holds a `CG-` key or a database URL with a password | `repository hygiene` |
| The key stays private (access terms) | Only the server reads `COINGECKO_API`. Browser code reads no environment and calls no CoinGecko host. The browser talks to `/api` only (`connect-src 'self'`) | `keeps the key on the server` |
| No one else spends the key (access terms) | Write routes accept the app's own origin only, matched exactly, so `localhost.example.com` fails. Wallet Exposure accepts `application/json` only, which other sites cannot send without a CORS preflight that fails. Limits: 6 checks a minute and 60 a day per connection, 2,000 a day overall. Hosted collection runs only on the cron with `CRON_SECRET`. All CoinGecko calls go through the shared, paced client, which requires Solana-scoped market paths or `networks=solana` for Pool Megafilter and wallet balances. Both upstream transports reject redirects | `API key protection` |
| Wallet addresses stay private | The address travels in a POST body, never a URL. It is not returned, logged or stored in the database. Balances are read past the shared response cache and kept 10 minutes under a SHA-256 of the address, without the address. Upstream errors are reduced to their status. The connection asks only for the public address: no signature, no transaction, nothing in browser storage. Rate limits key on a hash of the IP | `wallet privacy` |
| No content from token creators runs in the app | The browser loads images only from CoinGecko and two platform CDNs (page CSP). The server reads metadata and images only from IPFS gateways, Arweave and Irys over https, without redirects, within 5 s, up to 64 KB of JSON or 256 KB of image. It serves only PNG, JPEG, WebP, GIF or AVIF, checked by their first bytes, never SVG. Monograms contain only letters and digits | `token icons` |
| Pages resist injection and framing | Page CSP: scripts, styles, fonts and requests from the app only, images from the icon hosts. API responses: `nosniff`, `no-referrer`, `DENY` framing and `default-src 'none'` | `sends protective headers`, `allows page images from the icon hosts only` |

Not covered: in-memory limits and caches are per process, so several serverless instances each keep their own; a shared store would make them global. Rate-limit keys trust `x-forwarded-for`, which Vercel sets and a direct local client can change.

## Storage

| Table | Data |
| --- | --- |
| `tokens` | Mint, main pool, name, symbol, launchpad, DEX, sector, timestamps, sources and optional metadata |
| `snapshots` | Timestamp, access mode, trending mints, upstream errors and the methodology version that classified it (from migration `0002`; older rows have none) |
| `token_states` | Snapshot ID, mint, state, rule code, score, trending rank, signal evidence, metric windows and generated reason |
| `transitions` | Mint, timestamp, previous state, next state and reason |
| `reports` | Editions of the removed Daily Research screen. Kept, no longer written |
| `event_evidence` | Evidence of moves recorded before 2026-12-28. Kept, no longer written |

**Hosted storage.** The historical sample averaged about 2.2 KB per token state with indexes. New signal evidence uses tuples, and historical JSON objects remain readable. `token_states` has indexes by snapshot, mint and time, and time alone. By default the collector keeps up to 350,000 states within 35 days. With `HOSTED_DAILY_HISTORY=1`, the collector also deletes states belonging to superseded UTC-day snapshots, anchored to the latest collection. It keeps snapshot headers, transitions, reports and metadata. Old comparisons and pinned evidence depend on which observations survive. The local PGlite path keeps its existing history policy. [Storage code](../server/db/history.ts)


Signal evidence, state reasons and transition reasons are stored at the snapshot. Every other sentence is generated on request with a seed of subject and snapshot time, so a repeat request reads the same.


On Neon startup, one query checks the latest applied migration against the bundled journal. Drizzle runs the migrator when the journal is missing or behind. If hosted initialization fails, the API returns HTTP 503, closes the failed pool and retries initialization on a later request. Local PGlite runs the migrator on startup. PGlite has no lock of its own, and a second process on the same directory overwrites the first one's WAL, so the next start finds no valid checkpoint. [client.ts](../server/db/client.ts) writes `<directory>.lock` with the owner's PID and stops a second process with an error. Scripts take `PGLITE_DIR=<copy>` made while the server is stopped. On SIGINT or SIGTERM the server closes PGlite, which writes a shutdown checkpoint. [Schema](../server/db/schema.ts) · [v0 methodology](METHODOLOGY.md) · [Validation](VALIDATION.md)
