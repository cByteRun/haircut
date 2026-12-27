import type { PGlite } from '@electric-sql/pglite';
import { gzipSync } from 'node:zlib';

// Measures the shared reads on an embedded copy, in-process; it has no hosted target.
if (!process.env.PGLITE_DIR?.trim() || process.env.DATABASE_URL?.trim()) {
  throw new Error('Set PGLITE_DIR to a copy made while the owner was stopped and leave DATABASE_URL empty.');
}
const { app } = await import('../server/app.ts');
const { db } = await import('../server/db/client.ts');
const { $client } = (await db()) as unknown as { $client: PGlite };
try {
  const results = [];
  for (const path of ['/api/cases', '/api/tokens']) {
    const started = performance.now();
    const response = await app.request(path);
    if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const coldMs = Math.round(performance.now() - started);
    const etag = response.headers.get('etag');
    if (!etag) throw new Error(`${path} has no ETag`);
    const conditional = await app.request(path, { headers: { 'if-none-match': etag } });
    if (conditional.status !== 304) throw new Error(`${path} did not answer the conditional request with 304`);
    results.push({ path, asOf: JSON.parse(bytes.toString()).meta.asOf, coldMs, jsonBytes: bytes.length, gzipBytes: gzipSync(bytes).length,
      browser: response.headers.get('cache-control'), edge: response.headers.get('cdn-cache-control'), conditionalStatus: conditional.status });
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await $client.close();
}
