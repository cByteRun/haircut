import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import type { TokenCase as Data } from '@shared/types';
import { Empty, Marked, Section, stateColor, TokenAvatar } from '@/components/common';
import { casePath } from '@/components/exit';
import { ExternalButtons } from '@/components/external';
import { LoadingPanel } from '@/components/loading';
import { Evidence, ReserveSection, TopWallets, WalletMap } from '@/components/pool';
import { Sale } from '@/components/sale';
import { ShareButton } from '@/components/share';
import { Button } from '@/components/ui/button';
import { useCases, useTokenCase } from '@/lib/api';
import { count, dateTime, usd } from '@/lib/format';

/** The classifier under the verdict: its seven states, the five signals and the recorded path. */
function UnderTheHood({ data }: { data: Data }) {
  const { token, timeline } = data;
  return (
    <details id="rules" className="panel scroll-mt-20 p-4 sm:p-5">
      <summary className="cursor-pointer text-[15px] font-semibold">The rules under this verdict <span className="ml-1 font-normal text-muted-foreground">state {token.state}, {token.score} of {token.signals.length} Zombie signals</span></summary>
      <div className="mt-4 grid grid-cols-1 gap-6 text-[13px] lg:grid-cols-2">
        <ul className="grid content-start gap-2">
          {token.signals.map((signal) => <li key={signal.key} className="flex gap-3"><span className="w-14 shrink-0 font-semibold" style={{ color: signal.hit ? 'var(--dead)' : 'var(--muted-foreground)' }}>{signal.hit ? 'Fires' : 'Clear'}</span><span className="text-foreground/85"><Marked text={signal.evidence} /></span></li>)}
        </ul>
        <div>
          <p className="font-medium">Recorded states</p>
          <ol className="mt-2 grid gap-1.5">{timeline.map((step, index) => <li key={index} className="flex items-center gap-2"><span aria-hidden="true" className="size-2 rounded-full" style={{ background: step.state === 'Launch' ? 'var(--foreground)' : stateColor[step.state] }} />{step.state}<span className="text-muted-foreground num">{dateTime(step.at)} UTC</span></li>)}</ol>
          <p className="mt-4 text-muted-foreground">24h volume {usd(token.metrics.volume.h24)}, reserve {usd(token.metrics.reserveUsd)}. <Link to="/method" className="text-primary hover:underline">Read the method</Link></p>
        </div>
      </div>
    </details>
  );
}

function Case({ data, pinned }: { data: Data; pinned: boolean }) {
  const { exitCase: read, token } = data;
  return (
    <div className="grid grid-cols-1 gap-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <TokenAvatar image={token.image} symbol={token.symbol} mint={token.mint} size={48} />
          <div className="min-w-0"><h1 className="truncate text-[26px] leading-tight font-bold tracking-tight">${token.symbol.toUpperCase()}</h1>
            <p className="text-[13px] break-words text-muted-foreground">{token.name}, read {dateTime(read.asOf)} UTC{pinned && data.archived && <> (<Link to={`/case/${token.mint}`} className="text-primary hover:underline">open the latest reading</Link>)</>}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><ExternalButtons mint={token.mint} pool={token.pool} coingeckoId={data.coingeckoId} />{read.now.returnUsd != null && <ShareButton data={data} topic="exit" label="Share case card" />}</div>
      </header>
      <Sale data={data} />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2"><ReserveSection data={data} /><WalletMap data={data} /></div>
      <TopWallets data={data} />
      <Evidence data={data} />
      <UnderTheHood data={data} />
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
