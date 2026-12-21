/**
 * The link preview for /pokemon/<slug>: 1200x630, the Pokemon's name, how many cards it has, and up
 * to five of them fanned out. `/api/og-pokemon?slug=turtwig`.
 *
 * Same tools as og-image-binder.js (@vercel/og, then sharp to a JPEG small enough for every
 * scraper), but no database: everything comes from api/_pokemonOg.json, written by
 * scripts/seo/build-pokemon-og-data.mjs. The query only picks a key in that file, so this can never
 * be made to fetch an address someone else chose.
 *
 * A picture that is slow or broken is left out and the rest close up. An unknown slug, or a render
 * that fails, redirects to the site picture so a share always shows something.
 */
/* global __dirname */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const POKEMON = require('./_pokemonOg.json');

const W = 1200;
const H = 630;
const CARD_W = 252;
const CARD_H = 352;
const FETCH_MS = 5000;

const CACHE = 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=2592000';
const CACHE_PARTIAL = 'public, max-age=300, s-maxage=600';

// The app's own light colours (tcgscan-theme, neutral): text, textSecondary, background.
const INK = '#000000';
const SUB = '#60646C';
const GROUND = '#ffffff';

const h = (type, props, ...children) => ({ type, props: { ...props, children } });

let fontCache = null;
function fonts() {
  if (!fontCache) {
    const file = (name) => fs.readFileSync(path.join(__dirname, 'fonts', name));
    fontCache = [
      { name: 'Fraunces', data: file('fraunces-latin-700-normal.woff'), weight: 700, style: 'normal' },
      { name: 'Inter', data: file('inter-latin-400-normal.woff'), weight: 400, style: 'normal' },
      { name: 'Inter', data: file('inter-latin-700-normal.woff'), weight: 700, style: 'normal' },
    ];
  }
  return fontCache;
}

/** One card as a data URI at the size it is drawn (sharp reads WebP, Satori does not), or null. */
async function loadCard(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return null;
    const jpg = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(CARD_W, CARD_H, { fit: 'fill' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpg.toString('base64')}`;
  } catch {
    return null;
  }
}

function countLine(total, langs) {
  const cards = `${total.toLocaleString('en-US')} ${total === 1 ? 'card' : 'cards'}`;
  if (langs === 'both') return `${cards}, English and Japanese`;
  return `${cards}, ${langs === 'ja' ? 'Japanese' : 'English'}`;
}

function layout(name, total, langs, cards) {
  // Neither font has the two signs in Nidoran's names (they would be fetched as emoji), so say it.
  const spoken = name.replace(/^(.*)\u2640$/, 'female $1').replace(/^(.*)\u2642$/, 'male $1');
  const title = `Every ${spoken} card`;
  const n = cards.length;
  const mid = (n - 1) / 2;
  const step = 204;
  const fan = cards.map((src, i) => {
    const off = i - mid;
    return h('img', {
      src,
      width: CARD_W,
      height: CARD_H,
      style: {
        position: 'absolute',
        left: W / 2 - CARD_W / 2 + off * step,
        top: 232 + off * off * 9,
        width: CARD_W,
        height: CARD_H,
        borderRadius: 13,
        transform: `rotate(${off * 4}deg)`,
        boxShadow: '0 10px 26px rgba(0, 0, 0, 0.28)',
      },
    });
  });
  const text = (value, style) => h('div', { style: { display: 'flex', whiteSpace: 'nowrap', ...style } }, value);
  return h(
    'div',
    { style: { display: 'flex', position: 'relative', width: W, height: H, background: GROUND, overflow: 'hidden', fontFamily: 'Inter' } },
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'absolute', left: 0, top: n ? 34 : 190, width: W } },
      text(title, { fontFamily: 'Fraunces', fontWeight: 700, fontSize: title.length > 24 ? 66 : 80, lineHeight: 1.15, color: INK }),
      text(countLine(total, langs), { fontSize: 34, lineHeight: 1.3, marginTop: 6, color: SUB }),
    ),
    ...fan,
    h(
      'div',
      { style: { display: 'flex', position: 'absolute', left: 0, bottom: 18, width: W, justifyContent: 'center' } },
      text('michi-maker.com', { fontSize: 28, fontWeight: 700, lineHeight: 1, color: INK, background: GROUND, borderRadius: 26, padding: '12px 24px' }),
    ),
  );
}

function siteImage(res) {
  res.statusCode = 302;
  res.setHeader('location', '/og.png');
  res.setHeader('cache-control', CACHE_PARTIAL);
  return res.end();
}

module.exports = async (req, res) => {
  const slug = String((req.query && req.query.slug) || '').trim().toLowerCase();
  const entry = Object.hasOwn(POKEMON, slug) ? POKEMON[slug] : null;
  if (!entry) return siteImage(res);
  try {
    const [name, total, urls, langs] = entry;
    const cards = (await Promise.all(urls.map(loadCard))).filter(Boolean);
    // @vercel/og is ESM-only and this file is CJS; the import is cached after the first call.
    const { ImageResponse } = await import('@vercel/og');
    const image = new ImageResponse(layout(name, total, langs, cards), { width: W, height: H, fonts: fonts() });
    const body = await sharp(Buffer.from(await image.arrayBuffer())).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
    res.statusCode = 200;
    res.setHeader('content-type', 'image/jpeg');
    res.setHeader('cache-control', cards.length === urls.length ? CACHE : CACHE_PARTIAL);
    return res.end(body);
  } catch (e) {
    console.error('og-pokemon failed', slug, e && e.message);
    return siteImage(res);
  }
};
