import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { solMint } from '../server/universe/sol-price.ts';
import { methodology } from '../shared/methodology.ts';

const mint = 'M'.repeat(43);
const pool = 'P'.repeat(43);
const old = new Date(Date.now() - (methodology.estimateFreshness.refreshAfterMinutes + 1) * 60000);
const snapshot = { id: 2, asOf: old };
const row = {
  mint, pool, dex: 'pumpswap', symbol: 'EX', state: 'Unknown', signals: [],
  metrics: { reserveUsd: 4000, solUsd: 100, volume: { h24: 10 }, trades: { h24: 2 } },
};
vi.mock('../server/store.ts', () => ({
  latestSnapshot: async () => snapshot, rowsOf: async () => [row], readingsOf: async () => [],
  meta: async () => ({ snapshotId: snapshot.id, asOf: snapshot.asOf.toISOString() }),
}));
vi.mock('../server/storage/store.ts', () => ({ storedToken: async () => null }));

let quote = solMint;
let credits = 1e6;
const paths: string[] = [];
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('COINGECKO_API', 'test-key');
  paths.length = 0;
  credits = 1e6;
  quote = solMint;
  vi.stubGlobal('fetch', vi.fn(async (input: URL | string | Request) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    paths.push(path);
    if (path.endsWith('/key')) return Response.json({ current_remaining_monthly_calls: credits });
    const item = {
      attributes: { address: pool, reserve_in_usd: '9000', quote_token_price_usd: '120' },
      relationships: { base_token: { data: { id: 'solana_' + mint } }, quote_token: { data: { id: 'solana_' + quote } }, dex: { data: { id: 'pumpswap' } } },
    };
    return Response.json({ data: path.endsWith('/' + pool) ? item : path.endsWith('/pools') ? [item] : [] });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });
const targeted = () => paths.filter((path) => path.endsWith('/' + pool));

it('keeps pinned and recent snapshots intact, then refreshes only the estimate once', async () => {
  const { tokenCase } = await import('../server/views/case.ts');
  snapshot.asOf = new Date();
  const recent = await tokenCase(mint);
  snapshot.asOf = old;
  expect(recent.exitCase.snapshotId).toBe(2);
  expect((await tokenCase(mint, 2)).exitCase.snapshotId).toBe(2);
  expect(targeted()).toHaveLength(0);
  const [first, second] = await Promise.all([tokenCase(mint), tokenCase(mint)]);
  expect(first.exitCase).toMatchObject({ snapshotId: null, reserveUsd: 9000, solUsd: 120, baseline: null, before: null });
  expect(first.exitCase.asOf).toBe(second.exitCase.asOf);
  expect(first.meta.asOf).toBe(snapshot.asOf.toISOString());
  expect(first.token.metrics.reserveUsd).toBe(4000);
  const { shareModel } = await import('../server/media/card.ts');
  const flow = { ...first.flow, hours: 6, reserveNow: 4000, reserveBefore: 8000, change: -0.5 };
  const dated = { ...first, flow };
  const pinned = { ...dated, exitCase: { ...first.exitCase, asOf: snapshot.asOf.toISOString() } };
  expect(shareModel(dated, 'liquidity')!.post).toEqual(shareModel(pinned, 'liquidity')!.post);
  expect(shareModel(dated, 'exit')!.post).not.toEqual(shareModel(pinned, 'exit')!.post);
  expect((await tokenCase(mint)).exitCase.asOf).toBe(first.exitCase.asOf);
  expect(targeted()).toHaveLength(1);
});

it.each(['wrong quote', 'low credits'])('keeps the dated estimate after %s', async (reason) => {
  if (reason === 'wrong quote') quote = mint;
  else credits = 1;
  const { tokenCase } = await import('../server/views/case.ts');
  for (let i = 0; i < 2; i++) {
    expect((await tokenCase(mint)).exitCase).toMatchObject({ snapshotId: 2, asOf: snapshot.asOf.toISOString(), reserveUsd: 4000 });
  }
  expect(targeted()).toHaveLength(reason === 'wrong quote' ? 1 : 0);
});

it('uses the newer same-pool reading for dust and keeps its time on a cache hit', async () => {
  const { currentRow, liveRow } = await import('../server/views/case.ts');
  const first = await liveRow(mint);
  const stored = { ...first.row, metrics: { ...first.row.metrics, reserveUsd: 2 } };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 60000);
  expect(await currentRow(mint, stored, snapshot.asOf)).toEqual(first);
  expect(await currentRow(mint, stored, new Date())).toEqual({ row: stored, live: false });
  expect(paths.filter((path) => path.endsWith('/pools'))).toHaveLength(1);
});

it('dates a wallet estimate from its cached pool independently of the balances', async () => {
  const { exposure, pickHoldings } = await import('../server/wallet.ts');
  const { liveRow } = await import('../server/views/case.ts');
  const live = await liveRow(mint);
  const picked = pickHoldings({ total_value_usd: 500, total_holdings: 1, balances: [] });
  picked.toCheck.push({ mint, symbol: 'EX', name: 'Example', valueUsd: 500, priceChange24h: null });
  const readAt = new Date(Date.parse(live.asOf) + 60000).toISOString();
  const result = exposure(picked, new Map([[mint, { ...live, source: 'live' }]]), [],
    { source: 'pro', asOf: old.toISOString(), snapshots: 2, collecting: false, methodology: methodology.version }, readAt, 'test');
  expect(result.readAt).toBe(readAt);
  expect(result.holdings[0].case?.asOf).toBe(live.asOf);
  expect(targeted()).toHaveLength(0);
});

it('counts one tracked Analyst attempt without an implicit quota request, retry or public fallback', async () => {
  const { trackCoinGeckoRequests, cgAnalystOnce, solana } = await import('../server/coingecko.ts');
  const fetch = vi.fn(async () => Response.json({}, { status: 503 }));
  vi.stubGlobal('fetch', fetch);
  await trackCoinGeckoRequests(async (counter) => {
    await expect(cgAnalystOnce(solana + '/trending_pools')).rejects.toMatchObject({ status: 503 });
    expect(counter.requests).toBe(1);
    vi.stubEnv('COINGECKO_API', '');
    await expect(cgAnalystOnce(solana + '/trending_pools')).rejects.toMatchObject({ status: 403 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
