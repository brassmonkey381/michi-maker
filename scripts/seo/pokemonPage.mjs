/**
 * /pokemon/<slug> (MIC-093): every card of one Pokémon, as finished HTML.
 *
 * Pure functions from the committed snapshot (scripts/seo/pokemon-pages.json). Every card is in the
 * HTML; the small script at the end only reorders and hides what is already there, and the controls
 * it needs stay hidden without it.
 */
import { BRAND, SITE, esc, imageUrl, longDate, plural, shell, usd } from './pokemonShell.mjs';

const EAGER = 6;
const LIST_MAX = 50;

export const pokemonUrl = (slug) => `${SITE}/pokemon/${slug}`;
export const collectUrl = (sp, cameos) =>
  `${SITE}/collect?kind=species&pokemon=${encodeURIComponent(sp.slug)}&lang=both${cameos ? '&cameos=1' : ''}`;

/** Lookups built once per snapshot: 1,025 pages read them. */
const cache = new WeakMap();
function lookups(snapshot) {
  let hit = cache.get(snapshot);
  if (!hit) {
    const owners = new Map();
    const bySlug = new Map();
    snapshot.species.forEach((sp, i) => {
      bySlug.set(sp.slug, { sp, i });
      for (const id of sp.cards) {
        const key = String(id);
        if (owners.has(key)) owners.get(key).push(sp);
        else owners.set(key, [sp]);
      }
    });
    hit = { owners, bySlug };
    cache.set(snapshot, hit);
  }
  return hit;
}

const read = (snapshot, id) => {
  const [name, number, rarity, setId, price, , note, finish] = snapshot.cards[id];
  const [setName, , lang, released] = snapshot.sets[setId] ?? ['', '', 'en', ''];
  return { id, name, number, rarity, setId, price: price > 0 ? price : null, finish: finish || '', note, setName, lang, released: released || '' };
};
const known = (snapshot, ids) => [...new Set(ids ?? [])].filter((id) => snapshot.cards[id]);

/** Counts the page prints. `total` is the Pokémon's own cards; cameos are counted apart. */
export function speciesFacts(snapshot, species) {
  const own = known(snapshot, species.cards);
  const mine = new Set(own.map(String));
  const cards = own.map((id) => read(snapshot, id));
  const { owners } = lookups(snapshot);
  const priced = cards.filter((c) => c.price != null);
  return {
    en: cards.filter((c) => c.lang !== 'ja').length,
    ja: cards.filter((c) => c.lang === 'ja').length,
    total: cards.length,
    cameos: known(snapshot, species.cameos).filter((id) => !mine.has(String(id))).length,
    tagTeams: cards.filter((c) => (owners.get(String(c.id))?.length ?? 1) > 1).length,
    sets: new Set(cards.map((c) => String(c.setId))).size,
    priced: priced.length,
    top: priced.sort((a, b) => b.price - a.price).map((c) => c.id),
  };
}

/** "$1,574.99 (reverse holofoil)": a price names its finish when the snapshot does. */
const priceText = (c) => `${usd(c.price)}${c.finish ? ` (${esc(c.finish)})` : ''}`;

const listOf = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

const PAGE_STYLE = `<style>
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin:12px 0 0;padding:0;list-style:none}
.cards li{min-width:0;padding:8px 8px 12px;border:1px solid var(--hair-2);border-radius:var(--r-panel);background:var(--surface);font-size:13px;line-height:18px;color:var(--ink-2);content-visibility:auto;contain-intrinsic-size:auto 170px auto 330px}
.cards img,.cards .nopic{display:block;width:100%;aspect-ratio:63/88;object-fit:cover;border-radius:6px;background:var(--panel);margin-bottom:8px}
.cards .nopic{display:grid;place-items:center;padding:8px;text-align:center}
.cards b,.cards i,.cards em,.cards strong{display:block;font-style:normal}
.cards b,.cards strong{font-size:14px;color:var(--ink)}
.picks{display:contents}
</style>`;

const SCRIPT = `(function(){
var c=document.getElementById('controls');if(!c)return;
var lang='all',sort=document.getElementById('sort'),btns=[].slice.call(c.querySelectorAll('button'));
var secs=[].slice.call(document.querySelectorAll('section[data-cards]')).map(function(s){
var ul=s.querySelector('ul');return{s:s,ul:ul,n:s.querySelector('.n'),li:[].slice.call(ul.children)}});
function price(x){return parseFloat(x.getAttribute('data-p')||'-1')}
function order(){secs.forEach(function(q){var a=q.li.slice(),v=sort.value;
if(v==='new'){var u=function(x){return x.hasAttribute('data-u')};
a=a.filter(function(x){return!u(x)}).reverse().concat(a.filter(u))}
if(v==='price')a.sort(function(x,y){return price(y)-price(x)||q.li.indexOf(x)-q.li.indexOf(y)});
var f=document.createDocumentFragment();a.forEach(function(x){f.appendChild(x)});q.ul.appendChild(f)})}
function show(){secs.forEach(function(q){var n=0;q.li.forEach(function(x){
var on=lang==='all'||(x.hasAttribute('data-j')?'ja':'en')===lang;x.hidden=!on;if(on)n++});
q.s.hidden=!n;q.n.textContent='('+n.toLocaleString('en-US')+')'});
btns.forEach(function(b){b.setAttribute('aria-pressed',String(b.value===lang))})}
btns.forEach(function(b){b.addEventListener('click',function(){lang=b.value;show()})});
if(sort){sort.addEventListener('change',order);if(sort.value!=='old')order()}
c.hidden=false})();`;

export function renderPokemonPage(snapshot, species) {
  const sp = species;
  const { owners, bySlug } = lookups(snapshot);
  const f = speciesFacts(snapshot, sp);
  const url = pokemonUrl(sp.slug);
  const own = known(snapshot, sp.cards);
  const mine = new Set(own.map(String));
  const cards = own.map((id) => read(snapshot, id));
  const en = cards.filter((c) => c.lang !== 'ja');
  const ja = cards.filter((c) => c.lang === 'ja');
  const cameos = known(snapshot, sp.cameos).filter((id) => !mine.has(String(id))).map((id) => read(snapshot, id));
  const name = esc(sp.name);

  const years = cards.map((c) => c.released.slice(0, 4)).filter((y) => /^\d{4}$/.test(y)).sort();
  const first = years[0];
  const top = f.top.length ? read(snapshot, f.top[0]) : null;
  const topAt = top ? [top.setName, top.number].filter(Boolean).join(' ') : '';

  // Drawn once, in page order, so the first images on the page are the ones loaded at once.
  let drawn = 0;
  // Without a stored picture the TCGplayer one is nearly always refused (403), so say so instead.
  const hasImage = (id) => !!snapshot.cards[id][5];
  const tile = (c) => {
    const partners = (owners.get(String(c.id)) ?? []).filter((o) => o.slug !== sp.slug);
    const withNote = partners.length && mine.has(String(c.id)) ? `with ${listOf(partners.map((o) => o.name))}` : '';
    const lazy = hasImage(c.id) && drawn++ >= EAGER ? ' loading="lazy"' : '';
    const alt = [c.name, [c.setName, c.number].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    return (
      `<li${c.price != null ? ` data-p="${c.price}"` : ''}${c.lang === 'ja' ? ' data-j' : ''}${c.released ? '' : ' data-u'}>` +
      (hasImage(c.id)
        ? `<img src="${esc(imageUrl(snapshot, c.id))}" alt="${esc(alt)}" width="245" height="342"${lazy} decoding="async">`
        : '<span class="nopic">No picture yet</span>') +
      `<b>${esc(c.name)}</b>${withNote ? `<em>${esc(withNote)}</em>` : ''}<i>${esc(c.setName)}</i>` +
      `${c.number || c.rarity ? `<i>${esc([c.number, c.rarity].filter(Boolean).join(' · '))}</i>` : ''}` +
      `${c.note ? `<i>${esc(c.note)}</i>` : ''}${c.price != null ? `<strong>${priceText(c)}</strong>` : ''}</li>`
    );
  };
  const section = (id, heading, list, intro = '') =>
    list.length
      ? `<section id="${id}" data-cards><h2>${heading} <span class="n">(${list.length.toLocaleString('en-US')})</span></h2>${intro}<ul class="cards">
${list.map(tile).join('\n')}
</ul></section>`
      : '';

  const split = f.en && f.ja ? `: ${f.en.toLocaleString('en-US')} in English and ${f.ja.toLocaleString('en-US')} in Japanese` : f.en ? ', in English' : ', in Japanese';
  const cameoLine = f.cameos ? ` ${name} also appears in the art of ${plural(f.cameos, cameos.some((c) => c.lang === 'ja') ? 'other card' : 'other English card')}.` : '';
  const lede = f.total
    ? `There ${f.total === 1 ? 'is' : 'are'} <strong>${plural(f.total, `${name} card`)}</strong> in our list${split}. ` +
      `${f.total === 1 ? 'It comes' : 'They come'} from ${plural(f.sets, 'set')}${first ? `, ${f.total === 1 ? 'released in' : 'the first released in'} ${first}` : ''}.` +
      (top
        ? f.total === 1
          ? ` Its latest TCGplayer market price is ${priceText(top)}.`
          : ` ${f.priced === 1 ? 'The only one with a TCGplayer market price' : `The highest TCGplayer market price${f.priced < f.total ? ` among the ${f.priced.toLocaleString('en-US')} with one` : ''}`} is ${esc(top.name)}${topAt ? ` (${esc(topAt)})` : ''} at ${priceText(top)}.`
        : ` ${f.total === 1 ? 'It has' : 'None of them has'} ${f.total === 1 ? 'no' : 'a'} TCGplayer market price here yet.`) +
      cameoLine
    : `We have no ${name} cards in our list yet, in English or Japanese.${cameoLine} When one is released, it will be listed here.`;

  const line = (sp.line ?? []).map((s) => bySlug.get(s)?.sp).filter(Boolean);
  // Where to go in the line: up to three side by side, more in a dropdown (Eevee has nine).
  const steps = line.map((o) => `<a href="${esc(pokemonUrl(o.slug))}"${o.slug === sp.slug ? ' aria-current="page"' : ''}>${esc(o.name)}</a>`);
  const evolution =
    line.length < 2
      ? ''
      : `<nav class="field" aria-labelledby="line"><span id="line">Evolution line</span>${
          line.length <= 3
            ? `<div class="seg">${steps.join('')}</div>`
            : `<details class="dd"><summary aria-label="Evolution line: ${name}">${name}</summary><ul>${steps.map((x) => `<li>${x}</li>`).join('')}</ul></details>`
        }</nav>`;

  const all = [...cards, ...cameos];
  const bothLangs = all.some((c) => c.lang === 'ja') && all.some((c) => c.lang !== 'ja');
  const canPrice = all.some((c) => c.price != null);
  const controls =
    f.total && all.length > 2
      ? `<div class="picks" id="controls" hidden>
${bothLangs ? `<div class="field"><span id="lang">Language</span><div class="seg" role="group" aria-labelledby="lang"><button type="button" value="all" aria-pressed="true">All</button><button type="button" value="en" aria-pressed="false">English</button><button type="button" value="ja" aria-pressed="false">Japanese</button></div></div>` : ''}
<label class="field"><span>Sort by</span><select id="sort" autocomplete="off"><option value="old" selected>Oldest</option><option value="new">Newest</option>${canPrice ? '<option value="price">Highest price</option>' : ''}</select></label>
</div>`
      : '';
  const row = evolution || controls ? `<div class="controls">${evolution}${controls}</div>` : '';

  const at = bySlug.get(sp.slug)?.i ?? -1;
  const prev = at > 0 ? snapshot.species[at - 1] : null;
  const next = at >= 0 ? snapshot.species[at + 1] : null;
  const pager = `<nav class="pager" aria-label="More Pokémon">${prev ? `<a href="${esc(pokemonUrl(prev.slug))}" rel="prev"><span>Previous</span>${esc(prev.name)}</a>` : ''}${next ? `<a class="next" href="${esc(pokemonUrl(next.slug))}" rel="next"><span>Next</span>${esc(next.name)}</a>` : ''}</nav>`;

  const body = `${PAGE_STYLE}
<div class="bar"><a class="back" href="${SITE}/pokemon">‹<span>&nbsp;All Pokémon</span></a><h1>${f.total ? `Every ${name} card` : `${name} cards`}</h1></div>
<p class="lede">${lede}</p>
${f.total ? `<div class="cta"><a href="${esc(collectUrl(sp, f.cameos > 0))}">Make this binder</a></div>
<div class="facts">
<div class="fact"><b>${f.total.toLocaleString('en-US')}</b><span>${f.total === 1 ? 'card' : 'cards'}</span></div>
<div class="fact"><b>${f.en.toLocaleString('en-US')}</b><span>English</span></div>
<div class="fact"><b>${f.ja.toLocaleString('en-US')}</b><span>Japanese</span></div>
<div class="fact"><b>${f.sets.toLocaleString('en-US')}</b><span>${f.sets === 1 ? 'set' : 'sets'}</span></div>
</div>` : ''}
${row}
${canPrice ? `<p class="note">Prices are each card&#39;s latest TCGplayer market price${snapshot.pricesAsOf ? `, up to ${esc(longDate(snapshot.pricesAsOf))}` : ''}. When a card has more than one finish, the highest price is shown with its finish. A card with no price shown has none listed.</p>` : ''}
${section('english', `English ${name} cards`, en)}
${section('japanese', `Japanese ${name} cards`, ja)}
${section('cameos', `${name} in other cards&#39; art`, cameos, `<p class="note">${cameos.length === 1 ? `This card belongs to another Pokémon, Trainer or Energy, with ${name} in the picture.` : `These cards belong to other Pokémon, Trainers or Energy, with ${name} in the picture.`}</p>`)}
${pager}`;

  const langs = f.en && f.ja ? 'English and Japanese' : f.en ? 'English' : 'Japanese';
  const core = f.total ? (f.total === 1 ? `${sp.name} card list: 1 ${langs} card` : `Every ${sp.name} card: ${f.total.toLocaleString('en-US')} in ${langs}`) : `${sp.name} cards`;
  const title = `${core} · ${BRAND}`.length <= 60 ? `${core} · ${BRAND}` : core;
  const description = f.total
    ? `See ${f.total === 1 ? `the one ${sp.name} Pokémon card` : `all ${f.total.toLocaleString('en-US')} ${sp.name} Pokémon cards`}${f.en && f.ja ? ` (${f.en.toLocaleString('en-US')} English, ${f.ja.toLocaleString('en-US')} Japanese)` : ` in ${langs}`} from ${plural(f.sets, 'set')}${first ? `${f.total === 1 ? ', released in' : ' since'} ${first}` : ''}, with pictures and ${f.priced ? 'market prices' : 'numbers'}.${f.cameos ? ` Plus ${plural(f.cameos, 'cameo')}.` : ''}`
    : `We have no ${sp.name} Pokémon cards in our list yet.`;

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: BRAND, item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Pokémon', item: `${SITE}/pokemon` },
        { '@type': 'ListItem', position: 3, name: sp.name, item: url },
      ],
    },
    f.total
      ? {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `Every ${sp.name} card`,
          description,
          url,
          ...(snapshot.taken ? { dateModified: snapshot.taken } : {}),
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: f.total,
            itemListElement: [...en, ...ja].slice(0, LIST_MAX).map((c, i) => ({
              '@type': 'ListItem',
              position: i + 1,
              name: [c.name, [c.setName, c.number].filter(Boolean).join(' ')].filter(Boolean).join(', '),
            })),
          },
        }
      : null,
  ];

  return shell({
    title,
    description,
    url,
    image: `${SITE}/api/og-pokemon?slug=${encodeURIComponent(sp.slug)}`,
    jsonLd,
    body,
    script: controls ? SCRIPT : '',
    taken: snapshot.taken,
    pricesAsOf: snapshot.pricesAsOf,
    noindex: f.total === 0,
  });
}
