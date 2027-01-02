import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { saleEstimate } from '../shared/exit-cost.ts';
import { indexedSellEvents, forwardDir, report, rules, scoreSale, type ForwardSale } from '../scripts/forward-check.ts';
import { laterMisses, laterRules } from '../web/src/lib/later.ts';

/** The check on later sales: its scoring on synthetic sales, and, once it has run, the published result. */
const solUsd = 50;
const virtual = 17.58 * 1e9;
/** A pool of 100 SOL held, read right, that is sold `share` of its tokens and pays by its own formula. */
const sale = (pool: string, share: number, patch: Partial<ForwardSale> = {}): ForwardSale => {
  const [baseReserve, quoteHeld] = [1e12, 100e9];
  const baseIn = baseReserve * share;
  return { tx: 't', pool, solIsBase: false, at: 2, readAt: 1, solUsd, baseIn, baseReserve, quoteHeld, quoteVirtual: virtual, paid: (quoteHeld + virtual) * baseIn / (baseReserve + baseIn), reserveUsd: 2 * (quoteHeld + virtual / 2) / 1e9 * solUsd, ...patch };
};
const many = (count: number, pools: number, patch: Partial<ForwardSale> = {}) => Array.from({ length: count }, (_, index) => sale(`p${index % pools}`, 0.5, patch));

describe('the score of a later sale', () => {
  it('has no miss when the reading is right, and one when the pool changed', () => {
    expect(scoreSale(sale('p', 0.5)).miss).toBeCloseTo(0, 9);
    expect(scoreSale(sale('p', 0.5)).cut).toBeCloseTo(1 / 3, 9);
    expect(scoreSale(sale('p', 0.5, { reserveUsd: 40000 })).miss).toBeGreaterThan(rules.within);
  });

  it('answers only with enough sales and pools, and by the share written before', () => {
    const { minSales, minPools } = rules.large;
    expect(report(many(minSales, minPools)).answer).toBe('passed');
    expect(report(many(minSales - 1, minPools)).answer).toBe('not enough data');
    expect(report(many(minSales, minPools - 1)).answer).toBe('not enough data');
    expect(report([...many(minSales, minPools), ...many(minSales / 2, 1, { reserveUsd: 13000 })]).answer).toBe('failed');
  });
});

it('reads both halves of the signed adjustment and retains the flattened instruction index', () => {
  const event = Buffer.alloc(416);
  Buffer.from('e445a52e51cb9a1d3e2f370aa503dc2a', 'hex').copy(event);
  for (const offset of [24, 56, 64, 72]) event.writeBigUInt64LE(100n, offset);
  event[128] = 1;
  event.writeBigInt64LE(-25n, 400);
  event.writeBigInt64LE(-1n, 408);
  const encode = () => {
    let raw = '';
    for (let n = BigInt('0x' + event.toString('hex')); n; n /= 58n)
      raw = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[Number(n % 58n)] + raw;
    return raw;
  };
  const valid = encode();
  expect(indexedSellEvents(['', valid, valid]).map(e => [e.eventIndex, e.quoteVirtual])).toEqual([[1, -25], [2, -25]]);
  event.writeBigInt64LE(1n, 408);
  expect(indexedSellEvents([encode()])).toEqual([]);
});

const root = new URL(`../${forwardDir}/`, import.meta.url);
describe.runIf(existsSync(new URL('result.json', root)))('the published result', () => {
  const read = (name: string) => readFileSync(new URL(name, root), 'utf8');
  it('belongs to the plan and is what its sales give', () => {
    const published = JSON.parse(read('result.json'));
    const plan = JSON.parse(read('plan.json'));
    expect(published.plan).toBe(createHash('sha256').update(read('plan.json')).digest('hex'));
    const sales: ForwardSale[] = JSON.parse(read('sales.json'));
    expect(published).toMatchObject(JSON.parse(JSON.stringify(report(sales))));
    expect(sales.every(({ at, readAt }) => at > readAt && at >= Date.parse(plan.startsAt) && at <= Date.parse(plan.endsAt))).toBe(true);
  });

  it('is told the same way on the page and in Accuracy, with the reasons for its misses', () => {
    const { large, groups } = JSON.parse(read('result.json'));
    const { from, minSales, share } = JSON.parse(read('plan.json')).rules.large;
    expect(laterRules).toEqual({ from, minSales, share, within: rules.within });
    expect(m.laterCheck).toEqual({ from, sales: large.sales, pools: large.pools, within: large.within });
    const accuracy = readFileSync('docs/ACCURACY.md', 'utf8');
    for (const { sales, pools, within, withinBefore } of groups) expect(accuracy).toContain(`| ${sales} | ${pools} | ${within} | ${withinBefore} |`);
    expect(accuracy).toContain(`${large.within} within 3 pp against ${large.withinBefore}`);
    expect(readFileSync('README.md', 'utf8')).toContain(`${large.within} of ${large.sales} sales across ${large.pools} pools`);

    const scored = (JSON.parse(read('sales.json')) as ForwardSale[]).map((item) => {
      const [held, extra] = [item.quoteHeld / 1e9, item.quoteVirtual / 1e9];
      return { ...item, ...scoreSale(item), extra, size: (2 * held + extra) * item.solUsd / item.reserveUsd, floor: 17.58 * item.solUsd };
    }).filter(({ valueUsd }) => valueUsd >= rules.saleUsd[0] && valueUsd <= rules.saleUsd[1]);
    const near = ({ miss }: { miss: number }) => Math.abs(miss) <= rules.within;
    const replay = scored.map(s => ({ ...s, estimate: saleEstimate({ ...s, dex: 'pumpswap' }, s.valueUsd) }));
    const issued = replay.filter(s => s.estimate.returnUsd != null);
    expect([replay.length, new Set(replay.map(s => s.pool)).size, issued.length, issued.filter(near).length]).toEqual([514, 112, 511, 495]);
    for (const s of issued) expect(s.estimate.returnUsd! / s.valueUsd).toBeCloseTo(1 - s.cut, 12);
    const kept = issued.filter(s => s.cut >= from);
    expect([kept.length, new Set(kept.map(s => s.pool)).size, kept.filter(near).length]).toEqual([15, 11, 10]);
    const misses = scored.filter((item) => item.cut >= from && !near(item));
    const [negative, changed] = [misses.filter(({ extra }) => extra < 0), misses.filter(({ extra }) => extra > 0)];
    expect({ negative: negative.length, changed: changed.length }).toEqual(laterMisses);
    expect(negative.every(({ reserveUsd, floor, cut }) => reserveUsd < floor && cut === 1)).toBe(true);
    expect(changed.every(({ size }) => Math.abs(size - 1) > 0.15)).toBe(true);
    const quoted = scored.filter(({ solIsBase, extra }) => !solIsBase && extra > 0);
    const [steady, moved] = [quoted.filter(({ size }) => Math.abs(size - 1) < 0.15), quoted.filter(({ size }) => Math.abs(size - 1) >= 0.15)];
    expect(accuracy).toContain(`${steady.filter(near).length} of ${steady.length} were within 3 pp when the reserve differed by less than 15%. At larger differences, ${moved.filter(near).length} of ${moved.length}`);
  });
});
