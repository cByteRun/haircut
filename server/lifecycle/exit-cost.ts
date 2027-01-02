import { createHash } from 'node:crypto';
import { methodology as m } from '../../shared/methodology.ts';
import type { ExitCase, ExitStudy, LiquidityFlow, SaleCheck, SaleChecks, SaleEstimate, State, TokenRow, Verdict } from '../../shared/types.ts';
import { constants } from '../copy/narratives.ts';
import { say, slot, type Slots } from '../copy/render.ts';
import { exitLevel } from '../exit.ts';
import { checkOf, constantProduct, haircutOf, onCurve, saleEstimate } from '../../shared/exit-cost.ts';

/**
 * Exit cost, docs/ACCURACY.md#the-formula. Pure functions: what a sale returns from a pool, the verdict a reader sees,
 * and the comparison with active pools of the same snapshot. No state rule reads any of this.
 */

const dollars = (value: number | null | undefined) => slot.usd(value == null || value < 0.5 ? value : Math.round(value));

const deadStates = new Set<State>(['Zombie', 'Dormant']);
const activeStates = new Set<State>(['Golden', 'Alive', 'Reviving']);
type VerdictCode = 'ZOMBIE' | 'DORMANT' | 'LP_REMOVED' | 'OUTFLOW' | 'DECLINING' | 'THIN' | 'HEALTHY' | 'UNKNOWN';

/** Seven states and the pool reading folded into one answer. The first rule that matches wins. */
export function verdictOf(row: Pick<TokenRow, 'state' | 'dex' | 'metrics'>, flow?: LiquidityFlow | null): { verdict: Verdict; code: VerdictCode } {
  if (row.state === 'Zombie') return { verdict: 'Dead', code: 'ZOMBIE' };
  if (row.state === 'Dormant') return { verdict: 'Dead', code: 'DORMANT' };
  if (row.state === 'Unknown') return { verdict: 'Unknown', code: 'UNKNOWN' };
  if (flow?.lp === 'removed') return { verdict: 'Draining', code: 'LP_REMOVED' };
  if (flow?.level === 'Outflow') return { verdict: 'Draining', code: 'OUTFLOW' };
  if (row.state === 'Declining') return { verdict: 'Draining', code: 'DECLINING' };
  const reserve = row.metrics.reserveUsd;
  if (!onCurve(row.dex) && reserve && exitLevel(m.exitCost.saleUsd / reserve) === 'Low') return { verdict: 'Draining', code: 'THIN' };
  return { verdict: 'Healthy', code: 'HEALTHY' };
}

const quantile = (sorted: number[], q: number) => {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
};
const returnsOf = (rows: TokenRow[]) => rows.flatMap((row) => {
  const sale = saleEstimate({ dex: row.dex, ...row.metrics });
  return sale.model === 'exact' ? [sale.returnUsd!] : [];
}).sort((a, b) => a - b);

/**
 * Returns of the baseline: active constant-product pools of the snapshot. Past `baselinePools`, a sample ordered by the
 * SHA-256 of mint and snapshot time, so anyone can draw the same one. Selected by state, never by depth.
 */
export function baselineReturns(rows: TokenRow[], asOf: string): number[] {
  const pools = rows.filter((row) => activeStates.has(row.state) && constantProduct(row.dex) && row.metrics.reserveUsd != null);
  const order = (row: TokenRow) => createHash('sha256').update(`${row.mint}|${asOf}`).digest('hex');
  const sample = pools.length <= m.exitCost.baselinePools ? pools
    : pools.map((row) => ({ row, key: order(row) })).sort((a, b) => (a.key < b.key ? -1 : 1)).slice(0, m.exitCost.baselinePools).map(({ row }) => row);
  return returnsOf(sample);
}

const share = (value: number) => `${Math.round(value * 100)}%`;
type CheckGroup = (typeof m.salesCheck.groups)[number];
const checkSlots = (group: CheckGroup | null): Slots => ({
  check_all: slot.count(m.salesCheck.sales), check_points: slot.text(`${m.salesCheck.points * 100} percentage points`), check_sales: slot.count(group?.sales), check_within: slot.count(group?.within),
  later_within: slot.count(m.laterCheck.within), later_n: slot.count(m.laterCheck.sales), later_pools: slot.count(m.laterCheck.pools),
  pool_within: slot.count(m.poolCheck.within), pool_n: slot.count(m.poolCheck.pools), check_size: slot.text(m.salesCheck.saleUsd.map((value) => `$${value.toLocaleString('en-US')}`).join(' to ')),
  check_range: slot.text(group && (group.from === 0 ? `below ${share(group.to)}` : group.to === 1 ? `of ${share(group.from)} or more` : `of ${share(group.from)} to ${share(group.to)}`)),
});

/** Sales made later are named for every large haircut, at any size and with or without trades: they are where the estimate missed. */
const laterCode = (group: CheckGroup | null) => (group && group.from >= m.laterCheck.from ? 'EXIT_CHECK_LATER' : null);
const sentences = (codes: (string | null)[], group: CheckGroup | null, seed: string) => codes.map((code) => code && say(code, 'exit_case', checkSlots(group), seed)).filter(Boolean).join(' ');

/** The sentence beside an estimate: how executed sales with a like haircut turned out, then pools on chain and later sales for a large one. */
function saleCheck({ dex, metrics }: TokenRow, sale: SaleEstimate, seed: string): SaleCheck | null {
  const check = checkOf(dex, sale);
  if (!check) return null;
  const { group, level } = check;
  const { poolCheck } = m;
  // Pools without a trade in 24h did worse, docs/ACCURACY.md#large-haircuts, so this sentence is not for them.
  const onChain = dex === poolCheck.dex && sale.saleUsd === poolCheck.saleUsd && haircutOf(sale)! >= poolCheck.from && metrics.trades?.h24! > 0;
  return { level, onChain, text: sentences([`EXIT_CHECK_${level.toUpperCase()}`, onChain ? 'EXIT_CHECK_POOLS' : null, laterCode(group)], group, seed) };
}

/** The same sentence for any size a reader picks: one for each group of `salesCheck`, and one for a sale outside its sizes or its DEX. */
export function checkTexts(dex: string, seed: string): SaleChecks {
  const { groups, few } = m.salesCheck;
  const text = (code: string, group: CheckGroup | null) => sentences([code, laterCode(group)], group, seed);
  return {
    groups: groups.map((group) => text(group.sales < few ? 'EXIT_CHECK_FEW' : 'EXIT_CHECK_CHECKED', group)),
    outside: text(dex === m.salesCheck.dex ? 'EXIT_CHECK_SIZE' : 'EXIT_CHECK_NONE', null),
  };
}

/** One token as an exit case, with every sentence it shows. */
export function exitCase(row: TokenRow, flow: LiquidityFlow | null | undefined, baseline: number[], at: { asOf: string; snapshotId: number | null }): ExitCase {
  const seed = `${row.mint}|${at.asOf}|exit-case`;
  const reserve = row.metrics.reserveUsd;
  const solUsd = row.metrics.solUsd ?? null;
  const now = saleEstimate({ dex: row.dex, reserveUsd: reserve, solUsd });
  const { verdict, code } = verdictOf(row, flow);
  // A pool without a SOL price now is not quoted in SOL, so it had none six hours earlier either.
  const earlier = flow?.reserveBefore == null ? null : { dex: row.dex, reserveUsd: flow.reserveBefore, solUsd: solUsd && flow.solBefore };
  const before = flow?.from && flow.hours != null && earlier
    ? { at: flow.from, hours: flow.hours, reserveUsd: earlier.reserveUsd, solUsd: earlier.solUsd, sale: saleEstimate(earlier) } : null;
  const compared = now.returnUsd != null && baseline.length >= m.exitCost.minPools
    ? { pools: baseline.length, better: baseline.filter((value) => value > now.returnUsd!).length, medianUsd: quantile(baseline, 0.5) } : null;
  const then = before?.sale.returnUsd ?? null;
  const step = then == null || now.returnUsd == null ? null : Math.round(now.returnUsd) - Math.round(then);
  const slots: Slots = {
    ...constants, ticker: slot.ticker(row.symbol || row.mint.slice(0, 6)), now: dollars(now.returnUsd), before: dollars(then), drop: slot.pct(now.priceDrop),
    hours: slot.text(before ? `${Math.round(before.hours)}h` : null), score: slot.count(row.score), reason: slot.text(row.why || row.reason),
    share: slot.pct(reserve ? m.exitCost.saleUsd / reserve : null), depth: slot.pct(flow?.depth == null ? null : Math.abs(flow.depth)),
    change: slot.pct(flow?.change == null ? null : Math.abs(flow.change)), reserve_before: slot.usd(flow?.reserveBefore), reserve_now: slot.usd(reserve),
    better: slot.count(compared?.better), pools: slot.count(compared?.pools), median: dollars(compared?.medianUsd),
  };
  const headline = now.model === 'curve' ? 'EXIT_CASE_CURVE' : now.returnUsd == null ? 'EXIT_CASE_NONE'
    : step == null ? 'EXIT_CASE_NOW' : step < 0 ? 'EXIT_CASE_FELL' : step > 0 ? 'EXIT_CASE_ROSE' : 'EXIT_CASE_FLAT';
  const why = code !== 'HEALTHY' ? `VERDICT_${code}` : now.model === 'curve' ? 'VERDICT_HEALTHY_CURVE'
    : flow && flow.level !== 'Unknown' ? 'VERDICT_HEALTHY' : 'VERDICT_HEALTHY_NO_FLOW';
  const limit = now.model === 'exact' ? (row.dex === m.swapFee.dex ? 'EXIT_LIMIT_PUMPSWAP' : 'EXIT_LIMIT_EXACT') : now.model === 'rough' ? 'EXIT_LIMIT_ROUGH' : 'EXIT_LIMIT_NONE';
  return {
    mint: row.mint, pool: row.pool, dex: row.dex, symbol: row.symbol, name: row.name, image: row.image, ...at, state: row.state, verdict, reserveUsd: reserve, solUsd,
    now, before, baseline: compared,
    headline: say(headline, 'exit_case', slots, seed) ?? '', why: say(why, 'exit_case', slots, seed) ?? '',
    compare: compared ? say('EXIT_BASELINE', 'exit_case', slots, seed) : null, caveat: say(limit, 'exit_case', slots, seed) ?? '',
    check: saleCheck(row, now, seed),
  };
}

/** The study on the first screen: the same sale against active and dead constant-product pools of one snapshot. */
export function exitStudy(rows: TokenRow[], at: { asOf: string; snapshotId: number }): ExitStudy | null {
  const group = (key: 'active' | 'dead', label: string, keep: Set<State>) => {
    const returns = returnsOf(rows.filter((row) => keep.has(row.state)));
    return { key, label, pools: returns.length, returns, medianUsd: quantile(returns, 0.5), q1Usd: quantile(returns, 0.25), q3Usd: quantile(returns, 0.75),
      underHalf: returns.filter((value) => value < m.exitCost.saleUsd / 2).length };
  };
  const active = group('active', 'Active pools', activeStates);
  const dead = group('dead', 'Dead pools', deadStates);
  if (active.pools < m.exitCost.minPools || dead.pools < m.exitCost.minPools) return null;
  const slots: Slots = {
    ...constants, active: dollars(active.medianUsd), dead: dollars(dead.medianUsd), active_n: slot.count(active.pools), dead_n: slot.count(dead.pools),
    under: slot.count(dead.underHalf), active_under: slot.count(active.underHalf), at: slot.time(at.asOf),
  };
  const line = (code: string) => say(code, 'exit_study', slots, at.asOf) ?? '';
  return { ...at, saleUsd: m.exitCost.saleUsd, groups: [active, dead], headline: line('EXIT_STUDY_HEADLINE'), body: line('EXIT_STUDY_BODY'), scope: line('EXIT_STUDY_SCOPE') };
}

/** Ready cases: active or draining constant-product pools whose sale return fell most over the Liquidity Flow window. */
export function sharpestCases(cases: ExitCase[]): ExitCase[] {
  const lost = (item: ExitCase) => item.before?.sale.returnUsd == null || item.now.returnUsd == null ? -Infinity : item.before.sale.returnUsd - item.now.returnUsd;
  return cases.filter((item) => item.now.model === 'exact' && item.before && (item.verdict === 'Draining' || item.verdict === 'Dead') && lost(item) >= 1)
    .sort((a, b) => lost(b) - lost(a) || a.mint.localeCompare(b.mint)).slice(0, m.exitCost.cases);
}
