/**
 * THE /sets PILOT PAGES (MIC-037, SEO plan action 9): one binder planner per set, plus the hub.
 *
 * Pure functions from the committed snapshot (scripts/seo/set-pages.json) to finished HTML.
 * scripts/build-set-pages.mjs writes them into dist/ at build time; src/data/setPages.test.ts
 * checks them. Standalone static pages like /auto-fill-methods: no app bundle, so nothing is
 * replaced after load, and a person and a crawler read exactly the same page at the same URL.
 *
 * What each page answers, from the set's own data: how many cards (and how many are secret
 * rares), how many pockets, pages and sheets that takes in every common binder size, which page
 * every card lands on in a 9-pocket binder, the cards worth the most, and the full checklist with
 * TCGplayer market prices and the date they were read. Then one link into the app that opens the
 * set already picked in the binder wizard (/new-binder?kind=set&set=<id>), which guests can use.
 *
 * Copy rules: no em dashes, no plan names, nothing about how any binder was made.
 */
import { FRAME_STYLE, frame } from './siteFrame.mjs';

export const SITE = 'https://michi-maker.com';
export const BRAND = 'Michi-Maker';

export const SIZES = [
  { label: '9-pocket (3×3)', pockets: 9 },
  { label: '12-pocket (3×4)', pockets: 12 },
  { label: '4-pocket (2×2)', pockets: 4 },
  { label: '16-pocket (4×4)', pockets: 16 },
];

export const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const usd = (n) => (n == null ? 'n/a' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
};
const plural = (n, w, ws = `${w}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? w : ws}`;
/** "Poké Ball and Master Ball"; "A, B and C". */
const listOf = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** The pattern variants named when the data names them; never guessed. */
const patternText = (set) =>
  set.patternNames && set.patternNames.length ? `${set.patterns} pattern variants (${listOf(set.patternNames)})` : `${set.patterns} pattern variants`;
const at = (number) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(number));
  return m ? Number(m[1]) : null;
};

/** Counts every page and table reads from. Exported for the tests. */
export function setFacts(set) {
  const cards = set.cards.map(([number, name, rarity, price, reverse]) => ({ number, name, rarity, price, reverse: !!reverse }));
  const complete = cards.length;
  const reverses = cards.filter((c) => c.reverse).length;
  const master = complete + reverses + set.patterns;
  const secrets = cards.filter((c) => (at(c.number) ?? 0) > set.printed);
  // Cards numbered in their own run (Crown Zenith's GG01/GG70), counted beside the main set.
  const subset = cards.filter((c) => at(c.number) == null);
  const priced = cards.filter((c) => c.price != null);
  // A total over some of the cards is not the set's value, so it is only given when every card is priced.
  const value = priced.length === cards.length ? Math.round(priced.reduce((n, c) => n + c.price, 0)) : 0;
  const rarities = new Map();
  for (const c of cards) rarities.set(c.rarity || 'Unlisted', (rarities.get(c.rarity || 'Unlisted') || 0) + 1);
  const sizes = SIZES.map((s) => {
    const pages = Math.ceil(complete / s.pockets);
    const masterPages = Math.ceil(master / s.pockets);
    return { ...s, pages, sheets: Math.ceil(pages / 2), masterPages, masterSheets: Math.ceil(masterPages / 2) };
  });
  return { cards, complete, reverses, master, secrets, subset, priced: priced.length, value, rarities: [...rarities.entries()].sort((a, b) => b[1] - a[1]), sizes };
}

/** Which cards sit on which side of a 9-pocket binder, in set-number order. */
export function pagePlan(cards, pockets = 9) {
  const plan = [];
  for (let i = 0; i < cards.length; i += pockets) {
    const on = cards.slice(i, i + pockets);
    plan.push({ page: plan.length + 1, first: on[0], last: on[on.length - 1], count: on.length });
  }
  return plan;
}

/**
 * THE APP'S OWN FRAME (MIC-093, owner 2026-12-21: "restyle sets too"): the menu, footer, white
 * ground and theme colours of the /pokemon pages (siteFrame.mjs). Only the look changed: every
 * page keeps its words, numbers, tables, links, canonical address and meta tags. Secret rares are
 * marked with the accent tint instead of the old brown.
 */
const STYLE = `<style>${FRAME_STYLE}
.eyebrow{margin:16px 0 0;font-size:13px;line-height:18px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:var(--muted)}
h2{margin:40px 0 0;font:700 20px/26px var(--brand);text-wrap:balance}
main p{max-width:800px;margin:12px 0 0}
.lede{font-size:17px}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin:20px 0 0}
.cta a{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:12px 28px;border-radius:999px;background:var(--accent);color:var(--accent-text);text-decoration:none;font-weight:700}
.note{font-size:14px;color:var(--ink-2)}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;max-width:800px;margin:20px 0 0}
@media (min-width:640px){.facts{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}}
.fact{background:var(--panel);border-radius:var(--r-panel);padding:12px 16px}
.fact b{display:block;font:700 24px/30px var(--brand)}.fact span{font-size:14px;color:var(--ink-2)}
.scroll{overflow-x:auto;max-width:100%;margin:12px 0 0;border:1px solid var(--hair);border-radius:var(--r-panel);background:var(--surface)}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--hair);white-space:nowrap}
tbody tr:last-child td{border-bottom:0}
th{font-size:13px;font-weight:700;color:var(--muted);background:var(--panel)}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
td.name{white-space:normal;min-width:160px}
tr.secret td{background:var(--accent-soft)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:16px;margin:16px 0 0;padding:0;list-style:none}
.grid li{margin:0}.grid img{display:block;width:100%;aspect-ratio:63/88;object-fit:cover;border-radius:6px;background:var(--panel);box-shadow:0 1px 2px rgba(0,0,0,.08),0 6px 14px rgba(0,0,0,.12)}
.grid .cap{font-size:14px;line-height:1.35;margin-top:8px}.grid .cap span{display:block;color:var(--ink-2)}
.hub{list-style:none;padding:0;margin:12px 0 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
.hub a{display:block;min-height:44px;background:var(--surface);border:1px solid var(--hair-2);border-radius:var(--r-panel);padding:12px 16px;text-decoration:none;color:var(--ink)}
.hub a:hover{border-color:var(--accent)}
.hub a b{font:700 17px/22px var(--brand);display:block}.hub a span{font-size:14px;color:var(--ink-2)}
</style>`;

function head({ title, description, url, image }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image || `${SITE}/og.png`)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="preload" href="/fonts/fraunces-latin-var.woff2" as="font" type="font/woff2" crossorigin>
${STYLE}
</head>
<body>
`;
}

/** The page's own footer line: where the numbers come from, as before. */
function sourceNote(taken, pricesAsOf) {
  return `Card list and market prices from TCGplayer${pricesAsOf ? `, prices as of ${esc(longDate(pricesAsOf))}` : ''}. Page updated ${esc(longDate(taken))}. ${BRAND} is a free fan-made binder planner, not affiliated with or endorsed by Nintendo, Creatures Inc., GAME FREAK inc. or TCGplayer. Pokémon and all related card artwork are © their respective owners.`;
}

function page(meta, main, taken, pricesAsOf) {
  return `${head(meta)}${frame(main, sourceNote(taken, pricesAsOf))}
</body>
</html>
`;
}

export const setUrl = (set) => `${SITE}/sets/${set.slug}`;
export const startUrl = (set) => `${SITE}/new-binder?kind=set&set=${set.id}`;

export function renderSetPage(set, { taken }) {
  const f = setFacts(set);
  const nine = f.sizes[0];
  const twelve = f.sizes[1];
  const plan = pagePlan(f.cards, 9);
  const firstSecretPage = f.secrets.length ? plan.find((p) => (at(p.last.number) ?? 0) > set.printed)?.page : null;
  const top = set.notable[0];
  // "The most valuable" is only claimed when every card has a price (MIC-089: Crown Zenith's
  // Galarian Gallery had none, so the claim would have ranked the set without its dearest cards).
  const unpriced = f.cards.length - f.priced;
  const ranked = unpriced === 0;
  const year = (set.released || '').slice(0, 4);
  const title = `${set.name} binder planner: pages, pockets and checklist · ${BRAND}`;
  const description =
    `${set.name} has ${plural(f.complete, 'card')}` +
    (f.secrets.length || f.subset.length
      ? ` (${set.printed} in the main set${f.secrets.length ? `, ${plural(f.secrets.length, 'secret rare')}` : ''}${f.subset.length ? ` and ${f.subset.length} ${set.subset || 'subset'} cards` : ''})`
      : '') +
    `. That fills ${nine.pages} pages of a 9-pocket binder or ${twelve.pages} of a 12-pocket one. Page plan, the most valuable cards and the full checklist with prices.`;
  const binders360 = Math.ceil(f.complete / 360);

  const sizesRows = f.sizes
    .map(
      (s) =>
        `<tr><td>${esc(s.label)}</td><td class="num">${s.pages}</td><td class="num">${s.sheets}</td><td class="num">${s.masterPages}</td><td class="num">${s.masterSheets}</td></tr>`,
    )
    .join('');
  const planRows = plan
    .map((p) => {
      const secret = (at(p.first.number) ?? 0) > set.printed;
      return `<tr${secret ? ' class="secret"' : ''}><td class="num">${p.page}</td><td class="num">${Math.ceil(p.page / 2)}</td><td>${esc(p.first.number)} to ${esc(p.last.number)}</td><td class="name">${esc(p.first.name)} to ${esc(p.last.name)}</td></tr>`;
    })
    .join('');
  const notable = set.notable
    .map(
      (c) =>
        `<li>${c.image ? `<img src="${esc(c.image)}" alt="${esc(c.name)}, ${esc(set.name)} ${esc(c.number)}" width="245" height="342" loading="lazy" decoding="async">` : ''}<div class="cap"><b>${esc(c.name)}</b><span>${esc(c.number)} · ${esc(c.rarity)}</span><span>${usd(c.price)}</span></div></li>`,
    )
    .join('');
  const secretRows = f.secrets
    .map((c) => `<tr><td class="num">${esc(c.number)}</td><td class="name">${esc(c.name)}</td><td>${esc(c.rarity)}</td><td class="num">${usd(c.price)}</td></tr>`)
    .join('');
  const rarityRows = f.rarities.map(([r, n]) => `<tr><td>${esc(r)}</td><td class="num">${n}</td></tr>`).join('');
  const checklist = f.cards
    .map((c, i) => {
      const secret = (at(c.number) ?? 0) > set.printed;
      return `<tr${secret ? ' class="secret"' : ''}><td class="num">${esc(c.number)}</td><td class="name">${esc(c.name)}</td><td>${esc(c.rarity)}</td><td class="num">${usd(c.price)}</td><td class="num">${Math.floor(i / 9) + 1}</td></tr>`;
    })
    .join('');

  const body = `
<div class="bar"><a class="back" href="${SITE}/sets">‹<span>&nbsp;All sets</span></a><h1>${esc(set.name)} binder planner</h1></div>
<p class="eyebrow">Set binder planner · ${esc(set.series || 'Pokémon TCG')}${set.code ? ` · ${esc(set.code)}` : ''}${set.released ? ` · released ${esc(longDate(set.released))}` : ''}</p>
<p class="lede">${esc(set.name)}${year ? ` (${year})` : ''} has <strong>${plural(f.complete, 'card')}</strong>${f.secrets.length || f.subset.length ? `: ${set.printed} in the main set${f.secrets.length ? `${f.subset.length ? ', ' : ' and '}<strong>${plural(f.secrets.length, 'secret rare')}</strong> numbered past ${set.printed}` : ''}${f.subset.length ? ` and <strong>${f.subset.length} ${esc(set.subset || 'subset')} cards</strong>` : ''}` : ''}. One of each fills <strong>${nine.pages} pages</strong> of a 9-pocket binder (${nine.sheets} sheets, front and back) or ${twelve.pages} pages of a 12-pocket binder.${top && ranked ? ` The most valuable card is ${esc(top.name)} (${esc(top.number)}) at ${usd(top.price)}.` : ''}</p>
<div class="cta"><a href="${esc(startUrl(set))}">Start a ${esc(set.name)} binder</a></div>
<p class="note">Opens ${BRAND} with ${esc(set.name)} already picked: every card in number order, one pocket each, ready to make into a binder. Free in the browser, no account needed to start.</p>
<div class="facts">
<div class="fact"><b>${f.complete}</b><span>cards, one of each</span></div>
<div class="fact"><b>${f.secrets.length}</b><span>secret rares</span></div>
<div class="fact"><b>${f.master}</b><span>with reverse holos${set.patterns ? ' and pattern variants' : ''} (master set)</span></div>
<div class="fact"><b>${nine.pages}</b><span>9-pocket pages</span></div>
${f.value ? `<div class="fact"><b>$${f.value.toLocaleString('en-US')}</b><span>one of each at market price</span></div>` : ''}
</div>

<h2>How many pages does ${esc(set.name)} need?</h2>
<p>A page here is one side of a binder sheet; a sheet holds two. Counts are for one of each card (complete set) and for the master set: every card, plus one reverse holo of each card that has one${set.patterns ? `, plus the ${patternText(set)} listed for this set` : ''}.</p>
<div class="scroll"><table>
<thead><tr><th>Binder</th><th class="num">Pages</th><th class="num">Sheets</th><th class="num">Master set pages</th><th class="num">Master set sheets</th></tr></thead>
<tbody>${sizesRows}</tbody></table></div>
<p class="note">A 20-sheet, 9-pocket binder holds 360 cards, so the complete set ${binders360 === 1 ? 'fits in one' : `needs ${binders360}`}${f.master > 360 ? `, and the master set needs ${Math.ceil(f.master / 360)}` : ''}.</p>

<h2>Page plan in a 9-pocket binder</h2>
<p>In set-number order, nine cards to a page${firstSecretPage ? `. The secret rares start on page ${firstSecretPage}, so a binder that leaves them for last can stop the main set there` : ''}.</p>
<div class="scroll"><table>
<thead><tr><th class="num">Page</th><th class="num">Sheet</th><th>Numbers</th><th>Cards</th></tr></thead>
<tbody>${planRows}</tbody></table></div>

<h2>${ranked ? `The most valuable ${esc(set.name)} cards` : `${esc(set.name)} cards by market price`}</h2>
<p>By TCGplayer market price${set.pricesAsOf ? ` on ${esc(longDate(set.pricesAsOf))}` : ''}${set.patterns ? ', pattern variants included' : ''}.${ranked ? '' : ` ${plural(unpriced, 'card')} ${unpriced === 1 ? 'has' : 'have'} no market price here yet and ${unpriced === 1 ? 'is' : 'are'} not ranked.`}</p>
<ul class="grid">${notable}</ul>

${f.secrets.length ? `<h2>${esc(set.name)} secret rares</h2>
<p>${plural(f.secrets.length, 'card')} numbered past ${set.printed}/${set.printed}.</p>
<div class="scroll"><table>
<thead><tr><th class="num">Number</th><th>Card</th><th>Rarity</th><th class="num">Market</th></tr></thead>
<tbody>${secretRows}</tbody></table></div>` : ''}

<h2>Cards by rarity</h2>
<div class="scroll"><table>
<thead><tr><th>Rarity</th><th class="num">Cards</th></tr></thead>
<tbody>${rarityRows}</tbody></table></div>

<h2>${esc(set.name)} checklist</h2>
<p>Every card in number order with its market price and the 9-pocket page it lands on.${set.missing.length ? ` Our card list has no entry for number${set.missing.length === 1 ? '' : 's'} ${set.missing.join(', ')}, so ${set.missing.length === 1 ? 'it is' : 'they are'} not counted above.` : ''}</p>
<div class="scroll"><table>
<thead><tr><th class="num">Number</th><th>Card</th><th>Rarity</th><th class="num">Market</th><th class="num">Page</th></tr></thead>
<tbody>${checklist}</tbody></table></div>

<h2>Make it a michi binder</h2>
<p>A set binder does not have to be a grid of numbers. <a href="${SITE}/michi-method">The michi method</a> treats each page as one picture: a single Pokémon, an evolution line, a colour, an artist. <a href="${SITE}/learn/print-binder">Print placeholders at true card size</a> and fill the pockets as the cards arrive, or browse <a href="${SITE}/sets">every set planner</a>.</p>`;

  return page({ title, description, url: setUrl(set), image: top && top.image }, body, taken, set.pricesAsOf);
}

const SERIES_ORDER = ['Mega Evolution', 'Scarlet & Violet', 'Sword & Shield', 'Base'];

export function renderHub(sets, { taken }) {
  const url = `${SITE}/sets`;
  const title = `Pokémon set binder planners: pages, pockets and checklists · ${BRAND}`;
  const byDate = sets.filter((s) => s.released).sort((a, b) => a.released.localeCompare(b.released));
  const span = byDate.length
    ? `, from ${byDate[0].name} (${byDate[0].released.slice(0, 4)}) to ${byDate[byDate.length - 1].name} (${byDate[byDate.length - 1].released.slice(0, 4)})`
    : '';
  const description = `How many binder pages each Pokémon TCG set needs, which page every card lands on, the secret rares and the most valuable cards. ${sets.length} sets${span}.`;
  const groups = new Map();
  for (const s of sets) {
    const k = s.series || 'Other';
    (groups.get(k) || groups.set(k, []).get(k)).push(s);
  }
  const order = [...groups.keys()].sort((a, b) => (SERIES_ORDER.indexOf(a) + 99) % 99 - (SERIES_ORDER.indexOf(b) + 99) % 99);
  const sections = order
    .map((k) => {
      const items = groups
        .get(k)
        .map((s) => {
          const f = setFacts(s);
          return `<li><a href="${esc(setUrl(s))}"><b>${esc(s.name)}</b><span>${plural(f.complete, 'card')} · ${f.sizes[0].pages} 9-pocket pages${f.secrets.length ? ` · ${f.secrets.length} secret rares` : ''}${s.released ? ` · ${s.released.slice(0, 4)}` : ''}</span></a></li>`;
        })
        .join('');
      return `<h2>${esc(k)}</h2>\n<ul class="hub">${items}</ul>`;
    })
    .join('\n');
  const body = `
<div class="bar"><h1>Pokémon set binder planners</h1></div>
<p class="eyebrow">Set binder planners</p>
<p class="lede">Planning a binder for a whole set? Each planner counts the pages and sheets the set needs in 9-pocket, 12-pocket, 4-pocket and 16-pocket binders, shows which page every card lands on, and lists the secret rares and the most valuable cards with current market prices.</p>
<div class="cta"><a href="${SITE}/new-binder">Start a binder</a></div>
${sections}
<h2>More than a checklist</h2>
<p>Once the set is in, the pages can be more than rows of numbers. <a href="${SITE}/michi-method">See what a michi binder is</a>.</p>
<p>Collecting one Pokémon instead of a set? <a href="${SITE}/pokemon">Every Pokémon has its own card list</a>.</p>`;
  const newest = sets.map((s) => s.pricesAsOf).filter(Boolean).sort().pop();
  return page({ title, description, url }, body, taken, newest);
}
