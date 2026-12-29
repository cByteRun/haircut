import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { missed } from '../web/src/components/proof';
import { paidUsd, plan, poolPoints, poolsDir, readPools, report } from '../scripts/pool-accuracy.ts';
import { officialOut, readSales } from '../scripts/sales-accuracy.ts';

/** The estimate against reserves read on chain: the stored reading, and the published numbers rebuilt from it. */
describe('The payout', () => {
  it('is what executed sales were paid', () => {
    for (const sale of readSales().sales.slice(0, 500)) {
      const [held, virtual, tokens, sold] = [sale.quoteReserve, sale.virtualQuote, sale.baseReserve, sale.baseIn].map(Number);
      const value = sold * (held + virtual) / tokens;
      expect(paidUsd({ quoteHeld: held, quoteVirtual: virtual }, 1, value) / Number(officialOut(sale))).toBeCloseTo(1, 4);
    }
  });

  it('stops at what the pool holds', () => {
    expect(paidUsd({ quoteHeld: 1, quoteVirtual: 17.58 }, 100, 1000)).toBe(100);
    expect(paidUsd({ quoteHeld: 0, quoteVirtual: 17.58 }, 100, 1000)).toBe(0);
  });
});

describe('The published check', () => {
  const published = JSON.parse(readFileSync(`${poolsDir}result.json`, 'utf8'));
  const large = (dex: string, traded: boolean) => published.groups.find((group: any) => group.dex === dex && group.traded === traded).large;

  it('is what the script computes, and what the cases say', () => {
    expect(published).toEqual(JSON.parse(JSON.stringify(report(readPools()))));
    const { pools, within } = large('pumpswap', true);
    expect(m.poolCheck).toEqual({ dex: 'pumpswap', saleUsd: plan.saleUsd, from: plan.from, pools, within });
    expect(plan.within).toBe(m.salesCheck.points);
    expect(pools).toBeGreaterThanOrEqual(plan.minPools);
    expect(within / pools).toBeGreaterThanOrEqual(plan.share);
  });

  it('draws the same pools, with the same misses', () => {
    const points: number[][] = JSON.parse(readFileSync(`${poolsDir}points.json`, 'utf8'));
    expect(points).toEqual(poolPoints(readPools()));
    expect([points.length, points.filter((point) => !missed(point)).length]).toEqual([m.poolCheck.pools, m.poolCheck.within]);
  });

  it('repeats those numbers in the documents', () => {
    const accuracy = readFileSync(new URL('../docs/ACCURACY.md', import.meta.url), 'utf8');
    for (const { dex, traded, byHaircut, large: all } of published.groups) {
      const small = byHaircut.filter(({ to }: { to: number }) => to <= plan.from).reduce((sum: number[], { pools, within }: any) => [sum[0] + within, sum[1] + pools], [0, 0]);
      expect(accuracy).toContain(`| ${dex === 'pumpswap' ? 'PumpSwap' : 'Raydium'}, ${traded ? 'traded in 24h' : 'no trade in 24h'} | ${small[0]} of ${small[1]} | ${all.within} of ${all.pools} |`);
    }
    const [traded, idle] = [large('pumpswap', true), large('pumpswap', false)];
    expect(accuracy).toContain(`Together the PumpSwap pools give ${traded.within + idle.within} of ${traded.pools + idle.pools}`);
    expect(readFileSync(new URL('../README.md', import.meta.url), 'utf8')).toContain(`In ${traded.within} of ${traded.pools} trading PumpSwap pools`);
  });
});
