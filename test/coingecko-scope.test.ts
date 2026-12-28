import { afterEach, describe, expect, it, vi } from 'vitest';
import { cg, cgUncached, solana } from '../server/coingecko.ts';
import { limits } from '../server/security.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('CoinGecko network scope', () => {
  it.each(['', 'test-analyst-key'])('blocks out-of-scope paths before transport (key: %j)', async (key) => {
    vi.stubEnv('COINGECKO_API', key);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    await expect(cg('/onchain/networks/eth/trending_pools')).rejects.toMatchObject({ status: 400 });
    await expect(cg(`${solana}/../eth/trending_pools`)).rejects.toMatchObject({ status: 400 });
    await expect(cg('/onchain/pools/megafilter')).rejects.toMatchObject({ status: 400 });
    await expect(cg('/onchain/pools/megafilter', { networks: 'solana,eth' })).rejects.toMatchObject({ status: 400 });
    await expect(cgUncached('/onchain/wallets/11111111111111111111111111111111/balances', {
      networks: 'eth',
    })).rejects.toMatchObject({ status: 400 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the public transport on the Solana path', async () => {
    vi.stubEnv('COINGECKO_API', '');
    const fetch = vi.fn().mockResolvedValue(Response.json({ data: [] }));
    vi.stubGlobal('fetch', fetch);

    await expect(cg(`${solana}/trending_pools`)).resolves.toEqual({ data: [] });
    expect(fetch).toHaveBeenCalledWith(
      new URL('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools'),
      expect.objectContaining({ redirect: 'error' }),
    );
  });
});

describe('credits kept for collection', () => {
  const read = async (left: number | undefined) => {
    vi.resetModules();
    vi.stubEnv('COINGECKO_API', 'test-analyst-key');
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: URL | string | Request) => {
      const path = new URL(input instanceof Request ? input.url : input).pathname;
      asked.push(path.split('/').at(-1)!);
      return Response.json(path.endsWith('/key') ? { current_remaining_monthly_calls: left } : { data: [] });
    }));
    return { asked, ...await import('../server/coingecko.ts') };
  };

  it('stops a visitor read once only the credits of collection are left, and lets collection go on', async () => {
    const { asked, cg, cgUncached, trackCoinGeckoRequests } = await read(limits.creditsForCollection - 1);
    await expect(cg(`${solana}/tokens/a/pools`)).rejects.toMatchObject({ status: 503 });
    await expect(cgUncached(`${solana}/tokens/b/pools`)).rejects.toMatchObject({ status: 503 });
    expect(asked).toEqual(['key']);
    await expect(trackCoinGeckoRequests(() => cg(`${solana}/trending_pools`))).resolves.toEqual({ data: [] });
    expect(asked).toEqual(['key', 'trending_pools']);
  });

  it.each([limits.creditsForCollection, undefined])('reads while credits are left or unknown (%j), and asks for them once', async (left) => {
    const { asked, cg } = await read(left);
    await Promise.all([cg(`${solana}/tokens/a/pools`), cg(`${solana}/tokens/b/pools`)]);
    expect(asked.sort()).toEqual(['key', 'pools', 'pools']);
  });
});
