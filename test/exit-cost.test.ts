import { describe, expect, it } from 'vitest';
import { checkOf, bondingCurves, haircutOf, saleEstimate } from '../shared/exit-cost.ts';
import { plain } from '../shared/marks.ts';
import { methodology as m } from '../shared/methodology.ts';
import { fitsPost } from './post.ts';
import type { LiquidityFlow, State, TokenCase, TokenRow } from '../shared/types.ts';
import { baselineReturns, checkTexts, exitCase, exitStudy, sharpestCases, verdictOf } from '../server/lifecycle/exit-cost.ts';
import { liquidityFlow } from '../server/lifecycle/liquidity.ts';
import { cardPng, shareModel } from '../server/media/card.ts';
import { pastSolUsd } from '../server/universe/sol-price.ts';
import { readCases, replay } from '../scripts/cases.ts';

/** Exit cost, docs/ACCURACY.md#the-formula. Synthetic pools, plus the frozen real cases where named. */
const asOf = '2026-12-19T07:48:00.000Z';
const at = { asOf, snapshotId: 1 };
/** SOL at $100, so PumpSwap has $1,758 of virtual quote, and half of it is $879. */
const sol = 100;
const half = m.virtualReserve.sol / 2 * sol;
const pool = (dex: string, reserveUsd: number | null, solUsd: number | null = sol) => ({ dex, reserveUsd, solUsd });
const row = (mint: string, state: State, reserveUsd: number | null, dex = 'pumpswap') =>
  ({ mint, pool: `pool-${mint}`, dex, symbol: 'TEST', name: 'Test', image: null, state, score: 0, why: '', reason: 'Synthetic reason.', metrics: { reserveUsd, solUsd: sol, trades: { h24: 50 } } }) as unknown as TokenRow;
const flow = (patch: Partial<LiquidityFlow>) => ({ level: 'Steady', from: null, hours: null, reserveBefore: null, reserveNow: null, solBefore: sol, change: null, depth: null, lp: null, ...patch }) as LiquidityFlow;

describe('saleEstimate', () => {
  it('returns S·Q/(Q+S) with half the reserve as the quote side', () => {
    // Quote side $1,000, sale $1,000: half comes back and the price falls to a quarter.
    expect(saleEstimate(pool('raydium', 2000), 1000)).toMatchObject({ model: 'exact', returnUsd: 500, lossUsd: 500, lossShare: 0.5, priceDrop: 0.75 });
  });

  it('matches a swap that keeps x·y constant', () => {
    const [quote, tokens, price] = [6000, 3_000_000, 0.002];
    const sold = 1000 / price;
    expect(saleEstimate(pool('raydium', quote * 2), 1000).returnUsd).toBeCloseTo(quote - quote * tokens / (tokens + sold), 9);
  });

  it('prices PumpSwap against the virtual SOL too, and never pays that SOL out', () => {
    // $3,000 held and the virtual $1,758 price the sale. CoinGecko reports twice the held side plus half the virtual one.
    const [held, virtual] = [3000, half * 2];
    const reserve = 2 * (held + half);
    const swap = (saleUsd: number) => saleUsd * (held + virtual) / (held + virtual + saleUsd);
    expect(saleEstimate(pool('pumpswap', reserve), 1000).returnUsd).toBeCloseTo(swap(1000), 9);
    expect(saleEstimate(pool('pumpswap', reserve), 1000).priceDrop).toBeCloseTo(1 - ((held + virtual) / (held + virtual + 1000)) ** 2, 9);
    // A sale of $50,000 would be priced above what the pool holds.
    expect(swap(50000)).toBeGreaterThan(held);
    expect(saleEstimate(pool('pumpswap', reserve), 50000).returnUsd).toBeCloseTo(held, 9);
    // A model assumption cannot establish that the vault is empty.
    expect(saleEstimate(pool('pumpswap', 2 * half), 1000).returnUsd).toBeNull();
    expect(saleEstimate(pool('raydium', reserve), 1000).returnUsd).toBeCloseTo(1000 * reserve / 2 / (reserve / 2 + 1000), 9);
  });

  it('does not round a positive capped estimate to zero in the headline or post', () => {
    const token = row('tiny', 'Alive', 2 * half + 0.001);
    const read = exitCase(token, null, [], at);
    const card = shareModel({ exitCase: read, token } as unknown as TokenCase, 'exit')!;
    expect(plain(read.headline)).toContain('<$1');
    expect(plain(card.post.join(' '))).toContain('<$1');
  });

  it('is unavailable on PumpSwap without the price of SOL, and needs none elsewhere', () => {
    for (const price of [null, undefined, 0, Number.NaN]) expect(saleEstimate({ dex: 'pumpswap', reserveUsd: 50000, solUsd: price })).toMatchObject({ model: 'none', returnUsd: null });
    expect(saleEstimate(pool('raydium', 50000, null)).returnUsd).not.toBeNull();
    const read = exitCase({ ...row('x', 'Alive', 50000), metrics: { ...row('x', 'Alive', 50000).metrics, solUsd: null } }, null, [], at);
    expect(read).toMatchObject({ solUsd: null, check: null, now: { returnUsd: null } });
    expect(plain(read.headline)).toMatch(/unavailable/);
  });

  it('never returns more than the quote side or the position, and falls as the reserve falls', () => {
    for (const dex of ['raydium', 'pumpswap']) {
      let last = Infinity;
      for (const reserve of [1e7, 1e5, 1e4, 3e3, 10, 0]) {
        const { returnUsd } = saleEstimate(pool(dex, reserve));
        if (dex === 'pumpswap' && reserve <= 2 * half) {
          expect(returnUsd).toBeNull();
          continue;
        }
        expect(returnUsd!).toBeLessThanOrEqual(Math.min(reserve / 2, m.exitCost.saleUsd));
        if (last > 0) expect(returnUsd!).toBeLessThan(last);
        last = returnUsd!;
      }
    }
  });

  it('is unavailable on a launch curve and without a reserve, and a rough guide on other pools', () => {
    for (const dex of bondingCurves) expect(saleEstimate(pool(dex, 50000))).toMatchObject({ model: 'curve', returnUsd: null });
    for (const reserve of [null, Number.NaN, -1]) expect(saleEstimate(pool('pumpswap', reserve))).toMatchObject({ model: 'none', returnUsd: null });
    expect(saleEstimate(pool('orca', 50000)).model).toBe('rough');
  });
});

describe('verdictOf', () => {
  it('folds seven states and the pool reading into one verdict, first rule first', () => {
    const removed = flow({ level: 'Outflow', lp: 'removed' });
    expect(verdictOf(row('a', 'Zombie', 1e6), removed)).toEqual({ verdict: 'Dead', code: 'ZOMBIE' });
    expect(verdictOf(row('a', 'Dormant', 1e6))).toEqual({ verdict: 'Dead', code: 'DORMANT' });
    expect(verdictOf(row('a', 'Unknown', 1e6), removed)).toEqual({ verdict: 'Unknown', code: 'UNKNOWN' });
    expect(verdictOf(row('a', 'Golden', 1e6), removed)).toEqual({ verdict: 'Draining', code: 'LP_REMOVED' });
    expect(verdictOf(row('a', 'Alive', 1e6), flow({ level: 'Outflow' }))).toEqual({ verdict: 'Draining', code: 'OUTFLOW' });
    expect(verdictOf(row('a', 'Declining', 1e6))).toEqual({ verdict: 'Draining', code: 'DECLINING' });
    for (const state of ['Golden', 'Alive', 'Reviving'] as const) expect(verdictOf(row('a', state, 1e6)).verdict).toBe('Healthy');
  });

  it('calls a trading pool a trap only past the Low exit limit', () => {
    const limit = m.exitCost.saleUsd / m.exit.medium;
    expect(verdictOf(row('a', 'Alive', limit)).code).toBe('HEALTHY');
    expect(verdictOf(row('a', 'Alive', limit - 1)).code).toBe('THIN');
    expect(verdictOf(row('a', 'Alive', limit - 1, 'pump-fun')).code).toBe('HEALTHY');
  });
});

describe('baseline', () => {
  const active = Array.from({ length: m.exitCost.baselinePools + 40 }, (_, index) => row(`m${index}`, 'Alive', 2000 + index * 1000));

  it('picks pools by state and pool type, never by depth', () => {
    const shallow = row('shallow', 'Alive', 1800);
    const outside = [row('z', 'Zombie', 5e6), row('d', 'Declining', 5e6), row('u', 'Unknown', 5e6), row('o', 'Alive', 5e6, 'orca'), row('c', 'Alive', 5e6, 'pump-fun'), row('n', 'Alive', null)];
    expect(baselineReturns([shallow, row('ambiguous', 'Alive', 1000), ...outside], asOf)).toEqual([saleEstimate(pool('pumpswap', 1800)).returnUsd]);
  });

  it('draws the same sample in any order, capped at baselinePools', () => {
    const sample = baselineReturns(active, asOf);
    expect(sample).toHaveLength(m.exitCost.baselinePools);
    expect(baselineReturns([...active].reverse(), asOf)).toEqual(sample);
  });

  it('counts how many pools return more, and shows nothing below minPools', () => {
    const returns = baselineReturns(active, asOf);
    const read = exitCase(row('x', 'Alive', 20000), null, returns, at);
    expect(read.baseline).toMatchObject({ pools: returns.length, better: returns.filter((value) => value > read.now.returnUsd!).length });
    const few = exitCase(row('x', 'Alive', 20000), null, returns.slice(0, m.exitCost.minPools - 1), at);
    expect(few.baseline).toBeNull();
    expect(few.compare).toBeNull();
  });
});

describe('cases and study', () => {
  const drained = (mint: string, before: number, now: number, state: State = 'Alive') =>
    exitCase(row(mint, state, now), flow({ level: 'Outflow', from: '2026-12-19T01:48:00.000Z', hours: 6, reserveBefore: before, reserveNow: now, change: now / before - 1 }), [], at);

  it('ranks draining and dead pools by the dollars a sale lost, and leaves healthy and unread ones out', () => {
    const list = [drained('small', 20000, 18000), drained('large', 20000, 2000), exitCase(row('fine', 'Alive', 1e6), flow({}), [], at), exitCase(row('new', 'Zombie', 10), null, [], at)];
    expect(sharpestCases(list).map((item) => item.mint)).toEqual(['large', 'small']);
    expect(plain(list[1].headline)).toMatch(/\$1,?000/);
  });

  it('compares active with dead pools, and gives no study on a thin sample', () => {
    const many = (state: State, reserve: number, count: number = m.exitCost.minPools) => Array.from({ length: count }, (_, index) => row(`${state}${index}`, state, reserve));
    const study = exitStudy([...many('Alive', 40000), ...many('Dormant', 1800)], at)!;
    expect(study.groups.map((group) => [group.key, group.pools, group.underHalf])).toEqual([['active', m.exitCost.minPools, 0], ['dead', m.exitCost.minPools, m.exitCost.minPools]]);
    expect(exitStudy([...many('Alive', 40000), ...many('Dormant', 1800, m.exitCost.minPools - 1)], at)).toBeNull();
  });
});

describe('the check against executed sales', () => {
  const level = (dex: string, saleUsd: number, reserve: number | null) => checkOf(dex, saleEstimate(pool(dex, reserve), saleUsd))?.level ?? null;

  it('follows the haircut shown, and claims nothing outside the sales compared', () => {
    expect([level('pumpswap', 1000, 1e6), level('pumpswap', 1000, 20000), level('pumpswap', 1000, 3400)]).toEqual(['checked', 'checked', 'few']);
    expect([level('raydium', 1000, 1e6), level('pumpswap', 50, 1e6), level('pumpswap', 9000, 1e6)]).toEqual(['none', 'none', 'none']);
    expect(level('pumpswap', 1000, null)).toBeNull();
  });

  it('says how few sales stand behind a large haircut', () => {
    const { check } = exitCase(row('x', 'Alive', 3400), null, [], { asOf: '2026-12-19T07:48:00.000Z', snapshotId: 1 });
    expect(check).toMatchObject({ level: 'few' });
    const { sales } = m.salesCheck;
    expect(check!.text.startsWith(`Only ${m.salesCheck.groups.at(-1)!.sales} of ${sales.toLocaleString('en-US')} `)).toBe(true);
    // Then what the reserves of trading pools say. A pool without trades gets no such support.
    expect(check!.text).toContain(`In ${m.poolCheck.within} of ${m.poolCheck.pools} trading PumpSwap pools`);
    const idle = exitCase({ ...row('x', 'Dormant', 3400), metrics: { ...row('x', 'Dormant', 3400).metrics, trades: { h24: 0 } } }, null, [], at);
    expect(idle.check!.text).not.toMatch(/on chain/);
    // Later sales are named for every large haircut, and for no small one.
    const later = `In ${m.laterCheck.within} of ${m.laterCheck.sales} later sales`;
    expect([check!.text.includes(later), idle.check!.text.includes(later)]).toEqual([true, true]);
    expect(exitCase(row('x', 'Alive', 20000), null, [], at).check!.text).not.toContain('later sales');
    const { groups, outside } = checkTexts('pumpswap', 's');
    expect([...groups, outside].map((text) => text.includes(later))).toEqual([false, false, true, false]);
  });
});

describe('frozen real cases', () => {
  for (const c of readCases()) {
    const { state, score, why } = replay(c);
    const token = { ...row(c.token.mint, state, c.metrics.reserveUsd, c.token.dex), pool: c.token.pool, symbol: c.token.symbol, name: c.token.name, score, why, metrics: { ...c.metrics, solUsd: pastSolUsd(Date.parse(c.snapshot.asOf)) } };
    const before = c.flowBefore ? { pool: c.token.pool, dex: c.token.dex, metrics: { ...c.flowBefore.metrics, solUsd: pastSolUsd(Date.parse(c.flowBefore.asOf)) }, asOf: new Date(c.flowBefore.asOf) } : null;
    const reading = liquidityFlow(token, before, new Date(c.snapshot.asOf), 's');
    const read = exitCase(token, reading, [], { asOf: c.snapshot.asOf, snapshotId: c.snapshot.id });

    it(`${c.id} ${c.token.symbol} has a verdict with its reason, and its X draft fits`, async () => {
      expect(read.headline && read.why && read.caveat).toBeTruthy();
      expect(`${read.headline} ${read.why}`).not.toMatch(/undefined|NaN|\{\{/);
      const view = { exitCase: read, token, flow: reading, who: { window: null, groups: [], points: [] } } as unknown as TokenCase;
      const card = shareModel(view, 'exit');
      const png = await cardPng(view, 'exit');
      if (read.now.returnUsd == null) return expect([card, png]).toEqual([null, null]);
      expect(fitsPost(card!.post)).toBe(true);
      expect(card!.post.join(' ')).toMatch(/Estimate/);
      expect(png!.subarray(1, 4).toString()).toBe('PNG');
      expect(png!.length).toBeGreaterThan(8000);
    });
  }
});

describe('haircut', () => {
  it('is the share of the sale that does not come back', () => {
    // $1,000 into a $2,000 reserve: Q = 1,000, so half returns.
    expect(haircutOf(saleEstimate(pool('raydium', 2000)))).toBeCloseTo(0.5, 12);
    expect(haircutOf(saleEstimate(pool('pumpswap', 0)))).toBeNull();
  });
  it('is unavailable without a return', () => {
    expect(haircutOf(saleEstimate(pool('pumpswap', null)))).toBeNull();
    expect(haircutOf(saleEstimate(pool('pump-fun', 2000)))).toBeNull();
  });
});
