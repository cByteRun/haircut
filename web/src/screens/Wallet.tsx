import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Wallet as WalletIcon } from 'lucide-react';
import { Link } from 'react-router';
import type { WalletExposure, WalletHolding } from '@shared/types';
import { Empty, Marked, TokenAvatar } from '@/components/common';
import { haircut, money, SaleBar, VerdictBadge, CheckLink } from '@/components/exit';
import { Coin } from '@/components/coin';
import { LoadingPanel } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { checkWallet } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { connectAddress, useWallets, type StandardWallet } from '@/lib/wallet';

/**
 * A public address from CoinGecko's list of top token holders, so the check can be tried without sharing a personal one. Of
 * 164 such wallets read on December 29, 2026 the middle one had a haircut near 11%, this one 14%. It is read live, so that moves.
 */
const sampleWallet = 'C5FuhpiezHH6b1bR7eSF5fT4dNsEMzwNcEVvpKggXJq1';

function Holding({ holding }: { holding: WalletHolding }) {
  const verdict = holding.case?.verdict ?? 'Unknown';
  const { sale, saleBefore } = holding;
  return (
    <li>
      <Link to={`/case/${holding.mint}`} className="group grid items-center gap-x-6 gap-y-2.5 px-4 py-3.5 transition-colors hover:bg-accent/60 sm:px-5 md:grid-cols-[minmax(150px,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)]">
        <span className="flex min-w-0 items-center gap-3"><TokenAvatar image={holding.image} symbol={holding.symbol} mint={holding.mint} size={34} />
          <span className="min-w-0"><span className="block truncate text-[15px] font-semibold group-hover:underline">{holding.symbol}</span><VerdictBadge verdict={verdict} className="text-[12px]" /></span></span>
        <SaleBar strong cut label={`Sells ${money(holding.valueUsd)} for`} value={sale?.returnUsd ?? null} of={holding.valueUsd} />
        <span className="min-w-0 text-[13px] leading-snug text-muted-foreground">{holding.case ? <Marked text={holding.case.why} /> : 'CoinGecko lists no Solana pool for this token.'}
          {saleBefore?.returnUsd != null && sale?.returnUsd != null && Math.abs(saleBefore.returnUsd - sale.returnUsd) >= 1 && <span className="block num">Six hours earlier: {money(saleBefore.returnUsd)}</span>}</span>
      </Link>
    </li>
  );
}

const coins = { most: 12, largest: 132, smallest: 34 };

/** The positions as coins on one scale: the area is what a position is priced at, the slice is what a sale loses. */
function Positions({ holdings }: { holdings: WalletHolding[] }) {
  const priced = holdings.filter((holding) => holding.sale?.returnUsd != null && holding.valueUsd > 0);
  const shown = priced.slice(0, coins.most);
  if (shown.length < 2) return null;
  const top = Math.max(...shown.map(({ valueUsd }) => valueUsd));
  const width = (valueUsd: number) => coins.largest * Math.sqrt(valueUsd / top);
  const raised = shown.some(({ valueUsd }) => width(valueUsd) < coins.smallest);
  return (
    <section>
      <h2 className="text-[20px] font-semibold tracking-tight">Where the money stays</h2>
      <p className="mt-1 max-w-[75ch] text-[13px] leading-relaxed text-muted-foreground">One coin is one position, and a larger coin is a larger position. The striped slice does not come back.{raised && ' The smallest coins are drawn larger than their size, so that you can see them.'}{shown.length < priced.length && ` The ${shown.length} largest losses of ${priced.length} positions.`}</p>
      <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-5 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-6">{shown.map((holding) => (
        <li key={holding.mint} className="min-w-0"><Link to={`/case/${holding.mint}`} className="group flex h-full flex-col items-center justify-end rounded-lg p-2 text-center transition-colors hover:bg-accent">
          <Coin kept={holding.sale!.returnUsd! / holding.valueUsd} className="max-w-full" size={Math.max(coins.smallest, width(holding.valueUsd))} />
          <span className="mt-2 block max-w-full truncate text-[14px] font-semibold group-hover:underline">{holding.symbol}</span>
          <span className="text-[13px] num"><span className="font-medium text-[var(--dead)]">{money(holding.sale!.lossUsd)}</span> <span className="text-muted-foreground">of {money(holding.valueUsd)}</span></span>
        </Link></li>))}</ul>
    </section>
  );
}

function Result({ data, label, onReset }: { data: WalletExposure; label: string; onReset: () => void }) {
  const { totals } = data;
  return (
    <div className="grid grid-cols-1 gap-6">
      <section aria-live="polite">
        <p className="text-[14px] text-muted-foreground">Wallet {label} <button type="button" onClick={onReset} className="ml-2 min-h-11 cursor-pointer text-primary hover:underline">Check another</button></p>
        <div className="grid items-center gap-x-10 gap-y-4 sm:grid-cols-[minmax(0,1fr)_minmax(180px,280px)]">
        {totals.read > 0 && <div className="min-w-0"><p className="mt-3 text-[15px] text-muted-foreground">Selling {totals.read} positions priced at {money(totals.valueUsd)} returns an estimated</p>
          <h1 className="mt-1 text-[clamp(3.8rem,2.6rem+6vw,7rem)] leading-[0.95] font-extrabold tracking-[-0.05em] num">{money(totals.returnUsd)}</h1>
          <p className="mt-3 font-display text-[clamp(1.25rem,1.05rem+0.9vw,1.75rem)] leading-tight font-bold text-[var(--dead)] num">{haircut({ saleUsd: totals.valueUsd, returnUsd: totals.returnUsd })} haircut</p></div>}
        {totals.read > 0 && totals.valueUsd > 0 && <Coin kept={totals.returnUsd / totals.valueUsd} label={money(totals.valueUsd)} className="mx-auto w-[min(50vw,200px)] sm:w-full" />}
        </div>
        <p className="mt-4 max-w-[62ch] text-[16px] leading-relaxed text-foreground/90">{totals.read > 0 ? <>{money(totals.lossUsd)} stays in the pools. </> : <><Marked text={data.headline} /> </>}<Marked text={data.body} /></p>
        {data.check && <div className="mt-3 max-w-[72ch] text-[13px] leading-relaxed text-muted-foreground"><p><Marked text={data.check} /></p><CheckLink /></div>}
        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">{data.verdicts.map((group) => <div key={group.verdict}><dt><VerdictBadge verdict={group.verdict} /></dt><dd className="mt-0.5 text-[15px] num"><strong className="text-[20px] font-semibold">{group.count}</strong> <span className="text-muted-foreground">{money(group.valueUsd)}</span></dd></div>)}</dl>
      </section>
      <Positions holdings={data.holdings} />
      {data.holdings.length ? <section><h2 className="text-[20px] font-semibold tracking-tight">Positions, largest loss first</h2><ul className="panel mt-4 divide-y overflow-hidden">{data.holdings.map((holding) => <Holding key={holding.mint} holding={holding} />)}</ul></section> : <Empty>No position to show.</Empty>}
      <ul className="grid max-w-[85ch] gap-1 text-[12.5px] leading-relaxed text-muted-foreground">{data.notes.map((note) => <li key={note}><Marked text={note} /></li>)}</ul>
    </div>
  );
}

export function Wallet() {
  const wallets = useWallets();
  const [text, setText] = useState('');
  const [address, setAddress] = useState('');
  const [connectError, setConnectError] = useState('');
  const check = useMutation({ mutationFn: checkWallet, gcTime: 0 });
  const heading = useRef<HTMLDivElement>(null);
  const run = (value: string) => { setAddress(value); setConnectError(''); check.mutate(value); };
  const connect = async (wallet: StandardWallet) => {
    try { run(await connectAddress(wallet)); } catch (error) { setConnectError(error instanceof Error ? error.message : 'The wallet did not share an address.'); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (text.trim()) run(text.trim()); };
  useEffect(() => { if (check.data) heading.current?.focus({ preventScroll: true }); }, [check.data]);
  if (check.data) {
    // The label shortens the base58 part of what was typed; the address itself is not kept anywhere.
    const label = shortAddress(address.split(/[^1-9A-HJ-NP-Za-km-z]+/).find((part) => part.length >= 32 && part.length <= 44) ?? address);
    return <div ref={heading} tabIndex={-1} className="outline-none"><Result data={check.data} label={label} onReset={() => { check.reset(); setAddress(''); setText(''); }} /></div>;
  }
  if (check.isPending) return <LoadingPanel title="Reading the holdings and their pools…" wait="Usually under 15 seconds" />;
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:pt-4">
      <section className="min-w-0">
        <h1 className="max-w-[18ch] text-[clamp(2.1rem,1.3rem+2.9vw,3.6rem)] leading-[1.04] font-bold tracking-[-0.04em] text-balance">What would your wallet really sell for?</h1>
        <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-muted-foreground">Each position is priced against the pool it has to be sold into, now and six hours ago.</p>
        <label htmlFor="wallet-address" className="mt-7 block text-[14px] font-medium">Solana wallet</label>
        <form onSubmit={submit} className="mt-2 flex max-w-[620px] flex-col gap-2 sm:flex-row">
          <Input id="wallet-address" value={text} onChange={(event) => setText(event.target.value)} placeholder="Wallet address or explorer link" className="h-11 flex-1 font-mono text-[16px]" autoComplete="off" spellCheck={false} />
          <Button type="submit" size="lg" className="h-11" disabled={!text.trim()}>Check exposure</Button>
        </form>
        {(check.error || connectError) && <p role="alert" className="mt-3 text-[14px]" style={{ color: 'var(--dead)' }}>{check.error?.message ?? connectError}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {wallets.map((wallet) => <Button key={wallet.name} variant="outline" onClick={() => void connect(wallet)}><img src={wallet.icon} alt="" className="size-4 rounded" /> Connect {wallet.name}</Button>)}
          <Button variant="outline" onClick={() => run(sampleWallet)}><WalletIcon /> Try an example wallet</Button>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">The example is a public address of a large holder of small tokens, read live.</p>
      </section>
      <section className="self-end border-t pt-5 text-[14px] leading-relaxed text-muted-foreground lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
        <h2 className="font-semibold text-foreground">Only the public address is read</h2>
        <p className="mt-2">It travels in the request body, never in a URL. It is not stored or logged. No signature or transaction is requested.</p>
      </section>
    </div>
  );
}
