/**
 * /pokemon AND /pokemon/<slug>, DEV MODE ONLY (MIC-093 preview).
 *
 * The finished pages will be static files, which the CDN hands to anyone before a flag can be read. So
 * while Brian is looking at them they are drawn here instead, per request, and only for a browser in
 * dev mode: `?dev=1` in the address, or the cookie an earlier `?dev=1` visit left. Everyone else gets
 * the same 404 page as any unknown address. Not in the sitemap, linked from nowhere, always noindex.
 *
 * NEVER CACHED: the answer depends on a cookie, which is not part of the CDN's cache key.
 *
 * TO GO LIVE: merge the MIC-093 branch (static pages) and delete this file, its two rewrites in
 * vercel.json and its test.
 */
const { SITE_NAME } = require('./_lib');
const { getShell, compose } = require('./_shell');
const snapshot = require('../scripts/seo/pokemon-pages.json');

const COOKIE = 'michi_dev';
const NOT_FOUND = `<title>Page not found · ${SITE_NAME}</title>\n    <meta name="robots" content="noindex" />`;

/** Same words as src/lib/devFlagRules.ts: true, false, or null when the address says nothing. */
function devParam(query) {
  const raw = query && query.dev;
  if (raw === undefined) return null;
  const v = String(Array.isArray(raw) ? raw[0] : raw).trim().toLowerCase();
  if (['', '1', 'on', 'true', 'yes'].includes(v)) return true;
  if (['0', 'off', 'false', 'no'].includes(v)) return false;
  return null;
}

const hasCookie = (req) => String(req.headers.cookie || '').split(';').some((c) => c.trim() === `${COOKIE}=1`);

/** `?dev=1` also turns on the app's own switch; dev mode turned off in the app turns these off too. */
const SYNC = `<script>try{if(/[?&]dev(=|&|$)/.test(location.search))localStorage.setItem('michi.dev','1');else if(localStorage.getItem('michi.dev')!=='1'){document.cookie='${COOKIE}=; Max-Age=0; Path=/pokemon';location.reload()}}catch(e){}</script>`;

function send(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(html);
}

module.exports = async (req, res) => {
  const asked = devParam(req.query);
  if (asked === true) res.setHeader('Set-Cookie', `${COOKIE}=1; Max-Age=2592000; Path=/pokemon; SameSite=Lax; Secure`);
  if (asked === false) res.setHeader('Set-Cookie', `${COOKIE}=; Max-Age=0; Path=/pokemon; SameSite=Lax; Secure`);
  if (asked === true || (asked === null && hasCookie(req))) {
    const slug = String((req.query && req.query.slug) || '').trim();
    const species = slug ? snapshot.species.find((s) => s.slug === slug) : null;
    if (!slug || species) {
      const html = slug
        ? (await import('../scripts/seo/pokemonPage.mjs')).renderPokemonPage(snapshot, species)
        : (await import('../scripts/seo/pokemonIndex.mjs')).renderPokemonIndex(snapshot);
      return send(res, 200, html.replace('<head>', () => `<head>\n${SYNC}`));
    }
  }
  const shell = await getShell(req);
  return send(res, 404, shell ? compose(shell, { head: NOT_FOUND, body: '' }) : `<!doctype html><html lang="en"><head>${NOT_FOUND}</head><body>Page not found</body></html>`);
};
