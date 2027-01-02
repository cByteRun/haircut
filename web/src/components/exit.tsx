import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleHelp, ShieldAlert, ShieldCheck, ShieldQuestion, Skull, TrendingDown } from 'lucide-react';
import { Link } from 'react-router';
import { haircutOf } from '@shared/exit-cost';
import type { ExitCase, ExitStudy, SaleCheck, Verdict } from '@shared/types';
import { Marked, TokenAvatar } from '@/components/common';
import { Coin, MiniCoin } from '@/components/coin';
import { pct } from '@/lib/format';
import { cn } from '@/lib/utils';

/** What a sale returns, in dollars: the one reading every screen leads with. */

export const verdicts: Record<Verdict, { label: string; color: string; icon: typeof Skull }> = {
  Healthy: { label: 'Healthy', color: 'var(--healthy)', icon: CircleCheck },
  Draining: { label: 'Draining / Trap', color: 'var(--draining)', icon: TrendingDown },
  Dead: { label: 'Dead / Zombie', color: 'var(--dead)', icon: Skull },
  Unknown: { label: 'Not enough data', color: 'var(--unknown)', icon: CircleHelp },
};

export const money = (value: number | null | undefined) => (value == null ? 'unavailable' : value > 0 && value < 0.5 ? '<$1' : `$${Math.round(value).toLocaleString('en-US')}`);

export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  const { label, color, icon: Icon } = verdicts[verdict];
  return <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap', className)} style={{ color }}><Icon aria-hidden="true" className="size-4" />{label}</span>;
}

export const haircut = (sale: { saleUsd: number; returnUsd: number | null }) => { const cut = haircutOf(sale); return cut == null ? 'unavailable' : cut >= 0.995 && sale.returnUsd! > 0 ? '>99%' : cut > 0 && cut < 0.0005 ? '<0.1%' : pct(cut, cut > 0 && cut < 0.1 ? 1 : 0); };

const checks: Record<SaleCheck['level'], { label: string; color: string; icon: typeof Skull }> = {
  checked: { label: 'Checked against real sales', color: 'var(--foreground)', icon: ShieldCheck },
  few: { label: 'Barely checked', color: 'var(--draining)', icon: ShieldAlert },
  none: { label: 'Not checked', color: 'var(--muted-foreground)', icon: ShieldQuestion },
};

/** Where every figure leads: the comparison with executed sales. */
export function CheckLink({ children = 'See the check', className }: { children?: string; className?: string }) {
  return <Link to="/method#accuracy" className={cn('inline-flex min-h-7 items-center font-medium text-primary hover:underline pointer-coarse:min-h-11', className)}>{children}</Link>;
}

/** How far executed sales back the figure above it. */
export function CheckNote({ check, className }: { check: SaleCheck; className?: string }) {
  const { label, color, icon: Icon } = checks[check.level];
  return (
    <div className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 text-[14px] leading-relaxed', className)}>
      <Icon aria-hidden="true" className="mt-0.5 size-5" style={{ color }} />
      <div><p className="text-muted-foreground"><strong className="font-semibold" style={{ color }}>{label}.</strong> <Marked text={check.text} /></p><CheckLink /></div>
    </div>
  );
}

/** One sale at full width: solid is what comes back, striped is the haircut the pool keeps. */
export function CutBar({ value, of, className }: { value: number | null; of: number; className?: string }) {
  if (value == null) return <span className={cn('block rounded-[4px] bg-muted', className)} />;
  const kept = Math.max(0, Math.min(100, value / of * 100));
  return <span aria-hidden="true" className={cn('flex gap-[3px]', className)}>{kept > 0.3 && <span className="block h-full rounded-[4px] bg-[var(--kept)]" style={{ width: `${kept}%` }} />}{kept < 99.7 && <span className="cut block h-full min-w-[3px] flex-1 rounded-[4px]" />}</span>;
}

/** A labelled sale: its return in dollars over its cut. */
export function SaleBar({ label, value, of, strong }: { label: string; value: number | null; of: number; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 text-[15px]">
      <span className={strong ? 'font-medium' : 'text-muted-foreground'}>{label}</span>
      <span className={cn('num', strong ? 'font-display text-[24px] leading-none font-bold' : 'font-medium')}>{money(value)}</span>
      <CutBar value={value} of={of} className={cn('col-span-2', strong ? 'h-5' : 'h-2.5')} />
    </div>
  );
}

export function CaseBars({ read }: { read: ExitCase }) {
  return (
    <div className="grid gap-5">
      {read.before && <SaleBar label={`${Math.round(read.before.hours)}h earlier`} value={read.before.sale.returnUsd} of={read.now.saleUsd} />}
      <SaleBar strong label={read.snapshotId == null ? 'At this reading' : 'At this snapshot'} value={read.now.returnUsd} of={read.now.saleUsd} />
      {read.baseline && <SaleBar label={`Median of ${read.baseline.pools} active Solana pools`} value={read.baseline.medianUsd} of={read.now.saleUsd} />}
    </div>
  );
}

/** One coin per pool, each cut to what that pool returns, in a wave when the group scrolls into view. */
function PoolGroup({ group, saleUsd }: { group: ExitStudy['groups'][number]; saleUsd: number }) {
  const field = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!field.current) return;
    const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); watch.disconnect(); } }, { rootMargin: '0px 0px -20% 0px' });
    watch.observe(field.current);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="min-w-0">
      <div className="flex items-end justify-between gap-6 border-b pb-3"><span className="text-[16px]"><strong className="font-semibold">{group.pools} {group.label.toLowerCase()}</strong><span className="block text-muted-foreground">median return</span></span><span className="font-display text-[clamp(2.5rem,1.9rem+2.4vw,4rem)] leading-none font-extrabold tracking-[-0.045em] num">{money(group.medianUsd)}</span></div>
      <div ref={field} role="img" aria-label={`${group.label}: ${group.underHalf} of ${group.pools} return less than half`} className={cn('mt-5 grid grid-cols-[repeat(auto-fill,minmax(30px,1fr))] gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(36px,1fr))]', seen && 'is-cut')}>
        {[...group.returns].sort((a, b) => b - a).map((value, index) => <MiniCoin key={index} kept={value / saleUsd} delay={index * 11} />)}
      </div>
    </div>
  );
}

/** Every pool of the study, active beside dead. */
export function PoolField({ study }: { study: ExitStudy }) {
  return (
    <figure className="min-w-0">
      <div className="grid gap-x-14 gap-y-10 md:grid-cols-2">{study.groups.map((group) => <PoolGroup key={group.key} group={group} saleUsd={study.saleUsd} />)}</div>
      <figcaption className="mt-6 max-w-[90ch] t-note text-muted-foreground">Each coin is one real pool and the same {money(study.saleUsd)} sale. <Marked text={study.scope} /></figcaption>
    </figure>
  );
}

export const casePath = (read: Pick<ExitCase, 'mint' | 'snapshotId'>) => `/case/${read.mint}${read.snapshotId != null ? `?snapshot=${read.snapshotId}` : ''}`;

/** One ready case: its coin, the return six hours earlier and now, and where it stands against the baseline. */
export function CaseRow({ read }: { read: ExitCase }) {
  const { now, before, baseline } = read;
  return (
    <li>
      <Link to={casePath(read)} className="group grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-5 sm:grid-cols-[88px_minmax(0,1fr)] sm:gap-x-7 md:grid-cols-[96px_250px_minmax(0,1fr)]">
        <Coin kept={now.returnUsd! / now.saleUsd} mark={before?.sale.returnUsd != null ? before.sale.returnUsd / now.saleUsd : null} className="row-span-2 w-full md:row-span-1" />
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-2 text-[16px]"><TokenAvatar image={read.image} symbol={read.symbol} mint={read.mint} size={22} /><span className="truncate font-semibold group-hover:underline">${read.symbol.toUpperCase()}</span></span>
          <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2 num">{before && <span className="text-[16px] text-muted-foreground">{money(before.sale.returnUsd)} →</span>}
            <span className="font-display text-[34px] leading-none font-extrabold tracking-[-0.04em]">{money(now.returnUsd)}</span></span>
          <span className="mt-1 block text-[14px] font-semibold text-[var(--dead)] num">{haircut(now)} haircut</span>
        </span>
        <span className="col-start-2 min-w-0 text-[15px] leading-relaxed md:col-start-auto"><VerdictBadge verdict={read.verdict} /><span className="block"><Marked text={read.why} /></span>
          {baseline && <span className="block text-muted-foreground num">Worse than {baseline.better} of {baseline.pools} active pools</span>}</span>
      </Link>
    </li>
  );
}
