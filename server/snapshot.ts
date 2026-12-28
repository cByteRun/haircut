import { methodology as m } from '../shared/methodology.ts';
import { coingeckoImage } from '../shared/icons.ts';
import { cg, solana, sourceMode, trackCoinGeckoRequests } from './coingecko.ts';
import { invalidateReads } from './read-cache.ts';
import { poolOf, type StoredRow, type StoredToken } from './storage/format.ts';
import { writeStore, type Draft } from './storage/store.ts';
import { classify, type PriorMetrics } from './lifecycle/classify.ts';
import { poolAge, scoreOf, zombieSignals } from './detectors/zombie.ts';
import { readGolden } from './golden-read.ts';
import { trackedMints } from './tracked.ts';
import { mainPool, normalizeList, type PoolObservation } from './universe/pools.ts';
import type { State, StateCode } from '../shared/types.ts';

const include = 'base_token,dex';
let running: ReturnType<typeof collect> | null = null;

async function pages(path: string, count: number, query: Record<string, string | number> = {}) {
  const found: PoolObservation[] = [];
  const errors: string[] = [];
  for (let page = 1; page <= count; page++) {
    try {
      const list = normalizeList(await cg(path, { include, page, ...query }, 5 * 60000));
      found.push(...list);
      if (list.length < 20) break;
    } catch (error) {
      errors.push(`${path} p${page}: ${(error as Error).message}`);
      break;
    }
  }
  return { found, errors };
}

/** Pro plan: sample launches of known age through Megafilter to seed survival cohorts. */
async function launchSamples() {
  if (sourceMode() !== 'pro') return { found: [] as PoolObservation[], errors: [] as string[] };
  const buckets = [[24, 48], [168, 192], [720, 744], [2160, 2184]];
  const found: PoolObservation[] = [];
  const errors: string[] = [];
  for (const [min, max] of buckets) {
    const result = await pages('/onchain/pools/megafilter', 2, {
      networks: 'solana', pool_created_hour_min: min, pool_created_hour_max: max, sort: 'pool_created_at_desc',
      include: 'base_token,quote_token,dex',
    });
    found.push(...result.found);
    errors.push(...result.errors);
  }
  return { found, errors };
}

/** Ask CoinGecko once for the token info of the newest tokens: the coin ID behind the CoinGecko link, and an image. */
async function enrichInfo(tokens: Map<string, StoredToken>, limit: number) {
  const pending = [...tokens.values()].filter((token) => !token.infoRead).sort(newestFirst).slice(0, limit);
  for (const token of pending) {
    token.infoRead = true;
    try {
      const a = (await cg(`${solana}/tokens/${token.mint}/info`, {}, 6 * 3600000)).data?.attributes ?? {};
      token.coingeckoId = a.coingecko_coin_id ?? null;
      if (a.image_url && a.image_url !== 'missing.png') token.image = coingeckoImage(a.image_url);
    } catch { /* asked once; the token stays without info */ }
  }
}
const byMint = (a: { mint: string }, b: { mint: string }) => (a.mint < b.mint ? -1 : 1);
const newestFirst = (a: StoredToken, b: StoredToken) => (a.firstSeenAt === b.firstSeenAt ? byMint(a, b) : a.firstSeenAt < b.firstSeenAt ? 1 : -1);

export function takeSnapshot() {
  // The store stays locked for the whole collection, so a second process does not spend credits on the same snapshot.
  running ??= trackCoinGeckoRequests((usage) => writeStore((draft) => collect(usage, draft))).then((result) => {
    invalidateReads();
    return result;
  }).finally(() => (running = null));
  return running;
}

async function collect(usage: { requests: number }, draft: Draft) {
  const tokens = await draft.tokens();
  const pro = sourceMode() === 'pro';
  const now = new Date();
  const errors: string[] = [];
  const seen = new Map<string, { observation: PoolObservation; pools: PoolObservation[]; rank: number | null }>();
  const add = (list: PoolObservation[], ranked = false) => list.forEach((observation, index) => {
    const entry = seen.get(observation.mint);
    if (!entry) {
      seen.set(observation.mint, { observation, pools: [observation], rank: ranked ? index + 1 : null });
      return;
    }
    if (ranked && entry.rank == null) entry.rank = index + 1;
    entry.pools.push(observation);
    entry.observation = mainPool(entry.pools) ?? entry.observation;
  });

  const trending = await pages(`${solana}/trending_pools`, 5, { duration: '24h' });
  const fresh = await pages(`${solana}/new_pools`, pro ? 10 : 5);
  const launches = await launchSamples();
  errors.push(...trending.errors, ...fresh.errors, ...launches.errors);
  // Trending ranks count unique tokens, so "of 100 trending pools" stays a count of distinct markets.
  add(trending.found, true);
  add(fresh.found);
  add(launches.found);

  // Refresh the rest of the observed cohort with pools/multi, 30 pools per call. Tracked validation tokens come first.
  // Half of the remaining budget keeps young tokens current, the other half revisits the tokens read longest ago,
  // so every known token is observed again and states can be compared over days.
  const budget = pro ? 900 : 120;
  const unseen = [...tokens.values()].filter((token) => !seen.has(token.mint));
  const chosen = new Map<string, { mint: string; pool: string }>();
  const take = (list: StoredToken[], limit: number) => {
    for (const token of list) {
      if (chosen.size >= limit) break;
      chosen.set(token.mint, { mint: token.mint, pool: poolOf(token) });
    }
  };
  const tracked = trackedMints();
  take(unseen.filter((token) => tracked.has(token.mint)), budget);
  take([...unseen].sort(newestFirst), chosen.size + Math.ceil((budget - chosen.size) / 2));
  // The longest since the last observation.
  const last = (token: StoredToken) => token.readings.id.at(-1)!;
  take([...unseen].sort((a, b) => last(a) - last(b) || byMint(a, b)), budget);
  const stale = [...chosen.values()];
  for (let index = 0; index < stale.length; index += 30) {
    const batch = stale.slice(index, index + 30);
    try {
      add(normalizeList(await cg(`${solana}/pools/multi/${batch.map((row) => row.pool).join(',')}`, { include }, 5 * 60000)));
    } catch (error) {
      errors.push(`pools/multi: ${(error as Error).message}`);
    }
  }
  if (!seen.size) throw new Error(`Snapshot failed: ${errors.join('; ') || 'no pools returned'}`);

  const previous = new Map<string, { state: State; code: StateCode | null; metrics: PriorMetrics; reserveHigh: number | null }>();
  const windowStart = now.getTime() - m.reserveWindowHours * 3600000;
  const recent = new Set(draft.manifest.times.filter(([, at]) => at >= windowStart).map(([id]) => id));
  for (const mint of seen.keys()) {
    const token = tokens.get(mint);
    if (!token) continue;
    const { id, state, reserve } = token.readings;
    const high = reserve.filter((value, index): value is number => value != null && recent.has(id[index]));
    previous.set(mint, {
      state: state.at(-1)!, code: token.last.code, metrics: { ...token.last.metrics, reserveUsd: reserve.at(-1)! }, reserveHigh: high.length ? Math.max(...high) : null,
    });
  }

  // Golden reads (Analyst key): hold reads for setups and Golden tokens, setup reads for candidates. Stored with the metrics.
  const golden = await readGolden([...seen].map(([mint, { observation: o }]) => ({
    mint, pool: o.pool, metrics: o.metrics, previous: previous.get(mint) ?? null,
    score: scoreOf(zombieSignals(o.metrics, undefined, poolAge(o.poolCreatedAt, now.getTime()))),
  })), now);
  errors.push(...golden.errors);
  for (const [mint, evidence] of golden.evidence) seen.get(mint)!.observation.metrics.golden = evidence;

  const id = draft.nextId;
  const asOf = now.toISOString();
  const rows: StoredRow[] = [];
  let transitions = 0;
  for (const [mint, { observation: o, rank }] of seen) {
    const before = previous.get(mint);
    const result = classify(o.metrics, before ? { state: before.state, code: before.code, reserveUsd: before.metrics.reserveUsd, reserveHigh: before.reserveHigh, metrics: before.metrics } : null,
      o.poolCreatedAt, now.getTime(), `${mint}|${asOf}`);
    if (before && before.state !== result.state) transitions++;
    // The first name and creation time are kept, and so is an image; a missing one is filled from this observation.
    const token: StoredToken = tokens.get(mint) ?? {
      mint, symbol: o.symbol, name: o.name, image: null, dex: o.dex, poolCreatedAt: o.poolCreatedAt ? new Date(o.poolCreatedAt).toISOString() : null, firstSeenAt: asOf,
      coingeckoId: null, infoRead: false, last: { code: null, metrics: o.metrics }, readings: { id: [], state: [], reserve: [], price: [], pool: [] },
    };
    tokens.set(mint, token);
    token.dex = o.dex;
    token.image ??= o.image;
    const { volume, wallets, golden: evidence } = o.metrics;
    token.last = { code: result.code, metrics: { volume, wallets, ...(evidence ? { golden: evidence } : {}) } };
    const { readings } = token;
    readings.id.push(id);
    readings.state.push(result.state);
    readings.reserve.push(o.metrics.reserveUsd);
    readings.price.push(o.metrics.priceUsd);
    readings.pool.push(o.pool);
    rows.push({
      mint, pool: o.pool, symbol: token.symbol, name: token.name, image: token.image, dex: o.dex, poolCreatedAt: token.poolCreatedAt, trendingRank: rank,
      // The main pool is stored with the metrics, so a later read can tell a pool change from a market change.
      metrics: { ...o.metrics, pool: o.pool }, previousState: stateBefore(readings.state), ...result,
    });
  }
  await enrichInfo(tokens, pro ? 80 : 6);
  for (const row of rows) row.image = tokens.get(row.mint)!.image;
  await draft.addSnapshot({ id, asOf, source: sourceMode(), methodology: m.version, requests: usage.requests, errors }, rows);
  return { id, asOf, tokens: rows.length, transitions, requests: usage.requests, errors };
}

/** The state before the current one: the last reading that differs. Null when the token never moved. */
export const stateBefore = (states: State[]) => states.findLast((state) => state !== states.at(-1)) ?? null;
