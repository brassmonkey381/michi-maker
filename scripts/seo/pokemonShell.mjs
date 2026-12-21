/**
 * The shared frame of the /pokemon pages (MIC-093): head, tokens, nav, footer and small helpers.
 *
 * Same visual language as scripts/seo/setPage.mjs, kept apart so /sets output never moves with it.
 * Pure functions, no network. Copy rules: no em dashes, no plan names, nothing about how a page or
 * binder was made. Every link, input and select is at least 44px tall and no text is under 13px.
 */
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

export const STYLE = `<style>
:root{color-scheme:light dark;--ground:#EFECE4;--mat:#FBFAF7;--ink:#221F1A;--ink-2:#4A443B;--muted:#6B6458;--hair:rgba(120,116,108,.22);--hair-soft:rgba(120,116,108,.12);--line:#8A8374;--accent-ink:#1656DA;--accent-soft:#E7EEFD;--btn:#1656DA;--btn-ink:#fff;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--brand:"Fraunces",Georgia,"Times New Roman",serif}
@media (prefers-color-scheme:dark){:root{--ground:#141210;--mat:#232019;--ink:#F2EEE5;--ink-2:#D2CABB;--muted:#A69D8F;--hair:rgba(232,224,208,.16);--hair-soft:rgba(232,224,208,.09);--line:#857C6E;--accent-ink:#A9C4FF;--accent-soft:#29334A;--btn:#A9C4FF;--btn-ink:#141210}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}[hidden]{display:none!important}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.55 var(--sans);-webkit-font-smoothing:antialiased;overflow-wrap:break-word}
a{color:var(--accent-ink)}img{max-width:100%;height:auto}
a:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid var(--accent-ink);outline-offset:2px}
.wrap{max-width:1040px;margin:0 auto;padding:0 max(16px,env(safe-area-inset-right,0px)) 48px max(16px,env(safe-area-inset-left,0px))}
.top{display:flex;flex-wrap:wrap;gap:0 18px;align-items:center;padding:8px 0;border-bottom:1px solid var(--hair)}
.top a{display:inline-flex;align-items:center;min-height:44px;font-size:14px}
.top .mark{font-family:var(--brand);font-weight:800;font-size:20px;color:var(--ink);text-decoration:none;margin-right:auto}
@media (max-width:640px){.top .mark{width:100%}}
.crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;margin:12px 0 4px;font-size:14px;color:var(--muted)}
.crumbs a{display:inline-flex;align-items:center;min-height:44px;min-width:44px}
h1{font-family:var(--brand);font-weight:800;font-size:clamp(32px,5.4vw,52px);line-height:1.05;letter-spacing:-.02em;margin:0 0 14px;text-wrap:balance}
h2{font-family:var(--brand);font-weight:700;font-size:24px;line-height:1.2;letter-spacing:-.01em;margin:36px 0 10px;text-wrap:balance}
h2 .n{color:var(--muted)}
.lede{font-size:18px;line-height:1.6;color:var(--ink-2);max-width:66ch;margin:0 0 18px}
.note{font-size:14px;color:var(--muted);max-width:72ch;margin:8px 0 0}
.cta{margin:18px 0 6px}
.cta a{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:10px 24px;border-radius:999px;background:var(--btn);color:var(--btn-ink);text-decoration:none;font-weight:600}
@media (max-width:480px){.cta a{display:flex}}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:22px 0 0}
@media (min-width:640px){.facts{grid-template-columns:repeat(4,minmax(0,1fr))}}
.fact{background:var(--mat);border:1px solid var(--hair-soft);border-radius:12px;padding:10px 14px}
.fact b{display:block;font-family:var(--brand);font-size:26px;line-height:1.15}
.fact span{font-size:14px;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.chips a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;padding:8px 16px;border:1px solid var(--hair);border-radius:999px;background:var(--mat);color:var(--ink);text-decoration:none;font-size:15px}
.chips a[aria-current]{background:var(--accent-soft);border-color:var(--accent-ink);color:var(--accent-ink);font-weight:600}
.controls{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:28px 0 0}
.field{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 200px;max-width:340px;font-size:14px;color:var(--muted)}
@media (max-width:480px){.field{flex-basis:100%;max-width:none}}
.field select,.field input{width:100%;min-height:46px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--mat);color:var(--ink);font:16px/1.3 var(--sans)}
.seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--mat)}
.seg button{min-height:44px;padding:8px 10px;border:0;border-left:1px solid var(--hair);background:none;color:var(--ink);font:15px/1.2 var(--sans);cursor:pointer}
.seg button:first-child{border-left:0}.seg button:focus-visible{outline-offset:-3px}
.seg button[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink);font-weight:600}
.pager{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:40px 0 0}
.pager a{display:flex;flex-direction:column;justify-content:center;min-height:56px;padding:8px 14px;border:1px solid var(--hair-soft);border-radius:12px;background:var(--mat);color:var(--ink);text-decoration:none;min-width:0}
.pager a.next{text-align:right;grid-column:2}.pager a span{font-size:13px;color:var(--muted)}
.pager .all{grid-column:1/-1;align-items:center;color:var(--accent-ink)}
footer{margin-top:48px;padding-top:16px;border-top:1px solid var(--hair);font-size:13px;color:var(--muted)}
footer a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;margin-right:12px}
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
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,700;9..144,800&display=swap">
${STYLE}
${ld.map((x) => `<script type="application/ld+json">${jsonForScript(x)}</script>`).join('\n')}
</head>
<body>
<div class="wrap">
<nav class="top" aria-label="Site"><a class="mark" href="${SITE}/">${BRAND}</a><a href="${SITE}/pokemon">All Pokémon</a><a href="${SITE}/sets">Set planners</a><a href="${SITE}/new-binder">Start a binder</a></nav>
<main>
${body}
</main>
<footer>
<p>Card list and market prices from TCGplayer${pricesAsOf ? `, latest prices up to ${esc(longDate(pricesAsOf))}` : ''}.${taken ? ` Page updated ${esc(longDate(taken))}.` : ''}</p>
<p>${BRAND} is a free fan-made binder planner, not affiliated with or endorsed by Nintendo, Creatures Inc., GAME FREAK inc. or TCGplayer. Pokémon and all related card artwork are © their respective owners.</p>
<p><a href="${SITE}/legal/terms">Terms</a><a href="${SITE}/legal/privacy">Privacy</a></p>
</footer>
</div>
${script ? `<script>${script.replace(/<\/script/gi, '<\\/script')}</script>\n` : ''}</body>
</html>
`;
}
