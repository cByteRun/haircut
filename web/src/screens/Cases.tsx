import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import type { CasesView } from '@shared/types';
import { Coin } from '@/components/coin';
import { Empty, Marked, Section, TokenAvatar } from '@/components/common';
import { casePath, CaseRow, CheckNote, haircut, money, PoolField, VerdictBadge } from '@/components/exit';
import { LoadingPanel } from '@/components/loading';
import { TokenSearch } from '@/components/search';
import { Button } from '@/components/ui/button';
import { useCases } from '@/lib/api';
import { dateTime } from '@/lib/format';

/** The worst case on the plate: one real token, its sale and its haircut. */
function LeadCase({ read }: { read: CasesView['cases'][number] }) {
  const { now, before, baseline } = read;
  return (
    <article className="plate grid min-w-0 items-center gap-x-12 gap-y-6 p-5 sm:p-9 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:p-11">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex min-w-0 items-center gap-2.5"><TokenAvatar image={read.image} symbol={read.symbol} mint={read.mint} size={32} /><span className="truncate text-[18px] font-semibold">${read.symbol.toUpperCase()}</span></span>
          <VerdictBadge verdict={read.verdict} className="text-[14px]" />
        </div>
        <p className="mt-6 text-[17px] text-muted-foreground">Selling <span className="font-semibold text-foreground num">{money(now.saleUsd)}</span> returns an estimated</p>
        <p className="mt-2 t-money">{money(now.returnUsd)}</p>
        <p className="mt-4 t-cut text-[var(--dead)]">{haircut(now)} haircut<span className="text-foreground">, {money(now.lossUsd)} does not come back</span></p>
        <p className="mt-4 max-w-[56ch] t-body"><Marked text={read.why} />{baseline && <span className="num"> Worse than {baseline.better} of {baseline.pools} active pools.</span>}</p>
        {read.check && <CheckNote check={read.check} className="mt-4 max-w-[58ch]" />}
        <Button asChild className="mt-6 h-12 px-6 text-[16px]"><Link to={casePath(read)}>Open the case <ArrowRight /></Link></Button>
      </div>
      <div className="min-w-0">
        <Coin kept={now.returnUsd! / now.saleUsd} label={money(now.saleUsd)} mark={before?.sale.returnUsd != null ? before.sale.returnUsd / now.saleUsd : null} className="mx-auto w-[min(56vw,220px)] sm:w-[min(100%,400px)]" />
        <p className="mx-auto mt-1 max-w-[40ch] text-center t-note text-muted-foreground num">{before && `Dashed line: ${money(before.sale.returnUsd)} about ${Math.round(before.hours)}h earlier. `}Read {dateTime(read.asOf)} UTC, before fees.</p>
      </div>
    </article>
  );
}

export function Cases() {
  const { data, error, isPending, refetch } = useCases();
  if (isPending) return <LoadingPanel title="Reading the latest snapshot…" />;
  if (!data) return <Empty className="h-[300px]"><div className="space-y-3"><p>{error?.message ?? 'Cases unavailable.'}</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div></Empty>;
  const { study, controls } = data;
  const [lead, ...rest] = data.cases;
  const older = data.casesAt && data.meta.asOf && data.casesAt !== data.meta.asOf;
  return (
    <div className="grid grid-cols-1 gap-16 sm:gap-24">
      <section>
        <div className="grid items-end gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <div><h1 className="t-head">How bad can it get?</h1>
            <p className="mt-4 max-w-[56ch] text-[17px] leading-relaxed text-muted-foreground">Real tokens where the same {money(study?.saleUsd ?? 1000)} sale lost the most in about {data.hours} hours.</p></div>
          <TokenSearch inline />
        </div>
        {older && <p className="mt-4 max-w-[80ch] t-note text-muted-foreground num">Cases from {dateTime(data.casesAt!)} UTC. The newest snapshot, {dateTime(data.meta.asOf!)} UTC, has no reading about {data.hours} hours before it to compare with.</p>}
        <div className="mt-8">{lead ? <LeadCase read={lead} /> : <Empty className="min-h-[300px]">No draining or dead pool has a reading six hours earlier yet. Cases appear when one does.</Empty>}</div>
        {rest.length > 0 && <ul id="cases" className="mt-6 scroll-mt-24 divide-y">{rest.map((read) => <CaseRow key={read.mint} read={read} />)}</ul>}
      </section>
      {study && (
        <section id="baseline" aria-labelledby="baseline-title" className="scroll-mt-24">
          <h2 id="baseline-title" className="max-w-[26ch] t-title"><Marked text={study.headline} /></h2>
          <p className="mt-3 mb-8 max-w-[62ch] text-pretty text-[17px] leading-relaxed text-muted-foreground"><Marked text={study.body} /></p>
          <PoolField study={study} />
        </section>
      )}
      {controls.length > 0 && (
        <Section title="Established tokens as a control" note={<>The same {money(study?.saleUsd ?? 1000)} sale, recorded {dateTime(controls[0].recordedAt)} UTC with the same rules.</>}>
          <dl className="grid grid-cols-4 gap-x-4 gap-y-5 border-t pt-5 lg:grid-cols-8">{controls.map((control) => <div key={control.mint}><dt className="text-[14px] text-muted-foreground">{control.symbol}</dt><dd className="font-display text-[22px] font-bold tracking-tight num">{money(control.sale.returnUsd)}</dd></div>)}</dl>
        </Section>
      )}
    </div>
  );
}
