import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { etag } from 'hono/etag';
import { timing } from 'hono/timing';
import { z } from 'zod';
import { shareTopics, type ShareTopic } from '../shared/share.ts';
import { CoinGeckoError } from './coingecko.ts';
import { DatabaseUnavailable } from './db/client.ts';
import { iconFor, monogram, storedSymbol } from './icons.ts';
import { caseShare } from './media/card.ts';
import { cachedCard, unfurlHtml } from './media/unfurl.ts';
import { clientKey, limiters, limits, sameOrigin, securityHeaders } from './security.ts';
import { takeSnapshot } from './snapshot.ts';
import { latestSnapshot } from './store.ts';
import { cachedCase, cachedCases, cachedSearch, syncReads, warmReads } from './views/cached.ts';
import { NotFound } from './views/case.ts';
import { walletAddress, walletExposure, WalletUnavailable } from './wallet.ts';

const mint = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const snapshotId = z.coerce.number().int().positive().max(2147483647).optional();
/** Links shared before the Exit case was the default name topics that no longer exist: they open the Exit case. */
const shareTopic = (value: string | undefined): ShareTopic => (value && Object.hasOwn(shareTopics, value) ? value as ShareTopic : 'exit');
/** Snapshot JSON and token evidence have distinct freshness windows. */
const snapshotReadPath = /^\/api\/(cases|tokens)(\/|$)/;
const sharedSnapshots = new Set(['/api/cases', '/api/tokens']);
const sharedEvidence = /^\/api\/tokens\/[^/]+$/;

export const app = new Hono();

app.use('/api/*', timing({ total: true, enabled: true, autoEnd: true }));
app.use('/api/*', securityHeaders);
// JSON compresses about ninefold; images and small bodies pass through unchanged.
app.use('/api/*', compress());
app.use('/api/*', async (c, next) => {
  await next();
  if (c.res.headers.has('cache-control')) return;
  const personal = c.req.header('authorization') !== undefined;
  const snapshot = sharedSnapshots.has(c.req.path);
  const evidence = sharedEvidence.test(c.req.path);
  const readable = c.req.method === 'GET' && (c.res.status === 200 || c.res.status === 304);
  if (!readable || personal || (!snapshot && !evidence)) {
    c.header('cache-control', 'no-store');
    return;
  }
  c.header('cache-control', snapshot ? 'private, max-age=120' : 'private, no-cache');
  if (c.res.status === 200) {
    const ttl = snapshot ? 1200 : 120;
    c.header('cdn-cache-control', `public, s-maxage=${ttl}, stale-while-revalidate=60`);
  }
});
// A repeated read of an unchanged snapshot answers 304 without the body. Weak, because the body may be compressed.
app.use('/api/*', etag({ weak: true }));
// Snapshot reads first check the shared data version, so caches of this instance never outlive a write elsewhere.
// Icons are left out: one page asks for dozens, and their image is read from the database by the route itself.
app.use('/api/*', async (c, next) => {
  if (c.req.method === 'GET' && snapshotReadPath.test(c.req.path) && !c.req.path.endsWith('/icon')) await syncReads();
  await next();
});

app.get('/api/cases', async (c) => c.json(await cachedCases()));
app.get('/api/tokens', async (c) => c.json(await cachedSearch()));
// Every token gets an icon: a redirect to an allowed image host, or an SVG monogram. See server/icons.ts.
app.get('/api/tokens/:mint/icon', async (c) => {
  const id = mint.parse(c.req.param('mint'));
  if (!limiters.icon.take(clientKey(c))) return c.body(monogram(id, ''), 200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
  const icon = await iconFor(id);
  if (icon && 'redirect' in icon) return c.redirect(icon.redirect, 302);
  if (icon) return c.body(new Uint8Array(icon.body), 200, { 'content-type': icon.type, 'cache-control': 'public, max-age=86400' });
  return c.body(monogram(id, await storedSymbol(id).catch(() => '')), 200, {
    'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
  });
});
const selection = (c: { req: { param: (name: 'mint') => string; query: (name: string) => string | undefined } }) => ({
  id: mint.parse(c.req.param('mint')), snapshot: snapshotId.parse(c.req.query('snapshot')), topic: shareTopic(c.req.query('topic')),
});
app.get('/api/tokens/:mint', async (c) => {
  const { id, snapshot } = selection(c);
  return c.json(await cachedCase(id, snapshot));
});
app.get('/api/tokens/:mint/share', async (c) => {
  const { id, snapshot, topic } = selection(c);
  return c.json((await shareCard(id, snapshot, topic)).card);
});
// Share links that unfurl on X and in chat apps: Open Graph page and the same PNG card as the share dialog.
const shareCard = async (id: string, snapshot: number | undefined, topic: ShareTopic) => {
  const view = await cachedCase(id, snapshot);
  const card = await cachedCard(`${id}|${view.exitCase.asOf}|${topic}`, async () => {
    const result = await caseShare(view, topic);
    if (!result) throw new NotFound('This finding has no shareable evidence in the selected snapshot.');
    return result;
  });
  return { view, card };
};
/** Public origin for absolute share URLs: PUBLIC_ORIGIN when set, else the forwarded or requested host. */
const publicOrigin = (c: { req: { url: string; header: (name: string) => string | undefined } }) => {
  if (process.env.PUBLIC_ORIGIN) return process.env.PUBLIC_ORIGIN;
  const url = new URL(c.req.url);
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? url.host;
  const proto = c.req.header('x-forwarded-proto') ?? url.protocol.replace(':', '');
  return /^[\w.-]+(:\d+)?$/.test(host) && /^https?$/.test(proto) ? `${proto}://${host}` : url.origin;
};
const unfurlCsp = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
app.get('/api/share/token/:mint', async (c) => {
  const { id, snapshot, topic } = selection(c);
  const { view, card } = await shareCard(id, snapshot, topic);
  const params = new URLSearchParams();
  if (view.exitCase.snapshotId != null) params.set('snapshot', String(view.exitCase.snapshotId));
  const target = `/case/${id}${params.size ? `?${params}` : ''}#${shareTopics[topic].anchor}`;
  params.set('topic', topic);
  c.header('content-security-policy', unfurlCsp);
  c.header('cache-control', 'public, max-age=600');
  return c.html(unfurlHtml({
    title: `$${(view.token.symbol || id.slice(0, 6)).toUpperCase()} · ${shareTopics[topic].title} · Haircut`,
    description: [card.headline, card.dek].filter(Boolean).join(' '), image: `/api/share/token/${id}/card.png?${params}`, target, origin: publicOrigin(c),
  }));
});
app.get('/api/share/token/:mint/card.png', async (c) => {
  const { id, snapshot, topic } = selection(c);
  const { card } = await shareCard(id, snapshot, topic);
  return c.body(new Uint8Array(Buffer.from(card.png, 'base64')), 200, {
    'content-type': 'image/png', 'cache-control': snapshot ? 'public, max-age=86400' : 'public, max-age=600', 'cross-origin-resource-policy': 'cross-origin',
  });
});
// Links to exports of screens that no longer exist open the home page instead of an error.
app.get('/api/share/*', (c) => c.redirect('/cases', 302));

/** Writes are allowed from the app's own origin only. */
app.post('/api/snapshots/refresh', async (c) => {
  if (!sameOrigin(c.req.header('origin'), c.req.url)) return c.json({ error: 'Open Haircut on its own origin.' }, 403);
  // A hosted deployment collects on its cron only, so a visitor cannot spend the API key on collection.
  if (process.env.VERCEL) return c.json({ error: 'Snapshots run on the hourly schedule.' }, 403);
  if (!limiters.refresh.take('refresh')) return c.json({ error: 'A snapshot ran recently. Try again later.' }, 429);
  const result = await takeSnapshot();
  void warmReads();
  return c.json(result);
});
app.get('/api/cron/snapshot', async (c) => {
  const secret = process.env.CRON_SECRET;
  if (!secret && process.env.VERCEL) return c.json({ error: 'Set CRON_SECRET to enable the hosted schedule.' }, 503);
  if (secret && c.req.header('authorization') !== `Bearer ${secret}`) return c.json({ error: 'Unauthorized.' }, 401);
  // The second scheduled attempt only collects if the first did not leave a recent observation.
  if (c.req.query('scheduled') === '1') {
    const latest = await latestSnapshot();
    if (latest && Date.now() - latest.asOf.getTime() < 50 * 60000) {
      return c.json({ skipped: true, id: latest.id, asOf: latest.asOf.toISOString() });
    }
  }
  return c.json(await takeSnapshot());
});

// Wallet Exposure: the address travels in the body, so it stays out of URLs, logs and browser history. Nothing is stored.
app.post('/api/wallet', async (c) => {
  // JSON only: a cross-site form or text/plain request cannot reach the route without a CORS preflight, which fails.
  if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) return c.json({ error: 'Send {"address": "…"} as JSON.' }, 415);
  if (!sameOrigin(c.req.header('origin'), c.req.url)) return c.json({ error: 'Open Haircut on its own origin.' }, 403);
  const client = clientKey(c);
  if (!limiters.walletMinute.take(client) || !limiters.walletDay.take(client)) return c.json({ error: 'Too many wallet checks from this connection. Try again later.' }, 429);
  if (!limiters.walletGlobal.take('all')) return c.json({ error: 'Wallet Exposure reached its daily limit. Try again tomorrow.' }, 429);
  const text = await c.req.text();
  if (text.length > limits.body) return c.json({ error: 'Send {"address": "…"} as JSON.' }, 413);
  let input: unknown;
  try { input = (JSON.parse(text) as { address?: unknown } | null)?.address; } catch { input = null; }
  const address = typeof input === 'string' ? walletAddress(input) : null;
  if (!address) return c.json({ error: 'That is not a Solana wallet address or a link that contains one.' }, 400);
  return c.json(await walletExposure(address));
});

app.notFound((c) => c.json({ error: 'Route not found.' }, 404));
app.onError((error, c) => {
  if (error instanceof z.ZodError) return c.json({ error: 'Invalid Solana address or snapshot.' }, 400);
  if (error instanceof NotFound) return c.json({ error: error.message }, 404);
  if (error instanceof WalletUnavailable) return c.json({ error: error.message }, error.status as 429 | 502 | 503);
  console.error(error);
  if (error instanceof DatabaseUnavailable) {
    return c.json({ error: 'Snapshot database is temporarily unavailable. Try again shortly.' }, 503);
  }
  if (error instanceof CoinGeckoError) {
    if (error.status === 429) return c.json({ error: 'CoinGecko rate limit reached. Try again in a minute.' }, 429);
    return c.json({ error: 'Unable to retrieve CoinGecko data. Try again shortly.' }, 502);
  }
  return c.json({ error: 'Unable to complete this request. Try again shortly.' }, 500);
});
