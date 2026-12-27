import { and, desc, eq, getTableColumns, lte, sql } from 'drizzle-orm';
import { methodology } from '../shared/methodology.ts';
import type { Meta, Metrics, Sector, Source, State, StateCode, TokenRow, Transition } from '../shared/types.ts';
import { unpackSignals } from './db/signal-storage.ts';
import { cleanArchivedEvidence, legacyCode, stateReason, stateShort, transitionDetail, type TransitionMetrics } from './copy/narratives.ts';
import { format, slot, type Slot } from './copy/render.ts';
import { poolAge, zombieSignals } from './detectors/zombie.ts';
import { sourceMode } from './coingecko.ts';
import { db } from './db/client.ts';
import { snapshots, tokens, tokenStates, transitions } from './db/schema.ts';
import { invalidateReads, readCache } from './read-cache.ts';

export interface SnapshotRef { id: number; asOf: Date; source: string }

export async function latestSnapshot(): Promise<SnapshotRef | null> {
  const database = await db();
  const [row] = await database.select({ id: snapshots.id, asOf: snapshots.asOf, source: snapshots.source })
    .from(snapshots).orderBy(desc(snapshots.asOf)).limit(1);
  return row ?? null;
}

/**
 * Version of the stored data that screens read: the `data_version` sequence, moved by every write that changes them, with
 * the newest snapshot. Each instance compares it on a read and drops its caches when it moved, so an instance that did
 * not write still serves the new data on its next request.
 */
export async function dataVersion(): Promise<string> {
  const database = await db();
  const { rows: [row] } = await database.execute<{ version: string; latest: number | null }>(sql`
    select (select case when is_called then last_value else 0 end from data_version)::text as version, (select id from snapshots order by as_of desc limit 1) as latest`);
  return `${row?.version ?? 0}|${row?.latest ?? 0}`;
}

/** Record a write that changes what screens show: move the shared version and drop this instance's caches. */
export async function dataChanged() {
  const database = await db();
  await database.execute(sql`select nextval('data_version')`);
  invalidateReads();
}

export async function snapshotHistory(id?: number): Promise<SnapshotRef[]> {
  const database = await db();
  return database.select({ id: snapshots.id, asOf: snapshots.asOf, source: snapshots.source }).from(snapshots)
    .where(sql`exists (select 1 from token_states s where s.snapshot_id = ${snapshots.id}) ${id === undefined ? sql`` : sql`and ${snapshots.id} = ${id}`}`)
    .orderBy(desc(snapshots.asOf)).limit(id === undefined ? 96 : 1);
}





/** Snapshot closest to the target time among snapshots at least `minAgeMs` older than the reference. */
export async function snapshotNear(target: Date, reference: Date, minAgeMs = 3600000): Promise<SnapshotRef | null> {
  const database = await db();
  const result = await database.execute<{ id: number; as_of: string; source: string }>(sql`
    select id, as_of, source from snapshots where as_of <= ${new Date(reference.getTime() - minAgeMs)}
      and exists (select 1 from token_states s where s.snapshot_id = snapshots.id)
    order by abs(extract(epoch from (as_of - ${target}::timestamptz))), as_of, id limit 1`);
  const row = result.rows[0];
  return row ? { id: row.id, asOf: new Date(row.as_of), source: row.source } : null;
}

/** Most recent earlier snapshot with a classified token whose pool reserve is readable against its nearest baseline. */
export async function previousLiquiditySnapshot(asOf: Date): Promise<number | undefined> {
  const database = await db();
  const { hours, toleranceHours } = methodology.liquidityFlow;
  const { rows: [row] } = await database.execute<{ id: number }>(sql`
    with recent as (
      select id, as_of from snapshots where as_of < ${asOf}
        and exists (select 1 from token_states where snapshot_id = snapshots.id)
      order by as_of desc, id desc limit 96
    )
    select recent.id from recent
    join lateral (
      select id from snapshots
      where as_of between recent.as_of - (${hours + toleranceHours} * interval '1 hour')
        and recent.as_of - (${hours - toleranceHours} * interval '1 hour')
        and exists (select 1 from token_states where snapshot_id = snapshots.id)
      order by abs(extract(epoch from (as_of - (recent.as_of - ${hours} * interval '1 hour')))), as_of, id limit 1
    ) baseline on true
    where exists (
      select 1 from token_states current_read
      join token_states earlier_read on earlier_read.snapshot_id = baseline.id and earlier_read.mint = current_read.mint
      join tokens on tokens.mint = current_read.mint
      where current_read.snapshot_id = recent.id and current_read.state <> 'Unknown'
        and current_read.metrics->>'reserveUsd' is not null and (earlier_read.metrics->>'reserveUsd')::float8 > 0
        and coalesce(current_read.metrics->>'pool', tokens.pool) = coalesce(earlier_read.metrics->>'pool', tokens.pool)
    )
    order by recent.as_of desc, recent.id desc limit 1`);
  return row?.id;
}


export async function meta(snapshot: SnapshotRef | null): Promise<Meta> {
  const database = await db();
  const [{ count }] = await database.select({ count: sql<number>`count(*)::int` }).from(snapshots);
  return {
    asOf: snapshot?.asOf.toISOString() ?? null,
    snapshotId: snapshot?.id,
    source: sourceMode(),
    snapshots: count,
    collecting: count < 2,
    methodology: methodology.version,
  };
}

type SnapshotRow = TokenRow & { transitionTo: State | null };
// Token metadata can be refreshed by collection, even when the observation itself is historical.
// Dropped when the data version moves (`dataChanged`); the TTL only bounds memory.
const cachedSnapshotRows = readCache<SnapshotRow[]>(12, 30 * 60_000);

export async function rowsOf(snapshotId: number, until?: Date): Promise<SnapshotRow[]> {
  const rows = await cachedSnapshotRows(`${snapshotId}|${until?.getTime() ?? ''}`, () => loadRows(snapshotId, until));
  // Autopsy may enrich the token profile in place. Keep that change local to the requesting view.
  return rows.map((row) => ({ ...row }));
}

async function loadRows(snapshotId: number, until?: Date): Promise<SnapshotRow[]> {
  const database = await db();
  const { info: _info, infoAt: _infoAt, ...metadata } = getTableColumns(tokens);
  const last = database.select({ fromState: transitions.fromState, toState: transitions.toState, asOf: transitions.asOf })
    .from(transitions)
    .where(and(eq(transitions.mint, tokenStates.mint), until ? lte(transitions.asOf, until) : undefined))
    .orderBy(desc(transitions.asOf)).limit(1).as('last_move');
  const rows = await database.select({
    state: getTableColumns(tokenStates), token: metadata,
    change: { fromState: last.fromState, toState: last.toState, asOf: last.asOf },
  })
    .from(tokenStates).innerJoin(tokens, eq(tokens.mint, tokenStates.mint)).leftJoinLateral(last, sql`true`)
    .where(eq(tokenStates.snapshotId, snapshotId));
  return rows.map(({ state: s, token: t, change }) => {
    const row: TokenRow = {
      mint: t.mint, pool: t.pool, symbol: t.symbol, name: t.name, image: t.image, dex: t.dex, launchpad: t.launchpad,
      sector: t.sector as Sector, poolCreatedAt: t.poolCreatedAt?.toISOString() ?? null, firstSeenAt: t.firstSeenAt.toISOString(),
      sources: t.sources as Source[], trendingRank: s.trendingRank, metrics: s.metrics as Metrics, state: s.state as State,
      previousState: (change?.fromState ?? null) as State | null, changedAt: change?.asOf?.toISOString() ?? null,
      score: s.score, signals: unpackSignals(s.signals), code: 'STATE_ALIVE', why: cleanArchivedEvidence(s.why), reason: '',
    };
    row.code = (s.code as StateCode | null) ?? legacyCode(row);
    // Rows stored before codes were persisted get their reason from the templates too.
    if (!s.code) row.signals = zombieSignals(row.metrics, undefined, poolAge(row.poolCreatedAt, s.asOf.getTime()));
    if (!s.code) row.why = stateReason({ ...row, previousState: null }, `${row.mint}|${s.asOf.toISOString()}`) || row.why;
    row.reason = stateShort(row);
    return { ...row, transitionTo: (change?.toState ?? null) as State | null };
  });
}

export async function latestTokenSnapshot(mint: string): Promise<SnapshotRef | null> {
  const database = await db();
  const [row] = await database.select({ id: snapshots.id, asOf: snapshots.asOf, source: snapshots.source })
    .from(tokenStates).innerJoin(snapshots, eq(snapshots.id, tokenStates.snapshotId))
    .where(eq(tokenStates.mint, mint)).orderBy(desc(tokenStates.asOf)).limit(1);
  return row ?? null;
}

/** Before-and-after values of the metrics the lifecycle rules read, for a transition. A pair with a missing side is left out. */
function metricPairs(before: TransitionMetrics, after: TransitionMetrics, beforeScore: number, afterScore: number) {
  const pairs: [string, Slot | null, Slot | null][] = [
    ['Pool reserve', slot.usd(before.reserveUsd), slot.usd(after.reserveUsd)],
    ['Volume 24h', slot.usd(before.volume.h24), slot.usd(after.volume.h24)],
    ['Trades 24h', slot.count(before.trades.h24), slot.count(after.trades.h24)],
    ['Wallets 24h', slot.count(before.wallets.h24), slot.count(after.wallets.h24)],
    ['Zombie signals', slot.count(beforeScore), slot.count(afterScore)],
  ];
  return pairs.filter((pair): pair is [string, Slot, Slot] => !!pair[1] && !!pair[2])
    .map(([label, a, b]) => ({ label, before: format(a), after: format(b) }));
}

/** `classified` keeps moves between two classified states: a first classification out of Unknown, or a fall into it, is a data gap, not a lifecycle move. */
export async function recentTransitions(limit: number, since?: Date, mint?: string, until?: Date, classified = false): Promise<Transition[]> {
  const database = await db();
  const result = await database.execute<{
    mint: string; from_state: State; to_state: State; as_of: string; reason: string;
    symbol: string; name: string; image: string | null; pool_created_at: string | null;
    metrics: TransitionMetrics | null; score: number | null;
    before_at: string | null; before_metrics: TransitionMetrics | null; before_score: number | null;
  }>(sql`
    select tr.mint, tr.from_state, tr.to_state, tr.as_of, tr.reason, t.symbol, t.name, t.image, t.pool_created_at,
      current.metrics, current.score, previous.as_of as before_at, previous.metrics as before_metrics, previous.score as before_score
    from transitions tr join tokens t on t.mint = tr.mint
    left join lateral (
      select ${transitionMetrics} as metrics, score from token_states s where s.mint = tr.mint and s.as_of = tr.as_of limit 1
    ) current on true
    left join lateral (
      select as_of, ${transitionMetrics} as metrics, score from token_states s where s.mint = tr.mint and s.as_of < tr.as_of order by s.as_of desc limit 1
    ) previous on true
    where ${since ? sql`tr.as_of >= ${since}` : sql`true`} and ${mint ? sql`tr.mint = ${mint}` : sql`true`}
      and ${until ? sql`tr.as_of <= ${until}` : sql`true`}
      and ${classified ? sql`tr.from_state <> 'Unknown' and tr.to_state <> 'Unknown'` : sql`true`}
    order by tr.as_of desc limit ${limit}`);
  return result.rows.map((row) => ({
    mint: row.mint, symbol: row.symbol, name: row.name, image: row.image, from: row.from_state, to: row.to_state,
    at: new Date(row.as_of).toISOString(), reason: cleanArchivedEvidence(row.reason),
    detail: transitionDetail(row.from_state, row.to_state, new Date(row.as_of).toISOString(), cleanArchivedEvidence(row.reason),
      row.before_at && row.before_metrics && row.before_score != null
        ? { at: new Date(row.before_at).toISOString(), metrics: row.before_metrics, score: row.before_score } : null,
      row.metrics && row.score != null ? { metrics: row.metrics, score: row.score } : null),
    marketCapUsd: row.metrics?.marketCapUsd ?? row.metrics?.fdvUsd ?? null, volume24h: row.metrics?.volume?.h24 ?? null,
    poolCreatedAt: row.pool_created_at ? new Date(row.pool_created_at).toISOString() : null,
    changes: row.before_metrics && row.metrics && row.before_score != null && row.score != null
      ? metricPairs(row.before_metrics, row.metrics, row.before_score, row.score) : [],
  }));
}

const transitionMetrics = sql`jsonb_build_object(
  'reserveUsd', s.metrics->'reserveUsd', 'marketCapUsd', s.metrics->'marketCapUsd', 'fdvUsd', s.metrics->'fdvUsd',
  'volume', jsonb_build_object('h6', s.metrics->'volume'->'h6', 'h24', s.metrics->'volume'->'h24'),
  'trades', jsonb_build_object('h24', s.metrics->'trades'->'h24'),
  'wallets', jsonb_build_object('h6', s.metrics->'wallets'->'h6', 'h24', s.metrics->'wallets'->'h24')
)`;



/** Each mint's stored observation nearest `target`, within `toleranceMs` of it: the earlier reading of a Liquidity Flow. */
export async function observationsNear(mints: string[], target: Date, toleranceMs: number): Promise<Map<string, { asOf: Date; metrics: Metrics }>> {
  if (!mints.length) return new Map();
  const database = await db();
  const list = sql.join(mints.map((mint) => sql`${mint}`), sql`, `);
  const result = await database.execute<{ mint: string; as_of: string; metrics: Metrics }>(sql`
    select distinct on (mint) mint, as_of, metrics from token_states
    where mint in (${list}) and as_of between ${new Date(target.getTime() - toleranceMs)} and ${new Date(target.getTime() + toleranceMs)}
    order by mint, abs(extract(epoch from (as_of - ${target}::timestamptz)))`);
  return new Map(result.rows.map((row) => [row.mint, { asOf: new Date(row.as_of), metrics: row.metrics }]));
}

export async function tokenHistory(mint: string) {
  const database = await db();
  return database.select({ asOf: tokenStates.asOf, state: tokenStates.state, metrics: tokenStates.metrics, score: tokenStates.score, code: tokenStates.code })
    .from(tokenStates).where(eq(tokenStates.mint, mint)).orderBy(tokenStates.asOf);
}
