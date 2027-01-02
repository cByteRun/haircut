/**
 * node scripts/prerender.ts — the second half of `pnpm build`. Search crawlers of AI assistants may not run JavaScript, so
 * each screen of web/src/lib/pages.ts is written as finished HTML from the newest stored snapshot. A deployment follows every
 * snapshot, so the HTML is as fresh as the store. Other addresses get app.html, an empty page that asks not to be indexed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { digits } from '../server/storage/format.ts';
import { casesView } from '../server/views/cases.ts';

const dist = 'web/dist';
const cases = JSON.parse(JSON.stringify(await casesView(), (_, value) => (typeof value === 'number' ? digits(value) : value)));
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { render } = await vite.ssrLoadModule('/src/prerender.tsx') as typeof import('../web/src/prerender.tsx');
  const { origin, pages } = await vite.ssrLoadModule('/src/lib/pages.ts') as typeof import('../web/src/lib/pages.ts');
  const shell = readFileSync(`${dist}/index.html`, 'utf8');
  const escape = (text: string) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
  /** A replacement that must happen once: a changed template stops the build instead of publishing an empty page. */
  const put = (html: string, from: string | RegExp, to: string) => {
    if (html.split(from).length !== 2) throw new Error(`The page template has no single ${from}.`);
    return html.replace(from, () => to);
  };
  const root = '<div id="root"></div>';
  // `<` is escaped, so a token name cannot close the script.
  const data = `<script type="application/json" id="cases-data">${JSON.stringify(cases).replace(/</g, '\\u003c')}</script>`;
  for (const [path, { title, description }] of Object.entries(pages)) {
    const url = origin + path;
    let html = put(shell, /<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`);
    html = put(html, /<meta name="description"[^>]*>/, [
      `<meta name="description" content="${escape(description)}" />`, `<link rel="canonical" href="${url}" />`, '<meta property="og:type" content="website" />', '<meta property="og:site_name" content="Haircut" />',
      `<meta property="og:title" content="${escape(title)}" />`, `<meta property="og:description" content="${escape(description)}" />`, `<meta property="og:url" content="${url}" />`,
    ].join('\n    '));
    html = put(html, root, `<div id="root">${render(path, cases)}</div>\n    ${data}`);
    mkdirSync(dist + path, { recursive: true });
    writeFileSync(`${dist}${path === '/' ? '' : path}/index.html`, html);
    console.log(`${path} ${Math.round(html.length / 1024)} KB`);
  }
  writeFileSync(`${dist}/app.html`, put(shell, '</title>', '</title>\n    <meta name="robots" content="noindex" />'));
  const lastmod = cases.meta.asOf ? `<lastmod>${cases.meta.asOf.slice(0, 10)}</lastmod>` : '';
  const urls = Object.keys(pages).map((path) => `  <url><loc>${origin}${path}</loc>${path === '/' || path === '/cases' ? lastmod : ''}</url>`);
  writeFileSync(`${dist}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
} finally {
  await vite.close();
}
process.exit(0);
