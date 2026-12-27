import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../server/app.ts';
import { CoinGeckoError } from '../server/coingecko.ts';
import { DatabaseUnavailable } from '../server/db/client.ts';
import { cachedCase, cachedCases, cachedSearch, syncReads } from '../server/views/cached.ts';

/** HTTP contracts of the screen reads: cache headers, revalidation, old links and errors that name no internals. */
vi.mock('../server/views/cached.ts', async (original) => ({
  ...await original<typeof import('../server/views/cached.ts')>(),
  cachedCase: vi.fn(), cachedCases: vi.fn(), cachedSearch: vi.fn(), syncReads: vi.fn(),
}));

const mint = 'Qs37PWxDELar6hguZk5yo7Tp1rmaPUrxbZ9b2U6pump';
const path = `/api/tokens/${mint}?snapshot=2292`;
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('edge cache', () => {
  it('keeps shared snapshot reads 20 minutes at the edge and two minutes in the browser', async () => {
    vi.mocked(cachedCases).mockResolvedValue({ cases: [] } as never);
    vi.mocked(cachedSearch).mockResolvedValue({ tokens: [] } as never);
    for (const url of ['/api/cases', '/api/tokens']) {
      const response = await app.request(url);
      expect(response.headers.get('cache-control'), url).toBe('private, max-age=120');
      expect(response.headers.get('cdn-cache-control'), url).toBe('public, s-maxage=1200, stale-while-revalidate=60');
    }
  });

  it('answers 304 without a body for an unchanged snapshot', async () => {
    vi.mocked(cachedCases).mockResolvedValue({ cases: [] } as never);
    const etag = (await app.request('/api/cases')).headers.get('etag');
    expect(etag).toMatch(/^W\//);
    const unchanged = await app.request('/api/cases', { headers: { 'if-none-match': etag! } });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe('');
  });

  it('never keeps a wallet check at the edge', async () => {
    const wallet = await app.request('http://app.test/api/wallet', { method: 'POST' });
    expect(wallet.headers.get('cdn-cache-control')).toBeNull();
    expect(wallet.headers.get('cache-control')).toBe('no-store');
  });
});

describe('errors', () => {
  it('returns an uncached 503 while the snapshot database is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(syncReads).mockRejectedValueOnce(new DatabaseUnavailable(new Error('quota exceeded')));
    const response = await app.request(path);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Snapshot database is temporarily unavailable. Try again shortly.' });
    expect(response.headers.get('cdn-cache-control')).toBeNull();
    expect(cachedCase).not.toHaveBeenCalled();
  });

  it.each([
    [new CoinGeckoError(429, 'upstream rate limit'), 429, 'CoinGecko rate limit reached. Try again in a minute.'],
    [new CoinGeckoError(502, 'upstream failed'), 502, 'Unable to retrieve CoinGecko data. Try again shortly.'],
    [Object.assign(new Error('internal failure'), { status: 429 }), 500, 'Unable to complete this request. Try again shortly.'],
  ])('classifies %s as HTTP %i', async (error, status, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(cachedCase).mockRejectedValueOnce(error);
    const response = await app.request(path);
    expect(cachedCase).toHaveBeenCalledExactlyOnceWith(mint, 2292);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message });
  });
});

it('retries in the same process after PGlite becomes available', async () => {
  const directory = join(mkdtempSync(join(tmpdir(), 'api-retry-')), 'pglite');
  const lock = `${directory}.lock`;
  const owner = String(process.ppid);
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('PGLITE_DIR', directory);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  writeFileSync(lock, owner);
  const real = await vi.importActual<typeof import('../server/views/cached.ts')>('../server/views/cached.ts');
  vi.mocked(syncReads).mockImplementation(real.syncReads);
  vi.mocked(cachedCases).mockImplementation(real.cachedCases);
  try {
    expect((await app.request('/api/cases')).status).toBe(503);
    expect(readFileSync(lock, 'utf8')).toBe(owner);
    unlinkSync(lock);
    const recovered = await app.request('/api/cases');
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toMatchObject({ study: null, cases: [], meta: { asOf: null } });
  } finally {
    if (existsSync(lock) && readFileSync(lock, 'utf8') === owner) unlinkSync(lock);
    vi.unstubAllEnvs();
  }
}, 20_000);
