import { describe, expect, it } from 'vitest';
import { scoreForward } from '../scripts/score-v016.ts';

// S = $1,000 at the event price. The reading implies $2,000 of effective SOL and $1,121 held.
function sale(index: number) {
  return {
    pool: 'p' + index % 10, tx: 't' + index, eventIndex: 0, solIsBase: false,
    at: 900001, readAt: 1, reserveUsd: 3121, solUsd: 50,
    baseReserve: 100000, baseIn: 50000, quoteHeld: 22.42e9, quoteVirtual: 17.58e9, paid: 13333333333,
  };
}
const batch = Array.from({ length: 100 }, (_, i) => sale(i));
const quality = { picked: 100, missing: 0, polls: 228, expectedPolls: 240, incompleteSweeps: 1 };

describe('paired comparison at the same nominal size', () => {
  it('separates meeting the target from beating the baseline and checks quality at its limits', () => {
    expect(scoreForward(batch, quality).checks.smaller).toBe(false);
    const mixed = [...batch, { ...sale(100), reserveUsd: 50000 }];
    const result = scoreForward(mixed, { ...quality, picked: 101 });
    expect(result.answer).toBe('passed');
    expect(result.superiority).toBe(false);
    expect(result.primary).toMatchObject({ sales: 100, pools: 10, meanPoolGain: 0, v016: { within: 100 } });
    expect(result.ageMinutes.at(-1)?.sales).toBe(101);
    expect(result.groups.map(group => group.candidate.sales)).toEqual([1, 0, 100, 0]);
    expect(scoreForward(batch, { ...quality, polls: 227 }).answer).toBe('failed');
    expect(scoreForward(batch, { ...quality, incompleteSweeps: 2 }).answer).toBe('failed');
    expect(scoreForward(batch, { ...quality, picked: 106, missing: 6 }).answer).toBe('failed');
    expect(scoreForward(batch.slice(1), { ...quality, missing: 1 }).answer).toBe('not enough data');
    expect(scoreForward(batch.map(row => ({ ...row, pool: 'p' })), quality).answer).toBe('not enough data');
    const concentrated = batch.map((row, i) => i < 25 ? { ...row, pool: 'p0' } : row);
    expect(scoreForward(concentrated, quality).checks.concentration).toBe(false);
  });

  it('retains withdrawn estimates, even when the old zero was within tolerance', () => {
    const rows = batch.map((row, i) => i < 6 ? { ...row, reserveUsd: 878, paid: 0.5e9 } : row);
    const result = scoreForward(rows, quality);
    expect(result.primary).toMatchObject({
      lost: 6, gained: 0, v015: { within: 100 }, v016: { within: 94, coverage: 0.94, hitRate: 0.94, accuracyWhenIssued: 1 },
    });
    expect(result.candidateLarge.sales).toBe(94);
    expect(result.transitions.find(t => t.baselineLarge && t.candidateLarge === null)?.sales).toBe(6);
    expect(result.groups[3].baseline.sales).toBe(6);
    expect(result.answer).toBe('failed');
  });

  it('uses signed pre-fee errors, inclusive tolerance and unchanged cohorts when only payouts change', () => {
    // Effective quote $3,000, estimated return $750. Two reference payouts differ by exactly $30.
    const first = { ...sale(0), reserveUsd: 5121, paid: 14.4e9 };
    const second = { ...first, eventIndex: 1, paid: 15.6e9 };
    const stats = scoreForward([first, second], { ...quality, picked: 1 }).primary;
    expect(stats.sales).toBe(2);
    expect(stats.v016.within).toBe(2);
    expect(stats.v016.usd.over.sum).toBeCloseTo(30);
    expect(stats.v016.usd.under.sum).toBeCloseTo(-30);
    expect(stats.v016.percentagePoints.p90Absolute).toBeCloseTo(3);
    expect(scoreForward([{ ...first, paid: first.paid - 1 }], { ...quality, picked: 1 }).primary.v016.within).toBe(0);
    expect(() => scoreForward([first, first], { ...quality, picked: 1 })).toThrow(/Duplicate/);
  });

  it('compares cadence on the same sale and rejects newer or expired sparse readings', () => {
    const row = { ...sale(0), at: 18_000_001, readAt: 18_000_000 };
    const sparse = { reserveUsd: 878, solUsd: 50, readAt: 1 };
    const compare = (readAt: number) => scoreForward([{ ...row, sparse: { ...sparse, readAt } }], { ...quality, picked: 1 });
    expect(compare(1).cadence[1]).toMatchObject({ sales: 1, sparse: { v015: { within: 0 }, v016: { unavailable: 1 } },
      frequent: { v016: { within: 1 } }, paired: { sales: 0 } });
    expect(() => compare(0)).toThrow(/sparse/);
    expect(() => compare(row.at)).toThrow(/sparse/);
  });

  it('reports out-of-range sales, small haircuts and empty denominators', () => {
    const result = scoreForward([{ ...sale(0), baseIn: 1000 }, { ...sale(1), reserveUsd: 50000 }], { ...quality, picked: 2 });
    expect(result.collected.outsideRange).toBe(1);
    expect(result.small.sales).toBe(1);
    expect(result.primary.v016.hitRate).toBeNull();
    expect(result.primary.v016.usd.worstAbsolute).toBeNull();
  });

  it.each([{ at: 1 }, { at: 0 }, { at: 900002 }, { solUsd: NaN }, { reserveUsd: -1 }, { solIsBase: true }, { paid: NaN }])(
    'rejects invalid evidence %o', patch => {
      expect(() => scoreForward([{ ...sale(1), ...patch }], { ...quality, picked: 1 })).toThrow();
    });
});
