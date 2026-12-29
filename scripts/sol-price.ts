/**
 * node --env-file-if-exists=.env scripts/sol-price.ts — add the missing hours to validation/sol-price.json, up to the last full one.
 * Needed before a release that follows snapshots taken without their own price of SOL (before v0.15). Stored hours never change.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { cgUncached, solana } from '../server/coingecko.ts';
import { solMint } from '../server/universe/sol-price.ts';

const path = 'validation/sol-price.json';
const stored: { source: string; pool: string; usd: Record<string, number> } = JSON.parse(readFileSync(path, 'utf8'));
const hour = (at: number) => new Date(at).toISOString().slice(0, 13);
const now = hour(Date.now());
const { data } = await cgUncached(`${solana}/pools/${stored.pool}/ohlcv/hour`, { aggregate: 1, limit: 1000, currency: 'usd', token: solMint });
const last = Object.keys(stored.usd).sort().at(-1)!;
const added = (data.attributes.ohlcv_list as number[][]).map(([time, open, , , close]) => [hour(time * 1000), Number(((open + close) / 2).toFixed(6))] as const)
  .filter(([key]) => key > last && key < now).sort(([a], [b]) => (a < b ? -1 : 1));
for (let at = Date.parse(`${last}:00:00Z`) + 3600000, index = 0; hour(at) < now; at += 3600000, index++) if (added[index]?.[0] !== hour(at)) throw new Error(`No price for ${hour(at)}.`);
for (const [key, usd] of added) stored.usd[key] = usd;
writeFileSync(path, `${JSON.stringify(stored, null, 1)}\n`);
console.log(`${added.length} hours added, up to ${added.at(-1)?.[0] ?? last}`);
process.exit(0);
