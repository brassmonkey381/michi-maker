/** MIC-093 preview: /pokemon is a 404 for everyone except a browser in dev mode. Run: `npm test`. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const handler = require('../../api/pokemon-preview.js');

async function get(query: Record<string, string>, cookie = '') {
  const headers: Record<string, string> = {};
  const res = { statusCode: 0, body: '', setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; }, end(b: string) { res.body = b; } };
  await handler({ query, headers: { cookie } }, res);
  // Whatever the answer, it must never be stored by the CDN or a search engine.
  assert.equal(headers['cache-control'], 'private, no-store');
  assert.match(headers['x-robots-tag'], /noindex/);
  return { status: res.statusCode, body: res.body, cookie: headers['set-cookie'] };
}

test('without dev mode every /pokemon address is a 404 that gives nothing away', async () => {
  for (const [q, c] of [[{}, ''], [{ slug: 'turtwig' }, ''], [{ slug: 'turtwig', dev: '2' }, ''], [{ slug: 'turtwig' }, 'michi_dev=0; other=1'], [{ slug: 'turtwig', dev: '0' }, 'michi_dev=1']] as [Record<string, string>, string][]) {
    const r = await get(q, c);
    assert.equal(r.status, 404);
    assert.doesNotMatch(r.body, /turtwig|Pokémon cards/i);
  }
});

test('?dev=1 shows the page and remembers it; the cookie alone then works; ?dev=0 forgets', async () => {
  const first = await get({ slug: 'turtwig', dev: '1' });
  assert.equal(first.status, 200);
  assert.match(first.body, /Turtwig/);
  assert.match(first.cookie, /^michi_dev=1; .*Path=\/pokemon/);
  assert.equal((await get({}, 'a=b; michi_dev=1')).status, 200);
  assert.match((await get({ slug: 'turtwig', dev: '0' }, 'michi_dev=1')).cookie, /Max-Age=0/);
  assert.equal((await get({ slug: 'missingno', dev: '1' })).status, 404);
});

test('the pages stay out of the sitemap, and the routes sit before the 404 catch-all', () => {
  assert.doesNotMatch(readFileSync(new URL('../../api/sitemap.js', import.meta.url), 'utf8'), /pokemon/);
  const { rewrites } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const at = (s: string) => rewrites.findIndex((r: { source: string }) => r.source === s);
  assert.ok(at('/pokemon') >= 0 && at('/pokemon/:slug') >= 0 && at('/pokemon/:slug') < at('/:path*'));
});
