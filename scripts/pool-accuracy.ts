/**
 * The estimate against the reserves that pools hold on chain, docs/ACCURACY.md#large-haircuts. It covers the large
 * haircuts that executed sales rarely reach. Nothing is sold: the payout is computed from the reserves by the formula of the
 * pool's own program, which the executed sales confirm to the lamport.
 *
 *   node scripts/pool-accuracy.ts                                      score the stored reading
 *   node scripts/pool-accuracy.ts --write                              store the result in validation/pools/result.json and points.json
 *   node --env-file-if-exists=.env scripts/pool-accuracy.ts --collect  read the pools again: CoinGecko and, within a second,
 *                                                                      the pool accounts from the Solana RPC
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { cgUncached, solana } from '../server/coingecko.ts';
import { Draft, readManifest } from '../server/storage/store.ts';
import { solMint, solPrice } from '../server/universe/sol-price.ts';
import { haircutOf, saleEstimate } from '../shared/exit-cost.ts';
import { methodology } from '../shared/methodology.ts';

export const poolsDir = 'validation/pools/';
/** Written before the reading: with a shown haircut of `from` or more, at least `minPools` pools, `share` of them within `within`. */
export const plan = { saleUsd: 1000, from: 0.2, minPools: 30, share: 0.9, within: 0.03 } as const;
const steps = [0, 0.05, 0.2, 0.5, 0.9, 1];

export interface PoolRead {
  pool: string; kind: 'pumpswap' | 'raydium-v4' | 'raydium-cp'; quote: 'SOL' | 'USDC' | 'USDT';
  /** From CoinGecko. `quoteUsd` is the price at the pool's own last trade. */
  reserveUsd: number | null; quoteUsd: number; trades24h: number | null;
  /** From the chain, in whole units of the quote token. */
  quoteHeld: number; quoteVirtual: number;
}
/** `solUsd` is the market price of SOL in the hour of the reading. */
export interface Reading { readAt: string; solUsd: number; picked: number; skipped: Record<string, number>; pools: PoolRead[] }

/** What a sale worth `saleUsd` takes out of the pool, in dollars: x·y=k on the held and virtual quote, never more than is held. */
export function paidUsd({ quoteHeld, quoteVirtual }: Pick<PoolRead, 'quoteHeld' | 'quoteVirtual'>, usd: number, saleUsd: number) {
  const quote = Math.max(0, quoteHeld + quoteVirtual) * usd;
  return Math.min(saleUsd * quote / (quote + saleUsd), Math.max(0, quoteHeld) * usd);
}

/** Every pool with its estimate and how far the reserves on chain are from it. */
function score({ solUsd: market, pools }: Reading) {
  // The estimate gets the price a snapshot would take; the payout is valued at the market price of that hour.
  const solUsd = solPrice(pools.map(({ quote, quoteUsd, trades24h }) => ({ metrics: { solUsd: quote === 'SOL' ? quoteUsd : null, trades: { h24: trades24h } } })));
  const scored = pools.flatMap((pool) => {
    const dex = pool.kind === 'pumpswap' ? 'pumpswap' : 'raydium';
    const sale = saleEstimate({ dex, reserveUsd: pool.reserveUsd, solUsd: pool.quote === 'SOL' ? solUsd : null }, plan.saleUsd);
    if (sale.returnUsd == null) return [];
    const usd = pool.quote === 'SOL' ? market : pool.quoteUsd;
    return [{ dex, traded: (pool.trades24h ?? 0) > 0, cut: haircutOf(sale)!, miss: (sale.returnUsd - paidUsd(pool, usd, plan.saleUsd)) / plan.saleUsd }];
  });
  return { scored, solUsd };
}

/** The pools behind `poolCheck` as dots for the chart: the haircut shown and the one the reserves on chain give, in percent. */
export const poolPoints = (reading: Reading) => score(reading).scored.filter(({ dex, traded, cut }) => dex === 'pumpswap' && traded && cut >= plan.from)
  .map(({ cut, miss }) => [cut, cut + miss].map((share) => Number((share * 100).toFixed(3)))).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

export function report(reading: Reading) {
  const { readAt, solUsd: market, picked, pools } = reading;
  const { scored, solUsd } = score(reading);
  const group = (list: typeof scored) => {
    const misses = list.map(({ miss }) => miss).sort((a, b) => a - b);
    return { pools: list.length, within: misses.filter((miss) => Math.abs(miss) <= plan.within).length, median: misses.length ? Number(misses[misses.length >> 1].toFixed(6)) : null };
  };
  return {
    readAt, methodology: methodology.version, plan, solUsd, marketUsd: market, picked, read: pools.length, estimated: scored.length,
    groups: ['pumpswap', 'raydium'].flatMap((dex) => [true, false].map((traded) => {
      const list = scored.filter((item) => item.dex === dex && item.traded === traded);
      return { dex, traded, large: group(list.filter(({ cut }) => cut >= plan.from)),
        byHaircut: steps.slice(0, -1).map((from, index) => ({ from, to: steps[index + 1], ...group(list.filter(({ cut }) => cut >= from && (cut < steps[index + 1] || index === steps.length - 2))) })) };
    })),
  };
}

export const readPools = (): Reading => JSON.parse(readFileSync(`${poolsDir}pools.json`, 'utf8'));

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes: Buffer) {
  let text = '';
  for (let value = BigInt(`0x${bytes.toString('hex')}`); value; value /= 58n) text = alphabet[Number(value % 58n)] + text;
  return '1'.repeat(Math.max(0, bytes.findIndex((byte) => byte !== 0))) + text;
}
/** SOL/USDC on Orca. */
const solPool = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const quotes: Record<string, { name: PoolRead['quote']; unit: number }> = {
  [solMint]: { name: 'SOL', unit: 1e9 }, EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { name: 'USDC', unit: 1e6 }, Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { name: 'USDT', unit: 1e6 },
};
/** Where each program keeps its two mints and two vaults, and which fees sit in a vault without belonging to the pool. */
const layouts: Record<string, { kind: PoolRead['kind']; mints: number[]; vaults: number[]; fees: [number[], number[]] }> = {
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: { kind: 'pumpswap', mints: [43, 75], vaults: [139, 171], fees: [[], []] },
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': { kind: 'raydium-v4', mints: [400, 432], vaults: [336, 368], fees: [[192], [200]] },
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { kind: 'raydium-cp', mints: [168, 200], vaults: [72, 104], fees: [[341, 357, 397], [349, 365, 405]] },
};
/** Pools drawn from each range of the stored reserve, in the order of the SHA-256 of their address. */
const draw: Record<string, [from: number, to: number, count: number][]> = {
  pumpswap: [[0, 100, 150], [100, 2000, 300], [2000, 8000, 417], [8000, 38000, 150], [38000, Infinity, 50]],
  raydium: [[0, 100, 50], [100, 2000, 58], [2000, 8000, 105], [8000, 38000, 39], [38000, Infinity, 46]],
};

type Account = { owner: string; data: Buffer } | null;
async function accounts(keys: string[]): Promise<Account[]> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const answer: any = await fetch('https://api.mainnet-beta.solana.com', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [keys, { encoding: 'base64' }] }),
    }).then((response) => response.json()).catch(() => null);
    if (answer?.result) return answer.result.value.map((item: any) => item && { owner: item.owner, data: Buffer.from(item.data[0], 'base64') });
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
  }
  throw new Error('The Solana RPC did not answer.');
}
const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));

async function collect() {
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const known = [...(await new Draft(await readManifest()).tokens()).values()].map(({ dex, readings }) => ({ pool: readings.pool.at(-1)!, dex, reserve: readings.reserve.at(-1) ?? -1, key: hash(readings.pool.at(-1)!) }));
  const picked = Object.entries(draw).flatMap(([dex, ranges]) => ranges.flatMap(([from, to, count]) => known
    .filter((item) => item.dex === dex && item.reserve >= from && item.reserve < to).sort((a, b) => (a.key < b.key ? -1 : 1)).slice(0, count)));
  const skipped: Record<string, number> = {};
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  const readable: { pool: string; kind: PoolRead['kind']; layout: (typeof layouts)[string]; vaults: string[]; mints: string[]; side: number }[] = [];
  for (const part of chunks(picked, 100)) {
    const found = await accounts(part.map(({ pool }) => pool));
    part.forEach(({ pool, dex }, index) => {
      const account = found[index];
      const layout = account && layouts[account.owner];
      if (!layout) return skip(`${dex}: ${account ? `owner ${account.owner}` : 'account closed'}`);
      const key = (at: number) => base58(account.data.subarray(at, at + 32));
      const mints = layout.mints.map(key);
      const side = quotes[mints[1]] ? 1 : 0;
      if (!quotes[mints[side]]) return skip(`${dex}: quote not SOL/USDC/USDT`);
      readable.push({ pool, kind: layout.kind, layout, vaults: layout.vaults.map(key), mints, side });
    });
  }
  const pools: PoolRead[] = [];
  for (const part of chunks(readable, 33)) {
    const answer = await cgUncached(`${solana}/pools/multi/${part.map(({ pool }) => pool).join(',')}`);
    const list = await accounts(part.flatMap(({ pool, vaults }) => [pool, ...vaults]));
    const shown = new Map<string, any>(answer.data.map((item: any) => [item.attributes.address, item]));
    part.forEach(({ pool, kind, layout, mints, side }, index) => {
      const item = shown.get(pool);
      const [account, ...vaults] = list.slice(index * 3, index * 3 + 3);
      const vault = vaults[side];
      if (!item || !account || !vault) return skip(`${kind}: ${item ? 'vault missing' : 'not returned by CoinGecko'}`);
      const { name, unit } = quotes[mints[side]];
      if (kind === 'pumpswap' && (side !== 1 || account.data.length < 261)) return skip('pumpswap: unsupported side or missing adjustment');
      const fees = layout.fees[side].filter((at) => account.data.length >= at + 8).reduce((sum, at) => sum + account.data.readBigUInt64LE(at), 0n);
      const { attributes: a, relationships } = item;
      const trades = a.transactions?.h24;
      pools.push({
        pool, kind, quote: name, reserveUsd: a.reserve_in_usd == null ? null : Number(a.reserve_in_usd), trades24h: trades ? trades.buys + trades.sells : null,
        quoteHeld: Number(vault.data.readBigUInt64LE(64) - fees) / unit, quoteVirtual: kind === 'pumpswap' ? Number((account.data.readBigInt64LE(253) << 64n) + account.data.readBigUInt64LE(245)) / unit : 0,
        quoteUsd: Number(relationships.base_token.data.id === `solana_${mints[side]}` ? a.base_token_price_usd : a.quote_token_price_usd),
      });
    });
  }
  const candle = await cgUncached(`${solana}/pools/${solPool}/ohlcv/hour`, { aggregate: 1, limit: 1, currency: 'usd', token: solMint });
  const [, open, , , close] = candle.data.attributes.ohlcv_list[0];
  const rows = pools.map((pool) => JSON.stringify(pool)).sort().join(',\n  ');
  writeFileSync(`${poolsDir}pools.json`, `{\n "readAt": "${new Date().toISOString()}",\n "solUsd": ${(open + close) / 2},\n "picked": ${picked.length},\n "skipped": ${JSON.stringify(skipped)},\n "pools": [\n  ${rows}\n ]\n}\n`);
}

if (import.meta.main) {
  if (process.argv.includes('--collect')) await collect();
  const result = report(readPools());
  console.log(JSON.stringify(result, null, 2));
  if (process.argv.includes('--write')) {
    writeFileSync(`${poolsDir}result.json`, JSON.stringify(result, null, 2) + '\n');
    writeFileSync(`${poolsDir}points.json`, JSON.stringify(poolPoints(readPools())) + '\n');
  }
}
