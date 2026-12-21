/**
 * THE /pokemon INDEX (MIC-093): every Pokémon that has a card page, by generation.
 *
 * Pure function from the committed snapshot (scripts/seo/pokemon-pages.json) to finished HTML.
 * Every link is in the HTML; the small inline script only hides what a search or a generation
 * leaves out. Species with no cards have only a noindex page, so they are left out of the list and the totals.
 *
 * The page carries 1000+ entries, so each one is kept to a few hundred bytes, pictures load lazily
 * and a generation off screen is not laid out until it is scrolled to (content-visibility).
 */
import { SITE, BRAND, esc, plural, imageUrl, shell } from './pokemonShell.mjs';

export const REGIONS = ['Kanto', 'Johto', 'Hoenn', 'Sinnoh', 'Unova', 'Kalos', 'Alola', 'Galar', 'Paldea'];

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\u2640/g, 'f').replace(/\u2642/g, 'm').replace(/[^a-z0-9]/g, '');
const PLAIN = /^(common|uncommon|rare|holo rare|rare holo)$/i;

/**
 * The picture for a tile: an ordinary, inexpensive card of that Pokémon alone. English before
 * Japanese, then the newest, because newer scans are the cleanest at a small size.
 */
export function representativeCard(snapshot, species) {
  let best = null;
  let bestScore = -Infinity;
  for (const id of species.cards) {
    const card = snapshot.cards[id];
    if (!card) continue;
    const [name, , rarity, setId, price, suffix, note] = card;
    const set = snapshot.sets[setId] || [];
    const score =
      (suffix ? 32 : 0) +
      (fold(name) === fold(species.name) ? 16 : 0) +
      (PLAIN.test(rarity || '') ? 8 : 0) +
      (set[2] === 'en' ? 4 : 0) +
      (note ? 0 : 2) +
      (price != null && price <= 2 ? 1 : 0);
    // cards run oldest first, so >= keeps the newest of equals.
    if (score >= bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

const STYLE = `<style>
.find{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin:22px 0 0;max-width:640px}
.find label{display:block;font-size:14px;font-weight:600;color:var(--ink-2)}
.find input,.find select{display:block;width:100%;height:48px;margin-top:6px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--mat);color:var(--ink);font:16px/1.2 var(--sans)}
.tally{font-size:14px;color:var(--ink-2);margin:14px 0 0;min-height:22px}
.gen{content-visibility:auto;contain-intrinsic-size:auto calc(var(--n)*42.5px + 44px);margin-top:32px}
@media (min-width:900px){.gen{contain-intrinsic-size:auto calc(var(--n)*17px + 60px)}}
.gen h2{margin:0 0 10px}.gen h2 span{font:400 14px/1.4 var(--sans);letter-spacing:0;color:var(--ink-2);white-space:nowrap}
.dex{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(164px,1fr));gap:8px}
.dex a{display:flex;align-items:center;gap:10px;height:100%;min-height:76px;padding:8px;background:var(--mat);border:1px solid var(--hair-soft);border-radius:12px;color:var(--ink);text-decoration:none}
.dex a:hover{border-color:var(--accent-ink)}
.dex img{flex:none;width:42px;height:59px;object-fit:cover;border-radius:3px;background:var(--hair-soft)}
.dex span{min-width:0;font-size:13px;line-height:1.35;color:var(--ink-2)}
.dex i{font-style:normal}
.dex b{display:block;font-size:15px;line-height:1.25;color:var(--ink);overflow-wrap:anywhere}
.none{margin:28px 0 0;padding:24px 16px;background:var(--mat);border:1px solid var(--hair-soft);border-radius:12px;text-align:center}
.none p{margin:0 0 12px}.none button{min-height:44px;padding:0 18px;border:0;border-radius:999px;background:var(--accent-soft);color:var(--accent-ink);font:600 15px/1 var(--sans);cursor:pointer}
.gen[hidden],.dex li[hidden],.none[hidden]{display:none}
@media (max-width:480px){.find{grid-template-columns:minmax(0,1fr)}}
@media (max-width:359px){.dex{grid-template-columns:minmax(0,1fr)}}
</style>
<noscript><style>.find,.tally{display:none}</style></noscript>`;

/** Runs in the browser. Kept as plain code so it needs no build step. */
const SCRIPT = `(function(){
var q=document.getElementById('q'),g=document.getElementById('g'),t=document.getElementById('tally'),n=document.getElementById('none');
var fold=function(s){return s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/\\u2640/g,'f').replace(/\\u2642/g,'m').replace(/[^a-z0-9]/g,'')};
var gens=[].map.call(document.querySelectorAll('.gen'),function(s){return{el:s,id:s.id.slice(4),items:[].map.call(s.querySelectorAll('li'),function(li){
return{el:li,dex:li.querySelector('i').textContent.replace(/^#0*/,''),name:fold(li.querySelector('b').textContent)+' '+fold(li.querySelector('a').getAttribute('href').split('/').pop())}})}});
function run(){
var raw=q.value.trim(),num=/^#?\\s*(\\d+)$/.exec(raw),d=num?num[1].replace(/^0+/,''):'',exact=num&&num[1].length>3,s=fold(raw),shown=0;
gens.forEach(function(x){var here=0,on=!g.value||g.value===x.id;
x.items.forEach(function(i){var ok=on&&(!raw||(num?!!d&&(exact?i.dex===d:i.dex.indexOf(d)===0):!!s&&i.name.indexOf(s)>-1));i.el.hidden=!ok;if(ok)here++});
x.el.hidden=!here;shown+=here});
n.hidden=shown>0;t.textContent=shown?shown.toLocaleString('en-US')+' Pok\\u00e9mon':'';
}
q.addEventListener('input',run);g.addEventListener('change',run);
document.getElementById('find').addEventListener('submit',function(e){e.preventDefault();q.blur()});
document.getElementById('clear').addEventListener('click',function(){q.value='';g.value='';run();q.focus()});
window.addEventListener('pageshow',run);run();
})();`;

export function renderPokemonIndex(snapshot) {
  const url = `${SITE}/pokemon`;
  const list = snapshot.species.filter((s) => s.cards.length > 0);
  const ids = new Set(list.flatMap((s) => s.cards));
  const sets = new Set([...ids].map((id) => snapshot.cards[id] && snapshot.cards[id][3]).filter((x) => x != null));
  const n = (x) => x.toLocaleString('en-US');

  const gens = REGIONS.map((region, i) => ({ gen: i + 1, region, species: list.filter((s) => s.gen === i + 1) })).filter((x) => x.species.length);

  const sections = gens
    .map(({ gen, region, species }) => {
      const items = species
        .map((s) => {
          const id = representativeCard(snapshot, s);
          const img = id == null ? '' : `<img src="${esc(imageUrl(snapshot, id))}" alt="" width="42" height="59" loading="lazy" decoding="async">`;
          return `<li><a href="/pokemon/${s.slug}">${img}<span><i>#${String(s.dex).padStart(4, '0')}</i><b>${esc(s.name)}</b>${plural(s.cards.length, 'card')}</span></a></li>`;
        })
        .join('\n');
      // --n gives CSS a close first guess at the height (85px a row, 2 or 5 to a row), so the scrollbar stays steady.
      return `<section class="gen" id="gen-${gen}" style="--n:${species.length}"><h2>Gen ${gen} ${region} <span>${n(species.length)} Pokémon</span></h2>
<ul class="dex">
${items}
</ul></section>`;
    })
    .join('\n');

  const body = `${STYLE}
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">${BRAND}</a><span aria-hidden="true">/</span><span aria-current="page">Pokémon</span></nav>
<h1>Pokémon cards by Pokémon</h1>
<p class="lede">Pick any of ${n(list.length)} Pokémon to see its cards: ${n(ids.size)} cards from ${n(sets.size)} English and Japanese sets.</p>
<form class="find" id="find" role="search" action="/pokemon">
<label>Name or number<input id="q" type="search" placeholder="Eevee or 133" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
<label>Generation<select id="g"><option value="">All</option>${gens.map((x) => `<option value="${x.gen}">Gen ${x.gen} ${x.region}</option>`).join('')}</select></label>
</form>
<p class="tally" id="tally" role="status">${n(list.length)} Pokémon</p>
<div class="none" id="none" hidden><p>No Pokémon matches that. Check the spelling, or try all generations.</p><button type="button" id="clear">Show every Pokémon</button></div>
${sections}`;

  const title = `Pokémon cards by Pokémon: all ${n(list.length)} · ${BRAND}`;
  const description = `Find the cards of any Pokémon. ${n(list.length)} Pokémon by generation, ${n(ids.size)} English and Japanese cards, with pictures, sets and market prices.`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: BRAND, item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: 'Pokémon', item: url },
        ],
      },
      {
        '@type': 'CollectionPage',
        '@id': url,
        url,
        name: 'Pokémon cards by Pokémon',
        description,
        inLanguage: 'en',
        dateModified: snapshot.taken,
        isPartOf: { '@type': 'WebSite', name: BRAND, url: `${SITE}/` },
      },
    ],
  };

  return shell({ title, description, url, image: `${SITE}/og.png`, jsonLd, body, script: SCRIPT, taken: snapshot.taken, pricesAsOf: snapshot.pricesAsOf });
}
