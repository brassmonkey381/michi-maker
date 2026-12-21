# Pages crawlers read (MIC-037)

What a search engine or AI crawler gets from michi-maker.com, and the one step a deploy needs.

## Before each deploy: refresh the set pages

The `/sets` planner pages print TCGplayer market prices from a committed snapshot, dated on every
page. Refresh it before each deploy (owner, 2026-11-15):

```powershell
node scripts/seo/refresh-set-pages.mjs
```

Then commit `scripts/seo/set-pages.json` and `api/_sets.json` and ship as usual. Nothing is printed
but file sizes and per-set counts; no key is used.

**Hold (MIC-089, 2026-12-06):** prices on every `/sets` page stay as they are for 28 days, so skip
the refresh until 2027-01-03 unless the owner says otherwise.

**Counts (MIC-089).** TCGplayer's product list is not a checklist: it can miss a card, list cards
outside the set, keep part of a set in another group, or flag reverse holos wrongly. Those fixes
live in `scripts/seo/set-corrections.json`; the snapshot applies them on every refresh, and
`scripts/build-set-pages.mjs` fails the build when a set has a missing number, an unnumbered row, a
repeated number, or counts that differ from the file's `expect`. A refresh that prints a WARNING
needs a correction before it can ship.

## How the pages are served

| URL | Served by | Body |
|---|---|---|
| `/` (no `mm_app` cookie: a first visit, every crawler) | `dist/home.html`: the landing (public/landing-v2) plus the gate, written by `scripts/build-home.mjs` | the landing, real HTML, no app bundle |
| `/` with the `mm_app` cookie | `dist/app.html` | the app |
| `/welcome` | 308 to `/` | |
| `/landing-v2/` | the static file | the landing without the gate, canonical `/` |
| `/michi-method`, `/learn`, `/learn/<slug>` | `api/page-static.js` | the page's text, composed onto the shell |
| `/binder/<id>` | `api/page-binder.js` | title, pages, card list; noindex unless `api/_index.js` says indexable |
| `/sets`, `/sets/<slug>` | static files from `scripts/build-set-pages.mjs` | the set planner (no app bundle) |
| `/pokemon`, `/pokemon/<slug>` | static files from `scripts/build-pokemon-pages.mjs` | every card of one Pokemon (no app bundle) |
| every other app route | `dist/app.html` | the app shell (loading splash) |
| anything else, `/llms.txt` included | `api/page-static.js?route=404` | the app shell with status 404 and noindex |

A person and a crawler always get the same bytes at the same URL. The only user-agent rewrites are
the social link-preview ones; `/` itself is decided by the `mm_app` cookie, never the user agent, and `src/data/seoShell.test.ts` fails if one ever matches a search or
AI crawler.

## The set pilot

26 sets (`PILOT` in `scripts/seo/snapshot-set-pages.mjs`): every main and special set of the Mega
Evolution and Scarlet & Violet eras, plus Base Set, Jungle, Fossil, Evolving Skies and Crown Zenith.
No more until Search Console has read these. Each page's "Start a <set> binder" opens
`/new-binder?kind=set&set=<id>`, the guest-friendly wizard, with the set picked.

## The Pokemon pages (MIC-093)

One page for each of the 1,025 Pokemon, plus the index at `/pokemon`. Same shape as `/sets`: a
committed snapshot, rendered to static HTML at build time, served by the CDN.

| File | What it is |
|---|---|
| `scripts/seo/pokemon-pages.json` | the snapshot: sets, cards, and each Pokemon's cards and cameos |
| `api/_pokemon.json` | the sitemap's list: the Pokemon with at least one card |
| `scripts/seo/pokemonShell.mjs`, `pokemonPage.mjs`, `pokemonIndex.mjs` | the HTML |
| `scripts/seo/siteFrame.mjs` | the app's own frame as static HTML: menu, footer, colours. `src/data/siteFrame.test.ts` fails when it stops matching `navItems.ts` or `SiteFooter.tsx` |
| `scripts/build-pokemon-pages.mjs` | the guard, then `dist/pokemon/` |
| `api/og-pokemon.js`, `api/_pokemonOg.json` | the share picture, and the cards it shows |
| `src/data/pokemonPages.test.ts` | the checks |

To refresh the cards and prices:

1. Download, take the snapshot and update the share pictures' list: `node scripts/seo/refresh-pokemon-pages.mjs`
2. Check it: `node scripts/build-pokemon-pages.mjs`, then `node --test src/data/pokemonPages.test.ts`
3. Commit `pokemon-pages.json`, `api/_pokemon.json` and `api/_pokemonOg.json` together, and ship as usual.

The build fails, and writes no Pokemon page, on: a repeated slug, a count other than 1,025, fewer
than 1,000 Pokemon with cards, a card or set the snapshot does not hold, a card listed twice on one
page, a blank name, an impossible price or date, totals under the floors in `FLOORS` (a cut-off source
file), or an `api/_pokemon.json` or `api/_pokemonOg.json` that does not match the snapshot. Fix the
snapshot, not the check.

A card's optional eighth value is the finish its price belongs to: the price is the dearest finish,
so the page prints it as "$1,574.99 (reverse holofoil)".

A tag team card is on the page of every Pokemon it names. A Pokemon with no card yet has a page, but
it is noindex and is not in the sitemap. The share picture and the "Collect" link use the same slug,
so a slug never changes once it has shipped.

`vercel.json`'s `buildCommand` calls `npm run build:web`, because Vercel refuses a command over 256
characters. Add a build step to `build:web` in `package.json`, not to `vercel.json`.

## The front door (`/`)

`dist/index.html` does not exist after the build, so Vercel reaches the rewrites for `/`: with the
`mm_app` cookie it serves the app, otherwise the landing. The cookie is set by the app whenever
`shouldShowLanding()` is false (src/app/_layout.tsx), by the landing's own links into the app, and by
the gate (`api/_landingGate.js`), which runs first in the landing's head with the same TRI-007 rules
(auth returns, a stored member session, the seen flag, Reddit arrivals) and reloads once. If the
cookie will not stick, or it already reloaded in this tab, it goes to `/my-binders` instead, so it
cannot loop. Public app routes carry their canonical as a `Link` header (vercel.json).

Check before shipping, on a local build:

```powershell
node scripts/seo/preview-server.mjs 8110        # dist/ with vercel.json routing
$env:BASE="http://localhost:8110"; node scripts/seo/front-door-check.mjs
```
