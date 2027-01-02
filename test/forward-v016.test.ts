import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as gateway from '../server/coingecko.ts';
import { checkedPlan, execute, freeze, journal, paths, protocol, selectSales, sweep } from '../scripts/forward-v016.ts';

const directory = 'validation/forward-v016';
it.runIf(existsSync(directory + '/plan.json') && !existsSync(directory + '/result.json'))('preserves the inputs of the ongoing v0.16 check', () => {
  const plan = JSON.parse(readFileSync(directory + '/plan.json', 'utf8'));
  for (const [file, hash] of Object.entries(plan.hashes)) {
    expect(createHash('sha256').update(readFileSync(file)).digest('hex'), file).toBe(hash);
  }
});

const scratch: string[] = [];
function isolated() {
  const root = mkdtempSync(join(tmpdir(), 'haircut-check-'));
  scratch.push(root);
  return paths(join(root, 'published'), join(root, 'work'));
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const minute = 60_000;
const trade = { tx: '2'.repeat(88), at: minute * 20, pool: 'p', usd: 1000 };
const reading = { readAt: minute * 19, mint: 'm', pool: 'p', reserveUsd: 4000, solUsd: 60 };
describe('v0.16 prospective plan', () => {
  it('fixes membership, cost and dates offline and rejects mixed directories', () => {
    const plan = protocol(0);
    expect(new Set(plan.pools).size).toBe(100);
    expect(Date.parse(plan.endsAt) - Date.parse(plan.startsAt)).toBe(14 * 24 * 60 * minute);
    expect(plan.budget).toEqual({ credits: 45697, reserve: 70000, minimumRemaining: 115697, rpc: 10008 });
    expect(() => paths('validation/forward', 'other')).toThrow();
    expect(() => paths('out', 'data/forward/extra')).toThrow();
    expect(() => paths('same', 'same/dir')).toThrow();
    expect(() => paths('', 'other')).toThrow();
  });
  it('rejects plan changes, a second freeze and a journal from another plan', () => {
    const pair = isolated();
    freeze(pair, 1);
    expect(() => freeze(pair, 2)).toThrow(/empty/);
    expect(() => journal(pair.work, 'another')).toThrow(/Wrong/);
    writeFileSync(join(pair.dir, 'plan.json'), JSON.stringify({ ...protocol(1), pools: [] }) + '\n');
    expect(() => checkedPlan(pair.dir)).toThrow(/changed/);
  });
  it('persists failed attempts before resuming and replays an exhausted offline period once', async () => {
    const pair = isolated();
    const hash = freeze(pair, 0);
    const log = journal(pair.work, hash);
    const failed = vi.fn(async () => { throw new Error(); });
    await log.once('quota', '1', failed);
    log.close();
    const resumed = journal(pair.work, hash);
    await resumed.once('quota', '1', failed);
    resumed.close();
    expect(failed).toHaveBeenCalledTimes(1);
    const report = await execute(pair, false);
    expect(report.quality).toMatchObject({ polls: 0, expectedPolls: 403200, incompleteSweeps: 33600 });
    expect(report.score.answer).toBe('not enough data');
    expect(await execute(pair, true)).toEqual(report);
    await expect(execute(pair, false)).rejects.toThrow(/Already/);
  });
  it('uses the last strictly earlier reading and keeps the two old-method strata separate', () => {
    const zero = { ...reading, reserveUsd: 0, readAt: trade.at - 1 };
    expect(selectSales([reading, zero], [trade]).picked[0].reserveUsd).toBe(0);
    const history = [reading, { ...reading, reserveUsd: 1, readAt: trade.at }];
    const answer = selectSales(history, [trade, trade, { ...trade, tx: 'other', usd: 100 }, { ...trade, pool: 'other' }]);
    expect(answer).toMatchObject({ duplicates: 1, withoutReading: 1 });
    expect(answer.picked.map(t => [t.stratum, t.reserveUsd])).toEqual([['large', 4000], ['other', 4000]]);
    expect(selectSales([reading], [{ ...trade, at: reading.readAt + 15 * minute + 1 }]).picked).toHaveLength(0);
    expect(selectSales([reading], [{ ...trade, at: reading.readAt + 15 * minute }]).picked).toHaveLength(1);
  });
  it('counts truncated sweeps, retains only the predetermined hour and discards unrelated fields', () => {
    const attributes = { tx_hash: trade.tx, kind: 'sell', volume_in_usd: '1000', block_timestamp: new Date(trade.at).toISOString(), sender: 'private' };
    const rows = Array(300).fill({ attributes });
    expect(sweep('p', trade.at, rows).trades).toEqual([]);
    const response = sweep('p', trade.at + 60 * minute, rows);
    expect(response.truncated).toBe(true);
    expect(response.trades[0]).toEqual(trade);
    expect(sweep('p', trade.at + 60 * minute + 1, rows).trades).toEqual([]);
  });
  it('matches payout events by transaction and pool, keeping separate indices and counting unsafe values', async () => {
    const pair = isolated();
    const log = journal(pair.work, freeze(pair, 0));
    const pool = protocol(0).pools[0];
    const event = { pool, baseIn: 1, baseReserve: 10, quoteHeld: 100e9, quoteVirtual: -10, paid: 8e9, solIsBase: false };
    await log.once('poll', '1', async () => [{ ...reading, pool }]);
    await log.once('sweep', '1', async () => ({ trades: [{ ...trade, pool }, { ...trade, pool }], malformed: 0, truncated: false }));
    await log.once('sides', 'all', async () => [{ pool, solIsBase: false }]);
    await log.once('rpc', trade.tx, async () => [
      { ...event, eventIndex: 0 }, { ...event, eventIndex: 1 }, { ...event, eventIndex: 2, pool: 'q' },
      { ...event, eventIndex: 3, baseIn: 2 ** 54 },
    ]);
    log.close();
    const report = await execute(pair, false);
    expect(report.quality).toMatchObject({ picked: 1, missing: 0 });
    expect(report.collected).toMatchObject({ invalidEvents: 1, duplicates: 1 });
    expect(report.score.collected.events).toBe(2);
    expect(await execute(pair, true)).toEqual(report);
  });
  it('skips a slot when quota arrived after its deadline', async () => {
    const pair = isolated();
    const now = Date.now();
    freeze(pair, now - (14 * 24 * 60 + 4) * minute);
    vi.spyOn(gateway, 'access').mockReturnValue('analyst');
    const request = vi.spyOn(gateway, 'cgAnalystOnce').mockImplementation(async () => {
      vi.spyOn(Date, 'now').mockReturnValue(now + 3 * minute);
      return { current_remaining_monthly_calls: 500000 };
    });
    const report = await execute(pair, false);
    expect(request).toHaveBeenCalledTimes(1);
    expect(report.quality.incompleteSweeps).toBe(33600);
  });
  it.each([[70100, 1], [70101, 101]])('checks the reserve before the last sweep at %i credits', async (left, calls) => {
    const pair = isolated();
    freeze(pair, Date.now() - (14 * 24 * 60 + 4) * minute);
    vi.spyOn(gateway, 'access').mockReturnValue('analyst');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const request = vi.spyOn(gateway, 'cgAnalystOnce').mockResolvedValue({ current_remaining_monthly_calls: left, data: [] });
    const report = await execute(pair, false);
    expect(request).toHaveBeenNthCalledWith(1, '/key');
    expect(request).toHaveBeenCalledTimes(calls);
    expect(report.quality.incompleteSweeps).toBe(33600 - (calls - 1));
  });
});
