import { useState } from 'react';
import { saleEstimate } from '@shared/exit-cost';
import type { TokenCase } from '@shared/types';
import { Marked } from '@/components/common';
import { Coin } from '@/components/coin';
import { CaseBars, haircut, money, VerdictBadge } from '@/components/exit';
import { Proof } from '@/components/proof';
import { Input } from '@/components/ui/input';

/** The slider covers $100 to $10,000 by ratio. A size outside it can be typed. */
const [least, most] = [2, 4];
/** Wide enough that a rounded size never falls back to the step before it, so the arrow keys always move. */
export const sliderStep = 0.05;
export const sizeAt = (power: number) => { const raw = 10 ** power; const step = 10 ** (Math.floor(power + 1e-9) - 1); return Math.round(raw / step) * step; };

/**
 * The answer: the reader's sale as a coin cut to its haircut, and the evidence for an estimate like it. Computed in the
 * browser with the server's formula, so nothing is sent.
 */
export function Sale({ data }: { data: TokenCase }) {
  const { exitCase: read } = data;
  const [text, setText] = useState(String(read.now.saleUsd));
  const size = Math.min(1e9, Number(text.replace(/[^\d.]/g, '')) || 0);
  if (read.now.returnUsd == null) {
    return (
      <section id="exit-case" className="panel scroll-mt-20 p-5 sm:p-7">
        <VerdictBadge verdict={read.verdict} className="text-[15px]" />
        <p className="mt-4 text-[40px] leading-none font-bold tracking-tight text-muted-foreground">Unavailable</p>
        <p className="mt-4 max-w-[60ch] text-[16px] leading-relaxed text-foreground/90"><Marked text={read.why} /></p>
        <p className="mt-3 max-w-[75ch] text-[12.5px] leading-relaxed text-muted-foreground"><Marked text={read.caveat} /></p>
      </section>
    );
  }
  // An empty field keeps the stated sale on screen instead of a zero.
  const sale = size > 0 && size !== read.now.saleUsd ? saleEstimate(read, size) : read.now;
  const { saleUsd, returnUsd } = sale;
  const before = read.before && saleEstimate({ dex: read.dex, reserveUsd: read.before.reserveUsd, solUsd: read.before.solUsd }, saleUsd);
  const power = Math.max(least, Math.min(most, Math.log10(saleUsd)));
  return (
    <section id="exit-case" className="panel min-w-0 scroll-mt-20 p-5 sm:p-7">
      <div className="grid items-center gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <VerdictBadge verdict={read.verdict} className="text-[15px]" />
          <div aria-live="polite" aria-atomic="true">
            <p className="mt-4 text-[17px] text-muted-foreground">Selling <span className="font-semibold text-foreground num">{money(saleUsd)}</span> returns an estimated</p>
            <p className="mt-1 font-display text-[clamp(4.25rem,2.8rem+6.4vw,8rem)] leading-[0.92] font-extrabold tracking-[-0.045em] num">{money(returnUsd)}</p>
            <p className="mt-3 font-display text-[clamp(1.25rem,1.05rem+0.9vw,1.75rem)] leading-tight font-bold text-[var(--dead)] num">{haircut(sale)} haircut<span className="text-foreground">, {money(sale.lossUsd)} does not come back</span></p>
          </div>
          <div className="mt-6 max-w-[520px]">
            <label className="block text-[14px] font-medium" htmlFor="sale-size">Your position</label>
            <div className="mt-1.5 flex items-center gap-4">
              <span className="flex shrink-0 items-center gap-2"><span aria-hidden="true" className="text-muted-foreground">$</span>
                <Input id="sale-size" inputMode="decimal" value={text} onChange={(event) => setText(event.target.value)} className="h-11 w-[104px] text-[16px] num" autoComplete="off" /></span>
              <div className="min-w-0 flex-1">
                <input type="range" min={least} max={most} step={sliderStep} value={power} onChange={(event) => setText(String(sizeAt(Number(event.target.value))))} aria-label="Size of the sale" aria-valuetext={money(saleUsd)} className="size-slider block w-full" />
                <div aria-hidden="true" className="flex justify-between text-[12px] text-muted-foreground num"><span>$100</span><span>$1,000</span><span>$10,000</span></div>
              </div>
            </div>
          </div>
        </div>
        <div className="order-first min-w-0 sm:order-none">
          <Coin kept={returnUsd! / saleUsd} label={money(saleUsd)} mark={before?.returnUsd != null ? before.returnUsd / saleUsd : null} className="mx-auto w-[min(56vw,220px)] sm:w-[min(100%,360px)]" />
          <p className="mx-auto mt-1 max-w-[40ch] text-center text-[12.5px] leading-relaxed text-muted-foreground num">Blue comes back, the striped slice does not.{before?.returnUsd != null && ` Dashed line: ${money(before.returnUsd)} about ${Math.round(read.before!.hours)}h earlier.`}</p>
        </div>
      </div>
      <p className="mt-6 max-w-[70ch] text-[16px] leading-relaxed text-foreground/90"><Marked text={read.why} /></p>
      <div className="mt-6 grid gap-x-10 gap-y-8 border-t pt-6 lg:grid-cols-2">
        <div className="min-w-0"><h2 className="mb-3 text-[18px] font-bold tracking-tight">Can you rely on this number?</h2><Proof data={data} sale={sale} /></div>
        <div className="min-w-0"><h2 className="mb-3 text-[18px] font-bold tracking-tight">The same {money(read.now.saleUsd)} sale elsewhere</h2>
          <CaseBars read={read} />
          {read.compare && <p className="mt-4 text-[14px] text-foreground/85"><Marked text={read.compare} /></p>}
          <p className="mt-3 max-w-[75ch] text-[12.5px] leading-relaxed text-muted-foreground"><Marked text={read.caveat} /></p>
        </div>
      </div>
    </section>
  );
}
