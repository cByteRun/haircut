import type { CasesView, SearchIndex, TokenCase } from '../../shared/types.ts';
import { verdictOf } from '../lifecycle/exit-cost.ts';
import { invalidateReads, readCache } from '../read-cache.ts';
import { dataVersion, latestSnapshot, meta } from '../store.ts';
import { tokenCase } from './case.ts';
import { casesView, rowsWithFlow } from './cases.ts';

/**
 * Shared results of the common screen reads, keyed by the data version (`dataVersion`): the newest snapshot and every
 * write that changes what the screens show. A request that finds a new version drops this instance's caches first, so
 * every instance serves new data on its next request. The TTL only bounds memory.
 */
const viewTtl = 30 * 60_000;
const casesViews = readCache<CasesView>(2, viewTtl);
const searchViews = readCache<SearchIndex>(2, viewTtl);
// A case of the newest snapshot reads live trades, so it is kept briefly; one of a past snapshot does not change.
const liveCases = readCache<TokenCase>(20, 10_000);
const pastCases = readCache<TokenCase>(40, viewTtl);

let seen: string | undefined;
/** Read the data version and drop this instance's caches when another instance or process moved it. */
export async function syncReads() {
  const version = await dataVersion();
  if (seen !== undefined && seen !== version) invalidateReads();
  seen = version;
  return version;
}
// The API middleware checks the version once per request; a read outside a request (warm-up) checks it here.
const key = async () => seen ?? await syncReads();

export const cachedCases = async () => casesViews(await key(), casesView);

/** Every token of the newest snapshot with its verdict, for the token search. */
export const cachedSearch = async () => searchViews(await key(), async () => {
  const snapshot = await latestSnapshot();
  const { rows, flows } = snapshot ? await rowsWithFlow(snapshot) : { rows: [], flows: new Map() };
  return {
    meta: await meta(snapshot),
    tokens: rows.map((row) => ({
      mint: row.mint, pool: row.pool, symbol: row.symbol, name: row.name, image: row.image, launchpad: row.launchpad,
      trendingRank: row.trendingRank, state: row.state, verdict: verdictOf(row, flows.get(row.mint)).verdict,
    })),
  };
});

export async function cachedCase(mint: string, snapshotId: number | undefined) {
  const past = snapshotId !== undefined && snapshotId !== (await latestSnapshot())?.id;
  return (past ? pastCases : liveCases)(`${mint}|${snapshotId ?? ''}`, () => tokenCase(mint, snapshotId));
}

/** Compute the home screen after a snapshot, so the first reader after collection does not wait for it. */
export async function warmReads() {
  const started = performance.now();
  try {
    await syncReads();
    await cachedCases();
    await cachedSearch();
    console.log(`Warmed Explore Cases in ${Math.round(performance.now() - started)} ms`);
  } catch (error) {
    console.error('Warming Explore Cases failed:', (error as Error).message);
  }
}
