/**
 * The estimate against executed sales, docs/ACCURACY.md#real-sales. PumpSwap, sales paid in SOL, 2026-12-18 UTC.
 *
 *   node scripts/sales-accuracy.ts                                      score the stored export
 *   node scripts/sales-accuracy.ts --write                              store the result in validation/sales/result.json and
 *                                                                       every compared sale in compared.csv and points.json
 *   node --env-file-if-exists=.env scripts/sales-accuracy.ts --collect  read what the export lacks: the hourly SOL price and token
 *                                                                       supply from CoinGecko, every reading of the sold
 *                                                                       pools that day from the public store (`git fetch
 *                                                                       origin snapshots`), cashback from the Solana RPC
 *
 * `sales.csv` is the answer of `query.sql`: its rows of tracked pools, unchanged. The rest of the export was not compared. The limits below were written down before the query ran.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { cg, solana } from '../server/coingecko.ts';
import { unpackShard, type Manifest } from '../server/storage/format.ts';
import { saleEstimate } from '../shared/exit-cost.ts';
import { methodology } from '../shared/methodology.ts';

export const salesDir = 'validation/sales/';
export const plan = {
  saleUsd: [100, 5000], snapshotMinutes: 15, minSales: 300, minPools: 30,
  /** H1: before fees, the median absolute error is under `median` and `share` of sales are within `within`. */
  beforeFees: { median: 0.01, share: 0.9, within: 0.03 },
  /** H2: the median fee is at least this share of the value sold. */
  fee: 0.005,
  /** The official fee scale may enter the estimate when it gives the right fee, within `bps`, for most sales of `share` of the pools. */
  scale: { share: 0.95, bps: 1 },
} as const;

/** Official PumpSwap scale: market cap in SOL from which a total fee in basis points applies. github.com/pump-fun/pump-public-docs, FEE_PROGRAM_README.md */
export const feeScale = [
  [0, 125], [420, 120], [1470, 115], [2460, 110], [3440, 105], [4420, 100], [9820, 95], [14740, 90], [19650, 85], [24560, 80], [29470, 75], [34380, 70], [39300, 65],
  [44210, 60], [49120, 55], [54030, 52.5], [58940, 50], [63860, 47.5], [68770, 45], [73681, 42.5], [78590, 40], [83500, 37.5], [88400, 35], [93330, 32.5], [98240, 30],
] as const;
/** Ages in minutes at which the error is measured again, because the app itself collects every `collection.everyMinutes`. */
const ages = [0, 60, 180, 300];

const revision = 'ef99146ab6825e9dc014a3cd08bbddf35f40af14';
const day = '2026-12-18';
const sol = { mint: 'So11111111111111111111111111111111111111112', pool: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE' };

export interface Sale {
  at: number; tx: string; pool: string; tracked: boolean; stratumSales: number;
  baseIn: bigint; baseReserve: bigint; quoteReserve: bigint; virtualQuote: bigint; grossOut: bigint; fees: bigint; userOut: bigint;
}
/** Hour of the day in UTC → mean of the hourly candle's open and close. */
export interface SolPrice { source: string; pool: string; usd: Record<string, number> }
/** CoinGecko readings of each sold pool: `reserve[i]` and `price[i]` belong to the snapshot of `times[i]`, null when the pool was not in it. `supply` is FDV ÷ price on the day of collection. */
export interface PoolReadings { supply: number | null; reserve: (number | null)[]; price: (number | null)[] }
export interface Readings { revision: string; times: string[]; pools: Record<string, PoolReadings> }

/** Lamports of cashback by transaction. Some coins pay it instead of a creator fee, and the query did not export the field. */
export type Cashback = Record<string, string>;

export function parseSales(csv: string): Sale[] {
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const names = head.split(',');
  return lines.map((line) => {
    const cells = line.split(',');
    if (cells.length !== names.length) throw new Error(`Unexpected row: ${line}`);
    const of = (name: string) => cells[names.indexOf(name)];
    const big = (name: string) => BigInt(of(name));
    const at = Date.parse(of('block_timestamp').replace(' UTC', 'Z').replace(' ', 'T'));
    if (!Number.isFinite(at)) throw new Error(`Unexpected time: ${line}`);
    return {
      at, tx: of('tx_signature'), pool: of('pool'), tracked: of('is_tracked') === 'true', stratumSales: Number(of('stratum_sales')),
      baseIn: big('base_in'), baseReserve: big('base_reserve'), quoteReserve: big('quote_reserve'), virtualQuote: big('virtual_quote'),
      grossOut: big('gross_out'), fees: big('lp_fee') + big('protocol_fee') + big('creator_fee'), userOut: big('user_out'),
    };
  });
}

/** What the program pays before fees: x·y=k in whole units, rounded down. */
export const officialOut = (sale: Sale) =>
  (sale.quoteReserve + sale.virtualQuote) * sale.baseIn / (sale.baseReserve + sale.baseIn);

/** What the three exported fees do not explain. */
export const unexplained = (sale: Sale) => sale.grossOut - sale.fees - sale.userOut;

const ofValue = (sale: Sale, lamports: bigint) =>
  Number(lamports) / (Number(sale.baseIn) * Number(sale.quoteReserve + sale.virtualQuote) / Number(sale.baseReserve));

function solAt(price: SolPrice, at: number) {
  const usd = price.usd[new Date(at).toISOString().slice(0, 13)];
  if (!usd) throw new Error(`No SOL price for ${new Date(at).toISOString()}`);
  return usd;
}

const parsed = new WeakMap<Readings, number[]>();
/** Position of the newest snapshot at least `age` minutes before the sale; −1 when it is more than 15 minutes older than that. */
function snapshotBefore(sale: Sale, readings: Readings, age = 0) {
  let times = parsed.get(readings);
  if (!times) parsed.set(readings, times = readings.times.map((time) => Date.parse(time)));
  const target = sale.at - age * 60000;
  const last = times.findLastIndex((time) => time < target);
  return last >= 0 && target - times[last] <= plan.snapshotMinutes * 60000 ? last : -1;
}

/** One sale beside the estimate. `shown` and the errors are null without a reading from the last 15 minutes before `age`. */
export function score(sale: Sale, price: SolPrice, readings: Readings, age = 0) {
  const usd = solAt(price, sale.at);
  const valueUsd = Number(sale.baseIn) * Number(sale.quoteReserve + sale.virtualQuote) / Number(sale.baseReserve) / 1e9 * usd;
  // Only that snapshot: a pool missing from it has no fresh reading.
  const last = snapshotBefore(sale, readings, age);
  const reserve = readings.pools[sale.pool]?.reserve[last] ?? null;
  const shownUsd = saleEstimate({ dex: 'pumpswap', reserveUsd: reserve, solUsd: usd }, valueUsd).returnUsd;
  const shown = shownUsd == null ? null : shownUsd / valueUsd;
  const returned = ofValue(sale, sale.grossOut);
  const received = ofValue(sale, sale.userOut);
  return {
    tx: sale.tx, pool: sale.pool, valueUsd, reserve, snapshotAt: reserve == null ? null : Date.parse(readings.times[last]), shown, returned, received, fee: returned - received, feeOfPayout: 1 - Number(sale.userOut) / Number(sale.grossOut),
    beforeFees: shown == null ? null : shown - returned, afterFees: shown == null ? null : shown - received,
  };
}

/** Nearest-rank percentile. */
export function percentile(values: number[], share: number): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] : null;
}

const round = (value: number | null) => (value == null ? null : Number(value.toFixed(6)));
const spread = (errors: number[]) => ({
  median: round(percentile(errors, 0.5)), p10: round(percentile(errors, 0.1)), p90: round(percentile(errors, 0.9)),
  absMedian: round(percentile(errors.map(Math.abs), 0.5)), absP90: round(percentile(errors.map(Math.abs), 0.9)),
});

/** The fee by the official scale, from the market cap that CoinGecko shows, against the fee charged. */
export function scaleCheck(sales: Sale[], price: SolPrice, readings: Readings) {
  const byPool = new Map<string, boolean[]>();
  for (const sale of sales) {
    const last = snapshotBefore(sale, readings);
    const { supply, price: prices } = readings.pools[sale.pool] ?? { supply: null, price: [] };
    const tokenUsd = prices[last];
    if (supply == null || tokenUsd == null) continue;
    const marketCap = tokenUsd * supply / solAt(price, Date.parse(readings.times[last]));
    const bps = feeScale.findLast(([from]) => marketCap >= from)![1];
    const hit = Math.abs(bps - (1 - Number(sale.userOut) / Number(sale.grossOut)) * 1e4) <= plan.scale.bps;
    byPool.set(sale.pool, [...(byPool.get(sale.pool) ?? []), hit]);
  }
  const hits = (list: boolean[]) => list.filter(Boolean).length;
  const pools = [...byPool.values()];
  const matched = pools.filter((list) => hits(list) > list.length / 2).length;
  return {
    pools: pools.length, matched, share: round(matched / pools.length), sales: pools.flat().length, salesMatched: hits(pools.flat()),
    usable: matched / pools.length >= plan.scale.share,
  };
}

export function report(sales: Sale[], price: SolPrice, readings: Readings) {
  const tracked = sales.filter((sale) => sale.tracked);
  const scored = (age: number) => tracked.map((sale) => score(sale, price, readings, age)).filter(({ valueUsd }) => valueUsd >= plan.saleUsd[0] && valueUsd <= plan.saleUsd[1]);
  const inRange = scored(0);
  const compared = inRange.filter((item) => item.shown != null);
  const before = compared.map((item) => item.beforeFees!);
  const pools = new Set(compared.map((item) => item.pool)).size;
  const within = before.filter((error) => Math.abs(error) <= plan.beforeFees.within).length;
  // A fee is read from the sale itself and needs no snapshot.
  const fees = inRange.map((item) => item.fee);
  const fee = percentile(fees, 0.5);
  const enough = compared.length >= plan.minSales && pools >= plan.minPools;
  const beforeFees = spread(before);
  // Shown on the Method page. Picked by rank, so no one chooses a flattering sale: the middle miss, the 90th percentile and the worst.
  const ranked = [...compared].sort((a, b) => Math.abs(a.beforeFees!) - Math.abs(b.beforeFees!) || (a.tx < b.tx ? -1 : 1));
  const example = (rank: 'median' | 'p90' | 'worst', q: number) => ranked.slice(Math.max(0, Math.ceil(q * ranked.length) - 1)).slice(0, 1).map((item) => ({
    rank, tx: item.tx, valueUsd: round(item.valueUsd), estimateUsd: round(item.shown! * item.valueUsd), paidUsd: round(item.returned * item.valueUsd), receivedUsd: round(item.received * item.valueUsd), miss: round(item.beforeFees),
  }));
  return {
    day, lastSale: new Date(Math.max(...sales.map((sale) => sale.at))).toISOString(), methodology: methodology.version, plan,
    sales: { trackedThatDay: tracked[0]?.stratumSales ?? 0, sampled: tracked.length, inRange: inRange.length, withoutFreshSnapshot: inRange.filter((item) => item.snapshotAt == null).length,
      unavailable: inRange.filter((item) => item.snapshotAt != null && item.shown == null).length, compared: compared.length, pools },
    beforeFees: { ...beforeFees, within, withinShare: compared.length ? round(within / compared.length) : null },
    afterFees: spread(compared.map((item) => item.afterFees!)),
    fee: { sales: fees.length, pools: new Set(inRange.map((item) => item.pool)).size, median: round(fee), p10: round(percentile(fees, 0.1)), p90: round(percentile(fees, 0.9)),
      ofPayout: round(percentile(inRange.map((item) => item.feeOfPayout), 0.5)) },
    scale: scaleCheck(tracked, price, readings),
    // Grouped by the haircut the estimate showed: that is what a reader sees before selling.
    byHaircut: methodology.salesCheck.groups.map(({ from, to }) => {
      const list = compared.filter((item) => 1 - item.shown! >= from && (1 - item.shown! < to || to === 1));
      const errors = list.map((item) => Math.abs(item.beforeFees!));
      return { from, to, sales: list.length, pools: new Set(list.map((item) => item.pool)).size, within: errors.filter((error) => error <= plan.beforeFees.within).length,
        absMedian: round(percentile(errors, 0.5)), worst: round(percentile(errors, 1)) };
    }),
    byAge: ages.map((minutes) => {
      const list = scored(minutes).filter((item) => item.beforeFees != null);
      const errors = list.map((item) => Math.abs(item.beforeFees!));
      return { minutes, sales: list.length, pools: new Set(list.map((item) => item.pool)).size, absMedian: round(percentile(errors, 0.5)), absP90: round(percentile(errors, 0.9)),
        within: errors.filter((error) => error <= plan.beforeFees.within).length };
    }),
    examples: [...example('median', 0.5), ...example('p90', 0.9), ...example('worst', 1)],
    h1: !enough ? 'not enough data' : percentile(before.map(Math.abs), 0.5)! < plan.beforeFees.median && within / compared.length >= plan.beforeFees.share ? 'confirmed' : 'not confirmed',
    h2: !enough ? 'not enough data' : fee! >= plan.fee ? 'confirmed' : 'not confirmed',
  };
}

const comparedSales = (sales: Sale[], price: SolPrice, readings: Readings) => sales.filter((sale) => sale.tracked).map((sale) => ({ at: sale.at, ...score(sale, price, readings) }))
  .filter((item) => item.shown != null && item.valueUsd >= plan.saleUsd[0] && item.valueUsd <= plan.saleUsd[1])
  .sort((a, b) => a.shown! - b.shown! || (a.tx < b.tx ? -1 : 1));

/** The same sales as dots for the chart: the haircut shown and the haircut the pool took, in percent. */
export const salePoints = (sales: Sale[], price: SolPrice, readings: Readings) => comparedSales(sales, price, readings).map((item) => [item.shown!, item.returned].map((kept) => Number(((1 - kept) * 100).toFixed(3))));

/** Every compared sale for a reader, the largest haircut shown first. */
export function comparedCsv(sales: Sale[], price: SolPrice, readings: Readings) {
  const rows = comparedSales(sales, price, readings);
  const cents = (share: number, value: number) => (share * value).toFixed(2);
  return ['sold_at_utc,sale_usd,haircut_shown_percent,estimate_usd,pool_paid_usd,miss_points,seller_got_usd,pool,transaction',
    ...rows.map((item) => [new Date(item.at).toISOString().slice(0, 19), item.valueUsd.toFixed(2), ((1 - item.shown!) * 100).toFixed(2), cents(item.shown!, item.valueUsd), cents(item.returned, item.valueUsd),
      (item.beforeFees! * 100).toFixed(2), cents(item.received, item.valueUsd), item.pool, `https://solscan.io/tx/${item.tx}`].join(','))].join('\n') + '\n';
}

const json = <T>(name: string): T => JSON.parse(readFileSync(salesDir + name, 'utf8'));
export const readSales = () => ({ sales: parseSales(readFileSync(`${salesDir}sales.csv`, 'utf8')), price: json<SolPrice>('sol-price.json'), readings: json<Readings>('snapshots.json'), cashback: json<Cashback>('cashback.json') });

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(text: string) {
  let value = 0n;
  for (const char of text) value = value * 58n + BigInt(alphabet.indexOf(char));
  const hex = value.toString(16);
  return Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex');
}

/** The `cashback` field of the SellEvent of one sale, 376 bytes into the event. */
async function cashbackOf(sale: Sale): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const answer: any = await fetch('https://api.mainnet-beta.solana.com', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [sale.tx, { encoding: 'json', maxSupportedTransactionVersion: 1 }] }),
    }).then((response) => response.json()).catch(() => null);
    if (answer?.result) {
      const event = (answer.result.meta.innerInstructions as { instructions: { data: string }[] }[]).flatMap((inner) => inner.instructions).map(({ data }) => base58(data))
        .find((bytes) => bytes.length >= 416 && bytes.subarray(0, 16).toString('hex') === 'e445a52e51cb9a1d3e2f370aa503dc2a'
          && bytes.readBigUInt64LE(24) === sale.baseIn && bytes.readBigUInt64LE(56) === sale.baseReserve);
      if (!event) throw new Error(`No SellEvent of this sale in ${sale.tx}`);
      return event.readBigUInt64LE(376).toString();
    }
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }
  throw new Error(`The Solana RPC did not return ${sale.tx}`);
}

async function collect() {
  const answer = await cg(`${solana}/pools/${sol.pool}/ohlcv/hour`, { aggregate: 1, before_timestamp: Date.parse(`${day}T23:59:59Z`) / 1000, limit: 24, currency: 'usd', token: sol.mint });
  const candles = (answer.data.attributes.ohlcv_list as number[][]).map(([time, open, , , close]) => [new Date(time * 1000).toISOString().slice(0, 13), (open + close) / 2] as const)
    .filter(([hour]) => hour.startsWith(day)).sort();
  if (candles.length !== 24) throw new Error(`Expected 24 hourly candles, got ${candles.length}.`);
  const price: SolPrice = { source: 'CoinGecko pool OHLCV, SOL/USDC on Orca, mean of open and close of each hour', pool: sol.pool, usd: Object.fromEntries(candles) };
  writeFileSync(`${salesDir}sol-price.json`, JSON.stringify(price, null, 2) + '\n');

  const sold = [...new Set(parseSales(readFileSync(`${salesDir}sales.csv`, 'utf8')).filter((sale) => sale.tracked).map((sale) => sale.pool))].sort();
  const git = (...args: string[]) => execFileSync('git', args, { maxBuffer: 1e8 });
  const file = (path: string) => git('show', `${revision}:${path}`);
  const manifest: Manifest = JSON.parse(file('manifest.json').toString());
  const taken = manifest.times.filter(([, at]) => new Date(at).toISOString().startsWith(day)).sort((a, b) => a[1] - b[1]);
  const place = new Map(taken.map(([id], index) => [id, index]));
  const pools: Record<string, PoolReadings> = Object.fromEntries(sold.map((pool) => [pool, { supply: null, reserve: taken.map(() => null), price: taken.map(() => null) }]));
  for (const { file: name } of Object.values(manifest.tokens)) {
    for (const { dex, readings } of unpackShard(JSON.parse(brotliDecompressSync(file(name)).toString())).values()) {
      if (dex !== 'pumpswap') continue;
      readings.id.forEach((id, index) => {
        const at = place.get(id);
        const pool = pools[readings.pool[index]];
        if (at === undefined || !pool) return;
        pool.reserve[at] = readings.reserve[index];
        pool.price[at] = readings.price[index];
      });
    }
  }
  for (let from = 0; from < sold.length; from += 50) {
    const answer = await cg(`${solana}/pools/multi/${sold.slice(from, from + 50).join(',')}`);
    for (const { attributes: a } of answer.data) {
      const supply = Number(a.fdv_usd) / Number(a.base_token_price_usd);
      if (supply > 0 && Number.isFinite(supply)) pools[a.address].supply = Math.round(supply);
    }
  }
  const rows = sold.map((pool) => `    ${JSON.stringify(pool)}: ${JSON.stringify(pools[pool])}`).join(',\n');
  const times = taken.map(([, at]) => new Date(at).toISOString());
  writeFileSync(`${salesDir}snapshots.json`, `{\n  "revision": "${revision}",\n  "times": ${JSON.stringify(times)},\n  "pools": {\n${rows}\n  }\n}\n`);
}

async function collectCashback() {
  const found: Cashback = existsSync(`${salesDir}cashback.json`) ? json('cashback.json') : {};
  const left = parseSales(readFileSync(`${salesDir}sales.csv`, 'utf8')).filter((sale) => unexplained(sale) !== 0n && !found[sale.tx]);
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let sale = left.shift(); sale; sale = left.shift()) found[sale.tx] = await cashbackOf(sale);
  }));
  writeFileSync(`${salesDir}cashback.json`, JSON.stringify(Object.fromEntries(Object.entries(found).sort()), null, 2) + '\n');
}

if (import.meta.main) {
  if (process.argv.includes('--collect')) await Promise.all([collect(), collectCashback()]);
  const { sales, price, readings } = readSales();
  const result = report(sales, price, readings);
  console.log(JSON.stringify(result, null, 2));
  if (process.argv.includes('--write')) {
    writeFileSync(`${salesDir}result.json`, JSON.stringify(result, null, 2) + '\n');
    writeFileSync(`${salesDir}compared.csv`, comparedCsv(sales, price, readings));
    writeFileSync(`${salesDir}points.json`, JSON.stringify(salePoints(sales, price, readings)) + '\n');
  }
}
