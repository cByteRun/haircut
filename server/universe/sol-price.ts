import { readFileSync } from 'node:fs';
import type { Metrics } from '../../shared/types.ts';

/** The price of SOL, which a PumpSwap sale needs, docs/ACCURACY.md#the-virtual-reserve. */
export const solMint = 'So11111111111111111111111111111111111111112';

/**
 * One price for a whole snapshot: the median over its SOL pools that traded in 24h. CoinGecko gives each pool the price
 * of its own last trade, so an idle pool can be days behind.
 */
export function solPrice(pools: { metrics: Pick<Metrics, 'solUsd' | 'trades'> }[]): number | null {
  const prices = pools.filter(({ metrics }) => metrics.solUsd! > 0 && metrics.trades.h24! > 0).map(({ metrics }) => metrics.solUsd!).sort((a, b) => a - b);
  return prices.length ? prices[prices.length >> 1] : null;
}

/** Hourly CoinGecko prices for the snapshots taken before they stored their own, and for the frozen cases. */
const past: { usd: Record<string, number> } = JSON.parse(readFileSync(new URL('../../validation/sol-price.json', import.meta.url), 'utf8'));
export const pastSolUsd = (at: number): number | null => past.usd[new Date(at).toISOString().slice(0, 13)] ?? null;
