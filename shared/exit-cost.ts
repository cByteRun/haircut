import { methodology as m } from './methodology.ts';
import type { SaleCheck, SaleEstimate } from './types.ts';

/** Launch curves price from virtual reserves, so their CoinGecko reserve does not say what a sale returns. */
export const bondingCurves = ['pump-fun', 'raydium-launchlab', 'meteora-dbc', 'moonshot', 'boop', 'heaven', 'believe'];
export const onCurve = (dex: string) => bondingCurves.some((name) => dex.includes(name));
/** Pools that follow x·y=k. The estimate is before fees, and only as good as the reserve CoinGecko reports. */
export const constantProduct = (dex: string) => (m.liquidityPools as readonly string[]).includes(dex);

/** What an estimate reads from a pool. An exit case is one, so the page passes it as it is. */
export interface PricedPool { dex: string; reserveUsd: number | null; solUsd?: number | null }

/**
 * Exit cost, docs/ACCURACY.md#the-formula: tokens worth `saleUsd` sold into a balanced x·y=k pool. A pool prices
 * against its quote side Q, so the sale returns S·Q/(Q+S). On most pools Q is half the reserve. For PumpSwap we model a
 * signed adjustment with a fixed positive proxy V. We estimate Q as half the reserve plus V/2 and cap the return
 * at half the reserve less V/2. This cannot establish that a swap will execute. Fees are not included. Used by the
 * server for every published figure and by the page for a size the reader types.
 */
export function saleEstimate({ dex, reserveUsd, solUsd }: PricedPool, saleUsd: number = m.exitCost.saleUsd): SaleEstimate {
  const empty = { saleUsd, returnUsd: null, lossUsd: null, lossShare: null, priceDrop: null };
  if (onCurve(dex)) return { ...empty, model: 'curve' };
  if (reserveUsd == null || !Number.isFinite(reserveUsd) || reserveUsd < 0 || !Number.isFinite(saleUsd) || saleUsd <= 0) return { ...empty, model: 'none' };
  let uncounted = 0;
  if (dex === m.virtualReserve.dex) {
    if (solUsd == null || !Number.isFinite(solUsd) || solUsd <= 0) return { ...empty, model: 'none' };
    uncounted = m.virtualReserve.sol / 2 * solUsd;
    // The assumed virtual amount can exceed what this pool uses. That cannot establish a zero payout.
    if (reserveUsd / 2 - uncounted <= Number.EPSILON * uncounted) return { ...empty, model: 'none' };
  }
  const quote = reserveUsd / 2 + uncounted;
  const held = reserveUsd / 2 - uncounted;
  const returnUsd = Math.min(saleUsd * quote / (quote + saleUsd), held);
  return {
    saleUsd, model: constantProduct(dex) ? 'exact' : 'rough', returnUsd, lossUsd: saleUsd - returnUsd, lossShare: 1 - returnUsd / saleUsd,
    priceDrop: quote > 0 ? 1 - ((quote - returnUsd) / quote) ** 2 : 1,
  };
}

/** Frozen for the v0.15 forward check. Keep its zero floor and defaults independent of the current methodology. */
export function saleEstimateV015({ dex, reserveUsd, solUsd }: PricedPool, saleUsd: number = 1000): SaleEstimate {
  const empty = { saleUsd, returnUsd: null, lossUsd: null, lossShare: null, priceDrop: null };
  if (onCurve(dex)) return { ...empty, model: 'curve' };
  if (reserveUsd == null || !Number.isFinite(reserveUsd) || reserveUsd < 0 || !(saleUsd > 0)) return { ...empty, model: 'none' };
  const virtual = dex === 'pumpswap';
  if (virtual && !(solUsd! > 0)) return { ...empty, model: 'none' };
  const uncounted = virtual ? 17.58 / 2 * solUsd! : 0;
  const quote = reserveUsd / 2 + uncounted;
  const held = Math.max(0, reserveUsd / 2 - uncounted);
  const returnUsd = Math.min(saleUsd * quote / (quote + saleUsd), held);
  return {
    saleUsd, model: ['pumpswap', 'raydium', 'raydium-cp'].includes(dex) ? 'exact' : 'rough', returnUsd, lossUsd: saleUsd - returnUsd, lossShare: 1 - returnUsd / saleUsd,
    priceDrop: quote > 0 ? 1 - ((quote - returnUsd) / quote) ** 2 : 1,
  };
}

/** The haircut: the share of the sale's price that does not come back. Null when the return is unavailable. */
export const haircutOf = (sale: Pick<SaleEstimate, 'saleUsd' | 'returnUsd'>) => (sale.returnUsd == null ? null : 1 - sale.returnUsd / sale.saleUsd);

/** What executed sales say about an estimate like this one: the same DEX, sale size and haircut. Null when there is no estimate. */
export function checkOf(dex: string, sale: Pick<SaleEstimate, 'saleUsd' | 'returnUsd'>): { level: SaleCheck['level']; group: (typeof m.salesCheck.groups)[number] | null } | null {
  const cut = haircutOf(sale);
  if (cut == null) return null;
  const { salesCheck } = m;
  if (dex !== salesCheck.dex || sale.saleUsd < salesCheck.saleUsd[0] || sale.saleUsd > salesCheck.saleUsd[1]) return { level: 'none', group: null };
  const group = salesCheck.groups.findLast(({ from }) => cut >= from) ?? salesCheck.groups[0];
  return { level: group.sales < salesCheck.few ? 'few' : 'checked', group };
}
