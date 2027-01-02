import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { CasesView } from '../shared/types.ts';
import { origin, pages } from '../web/src/lib/pages.ts';
import { render } from '../web/src/prerender';

/** What a crawler reads without JavaScript. An empty store must still give a page with words. */
const none = { meta: { asOf: null, source: 'pro', snapshots: 0, collecting: true, methodology: 'test' }, hours: 6, study: null, casesAt: null, counts: { Healthy: 0, Draining: 0, Dead: 0, Unknown: 0 }, cases: [], controls: [] } as CasesView;
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

it('every listed page has its own title and description, one heading and readable text', () => {
  for (const field of ['title', 'description'] as const) expect(new Set(Object.values(pages).map((page) => page[field])).size).toBe(Object.keys(pages).length);
  for (const path of Object.keys(pages)) {
    const html = render(path, none);
    expect(html.match(/<h1/g), path).toHaveLength(1);
    expect(words(html).length, path).toBeGreaterThan(300);
  }
});

it('answers the questions people search for, with the figures of the formula', () => {
  const text = words(render('/method', none));
  expect(text).toContain('Why is my swap worth less than my wallet balance?');
  // $1,000 into $10,000 of quote: 1,000 × 10,000 ÷ 11,000.
  expect(text).toContain('returns an estimated $909 before fees: a 9.1% haircut');
});

it('robots.txt lets search crawlers in and names the sitemap', () => {
  const robots = readFileSync('web/public/robots.txt', 'utf8');
  expect(robots).not.toMatch(/^Disallow: \//m);
  expect(robots).toContain(`Sitemap: ${origin}/sitemap.xml`);
  expect(existsSync('scripts/prerender.ts')).toBe(true);
  // An address that is not a page gets the empty shell, which asks not to be indexed.
  expect(JSON.parse(readFileSync('vercel.json', 'utf8')).rewrites.at(-1).destination).toBe('/app.html');
});
