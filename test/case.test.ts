import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeStore } from '../server/storage/store.ts';
import type { StoredToken } from '../server/storage/format.ts';
import { solMint } from '../server/universe/sol-price.ts';
import { tokenCase } from '../server/views/case.ts';

/** Which pool stands for a token on its case page. Synthetic pools: a dust pool in the store, the real market in CoinGecko. */

const mint = 'M'.repeat(43);
const market = vi.hoisted(() => ({ up: true, reserve: 1_400_000 }));
vi.mock('../server/coingecko.ts', async (original) => ({
  ...await original<typeof import('../server/coingecko.ts')>(),
  sourceMode: () => 'public',
  cg: async (path: string) => {
    if (!path.endsWith(`/tokens/${'M'.repeat(43)}/pools`)) return { data: [] };
    if (!market.up) throw new Error('CoinGecko is unavailable');
    const pool = (address: string, reserve: number) => ({
      attributes: { address, name: 'EX / SOL', reserve_in_usd: String(reserve), base_token_price_usd: '0.5', quote_token_price_usd: '125.5', pool_created_at: '2026-01-01T00:00:00Z',
        volume_usd: { h6: '90000', h24: '400000' }, transactions: { h6: { unique_traders: 600 }, h24: { buys: 3000, sells: 2000, buyers: 1500, sellers: 1200, unique_traders: 2400 } } },
      relationships: { base_token: { data: { id: `solana_${'M'.repeat(43)}` } }, quote_token: { data: { id: `solana_${solMint}` } }, dex: { data: { id: 'raydium' } } },
    });
    return { data: [pool('dust', 2.4), pool('main', market.reserve)], included: [] };
  },
}));

let root = '';
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'case-')); vi.stubEnv('STORE_DIR', join(root, 'store')); market.up = true; });
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

const metrics = (reserveUsd: number, pool: string) => ({
  priceUsd: 0.5, reserveUsd, solUsd: 125.5, volume: { h6: 1, h24: 1 }, trades: { h24: 3 }, wallets: { h6: 1, h24: 1 }, buyers24h: 1, sellers24h: 1, pool,
});
/** One snapshot per item, each with one token read from one pool. */
const store = (items: { token: string; pool: string; reserveUsd: number }[]) => writeStore(async (draft) => {
  const tokens = await draft.tokens();
  for (const { token: id, pool, reserveUsd } of items) {
    const snapshot = draft.nextId;
    const asOf = new Date(Date.UTC(2026, 11, 15, snapshot)).toISOString();
    const token: StoredToken = tokens.get(id) ?? { mint: id, symbol: 'EX', name: 'Example', image: null, dex: 'raydium', poolCreatedAt: null, firstSeenAt: asOf, coingeckoId: null,
      last: { code: null, metrics: { volume: { h6: null, h24: null }, wallets: { h6: null, h24: null } } }, readings: { id: [], state: [], reserve: [], price: [], pool: [] } };
    tokens.set(id, token);
    const { readings } = token;
    readings.id.push(snapshot); readings.state.push('Unknown'); readings.reserve.push(reserveUsd); readings.price.push(0.5); readings.pool.push(pool);
    await draft.addSnapshot({ id: snapshot, asOf, methodology: 'v0.15', requests: 1, errors: [], source: 'test', solUsd: 125.5 }, [{
      mint: id, pool, symbol: 'EX', name: 'Example', image: null, dex: 'raydium', poolCreatedAt: null, trendingRank: null, metrics: metrics(reserveUsd, pool),
      state: 'Unknown', previousState: null, score: 0, code: 'STATE_UNKNOWN_NO_DATA', why: '', signals: [],
    }]);
  }
});

it('reads the main pool now when only an older snapshot holds the token, instead of its dust pool', async () => {
  await store([{ token: mint, pool: 'dust', reserveUsd: 2.4 }, { token: 'N'.repeat(43), pool: 'other', reserveUsd: 5000 }]);
  const view = await tokenCase(mint);
  expect(view.exitCase).toMatchObject({ pool: 'main', reserveUsd: market.reserve, snapshotId: null, before: null });
  expect(view.exitCase.now.returnUsd).toBeGreaterThan(990);
  expect(view.archived).toBe(false);
  // The readings of the dust pool are not this pool's history.
  expect(view.reserveHistory.t).toEqual([]);
  expect(view.liquidity).toEqual([]);
});

it('reads the main pool now when the newest snapshot follows a dust pool, and keeps a pool that can stand for the token', async () => {
  await store([{ token: mint, pool: 'dust', reserveUsd: 2.4 }]);
  expect((await tokenCase(mint)).exitCase.pool).toBe('main');
  await store([{ token: mint, pool: 'stored', reserveUsd: 50_000 }]);
  expect((await tokenCase(mint)).exitCase).toMatchObject({ pool: 'stored', snapshotId: 2 });
});

it('keeps a chosen snapshot as it was read, and falls back to the dated reading when CoinGecko does not answer', async () => {
  await store([{ token: mint, pool: 'dust', reserveUsd: 2.4 }, { token: 'N'.repeat(43), pool: 'other', reserveUsd: 5000 }]);
  expect((await tokenCase(mint, 1)).exitCase).toMatchObject({ pool: 'dust', snapshotId: 1 });
  market.up = false;
  const view = await tokenCase(mint);
  expect(view).toMatchObject({ archived: true, exitCase: { pool: 'dust', snapshotId: 1, asOf: '2026-12-15T01:00:00.000Z' } });
});
