import { useState } from 'react';
import { saleEstimate } from '@shared/exit-cost';
import type { TokenCase } from '@shared/types';
import { Marked, Section } from '@/components/common';
import { Coin } from '@/components/coin';
import { CaseBars, CheckNote, haircut, money } from '@/components/exit';
import { checkFor, Proof } from '@/components/proof';
import { dateTime } from '@/lib/format';
import { Input } from '@/components/ui/input';

/** The slider covers $100 to $10,000 by ratio. A size outside it can be typed. */
const [least, most] = [2, 4];
/** Wide enough that a rounded size never falls back to the step before it, so the arrow keys always move. */
export const sliderStep = 0.05;
export const sizeAt = (power: number) => { const raw = 10 ** power; const step = 10 ** (Math.floor(power + 1e-9) - 1); return Math.round(raw / step) * step; };

/**
 * The answer as an exchange: you sell, you get back, and whether an estimate like it was checked. The evidence follows
 * under the plate. Computed in the browser with the server's formula, so nothing is sent.
 */
export function Sale({ data }: { data: TokenCase }) {
  const { exitCase: read } = data;
  const timing = <p className="mt-3 t-note text-muted-foreground">{read.snapshotId == null ? 'Pool response' : 'Pool snapshot'} {dateTime(read.asOf)} UTC. {data.meta.asOf && read.asOf !== data.meta.asOf && <>Other signals use the {dateTime(data.meta.asOf)} UTC snapshot. </>}Reserves can change within minutes.</p>;
  const [text, setText] = useState(String(read.now.saleUsd));
  const size = Math.min(1e9, Number(text.replace(/[^\d.]/g, '')) || 0);
  if (read.now.returnUsd == null) {
    return (
      <section id="exit-case" className="plate scroll-mt-24 p-5 sm:p-9">
        <p className="text-[17px] text-muted-foreground">What a sale returns</p>
        <p className="mt-2 font-display text-[clamp(2.5rem,1.8rem+3vw,4.5rem)] leading-none font-extrabold tracking-[-0.04em]">Unavailable</p>
        {timing}
        <p className="mt-5 max-w-[60ch] t-body"><Marked text={read.headline} /></p>
        <p className="mt-3 max-w-[75ch] t-note text-muted-foreground"><Marked text={read.caveat} /></p>
      </section>
    );
  }
  // An empty field keeps the stated sale on screen instead of a zero.
  const sale = size > 0 && size !== read.now.saleUsd ? saleEstimate(read, size) : read.now;
  const { saleUsd, returnUsd } = sale;
  const before = read.before && saleEstimate({ dex: read.dex, reserveUsd: read.before.reserveUsd, solUsd: read.before.solUsd }, saleUsd);
  const power = Math.max(least, Math.min(most, Math.log10(saleUsd)));
  const check = checkFor(data, sale);
  return (
    <>
      <section id="exit-case" className="plate min-w-0 scroll-mt-24 p-5 sm:p-9 lg:p-11">
        <div className="grid items-center gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <label className="block text-[17px] text-muted-foreground" htmlFor="sale-size">You sell</label>
            <div className="mt-1.5 flex max-w-[560px] flex-col gap-x-6 gap-y-1 min-[480px]:flex-row min-[480px]:items-center">
              <span className="relative block w-full shrink-0 min-[480px]:w-[190px]"><span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 font-display text-[28px] font-bold">$</span>
                <Input id="sale-size" inputMode="decimal" value={text} onChange={(event) => setText(event.target.value)} className="h-15 pl-9 font-display text-[28px] font-bold tracking-tight num" autoComplete="off" /></span>
              <div className="min-w-0 flex-1">
                <input type="range" min={least} max={most} step={sliderStep} value={power} onChange={(event) => setText(String(sizeAt(Number(event.target.value))))} aria-label="Size of the sale" aria-valuetext={money(saleUsd)} className="size-slider block w-full" />
                <div aria-hidden="true" className="-mt-1 flex justify-between text-[13px] text-muted-foreground num"><span>$100</span><span>$1,000</span><span>$10,000</span></div>
              </div>
            </div>
            <div aria-live="polite" aria-atomic="true" className="mt-7">
              <p className="text-[17px] text-muted-foreground">Estimated return before fees</p>
              <p className="mt-2 t-money">{money(returnUsd)}</p>
              <p className="mt-4 t-cut text-[var(--dead)]">{haircut(sale)} haircut<span className="text-foreground">, {money(sale.lossUsd)} does not come back</span></p>
            </div>
            {timing}
            {check && <CheckNote check={check} className="mt-5 max-w-[62ch]" />}
          </div>
          <div className="min-w-0">
            <Coin kept={returnUsd! / saleUsd} label={money(saleUsd)} mark={before?.returnUsd != null ? before.returnUsd / saleUsd : null} className="mx-auto w-[min(62vw,240px)] sm:w-[min(100%,400px)]" />
            <p className="mx-auto mt-1 max-w-[40ch] text-center t-note text-muted-foreground num">Blue comes back, the striped slice does not.{before?.returnUsd != null && ` Dashed line: ${money(before.returnUsd)} about ${Math.round(read.before!.hours)}h earlier.`}</p>
          </div>
        </div>
      </section>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-2">
        <Section id="proof" title="How close is this estimate?"><Proof data={data} sale={sale} /></Section>
        <Section title={`The same ${money(read.now.saleUsd)} sale elsewhere`}>
          <CaseBars read={read} />
          {read.compare && <p className="mt-5 t-body"><Marked text={read.compare} /></p>}
          <p className="mt-3 max-w-[75ch] t-note text-muted-foreground"><Marked text={read.caveat} /></p>
        </Section>
      </div>
    </>
  );
}
