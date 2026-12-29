import { useMemo, useRef, type ReactNode } from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { saleEstimate } from '@shared/exit-cost';
import { methodology } from '@shared/methodology';
import type { ExitCase } from '@shared/types';
import { Empty, TokenAvatar } from '@/components/common';
import { Coin } from '@/components/coin';
import { casePath, haircut, money } from '@/components/exit';
import { GuessGame, GuessLoading, rounds } from '@/components/guess';
import { DotChart, TrustTable } from '@/components/proof';
import { TokenSearch } from '@/components/search';
import { useCases } from '@/lib/api';
import { dateTime, usd } from '@/lib/format';
import { useStory } from '@/lib/story';
import { cn } from '@/lib/utils';

/** The way in: a guess the reader gets wrong, why that happens in one real pool, why to believe it, and where to use it. */

const small = 10;
const large = 10000;
const ticker = (read: ExitCase) => `$${read.symbol.toUpperCase()}`;

/** Sale sizes grow by ratio, so $10 to $100 takes as much scroll as $100 to $1,000. */
const between = (from: number, to: number, t: number) => {
  const size = from * (to / from) ** Math.min(1, t / 0.7);
  const step = 10 ** Math.max(0, Math.floor(Math.log10(size)) - 1);
  return Math.round(size / step) * step;
};

/** The pinned figure. Every frame is the product's own formula on this pool, never a drawn-in number. */
function Stage({ read, chapter, t }: { read: ExitCase; chapter: number; t: number }) {
  const { saleUsd } = read.now;
  const size = chapter === 0 ? small : chapter === 1 ? between(small, saleUsd, t) : chapter === 2 ? saleUsd : between(saleUsd, large, t);
  const sale = size === saleUsd ? read.now : saleEstimate(read, size);
  return (
    <div aria-hidden="true" className="plate p-4 sm:p-8">
      <div className="flex items-center justify-between gap-4 text-[14px]">
        <span className="flex min-w-0 items-center gap-2.5 font-semibold"><TokenAvatar image={read.image} symbol={read.symbol} mint={read.mint} size={28} /><span className="truncate">{ticker(read)}</span></span>
        <span className="flex gap-1.5">{[0, 1, 2, 3].map((step) => <span key={step} className={cn('h-1 w-6 rounded-full transition-colors duration-200', step <= chapter ? 'bg-foreground' : 'bg-input')} />)}</span>
      </div>
      <div className="mt-3 flex items-center gap-4 lg:mt-2 lg:flex-col lg:items-stretch lg:gap-0">
        <Coin kept={sale.returnUsd == null ? 1 : sale.returnUsd / size} label={money(size)} mark={chapter === 2 && read.before?.sale.returnUsd != null ? read.before.sale.returnUsd / saleUsd : null} className="w-[132px] shrink-0 lg:mx-auto lg:w-[min(300px,36svh)]" />
        <div className="min-w-0">
          <p className="text-[15px] text-muted-foreground">Selling <span className="font-semibold text-foreground num">{money(size)}</span> returns</p>
          <p className="t-money max-lg:text-[clamp(2.75rem,1.6rem+5vw,5rem)]!">{money(sale.returnUsd)}</p>
          <p className="mt-2 t-cut text-[var(--dead)]">{haircut(sale)} haircut</p>
        </div>
      </div>
      <p className="mt-3 t-note text-muted-foreground num">{chapter === 2 && read.before ? `Dashed line: ${money(read.before.sale.returnUsd)} about ${Math.round(read.before.hours)}h earlier.` : 'Estimate from the pool reserve, before fees.'} Read {dateTime(read.asOf)} UTC.</p>
    </div>
  );
}

function Chapter({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="flex min-h-[62svh] flex-col justify-start pt-6 pb-[8svh] lg:min-h-[74svh] lg:justify-center lg:pt-0 lg:pb-0">
      <h3 className="max-w-[18ch] font-display text-[clamp(1.7rem,1.3rem+1.7vw,2.6rem)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">{title}</h3>
      <p className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-muted-foreground">{children}</p>
    </li>
  );
}

const Figure = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-foreground num">{children}</strong>;

function Story({ read }: { read: ExitCase }) {
  const list = useRef<HTMLOListElement>(null);
  const { chapter, t } = useStory(list);
  const { now, before } = read;
  const tiny = saleEstimate(read, small);
  const big = saleEstimate(read, large);
  return (
    <section id="problem" aria-labelledby="problem-title" className="scroll-mt-20">
      <h2 id="problem-title" className="t-head"><span className="block">Your balance is a price.</span> <span className="block">A sale is a different number.</span></h2>
      <div className="mt-8 grid gap-x-16 lg:mt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* First in the source on a phone, where it pins above the text; on a wide screen it moves to the right. */}
        <div className="sticky top-[108px] z-10 self-start bg-background pt-2 pb-4 lg:top-[max(88px,calc(50svh-250px))] lg:order-2 lg:my-[10svh] lg:pt-0 lg:pb-0"><Stage read={read} chapter={chapter} t={t} /></div>
        <ol ref={list} className="min-w-0">
          <Chapter title="The chart price is for a tiny sale.">Sell <Figure>{money(small)}</Figure> of {ticker(read)} and the haircut is <Figure>{haircut(tiny)}</Figure>. At that size the price you see is close to the price you get.</Chapter>
          <Chapter title="A real sale moves its own pool.">Each token you sell lowers the price of the next one. Sell <Figure>{money(now.saleUsd)}</Figure> and this pool returns <Figure>{money(now.returnUsd)}</Figure>. The missing <Figure>{haircut(now)}</Figure> is the haircut.</Chapter>
          <Chapter title="The pool can change while you hold.">{before
            ? <>About {Math.round(before.hours)} hours earlier the same sale returned <Figure>{money(before.sale.returnUsd)}</Figure>. The pool reserve went from <Figure>{usd(before.reserveUsd)}</Figure> to <Figure>{usd(read.reserveUsd)}</Figure>.</>
            : <>An earlier reading of this pool is unavailable, so its change is not shown.</>}</Chapter>
          <Chapter title="A bigger sale takes a bigger cut.">Sell <Figure>{money(large)}</Figure> into the same pool and <Figure>{money(big.returnUsd)}</Figure> comes back. <Link to={casePath(read)} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline">Open the {ticker(read)} case <ArrowRight className="size-4" aria-hidden="true" /></Link></Chapter>
        </ol>
      </div>
    </section>
  );
}

const answers = [
  { to: '/cases', question: 'How bad can it get?', screen: 'Explore Cases' },
  { to: '/case', question: 'What if I sell this one?', screen: 'Token Case' },
  { to: '/wallet', question: 'What is my wallet worth in cash?', screen: 'Wallet Exposure' },
];

const limits = [
  ['An estimate, not a quote', 'Worked out from the reserve CoinGecko reports for the main pool, before fees and routing.'],
  ['A reading, not a forecast', 'It describes the pool at the time shown. When an input is missing, the screen says unavailable.'],
  ['Read-only', 'A wallet address is never stored, logged or put in a URL. No signature or transaction is requested.'],
];

/** The reason to believe the number, with its misses, before the reader is asked to use it. */
function Trust() {
  return (
    <section aria-labelledby="trust-title">
      <h2 id="trust-title" className="max-w-[20ch] t-head">We checked it against real sales.</h2>
      <p className="mt-5 max-w-[62ch] text-[17px] leading-relaxed text-pretty text-muted-foreground">Small haircuts held up. Large ones are rare among sales, so they were compared with the reserves pools hold on Solana. The misses are in the picture too.</p>
      <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-2">
        <div className="min-w-0"><TrustTable /><Link to="/method" className="mt-4 inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline">How it was checked <ArrowRight className="size-4" aria-hidden="true" /></Link></div>
        <div className="min-w-0"><h3 className="mb-3 text-[16px] font-semibold">Sales with an estimated haircut of 5% to 20%</h3><DotChart kind="sales" range={methodology.salesCheck.groups[1]} /></div>
      </div>
      <dl className="mt-14 rows">{limits.map(([term, text]) => <div key={term} className="grid gap-x-12 gap-y-1 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]"><dt className="text-[17px] font-semibold">{term}</dt><dd className="max-w-[62ch] t-body text-muted-foreground">{text}</dd></div>)}</dl>
    </section>
  );
}

export function Landing() {
  const { data, isPending } = useCases();
  const game = useMemo(() => (data ? rounds(data) : []), [data]);
  const read = data?.cases.find((item) => item.now.returnUsd != null && item.before) ?? data?.cases.find((item) => item.now.returnUsd != null);
  return (
    <div className="grid grid-cols-1 gap-24 pb-8 sm:gap-36">
      <section className="flex flex-col">
        {game.length ? <GuessGame list={game} /> : isPending ? <GuessLoading /> : (
          <div>
            <h1 className="max-w-[14ch] t-head">Can you sell it before the liquidity is gone?</h1>
            <p className="mt-6 max-w-[50ch] text-[17px] leading-relaxed text-muted-foreground sm:text-[19px]">Haircut shows how many dollars a Solana token really returns when you sell it.</p>
            <div className="mt-8 max-w-[620px]"><TokenSearch inline /></div>
          </div>
        )}
        <a href="#problem" className="mt-4 inline-flex min-h-11 items-center gap-2 self-start text-[15px] font-medium hover:underline">Where does the money go? <ArrowDown className="size-4" aria-hidden="true" /></a>
      </section>
      {read ? <Story read={read} /> : <section id="problem" className="scroll-mt-20">{isPending ? <div className="h-[60svh] rounded-[28px] bg-plate motion-safe:animate-pulse" role="status" aria-label="Reading the latest snapshot" /> : <Empty className="min-h-[240px]">The worked example is unavailable. Search a token to see its sale.</Empty>}</section>}
      <Trust />
      <section id="start" aria-labelledby="start-title" className="scroll-mt-24">
        <h2 id="start-title" className="max-w-[18ch] t-head">Know the number before you sell.</h2>
        <div className="mt-8 max-w-[720px]"><TokenSearch inline /></div>
        <ul className="mt-10 rows">{answers.map(({ to, question, screen }) => (
          <li key={to}><Link to={to} className="group flex flex-wrap items-center justify-between gap-x-10 gap-y-1 py-5 transition-colors hover:text-primary">
            <span className="t-title">{question}</span>
            <span className="inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-primary">{screen} <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" /></span>
          </Link></li>
        ))}</ul>
      </section>
    </div>
  );
}
