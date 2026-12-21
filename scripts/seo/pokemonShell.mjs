/**
 * The document of the /pokemon pages (MIC-093): head, the parts both pages use, and small helpers.
 *
 * The look is the app's own page shell, from scripts/seo/siteFrame.mjs (not the /sets pages' look).
 * Pure functions, no network. Copy rules: no em dashes, no plan names, nothing about how a page or
 * binder was made. Every link, input and select in the
 * page is at least 44px tall and no text is under 13px; the rail keeps the app rail's own sizes.
 */
import { FRAME_STYLE, frame } from './siteFrame.mjs';

export const SITE = 'https://michi-maker.com';
export const BRAND = 'Michi-Maker';

export const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** "$1,234.50", or '' when there is no price. */
export const usd = (n) =>
  n == null ? '' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
};

/** "1 card", "1,234 cards". */
export const plural = (n, w, ws = `${w}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? w : ws}`;

/** A card's picture: our own copy when the snapshot has one, TCGplayer's small one otherwise. */
export function imageUrl(snapshot, id) {
  const card = snapshot.cards[id];
  const lang = card && snapshot.sets[card[3]]?.[2];
  const base = lang && snapshot.imageBase?.[lang];
  return card && card[5] && base ? `${base}/${card[5]}` : `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_200x200.jpg`;
}

/** JSON that is safe inside a <script> element. */
const jsonForScript = (v) =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export const STYLE = `<style>${FRAME_STYLE}
h2{margin:32px 0 0;font:700 20px/26px var(--brand);text-wrap:balance}h2 .n{color:var(--ink-2)}
.note{max-width:800px;margin:12px 0 0;font-size:14px;color:var(--ink-2)}
.cta{margin:20px 0 0}
.cta a{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:12px 28px;border-radius:999px;background:var(--accent);color:var(--accent-text);text-decoration:none;font-weight:700}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;max-width:800px;margin:20px 0 0}
@media (min-width:640px){.facts{grid-template-columns:repeat(4,minmax(0,1fr))}}
.fact{background:var(--panel);border-radius:var(--r-panel);padding:12px 16px}
.fact b{display:block;font:700 24px/30px var(--brand)}.fact span{font-size:14px;color:var(--ink-2)}
.controls{display:grid;gap:16px;margin:24px 0 0}
@media (min-width:700px){.controls{display:flex;flex-wrap:wrap}.controls .field{min-width:200px}}
.field{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:13px;font-weight:600;color:var(--muted)}
.field select,.field input,.dd summary{display:block;width:100%;height:44px;padding:0 14px;border:1px solid var(--hair-2);border-radius:22px;background:var(--surface);color:var(--strong);font:600 16px/42px var(--sans)}
.field input{border-radius:var(--r);font-weight:400}.field input::placeholder{color:var(--muted);opacity:1}
.field select,.dd summary{appearance:none;-webkit-appearance:none;padding-right:36px;cursor:pointer;background:var(--surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' fill='none' stroke='%23808080' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m1 1 5 5 5-5'/%3E%3C/svg%3E") no-repeat right 14px center}
.field option{background:var(--surface);color:var(--strong)}
.seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;min-height:44px;border-radius:22px;background:var(--panel)}
.seg button,.seg a{display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;padding:8px 14px;border:0;border-radius:22px;background:none;color:var(--muted);font:500 15px/1.2 var(--sans);text-align:center;text-decoration:none;cursor:pointer}
.seg [aria-pressed=true],.seg [aria-current]{background:var(--surface);color:var(--strong);font-weight:600;box-shadow:0 0 0 1px var(--border) inset}
.dd{position:relative}.dd summary{list-style:none}.dd summary::-webkit-details-marker{display:none}
.dd ul{position:absolute;z-index:3;left:0;right:0;margin:4px 0 0;padding:6px;list-style:none;border:1px solid var(--hair);border-radius:12px;background:var(--panel);box-shadow:0 6px 12px rgba(0,0,0,.18)}
.dd li a{display:flex;align-items:center;min-height:44px;padding:8px 14px;border-radius:8px;color:var(--strong);font-size:15px;text-decoration:none}
.dd a[aria-current]{background:var(--accent);color:var(--accent-text)}
.pager{display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:800px;margin:40px 0 0}
.pager a{display:flex;flex-direction:column;justify-content:center;min-height:56px;padding:8px 16px;border:1px solid var(--border);border-radius:var(--r-panel);background:var(--surface);color:var(--ink);font-weight:600;text-decoration:none;min-width:0}
.pager a.next{text-align:right;grid-column:2}.pager a span{font-size:13px;font-weight:400;color:var(--ink-2)}
</style>`;

/**
 * A finished page. `body` is trusted HTML; everything else is escaped here. `jsonLd` is an object,
 * an array of objects or null. `script` is inline JavaScript with no <script> tag around it.
 */
export function shell({ title, description, url, image, jsonLd, body, script, taken, pricesAsOf, noindex }) {
  const ld = (Array.isArray(jsonLd) ? jsonLd : [jsonLd]).filter(Boolean);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image || `${SITE}/og.png`)}">
${image ? '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n' : ''}<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="preload" href="/fonts/fraunces-latin-var.woff2" as="font" type="font/woff2" crossorigin>
${STYLE}
${ld.map((x) => `<script type="application/ld+json">${jsonForScript(x)}</script>`).join('\n')}
</head>
<body>
${frame(body, `Card list and market prices from TCGplayer${pricesAsOf ? `, latest prices up to ${esc(longDate(pricesAsOf))}` : ''}.${taken ? ` Page updated ${esc(longDate(taken))}.` : ''}`)}
${script ? `<script>${script.replace(/<\/script/gi, '<\\/script')}</script>\n` : ''}</body>
</html>
`;
}
