import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import type { TokenCase as Data } from '@shared/types';
import { Empty, Fold, Marked, Section, stateColor, TokenAvatar } from '@/components/common';
import { casePath, VerdictBadge } from '@/components/exit';
import { ExternalButtons } from '@/components/external';
import { LoadingPanel } from '@/components/loading';
import { Evidence, ReserveSection, TopWallets, WalletMap } from '@/components/pool';
import { Sale } from '@/components/sale';
import { ShareButton } from '@/components/share';
import { Button } from '@/components/ui/button';
import { useCases, useTokenCase } from '@/lib/api';
import { ago, count, dateTime, usd } from '@/lib/format';

/** The classifier under the verdict: its seven states, the five signals and the recorded path. */
function UnderTheHood({ data }: { data: Data }) {
  const { token, timeline } = data;
  return (
    <Fold title="The rules under this verdict" note={`state ${token.state}, ${token.score} of ${token.signals.length} Zombie signals`} anchors={['rules']}>
      <div id="rules" className="grid grid-cols-1 gap-8 text-[14px] lg:grid-cols-2">
        <ul className="grid content-start gap-2">
          {token.signals.map((signal) => <li key={signal.key} className="flex gap-3"><span className="w-14 shrink-0 font-semibold" style={{ color: signal.hit ? 'var(--dead)' : 'var(--muted-foreground)' }}>{signal.hit ? 'Fires' : 'Clear'}</span><span className="text-foreground/85"><Marked text={signal.evidence} /></span></li>)}
        </ul>
        <div>
          <p className="font-medium">Recorded states</p>
          <ol className="mt-2 grid gap-1.5">{timeline.map((step, index) => <li key={index} className="flex items-center gap-2"><span aria-hidden="true" className="size-2 rounded-full" style={{ background: step.state === 'Launch' ? 'var(--foreground)' : stateColor[step.state] }} />{step.state}<span className="text-muted-foreground num">{dateTime(step.at)} UTC</span></li>)}</ol>
          <p className="mt-4 text-muted-foreground">24h volume {usd(token.metrics.volume.h24)}, reserve {usd(token.metrics.reserveUsd)}. <Link to="/method" className="text-primary hover:underline">Read the method</Link></p>
        </div>
      </div>
    </Fold>
  );
}

function Case({ data, pinned }: { data: Data; pinned: boolean }) {
  const { exitCase: read, token } = data;
  return (
    <div className="grid grid-cols-1 gap-14 sm:gap-16">
      <div className="-mb-8 grid grid-cols-1 gap-4 sm:-mb-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <TokenAvatar image={token.image} symbol={token.symbol} mint={token.mint} size={48} />
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-3"><h1 className="max-w-full truncate text-[28px] leading-tight font-extrabold tracking-[-0.03em]">${token.symbol.toUpperCase()}</h1><VerdictBadge verdict={read.verdict} className="text-[14px]" /></div>
            <p className="t-note break-words text-muted-foreground num">{token.name}, read {dateTime(data.meta.asOf ?? read.asOf)} UTC, {ago(data.meta.asOf ?? read.asOf)}{pinned && data.archived && <> (<Link to={`/case/${token.mint}`} className="text-primary hover:underline">open the latest reading</Link>)</>}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><ExternalButtons mint={token.mint} pool={token.pool} coingeckoId={data.coingeckoId} />{read.now.returnUsd != null && <ShareButton data={data} topic="exit" label="Share case card" />}</div>
      </header>
      <p className="max-w-[80ch] t-body"><Marked text={read.now.returnUsd == null ? null : read.why} /></p>
      </div>
      <Sale data={data} />
      <ReserveSection data={data} />
      <div className="rows">
        <Fold title="Wallets and transactions" note="Who traded this pool, with links to Solscan" anchors={['wallet-map', 'top-wallets', 'evidence']}>
          <div className="grid grid-cols-1 gap-12"><WalletMap data={data} /><TopWallets data={data} /><Evidence data={data} /></div>
        </Fold>
        <UnderTheHood data={data} />
      </div>
    </div>
  );
}

/** `/case` without a mint opens the sharpest ready case. */
function FirstCase() {
  const { data, error, isPending } = useCases();
  const { hash } = useLocation();
  if (data?.cases[0]) return <Navigate to={casePath(data.cases[0]) + hash} replace />;
  return isPending ? <LoadingPanel title="Opening the sharpest case…" /> : <Empty className="h-[300px]">{error?.message ?? `No ready case among ${count(Object.values(data?.counts ?? {}).reduce((sum, n) => sum + n, 0))} tokens. Search a token to open its case.`}</Empty>;
}

export function TokenCase() {
  const { mint } = useParams();
  const [params] = useSearchParams();
  const snapshot = params.get('snapshot') ?? undefined;
  const { data, error, isPending, refetch } = useTokenCase(mint, snapshot);
  if (!mint) return <FirstCase />;
  if (isPending) return <LoadingPanel title="Reading the pool, its history and its trades…" />;
  if (!data) return <Section title="This case could not be opened"><p className="text-[14px]">{error?.message}</p><div className="mt-4 flex gap-2"><Button variant="outline" onClick={() => void refetch()}>Try again</Button><Button variant="outline" asChild><Link to="/cases">Explore Cases</Link></Button></div></Section>;
  return <Case data={data} pinned={!!snapshot} />;
}
