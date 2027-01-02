import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { missed } from '../web/src/components/proof';
import { comparedCsv, salePoints, officialOut, parseSales, percentile, plan, readSales, report, salesDir, score, unexplained } from '../scripts/sales-accuracy.ts';

/** The estimate against executed sales: the stored export, and the published numbers rebuilt from it. */
const { sales, price, readings, cashback } = readSales();

describe('The export', () => {
  it('holds every sale once', () => {
    expect(sales.length).toBeGreaterThan(0);
    expect(new Set(sales.map((sale) => `${sale.tx}|${sale.pool}|${sale.baseIn}|${sale.baseReserve}`)).size).toBe(sales.length);
  });

  it('pays what the official formula says, within one unit', () => {
    const off = sales.filter((sale) => { const gap = officialOut(sale) - sale.grossOut; return gap > 1n || gap < -1n; });
    expect(off.map((sale) => sale.tx)).toEqual([]);
  });

  it('pays the seller the pool amount less the fees and the cashback', () => {
    expect(sales.filter((sale) => unexplained(sale) !== BigInt(cashback[sale.tx] ?? 0)).map((sale) => sale.tx)).toEqual([]);
  });
});

describe('The comparison', () => {
  const scored = sales.filter((sale) => sale.tracked).map((sale) => ({ sale, item: score(sale, price, readings) }));

  it('reads a snapshot from before the sale, at most 15 minutes old', () => {
    const read = scored.filter(({ item }) => item.snapshotAt != null);
    expect(read.length).toBeGreaterThan(0);
    expect(read.every(({ sale, item }) => item.snapshotAt! < sale.at && sale.at - item.snapshotAt! <= plan.snapshotMinutes * 60000)).toBe(true);
  });

  it('gives null, not zero, without a fresh snapshot', () => {
    const [sale] = sales;
    const time = (minutes: number) => ({ revision: '', times: [new Date(sale.at - minutes * 60000).toISOString()], pools: { [sale.pool]: { supply: null, reserve: [50000] as (number | null)[], price: [null] } } });
    expect(score(sale, price, time(14)).shown).not.toBeNull();
    for (const stale of [time(16), time(-1), { ...time(14), pools: {} }, { ...time(14), pools: { [sale.pool]: { supply: null, reserve: [null], price: [null] } } }]) {
      expect(score(sale, price, stale)).toMatchObject({ reserve: null, snapshotAt: null, shown: null, beforeFees: null, afterFees: null });
    }
  });

  it('repeats those numbers in the documents', () => {
    const { sales: n, beforeFees, afterFees, byAge, byHaircut } = JSON.parse(readFileSync(`${salesDir}result.json`, 'utf8'));
    const count = (value: number) => value.toLocaleString('en-US');
    const pp = (value: number) => `${(value * 100).toFixed(2)} pp`;
    const accuracy = readFileSync(new URL('../docs/ACCURACY.md', import.meta.url), 'utf8');
    expect(accuracy).toContain(`${count(n.compared)} PumpSwap sales from ${n.pools} pools on 2026-12-18. The median miss is ${pp(beforeFees.absMedian)} before fees and ${pp(afterFees.absMedian)} after, the 90th percentile ${pp(beforeFees.absP90)} and ${pp(afterFees.absP90)}.`);
    for (const value of [n.trackedThatDay, n.sampled, n.inRange, n.compared, beforeFees.within]) expect(accuracy).toContain(`| ${count(value)} |`);
    for (const group of byHaircut) expect(accuracy).toContain(`| ${group.sales.toLocaleString('en-US')} | ${group.pools} | ${group.within.toLocaleString('en-US')} |`);
    expect(accuracy).toContain(`all ${byAge.at(-1).sales} sales that still had a reading, from ${byAge.at(-1).pools} pools`);
    expect(readFileSync(new URL('../README.md', import.meta.url), 'utf8')).toContain(`In ${count(beforeFees.within)} of ${count(n.compared)} executed PumpSwap sales`);
  });

  it('lists every compared sale in the CSV', () => {
    const csv = readFileSync(`${salesDir}compared.csv`, 'utf8');
    expect(csv).toBe(comparedCsv(sales, price, readings));
    expect(csv.trim().split('\n').length - 1).toBe(m.salesCheck.sales);
  });

  it('draws the same sales, with the same misses', () => {
    const points: number[][] = JSON.parse(readFileSync(`${salesDir}points.json`, 'utf8'));
    expect(points).toEqual(salePoints(sales, price, readings));
    for (const { from, to, sales: n, within } of m.salesCheck.groups) {
      const group = points.filter(([shown]) => shown >= from * 100 && (shown < to * 100 || to === 1));
      expect([group.length, group.filter((point) => !missed(point)).length]).toEqual([n, within]);
    }
  });

  it('publishes the numbers the script computes', () => {
    const published = JSON.parse(readFileSync(`${salesDir}result.json`, 'utf8'));
    expect(published).toEqual(JSON.parse(JSON.stringify(report(sales, price, readings))));
    expect(m.swapFee).toEqual({ dex: 'pumpswap', ofPayout: published.fee.ofPayout, sales: published.fee.sales });
    expect(m.salesCheck).toMatchObject({ saleUsd: published.plan.saleUsd, points: published.plan.beforeFees.within, sales: published.sales.compared });
    expect(m.salesCheck.groups).toEqual(published.byHaircut.map(({ from, to, sales: n, within }: Record<string, number>) => ({ from, to, sales: n, within })));
    expect(published.byHaircut.reduce((sum: number, group: { sales: number }) => sum + group.sales, 0)).toBe(published.sales.compared);
    // The day the scale passes, the estimate may take the fee off instead of naming a median.
    expect(published.scale.usable).toBe(false);
    // The three linked sales are the ones at the published ranks.
    expect(published.examples.map((item: { miss: number }) => Math.abs(item.miss)).slice(0, 2)).toEqual([published.beforeFees.absMedian, published.beforeFees.absP90]);
    expect(published.sales.compared + published.sales.withoutFreshSnapshot + published.sales.unavailable).toBe(published.sales.inRange);
  });
});

it('scores a hand-worked sale', () => {
  // 100 tokens into 1,000 against 90 SOL and 10 virtual: worth 10 SOL, returns 9.0909 before a 1% fee.
  const [sale] = parseSales(`block_timestamp,tx_signature,pool,is_tracked,stratum_sales,sample_rank,base_in,base_reserve,quote_reserve,virtual_quote,gross_out,lp_fee,protocol_fee,creator_fee,user_out
2026-12-18 12:10:00.000000 UTC,t,p,true,1,1,100000000,1000000000,90000000000,10000000000,9090909090,50000000,30000000,10909090,9000000000`);
  const item = score(sale, { source: '', pool: '', usd: { '2026-12-18T12': 50 } }, { revision: '', times: ['2026-12-18T12:00:00.000Z'], pools: { p: { supply: null, reserve: [10000], price: [null] } } });
  expect(officialOut(sale)).toBe(sale.grossOut);
  expect(item.valueUsd).toBeCloseTo(500);
  // The estimate reads $10,000 as $5,000 plus half of 17.58 virtual SOL at $50.
  const quote = 5000 + m.virtualReserve.sol / 2 * 50;
  expect(item.shown).toBeCloseTo(quote / (quote + 500));
  expect(item.beforeFees).toBeCloseTo(quote / (quote + 500) - 5000 / 5500);
  expect(item.afterFees).toBeCloseTo(quote / (quote + 500) - 0.9);
  expect([percentile([3, 1, 2], 0.5), percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), percentile([], 0.5)]).toEqual([2, 9, null]);
});
