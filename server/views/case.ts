import { solscanTx } from '../../shared/links.ts';
import { methodology } from '../../shared/methodology.ts';
import type { CaseToken, EvidenceItem, LiquidityEvent, TokenCase, TokenRow, Trade } from '../../shared/types.ts';
import { cg, cgAnalystOnce, num, solana, sourceMode } from '../coingecko.ts';
import { readCache } from '../read-cache.ts';
import { stateShort } from '../copy/narratives.ts';
import { say, slot } from '../copy/render.ts';
import { classify } from '../lifecycle/classify.ts';
import { baselineReturns, checkTexts, exitCase } from '../lifecycle/exit-cost.ts';
import { tradeRow } from '../lifecycle/flow.ts';
import { flowWindowOk, liquidityFlow } from '../lifecycle/liquidity.ts';
import { whoTrades } from '../lifecycle/strip.ts';
import { topTraders } from '../lifecycle/traders.ts';
import { storedToken } from '../storage/store.ts';
import { latestSnapshot, latestTokenSnapshot, meta, readingsOf, rowsOf, snapshotById, type Reading } from '../store.ts';
import { mainPool, normalizeList, normalizePool } from '../universe/pools.ts';

/** State changes that the case page lists. */
const timelineSteps = 8;

export class NotFound extends Error {}

// Optional CoinGecko evidence may be queued behind snapshot collection.
const evidenceWaitMs = 4500;
const liquidityEventsRead = 50;
const { cacheMinutes, refreshAfterMinutes } = methodology.estimateFreshness;

async function optionalEvidence<T>(task: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task.catch(() => fallback),
      new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), evidenceWaitMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** A token outside the cohort is read live and classified without history. */
export async function liveRow(mint: string) {
  let asOf = new Date().toISOString();
  const list = normalizeList(await cg(`${solana}/tokens/${mint}/pools`, { include: 'base_token,dex', page: 1 },
    cacheMinutes * 60000, (at) => { asOf = at; }))
    .filter((pool) => pool.mint === mint);
  const main = mainPool(list);
  if (!main) throw new NotFound('No Solana pools for this mint.');
  const result = classify(main.metrics, null, main.poolCreatedAt, Date.parse(asOf), `${mint}|${asOf.slice(0, 13)}`);
  const row: TokenRow = {
    mint, pool: main.pool, symbol: main.symbol, name: main.name, image: main.image, dex: main.dex,
    poolCreatedAt: main.poolCreatedAt, trendingRank: null, metrics: main.metrics, previousState: null, ...result, reason: '',
  };
  row.reason = stateShort(row);
  return { row, asOf, live: true as const };
}

/**
 * The token's row now. A snapshot follows the pool it first saw, which can be a dust pool beside the real market, so a
 * stored pool under `minLifecycleReserve` gives way to a newer reading even if the main pool hasn't changed.
 */
export async function currentRow(mint: string, stored?: TokenRow, storedAt?: Date) {
  const fallback = stored ? { row: stored, live: false as const } : null;
  if (stored && (stored.metrics.reserveUsd ?? 0) >= methodology.minLifecycleReserve) return fallback;
  const now = await optionalEvidence(liveRow(mint), null);
  return now && (now.row.pool !== stored?.pool || !storedAt || Date.parse(now.asOf) > storedAt.getTime()) ? now : fallback;
}

const recentPool = readCache<{ metrics: TokenRow['metrics']; asOf: string } | null>(500, cacheMinutes * 60000);

/** normalizePool sets solUsd only for a SOL quote. Never borrow a price from the stored reading. */
async function readSamePool(token: TokenRow) {
  const response = await cgAnalystOnce(`${solana}/pools/${token.pool}`, { include: 'base_token,quote_token,dex' });
  const pool = normalizePool(response.data, new Map());
  if (!pool || pool.pool !== token.pool || pool.mint !== token.mint || pool.dex !== token.dex) return null;
  const { reserveUsd, solUsd } = pool.metrics;
  if (reserveUsd == null || reserveUsd < 0 || solUsd == null || solUsd <= 0) return null;
  return { metrics: pool.metrics, asOf: new Date().toISOString() };
}

const caseToken = ({ mint, pool, symbol, name, image, state, score, signals, metrics }: TokenRow): CaseToken => ({
  mint, pool, symbol, name, image, state, score, signals: signals.map(({ key, hit, evidence }) => ({ key, hit, evidence })),
  metrics: { reserveUsd: metrics.reserveUsd, volume: { h24: metrics.volume.h24 } },
});

/** How the trades were read: every trade of the window (`complete`), or the newest pages of it. */
type TradeRead = { source: 'window' | 'sample'; complete: boolean; from: string | null };

/**
 * Trades of the main pool in the `tradeWindow.hours` before the reading, from CoinGecko `trades/range`, paged by cursor.
 * A past snapshot reads the window that ended at it, so a case shows who traded then, not now.
 */
async function tradesOf(pool: string, until: Date, archived: boolean): Promise<{ trades: Trade[]; read: TradeRead }> {
  const { hours, pages } = methodology.tradeWindow;
  const started = Date.now();
  const to = Math.floor((archived ? until.getTime() : started) / 60000) * 60;
  const from = to - hours * 3600;
  const valid = (trade: Trade) => !!trade.wallet && trade.usd > 0;
  try {
    const trades: Trade[] = [];
    let cursor: string | null = null;
    // Stop paging before the evidence wait runs out: what was read is kept and named as not complete.
    for (let page = 0; page < pages && (page === 0 || Date.now() < started + evidenceWaitMs - 1000); page++) {
      const response: any = await cg(`${solana}/pools/${pool}/trades/range`, { from, to, ...(cursor ? { cursor } : {}) }, archived ? 6 * 3600000 : 15 * 60000);
      trades.push(...(response?.data ?? []).map(tradeRow));
      cursor = response?.meta?.next_cursor ?? null;
      if (!cursor) break;
    }
    return { trades: trades.filter(valid), read: { source: 'window', complete: !cursor, from: new Date(from * 1000).toISOString() } };
  } catch (error) {
    // The latest-trades sample describes now, so it never stands in for a past snapshot.
    if (archived) throw error;
    const response = await cg(`${solana}/pools/${pool}/trades`, {}, 15 * 60000);
    return { trades: (response?.data ?? []).map(tradeRow).filter(valid), read: { source: 'sample', complete: false, from: null } };
  }
}

/**
 * CoinGecko liquidity events of the pool when they can be read, else reserve changes between stored snapshots.
 * Only a CoinGecko event names an add or a removal; a reserve change between snapshots is read in USD.
 */
function liquidityEvents(response: { data?: { attributes: any }[] } | null, history: Reading[]): { events: LiquidityEvent[]; read: boolean } {
  if (response) {
    try {
      return { read: true, events: (response.data ?? []).slice(0, liquidityEventsRead).map(({ attributes: a }): LiquidityEvent => ({
        at: a.block_timestamp, kind: a.kind,
        usd: (num(a.base_token_amount) ?? 0) * (num(a.base_token_price_in_usd) ?? 0) + (num(a.quote_token_amount) ?? 0) * (num(a.quote_token_price_in_usd) ?? 0),
        after: null, source: 'coingecko', tx: a.tx_hash ?? null,
      })) };
    } catch { /* fall back to reserve changes between snapshots */ }
  }
  const events: LiquidityEvent[] = [];
  for (let index = 1; index < history.length; index++) {
    const before = history[index - 1].metrics.reserveUsd;
    const after = history[index].metrics.reserveUsd;
    // Two pools of one token hold different reserves: that is not a change.
    if (history[index - 1].metrics.pool !== history[index].metrics.pool) continue;
    if (!before || after == null || Math.abs(after / before - 1) < methodology.liquidityEvent) continue;
    events.push({ at: history[index].asOf.toISOString(), kind: after > before ? 'add' : 'remove', usd: after - before, after, source: 'snapshots', tx: null });
  }
  return { events: events.reverse().slice(0, liquidityEventsRead), read: false };
}

/** The largest liquidity changes and trades behind the case, each with its transaction when CoinGecko names one. */
function evidenceOf(liquidity: LiquidityEvent[], trades: Trade[], seed: string): EvidenceItem[] {
  const usd = (value: number) => slot.usd(Math.abs(value));
  const changes = [...liquidity].sort((a, b) => Math.abs(b.usd) - Math.abs(a.usd)).slice(0, 4).map((event): EvidenceItem => {
    const named = event.source === 'coingecko';
    const add = named ? event.kind === 'add' : event.usd >= 0;
    const before = event.after != null ? event.after - event.usd : null;
    return {
      at: event.at, kind: named ? (add ? 'Liquidity Add' : 'Liquidity Remove') : 'Reserve Change',
      // A reserve change between snapshots is read in USD, so a price move changes it too: it is never called a removal.
      detail: say(named ? (add ? 'EVID_LIQ_ADD' : 'EVID_LIQ_REMOVE') : add ? 'EVID_RESERVE_UP' : 'EVID_RESERVE_DOWN', 'case_evidence',
        { usd: usd(event.usd), change: slot.change(before ? event.usd / before : null), reserve_usd: slot.usd(event.after) }, `${seed}|${event.at}`) ?? '',
      source: solscanTx(event.tx) ? 'Solscan' : 'Haircut', url: solscanTx(event.tx),
    };
  });
  const largest = [...trades].sort((a, b) => b.usd - a.usd).slice(0, 4).map((trade): EvidenceItem => ({
    at: trade.at, kind: trade.kind === 'sell' ? 'Large Sell' : 'Large Buy',
    detail: say('EVID_TRADE', 'case_evidence', { usd: usd(trade.usd), side: slot.text(trade.kind), wallet: slot.text(`${trade.wallet.slice(0, 4)}…${trade.wallet.slice(-4)}`) }, seed) ?? '',
    source: solscanTx(trade.tx) ? 'Solscan' : 'Haircut', url: solscanTx(trade.tx),
  }));
  return [...changes, ...largest].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** Token Case: what a sale returns now and six hours earlier, against the baseline, with the pool and wallet evidence. */
export async function tokenCase(mint: string, snapshotId?: number): Promise<TokenCase> {
  const newest = await latestSnapshot();
  let snapshot = newest;
  if (snapshotId !== undefined && snapshotId !== newest?.id) {
    snapshot = await snapshotById(snapshotId);
    if (!snapshot) throw new NotFound('That snapshot is no longer available.');
  }
  let rows = snapshot ? await rowsOf(snapshot.id) : [];
  let observed: TokenRow | undefined = rows.find((row) => row.mint === mint);
  let live: Awaited<ReturnType<typeof liveRow>> | undefined;
  if (snapshotId !== undefined) {
    if (!observed) throw new NotFound('Token is not in that snapshot.');
  } else {
    const current = await currentRow(mint, observed, snapshot?.asOf);
    if (current?.live) live = current;
    else if (!observed) {
      // CoinGecko did not answer in time: show the last stored reading under its own date, or wait for the live one.
      const last = await latestTokenSnapshot(mint);
      const lastRows = last ? await rowsOf(last.id) : [];
      observed = lastRows.find((row) => row.mint === mint);
      if (observed) { snapshot = last; rows = lastRows; } else live = await liveRow(mint);
    }
    if (live) { snapshot = null; rows = []; observed = undefined; }
  }
  const token = (live?.row ?? observed)!;
  const until = snapshot?.asOf ?? new Date(live!.asOf);
  const asOf = until.toISOString();
  const archived = !!observed && snapshot?.id !== newest?.id;
  const seed = `${mint}|${asOf}`;
  const pro = sourceMode() === 'pro';
  const refresh = pro && snapshotId === undefined && observed && !archived && token.dex === methodology.virtualReserve.dex
    && (token.metrics.reserveUsd ?? 0) >= methodology.minLifecycleReserve && Date.now() - until.getTime() > refreshAfterMinutes * 60000;
  const [fresh, tradeRead, stored, holders, liquidityResponse] = await Promise.all([
    // Cache failures too, so repeated visits during an outage do not spend more credits.
    refresh ? recentPool(`${mint}|${token.pool}`, () => optionalEvidence(readSamePool(token), null)) : null,
    optionalEvidence<{ trades: Trade[]; read: TradeRead | null }>(tradesOf(token.pool, until, archived), { trades: [], read: null }),
    storedToken(mint),
    // Holders and liquidity events are read as they stand now, so a past snapshot goes without them.
    pro && !archived ? optionalEvidence(cg(`${solana}/tokens/${mint}/top_holders`, { holders: 10 }, 3600000), null) as Promise<any> : null,
    pro && !archived ? optionalEvidence(cg(`${solana}/pools/${token.pool}/liquidity_events`, {}, 30 * 60000), null) as Promise<any> : null,
  ]);
  // A live read is compared only with readings of the same pool.
  const history = (await readingsOf(stored)).filter((row) => row.asOf <= until && (!live || row.metrics.pool === token.pool));

  // Liquidity Flow: the stored reading nearest `liquidityFlow.hours` before this one.
  const target = until.getTime() - methodology.liquidityFlow.hours * 3600000;
  const then = history.filter((row) => row.asOf < until)
    .sort((a, b) => Math.abs(a.asOf.getTime() - target) - Math.abs(b.asOf.getTime() - target))[0];
  const flow = liquidityFlow(token, then && flowWindowOk(until, then.asOf)
    ? { pool: token.pool, dex: token.dex, metrics: then.metrics, asOf: then.asOf } : null, until, `${seed}|liquidity`);

  const { trades, read } = tradeRead;
  const reserveUsd = token.metrics.reserveUsd;
  const { events: liquidity, read: liquidityRead } = liquidityEvents(liquidityResponse, history);
  const first = history[0];
  // The chart draws the Liquidity Flow window, so only its readings are sent.
  const reserves = history.filter((row) => flow.from && row.asOf >= new Date(flow.from) && row.metrics.pool === token.pool && row.metrics.reserveUsd != null);
  const original = exitCase(token, flow, fresh ? [] : baselineReturns(rows, asOf), { asOf, snapshotId: snapshot?.id ?? null });
  // State and verdict still describe the snapshot. Its baseline and six-hour movement don't belong to the new estimate.
  const estimate = fresh ? exitCase({ ...token, metrics: fresh.metrics }, null, [], { asOf: fresh.asOf, snapshotId: null }) : original;
  return {
    meta: { ...await meta(snapshot), asOf },
    archived,
    exitCase: { ...estimate, verdict: original.verdict, why: original.why },
    checks: checkTexts(token.dex, `${token.mint}|${estimate.asOf}|exit-case`),
    token: caseToken(token),
    coingeckoId: stored?.coingeckoId ?? null,
    flow,
    reserveHistory: { t: reserves.map((row) => row.asOf.getTime()), reserve: reserves.map((row) => row.metrics.reserveUsd!) },
    who: whoTrades({ trades, reserveUsd, complete: !!read?.complete && read.source === 'window', seed }),
    traders: topTraders({ trades, holders: holders ? holders.data?.attributes?.holders ?? [] : null, read, seed, reserveUsd }),
    timeline: [
      ...(token.poolCreatedAt ? [{ state: 'Launch' as const, at: token.poolCreatedAt }] : []),
      // Every reading where the state changed is a move.
      ...(first && !live ? history.filter((row, index) => row.state !== history[index - 1]?.state).map((row) => ({ state: row.state, at: row.asOf.toISOString() })) : [{ state: token.state, at: asOf }]),
    ].slice(-timelineSteps),
    liquidity, liquiditySource: liquidityRead ? 'coingecko' : 'snapshots',
    evidence: evidenceOf(liquidity.filter((event) => Date.parse(event.at) >= until.getTime() - methodology.tradeWindow.hours * 3600000), trades, seed),
  };
}
