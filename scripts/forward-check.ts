/**
 * The estimate against sales made after its formula was fixed, docs/ACCURACY.md#sales-made-later.
 * The rules and the hash of the formula are written first, the sales come later, and they are scored once.
 *
 *   node scripts/forward-check.ts --freeze                          write validation/forward/plan.json; refuses when it exists
 *   node --env-file=.env scripts/forward-check.ts --run             collect until the end, then read the payouts and score once.
 *                                                                   Started again, it goes on from data/forward
 *   node scripts/forward-check.ts                                   recompute the published result from the stored sales
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cgUncached, solana } from '../server/coingecko.ts';
import { latestSnapshot, rowsOf } from '../server/store.ts';
import { normalizeList } from '../server/universe/pools.ts';
import { solMint, solPrice } from '../server/universe/sol-price.ts';
import { haircutOf, saleEstimateV015 as saleEstimate } from '../shared/exit-cost.ts';
// The completed v0.15 experiment retains its own parameters and scoring function.
const methodology = { version: 'v0.15' };

const option = (name: string, fallback: string) => { const at = process.argv.indexOf(name); return at < 0 ? fallback : process.argv[at + 1]; };
export const forwardDir = option('--dir', 'validation/forward');
const workDir = option('--work', 'data/forward');
const minute = 60000;

/** What a result depends on: the formula, its parameters and this file. */
const frozenFiles = ['shared/exit-cost.ts', 'shared/methodology.ts', 'scripts/forward-check.ts', 'server/universe/pools.ts', 'server/universe/sol-price.ts'];
const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const hashes = () => Object.fromEntries(frozenFiles.map((file) => [file, sha256(readFileSync(new URL(`../${file}`, import.meta.url)))]));

export const rules = {
  saleUsd: [100, 5000], readEveryMinutes: 5, readingMinutes: 15, within: 0.03,
  /** The main question: sales with an estimated haircut of `from` or more. Fewer sales or pools than this give no answer. */
  large: { from: 0.2, minSales: 30, minPools: 10, share: 0.9 },
  /** Asked beside it and never instead of it. */
  groups: [[0, 0.05], [0.05, 0.2], [0.2, 0.5], [0.5, 1]],
  /**
   * Payouts read from the chain, chosen before any payout is known: every sale whose haircut looks like `rough` or more by
   * CoinGecko's dollar value, up to `maxLarge`, and `others` of the rest, both in the order of the SHA-256 of the transaction.
   */
  sample: { rough: 0.1, maxLarge: 2000, others: 500 },
  /** Pools join by trending and new lists each hour, up to this many, and never leave. */
  maxPools: 500,
} as const;
export interface Plan { writtenAt: string; startsAt: string; endsAt: string; settleMinutes: number; methodology: string; rules: typeof rules; hashes: Record<string, string>; pools: string[] }

/** One executed sale: the event of the PumpSwap program, in base units and lamports, and the last reading before it. */
export interface ForwardSale {
  tx: string; pool: string; at: number; solIsBase: boolean; baseIn: number; baseReserve: number; quoteHeld: number; quoteVirtual: number; paid: number;
  readAt: number; reserveUsd: number; solUsd: number;
}

export function scoreSale(sale: ForwardSale) {
  const value = sale.baseIn * (sale.quoteHeld + sale.quoteVirtual) / sale.baseReserve;
  const valueUsd = value / 1e9 * sale.solUsd;
  const estimate = saleEstimate({ dex: 'pumpswap', reserveUsd: sale.reserveUsd, solUsd: sale.solUsd }, valueUsd);
  const half = sale.reserveUsd / 2;
  return { pool: sale.pool, solIsBase: sale.solIsBase, valueUsd, cut: haircutOf(estimate)!, miss: estimate.returnUsd! / valueUsd - sale.paid / value, missBefore: half / (half + valueUsd) - sale.paid / value };
}
type Scored = ReturnType<typeof scoreSale>;

const round = (value: number | undefined) => (value == null ? null : Number(value.toFixed(6)));
function summary(list: Scored[]) {
  const near = (miss: number) => Math.abs(miss) <= rules.within;
  const misses = list.map(({ miss }) => miss).sort((a, b) => a - b);
  const sizes = misses.map(Math.abs).sort((a, b) => a - b);
  const pools = [...Map.groupBy(list, ({ pool }) => pool).values()];
  return {
    sales: list.length, pools: pools.length, within: list.filter(({ miss }) => near(miss)).length,
    /** Pools where more than half of the sales are within, so one busy pool cannot carry the answer unseen. */
    poolsWithin: pools.filter((part) => part.filter(({ miss }) => near(miss)).length > part.length / 2).length,
    largestPool: Math.max(0, ...pools.map((part) => part.length)),
    median: round(misses[misses.length >> 1]), absMedian: round(sizes[sizes.length >> 1]), worst: round(sizes.at(-1)),
    /** The same sales under the formula of v0.14, without the virtual reserve. */
    withinBefore: list.filter(({ missBefore }) => near(missBefore)).length,
  };
}

export function report(sales: ForwardSale[]) {
  const scored = sales.map(scoreSale).filter(({ valueUsd }) => valueUsd >= rules.saleUsd[0] && valueUsd <= rules.saleUsd[1]);
  const { from, minSales, minPools, share } = rules.large;
  const large = summary(scored.filter(({ cut }) => cut >= from));
  return {
    methodology: methodology.version, read: sales.length, scored: scored.length, large,
    answer: large.sales < minSales || large.pools < minPools ? 'not enough data' : large.within / large.sales >= share ? 'passed' : 'failed',
    /** Pools where SOL is the base. They are inside every number here, and shown apart too. */
    solIsBase: summary(scored.filter((sale) => sale.solIsBase)),
    groups: rules.groups.map(([low, high]) => ({ from: low, to: high, ...summary(scored.filter(({ cut }) => cut >= low && (cut < high || high === 1))) })),
  };
}

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const digit = new Map([...alphabet].map((char, index) => [char, BigInt(index)]));
function decode(text: string) {
  let value = 0n;
  for (const char of text) value = value * 58n + digit.get(char)!;
  const hex = value.toString(16);
  return Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex');
}
function encode(bytes: Buffer) {
  let text = '';
  for (let value = BigInt(`0x${bytes.toString('hex')}`); value; value /= 58n) text = alphabet[Number(value % 58n)] + text;
  return '1'.repeat(Math.max(0, bytes.findIndex((byte) => byte !== 0))) + text;
}
type Paid = Pick<ForwardSale, 'pool' | 'solIsBase' | 'baseIn' | 'baseReserve' | 'quoteHeld' | 'quoteVirtual' | 'paid'>;
const eventTag = 'e445a52e51cb9a1d';
/**
 * The sales of a token for SOL in a transaction. In most pools SOL is the quote and a sale is a SellEvent, at the offsets of
 * validation/sales/query.sql. In some SOL is the base, and the same sale is a BuyEvent: SOL out at 24, SOL held at 56,
 * tokens held at 64, virtual tokens 57 bytes before the end, after a command name of any length. The tokens that moved the
 * price are the smaller of 72 and 120, as one command names them before its fee and the other after it. A sale that does
 * not follow the pool's own formula is left out and counted. A purchase looks the same from the other side of the pair,
 * so the caller keeps only the events that fit the side SOL is on in the pool.
 */
export function sellEvents(data: string[]): Paid[] {
  return data.map(decode).flatMap((bytes): Paid[] => {
    const kind = bytes.subarray(0, 16).toString('hex');
    const at = (offset: number) => Number(bytes.readBigUInt64LE(offset));
    if (kind === `${eventTag}3e2f370aa503dc2a` && bytes.length >= 416) {
      return [{ pool: encode(bytes.subarray(128, 160)), solIsBase: false, baseIn: at(24), baseReserve: at(56), quoteHeld: at(64), quoteVirtual: Number(bytes.readBigInt64LE(400)), paid: at(72) }];
    }
    if (kind === `${eventTag}67f4521f2cf57777` && bytes.length >= 505) {
      const [paid, held, tokens] = [at(24), at(56), at(64) + Number(bytes.readBigInt64LE(bytes.length - 57))];
      const baseIn = Math.min(at(72), at(120));
      return Math.abs(held * baseIn / (tokens + baseIn) / paid - 1) <= 1e-4 ? [{ pool: encode(bytes.subarray(128, 160)), solIsBase: true, baseIn, baseReserve: tokens, quoteHeld: held, quoteVirtual: 0, paid }] : [];
    }
    return [];
  });
}
async function rpc<T>(method: string, params: unknown[], attempts = 8): Promise<T | null> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const answer: any = await fetch('https://api.mainnet-beta.solana.com', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }).then((response) => response.json()).catch(() => null);
    if (answer?.result) return answer.result;
    if (attempt + 1 < attempts) await sleep(1500 * (attempt + 1));
  }
  return null;
}
const pumpProgram = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';

/** The two Anchor discriminators precede the SellEvent fields. Only used for SOL as quote. */
export function indexedSellEvents(data: string[]): (Paid & { eventIndex: number })[] {
  return data.flatMap((raw, eventIndex) => {
    if (!raw || raw.startsWith('1') || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(raw)) return [];
    const bytes = decode(raw);
    if (bytes.length < 416 || bytes.subarray(0, 16).toString('hex') !== eventTag + '3e2f370aa503dc2a') return [];
    const baseIn = bytes.readBigUInt64LE(24);
    const baseReserve = bytes.readBigUInt64LE(56);
    const quoteHeld = bytes.readBigUInt64LE(64);
    const paid = bytes.readBigUInt64LE(72);
    const quoteVirtual = (bytes.readBigInt64LE(408) << 64n) + bytes.readBigUInt64LE(400);
    const effective = quoteHeld + quoteVirtual;
    if (!baseReserve || !baseIn || effective <= 0n || effective > 0xffffffffffffffffn) return [];
    return [{ eventIndex, pool: encode(bytes.subarray(128, 160)), solIsBase: false,
      baseIn: Number(baseIn), baseReserve: Number(baseReserve), quoteHeld: Number(quoteHeld),
      quoteVirtual: Number(quoteVirtual), paid: Number(paid) }];
  });
}

/** One RPC attempt. Retain the flattened instruction index even for unrelated programs. */
export async function indexedPayouts(tx: string) {
  const found = await rpc<any>('getTransaction', [tx, { encoding: 'json', maxSupportedTransactionVersion: 1 }], 1);
  const meta = found?.meta;
  if (found?.transaction?.signatures?.[0] !== tx || meta?.err !== null || !Array.isArray(meta.innerInstructions)) return null;
  const keys = [...found.transaction.message.accountKeys, ...meta.loadedAddresses?.writable ?? [], ...meta.loadedAddresses?.readonly ?? []];
  return indexedSellEvents(meta.innerInstructions.flatMap((group: any) =>
    group.instructions.map((ix: any) => keys[ix.programIdIndex] === pumpProgram ? ix.data : '')));
}

export async function payouts(tx: string): Promise<Paid[] | null> {
  const found = await rpc<any>('getTransaction', [tx, { encoding: 'json', maxSupportedTransactionVersion: 1 }]);
  return found && sellEvents(found.meta.innerInstructions.flatMap((inner: any) => inner.instructions).map(({ data }: { data: string }) => data));
}
/** Which side SOL is on: true when it is the base mint of the pool account, false when the quote. Other pools are left out. */
export async function solSides(pools: string[]): Promise<{ pool: string; solIsBase: boolean }[]> {
  const sides: { pool: string; solIsBase: boolean }[] = [];
  for (let from = 0; from < pools.length; from += 100) {
    const part = pools.slice(from, from + 100);
    const found = await rpc<any>('getMultipleAccounts', [part, { encoding: 'base64' }]);
    for (const [index, account] of (found?.value ?? []).entries()) {
      if (account?.owner !== pumpProgram) continue;
      const bytes = Buffer.from(account?.data[0] ?? '', 'base64');
      const [base, quote] = [43, 75].map((at) => (bytes.length >= at + 32 ? encode(bytes.subarray(at, at + 32)) : null));
      if (base === solMint || quote === solMint) sides.push({ pool: part[index], solIsBase: base === solMint });
    }
  }
  return sides;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
const lines = <T>(name: string): T[] => (existsSync(join(workDir, name)) ? readFileSync(join(workDir, name), 'utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line) as T] : []; } catch { return []; } }) : []);
const add = (name: string, value: unknown) => appendFileSync(join(workDir, name), `${JSON.stringify(value)}\n`);
const save = (name: string, value: unknown) => writeFileSync(join(forwardDir, name), `${JSON.stringify(value, null, 1)}\n`);
const readPlan = (): Plan => JSON.parse(readFileSync(join(forwardDir, 'plan.json'), 'utf8'));

async function freeze() {
  if (existsSync(join(forwardDir, 'plan.json'))) throw new Error('A plan is already written. It is never changed.');
  const snapshot = await latestSnapshot();
  const stored = snapshot ? await rowsOf(snapshot.id) : [];
  const read: { pool: string; kind: string; quote: string; trades24h: number | null }[] = JSON.parse(readFileSync('validation/pools/pools.json', 'utf8')).pools;
  const pools = [...new Set([...stored.filter((row) => row.dex === 'pumpswap' && row.metrics.solUsd != null && row.metrics.trades.h24! > 0).map((row) => row.pool),
    ...read.filter((item) => item.kind === 'pumpswap' && item.quote === 'SOL' && item.trades24h! > 0).map((item) => item.pool)])].sort();
  const starts = Date.now() + 2 * minute;
  mkdirSync(forwardDir, { recursive: true });
  const plan: Plan = {
    writtenAt: new Date().toISOString(), startsAt: new Date(starts).toISOString(), endsAt: new Date(starts + Number(option('--hours', '24')) * 60 * minute).toISOString(),
    settleMinutes: Number(option('--settle', '10')), methodology: methodology.version, rules, hashes: hashes(), pools,
  };
  save('plan.json', plan);
  console.log(`${pools.length} pools, ${plan.startsAt} to ${plan.endsAt}, plan SHA-256 ${sha256(readFileSync(join(forwardDir, 'plan.json')))}`);
}

interface Poll { at: number; solUsd: number | null; reserves: Record<string, number>; traded: string[] }
interface Trade { tx: string; pool: string; at: number; usd: number }

async function run() {
  const plan = readPlan();
  if (JSON.stringify(plan.hashes) !== JSON.stringify(hashes())) throw new Error('The formula or this script changed since the plan was written.');
  if (existsSync(join(forwardDir, 'result.json'))) throw new Error('Already scored.');
  mkdirSync(workDir, { recursive: true });
  const [starts, ends] = [Date.parse(plan.startsAt), Date.parse(plan.endsAt)];
  const pools = new Set([...plan.pools, ...lines<string>('pools.jsonl')]);
  const trades = new Map(lines<Trade>('trades.jsonl').map((trade) => [`${trade.tx}|${trade.pool}`, trade]));
  const log = (event: string, value: object = {}) => { const entry = { at: new Date().toISOString(), event, ...value }; add('log.jsonl', entry); console.log(JSON.stringify(entry)); };
  const sides = new Map(lines<{ pool: string; solIsBase: boolean }>('sides.jsonl').map(({ pool, solIsBase }) => [pool, solIsBase]));
  // Asked while the pools are traded, so one closed later still has its side.
  const learnSides = async () => { for (const side of await solSides([...pools].filter((pool) => !sides.has(pool)))) { sides.set(side.pool, side.solIsBase); add('sides.jsonl', side); } };
  await learnSides();
  log('start', { sides: sides.size, pools: pools.size, trades: trades.size });
  await sleep(starts - Date.now());

  let traded: string[] = [];
  async function poll() {
    const list = [...pools];
    const found = (await Promise.all(Array.from({ length: Math.ceil(list.length / 50) }, (_, index) => cgUncached(`${solana}/pools/multi/${list.slice(index * 50, index * 50 + 50).join(',')}`, { include: 'base_token,dex' })
      .then(normalizeList).catch((error: Error) => { log('poll error', { message: error.message }); return []; })))).flat().filter((item) => item.dex === 'pumpswap' && item.metrics.solUsd != null && item.metrics.reserveUsd != null);
    // The time after the answer: a sale made while it travelled is not counted as later than it.
    const entry: Poll = { at: Date.now(), solUsd: solPrice(found), reserves: Object.fromEntries(found.map((item) => [item.pool, item.metrics.reserveUsd!])), traded: found.filter((item) => item.metrics.trades.h24! > 0).map((item) => item.pool) };
    if (found.length) { add('readings.jsonl', entry); traded = entry.traded; }
  }
  const swept = new Map<string, number>();
  /** Pools with more sales in an hour than one answer holds. They are asked after every reading. */
  const busy = new Set<string>();
  async function sales(asked: string[]) {
    let [errors, missed] = [0, 0];
    await Promise.all(asked.map(async (pool) => {
      const from = Date.now();
      try {
        const { data } = await cgUncached(`${solana}/pools/${pool}/trades`, { trade_volume_in_usd_greater_than: 40 });
        const times = data.map(({ attributes: a }: any) => Date.parse(a.block_timestamp));
        if (data.length >= 300) {
          if (Math.min(...times) > from - 90 * minute) busy.add(pool);
          if (Math.min(...times) > (swept.get(pool) ?? starts)) missed++;
        }
        for (const { attributes: a } of data) {
          const trade: Trade = { tx: a.tx_hash, pool, at: Date.parse(a.block_timestamp), usd: Number(a.volume_in_usd) };
          if (a.kind !== 'sell' || trade.at < starts || trade.at > ends || trades.has(`${trade.tx}|${pool}`)) continue;
          trades.set(`${trade.tx}|${pool}`, trade);
          add('trades.jsonl', trade);
        }
        swept.set(pool, from);
      } catch { errors++; }
    }));
    return { asked: asked.length, errors, missed };
  }
  async function sweep() {
    const read = await sales(traded);
    let errors = 0;
    const lists = [...Array.from({ length: 5 }, (_, page) => ['trending_pools', page + 1] as const), ...Array.from({ length: 10 }, (_, page) => ['new_pools', page + 1] as const)];
    for (const [name, page] of lists) {
      const list = await cgUncached(`${solana}/${name}`, { include: 'base_token,dex', page }).then(normalizeList).catch(() => { errors++; return []; });
      for (const { pool, dex, metrics } of list) if (dex === 'pumpswap' && metrics.solUsd != null && !pools.has(pool) && pools.size < rules.maxPools) { pools.add(pool); add('pools.jsonl', pool); }
    }
    await learnSides();
    log('sweep', { ...read, sides: sides.size, listErrors: errors, busy: busy.size, sales: trades.size, pools: pools.size });
  }

  let sweeping: Promise<void> | null = null;
  // The first sweep comes after one reading, to find the busy pools.
  let due = starts + rules.readEveryMinutes * minute;
  for (let next = Date.now(); next < ends; next = Math.max(next + rules.readEveryMinutes * minute, Date.now())) {
    await sleep(next - Date.now());
    await poll().catch((error: Error) => log('poll error', { message: error.message }));
    if (sweeping) continue;
    const whole = Date.now() >= due;
    if (whole) due = Date.now() + 60 * minute;
    sweeping = (whole ? sweep() : sales([...busy]).then((read) => { if (read.errors || read.missed) log('busy', read); }))
      .catch((error: Error) => log('sweep error', { message: error.message })).finally(() => { sweeping = null; });
  }
  await sweeping;
  await sleep(ends + plan.settleMinutes * minute - Date.now());
  if (!traded.length) traded = lines<Poll>('readings.jsonl').at(-1)?.traded ?? [];
  await sweep();
  await finish(plan, [...trades.values()], sides, log);
}

async function finish(plan: Plan, trades: Trade[], sides: Map<string, boolean>, log: (event: string, value?: object) => void) {
  const readings = lines<Poll>('readings.jsonl');
  const before = (pool: string, at: number) => {
    const last = readings.findLast((entry) => entry.at < at);
    return last && at - last.at <= rules.readingMinutes * minute && last.solUsd && last.reserves[pool] != null ? { readAt: last.at, reserveUsd: last.reserves[pool], solUsd: last.solUsd } : null;
  };
  const fresh = trades.flatMap((trade) => { const reading = before(trade.pool, trade.at); return reading ? [{ ...trade, reading }] : []; });
  const rough = (trade: (typeof fresh)[number]) => haircutOf(saleEstimate({ dex: 'pumpswap', reserveUsd: trade.reading.reserveUsd, solUsd: trade.reading.solUsd }, trade.usd))!;
  const ordered = fresh.map((trade) => ({ trade, key: sha256(trade.tx) })).sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ trade }) => trade);
  const { sample } = rules;
  const large = ordered.filter((trade) => rough(trade) >= sample.rough);
  // CoinGecko's value can sit under the sale's own, so the small ones start a little below the smallest size scored.
  const others = ordered.filter((trade) => rough(trade) < sample.rough && trade.usd >= rules.saleUsd[0] * 0.8 && trade.usd <= rules.saleUsd[1] * 1.2);
  const picked = [...large.slice(0, sample.maxLarge), ...others.slice(0, sample.others)];
  log('picked', { sales: trades.length, fresh: fresh.length, large: large.length, others: others.length, picked: picked.length });
  const sales: ForwardSale[] = [];
  const counts = { notReturned: 0, noEvent: 0 };
  // Kept as they come, so an interrupted run does not ask again.
  const known = new Map(lines<{ tx: string; events: Paid[] }>('payouts.jsonl').map(({ tx, events }) => [tx, events]));
  const left = [...Map.groupBy(picked, (trade) => trade.tx).values()];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let group = left.shift(); group; group = left.shift()) {
      const { tx } = group[0];
      const events = known.get(tx) ?? await payouts(tx);
      if (!events) { counts.notReturned += group.length; continue; }
      if (!known.has(tx)) add('payouts.jsonl', { tx, events });
      for (const trade of group) {
        const own = events.filter((event) => event.pool === trade.pool && event.solIsBase === sides.get(trade.pool));
        if (!own.length) counts.noEvent++;
        for (const event of own) sales.push({ tx: trade.tx, at: trade.at, ...event, ...trade.reading });
      }
    }
  }));
  sales.sort((a, b) => a.at - b.at || (a.tx < b.tx ? -1 : 1));
  writeFileSync(join(forwardDir, 'sales.json'), `[\n${sales.map((sale) => JSON.stringify(sale)).join(',\n')}\n]\n`);
  const planHash = sha256(readFileSync(join(forwardDir, 'plan.json')));
  const gaps = readings.slice(1).filter((entry, index) => entry.at - readings[index].at > rules.readingMinutes * minute).length;
  save('result.json', { plan: planHash, startsAt: plan.startsAt, endsAt: plan.endsAt, collected: { readings: readings.length, gaps, sales: trades.length, withoutFreshReading: trades.length - fresh.length, large: large.length, others: others.length, picked: picked.length, ...counts }, ...report(sales) });
  log('scored', { sales: sales.length, ...counts });
}

if (import.meta.main) {
  if (process.argv.includes('--freeze')) await freeze();
  else if (process.argv.includes('--run')) await run();
  else console.log(JSON.stringify(report(JSON.parse(readFileSync(join(forwardDir, 'sales.json'), 'utf8'))), null, 2));
  process.exit(0);
}
