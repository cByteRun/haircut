import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Wallet as WalletIcon } from 'lucide-react';
import { Link } from 'react-router';
import type { WalletExposure, WalletHolding } from '@shared/types';
import { Empty, Marked, TokenAvatar } from '@/components/common';
import { CheckLink, haircut, money, VerdictBadge } from '@/components/exit';
import { Coin } from '@/components/coin';
import { LoadingPanel } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { checkWallet } from '@/lib/api';
import { dateTime, shortAddress } from '@/lib/format';
import { connectAddress, useWallets, type StandardWallet } from '@/lib/wallet';

/**
 * A public address from CoinGecko's list of top token holders, so the check can be tried without sharing a personal one. Of
 * 164 such wallets read on December 29, 2026 the middle one had a haircut near 11%, this one 14%. It is read live, so that moves.
 */
const sampleWallet = 'C5FuhpiezHH6b1bR7eSF5fT4dNsEMzwNcEVvpKggXJq1';

const coins = { largest: 124, smallest: 34 };

/** One position: its coin on the scale of the wallet, then what it is priced at and what a sale returns. */
function Holding({ holding, top }: { holding: WalletHolding; top: number }) {
  const { sale, saleBefore } = holding;
  const known = sale?.returnUsd != null && holding.valueUsd > 0;
  return (
    <li>
      <Link to={`/case/${holding.mint}`} className="group grid grid-cols-[92px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-4 sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-x-7 md:grid-cols-[132px_290px_minmax(0,1fr)]">
        <span className="row-span-2 grid min-h-14 place-items-center md:row-span-1">
          {known ? <Coin kept={sale!.returnUsd! / holding.valueUsd} className="h-auto max-w-full" size={Math.max(coins.smallest, coins.largest * Math.sqrt(holding.valueUsd / top))} />
            : <span aria-hidden="true" className="size-9 rounded-full border-2 border-dashed border-input" />}
        </span>
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-2 text-[16px]"><TokenAvatar image={holding.image} symbol={holding.symbol} mint={holding.mint} size={22} /><span className="truncate font-semibold group-hover:underline">{holding.symbol}</span></span>
          <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2 num"><span className="text-[16px] text-muted-foreground">{money(holding.valueUsd)} →</span>
            <span className={known ? 'font-display text-[30px] leading-none font-extrabold tracking-[-0.04em]' : 'text-[16px] font-semibold'}>{money(sale?.returnUsd ?? null)}</span></span>
          {holding.case && <span className="mt-1 block t-note text-muted-foreground">{holding.source === 'live' ? 'Pool response' : 'Pool snapshot'} {dateTime(holding.case.asOf)} UTC</span>}
          {known && <span className="mt-1 block text-[14px] num"><span className="font-semibold text-[var(--dead)]">{haircut(sale!)} haircut</span>, loses {money(sale!.lossUsd)}</span>}
        </span>
        <span className="col-start-2 min-w-0 text-[14px] leading-relaxed text-muted-foreground md:col-start-auto"><VerdictBadge verdict={holding.case?.verdict ?? 'Unknown'} /><span className="block">{holding.case ? <Marked text={holding.case.why} /> : 'CoinGecko lists no Solana pool for this token.'}</span>
          {saleBefore?.returnUsd != null && known && Math.abs(saleBefore.returnUsd - sale!.returnUsd!) >= 1 && <span className="block num">Six hours earlier: {money(saleBefore.returnUsd)}</span>}</span>
      </Link>
    </li>
  );
}

/** The positions as coins on one scale: the area is what a position is priced at, the slice is what a sale loses. */
function Positions({ holdings }: { holdings: WalletHolding[] }) {
  const top = Math.max(1, ...holdings.filter((holding) => holding.sale?.returnUsd != null).map(({ valueUsd }) => valueUsd));
  return (
    <section>
      <h2 className="t-title">Where the money stays</h2>
      <p className="mt-2 max-w-[75ch] text-[15px] leading-relaxed text-muted-foreground">Largest loss first. A larger coin is a larger position, and its striped slice does not come back. The smallest coins are drawn larger than their size, so that you can see them.</p>
      <ul className="mt-6 rows">{holdings.map((holding) => <Holding key={holding.mint} holding={holding} top={top} />)}</ul>
    </section>
  );
}

function Result({ data, label, onReset }: { data: WalletExposure; label: string; onReset: () => void }) {
  const { totals } = data;
  const read = totals.read > 0 && totals.valueUsd > 0;
  return (
    <div className="grid grid-cols-1 gap-12 sm:gap-16">
      <section aria-live="polite">
        <p className="mb-2 text-[15px] text-muted-foreground">Wallet {label} <button type="button" onClick={onReset} className="ml-2 min-h-11 cursor-pointer font-medium text-primary hover:underline">Check another</button></p>
        <div className="plate grid items-center gap-x-12 gap-y-6 p-5 sm:p-9 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:p-11">
          <div className="min-w-0">
            {read && <><p className="text-[17px] text-muted-foreground">Selling {totals.read} {totals.read === 1 ? 'position' : 'positions'} priced at <span className="font-semibold text-foreground num">{money(totals.valueUsd)}</span> returns an estimated</p>
              <h1 className="mt-2 t-money text-[clamp(3.75rem,2.2rem+6vw,7.25rem)]!">{money(totals.returnUsd)}</h1>
              <p className="mt-4 t-cut text-[var(--dead)]">{haircut({ saleUsd: totals.valueUsd, returnUsd: totals.returnUsd })} haircut<span className="text-foreground">, {money(totals.lossUsd)} stays in the pools</span></p></>}
            <p className="mt-4 max-w-[62ch] t-body">{!read && <><Marked text={data.headline} /> </>}<Marked text={data.body} /></p>
            <p className="mt-3 t-note text-muted-foreground">Balances received {dateTime(data.readAt)} UTC. Pool readings can be older. Estimates exclude fees.</p>
            {data.check && <div className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-muted-foreground"><p><Marked text={data.check} /></p><CheckLink /></div>}
          </div>
          {read && <Coin kept={totals.returnUsd / totals.valueUsd} label={money(totals.valueUsd)} className="mx-auto w-[min(56vw,220px)] sm:w-[min(100%,400px)]" />}
        </div>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-3">{data.verdicts.map((group) => <div key={group.verdict}><dt><VerdictBadge verdict={group.verdict} /></dt><dd className="mt-0.5 text-[15px] num"><strong className="text-[20px] font-semibold">{group.count}</strong> <span className="text-muted-foreground">{money(group.valueUsd)}</span></dd></div>)}</dl>
      </section>
      {data.holdings.length ? <Positions holdings={data.holdings} /> : <Empty>No position to show.</Empty>}
      <ul className="grid max-w-[85ch] gap-1 t-note text-muted-foreground">{data.notes.map((note) => <li key={note}><Marked text={note} /></li>)}</ul>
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
        <h1 className="max-w-[16ch] t-head">What would your wallet really sell for?</h1>
        <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-muted-foreground">Each position is priced against the pool it has to be sold into, now and six hours ago.</p>
        <label htmlFor="wallet-address" className="mt-8 block text-[15px] font-medium">Solana wallet</label>
        <form onSubmit={submit} className="mt-2 flex max-w-[680px] flex-col gap-2.5 sm:flex-row">
          <Input id="wallet-address" value={text} onChange={(event) => setText(event.target.value)} placeholder="Wallet address or explorer link" className="h-14 flex-1 font-mono text-[16px] sm:h-14" autoComplete="off" spellCheck={false} />
          <Button type="submit" size="lg" className="h-14 px-7 text-[16px]" disabled={!text.trim()}>Check exposure</Button>
        </form>
        {(check.error || connectError) && <p role="alert" className="mt-3 text-[14px]" style={{ color: 'var(--dead)' }}>{check.error?.message ?? connectError}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {wallets.map((wallet) => <Button key={wallet.name} variant="outline" onClick={() => void connect(wallet)}><img src={wallet.icon} alt="" className="size-4 rounded" /> Connect {wallet.name}</Button>)}
          <Button variant="outline" onClick={() => run(sampleWallet)}><WalletIcon /> Try an example wallet</Button>
        </div>
        <p className="mt-3 t-note text-muted-foreground">The example is a public address of a large holder of small tokens, read live.</p>
      </section>
      <section className="self-end border-t pt-5 text-[15px] leading-relaxed text-muted-foreground lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
        <h2 className="font-semibold text-foreground">Only the public address is read</h2>
        <p className="mt-2">It travels in the request body, never in a URL. It is not stored or logged. No signature or transaction is requested.</p>
      </section>
    </div>
  );
}
