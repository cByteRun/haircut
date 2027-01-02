/**
 * --dry-run (offline), --freeze (offline), --run (also resumes), --verify (offline).
 * Every invocation requires --dir validation/forward-v016 --work data/forward-v016
 * or another pair of separate directories. Only --run needs the Analyst key.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { access, cgAnalystOnce, num, solana, trackCoinGeckoRequests } from '../server/coingecko.ts';
import { normalizeList } from '../server/universe/pools.ts';
import { solMint, solPrice } from '../server/universe/sol-price.ts';
import { haircutOf, saleEstimateV015 } from '../shared/exit-cost.ts';
import { methodology } from '../shared/methodology.ts';
import { indexedPayouts, solSides, type ForwardSale } from './forward-check.ts';
import { forwardCriteria, scoreForward } from './score-v016.ts';

import { limits } from '../server/security.ts';

const settings = methodology.forwardCollection;
const minute = 60_000, slotMs = settings.intervalMinutes * minute, hours = settings.days * 24;
const perHour = 60 / settings.intervalMinutes, slots = hours * perHour;
const { pools: poolCount, batch, sample } = settings;
const offsets = Array.from({ length: Math.ceil(poolCount / batch) }, (_, i) => i * batch);
const reserve = limits.creditsForCollection;
const credits = slots * offsets.length + hours * poolCount + slots + 1;
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const files = ['package.json', 'pnpm-lock.yaml', 'scripts/forward-v016.ts', 'scripts/forward-check.ts', 'scripts/score-v016.ts',
  'shared/exit-cost.ts', 'shared/methodology.ts', 'shared/icons.ts', 'shared/types.ts', 'server/security.ts', 'server/coingecko.ts',
  'server/universe/pools.ts', 'server/universe/sol-price.ts', 'validation/sol-price.json', 'validation/pools/pools.json'];
const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url));
const iso = (ms: number) => new Date(ms).toISOString();
const json = (value: unknown) => JSON.stringify(value) + '\n';

// A crash may leave an unused temporary file, never half a published result.
function publish(file: string, bytes: string) {
  const temporary = file + '.' + randomUUID();
  writeFileSync(temporary, bytes, { flag: 'wx', flush: true });
  try { linkSync(temporary, file); } finally { unlinkSync(temporary); }
}

export function protocol(now: number) {
  const known: { pool: string; kind: string; quote: string; trades24h: number }[] = JSON.parse(read('validation/pools/pools.json').toString()).pools;
  const pools = [...new Set(known.filter(p => p.kind === 'pumpswap' && p.quote === 'SOL' && p.trades24h > 0)
    .sort((a, b) => b.trades24h - a.trades24h || (a.pool < b.pool ? -1 : 1)).map(p => p.pool))].slice(0, poolCount);
  if (pools.length !== poolCount) throw new Error('Insufficient historical pools.');
  const start = now + settings.delayMinutes * minute;
  return {
    writtenAt: iso(now), startsAt: iso(start), endsAt: iso(start + slots * slotMs), methodology: methodology.version,
    node: process.version, hashes: Object.fromEntries(files.map(file => [file, sha(read(file))])),
    selection: 'Top 100 active historical PumpSwap SOL quote pools by trades24h, ties by address. Fixed membership.',
    pools, quoteMint: solMint, settings,
    reading: 'Every five minutes. Last valid receipt strictly before the sale, at most 15 minutes old. Reserve USD and median active SOL/USD per batch of 50.',
    cadenceComparison: 'Secondary only. Every 60th polling slot from start models a 300-minute snapshot. Same cohort, nominal sale and reference as the five-minute arm. Missing inputs count against coverage.',
    discovery: 'One sweep per pool per UTC hour of the study, two minutes after each interval. CoinGecko sells above $40 by block time in [start,end). Count failures and possible truncation.',
    sampling: 'First by SHA256(tx|pool) in each stratum. Large means v0.15 haircut >=10% on CoinGecko volume. Inclusion min(1,cap/N). Rates describe this sample only.',
    sample, reference: 'SOL quote verified by account. All distinct SellEvents by tx, pool and instruction index. Base units and lamports before fees. Event reserves determine sale size only for retrospective scoring.',
    stop: 'No early success. Skip slots when remaining quota is unknown or below reserve plus remaining calls. Never backfill expired slots. Final sweep at end + 2 minutes, then at most one reference attempt per sampled transaction. Publish any outcome.',
    budget: { credits, reserve, minimumRemaining: credits + reserve, rpc: sample.large + sample.other + 8 },
    criteria: forwardCriteria,
  };
}
type Plan = ReturnType<typeof protocol>;

function canonical(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  if (dirname(path) === path) throw new Error('Unreachable directory.');
  return join(canonical(dirname(path)), basename(path));
}
export function paths(dir: string, work: string) {
  if (!dir || !work) throw new Error('Both --dir and --work are required.');
  const pair = [dir, work].map(path => canonical(resolve(path)));
  const protectedPaths = ['validation/forward', 'data/forward', 'data/store'].map(path => canonical(resolve(path)));
  const inside = (a: string, b: string) => a === b || a.startsWith(b + sep);
  for (const [i, path] of pair.entries()) {
    for (const other of [pair[1 - i], ...protectedPaths]) {
      if (inside(path, other) || inside(other, path)) throw new Error('Use isolated directories.');
    }
  }
  return { dir: pair[0], work: pair[1] };
}
type Paths = ReturnType<typeof paths>;

// Reserve each request durably before dispatch. An interrupted attempt stays spent and becomes a gap.
// SQLite's exclusive lock also prevents two collectors from racing to publish different results.
export function journal(work: string, hash: string, create = false) {
  const file = join(work, 'collection.sqlite');
  if (!create && !existsSync(file)) throw new Error('Missing collection journal.');
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE; COMMIT');
    if (create) {
      db.exec('CREATE TABLE plan(hash TEXT); CREATE TABLE calls(kind TEXT, id TEXT, sent INTEGER, received INTEGER, data TEXT, PRIMARY KEY(kind,id))');
      db.prepare('INSERT INTO plan VALUES (?)').run(hash);
    }
    if (db.prepare('SELECT hash FROM plan').get()?.hash !== hash) throw new Error('Wrong plan or work directory.');
  } catch (error) { db.close(); throw error; }
  const get = db.prepare('SELECT data FROM calls WHERE kind=? AND id=?');
  const reserveCall = db.prepare('INSERT INTO calls(kind,id,sent) VALUES (?,?,?)');
  const finish = db.prepare('UPDATE calls SET received=?,data=? WHERE kind=? AND id=?');
  return {
    close: () => db.close(),
    async once<T>(kind: string, id: string, request: () => Promise<T>): Promise<T | null> {
      const previous = get.get(kind, id);
      if (previous) return JSON.parse(String(previous.data));
      reserveCall.run(kind, id, Date.now());
      const value = await request().catch(() => null);
      finish.run(Date.now(), json(value), kind, id);
      return value;
    },
    rows: (kind: string) => db.prepare('SELECT * FROM calls WHERE kind=? ORDER BY sent,id').iterate(kind),
    counts: () => db.prepare('SELECT kind,count(*) AS attempts,count(*)-count(received) AS interrupted FROM calls GROUP BY kind ORDER BY kind').all(),
  };
}
type Journal = ReturnType<typeof journal>;

export function freeze(location: Paths, now: number) {
  const plan = protocol(now);
  if (plan.methodology !== 'v0.16') throw new Error('Expected v0.16.');
  for (const path of [location.dir, location.work]) {
    mkdirSync(path, { recursive: true });
    if (readdirSync(path).length) throw new Error('Freeze requires empty directories.');
  }
  const hash = sha(json(plan));
  publish(join(location.dir, 'plan.json'), json(plan));
  journal(location.work, hash, true).close();
  return hash;
}

type Reading = { pool: string; mint: string; reserveUsd: number; solUsd: number; readAt: number };
type Trade = { pool: string; tx: string; at: number; usd: number };
async function poll(pools: string[]) {
  const response = await cgAnalystOnce(solana + '/pools/multi/' + pools.join(','), { include: 'base_token,dex' });
  const readAt = Date.now();
  const list = normalizeList(response);
  const found = list.filter(p => pools.includes(p.pool) && p.dex === 'pumpswap' && p.mint !== solMint && p.metrics.solUsd! > 0
    && list.filter(other => other.pool === p.pool).length === 1);
  const solUsd = solPrice(found);
  return found.flatMap(({ pool, mint, metrics: { reserveUsd } }): Reading[] =>
    solUsd && reserveUsd != null && reserveUsd >= 0 ? [{ pool, mint, reserveUsd, solUsd, readAt }] : []);
}
export function sweep(pool: string, end: number, data: { attributes: Record<string, string> }[]) {
  const start = end - 60 * minute;
  const trades: Trade[] = [];
  let earliest = Infinity, malformed = 0;
  for (const { attributes: a } of data) {
    const at = Date.parse(a.block_timestamp);
    if (!Number.isFinite(at)) { malformed++; continue; }
    earliest = Math.min(at, earliest);
    if (a.kind !== 'sell' || at < start || at >= end) continue;
    const usd = num(a.volume_in_usd);
    if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(a.tx_hash) || !usd || usd <= settings.minimumTradeUsd) { malformed++; continue; }
    trades.push({ pool, at, tx: a.tx_hash, usd });
  }
  return { trades, malformed, truncated: data.length >= 300 && earliest >= start };
}

async function collect(plan: Plan, log: Journal) {
  const start = Date.parse(plan.startsAt);
  for (let i = Math.max(0, Math.floor((Date.now() - start) / slotMs)); i <= slots; i++) {
    const due = start + i * slotMs;
    const expired = () => Date.now() >= due + slotMs;
    await wait(Math.max(0, due - Date.now()));
    if (expired()) continue;
    if (access() !== 'analyst') throw new Error('Collection requires Analyst access.');
    const left = await log.once('quota', String(i), async () => num((await cgAnalystOnce('/key')).current_remaining_monthly_calls));
    const remaining = (slots - i) * (offsets.length + 1) + 1 + (hours - Math.floor(Math.max(0, i - 1) / perHour)) * poolCount;
    if (left == null || left < reserve + remaining) {
      console.warn(iso(Date.now()), 'Insufficient or unknown quota. Skipping slot', i);
      continue;
    }
    if (expired()) continue;
    if (i < slots) {
      await Promise.all(offsets.map(from => log.once('poll', i + '/' + from, () => poll(plan.pools.slice(from, from + batch)))));
      const sides = await log.once('sides', 'all', () => solSides(plan.pools));
      if (i % perHour === 0) console.log(iso(Date.now()), 'slot', i, 'verified sides', sides?.length ?? 0, log.counts());
    }
    if (i === 0 || i % perHour) continue;
    await wait(Math.max(0, due + settings.settleMinutes * minute - Date.now()));
    for (let from = 0; from < poolCount && !expired(); from += 4) {
      await Promise.all(plan.pools.slice(from, from + 4).map(pool => log.once('sweep', i + '/' + pool, async () => {
        const answer = await cgAnalystOnce(solana + '/pools/' + pool + '/trades', { trade_volume_in_usd_greater_than: settings.minimumTradeUsd });
        return sweep(pool, due, answer.data);
      })));
    }
  }
}

type Picked = Trade & Reading & { stratum: keyof typeof sample };
type Sale = ForwardSale & { eventIndex: number; mint: string; stratum: keyof typeof sample; sparse: Reading | null };
export function selectSales(readings: Reading[], trades: Trade[]) {
  const history = Map.groupBy(readings, r => r.pool);
  for (const list of history.values()) list.sort((a, b) => a.readAt - b.readAt);
  const ordered = new Map<string, Trade>();
  for (const trade of trades) {
    const key = trade.tx + '|' + trade.pool;
    if (!ordered.has(key)) ordered.set(key, trade);
  }
  const groups: Record<keyof typeof sample, { key: string; trade: Picked }[]> = { large: [], other: [] };
  let withoutReading = 0;
  for (const [key, trade] of ordered) {
    const reading = history.get(trade.pool)?.findLast(r => r.readAt < trade.at);
    if (!reading || trade.at - reading.readAt > methodology.forwardCheck.maxAgeMinutes * minute) { withoutReading++; continue; }
    const cut = haircutOf(saleEstimateV015({ ...reading, dex: 'pumpswap' }, trade.usd))!;
    const stratum = cut >= settings.roughCut ? 'large' : 'other';
    groups[stratum].push({ key: sha(key), trade: { ...trade, ...reading, stratum } });
  }
  const picked: Picked[] = [];
  const strata = (['large', 'other'] as const).map(stratum => {
    const group = groups[stratum].sort((a, b) => a.key < b.key ? -1 : 1);
    const take = group.slice(0, sample[stratum]);
    picked.push(...take.map(r => r.trade));
    return { stratum, eligible: group.length, picked: take.length, fraction: group.length ? take.length / group.length : null };
  });
  return { picked, strata, duplicates: trades.length - ordered.size, withoutReading };
}

async function evidence(log: Journal) {
  const readings: Reading[] = [], trades: Trade[] = [];
  const sides = new Set<string>();
  for (const row of log.rows('sides')) {
    for (const side of JSON.parse(String(row.data)) ?? []) if (side.solIsBase === false) sides.add(side.pool);
  }
  const sparse: Reading[] = [];
  for (const row of log.rows('poll')) {
    const part: Reading[] = JSON.parse(String(row.data)) ?? [];
    readings.push(...part);
    if (Number(String(row.id).split('/')[0]) % (methodology.collection.everyMinutes / settings.intervalMinutes) === 0) sparse.push(...part);
  }
  const history = Map.groupBy(sparse, r => r.pool);
  let complete = 0, truncated = 0, malformed = 0, returned = 0;
  for (const row of log.rows('sweep')) {
    const response: ReturnType<typeof sweep> | null = JSON.parse(String(row.data));
    if (!response) continue;
    returned++;
    if (response.truncated) truncated++;
    malformed += response.malformed;
    if (!response.truncated && !response.malformed) complete++;
    trades.push(...response.trades);
  }
  const { picked, ...selection } = selectSales(readings, trades);
  const sales: Sale[] = [];
  let wrongSide = 0, noReference = 0, noEvent = 0, invalidEvents = 0;
  for (const [tx, group] of Map.groupBy(picked, t => t.tx)) {
    const verified = group.filter(t => sides.has(t.pool));
    wrongSide += group.length - verified.length;
    if (!verified.length) continue;
    const events = await log.once('rpc', tx, async () => {
      await wait(350);
      return indexedPayouts(tx);
    });
    for (const { pool, at, mint, stratum, readAt, reserveUsd, solUsd } of verified) {
      if (!events) { noReference++; continue; }
      const matching = events.filter(e => e.pool === pool && !e.solIsBase);
      const own = matching.filter(e => e.quoteHeld >= e.paid &&
        [e.baseIn, e.baseReserve, e.quoteHeld, e.quoteVirtual, e.paid, e.quoteHeld + e.quoteVirtual].every(Number.isSafeInteger));
      invalidEvents += matching.length - own.length;
      if (!own.length) noEvent++;
      const prior = history.get(pool)?.findLast(r => r.mint === mint && r.readAt < at);
      const sparse = prior && at - prior.readAt <= methodology.collection.everyMinutes * minute ? prior : null;
      for (const event of own) sales.push({ ...event, tx, at, mint, stratum, readAt, reserveUsd, solUsd, sparse });
    }
  }
  const quality = {
    picked: picked.length, missing: wrongSide + noReference + noEvent, polls: readings.length,
    expectedPolls: slots * poolCount, incompleteSweeps: hours * poolCount - complete,
  };
  return {
    quality, sales, collected: {
      calls: log.counts(), expectedSweeps: hours * poolCount, returned, truncated, malformed, rows: trades.length,
      ...selection, quotePools: sides.size, wrongSide, noReference, noEvent, invalidEvents,
    },
  };
}
type Evidence = Awaited<ReturnType<typeof evidence>>;
function result(plan: Plan, rows: Evidence) {
  const starts = Date.parse(plan.startsAt), ends = Date.parse(plan.endsAt);
  if (rows.sales.some(s => !plan.pools.includes(s.pool) || s.readAt < starts || s.at >= ends
    || (s.sparse && (s.sparse.readAt < starts || s.sparse.pool !== s.pool || s.sparse.mint !== s.mint))))
    throw new Error('Evidence outside the study.');
  return {
    plan: sha(json(plan)), evidence: sha(json(rows)), collected: rows.collected, quality: rows.quality,
    scope: 'The two sampled strata together. No population rate is inferred.',
    score: scoreForward(rows.sales, rows.quality),
    eventsByStratum: rows.collected.strata.map(({ stratum }) => {
      const part = rows.sales.filter(s => s.stratum === stratum);
      return { stratum, events: part.length, pools: new Set(part.map(s => s.pool)).size };
    }),
  };
}

export function checkedPlan(dir: string) {
  const raw = readFileSync(join(dir, 'plan.json'), 'utf8');
  const plan = protocol(Date.parse(JSON.parse(raw).writtenAt));
  if (raw !== json(plan) || plan.methodology !== 'v0.16') throw new Error('Plan, code or runtime changed.');
  return { hash: sha(raw), plan };
}

export async function execute({ dir, work }: Paths, verify: boolean) {
  const { hash, plan } = checkedPlan(dir);
  const output = join(dir, 'result.json'), rows = join(dir, 'sales.json');
  if (verify) {
    const expected = result(plan, JSON.parse(readFileSync(rows, 'utf8')));
    if (json(expected) !== readFileSync(output, 'utf8')) throw new Error('Result mismatch.');
    return expected;
  }
  if (existsSync(output)) throw new Error('Already scored.');
  const log = journal(work, hash);
  try {
    await trackCoinGeckoRequests(() => collect(plan, log));
    const data = await evidence(log);
    if (checkedPlan(dir).hash !== hash) throw new Error('Plan changed during collection.');
    const report = result(plan, data);
    if (!existsSync(rows)) publish(rows, json(data));
    if (readFileSync(rows, 'utf8') !== json(data)) throw new Error('Evidence mismatch.');
    publish(output, json(report));
    return report;
  } finally { log.close(); }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    dir: { type: 'string' }, work: { type: 'string' }, 'dry-run': { type: 'boolean' },
    freeze: { type: 'boolean' }, run: { type: 'boolean' }, verify: { type: 'boolean' },
  } });
  const location = paths(values.dir ?? '', values.work ?? '');
  if ([values['dry-run'], values.freeze, values.run, values.verify].filter(Boolean).length !== 1) throw new Error('Choose one action.');
  if (values['dry-run']) console.log(json({ status: 'Offline preview only', ...location, plan: protocol(Date.now()) }));
  else if (values.freeze) console.log('Plan SHA-256', freeze(location, Date.now()));
  else console.log(json(await execute(location, !!values.verify)));
}
