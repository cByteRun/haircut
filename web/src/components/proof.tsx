import { Link } from 'react-router';
import { checkOf, haircutOf } from '@shared/exit-cost';
import { methodology } from '@shared/methodology';
import type { SaleCheck, SaleEstimate, TokenCase } from '@shared/types';
import { useChartWidth } from '@/lib/chart-width';
import { count, pct } from '@/lib/format';
// Written by scripts/sales-accuracy.ts and scripts/pool-accuracy.ts: [haircut shown, haircut taken], in percent.
import sales from '../../../validation/sales/points.json';
import pools from '../../../validation/pools/points.json';
// The stored results of the same scripts, so a table cannot differ from them.
import accuracy from '../../../validation/sales/result.json';
import onChain from '../../../validation/pools/result.json';

/** The evidence as a picture: one dot is one real sale, or one real pool, and the band is what counts as a hit. */

const { groups, points } = methodology.salesCheck;
const band = points * 100;
const { poolCheck } = methodology;
type Range = { from: number; to: number };
const inRange = (list: number[][], { from, to }: Range) => list.filter(([shown]) => shown >= from * 100 && (shown < to * 100 || to === 1));
export const missed = ([shown, taken]: number[]) => Math.abs(shown - taken) > band + 1e-9;

/** A round step that splits the span into at most five parts. */
const stepOf = (span: number) => [1, 2, 5, 10, 20, 25].find((step) => span / step <= 5) ?? 50;
const ticks = (from: number, to: number) => { const step = stepOf(to - from); return Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, index) => from + index * step); };

const pad = { left: 48, right: 10, top: 10, bottom: 40 };

export function DotChart({ kind, range, at }: { kind: 'sales' | 'pools'; range: Range; /** The reader's own haircut, 0 to 1. */ at?: number | null }) {
  const [box, width] = useChartWidth<HTMLDivElement>(480);
  const dots = inRange(kind === 'sales' ? sales : pools, range);
  const [low, high] = [range.from * 100, range.to * 100];
  const reach = Math.max(high + band, ...dots.map(([, taken]) => taken));
  const top = Math.min(100, Math.ceil(reach / stepOf(reach)) * stepOf(reach));
  const height = Math.round(Math.min(300, Math.max(220, width * 0.6)));
  const x = (value: number) => pad.left + (value - low) / (high - low) * (width - pad.left - pad.right);
  const y = (value: number) => height - pad.bottom - Math.max(0, Math.min(top, value)) / top * (height - pad.top - pad.bottom);
  const misses = dots.filter(missed);
  const hits = dots.filter((dot) => !missed(dot));
  // Clamped at the edges, so the band keeps its true width inside the frame.
  const steps = Array.from({ length: 41 }, (_, index) => low + (high - low) * index / 40);
  const edge = (shift: number, list: number[]) => list.map((value) => `${x(value)},${y(value + shift)}`);
  const what = kind === 'sales' ? 'sales' : 'pools';
  const took = kind === 'sales' ? 'Haircut the pool took' : 'Haircut from the reserves on Solana';
  const mine = at == null ? null : Math.max(low, Math.min(high, at * 100));
  return (
    <figure className="min-w-0">
      <p className="text-[13px] text-muted-foreground">{took}</p>
      <div ref={box} className="mt-1 min-w-0">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full" role="img"
          aria-label={`${count(dots.length)} ${what} with an estimated haircut from ${pct(range.from, 0)} to ${pct(range.to, 0)}. ${count(hits.length)} are within ${band} points of the estimate, ${count(misses.length)} are not.`}>
          {ticks(0, top).map((value) => <g key={value}><line x1={pad.left} x2={width - pad.right} y1={y(value)} y2={y(value)} stroke="var(--border)" /><text x={pad.left - 7} y={y(value) + 4} textAnchor="end" className="fill-muted-foreground text-[13px] num">{value}%</text></g>)}
          {ticks(low, high).map((value) => <text key={value} x={x(value)} y={height - pad.bottom + 17} textAnchor={value === low ? 'start' : value === high ? 'end' : 'middle'} className="fill-muted-foreground text-[13px] num">{value}%</text>)}
          <text x={width - pad.right} y={height - 4} textAnchor="end" className="fill-muted-foreground text-[13px]">Haircut in the estimate</text>
          <polygon points={[...edge(band, steps), ...edge(-band, [...steps].reverse())].join(' ')} fill="var(--kept)" fillOpacity={0.14} />
          <line x1={x(low)} y1={y(low)} x2={x(high)} y2={y(high)} stroke="var(--kept)" strokeDasharray="4 3" />
          {mine != null && <line x1={x(mine)} x2={x(mine)} y1={pad.top} y2={height - pad.bottom} stroke="var(--foreground)" strokeWidth={1.5} />}
          {hits.map(([shown, taken], index) => <circle key={index} cx={x(shown)} cy={y(taken)} r={dots.length > 500 ? 2 : 3} fill="var(--kept)" fillOpacity={dots.length > 500 ? 0.35 : 0.75} />)}
          {misses.map(([shown, taken], index) => <circle key={index} cx={x(shown)} cy={y(taken)} r={4.5} fill="var(--background)" stroke="var(--cut)" strokeWidth={2.5} />)}
        </svg>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-[var(--kept)]" />{count(hits.length)} within {band} points</span>
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full border-2 border-[var(--cut)]" />{count(misses.length)} missed</span>
        {mine != null && <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-0.5 bg-foreground" />this sale</span>}
        <span>One dot is one {kind === 'sales' ? 'executed sale' : 'pool, computed and not sold'}</span>
      </figcaption>
    </figure>
  );
}

/** How far the estimate for the chosen size was checked. The sentences come from the server, one for each group. */
export function checkFor({ exitCase: read, checks }: TokenCase, sale: SaleEstimate): SaleCheck | null {
  const found = checkOf(read.dex, sale);
  if (!found || !read.check) return null;
  const index = found.group ? groups.indexOf(found.group) : -1;
  return { ...read.check, level: found.level, text: sale.saleUsd === read.now.saleUsd ? read.check.text : index < 0 ? checks.outside : checks.groups[index] };
}

/** The sales, or the pools, behind the check of the chosen size. */
export function Proof({ data, sale }: { data: TokenCase; sale: SaleEstimate }) {
  const { exitCase: read } = data;
  const found = checkOf(read.dex, sale);
  const at = haircutOf(sale);
  if (sale.saleUsd === read.now.saleUsd && read.check?.onChain) return <DotChart kind="pools" range={{ from: poolCheck.from, to: 1 }} at={at} />;
  if (found?.group) return <DotChart kind="sales" range={found.group} at={at} />;
  return <p className="max-w-[56ch] t-body text-muted-foreground">There are no compared sales to draw for this pool and size. <Link to="/method" className="font-medium text-primary hover:underline">See what was compared</Link></p>;
}

const range = ({ from, to }: Range) => (from === 0 ? `Below ${pct(to, 0)}` : to === 1 ? `${pct(from, 0)} or more` : `${pct(from, 0)} to ${pct(to, 0)}`);
const trading = onChain.groups.find((group) => group.dex === 'pumpswap' && group.traded)!;

/** Both checks in one table: every haircut range, what it was compared with, and how often it held. */
export function TrustTable() {
  const rows = [
    ...accuracy.byHaircut.map((group) => ({ key: String(group.from), shown: range(group), against: 'Executed sales', hits: group.within, of: group.sales, thin: group.sales < 30 })),
    { key: 'pools', shown: range({ from: onChain.plan.from, to: 1 }), against: 'Reserves on Solana, nothing sold', hits: trading.large.within, of: trading.large.pools, thin: false },
  ];
  return (
    <table className="w-full">
      <caption className="sr-only">How often the estimate was within {band} percentage points</caption>
      <thead><tr className="text-left t-note text-muted-foreground"><th scope="col" className="pb-2 font-normal">Haircut shown</th><th scope="col" className="pb-2 text-right font-normal">Within {band} points</th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.key} className="border-t">
          <th scope="row" className="py-3 text-left font-normal"><span className="block text-[17px] font-semibold num">{row.shown}</span><span className="block t-note text-muted-foreground">{row.against}{row.thin && ', too few to rely on'}</span></th>
          <td className="py-3 text-right font-display text-[clamp(1.375rem,1.1rem+1.1vw,2rem)] leading-tight font-bold tracking-tight whitespace-nowrap num">{count(row.hits)} <span className="text-[0.62em] font-semibold text-muted-foreground">of {count(row.of)}</span></td>
        </tr>))}</tbody>
    </table>
  );
}
