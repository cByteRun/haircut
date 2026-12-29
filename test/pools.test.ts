import { describe, expect, it } from 'vitest';
import { methodology } from '../shared/methodology.ts';
import { solMint, solPrice } from '../server/universe/sol-price.ts';
import { mainPool, normalizeList, type PoolObservation } from '../server/universe/pools.ts';

// Synthetic pools, illustrative values from the Wallet Check review.
const pool = (name: string, reserveUsd: number, h24: number) => ({ pool: name, metrics: { reserveUsd, trades: { h24 } } }) as unknown as PoolObservation;

describe('mainPool', () => {
  it('prefers the largest active pool over a larger idle one', () => {
    expect(mainPool([pool('idle', 98569, 0), pool('active', 9522, 64), pool('small', 6369, 973)])?.pool).toBe('active');
  });

  it('ignores an active dust pool below mainPoolActiveShare of the largest reserve', () => {
    const largest = 5000;
    expect(mainPool([pool('idle', largest, 0), pool('dust', largest * methodology.mainPoolActiveShare * 0.5, 3)])?.pool).toBe('idle');
  });

  it('falls back to the largest reserve when nothing traded', () => {
    expect(mainPool([pool('a', 10, 0), pool('b', 20, 0)])?.pool).toBe('b');
    expect(mainPool([])).toBeUndefined();
  });
});

describe('the price of SOL', () => {
  const item = (quote: string, price: string) => ({ attributes: { address: 'P', name: 'EX / Q', quote_token_price_usd: price }, relationships: { base_token: { data: { id: `solana_${'M'.repeat(43)}` } }, quote_token: { data: { id: `solana_${quote}` } } } });

  it('is read from a pool quoted in SOL and from no other', () => {
    const pools = normalizeList({ data: [item(solMint, '125.5'), item('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', '1')] });
    expect(pools.map(({ metrics }) => metrics.solUsd)).toEqual([125.5, null]);
  });

  it('is the median of pools that traded, so an idle pool with an old price does not move it', () => {
    const read = (solUsd: number | null, h24: number | null) => ({ metrics: { solUsd, trades: { h24 } } });
    expect(solPrice([read(100, 5), read(101, 9), read(103, 1), read(50, 0), read(50, null), read(null, 9)])).toBe(101);
    expect(solPrice([read(50, 0), read(null, 9)])).toBeNull();
  });
});
