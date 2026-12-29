import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { forwardDir, report, rules, scoreSale, type ForwardSale } from '../scripts/forward-check.ts';

/** The check on later sales: its scoring on synthetic sales, and, once it has run, the published result. */
const solUsd = 50;
const virtual = m.virtualReserve.sol * 1e9;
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
});
