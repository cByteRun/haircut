import { haircutOf, saleEstimate, saleEstimateV015 } from '../shared/exit-cost.ts';
import { methodology } from '../shared/methodology.ts';
import { rules, scoreSale, type ForwardSale } from './forward-check.ts';

const limits = methodology.forwardCheck;
export const forwardCriteria = {
  ...limits,
  groups: rules.groups,
  subject: 'PumpSwap with SOL as quote. Compare pre-fee estimates at the same retrospective dollar size.',
  primary: 'Use the v0.15 haircut for entry. Missing estimates count against hits and coverage.',
  quality: 'Limit missing references per picked transaction and pool, and incomplete sweeps per scheduled pool-hour separately. Require poll coverage.',
  target: 'Require sample size, quality, primary hit rate, pool concentration, primary and overall coverage and no excessive drop below the cutoff with at least one smaller observation.',
  superiority: 'Require the target, data below the cutoff and strictly more primary hits both overall and with equal weight per pool.',
} as const;

type Event = ForwardSale & { eventIndex: number; stratum?: string; sparse?: Pick<ForwardSale, 'reserveUsd' | 'solUsd' | 'readAt'> | null };
type Quality = { picked: number; missing: number; polls: number; expectedPolls: number; incompleteSweeps: number };
const ratio = (n: number, d: number) => d ? n / d : null;

function compare(sale: Event) {
  const { pool, readAt, at, reserveUsd, solUsd, paid, baseIn, baseReserve, quoteHeld, quoteVirtual } = sale;
  const ageMinutes = (at - readAt) / 60000;
  if (!sale.tx || !pool || !Number.isSafeInteger(sale.eventIndex) || sale.eventIndex < 0 || sale.solIsBase !== false)
    throw new Error('Expected an indexed PumpSwap sale with SOL as quote.');
  if (![readAt, at, reserveUsd, solUsd].every(Number.isFinite) || !(ageMinutes > 0 && ageMinutes <= limits.maxAgeMinutes)
    || reserveUsd < 0 || solUsd <= 0) throw new Error('Invalid pre-sale reading.');
  if (![paid, baseIn, baseReserve, quoteHeld, quoteVirtual, quoteHeld + quoteVirtual].every(Number.isSafeInteger)
    || paid < 0 || baseIn <= 0 || baseReserve <= 0 || quoteHeld < paid || !(quoteHeld + quoteVirtual > 0))
    throw new Error('Invalid reference event.');

  // The event sets S retrospectively. Only the reading and S reach the candidate.
  const { valueUsd, cut, miss } = scoreSale(sale);
  const estimate = saleEstimate({ dex: 'pumpswap', reserveUsd, solUsd }, valueUsd);
  const candidateCut = haircutOf(estimate);
  const candidateMiss = candidateCut == null ? null : miss + (cut - candidateCut);
  const prior = sale.sparse;
  if (prior && (![prior.readAt, prior.reserveUsd, prior.solUsd].every(Number.isFinite) || prior.readAt > readAt
    || at - prior.readAt > methodology.collection.everyMinutes * 60000 || prior.reserveUsd < 0 || prior.solUsd <= 0))
    throw new Error('Invalid sparse reading.');
  const sparseMiss = (estimate: typeof saleEstimate) => {
    if (!prior) return null;
    const result = estimate({ dex: 'pumpswap', reserveUsd: prior.reserveUsd, solUsd: prior.solUsd }, valueUsd);
    return result.returnUsd == null ? null : result.returnUsd / valueUsd - (1 - cut - miss);
  };
  return { pool, ageMinutes, valueUsd, cut, miss, candidateCut, candidateMiss, stratum: sale.stratum,
    sparseOld: sparseMiss(saleEstimateV015), sparseNew: sparseMiss(saleEstimate) };
}

type Row = ReturnType<typeof compare>;
const hit = (miss: number | null) => miss != null && Math.abs(miss) <= limits.within + Number.EPSILON;

function errors(values: number[]) {
  const absolute = values.map(Math.abs).sort((a, b) => a - b);
  const n = absolute.length;
  const over = values.filter(x => x > 0);
  const under = values.filter(x => x < 0);
  const total = (list: number[]) => list.reduce((sum, value) => sum + value, 0);
  return {
    medianAbsolute: n ? (absolute[(n - 1) >> 1] + absolute[n >> 1]) / 2 : null,
    p90Absolute: absolute[Math.ceil(n * 0.9) - 1] ?? null, worstAbsolute: absolute.at(-1) ?? null,
    over: { count: over.length, sum: total(over) }, under: { count: under.length, sum: total(under) },
  };
}

function measure(rows: Row[], key: 'miss' | 'candidateMiss' | 'sparseOld' | 'sparseNew') {
  const within = rows.filter(row => hit(row[key])).length;
  const issued = rows.filter(row => row[key] != null);
  return {
    within, issued: issued.length, unavailable: rows.length - issued.length,
    hitRate: ratio(within, rows.length), accuracyWhenIssued: ratio(within, issued.length), coverage: ratio(issued.length, rows.length),
    percentagePoints: errors(issued.map(row => row[key]! * 100)), usd: errors(issued.map(row => row[key]! * row.valueUsd)),
  };
}

function summary(rows: Row[]) {
  return {
    sales: rows.length, pools: new Set(rows.map(row => row.pool)).size,
    v015: measure(rows, 'miss'), v016: measure(rows, 'candidateMiss'),
    gained: rows.filter(row => !hit(row.miss) && hit(row.candidateMiss)).length,
    lost: rows.filter(row => hit(row.miss) && !hit(row.candidateMiss)).length,
  };
}

function cohort(rows: Row[]) {
  const byPool = [...Map.groupBy(rows, row => row.pool)].map(([pool, part]) => ({ pool, ...summary(part) }))
    .sort((a, b) => b.sales - a.sales || (a.pool < b.pool ? -1 : 1));
  const largest = byPool[0];
  return {
    ...summary(rows), byPool,
    dominant: largest ? { pool: largest.pool, sales: largest.sales, share: largest.sales / rows.length } : null,
    meanPoolGain: ratio(byPool.reduce((sum, part) => sum + (part.gained - part.lost) / part.sales, 0), byPool.length),
  };
}

function cadencePairs(part: Row[]) {
  const paired = part.filter(r => r.sparseNew != null && r.candidateMiss != null);
  return {
    sales: paired.length, pools: new Set(paired.map(r => r.pool)).size,
    sparseV016: measure(paired, 'sparseNew'), frequentV016: measure(paired, 'candidateMiss'),
    gained: paired.filter(r => !hit(r.sparseNew) && hit(r.candidateMiss)).length,
    lost: paired.filter(r => hit(r.sparseNew) && !hit(r.candidateMiss)).length,
  };
}

export function scoreForward(sales: Event[], quality: Quality) {
  const { picked, missing, polls, expectedPolls, incompleteSweeps } = quality;
  const poolHours = expectedPolls * methodology.forwardCollection.intervalMinutes / 60;
  const trades = new Set(sales.map(row => JSON.stringify([row.tx, row.pool])));
  const events = new Set(sales.map(row => JSON.stringify([row.tx, row.pool, row.eventIndex])));
  if (events.size !== sales.length) throw new Error('Duplicate event.');
  if (![picked, missing, polls, expectedPolls, incompleteSweeps].every(n => Number.isSafeInteger(n) && n >= 0)
    || trades.size + missing !== picked || polls > expectedPolls) throw new Error('Inconsistent collection counts.');

  const rows = sales.map(compare).filter(({ valueUsd }) => valueUsd >= limits.saleUsd[0] && valueUsd <= limits.saleUsd[1]);
  const primary = cohort(rows.filter(row => row.cut >= limits.from));
  const candidateLarge = cohort(rows.filter(row => row.candidateCut != null && row.candidateCut >= limits.from));
  const small = summary(rows.filter(row => row.cut < limits.from));
  const all = cohort(rows);
  const checks = {
    size: primary.sales >= limits.minSales && primary.pools >= limits.minPools,
    hits: primary.v016.hitRate != null && primary.v016.hitRate >= limits.share,
    concentration: primary.dominant != null && primary.dominant.share <= limits.maxPoolShare,
    coverage: (primary.v016.coverage ?? 0) >= limits.minCoverage && (all.v016.coverage ?? 0) >= limits.minCoverage,
    smaller: small.sales > 0 && small.lost - small.gained <= limits.maxSmallDrop * small.sales,
    references: picked > 0 && missing <= picked * limits.maxMissing,
    readings: expectedPolls > 0 && polls >= expectedPolls * limits.minCoverage,
    sweeps: poolHours > 0 && incompleteSweeps <= poolHours * limits.maxMissing,
  };
  const answer = !checks.size ? 'not enough data' : Object.values(checks).every(Boolean) ? 'passed' : 'failed';
  const inGroup = (cut: number | null, low: number, high: number) => cut != null && cut >= low && (high === 1 || cut < high);
  return {
    methodology: methodology.version, criteria: forwardCriteria, answer, checks,
    superiority: answer === 'passed' && small.sales > 0 && primary.gained > primary.lost && primary.meanPoolGain! > 0,
    collected: { ...quality, poolHours, events: sales.length, outsideRange: sales.length - rows.length, solIsBase: false },
    all, primary, candidateLarge, small,
    cadence: [rows, rows.filter(r => r.cut >= limits.from)].map((part, i) => ({
      group: i ? 'primary' : 'all', sales: part.length, pools: new Set(part.map(r => r.pool)).size,
      sparse: { v015: measure(part, 'sparseOld'), v016: measure(part, 'sparseNew') },
      frequent: summary(part),
      paired: cadencePairs(part),
    })),
    byStratum: [...Map.groupBy(rows, row => row.stratum)].map(([stratum, part]) => ({
      stratum: stratum ?? null, all: summary(part), primary: summary(part.filter(row => row.cut >= limits.from)),
    })),
    groups: rules.groups.map(([from, to]) => ({
      from, to, baseline: summary(rows.filter(row => inGroup(row.cut, from, to))),
      candidate: summary(rows.filter(row => inGroup(row.candidateCut, from, to))),
    })),
    transitions: [false, true].flatMap(baselineLarge => [false, true, null].map(candidateLarge => ({
      baselineLarge, candidateLarge,
      ...summary(rows.filter(row => (row.cut >= limits.from) === baselineLarge
        && (row.candidateCut == null ? null : row.candidateCut >= limits.from) === candidateLarge)),
    }))),
    ageMinutes: Array.from({ length: Math.ceil(limits.maxAgeMinutes / methodology.forwardCollection.intervalMinutes) }, (_, i) => {
      const after = i * methodology.forwardCollection.intervalMinutes;
      const through = Math.min(after + methodology.forwardCollection.intervalMinutes, limits.maxAgeMinutes);
      return { after, through, ...summary(rows.filter(row => row.ageMinutes > after && row.ageMinutes <= through)) };
    }),
  };
}
