import { ShieldAlert } from 'lucide-react';
import { saleEstimate } from '@shared/exit-cost';
import { solscanTx } from '@shared/links';
import { methodology } from '@shared/methodology';
import type { Verdict } from '@shared/types';
import { Section } from '@/components/common';
import { SolscanText } from '@/components/external';
import { haircut, money, VerdictBadge } from '@/components/exit';
import { DotChart, TrustTable } from '@/components/proof';
import { count, pct, shortAddress } from '@/lib/format';
// The stored result of scripts/sales-accuracy.ts, so the page cannot differ from it.
import accuracy from '../../../validation/sales/result.json';
// And of scripts/pool-accuracy.ts.
import onChain from '../../../validation/pools/result.json';
// And of scripts/forward-check.ts, scored once.
import later from '../../../validation/forward/result.json';
// Its rules and the reasons for its misses.
import { laterMisses, laterRules } from '@/lib/later';

const docs = 'https://github.com/cByteRun/haircut/blob/main/docs/';
const flow = methodology.liquidityFlow;
const rules: [Verdict, string][] = [
  ['Dead', `Zombie: it trades, but at least ${methodology.zombieScore} of 5 empty-activity signals fire. Or Dormant: no trade in 24 hours.`],
  ['Draining', `The pool lost liquidity, or ${pct(flow.move, 0)} or more of its reserve in about ${flow.hours} hours. Or reserve or volume fell enough to read as Declining. Or ${money(methodology.exitCost.saleUsd)} is more than ${pct(methodology.exit.medium, 0)} of the whole reserve.`],
  ['Healthy', 'It trades, and none of the rules above applies.'],
  ['Unknown', 'Too little trading or reserve to judge. Nothing is guessed.'],
];

const points = (share: number | null) => (share == null ? 'unavailable' : `${(share * 100).toFixed(2)} pp`);
const { sales, beforeFees, afterFees, byHaircut, plan } = accuracy;
const range = ({ from, to }: { from: number; to: number }) => (from === 0 ? `Below ${pct(to, 0)}` : to === 1 ? `${pct(from, 0)} or more` : `${pct(from, 0)} to ${pct(to, 0)}`);
const gap = byHaircut.at(-1)!;
const ranks: Record<string, string> = { median: 'Middle miss', p90: '90th percentile', worst: 'Worst miss' };
const trading = onChain.groups.filter((group) => group.traded);
const idle = onChain.groups.filter((group) => !group.traded);
const dexes: Record<string, string> = { pumpswap: 'PumpSwap', raydium: 'Raydium' };
const small = (groups: typeof onChain.groups) => groups.flatMap((group) => group.byHaircut).filter((group) => group.to <= onChain.plan.from).reduce((sum, { pools, within }) => ({ pools: sum.pools + pools, within: sum.within + within }), { pools: 0, within: 0 });
const day = new Date(accuracy.lastSale).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The estimate against sales that went through, with its limits beside it. */
function Accuracy() {
  return (
    <Section id="accuracy" title="Checked against executed sales" note={`${count(sales.compared)} PumpSwap sales from ${sales.pools} pools, ${day}, ${money(plan.saleUsd[0])} to ${money(plan.saleUsd[1])} each.`}>
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="text-[16px] leading-relaxed">Each sale is estimated from the last snapshot before it, at most {plan.snapshotMinutes} minutes old, and set against what the pool paid. The miss is in percentage points of the sale value, before fees.</p>
          <h3 className="mt-6 mb-3 text-[16px] font-semibold">Sales with an estimated haircut of {range(byHaircut[1])}</h3>
          <DotChart kind="sales" range={byHaircut[1]} />
          <table className="mt-6 w-full text-[14px] num">
            <thead><tr className="text-left text-[13px] text-muted-foreground"><th scope="col" className="py-1.5 font-normal">Haircut shown</th><th scope="col" className="text-right font-normal">Worst miss</th></tr></thead>
            <tbody>{byHaircut.map((group) => <tr key={group.from} className="border-t"><th scope="row" className="py-2 text-left font-normal">{range(group)}</th><td className="text-right font-medium">{points(group.worst)}</td></tr>)}</tbody>
          </table>
          <p className="mt-3 flex gap-2.5 border-t pt-4 text-[14px] leading-relaxed"><ShieldAlert aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-[var(--draining)]" /><span><strong className="font-semibold">Sales barely cover large haircuts.</strong> Only {count(gap.sales)} of {count(sales.compared)} had an estimated haircut of {pct(gap.from, 0)} or more. The next check looks at those pools.</span></p>
        </div>
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold">Three of these sales, picked by rank</h3>
          <ul className="mt-2 divide-y text-[13px] num">{accuracy.examples.map((sale) => (
            <li key={sale.rank} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
              <span className="min-w-0"><span className="block font-medium">{ranks[sale.rank]}, {points(Math.abs(sale.miss ?? 0))}</span><span className="text-muted-foreground">{money(sale.valueUsd)} sold: estimate {money(sale.estimateUsd)}, pool paid {money(sale.paidUsd)}, seller got {money(sale.receivedUsd)}</span></span>
              <SolscanText href={solscanTx(sale.tx)} className="font-mono text-[12px] hover:text-primary">{shortAddress(sale.tx)}</SolscanText>
            </li>))}</ul>
          <table className="mt-5 w-full text-[14px] num">
            <thead><tr className="text-left text-[13px] text-muted-foreground"><th className="py-1.5 font-normal">Miss of the estimate</th><th className="font-normal">Median</th><th className="text-right font-normal">90th percentile</th></tr></thead>
            <tbody>{([['Before fees', beforeFees], ['After fees', afterFees]] as const).map(([label, row]) => <tr key={label} className="border-t"><td className="py-2">{label}</td><td className="font-medium">{points(row.absMedian)}</td><td className="text-right font-medium">{points(row.absP90)}</td></tr>)}</tbody>
          </table>
          <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">The estimate takes no fee off, so it is usually above what the seller received. The median fee was {pct(accuracy.fee.ofPayout)} of the payout in {count(accuracy.fee.sales)} sales.</p>
          <h3 className="mt-5 text-[16px] font-semibold">What this does not show</h3>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-[14px] leading-relaxed">
            <li>Only sales that went through. Holders who could not sell are not in the data.</li>
            <li>One day and one DEX. The export ends at {accuracy.lastSale.slice(11, 16)} UTC.</li>
            <li>{count(sales.withoutFreshSnapshot)} of {count(sales.inRange)} sampled sales in this size range had no snapshot fresh enough and are left out. A further {sales.unavailable} had no usable balance estimate.</li>
            <li>Some of the sales are made by bots.</li>
            <li>A pool can change between the snapshot and the sale. In the worst miss it had shrunk since its snapshot.</li>
          </ul>
        </div>
      </div>
      <p className="mt-4 text-[13px]"><a className="inline-flex min-h-8 items-center text-primary hover:underline pointer-coarse:min-h-11" href={`${docs}ACCURACY.md#real-sales`}>How to recompute these numbers</a></p>
    </Section>
  );
}

/** Large haircuts, checked against the reserves in the pool accounts. */
function OnChain() {
  const { plan: rule } = onChain;
  const old = small(idle);
  return (
    <Section id="pools" title="Large haircuts, checked against the pools" note={`${count(onChain.read)} pools read on Solana, ${new Date(onChain.readAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}. A calculation for a ${money(rule.saleUsd)} sale, nothing was sold.`}>
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="text-[16px] leading-relaxed">The estimate comes from the reserve that CoinGecko reports. The same sale is then computed from the reserves in the pool&apos;s own accounts, read within a second.</p>
          <h3 className="mt-6 mb-3 text-[16px] font-semibold">PumpSwap pools that traded in 24h, haircut of {pct(rule.from, 0)} or more</h3>
          <DotChart kind="pools" range={{ from: rule.from, to: 1 }} />
        </div>
        <div className="min-w-0">
          <table className="w-full text-[14px] num">
            <caption className="pb-1 text-left text-[16px] font-semibold">Haircut of {pct(rule.from, 0)} or more, within {rule.within * 100} points</caption>
            <thead><tr className="text-left text-[13px] text-muted-foreground"><th scope="col" className="py-1.5 font-normal">Pool</th><th scope="col" className="font-normal">Traded in 24h</th><th scope="col" className="text-right font-normal">No trade in 24h</th></tr></thead>
            <tbody>{trading.map((group, index) => <tr key={group.dex} className="border-t"><th scope="row" className="py-2 text-left font-normal">{dexes[group.dex]}</th><td className="font-medium">{count(group.large.within)} of {count(group.large.pools)}</td><td className="text-right font-medium">{count(idle[index].large.within)} of {count(idle[index].large.pools)}</td></tr>)}</tbody>
          </table>
          <p className="mt-4 flex gap-2.5 border-t pt-4 text-[14px] leading-relaxed"><ShieldAlert aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-[var(--draining)]" /><span><strong className="font-semibold">A pool without trades can be out of date.</strong> Of {count(old.pools)} such pools with a haircut below {pct(rule.from, 0)}, only {count(old.within)} matched. The rest held far less than was reported.</span></p>
          <ul className="mt-4 grid list-disc gap-1 pl-5 text-[14px] leading-relaxed">
            <li>Of {count(onChain.read)} pools, {count(onChain.estimated)} had an estimate. Missing inputs and nonpositive inferred balances are excluded.</li>
            <li>The split by trades was made after the reading, and the formula was changed after it.</li>
          </ul>
        </div>
      </div>
      <p className="mt-4 text-[13px]"><a className="inline-flex min-h-8 items-center text-primary hover:underline pointer-coarse:min-h-11" href={`${docs}ACCURACY.md#large-haircuts`}>How to recompute these numbers</a></p>
    </Section>
  );
}

const answers: Record<string, string> = { passed: 'Passed', failed: 'Failed', 'not enough data': 'Not enough data to decide' };
const utcDay = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Sales made after the formula was fixed: the only check that did not help to find it. */
function Later() {
  const { large } = later;
  return (
    <Section id="later" title="Later sales tested v0.15" note={`${count(later.scored)} PumpSwap sales in 24 hours to ${utcDay(later.endsAt)}, all made after the formula and the rules were fixed.`}>
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="text-[20px] font-semibold">{answers[later.answer]}</p>
          <p className="mt-3 text-[16px] leading-relaxed">With an estimated haircut of {pct(laterRules.from, 0)} or more, {count(large.within)} of {count(large.sales)} sales across {large.pools} pools were within {laterRules.within * 100} points. The rules asked for {pct(laterRules.share, 0)} of at least {laterRules.minSales} sales, so the check neither passed nor failed. It is scored once and stays as it is.</p>
          <table className="mt-6 w-full text-[14px] num">
            <thead><tr className="text-left text-[13px] text-muted-foreground"><th scope="col" className="py-1.5 font-normal">Haircut shown</th><th scope="col" className="font-normal">Within {laterRules.within * 100} points</th><th scope="col" className="text-right font-normal">Worst miss</th></tr></thead>
            <tbody>{later.groups.map((group) => <tr key={group.from} className="border-t"><th scope="row" className="py-2 text-left font-normal">{range(group)}</th><td className="font-medium">{count(group.within)} of {count(group.sales)}</td><td className="text-right font-medium">{points(group.worst)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold">Why {count(large.sales - large.within)} large sales missed</h3>
          <ul className="mt-2 grid list-disc gap-3 pl-5 text-[16px] leading-relaxed">
            <li><strong className="font-semibold">{laterMisses.negative} had a negative adjustment.</strong> The old estimate showed $0 despite a payout. With the same readings, v0.16 shows unavailable. This replay cannot confirm accuracy on new sales.</li>
            <li><strong className="font-semibold">{laterMisses.changed} had a reserve mismatch.</strong> The event and the reading taken 3 to 5 minutes earlier differed. The data cannot separate pool changes from reporting delays.</li>
          </ul>
          <p className="mt-4 flex gap-2.5 border-t pt-4 text-[14px] leading-relaxed"><ShieldAlert aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-[var(--draining)]" /><span><strong className="font-semibold">Treat a large haircut in a small pool as a rough guide.</strong> The earlier v0.14 formula had {count(large.withinBefore)} of these {count(large.sales)} sales within {laterRules.within * 100} points.</span></p>
        </div>
      </div>
      <p className="mt-4 text-[13px]"><a className="inline-flex min-h-8 items-center text-primary hover:underline pointer-coarse:min-h-11" href={`${docs}ACCURACY.md#sales-made-later`}>The rules, every sale and the misses</a></p>
    </Section>
  );
}

/** One round example, worked out by the product's own formula. */
const example = { dex: 'raydium', reserveUsd: 20_000 };
const worked = saleEstimate(example);

/** What people ask before they know the word haircut. */
const questions: [string, string][] = [
  ['Why is my swap worth less than my wallet balance?', 'A wallet multiplies your tokens by the last price. That price holds for a tiny sale. Each token you sell lowers the price of the next one, so a real sale returns less. The smaller the pool, the larger the gap.'],
  ['How do I calculate the price impact of a Solana sale?', `Take half of the pool reserve as Q and the sale as S. A Raydium pool with a ${money(example.reserveUsd)} reserve has Q = ${money(example.reserveUsd / 2)}. A sale of ${money(worked.saleUsd)} returns an estimated ${money(worked.returnUsd)} before fees: a ${haircut(worked)} haircut. The pool price itself falls ${pct(worked.priceDrop, 0)}, because the last token sold gets less than the first.`],
  ['Why can’t I sell my Solana token for the price I see?', 'One reason is an empty pool: a sale is paid from what the pool holds, so a nearly empty pool pays little whatever the chart says. Haircut shows that part. It does not check the token itself, such as a frozen account, a transfer fee or a swap that fails.'],
];

export function Method() {
  return (
    <div className="grid grid-cols-1 gap-16 sm:gap-24">
      <header className="grid items-start gap-x-16 gap-y-8 lg:grid-cols-2">
        <div><h1 className="t-head">How it works</h1>
          <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-muted-foreground">How a sale is estimated, and how far that estimate was checked. The table counts how often it was within {plan.beforeFees.within * 100} percentage points of the haircut in the comparison.</p></div>
        <TrustTable />
      </header>
      <div className="grid items-start gap-x-16 gap-y-12 lg:grid-cols-2">
        <Section title="What a sale returns">
          <p className="plate px-6 py-5 font-mono text-[16px] leading-loose max-sm:text-[14px]">return = S × Q ÷ (Q + S)<br />haircut = 1 − return ÷ S</p>
          <p className="mt-3 text-[16px] leading-relaxed">S is the sale in dollars and Q is half of the pool reserve that CoinGecko reports. For PumpSwap, v0.16 adds half the dollar value of {methodology.virtualReserve.sol} SOL to Q and subtracts the same amount from half the reserve to estimate the payout limit. The actual adjustment can be negative. A limit at or below zero leaves the estimate unavailable. On x·y=k pools, which are PumpSwap, Raydium and Raydium CPMM, this is an estimate before fees, so the seller gets less. On concentrated pools it is a rough guide. A token still on a launch curve is shown as unavailable.</p>
          <p className="mt-3 text-[13px]"><a className="inline-flex min-h-8 items-center text-primary hover:underline pointer-coarse:min-h-11" href={`${docs}ACCURACY.md#check-one-yourself`}>The formula with a worked example</a></p>
        </Section>
        <Section title="The baseline">
          <p className="text-[16px] leading-relaxed">Every token is compared with all active x·y=k pools of the same snapshot, up to {methodology.exitCost.baselinePools}. A pool joins by its state alone, never by how much a sale returns. Below {methodology.exitCost.minPools} pools no comparison is shown.</p>
          <p className="mt-3 text-[16px] leading-relaxed">Active states already require {money(methodology.minLifecycleReserve)} of reserve, so a baseline pool cannot be empty. That limit is part of the rule.</p>
        </Section>
      </div>
      <Section id="questions" title="Common questions">
        <dl className="rows">{questions.map(([question, answer]) => <div key={question} className="grid gap-x-12 gap-y-1 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]"><dt className="text-[17px] font-semibold text-balance">{question}</dt><dd className="max-w-[62ch] text-[16px] leading-relaxed">{answer}</dd></div>)}</dl>
      </Section>
      <Accuracy />
      <OnChain />
      <Later />
      <Section title="Three verdicts" note="Seven internal states and the pool's six-hour change map to what you see. The first rule that fits decides.">
        <dl className="divide-y">{rules.map(([verdict, text]) => <div key={verdict} className="grid gap-1 py-3 sm:grid-cols-[180px_minmax(0,1fr)]"><dt><VerdictBadge verdict={verdict} /></dt><dd className="text-[16px] leading-relaxed">{text}</dd></div>)}</dl>
      </Section>
    </div>
  );
}
