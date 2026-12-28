/**
 * THE SITE'S OWN FRAME, AS STATIC HTML (MIC-093): what src/components/layout/PageShell draws in the
 * app (left rail from 900px, the Menu button and drawer below it, back link, title, footer), for
 * pages the CDN serves without the app bundle.
 *
 * WHY IT EXISTS. The /pokemon pages were first drawn in the /sets pages' look (cream ground, brown
 * ink, a text-link header), which no page of the app uses. Nothing here is a second design:
 *   colours   read from tcgscan-theme, the package the app's own theme reads
 *   menu      the same groups and lines as src/components/nav/navItems.ts
 *   footer    the same links and lines as src/components/layout/SiteFooter.tsx
 * src/data/siteFrame.test.ts fails when the menu or the footer here stops matching the app's.
 *
 * Works without JavaScript: the drawer is an HTML popover.
 */
import { VARIANTS } from '../../node_modules/tcgscan-theme/dist/variants.js';

const { colors, palette, paletteDark, radius } = VARIANTS.neutral;
const roles = (c, p) =>
  Object.entries({
    ground: c.background, ink: c.text, 'ink-2': c.textSecondary, strong: p.ink, muted: p.muted,
    panel: p.panel, surface: p.surface, border: p.controlBorder, hair: p.hairline, 'hair-2': p.hairlineStrong,
    accent: p.accent, 'accent-text': p.accentText, 'accent-soft': p.accentSoft, link: p.link,
  }).map(([k, v]) => `--${k}:${v}`).join(';');

export const NAV = [
  ['Make', [['My Binders', '/my-binders'], ['Set Binders', '/collect', 'Beta'], ['Browse Cards', '/browse'], ['Scan Cards', 'https://biboscan.com']]],
  ['Explore', [['Discover Binders', '/discover'], ['Daily Puzzle', '/daily?from=nav'], ['Coverage', '/coverage']]],
  ['Learn', [['How-To', '/learn'], ['The Michi Method', '/michi-method'], ['Search Guide', '/search-guide'], ['What’s New', '/whats-new']]],
  ['Account', [['Plans & Purchases', '/plans'], ['Invite Friends', '/invite'], ['For creators', '/creators'], ['Vote on What’s Next', '/wishlist'], ['Leave Feedback', '/feedback']]],
];

export const FOOTER_LINKS = [
  ['Pokémon binder layouts: the michi method', '/michi-method'],
  ['Pokémon binder how-to guides', '/learn'],
  ['Print a binder fill sheet at true size', '/learn/print-binder'],
  ['Browse Pokémon cards', '/browse'],
  ['Plans & pricing', '/plans'],
  ['My Purchases', '/purchases'],
  ['Vote on what we build next', '/wishlist'],
  ['Give feedback on michi-maker', '/feedback'],
  ['What’s New', '/whats-new'],
  ['Terms', '/legal/terms'],
  ['Privacy', '/legal/privacy'],
  ['Copyright', '/legal/dmca'],
];

export const FOOTER_LINES = [
  'michi-maker, made with a love for the craft.',
  'Card images belong to their respective owners. michi-maker is a fan-made tool and is not affiliated with Nintendo, Creatures, or The Pokémon Company.',
  'As an eBay Partner Network and TCGplayer affiliate, michi-maker may earn a commission on qualifying purchases made through outbound links, at no extra cost to you.',
];

/** Links only this family of static pages has: the app's footer does not list them. */
const STATIC_LINKS = [['All Pokémon', '/pokemon'], ['Set binder planners', '/sets']];

const amp = (s) => s.replace(/&/g, '&amp;');

/** src/components/brand/LogoMark: nine pockets, one picture across two of them. */
const LOGO = `<svg class="logo" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">${[0, 1, 2]
  .flatMap((r) => [0, 1, 2].filter((c) => !(r === 1 && c < 2)).map((c) => `<rect x="${c * 7.67}" y="${r * 7.67}" width="6.67" height="6.67" rx="1.6"/>`))
  .join('')}<rect class="on" y="7.67" width="14.33" height="6.67" rx="1.6"/></svg>`;
const BRAND = `<a class="brand" href="/" aria-label="Michi-Maker home">${LOGO}<span>Michi<i>-</i>Maker</span></a>`;

const groups = NAV.map(
  ([label, items]) =>
    `<div class="g"><b>${label}</b>${items
      .map(([text, href, tag]) => {
        const out = href.startsWith('http');
        return `<a href="${href}"${out ? ' target="_blank" rel="noopener"' : ''}>${amp(text)}${tag ? `<em>${tag}</em>` : ''}${out ? '<s aria-hidden="true">↗</s>' : ''}</a>`;
      })
      .join('')}</div>`,
).join('');

/** Rail sizes are AppRail's own (its 'side-nav' look), so moving between this page and the app moves nothing. */
export const FRAME_STYLE = `
@font-face{font-family:Fraunces;src:url(/fonts/fraunces-latin-var.woff2) format("woff2");font-weight:100 1000;font-display:swap}
:root{color-scheme:light dark;${roles(colors.light, palette)};--r:${radius.control}px;--r-panel:${radius.panel}px;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;--brand:Fraunces,Georgia,"Times New Roman",serif}
@media (prefers-color-scheme:dark){:root{${roles(colors.dark, { ...palette, ...paletteDark })}}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}[hidden]{display:none!important}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.5 var(--sans);overflow-wrap:break-word}
a{color:var(--link)}img{max-width:100%;height:auto}
a:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.brand{display:inline-flex;align-items:center;gap:8px;min-height:44px;color:var(--ink);text-decoration:none;font:700 16px/24px var(--brand)}
.brand i{font-style:normal;color:var(--accent)}.logo{flex:none;fill:rgba(128,128,128,.35)}.logo .on{fill:var(--accent)}
.rail,.drawer{color:var(--ink)}
.g b{display:block;text-transform:uppercase}.g a{display:flex;align-items:center;color:var(--ink-2);text-decoration:none;font-weight:500;border-radius:var(--r)}
.g a:hover{background:var(--accent-soft)}.g+.g{border-top:2px solid var(--strong);padding-top:16px}.g{padding-bottom:16px}
.g em{margin-left:8px;padding:1px 6px;border-radius:999px;background:var(--panel);color:var(--accent);font:700 10px/14px var(--sans);letter-spacing:.5px;text-transform:uppercase}
.g s{margin-left:auto;text-decoration:none;font-size:13px;opacity:.7}
.rail{display:none;position:sticky;top:0;flex:none;width:232px;height:100vh;overflow-y:auto;padding:14px 16px 24px;border-right:1px solid var(--hair);background:var(--ground)}
.rail .brand{margin:0 0 20px;padding:0 8px}
.rail .g b{font-size:11px;line-height:14px;letter-spacing:1.6px;margin-bottom:8px}
.rail .g a{min-height:34px;padding:5px 10px;margin-top:1px;font-size:16px;line-height:22px}
.rail .legal{display:flex;gap:16px;margin-top:auto;padding:0 8px;border-top:1px solid var(--hair)}
.rail .legal a{display:flex;align-items:center;min-height:44px;font-size:13px;color:var(--ink-2);text-decoration:none}
.col{flex:1;min-width:0;max-width:1440px;margin:0 auto;padding:16px max(16px,env(safe-area-inset-right,0px)) 96px max(16px,env(safe-area-inset-left,0px))}
.menu{display:none}
@supports selector(:popover-open){.menu{position:fixed;z-index:4;right:calc(16px + env(safe-area-inset-right,0px));bottom:calc(24px + env(safe-area-inset-bottom,0px));display:flex;align-items:center;gap:8px;height:52px;padding:0 16px;border:0;border-radius:26px;background:var(--accent);color:var(--accent-text);font:700 15px/1 var(--sans);letter-spacing:.2px;box-shadow:0 4px 16px rgba(0,0,0,.28);cursor:pointer}
.drawer{position:fixed;inset:0 0 0 auto;width:82%;max-width:320px;height:100%;max-height:none;margin:0;padding:0 16px calc(24px + env(safe-area-inset-bottom,0px));border:0;border-left:1px solid var(--hair-2);background:var(--panel);overflow-y:auto}
.drawer::backdrop{background:rgba(0,0,0,.45)}}
.menu svg{stroke:currentColor;stroke-width:2;stroke-linecap:round}
.drawer .head{display:flex;align-items:center;justify-content:space-between;padding:10px 0;margin-bottom:8px;border-bottom:1px solid var(--hair)}
.drawer .head button{width:44px;height:44px;border:0;background:none;color:var(--muted);font-size:18px;cursor:pointer}
.drawer .g b{font-size:13px;line-height:18px;letter-spacing:1.6px;padding:0 8px;margin-bottom:8px}
.drawer .g a{min-height:48px;padding:8px;font-size:18px;line-height:24px;color:var(--ink)}.drawer .g em{background:var(--ground);font-size:13px;line-height:18px}
@media (min-width:900px){body{display:flex;align-items:flex-start}.rail{display:flex;flex-direction:column}.col{padding:24px}.menu,.drawer{display:none!important}}
.bar{display:flex;align-items:flex-start;gap:8px;min-height:44px}
.bar .back{flex:none;display:inline-flex;align-items:center;min-height:44px;font-size:15px;font-weight:700;text-decoration:none;white-space:nowrap}
h1{margin:0;padding:8px 0;font:800 24px/28px var(--brand);text-wrap:balance}
.lede{max-width:800px;margin:12px 0 0;font-size:17px;line-height:1.5;color:var(--ink-2)}.lede strong{color:var(--ink)}
@media (max-width:899px){.bar .back{justify-content:center;width:44px;margin:0 -8px 0 -12px;font-size:22px}.bar .back span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}}
@media (min-width:900px){h1{padding:5px 0;font-size:30px;line-height:35px}}
footer{margin-top:64px;padding-top:24px;border-top:1px solid var(--hair);font-size:13px;line-height:18px;color:var(--ink-2)}
footer nav{display:flex;flex-wrap:wrap;gap:0 16px}footer nav a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;color:var(--ink-2);text-decoration:none}
footer p{margin:8px 0 0;max-width:800px}`;

/** Everything between <body> and </body>. `main` and `note` (the page's own footer line) are trusted HTML. */
export function frame(main, note) {
  return `<nav class="rail" aria-label="Site">${BRAND}${groups}<div class="legal"><a href="/legal/terms">Terms</a><a href="/legal/privacy">Privacy</a></div></nav>
<div class="col">
<main>
${main}
</main>
<footer>
<nav aria-label="Footer">${[...STATIC_LINKS, ...FOOTER_LINKS].map(([t, h]) => `<a href="${h}">${amp(t)}</a>`).join('')}</nav>
<p>${note}</p>
${FOOTER_LINES.map((l) => `<p>${l}</p>`).join('\n')}
</footer>
</div>
<button class="menu" type="button" popovertarget="menu" aria-label="Open the menu"><svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true"><path d="M1 1h18M1 7h18M1 13h18"/></svg>Menu</button>
<nav class="drawer" id="menu" popover aria-label="Menu"><div class="head">${BRAND}<button type="button" popovertarget="menu" popovertargetaction="hide" aria-label="Close the menu">✕</button></div>${groups}</nav>`;
}
