import { describe, expect, it } from 'vitest';
import { checkOf, haircutOf, saleEstimate, saleEstimateV015 } from '../shared/exit-cost.ts';

const pump = { dex: 'pumpswap', solUsd: 100, reserveUsd: 17.58 * 100 };
const unavailable = { model: 'none', returnUsd: null, lossUsd: null, lossShare: null, priceDrop: null };

describe('v0.16 estimates', () => {
  it('withholds the estimate and its check at or below the assumed virtual amount', () => {
    expect(saleEstimate({ dex: 'pumpswap', reserveUsd: 879, solUsd: 50 })).toMatchObject(unavailable);
    for (const reserveUsd of [0, pump.reserveUsd - 0.01, pump.reserveUsd]) {
      const pool = { ...pump, reserveUsd };
      const sale = saleEstimate(pool, 500);
      expect(sale).toEqual({ saleUsd: 500, ...unavailable });
      expect(haircutOf(sale)).toBeNull();
      expect(checkOf(pool.dex, sale)).toBeNull();
      expect(saleEstimateV015(pool)).toEqual({ saleUsd: 1000, model: 'exact', returnUsd: 0, lossUsd: 1000, lossShare: 1, priceDrop: 0 });
    }
  });

  it('preserves positive returns, including a cap smaller than a cent', () => {
    for (const reserveUsd of [pump.reserveUsd + 0.001, 2000, 100_000]) {
      const pool = { ...pump, reserveUsd };
      for (const size of [100, 1000, 5000]) {
        const sale = saleEstimate(pool, size);
        expect(sale.returnUsd).toBeGreaterThan(0);
        expect(sale).toEqual(saleEstimateV015(pool, size));
      }
    }
  });

  it('rejects invalid inputs even when a larger reserve could support a sale', () => {
    const pool = { ...pump, reserveUsd: 100_000 };
    for (const value of [NaN, Infinity, -Infinity, -1, 0]) {
      expect(saleEstimate(pool, value)).toMatchObject(unavailable);
      expect(saleEstimate({ ...pool, solUsd: value })).toMatchObject(unavailable);
      expect(saleEstimate({ ...pool, reserveUsd: value })).toMatchObject(unavailable);
    }
  });

  it('keeps an observed zero reserve on other exchanges', () => {
    for (const dex of ['raydium', 'orca']) {
      const pool = { dex, reserveUsd: 0 };
      expect(saleEstimate(pool)).toEqual(saleEstimateV015(pool));
      expect(saleEstimate(pool)).toMatchObject({ returnUsd: 0, lossShare: 1, priceDrop: 1 });
    }
  });
});
