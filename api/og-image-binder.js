/**
 * Composed page image for a shared binder — a 1284×756 render (MIC-065; 2880×1512 before r17) of the binder's fullest
 * page (its cards laid out the way the page looks), used as the og:image for
 * `/binder/:id`. So a shared link unfurls as the actual page, not a single card.
 *
 * Runs on the NODE runtime, not Edge, and that is deliberate: @vercel/og can only emit PNG, which
 * for nine card photographs is megabytes, and an og:image that is too large simply doesn't render.
 * On Node the PNG can be handed to sharp and re-encoded as JPEG — ~7× smaller — which is what buys
 * the headroom to render at a HIGHER resolution than the Edge version could. (Node is also where
 * @vercel/og already rasterises with sharp internally, so the dependency is not a new one.) The
 * cost is CJS: an Edge function is always ESM, a Node one here is not, so @vercel/og — which is
 * ESM-only — is pulled in with a dynamic import inside the handler.
 *
 * Design notes:
 *  - The only text is the brand stamp (mark + michi-maker.com); no disclaimer since r12, both
 *    in @vercel/og's bundled font. The title and description ride in the meta tags instead.
 *  - CARD ART: the hosted buckets key images by content hash, so a URL is NOT
 *    constructible from a card id — it comes from the lite `images.json` manifest
 *    (fields ["image","image_small","image_medium"]). Satori can rasterise JPEG/PNG but
 *    NOT WebP, and the two thumb tiers are WebP, so we resolve the `image` field (the
 *    full-size JPEG). See tcgscan-browse `images.ts` / `cardThumbUrl`.
 *  - CUSTOM ARTWORK: `slot_type: 'artwork'` slots carry their own `image_url` (the public
 *    `binder-art` bucket, or an imported source) plus the `image_crop` window that makes one
 *    image read as a sliced scene across several pockets. Those are drawn here too — without
 *    them a page whose centre row is a sliced wordart unfurled with three blank pockets.
 *    Art bytes are fetched and format-sniffed here, not handed to Satori blind — see `loadArt`.
 *  - Satori has no CSS grid, so the page is laid out as absolutely-positioned boxes on a
 *    step grid (`pageGrid`). That honours `row_span`/`col_span`, so a 2×2 jumbo reads as one
 *    card and a spanning sliced artwork gets the wide box its crop window was cut for.
 *  - On ANY failure it redirects to the binder's cover image (or the site image), so a
 *    share always has something.
 */
/* global __dirname */
const sharp = require('sharp');
// The page choice is shared with the meta endpoint on purpose: og:image:width/height is declared
// there and drawn here, so a second copy of the rule is a preview whose shape can disagree.
const { choosePreviewPages } = require('./_lib');

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const BROWSE_URL = process.env.EXPO_PUBLIC_CATALOG_BROWSE_URL || '';
const SITE = process.env.EXPO_PUBLIC_APP_URL || 'https://michi-maker.com';

// Render scale. @vercel/og only outputs PNG, and a PNG of nine card photographs is enormous — which
// used to be the binding constraint (1.95× ≈ 3.94MB, against the ~4MB that made Discord balk). The
// PNG is now re-encoded to JPEG before it leaves (see the handler), so size is no longer what caps
// this: at 2.4×/q84 the response is ~0.78MB, a fifth of what 1.95× used to ship.
//
// The cap is now TIME. Measured end-to-end on this binder: 1.95× 3.4s, 2.4× 4.4s, 3× 6.4s, and
// 3.6× falls off a cliff to 20s. A scraper that times out shows no image at all, so 2.4× is chosen
// as the last scale that rasterises comfortably inside the function's maxDuration (vercel.json) —
// and it is already ~2.6× the pixels Discord actually displays (~550 CSS px wide), so the scales
// above it buy nothing anyone can see. All pixel sizes below are multiplied by S, scaling the
// layout uniformly (fractional S is fine — Satori accepts sub-pixel styles).
//
// MIC-065 (2026-11-18): THE LINK PREVIEW IS NOW 1.2× (1284×756 spread, 900×756 single). Measured on
// production that day, the 2.4× render took 15 to 28 s cold for sitemap binders and weighed 0.85 to
// 1.4 MB: past the 20 s a scraper waits, and over the ~300 KB WhatsApp-style scrapers take. At 1.2×
// the same three binders render in 2 to 5 s (locally) at 170 to 270 KB, and 1284 px is still wider
// than any preview card draws (Discord ~550 CSS px, Facebook and X about 500 to 600). The poster
// (og-image-hires, 4×) and the quick look (og-image-quick, 1×) set their own scale and are unchanged.
const S = Number(process.env.OG_SCALE) || 1.2;
// The spread canvas is 1.7:1 since r12 (was 1.91:1): the pages' height binds, so the extra width
// was empty cream either side. Keep in step with OG_SPREAD in api/_lib.js.
const W = Math.round(1070 * S); // 1284 at the default scale; ImageResponse needs integer dimensions
const H = Math.round(630 * S); // 756

// A SINGLE page is a different shape of problem. A 3×3 page is about 0.75:1, so scaled to the full
// height of a 1.9:1 frame it can only occupy about a third of the width — roughly two thirds of a
// single-page render was empty. This narrower canvas is sized to the page instead, and what space
// is left is filled by a blurred enlargement of the page's own art rather than left blank.
//
// SPREADS ARE UNCHANGED and still render at W×H: two facing pages genuinely need the width.
// Which shape is used is decided by api/og-binder.js and passed in the URL (see `ogImageUrl`), so
// the og:image:width/height it declares and what this renders can never disagree.
const SINGLE_W = Math.round(750 * S); // 900 at the default scale
const SINGLE_H = Math.round(630 * S); // 756

// JPEG settings. 4:4:4 (no chroma subsampling) costs ~0.2MB over 4:2:0 and is worth it here: the
// frame is dense small card text and saturated red/blue art edges, which is precisely what
// subsampling smears. mozjpeg is what gets it back under a megabyte.
// At link-preview scale (S <= 1.5) the pockets are small enough that 4:2:0 at q82 reads the same and
// keeps the file under ~300 KB (MIC-065: 174 to 268 KB on the three heaviest sitemap binders); the
// poster keeps 4:4:4 at q88.
const LINK_SIZED = S <= 1.5;
const JPEG = {
  quality: Number(process.env.OG_JPEG_QUALITY) || (LINK_SIZED ? 82 : 88),
  progressive: true,
  mozjpeg: true,
  chromaSubsampling: process.env.OG_JPEG_SUBSAMPLING || (LINK_SIZED ? '4:2:0' : '4:4:4'),
};
/** Unsharp-mask radius applied before the JPEG (see `render`); 0 turns it off. */
const SHARPEN = process.env.OG_SHARPEN === undefined ? 0.8 : Number(process.env.OG_SHARPEN) || 0;
const CACHE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400';
// A COMPOSED image is immutable for its URL: the URL carries the render revision (r) and the binder's
// updated_at (t), so any change is a new URL. Hold it at the CDN for 30 days instead of letting it go
// cold a day after the last scraper (MIC-065: every sitemap binder tested was a MISS). The cover
// fallback keeps the short CACHE so a binder that failed once is retried soon.
const CACHE_RENDERED = 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400';
// THE EDITOR'S NUMBERS (2026-09-15): 10px between pockets, a 14px page margin, a 16px page radius
// and an 8px pocket radius, all times S, so the share image, the poster and the quick look draw
// the page the way the editor and the shelf draw it. Keep in step with binderLayout PAD/GAP and
// theme Radii.
// THE GAP IS A SHARE OF THE POCKET (src/data/binderLayout POCKET_GAP_RATIO, owner 2026-09-17), so
// pieces cut in the Slice Studio meet across it here as they do in the editor.
const GAP_RATIO = 0.032;
const gapOf = (cw) => cw * GAP_RATIO;
const PAGE_PAD = 12 * S;
const PAGE_RADIUS = 16 * S;
const POCKET_RADIUS = 8 * S;
const CARD_ASPECT = 2.5 / 3.5; // real card proportions

/** Minimal hyperscript — Satori reads `{ type, props: { style, children, ... } }`. */
const h = (type, props, children) => ({ type, props: { ...(props || {}), children } });

async function fetchJson(url, headers) {
  const res = await fetch(url, headers ? { headers } : undefined);
  if (!res.ok) return null;
  return res.json();
}

async function fetchBinder(id) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  const slots = 'row_index,col_index,row_span,col_span,card_id,slot_type,image_url,image_fit,image_crop,image_transform';
  const base = `title,cover_card_id,binder_pages(id,position,rows,cols,binder_slots(${slots}))`;
  // THE LOOK (v2, 2026-09-15): the binder's page style and each page's and pocket's own colours,
  // for the render that draws them. Tried first; an older schema 400s it and the plain select
  // below still serves v1.
  const looked = `title,cover_card_id,page_style,share_backdrop,binder_pages(id,position,rows,cols,background_color,sleeve,art_backing,binder_slots(${slots},sleeve,art_backing))`;
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  // Try WITH the featured-pages column first; if the share_page_ids migration hasn't landed yet that
  // select 400s (fetchJson → null), so fall back to the base select. Keeps the composed image working
  // regardless of migration timing — the featured-page selection simply activates once the column
  // exists. (A genuinely private/missing binder returns [] on the first try and resolves to null.)
  // The middle entry keeps the look on a database that has page styles but not yet the backdrop.
  const styled = looked.replace('share_backdrop,', '');
  // THE ART VIEW (owner, 2026-10-26): a page shown as its illustrations (binder_pages.art_view,
  // src/data/artView.ts) shares that way too. Asked for first; a database without the column
  // answers 400 and the selects below still draw the page as cards.
  const viewed = looked
    .replace('binder_pages(id,position,rows,cols,', 'binder_pages(id,position,rows,cols,art_view,')
    // 2026-10-27: a pocket's own art view (binder_slots.art_view), over the page's and the binder's.
    .replace('sleeve,art_backing))', 'sleeve,art_backing,art_view))');
  // THE MAT STYLE (owner, 2026-11-03): a page's own art window mat (binder_pages.mat, matStyle.ts),
  // over the binder's (page_style.mat, already in the look). Asked for first; the selects below
  // still draw a database without the column.
  const matted = viewed.replace('binder_pages(id,position,rows,cols,art_view,', 'binder_pages(id,position,rows,cols,art_view,mat,');
  for (const select of [`share_page_ids,${matted}`, `share_page_ids,${viewed}`, `share_page_ids,${looked}`, `share_page_ids,${styled}`, `share_page_ids,${base}`, base]) {
    const url = `${SUPABASE_URL}/rest/v1/binders?id=eq.${encodeURIComponent(
      id,
    )}&is_public=eq.true&select=${encodeURIComponent(select)}`;
    const rows = await fetchJson(url, headers);
    if (Array.isArray(rows)) return rows[0] || null;
  }
  return null;
}

/** The lite id→content-hashed-image manifest. Fetched once per render (the PNG is edge-cached). */
async function fetchManifest() {
  if (!BROWSE_URL) return null;
  const m = await fetchJson(`${BROWSE_URL}/images.json`);
  if (!m || !Array.isArray(m.fields) || !m.base || !m.cards) return null;
  return m;
}

/**
 * EVERY PUBLISHED SECONDARY GAME'S PREFIX, mirroring src/lib/otherGameKeys.ts
 * (PUBLISHED_SECONDARY_GAMES), which is the source of truth. These api/ functions are plain
 * CommonJS on purpose - outside the Expo tsc and lint build - so they cannot import that module and
 * the list is copied here instead. ADDING A GAME MEANS BOTH PLACES: the app resolved Lorcana cards
 * from the day its artifacts were published (2026-09-18) while this render still asked for One
 * Piece alone, so a Lorcana pocket drew empty.
 * Since 2026-10-18 src/lib/otherGameKeys.test.ts pins this list to that table's published rows
 * (read through __tooling at the bottom), so a game added or flipped to published in one place and
 * not the other fails `npm test` instead of drawing empty. A row with `published: false` stays out
 * of this list, so a render never asks the bucket for an images.json that cannot be there. Every
 * secondary game is published since 2026-10-20 (Digimon 2026-10-19, Magic and Yu-Gi-Oh! as
 * partial games of their pictured cards).
 */
const SECONDARY_PREFIXES = ['onepiece', 'lorcana', 'riftbound', 'digimon', 'magic', 'yugioh', 'cyberpunk'];

/**
 * OTHER GAMES' CARDS (One Piece 2026-09-17, Lorcana 2026-09-19). A pocket's card_id is a TCGplayer
 * productId, a namespace every game shares, and the app resolves any game's card through the kit's
 * secondary manifests. These renders read the Pokémon manifest alone, so another game's pocket drew
 * as empty in the share preview, the quick look and the full-size download. This adds the others the
 * same way the kit does: only when a card in THIS binder misses the Pokémon manifest, so a
 * Pokémon-only binder fetches nothing extra. The result is a stack `manifestUrl` reads front to back,
 * and a game whose manifest is missing or malformed simply contributes nothing.
 */
async function completeManifest(manifest, binder) {
  if (!BROWSE_URL || !binder) return manifest;
  const ids = [binder.cover_card_id];
  for (const p of binder.binder_pages || []) for (const s of p.binder_slots || []) ids.push(s.card_id);
  const misses = ids.some((id) => id && /^\d+$/.test(String(id)) && !(manifest && manifest.cards && manifest.cards[id]));
  if (!misses) return manifest;
  const others = await Promise.all(
    SECONDARY_PREFIXES.map((prefix) => fetchJson(`${BROWSE_URL}/${prefix}/images.json`)),
  );
  const usable = others.filter((m) => m && Array.isArray(m.fields) && m.base && m.cards);
  if (!usable.length) return manifest;
  return { stack: [manifest, ...usable].filter(Boolean) };
}

/** id → absolute URL for a manifest field, or null. `image` is the full JPEG (Satori-safe).
 * Handles BOTH manifest schemas: schema 1 (single-language: base={field→url}, cards[id]=[keys]) and
 * schema 2 (EN+JP: base={lang→{field→url}}, cards[id]=[lang, ...keys] shifted right by one). The
 * live manifest is schema 2 — reading it as schema 1 returns null for every card, which is what was
 * forcing this endpoint to always fall back to the generic cover image. */
function manifestUrl(manifest, id, field) {
  if (!manifest || !id) return null;
  if (manifest.stack) {
    for (const m of manifest.stack) {
      const u = manifestUrl(m, id, field);
      if (u) return u;
    }
    return null;
  }
  const i = manifest.fields.indexOf(field);
  if (i < 0) return null;
  const entry = manifest.cards[id];
  if (!entry) return null;
  if (manifest.schema === 2) {
    const lang = entry[0]; // 'en' | 'ja'
    const key = entry[i + 1]; // keys shift right by one for the leading lang tag
    const base = manifest.base[lang] && manifest.base[lang][field];
    return key && base ? `${base}/${key}` : null;
  }
  const key = entry[i];
  const base = manifest.base[field];
  return key && base ? `${base}/${key}` : null;
}

/** A custom-artwork source worth trying, or null. Format is decided later, from the bytes. */
function artUrl(u) {
  if (typeof u !== 'string' || !u) return null;
  if (/^data:image\/svg\+xml[,;]/i.test(u)) return u; // Satori rasterises SVG data URIs itself
  if (/^data:/i.test(u)) return null;
  return /^https?:\/\//i.test(u) ? u : null;
}

/**
 * PNG/JPEG magic numbers — the ONLY reliable format check for slot art. Filenames and
 * content-types both lie here: the `binder-art` bucket holds AVIF bytes stored under a `.jpg`
 * name and served as `image/jpeg` (whatever the import source handed over). Satori decodes
 * PNG/JPEG but not WebP/AVIF, and it doesn't throw on one it can't read — it silently draws
 * nothing, leaving a black pocket. So anything else is skipped and reads as an empty pocket.
 */
function sniffImage(b) {
  if (b.length > 3 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return 'image/png';
  }
  if (b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

/** Bytes → data URI. Chunked: `fromCharCode(...bytes)` overflows the stack on a real image. */
function toDataUri(type, bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return `data:${type};base64,${btoa(s)}`;
}

const MAX_ART_BYTES = 4 * 1024 * 1024;

/**
 * url → inlineable data URI, for every distinct artwork on the chosen pages. Fetched here
 * rather than left to Satori so the bytes can be sniffed first (see `sniffImage`) — and so a
 * 404 or a slow host costs one empty pocket instead of the whole render.
 */
async function loadArt(pages, binder) {
  const urls = new Set();
  for (const page of pages) {
    for (const s of page.binder_slots || []) {
      if (!s.card_id && s.slot_type === 'artwork') {
        const u = artUrl(s.image_url);
        if (u) urls.add(u);
      }
      // v2: a pocket's own pictured sleeve or backing.
      for (const w of [s.sleeve, s.art_backing]) if (isImageRef(w)) urls.add(w);
    }
    // v2: the page's pictured background, sleeves or backing.
    for (const w of [page.background_color, page.sleeve, page.art_backing]) if (isImageRef(w)) urls.add(w);
    // The mat's picture (attachStyles ran first; absent on the v1 path, which draws no mats).
    if (page.matStyle && page.matStyle.picture) urls.add(page.matStyle.picture);
  }
  // v2: the binder-wide pictures, and the picture behind the whole share image.
  const ps = binder && binder.page_style;
  if (ps) for (const w of [ps.sleeve, ps.artBacking]) if (isImageRef(w)) urls.add(w);
  if (binder && isImageRef(binder.share_backdrop)) urls.add(binder.share_backdrop);
  const out = new Map();
  await Promise.all(
    [...urls].map(async (u) => {
      if (u.startsWith('data:')) return void out.set(u, u);
      try {
        const res = await fetch(u);
        if (!res.ok) return;
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length > MAX_ART_BYTES) return;
        const type = sniffImage(bytes);
        if (type) out.set(u, toDataUri(type, bytes));
      } catch {
        /* leave the pocket empty */
      }
    }),
  );
  await sampleLuminance(pages, out);
  return out;
}

/**
 * THE BRIGHTNESS UNDER A MAT'S TEXT (matStyle.ts luminanceUnder; lib/luminanceLoader.web.ts is
 * the app's reader): a mat whose ink follows the picture reads a 160px-wide greyscale copy of it.
 * One per picture, kept on the data URI, made here so the Satori tree (which is built without
 * awaiting) can read it.
 */
const LUMINANCE = new Map();
/**
 * MATCH THE ART (matStyle.ts artTone, MIC-108 step 4): each card's paper and ink, from its art
 * window shrunk to 32px wide with sharp, as the app's canvas reads it. Keyed by the card's image url.
 */
const TONE = new Map();
async function sampleTones(pages, manifest) {
  const urls = new Set();
  for (const page of pages) {
    if (!page.matStyle || !page.matStyle.match || page.art_view !== 'window') continue;
    for (const s of page.binder_slots || []) if (s.card_id) { const u = manifestUrl(manifest, s.card_id, 'image'); if (u) urls.add(u); }
  }
  await Promise.all(
    [...urls].filter((u) => !TONE.has(u)).map(async (u) => {
      try {
        const res = await fetch(u);
        if (!res.ok) return;
        const buf = Buffer.from(await res.arrayBuffer());
        const meta = await sharp(buf).metadata();
        if (!meta.width || !meta.height) return;
        const left = Math.round(ART_WINDOW.x0 * meta.width), top = Math.round(ART_WINDOW.y0 * meta.height);
        const width = Math.max(1, Math.round((ART_WINDOW.x1 - ART_WINDOW.x0) * meta.width)), height = Math.max(1, Math.round((ART_WINDOW.y1 - ART_WINDOW.y0) * meta.height));
        const lh = Math.max(1, Math.round((32 * height) / width));
        const rgb = await sharp(buf).extract({ left, top, width, height }).resize(32, lh, { fit: 'fill' }).removeAlpha().raw().toBuffer();
        const t = artTone(rgb);
        if (t) TONE.set(u, t);
      } catch {
        /* the pocket keeps the look's plain paper */
      }
    }),
  );
}
/** matStyle.ts artTone, copied: keep in step. */
function artTone(rgb) {
  let r = 0, g = 0, b = 0, wsum = 0;
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const R = rgb[i], G = rgb[i + 1], B = rgb[i + 2];
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    const sat = mx ? (mx - mn) / mx : 0;
    const w = 0.1 + sat * sat;
    r += R * w; g += G * w; b += B * w; wsum += w;
  }
  if (!wsum) return undefined;
  const hex = '#' + [r, g, b].map((v) => Math.round(v / wsum).toString(16).padStart(2, '0')).join('');
  const light = greyOf(hex) >= 0.42;
  return { paper: light ? mixHex(hex, '#ffffff', 0.55) : mixHex(hex, '#000000', 0.4), ink: light ? '#111114' : '#f6f3ea' };
}
async function sampleLuminance(pages, art) {
  for (const page of pages) {
    const mat = page.matStyle;
    if (!mat || !(mat.autoInk || mat.adapt) || !mat.picture) continue;
    const uri = art.get(mat.picture);
    if (!uri || LUMINANCE.has(uri)) continue;
    try {
      const buf = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');
      const meta = await sharp(buf).metadata();
      if (!meta.width || !meta.height) continue;
      const lw = 160;
      const lh = Math.max(1, Math.round((lw * meta.height) / meta.width));
      const data = await sharp(buf).resize(lw, lh, { fit: 'fill' }).greyscale().raw().toBuffer();
      LUMINANCE.set(uri, { pw: meta.width, ph: meta.height, lw, lh, data });
    } catch {
      /* unreadable: the mat keeps its chosen ink */
    }
  }
}
/** matStyle.ts luminanceUnder: the mean brightness, 0..1, under `rect` when the picture is cover-fitted into `box`. */
function luminanceUnder(sample, box, rect) {
  if (!sample || !sample.pw || !sample.ph || !box.width || !box.height) return 0.5;
  const scale = Math.max(box.width / sample.pw, box.height / sample.ph);
  const ox = (box.width - sample.pw * scale) / 2;
  const oy = (box.height - sample.ph * scale) / 2;
  const toGrid = (x, y) => [((x - ox) / scale) * (sample.lw / sample.pw), ((y - oy) / scale) * (sample.lh / sample.ph)];
  const [x0, y0] = toGrid(rect.left, rect.top);
  const [x1, y1] = toGrid(rect.left + rect.width, rect.top + rect.height);
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(sample.lh, Math.ceil(y1)); y += 1)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(sample.lw, Math.ceil(x1)); x += 1) {
      sum += sample.data[y * sample.lw + x];
      n += 1;
    }
  return n ? sum / n / 255 : 0.5;
}

/** What a slot draws: a manifest card image, or its own artwork. null = empty pocket. */
function slotArt(slot, manifest, art) {
  if (!slot) return null;
  if (slot.card_id) {
    const src = manifestUrl(manifest, slot.card_id, 'image');
    // `hero` = an 'artwork' slot holding a CARD (card art used as full-bleed art, no pocket frame).
    return src ? { src, hero: slot.slot_type === 'artwork' } : null;
  }
  if (slot.slot_type !== 'artwork') return null;
  const key = artUrl(slot.image_url);
  const src = key && art ? art.get(key) : null;
  if (!src) return null;
  return {
    src,
    artwork: true,
    crop: slot.image_crop,
    fit: slot.image_fit,
    xform: slot.image_transform,
  };
}

/** The page(s) to show. See choosePreviewPages in api/_lib.js for the rule and its history. */
const pickPages = choosePreviewPages;

// ─────────────────────────────────────────────────────────────────────────────────────────────
// THE ART VIEW (owner, 2026-10-26: "print the binder page exactly how it's displayed"). A page
// whose art_view is 'window' sets each windowed card's illustration on a plain black stock card
// with its name and references under it; 'connected' lays the bare windows edge to edge. Mirrors
// src/data/artView.ts and src/components/binder/ArtViewCard.tsx; the numbers are copied because
// these api/ files are plain CommonJS outside the Expo build. KEEP THEM IN STEP.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** The art window as fractions of the card (artView.ts ART_WINDOW): one window for every era. */
const ART_WINDOW = { x0: 0.086, y0: 0.103, x1: 0.917, y1: 0.462 };
/** The border of a full-art card (artView.ts ART_FULL_TRIM). */
const ART_FULL_TRIM = { left: 0.047, right: 0.042, top: 0.033, bottom: 0.033 };
const CARD_H_OVER_W = 88 / 63;
const ART_WINDOW_H_OVER_W = ((ART_WINDOW.y1 - ART_WINDOW.y0) * CARD_H_OVER_W) / (ART_WINDOW.x1 - ART_WINDOW.x0);
/** artView.ts GALLERY_ASPECT (MIC-108): Gallery's taller art box, cut at the sides. */
const GALLERY_ASPECT = 0.9;
const ART_FULL_GAP_OVER_W = (ART_FULL_TRIM.left + ART_FULL_TRIM.right) / (1 - ART_FULL_TRIM.left - ART_FULL_TRIM.right);
const ART_FULL_H_OVER_W = ((1 - ART_FULL_TRIM.top - ART_FULL_TRIM.bottom) * CARD_H_OVER_W) / (1 - ART_FULL_TRIM.left - ART_FULL_TRIM.right);

/** Where the whole card picture goes so its window fills a box `boxW` wide (artView.ts windowPlacement). */
function windowPlacement(boxW) {
  const width = boxW / (ART_WINDOW.x1 - ART_WINDOW.x0);
  const height = width * CARD_H_OVER_W;
  return { width, height, left: -ART_WINDOW.x0 * width, top: -ART_WINDOW.y0 * height };
}
/** As windowPlacement, for the art inside a full-art card's border (artView.ts fullArtPlacement). */
function fullArtPlacement(boxW) {
  const width = boxW / (1 - ART_FULL_TRIM.left - ART_FULL_TRIM.right);
  const height = width * CARD_H_OVER_W;
  return { width, height, left: -ART_FULL_TRIM.left * width, top: -ART_FULL_TRIM.top * height };
}

/**
 * A full-art card has no window to cut, so the window view leaves it whole and a connected page
 * of them is cut inside the border. The app reads the catalogue's full-art flag and kind; neither
 * is readable from here (the data project keeps them off the anonymous role), so the rarity
 * stands in: the rarities printed as full art. The known gap: a V, a Radiant or a Gold Star is
 * windowed here as it is in the app (artView.ts).
 */
const FULL_ART_RARITIES = /^(double rare|illustration rare|special illustration rare|ultra rare|shiny ultra rare|hyper rare|rainbow rare|mega hyper rare|black white rare)$/;
const isFullArtFact = (fact) => !!fact && FULL_ART_RARITIES.test(String(fact.rarity || '').toLowerCase());

/** The data project's REST origin, as the browse kit derives it from the browse URL. */
function catalogApiUrl() {
  try {
    return BROWSE_URL ? `${new URL(BROWSE_URL).origin}/rest/v1` : '';
  } catch {
    return '';
  }
}
const CATALOG_API_KEY = process.env.EXPO_PUBLIC_CATALOG_API_KEY || '';
// hp is granted to the publishable key; the catalog's dex column is not, so the dex number comes
// from the name, as the app finds it (speciesOf below).
const FACT_COLS = 'id,name,number,rarity,set_name,series,release_date,illustrator,types,stage,hp';

/**
 * What the stock cards say: name, type and stage, set, number, illustrator and year for every card
 * on an art-view page, read from the data project's `cards` view (the columns the browse kit itself
 * reads anonymously), fifty ids a request. Attached to each page as `facts` (id → row) so the
 * drawing below finds them without threading one more argument through the frames. A page with no
 * art view gets nothing and costs nothing; a failed read leaves the windows without their text.
 */
async function loadFacts(pages) {
  const viewed = (pages || []).filter((p) => p.art_view === 'window' || p.art_view === 'connected' || (p.binder_slots || []).some((s) => s.art_view === 'window'));
  if (!viewed.length) return;
  const ids = new Set();
  for (const p of viewed) for (const s of p.binder_slots || []) if (s.card_id) ids.add(String(s.card_id));
  const facts = new Map();
  const api = catalogApiUrl();
  if (api && CATALOG_API_KEY && ids.size) {
    const list = [...ids];
    for (let i = 0; i < list.length; i += 50) {
      const chunk = list.slice(i, i + 50).map((id) => encodeURIComponent(id)).join(',');
      const rows = await fetchJson(`${api}/cards?select=${FACT_COLS}&id=in.(${chunk})`, { apikey: CATALOG_API_KEY });
      for (const r of Array.isArray(rows) ? rows : []) facts.set(String(r.id), r);
    }
  }
  for (const p of viewed) p.facts = facts;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// THE MAT STYLE (owner, 2026-11-03: "font, color, other changes, are not doing the print
// preview"). What a stock card wears on screen (src/data/matStyle.ts, ArtViewCard.tsx StockCard):
// the paper, a picture over it, the ink, the face, which lines show, the name cleaned to its
// species, and one picture spread across the page's mats with the empty pockets filled from it.
// The numbers are copied from the screen; keep them in step.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The species a card is a card OF, and its dex number: collectorBinders.ts speciesOf and dexNumber,
 * copied here because the share image runs as plain Node and cannot import the TypeScript. The
 * list is the same pokedex.json the app reads. Keep the regexes in step with the app's.
 */
const POKEDEX = require('../src/data/pokedex.json');
const speciesKey = (name) =>
  String(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u2640\u2642]/g, '');
const DEX_BY_KEY = new Map(POKEDEX.map((n, i) => [speciesKey(n), i + 1]));
const SPECIES_PREFIXES = /^(?:(?:alolan|galarian|hisuian|paldean|mega|m|dark|light|shining|radiant|shadow|crystal|origin forme|origin form|altered forme|single strike|rapid strike|fusion strike|ancient|future|terastal|tera|detective|surfing|flying|birthday|erika's|misty's|brock's|lt\. surge's|sabrina's|koga's|blaine's|giovanni's|rocket's|team rocket's|team magma's|team aqua's|team plasma's|team galactic's|n's|iono's|lillie's|hop's|marnie's|ethan's|lance's|cynthia's|steven's|arven's|lady's|[a-z]+'s)\s+)+/i;
const SPECIES_SUFFIXES = /(?:\s*(?:-?gx|-?ex|v-union|vmax|vstar|v|lv\.?\s*x|break|prism star|\u25c7|\u2605|\u03b4|star|legend|[a-z]+ forme?|\(.*?\)))+$/i;
function speciesOf(cardName) {
  let n = String(cardName || '').split(/\s*&\s*/)[0].trim();
  n = n.replace(SPECIES_PREFIXES, '');
  for (let i = 0; i < 4; i += 1) {
    const next = n.replace(SPECIES_SUFFIXES, '').trim();
    if (next === n) break;
    n = next;
  }
  const candidates = [n, n.replace(/\s+(?:x|y|z|\d+%|complete|10% forme|50% forme)$/i, '').trim()];
  for (const c of candidates) {
    const k = speciesKey(c);
    if (DEX_BY_KEY.has(k)) return POKEDEX[DEX_BY_KEY.get(k) - 1];
  }
  const k = speciesKey(n);
  let best = '';
  for (const [key, dex] of DEX_BY_KEY) {
    if (k.startsWith(key) && key.length > speciesKey(best).length) best = POKEDEX[dex - 1];
  }
  return best && speciesKey(best).length >= 3 ? best : '';
}
const dexNumber = (species) => DEX_BY_KEY.get(speciesKey(species)) || 0;
const MAT_FIELDS = ['hp', 'rarity', 'dex', 'series', 'set', 'number', 'illustrator', 'released'];
const MAT_FIELD_OF_ROW = { Series: 'series', Set: 'set', Number: 'number', Illustrator: 'illustrator', Released: 'released' };
/** The faces, by the family Satori is handed in `matFonts()`. The serif is the app's own Fraunces. */
const MAT_FONT_FAMILY = { serif: 'Fraunces', sans: 'Inter', rounded: 'Nunito', mono: 'JetBrains Mono' };
const DEFAULT_MAT_PAPER = '#111114';
const DEFAULT_MAT_INK = '#f2efe6';

/** A stored mat style, shape-checked as matStyle.ts normalizeMatStyle does; null when it says nothing usable. */
function normalizeMat(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  if (typeof raw.paper === 'string' && HEX.test(raw.paper)) out.paper = raw.paper.toLowerCase();
  if (isImageRef(raw.picture)) out.picture = raw.picture;
  if (raw.spread === 'page' && out.picture) out.spread = 'page';
  if (typeof raw.ink === 'string' && HEX.test(raw.ink)) out.ink = raw.ink.toLowerCase();
  if (typeof raw.font === 'string' && MAT_FONT_FAMILY[raw.font]) out.font = raw.font;
  if (Array.isArray(raw.fields)) out.fields = MAT_FIELDS.filter((f) => raw.fields.includes(f));
  if (raw.name === 'clean') out.clean = true;
  if (raw.name === 'none') out.noName = true;
  if (raw.halo === 'thin' || raw.halo === 'wide') out.halo = raw.halo;
  if (out.picture && typeof raw.scrim === 'number' && raw.scrim > 0) out.scrim = Math.min(1, raw.scrim);
  if (out.picture && raw.autoInk === true) out.autoInk = true;
  // MIC-108: the scrim and the dex per pocket; and a picture put away (the Paper look) draws as the paper alone.
  if (out.picture && raw.adapt === true) out.adapt = true;
  if (raw.legible === true) out.legible = true;
  if (raw.compact === true) out.compact = true;
  if (raw.onceFacts === true) out.onceFacts = true;
  if (raw.match === true) out.match = true;
  if (out.picture && raw.pictureOff === true) {
    delete out.picture;
    delete out.spread;
    delete out.scrim;
    delete out.autoInk;
    delete out.adapt;
  }
  if (raw.align && typeof raw.align === 'object') {
    const side = (v) => (v === 'left' || v === 'center' || v === 'right' ? v : undefined);
    const align = { name: side(raw.align.name), rows: side(raw.align.rows), dex: side(raw.align.dex) };
    if (align.name || align.rows || align.dex) out.align = align;
  }
  return Object.keys(out).length ? out : null;
}

/** The page's own mat, else the binder's: a page's style replaces the binder's whole (matStyle.ts resolveMatStyle). */
function resolveMat(page, binder) {
  return normalizeMat(page && page.mat) || normalizeMat(binder && binder.page_style && binder.page_style.mat) || null;
}

/**
 * What every page shows, resolved onto it before the art and the facts load: the art view
 * (page_style.artView under every page, a page's own art_view over it, 'card' meaning the full
 * card) and the mat its stock cards wear. One place for the three renders and the preview script.
 */
function attachStyles(pages, binder) {
  const binderView = (binder && binder.page_style && binder.page_style.artView) || null;
  for (const p of pages) {
    const v = p.art_view || binderView;
    p.art_view = v === 'window' || v === 'connected' ? v : null;
    p.matStyle = resolveMat(p, binder);
  }
  return pages;
}

/** The mat's colours, as matStyle.ts matPalette cuts them from the ink and the paper. */
function matPalette(mat, luminance, page, tone) {
  const matched = mat && mat.match && tone ? tone : null;
  const paper = (matched && matched.paper) || (mat && mat.paper) || DEFAULT_MAT_PAPER;
  let ink = (matched && matched.ink) || (mat && mat.ink) || DEFAULT_MAT_INK;
  // The ground the ink is read against: the paper, or with a following ink the opposite of the
  // ink it chose. The outline, the scrim and the faded cuts use it.
  let ground = paper;
  if (mat && mat.autoInk && mat.picture && luminance !== undefined) {
    const dark = luminance > 0.5;
    ink = dark ? '#111114' : '#f6f3ea';
    ground = dark ? '#f6f3ea' : '#111114';
  }
  const base = mat && mat.picture && mat.scrim ? mat.scrim : 0;
  // MIC-108 (owner 2026-12-25: "make all scrim uniform"): an Auto mat takes the page's one fit.
  const fit = mat && mat.picture && mat.adapt && page ? page : undefined;
  const scrim = fit ? fit.scrim : base;
  const halo = (mat && mat.halo) || (fit ? fit.halo : undefined);
  const full = halo === 'wide';
  const legible = !!(mat && mat.legible);
  const watermark = (fit && fit.watermark) || mixHex(ink, ground, legible ? 0.84 : 0.94);
  return {
    paper,
    ink,
    ground,
    halo,
    scrim,
    picture: mat ? mat.picture : undefined,
    family: MAT_FONT_FAMILY[(mat && mat.font) || 'serif'],
    sub: full ? ink : mixHex(ink, ground, legible ? 0.15 : 0.35),
    label: full ? ink : mixHex(ink, ground, legible ? 0.18 : 0.5),
    value: full ? ink : mixHex(ink, ground, 0.08),
    rule: full ? ink : mixHex(ink, ground, legible ? 0.7 : 0.8),
    watermark,
  };
}

/** matStyle.ts greyOf, pocketScrim and dexWatermark (MIC-108), copied: keep them in step. */
function greyOf(hex) {
  const h = HEX.test(hex) ? hex.slice(1) : '000000';
  return (0.2126 * parseInt(h.slice(0, 2), 16) + 0.7152 * parseInt(h.slice(2, 4), 16) + 0.0722 * parseInt(h.slice(4, 6), 16)) / 255;
}
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
function scrimNeed(grey, ink, ground) {
  const li = toLinear(greyOf(ink));
  const lg = greyOf(ground);
  const darkInk = li < toLinear(lg);
  const need = darkInk ? 4.5 * (li + 0.05) - 0.05 : (li + 0.05) / 4.5 - 0.05;
  const needGrey = toGamma(Math.min(1, Math.max(0, need)));
  if (!(darkInk ? grey < needGrey : grey > needGrey)) return 0;
  return Math.min(1, Math.max(0, Math.abs(lg - grey) < 1e-6 ? 1 : (needGrey - grey) / (lg - grey)));
}
function pageFit(mat, text, dex) {
  const ink = mat.ink || DEFAULT_MAT_INK;
  const ground = mat.paper || DEFAULT_MAT_PAPER;
  const base = mat.scrim || 0;
  const hardest = text.length ? Math.max(...text.map((g) => scrimNeed(g, ink, ground))) : 0;
  const scrim = Math.round(Math.min(Math.max(hardest, base), base + 0.15) * 100) / 100;
  const darkInk = greyOf(ink) < greyOf(ground);
  const under = dex.map((g) => g + scrim * (greyOf(ground) - g));
  const corner = under.length ? (darkInk ? Math.max(...under) : Math.min(...under)) : greyOf(ground);
  return { scrim, halo: hardest > scrim + 0.005 ? 'thin' : undefined, watermark: dexWatermark(ink, ground, corner, mat.legible ? 0.84 : 0.94) };
}
/** matStyle.ts stockCardRects: the text block and the dex corner of a stock card w by h. */
function stockCardRects(w, h, dexSide, compact) {
  const m = Math.round(w * 0.07);
  const ww = Math.max(0, w - m * 2);
  const wh = ww * (compact ? Math.max(ART_WINDOW_H_OVER_W, GALLERY_ASPECT) : ART_WINDOW_H_OVER_W);
  const u = w / 300;
  const dw = ww * 0.5;
  const dl = dexSide === 'left' ? m : dexSide === 'center' ? m + (ww - dw) / 2 : m + ww - dw;
  return { text: { left: m, top: m + wh, width: ww, height: Math.max(1, h - m - wh) }, dex: { left: dl, top: Math.max(0, h - 62 * u), width: dw, height: 56 * u } };
}
/** matStyle.ts pageFitFor: one Auto fit for a page's stock cards. */
function pageFitFor(mat, sample, slices, w, h) {
  const r = stockCardRects(w, h, mat.align && mat.align.dex, !!mat.compact);
  const at = (sl, x) => luminanceUnder(sample, sl ? { width: sl.width, height: sl.height } : { width: w, height: h }, { ...x, left: (sl ? -sl.left : 0) + x.left, top: (sl ? -sl.top : 0) + x.top });
  const all = slices.length ? slices : [undefined];
  return pageFit(mat, all.map((sl) => at(sl, r.text)), all.map((sl) => at(sl, r.dex)));
}
function dexWatermark(ink, ground, under, from = 0.94) {
  const bg = toLinear(Math.min(1, Math.max(0, under)));
  for (let t = from; t >= 0.5; t -= 0.02) {
    const c = mixHex(ink, ground, t);
    const l = toLinear(greyOf(c));
    if ((Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05) >= 1.6) return c;
  }
  return mixHex(ink, ground, 0.5);
}
const alphaHex = (hex, alpha) => `${hex}${Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0')}`;

const matShows = (mat, field) => !mat || !mat.fields || mat.fields.includes(field);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Aug 2019" from "2019-08-02" (artView.ts releasedLabel); the year alone without a month. */
function releasedLabel(date) {
  if (!date) return '';
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(String(date));
  if (!m) return String(date);
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : undefined;
  return month ? `${month} ${m[1]}` : m[1];
}

/**
 * The stock card's text (artView.ts stockCardText, filtered as StockCard does by the mat): the
 * name (cleaned to its species when the mat says so), HP and rarity for the name line's right
 * side, the ruled rows the mat shows, and the dex number for the watermark. Blank fields are left
 * out, so a row never reads "SET".
 */
function stockText(fact, mat) {
  if (!fact) return { name: '', hp: '', rarity: '', rows: [], dex: '' };
  const species = speciesOf(fact.name);
  const dexNo = dexNumber(species);
  const noName = !!mat && mat.noName;
  const rows = [
    ['Series', fact.series],
    ['Set', fact.set_name],
    ['Number', fact.number],
    ['Illustrator', fact.illustrator],
    ['Released', releasedLabel(fact.release_date)],
  ]
    .filter(([label, v]) => !!v && matShows(mat, MAT_FIELD_OF_ROW[label]))
    .map(([label, value]) => ({ label, value: String(value) }));
  return {
    name: noName ? '' : (mat && mat.clean && species) || fact.name || '',
    hp: matShows(mat, 'hp') && fact.hp ? `${fact.hp} HP` : '',
    rarity: matShows(mat, 'rarity') && fact.rarity ? String(fact.rarity) : '',
    rows,
    dex: matShows(mat, 'dex') && dexNo > 0 ? String(dexNo).padStart(3, '0') : '',
  };
}

/** The mat faces for Satori, read once: regular and bold of each, next to this file (api/fonts, OFL). */
let MAT_FONTS = null;
function matFonts() {
  if (MAT_FONTS) return MAT_FONTS;
  const fs = require('fs');
  const path = require('path');
  const file = (name) => fs.readFileSync(path.join(__dirname, 'fonts', name));
  MAT_FONTS = [
    // @vercel/og replaces its own font when fonts are passed, so the brand's sans comes along.
    { name: 'sans serif', data: fs.readFileSync(path.join(__dirname, '..', 'node_modules', '@vercel', 'og', 'dist', 'Geist-Regular.ttf')), weight: 700, style: 'normal' },
    { name: 'Fraunces', data: file('fraunces-latin-400-normal.woff'), weight: 400, style: 'normal' },
    { name: 'Fraunces', data: file('fraunces-latin-700-normal.woff'), weight: 700, style: 'normal' },
    { name: 'Inter', data: file('inter-latin-400-normal.woff'), weight: 400, style: 'normal' },
    { name: 'Inter', data: file('inter-latin-700-normal.woff'), weight: 700, style: 'normal' },
    { name: 'Nunito', data: file('nunito-latin-400-normal.woff'), weight: 400, style: 'normal' },
    { name: 'Nunito', data: file('nunito-latin-700-normal.woff'), weight: 700, style: 'normal' },
    { name: 'JetBrains Mono', data: file('jetbrains-mono-latin-400-normal.woff'), weight: 400, style: 'normal' },
    { name: 'JetBrains Mono', data: file('jetbrains-mono-latin-700-normal.woff'), weight: 700, style: 'normal' },
  ];
  return MAT_FONTS;
}

/**
 * HOW THE STOCK CARD SETS ITS NAME (artView.ts nameFit, copied; owner 2026-12-25, MIC-107): beside
 * the HP-over-rarity corner when it fits; else the whole line, with HP and rarity on one small line
 * under it; shrunk to fit, down to 65%, before it is ever cut.
 */
const NAME_MIN_SCALE = 0.65;
function nameFit(nameW, cornerW, room, gap) {
  if (!(nameW > 0) || !(room > 0)) return { stacked: false, scale: 1 };
  // 3% short of the room: type does not scale exactly, and a name set to the pixel runs over.
  const scale = nameW <= room ? 1 : Math.max(NAME_MIN_SCALE, (room / nameW) * 0.97);
  if (!(cornerW > 0)) return { stacked: false, scale };
  if (nameW + gap + cornerW <= room * 0.97) return { stacked: false, scale: 1 };
  return { stacked: true, scale };
}

/**
 * A line's width in one of the mat faces, read from the same font files Satori draws with (its
 * own parser, @shuding/opentype.js). Without the parser, an estimate a little on the wide side, so
 * a doubtful name goes on its own line rather than being cut.
 */
const FACE_CACHE = new Map();
function textWidth(text, family, weight, size, letterSpacing = 0) {
  if (!text) return 0;
  const key = `${family}|${weight}`;
  if (!FACE_CACHE.has(key)) {
    let face = null;
    try {
      const opentype = require('@shuding/opentype.js');
      const f = matFonts().find((x) => x.name === family && x.weight === weight) || matFonts().find((x) => x.name === family);
      if (f) {
        const buf = f.data;
        face = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      }
    } catch (_) {
      face = null;
    }
    FACE_CACHE.set(key, face);
  }
  const face = FACE_CACHE.get(key);
  const spacing = letterSpacing * text.length;
  if (face) {
    try {
      return face.getAdvanceWidth(text, size) + spacing;
    } catch (_) {}
  }
  return text.length * size * 0.62 + spacing;
}

/** A card's picture cut to its window (or to the art inside a full-art border), filling a box. */
function artWindowImg(src, boxW, cut, boxH) {
  const place = cut === 'full' ? fullArtPlacement(boxW) : boxH ? coverWindowPlacement(boxW, boxH) : windowPlacement(boxW);
  return h('img', {
    src,
    width: Math.round(place.width),
    height: Math.round(place.height),
    style: { position: 'absolute', left: Math.round(place.left), top: Math.round(place.top), objectFit: 'fill' },
  });
}

/** artView.ts coverPlacement over the art window: fill a taller box, cut evenly at the sides. */
function coverWindowPlacement(boxW, boxH) {
  const rw = ART_WINDOW.x1 - ART_WINDOW.x0;
  const rh = ART_WINDOW.y1 - ART_WINDOW.y0;
  const width = Math.max(boxW / rw, boxH / (rh * CARD_H_OVER_W));
  const height = width * CARD_H_OVER_W;
  return { width, height, left: -ART_WINDOW.x0 * width - (rw * width - boxW) / 2, top: -ART_WINDOW.y0 * height - (rh * height - boxH) / 2 };
}

/**
 * THE STOCK CARD (ArtViewCard.tsx StockCard): the art window at the full width of a near-black
 * card, no rescaling, and under it the name, a type and stage line, and the references in a ruled
 * table, as many rows as fit. The pocket's ring or sleeve sits round it as round any card.
 */
function stockCard(left, top, w, hgt, art, fact, wear, mat, picture, slice, fit, once) {
  const ring = wear ? wear.ring : 0;
  const cw = w - ring * 2;
  const chh = hgt - ring * 2;
  const margin = Math.round(cw * 0.07);
  const windowW = Math.max(0, cw - margin * 2);
  // GALLERY (matStyle.ts compact, MIC-108): a taller art box, then the name and one small line, centred.
  const compact = !!(mat && mat.compact);
  // MIC-108 step 3: on a page that shows its shared facts once, every card but the first grows its art.
  const grown = !!once && !once.first;
  const windowH = windowW * (grown ? once.aspect : compact ? Math.max(ART_WINDOW_H_OVER_W, GALLERY_ASPECT) : ART_WINDOW_H_OVER_W);
  const unit = cw / 300;
  const nameSize = Math.max(8, 27 * unit);
  const rowSize = Math.max(6, 12.5 * unit);
  const labelSize = Math.max(5, 9 * unit);
  const rowH = 24 * unit;
  const nameBlock = (38 + 18 + 14) * unit;
  const spare = chh - margin - windowH - nameBlock - 24 * unit;
  // THE MAT (matStyle.ts): the paper, a picture over it, the ink, the face and which lines show.
  // An ink that follows the picture reads the brightness under this mat's text block (ArtViewCard
  // StockCard does the same with the app's reader): within the whole picture, or this pocket's slice.
  const textBlock = { left: (slice ? -slice.left : 0) + margin, top: (slice ? -slice.top : 0) + margin + windowH, width: windowW, height: Math.max(1, chh - margin - windowH) };
  const reads = picture && mat && mat.autoInk;
  const lumBox = slice ? { width: slice.width, height: slice.height } : { width: cw, height: chh };
  const luminance = reads ? luminanceUnder(LUMINANCE.get(picture), lumBox, textBlock) : undefined;
  // MIC-108: the page's one Auto fit (pageGrid reads it), or this card's own when it has none.
  const ownFit = !fit && picture && mat && mat.adapt && LUMINANCE.get(picture) ? pageFitFor(mat, LUMINANCE.get(picture), [slice], cw, chh) : undefined;
  const pal = matPalette(mat, luminance, fit || ownFit, art ? TONE.get(art.src) : undefined);
  const family = pal.family;
  const text = stockText(fact, mat);
  if (grown) text.rows = text.rows.filter((r) => !once.shared.has(r.label));
  const rows = text.rows.slice(0, Math.max(0, Math.floor(spare / rowH)));
  // THE OUTLINE (matStyle.ts halo): four offset shadows in the ground colour make a ring Satori
  // can draw; the wide one is twice the size (and the small lines in full ink, from the palette).
  const haloPx = Math.max(1, Math.round(S)) * (pal.halo === 'wide' ? 2 : 1);
  const hs = pal.halo ? { textShadow: `${haloPx}px 0 ${haloPx}px ${pal.ground}, -${haloPx}px 0 ${haloPx}px ${pal.ground}, 0 ${haloPx}px ${haloPx}px ${pal.ground}, 0 -${haloPx}px ${haloPx}px ${pal.ground}` } : {};
  const align = (mat && mat.align) || {};
  const ALIGN_ITEMS = { left: 'flex-start', center: 'center', right: 'flex-end' };
  const textKids = [];
  let tightRule = false;
  if (compact) {
    // Gallery: the name, then "Set · Number" on one smaller line, centred (MIC-107 shrink for both).
    const nameW = textWidth(text.name, family, 700, nameSize);
    const nameScaled = nameSize * nameFit(nameW, 0, windowW, 6).scale;
    const line = text.rows.filter((r) => r.label === 'Set' || r.label === 'Number').map((r) => r.value).join(' \u00b7 ');
    const lineSize = rowSize * 1.1;
    const lineW = line ? textWidth(line, family, 400, lineSize) : 0;
    const lineScaled = lineSize * (lineW > windowW * 0.97 ? Math.max(NAME_MIN_SCALE, (windowW * 0.97) / lineW) : 1);
    if (text.name) textKids.push(h('div', { style: { display: 'flex', justifyContent: 'center', maxWidth: windowW, fontSize: nameScaled, lineHeight: 1.15, fontWeight: 700, fontFamily: family, color: pal.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...hs } }, text.name));
    if (line) textKids.push(h('div', { style: { display: 'flex', justifyContent: 'center', maxWidth: windowW, marginTop: 2 * unit, fontSize: lineScaled, lineHeight: 1.35, fontFamily: family, color: pal.sub, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...hs } }, line));
  } else if (text.name || text.hp || text.rarity) {
    const corner = [];
    if (text.hp) corner.push(h('div', { style: { display: 'flex', fontSize: rowSize * 1.1, lineHeight: 1.3, fontWeight: 700, fontFamily: family, color: pal.ink, whiteSpace: 'nowrap', ...hs } }, text.hp));
    if (text.rarity) corner.push(h('div', { style: { display: 'flex', fontSize: labelSize, lineHeight: 1.3, letterSpacing: 1.2 * unit, fontFamily: family, color: pal.sub, whiteSpace: 'nowrap', ...hs } }, text.rarity.toUpperCase()));
    // THE NAME (MIC-107, nameFit): measured in the face it is drawn in, against the corner beside it.
    const nameW = textWidth(text.name, family, 700, nameSize);
    const cornerW = corner.length ? Math.max(textWidth(text.hp, family, 700, rowSize * 1.1), textWidth(text.rarity.toUpperCase(), family, 400, labelSize, 1.2 * unit)) : 0;
    const fit = nameFit(nameW, cornerW, windowW, 6);
    const nameScaled = nameSize * (align.name || fit.stacked || !corner.length ? fit.scale : 1);
    const tight = fit.stacked && !align.name;
    tightRule = tight;
    const nameDiv = (extra) => h('div', { style: { display: 'flex', fontSize: nameScaled, lineHeight: tight ? 1.05 : 1.15, fontWeight: 700, fontFamily: family, color: pal.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...extra, ...hs } }, text.name);
    if (align.name || fit.stacked) {
      // A packed name section (matStyle.ts MatAlign), or a name too long to sit beside HP and
      // rarity (MIC-107): the name over an "HP · RARITY" line, at one side.
      textKids.push(
        h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: align.name ? ALIGN_ITEMS[align.name] : 'flex-start', width: windowW } }, [
          ...(text.name ? [nameDiv({ maxWidth: windowW })] : []),
          ...(corner.length ? [h('div', { style: { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 6 * unit } }, corner)] : []),
        ]),
      );
    } else
    textKids.push(
      // HP over rarity, right side of the name line (owner, 2026-11-03), as StockCard lays it.
      h('div', { style: { display: 'flex', flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', width: windowW } }, [
        nameDiv({ flexShrink: 1 }),
        ...(corner.length ? [h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0, marginLeft: 6, maxWidth: Math.round(windowW * 0.45) } }, corner)] : []),
      ]),
    );
  }
  if (rows.length && !compact) textKids.push(h('div', { style: { display: 'flex', height: 1, marginTop: (tightRule ? 6 : 10) * unit, backgroundColor: pal.rule } }));
  for (const r of compact ? [] : rows) {
    textKids.push(
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: align.rows ? ALIGN_ITEMS[align.rows] : 'space-between', height: rowH, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: pal.rule } },
        [
          h('div', { style: { display: 'flex', fontSize: labelSize, letterSpacing: 1.4 * unit, fontFamily: family, color: pal.label, whiteSpace: 'nowrap', ...hs } }, r.label.toUpperCase()),
          h('div', { style: { display: 'flex', fontSize: rowSize, fontFamily: family, color: pal.value, marginLeft: align.rows ? 8 : 6, whiteSpace: 'nowrap', overflow: 'hidden', ...hs } }, r.value),
        ],
      ),
    );
  }
  const kids = [];
  if (picture) {
    // The mat's picture over the paper: the whole picture on this mat, or this mat's slice of the
    // page-wide one (matStyle.ts spreadSlice, measured from the pocket, so the ring comes off).
    const box = slice ? { left: slice.left - ring, top: slice.top - ring, width: slice.width, height: slice.height } : { left: 0, top: 0, width: cw, height: chh };
    kids.push(h('img', { src: picture, width: Math.round(box.width), height: Math.round(box.height), style: { position: 'absolute', left: Math.round(box.left), top: Math.round(box.top), objectFit: 'cover' } }));
    if (pal.scrim > 0) {
      // THE SCRIM (matStyle.ts scrim): the picture tinted toward the ground under the text block
      // only, fading in from the window's foot, as StockCard draws it.
      const from = margin + windowH;
      const fade = Math.round(14 * unit);
      kids.push(h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: Math.round(from), width: cw, height: fade, backgroundImage: `linear-gradient(to bottom, ${alphaHex(pal.ground, 0)}, ${alphaHex(pal.ground, pal.scrim)})` } }));
      kids.push(h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: Math.round(from) + fade, width: cw, height: Math.max(0, Math.round(chh - from) - fade), backgroundColor: alphaHex(pal.ground, pal.scrim) } }));
    }
  }
  kids.push(h('div', { style: { display: 'flex', position: 'absolute', left: margin, top: margin, width: windowW, height: Math.round(windowH), overflow: 'hidden', backgroundColor: '#000' } }, art ? [artWindowImg(art.src, windowW, 'window', compact || grown ? windowH : undefined)] : []));
  if (text.dex) {
    // The dex number, large and a shade above the paper, in the bottom corner; under the rows.
    const at = align.dex === 'left' ? { left: margin } : align.dex === 'center' ? { left: margin, width: windowW, justifyContent: 'center' } : { right: margin };
    kids.push(h('div', { style: { display: 'flex', position: 'absolute', ...at, bottom: 6 * unit, fontSize: 56 * unit, lineHeight: 1, fontFamily: family, color: pal.watermark, whiteSpace: 'nowrap', ...hs } }, text.dex));
  }
  kids.push(
    compact
      ? h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', position: 'absolute', left: margin, top: margin + windowH, width: windowW, height: Math.max(0, chh - margin - windowH - margin * 0.6) } }, textKids)
      : h('div', { style: { display: 'flex', flexDirection: 'column', position: 'absolute', left: margin, top: margin + windowH + 10 * unit, width: windowW } }, textKids),
  );
  const card = h(
    'div',
    {
      style: {
        display: 'flex',
        position: 'absolute',
        left: ring,
        top: ring,
        width: cw,
        height: chh,
        borderRadius: Math.max(0, POCKET_RADIUS - ring),
        overflow: 'hidden',
        backgroundColor: pal.paper,
        borderWidth: Math.max(1, Math.round(S)),
        borderStyle: 'solid',
        borderColor: pal.rule,
      },
    },
    kids,
  );
  return h(
    'div',
    {
      style: {
        display: 'flex',
        position: 'absolute',
        left,
        top,
        width: w,
        height: hgt,
        borderRadius: POCKET_RADIUS,
        overflow: 'hidden',
        backgroundColor: wear ? wear.color || 'transparent' : '#e9e4da',
      },
    },
    [card],
  );
}

/**
 * THE CONNECTED SHEET (artView.ts, BinderGrid): the cards' windows edge to edge, no pockets and no
 * gaps, so a picture one card continues onto the next meets itself; a page whose cards are all full
 * art is cut inside the border and spaced by the band it lost. The sheet is shorter than a page
 * of cards, so it is centred in the page's height and the page keeps its size.
 */
function connectedSheet(page, cw, ch, manifest, art) {
  const cols = page.cols || 3;
  const rows = page.rows || 3;
  const GAP = gapOf(cw);
  const innerW = cols * cw + (cols - 1) * GAP;
  const innerH = rows * ch + (rows - 1) * GAP;
  const facts = page.facts || new Map();
  const known = (page.binder_slots || []).filter((s) => s.card_id && facts.has(String(s.card_id))).map((s) => facts.get(String(s.card_id)));
  const cut = known.length > 0 && known.every(isFullArtFact) ? 'full' : 'window';
  const cellW = cut === 'full' ? innerW / cols / (1 + ART_FULL_GAP_OVER_W) : innerW / cols;
  const gap = cut === 'full' ? cellW * ART_FULL_GAP_OVER_W : 0;
  const cellH = cellW * (cut === 'full' ? ART_FULL_H_OVER_W : ART_WINDOW_H_OVER_W);
  const sheetH = rows * cellH + (rows - 1) * gap;
  const sheetTop = Math.max(0, (innerH - sheetH) / 2);
  const cells = [];
  for (const s of page.binder_slots || []) {
    const r = Math.trunc(s.row_index);
    const c = Math.trunc(s.col_index);
    if (!(r >= 0 && r < rows && c >= 0 && c < cols)) continue;
    const rs = Math.max(1, Math.min(Math.trunc(s.row_span) || 1, rows - r));
    const cs = Math.max(1, Math.min(Math.trunc(s.col_span) || 1, cols - c));
    const a = slotArt(s, manifest, art);
    if (!a) continue;
    const bw = cs * cellW + (cs - 1) * gap;
    const bh = rs * cellH + (rs - 1) * gap;
    const inner = a.artwork ? slotImage(a, bw, bh, rs > 1 || cs > 1) : artWindowImg(a.src, bw, cut);
    cells.push(
      h(
        'div',
        { style: { display: 'flex', position: 'absolute', left: c * (cellW + gap), top: sheetTop + r * (cellH + gap), width: bw, height: bh, overflow: 'hidden', backgroundColor: '#000' } },
        [inner],
      ),
    );
  }
  return h('div', { style: { display: 'flex', position: 'relative', width: innerW, height: innerH } }, cells);
}

/** Card size that fits `cols`×`rows` inside the given box while staying card-shaped. */
function cardSize(cols, rows, maxGridW, maxGridH) {
  // The grid is cols*cw + (cols-1)*gap wide and rows*ch + (rows-1)*gap tall, with gap = GAP_RATIO*cw
  // and ch = cw / CARD_ASPECT; whichever of width and height binds decides cw.
  const byW = maxGridW / (cols + GAP_RATIO * (cols - 1));
  const byH = maxGridH / (rows / CARD_ASPECT + GAP_RATIO * (rows - 1));
  const cw = Math.floor(Math.min(byW, byH));
  return { cw, ch: Math.floor(cw / CARD_ASPECT) };
}

/**
 * The <img> for one pocket, sized to the cw×ch box.
 *
 * A sliced artwork carries a normalised crop window {x,y,w,h} in SOURCE space: the image is
 * blown up to box/crop and offset so this pocket shows just its sub-rectangle — which is what
 * makes one wordart read as three pieces across three pockets. Mirrors `ArtworkImage` in
 * `src/components/binder/BinderGrid.tsx`; keep the two in step.
 */
function slotImage(art, boxW, boxH, spanning) {
  const { src, crop, fit, xform } = art;
  if (!art.artwork) {
    // A card image. Framed pockets letterbox it (the box is card-shaped, so this is a no-op
    // there); a spanning hero-art slot covers its box edge-to-edge — matching `SlotBody`.
    return h('img', {
      src,
      width: boxW,
      height: boxH,
      style: { objectFit: art.hero && spanning ? 'cover' : 'contain' },
    });
  }
  const contain = fit === 'contain'; // whole image, letterboxed — a crop window doesn't apply
  const usable = !contain && crop && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(crop[k]));
  if (!usable) {
    return h('img', {
      src,
      width: boxW,
      height: boxH,
      style: { objectFit: contain ? 'contain' : 'cover' },
    });
  }
  // Clamp the divisor: a degenerate slice (w≈0) would size the image to hundreds of thousands
  // of px and hang the render.
  const kw = Math.max(0.05, crop.w);
  const kh = Math.max(0.05, crop.h);
  const w = Math.round(boxW / kw);
  const hgt = Math.round(boxH / kh);
  const left = Math.round(-(crop.x / kw) * boxW);
  const top = Math.round(-(crop.y / kh) * boxH);
  const rot = (xform && xform.rot) || 0;
  if (!rot && !(xform && (xform.flipH || xform.flipV))) {
    return h('img', {
      src,
      width: w,
      height: hgt,
      style: { position: 'absolute', left, top, objectFit: 'cover' },
    });
  }
  // Transformed slice: a quarter turn swaps the element's width and height, so it's laid out
  // pre-rotation and centre-rotated into place. Slice Studio windows are aspect-true here, so
  // stretching to the box ('fill') is exact.
  const quarter = rot === 90 || rot === 270;
  const parts = [`rotate(${rot}deg)`];
  if (xform.flipH) parts.push('scaleX(-1)');
  if (xform.flipV) parts.push('scaleY(-1)');
  return h('img', {
    src,
    width: quarter ? hgt : w,
    height: quarter ? w : hgt,
    style: {
      position: 'absolute',
      left: quarter ? Math.round(left + (w - hgt) / 2) : left,
      top: quarter ? Math.round(top + (hgt - w) / 2) : top,
      objectFit: 'fill',
      transform: parts.join(' '),
    },
  });
}

/**
 * One pocket: a positioned box, tinted by what it holds, clipping its image.
 *
 * `wear` (v2) is what the pocket wears: `{ ring, color, image }`. The box becomes a ring `ring`
 * wide in the sleeve or backing colour (or the page's own, which reads as no ring), a pictured
 * sleeve fills it, and the card sits inside. Mirrors the ring in BinderGrid's SlotContent.
 */
function pocket(left, top, w, hgt, art, spanning, wear) {
  const ring = wear ? wear.ring : 0;
  const isCard = art && !art.artwork && !art.hero;
  // A CARD IN THE EDITOR IS TRIMMED (BinderGrid CardImage `trim`): the scan's baked-in white
  // margin falls outside the box and the corners are clipped at 5.2% of the width, so the ring
  // meets the card's own edge. Same here, for the same reason.
  const inner = art
    ? isCard && wear
      ? h(
          'div',
          { style: { display: 'flex', position: 'relative', width: w - ring * 2, height: hgt - ring * 2, overflow: 'hidden', borderRadius: Math.max(POCKET_RADIUS - ring, (w - ring * 2) * 0.052) } },
          h('img', {
            src: art.src,
            width: Math.round((w - ring * 2) * 1.044),
            height: Math.round((hgt - ring * 2) * 1.044),
            style: { position: 'absolute', left: -Math.round((w - ring * 2) * 0.022), top: -Math.round((hgt - ring * 2) * 0.022), objectFit: 'contain' },
          }),
        )
      : // ART KEEPS THE WHOLE POCKET (owner, 2026-09-17): a slice is cut for the full pocket, and
        // a box shrunk by the ring put every piece a hair off its neighbour. The ring is laid over
        // it below instead. A pictured backing still shrinks the box, as the editor does.
        slotImage(art, wear && wear.image ? w - ring * 2 : w, wear && wear.image ? hgt - ring * 2 : hgt, spanning)
    : null;
  const artFull = !!(art && art.artwork && wear && !wear.image);
  const children = [];
  if (wear && wear.image) {
    children.push(
      // Stretched to the pocket, as the app draws a pictured sleeve.
      h('img', { src: wear.image, width: w, height: hgt, style: { position: 'absolute', left: 0, top: 0, objectFit: 'fill' } }),
    );
  }
  if (inner) {
    children.push(
      h(
        'div',
        {
          style: {
            display: 'flex',
            position: 'absolute',
            left: artFull ? 0 : ring,
            top: artFull ? 0 : ring,
            width: artFull ? w : w - ring * 2,
            height: artFull ? hgt : hgt - ring * 2,
            borderRadius: Math.max(0, POCKET_RADIUS - ring),
            overflow: 'hidden',
            backgroundColor: art.artwork ? '#11111a' : wear ? 'transparent' : '#e9e4da',
          },
        },
        inner,
      ),
    );
  }
  if (artFull && ring) {
    children.push(h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: 0, width: w, height: hgt, borderRadius: POCKET_RADIUS, borderWidth: ring, borderStyle: 'solid', borderColor: wear.color || 'transparent' } }));
  }
  return h(
    'div',
    {
      style: {
        display: 'flex',
        position: 'absolute',
        left,
        top,
        width: w,
        height: hgt,
        borderRadius: POCKET_RADIUS,
        overflow: 'hidden',
        // The editor's hairline round a card's frame (cardFrame / cardFrameOnFabric), and round
        // an empty pocket; a pictured sleeve takes the edge over.
        ...(wear && !wear.image && (isCard || !art)
          ? { borderWidth: S, borderStyle: 'solid', borderColor: wear.dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.10)' }
          : {}),
        // Artwork is often a transparent PNG, and the app backs it with the dark
        // `Palette.chromeDeep` panel — light art on a light pocket would vanish.
        backgroundColor: !art
          ? wear
            ? wear.empty
            : 'rgba(120,116,108,0.10)'
          : wear
            ? wear.color || 'transparent'
            : art.artwork
              ? '#11111a'
              : '#e9e4da',
      },
    },
    children,
  );
}

/**
 * One page's pockets at a fixed card size.
 *
 * Laid out as absolutely-positioned boxes on a `cols`×`rows` step grid rather than nested flex
 * rows, so `row_span`/`col_span` are honoured: a spanning slot gets one box covering its whole
 * footprint (a 2×2 jumbo reads as one card, a 1×2 sliced artwork gets the two-pocket-wide box
 * its crop window was cut for). Same model as `box()` in BinderGrid.tsx, minus the caption
 * strip this frame doesn't draw. Cells no slot covers get the empty-pocket tint.
 */
function pageGrid(page, cw, ch, manifest, art, look) {
  if (page.art_view === 'connected') return connectedSheet(page, cw, ch, manifest, art);
  const windowed = page.art_view === 'window';
  const cols = page.cols || 3;
  const rows = page.rows || 3;
  const GAP = gapOf(cw);
  const colStep = cw + GAP;
  const rowStep = ch + GAP;
  const gridW = cols * cw + (cols - 1) * GAP;
  const gridH = rows * ch + (rows - 1) * GAP;
  // THE MAT every stock card on this page wears (attachStyles), its picture when it loaded, and
  // whether that picture spreads across the page (matStyle.ts spread; BinderGrid draws it only on
  // a window page). A slice is the pocket's part of the picture laid over the whole grid.
  const mat = page.matStyle || null;
  const matPicture = mat && mat.picture && art ? art.get(mat.picture) || null : null;
  const spread = !!(matPicture && mat.spread === 'page' && windowed);
  const sliceAt = (r, c) => (spread ? { left: c ? -c * colStep : 0, top: r ? -r * rowStep : 0, width: gridW, height: gridH } : undefined);
  // MIC-108 (owner 2026-12-25: "make all scrim uniform"): an Auto mat's one fit for the page.
  const sample = matPicture && windowed && mat.adapt ? LUMINANCE.get(matPicture) || null : null;
  const fit = sample
    ? pageFitFor(mat, sample, (page.binder_slots || []).filter((s) => s.card_id).map((s) => sliceAt(Math.trunc(s.row_index), Math.trunc(s.col_index))), cw, ch)
    : undefined;
  // MIC-108 step 3 (artView.ts sharedLabels, onceAspect): facts every stock card shares, on the first only.
  let once = null;
  if (mat && mat.onceFacts && !mat.compact && windowed && page.facts) {
    const cards = (page.binder_slots || [])
      .filter((s) => s.card_id && page.facts.get(String(s.card_id)))
      .sort((a, b) => a.row_index - b.row_index || a.col_index - b.col_index)
      .map((s) => ({ id: `${s.row_index}:${s.col_index}`, rows: stockText(page.facts.get(String(s.card_id)), mat).rows }));
    const shared = new Set();
    if (cards.length > 1) for (const r of cards[0].rows) if (cards.every((c) => c.rows.some((x) => x.label === r.label && x.value === r.value))) shared.add(r.label);
    if (shared.size) {
      const left = Math.max(...cards.map((c) => c.rows.filter((r) => !shared.has(r.label)).length));
      const u = cw / 300;
      const m = Math.round(cw * 0.07);
      const room = ch - m - 70 * u - 24 * u - left * 24 * u;
      once = { shared, firstId: cards[0].id, aspect: Math.min(GALLERY_ASPECT, Math.max(ART_WINDOW_H_OVER_W, room / Math.max(1, cw - m * 2))) };
    }
  }
  const covered = new Set();
  const boxes = [];
  for (const s of page.binder_slots || []) {
    const r = Math.trunc(s.row_index);
    const c = Math.trunc(s.col_index);
    if (!(r >= 0 && r < rows && c >= 0 && c < cols)) continue; // stale slot outside the grid
    // Clamp to the page: a span reaching past the edge would otherwise draw outside the mat.
    const rs = Math.max(1, Math.min(Math.trunc(s.row_span) || 1, rows - r));
    const cs = Math.max(1, Math.min(Math.trunc(s.col_span) || 1, cols - c));
    for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) covered.add(`${r + i}:${c + j}`);
    const a = slotArt(s, manifest, art);
    // THE POCKET'S OWN VIEW (2026-10-27, artView.ts resolveArtView): 'window' or 'card' over the page's.
    const windowedHere = s.art_view === 'window' ? true : s.art_view === 'card' ? false : windowed;
    const fact = windowedHere && s.card_id && page.facts ? page.facts.get(String(s.card_id)) : null;
    // THE ART VIEW: a windowed card's illustration on a stock card; a full-art card stays a card.
    const stock = windowedHere && a && !a.artwork && !a.hero && !isFullArtFact(fact);
    boxes.push(
      stock
        ? stockCard(c * colStep, r * rowStep, cs * cw + (cs - 1) * GAP, rs * ch + (rs - 1) * GAP, a, fact, look ? pocketWear(look, s, a, cw) : null, mat, matPicture, sliceAt(r, c), fit, once ? { ...once, first: `${s.row_index}:${s.col_index}` === once.firstId } : null)
        : pocket(
            c * colStep,
            r * rowStep,
            cs * cw + (cs - 1) * GAP,
            rs * ch + (rs - 1) * GAP,
            a,
            rs > 1 || cs > 1,
            look ? pocketWear(look, s, a, cw) : null,
          ),
    );
  }
  const empties = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (covered.has(`${r}:${c}`)) continue;
      empties.push(pocket(c * colStep, r * rowStep, cw, ch, null, false, look ? pocketWear(look, null, null, cw) : null));
      if (spread) {
        // An empty pocket's slice of the page-wide picture, so the spread reads as one piece.
        const sl = sliceAt(r, c);
        empties.push(
          h('div', { style: { display: 'flex', position: 'absolute', left: c * colStep, top: r * rowStep, width: cw, height: ch, borderRadius: POCKET_RADIUS, overflow: 'hidden' } }, [
            h('img', { src: matPicture, width: Math.round(sl.width), height: Math.round(sl.height), style: { position: 'absolute', left: Math.round(sl.left), top: Math.round(sl.top), objectFit: 'cover' } }),
          ]),
        );
      }
    }
  }
  const innerW = cols * cw + (cols - 1) * GAP;
  const innerH = rows * ch + (rows - 1) * GAP;
  // v2: the seams between the pockets, a welded run of stitches down every sealed gap (see
  // BinderGrid's Seam and pageStyle's seamLines). The hems are pageMat's.
  const seams = [];
  if (look && look.stitch) {
    const lines = seamLines(rows, cols, look.edge);
    const lean = look.edge === 'left' ? -2 * S : 2 * S;
    for (const i of lines.v) if (i > 0 && i < cols) seams.push(...seamV2(true, i * colStep - GAP / 2 + lean, 0, innerH, look));
    for (const i of lines.h) if (i > 0 && i < rows) seams.push(...seamV2(false, i * rowStep - GAP / 2, 0, innerW, look));
  }
  return h(
    'div',
    {
      style: {
        display: 'flex',
        position: 'relative',
        width: innerW,
        height: innerH,
      },
    },
    [...empties, ...seams, ...boxes], // empties first so a slot always paints over the tint
  );
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// V2: THE LOOK (2026-09-15). What the binder, the page and the pocket chose in the editor, drawn
// into the share image: background (colour or picture), page style (stitch, double stitch) with
// its thread, the zip with its pull, the spine, sleeves and art backing at every level. Mirrors
// src/data/pageStyle.ts and BinderGrid's PageDressing; keep the numbers in step. v1 draws none of
// it and is untouched: `look` is null there.
// ─────────────────────────────────────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-f]{6}$/i;
const WEAR_NONE = 'none';
function isImageRef(v) {
  return typeof v === 'string' && /^https?:\/\/\S{1,2000}$/i.test(v);
}
/** The first layer that says anything wins; "none" wins with nothing. */
function resolveWear(...layers) {
  for (const l of layers) {
    if (l === undefined || l === null || l === '') continue;
    return l === WEAR_NONE ? undefined : l;
  }
  return undefined;
}
function luminance(hex) {
  if (!HEX.test(hex || '')) return 1;
  const c = (i) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * c(1) + 0.7152 * c(3) + 0.0722 * c(5);
}
/** The thread as chosen, else cut from the page's lightness. */
function threadInk(mat, thread) {
  const dark = luminance(mat) < 0.35;
  if (!thread || (!thread.color && thread.opacity === undefined)) return dark ? 'rgba(255,255,255,0.78)' : 'rgba(0,0,0,0.42)';
  const hex = (HEX.test(thread.color || '') ? thread.color : dark ? '#ffffff' : '#000000').slice(1);
  const n = (i) => parseInt(hex.slice(i, i + 2), 16);
  return `rgba(${n(0)},${n(2)},${n(4)},${thread.opacity === undefined ? 0.6 : thread.opacity})`;
}
const BINDER_PRESETS = require('./_binderPresets.js');
/** `t` of the way from hex a to hex b. */
function mixHex(a, b, t) {
  const ch = (hex, i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16);
  const one = (i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0');
  return `#${one(0)}${one(2)}${one(4)}`;
}
/** The zip cut from the cloth, as pageStyle's zipCloth: a white binder has a white zip. */
function zipCloth(mat) {
  const dark = luminance(mat) < 0.35;
  return dark
    ? { tape: mixHex(mat, '#000000', 0.45), tooth: mixHex(mat, '#ffffff', 0.3), lit: mixHex(mat, '#ffffff', 0.55), slider: mixHex(mat, '#ffffff', 0.4), sliderEdge: mixHex(mat, '#000000', 0.5), pull: mixHex(mat, '#ffffff', 0.3) }
    : { tape: mixHex(mat, '#000000', 0.05), tooth: mixHex(mat, '#000000', 0.14), lit: mixHex(mat, '#ffffff', 0.5), slider: mixHex(mat, '#000000', 0.1), sliderEdge: mixHex(mat, '#000000', 0.3), pull: mixHex(mat, '#000000', 0.05) };
}
/** v2's plain page is v1's cream, so a binder with no choices renders as it always did. */
const V2_MAT = '#fbfaf7';

/** Everything the drawing needs about one page, resolved once. `edge` is the side away from the spine. */
function pageLook(page, binder, art, edge) {
  const ps = (binder && binder.page_style) || {};
  const details = ps.details || {};
  const bg = page.background_color;
  const bgImage = isImageRef(bg) && art ? art.get(bg) || null : null;
  const mat = HEX.test(bg || '') ? bg : V2_MAT;
  // THE BINDER DECIDES (owner, 2026-09-15, pageStyle BINDER_STITCH_OPACITY): every page is
  // single-stitched in the automatic thread at twelve percent, and the zip and its pull are
  // the cover colour's (zipCloth). A stored material, thread, pull or track is not drawn.
  const zip = details.zip || (ps.material === 'zip' ? {} : null);
  // The named binder's own zip colours when it has some (binderPresets), else cut from the cloth.
  const preset = BINDER_PRESETS.find((p) => p.id === ps.binder);
  const zipPalette = (preset && preset.zip) || zipCloth(mat);
  return {
    mat,
    bgImage,
    rows: page.rows || 3,
    cols: page.cols || 3,
    dark: luminance(mat) < 0.35,
    stitch: 'stitch',
    ink: threadInk(mat, { opacity: 0.08 }),
    zip: zip ? { pull: zipPalette.pull, wavy: false } : null,
    zipPalette,
    spine: details.spine === 'cross' || details.spine === 'ribbed' ? details.spine : null,
    thread: undefined,
    edge,
    sleeve: [page.sleeve, ps.sleeve],
    backing: [page.art_backing, ps.artBacking],
    art,
  };
}

/** What one pocket wears, for `pocket()`: the ring width, its colour, and its picture if any. */
function pocketWear(look, slot, a, cw) {
  const ring = Math.max(1, Math.round(cw * 0.015));
  const isArt = a && (a.artwork || a.hero);
  const chosen = slot
    ? isArt
      ? resolveWear(slot.art_backing, look.backing[0], look.backing[1])
      : resolveWear(slot.sleeve, look.sleeve[0], look.sleeve[1])
    : undefined;
  const image = isImageRef(chosen) ? look.art.get(chosen) || null : null;
  const color = image ? undefined : HEX.test(chosen || '') ? chosen : look.mat;
  return { ring, color, image, dark: look.dark, empty: look.dark ? 'rgba(255,255,255,0.10)' : 'rgba(120,116,108,0.10)' };
}

/**
 * ONE SEAM, as BinderGrid's Seam draws it: a faint weld band, and on it one run of stitches (two
 * for a double stitch) as a repeating gradient rather than a div per stitch. `at` is the seam's
 * centreline across the run, `from` where it starts along it. STITCH = pitch 5, dash 3, thick 2.
 */
const STITCH = { pitch: 5 * S, dash: 3 * S, thick: 2 * S };
/**
 * Which grid lines carry a seam, as pageStyle's seamLines: every row boundary, and every column
 * line but the bare gap each pair of columns loads through. `edge` is the page's edge
 * away from the spine.
 */
function seamLines(rows, cols, edge) {
  const outer = edge || 'right';
  // Columns pair off from the outer edge; each pair shares one bare gap (lines 1, 3, 5...).
  const bare = new Set();
  for (let k = 1; k < cols; k += 2) bare.add(outer === 'left' ? k : cols - k);
  const v = [];
  for (let i = 0; i <= cols; i++) if (!bare.has(i)) v.push(i);
  const h = [];
  for (let i = 0; i <= rows; i++) h.push(i);
  return { v, h };
}
function seamV2(vertical, at, from, length, look) {
  const g = STITCH;
  const offsets = look.stitch === 'double' ? [-(g.thick + S), S] : [-g.thick / 2];
  const weldW = look.stitch === 'double' ? g.thick * 2 + 2 * S + 4 * S : g.thick + 4 * S;
  const weld = look.dark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)';
  const lead = (g.pitch - g.dash) / 2;
  const box = (o, size) => (vertical ? { left: at + o, top: from, width: size, height: length } : { top: at + o, left: from, height: size, width: length });
  const out = [h('div', { style: { display: 'flex', position: 'absolute', ...box(-weldW / 2, weldW), backgroundColor: weld, borderRadius: weldW / 2 } })];
  for (const o of offsets) {
    out.push(
      h('div', {
        style: {
          display: 'flex',
          position: 'absolute',
          ...box(o, g.thick),
          borderRadius: g.thick / 2,
          backgroundImage: `repeating-linear-gradient(${vertical ? 180 : 90}deg, transparent 0px, transparent ${lead}px, ${look.ink} ${lead}px, ${look.ink} ${lead + g.dash}px, transparent ${lead + g.dash}px, transparent ${g.pitch}px)`,
        },
      }),
    );
  }
  return out;
}

/** The cloth's weave over a box, as BinderGrid's Weave: soft ripples both ways, 5px apart. */
function weaveV2(w, hgt, dark, radius) {
  const thread = dark ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.028)';
  const pitch = 5 * S;
  const line = (deg) => `repeating-linear-gradient(${deg}deg, transparent 0px, ${thread} ${pitch / 2}px, transparent ${pitch}px)`;
  return [90, 180].map((deg) => h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: 0, width: w, height: hgt, borderRadius: radius, backgroundImage: line(deg) } }));
}

/**
 * The page's mat, v2: its own colour or picture, its hem or its zip band, and the pull hanging off
 * the bottom outer corner. Same padding and radius as v1's `mat`, so the two versions share a
 * geometry and only the dressing differs.
 */
function pageMat(grid, look, gridW, gridH) {
  const band = PAGE_PAD;
  const radius = PAGE_RADIUS;
  const w = gridW + band * 2;
  const hgt = gridH + band * 2;
  const layers = [];
  if (look.bgImage) {
    layers.push(h('img', { src: look.bgImage, width: w, height: hgt, style: { display: 'flex', position: 'absolute', left: 0, top: 0, objectFit: 'cover', borderRadius: radius } }));
  }
  // The material's vignette, as the app draws it: a light catch top-left, a shade bottom-right.
  if (look.stitch || look.zip) {
    layers.push(
      // The editor's two LinearGradients: (0,0)->(0.6,0.8) and (0.4,0.2)->(1,1), both along the
      // same 143deg diagonal; the second starts 35% of the way in.
      h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: 0, width: w, height: hgt, borderRadius: radius, background: 'linear-gradient(143deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0) 100%)' } }),
      h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: 0, width: w, height: hgt, borderRadius: radius, background: `linear-gradient(143deg, rgba(0,0,0,0) 35%, ${look.dark ? 'rgba(0,0,0,0.26)' : 'rgba(0,0,0,0.035)'} 100%)` } }),
    );
  }
  const c = band / 2;
  if (look.stitch || look.zip) layers.push(...weaveV2(w, hgt, look.dark, radius));
  if (look.stitch) {
    // The hems, where seamLines says the sheet is sealed. Top, bottom and outer sit at the band's
    // centre and step aside for a zip; the spine-side seam hugs the inside card column and is
    // drawn zip or no zip, as BinderGrid's PageDressing does.
    const lines = seamLines(look.rows, look.cols, look.edge);
    const spineEdge = look.edge === 'left' ? 'right' : 'left';
    if (!look.zip) {
      if (lines.h.includes(0)) layers.push(...seamV2(false, c, c, w - c * 2, look));
      if (lines.h.includes(look.rows)) layers.push(...seamV2(false, hgt - c, c, w - c * 2, look));
      if (spineEdge !== 'left' && lines.v.includes(0)) layers.push(...seamV2(true, c, c, hgt - c * 2, look));
      if (spineEdge !== 'right' && lines.v.includes(look.cols)) layers.push(...seamV2(true, w - c, c, hgt - c * 2, look));
    }
    const hug = band - 3 * S;
    if (lines.v.includes(spineEdge === 'left' ? 0 : look.cols)) layers.push(...seamV2(true, spineEdge === 'left' ? hug : w - hug, band, hgt - band * 2, look));
  }
  if (look.zip) {
    // A quarter thinner than the editor's coil (owner, 2026-09-15): at share size the 8px tape
    // was the loudest line on the page. Six wide, teeth three across.
    const TAPE = 6 * S;
    const PITCH = 3 * S;
    const ACROSS = 3 * S;
    const zc = look.zipPalette;
    const outer = look.edge === 'left' ? 'left' : 'right';
    // The cover band: a ring of heavier, darker fabric with a fine edge where it meets the sheet.
    layers.push(
      h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: 0, width: w, height: hgt, borderRadius: radius, borderWidth: band - 2 * S, borderStyle: 'solid', borderColor: look.dark ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.08)' } }),
      h('div', { style: { display: 'flex', position: 'absolute', left: band - 3 * S, top: band - 3 * S, width: w - (band - 3 * S) * 2, height: hgt - (band - 3 * S) * 2, borderRadius: 4 * S, borderWidth: S, borderStyle: 'solid', borderColor: look.dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)' } }),
    );
    // THE COIL, TOOTH BY TOOTH, as PageDressing draws it: a dark tape, and teeth 3px apart in two
    // rows that meet at the tape's centreline, staggered by 2px, with a wavy track drifting the
    // whole coil on a slow sine. Each tooth is 2x4 with a lit top edge (turned for the vertical run).
    // Drawn as TWO REPEATING GRADIENTS per tape rather than a div per tooth: the editor's coil
    // is ~140 teeth a side at this scale, and 840 nodes on a spread pushed the raster past the
    // function's 60 seconds (a 504 is no preview at all). Each gradient is one row of teeth at
    // twice the pitch; the second is shifted by one pitch and sits 2px the other side of the
    // centreline, which is exactly the editor's stagger. A tooth is 2px of #5e5e67 with a 1px
    // lit edge, a shade quieter than the editor's coil: at share size the pale one shouted
    // (owner, 2026-09-15), then dark tape. The wavy drift is the one thing a gradient cannot do; a wavy
    // track shows as a straight coil here.
    const runW = w - (c - TAPE / 2) * 2;
    const runH = hgt - (c - TAPE / 2) * 2;
    const period = 2 * PITCH;
    const toothW = 2 * S;
    const row = (vertical, shift, side) =>
      h('div', {
        style: {
          display: 'flex',
          position: 'absolute',
          ...(vertical
            ? { top: 4 * S, bottom: 0, width: ACROSS, left: TAPE / 2 - ACROSS / 2 + side * 1.5 * S }
            : { left: 4 * S, right: 0, height: ACROSS, top: TAPE / 2 - ACROSS / 2 + side * 1.5 * S }),
          backgroundImage: vertical
            ? `repeating-linear-gradient(180deg, transparent 0px, transparent ${shift}px, ${zc.lit} ${shift}px, ${zc.lit} ${shift + S}px, ${zc.tooth} ${shift + S}px, ${zc.tooth} ${shift + toothW}px, transparent ${shift + toothW}px, transparent ${period}px)`
            : `repeating-linear-gradient(90deg, transparent 0px, transparent ${shift}px, ${zc.lit} ${shift}px, ${zc.lit} ${shift + S}px, ${zc.tooth} ${shift + S}px, ${zc.tooth} ${shift + toothW}px, transparent ${shift + toothW}px, transparent ${period}px)`,
        },
      });
    const tape = (style, vertical) =>
      h(
        'div',
        {
          style: { display: 'flex', position: 'absolute', borderRadius: 3 * S, backgroundColor: zc.tape, overflow: 'hidden', ...style },
        },
        [row(vertical, 0, -1), row(vertical, PITCH, 1)],
      );
    layers.push(
      tape({ top: c - TAPE / 2, left: c - TAPE / 2, width: runW, height: TAPE }, false),
      tape({ top: hgt - c - TAPE / 2, left: c - TAPE / 2, width: runW, height: TAPE }, false),
      tape({ top: c - TAPE / 2, [outer]: c - TAPE / 2, width: TAPE, height: runH }, true),
    );
    // The slider at the bottom outer corner, and the pull hanging from it past the page's edge:
    // the pull is a child of the slider, at the editor's offsets (top 8, out 9, 34 degrees).
    // ONE PULL PER BINDER (owner, 2026-09-15): a spread draws it on the right leaf only.
    if (!look.noPull) layers.push(
      h(
        'div',
        {
          style: {
            display: 'flex',
            position: 'absolute',
            bottom: c - 5 * S,
            [outer]: c - 5 * S,
            width: 10 * S,
            height: 12 * S,
            borderRadius: 2 * S,
            backgroundColor: zc.slider,
            borderWidth: S,
            borderStyle: 'solid',
            borderColor: zc.sliderEdge,
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              position: 'absolute',
              top: 8 * S,
              [outer]: -9 * S,
              width: 9 * S,
              height: 22 * S,
              borderRadius: 4 * S,
              backgroundColor: look.zip.pull,
              borderWidth: S,
              borderStyle: 'solid',
              borderColor: 'rgba(0,0,0,0.35)',
              alignItems: 'center',
              justifyContent: 'flex-end',
              paddingBottom: 3 * S,
              transform: `rotate(${outer === 'right' ? -34 : 34}deg)`,
            },
          },
          // The pull's hole.
          h('div', { style: { display: 'flex', width: 4 * S, height: 4 * S, borderRadius: 2 * S, backgroundColor: 'rgba(0,0,0,0.35)' } }),
        ),
      ),
    );
  }
  return h(
    'div',
    {
      style: {
        display: 'flex',
        position: 'relative',
        width: w,
        height: hgt,
        borderRadius: radius,
        backgroundColor: look.mat,
        boxShadow: `0 ${26 * S}px ${70 * S}px rgba(60,50,35,0.30)`,
      },
    },
    [...layers, h('div', { style: { display: 'flex', position: 'absolute', left: band, top: band, width: gridW, height: gridH } }, grid)],
  );
}

/** The binder's spine between two facing pages, v2: the page's cloth, cross-stitched or ribbed. */
function spineV2(height, look) {
  // The editor's book: a 16px gap between the leaves (BinderPages bookGap), the band ending one
  // page margin in from each end (PAGE_PAD), X's every 12px or ribs every 6px.
  // NARROWER AND QUIETER THAN THE EDITOR'S (owner, 2026-09-15): at share size a 16px band of
  // bright X's between two dark pages pulled the eye off the cards. Ten wide, thread at a
  // quarter strength, as the editor's.
  const inset = PAGE_PAD;
  const width = 10 * S;
  const unit = (look.spine === 'cross' ? 12 : 6) * S;
  const bandH = height - inset * 2;
  const n = Math.max(0, Math.floor((bandH - 8 * S) / unit));
  const ink = threadInk(look.mat, { opacity: 0.14 });
  const rib = look.dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)';
  const marks = [];
  if (look.spine === 'cross') {
    // TWO DIAGONAL GRADIENTS, not ninety rotated divs: a rotated element is the slowest thing
    // Satori draws, and the X's cost a spread five seconds on their own. Two 2px threads at 45 and
    // -45 degrees, one every `unit` down the band, cross exactly where the editor's do.
    const pitch = unit / Math.SQRT2;
    for (const deg of [45, -45]) {
      marks.push(
        h('div', {
          style: {
            display: 'flex',
            position: 'absolute',
            left: 0,
            top: 0,
            width,
            height: bandH,
            backgroundImage: `repeating-linear-gradient(${deg}deg, ${ink} 0px, ${ink} ${2 * S}px, transparent ${2 * S}px, transparent ${pitch}px)`,
          },
        }),
      );
    }
  } else {
    for (let i = 0; i < n; i++) {
      const top = 4 * S + i * unit;
      marks.push(h('div', { style: { display: 'flex', position: 'absolute', left: 3 * S, top: top + 2 * S, width: width - 6 * S, height: 2 * S, borderRadius: S, backgroundColor: rib } }));
    }
  }
  return h(
    'div',
    { style: { display: 'flex', position: 'relative', width, height } },
    h('div', { style: { display: 'flex', position: 'absolute', left: 0, top: inset, width, height: bandH, borderRadius: 3 * S, backgroundColor: look.mat, overflow: 'hidden' } }, [...weaveV2(width, bandH, look.dark, 3 * S), ...marks]),
  );
}

/** The ringed binder spine between two facing pages. */
function spine(height) {
  const rings = [0, 1, 2, 3].map(() =>
    h('div', {
      style: {
        display: 'flex',
        width: 12 * S,
        height: 12 * S,
        borderRadius: 6 * S,
        borderWidth: 2 * S,
        borderStyle: 'solid',
        borderColor: 'rgba(120,116,108,0.40)',
      },
    }),
  );
  return h(
    'div',
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-around',
        width: 26 * S,
        height,
        paddingTop: 10 * S,
        paddingBottom: 10 * S,
      },
    },
    rings,
  );
}

// Brand colours as the shipped og.png draws them (scripts/brand-assets.mjs) rather than as the
// app's `Palette.accent` (#2F6FED) — this image belongs to the same family of cream share cards.
const BRAND_ACCENT = '#3B82F6';
const BRAND_POCKET = '#cfc7b7'; // a shade darker than og.png's mark, which is drawn far larger
const MARK = 26 * S; // the mark's edge
/** The brand strip under a spread: the lockup, centred, and nothing else. */
const BRAND_STRIP = 40 * S;

/**
 * The michi-maker mark: a 3×3 pocket grid with one piece of art spanning two pockets — the
 * signature michi move, drawn as geometry, so the stamp costs no image fetch and can't fail the
 * way a fetched logo could.
 *
 * A THIRD copy of a shape that already lives in src/components/brand/LogoMark.tsx (Views) and
 * scripts/brand-assets.mjs (HTML/CSS); Satori shares a runtime with neither. Same proportions —
 * gap = size/12, radius = 24% of a cell — so keep all three in step if the mark changes.
 * Absolutely positioned rather than nested flex rows for the same reason `pageGrid` is: it's the
 * layout model Satori is reliable at, and the spanning tile falls out of it for free.
 */
function logoMark(size, pocket) {
  const gap = Math.max(1, Math.round(size / 12));
  const cell = (size - gap * 2) / 3;
  const radius = Math.max(1, cell * 0.24);
  const stepPx = cell + gap;
  const tile = (left, top, w, color) =>
    h('div', {
      style: {
        display: 'flex',
        position: 'absolute',
        left,
        top,
        width: w,
        height: cell,
        borderRadius: radius,
        backgroundColor: color,
      },
    });
  const tiles = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (r === 1 && c < 2) continue; // the two pockets the spanning art covers
      tiles.push(tile(c * stepPx, r * stepPx, cell, pocket || BRAND_POCKET));
    }
  }
  tiles.push(tile(0, stepPx, cell * 2 + gap, BRAND_ACCENT));
  return h(
    'div',
    { style: { display: 'flex', position: 'relative', width: size, height: size } },
    tiles,
  );
}

/** Mark + wordmark, so the image still says where it came from once it's out of the app. */
const brand = (ink) =>
  h('div', { style: { display: 'flex', alignItems: 'center' } }, [
    logoMark(MARK, ink ? ink.pocket : undefined),
    h(
      'div',
      {
        style: {
          display: 'flex',
          marginLeft: 10 * S,
          fontSize: 16 * S,
          color: ink ? ink.ink : 'rgba(70,58,42,0.80)',
          ...(ink && ink.halo ? { textShadow: ink.halo } : {}),
        },
      },
      'michi-maker.com',
    ),
  ]);

/**
 * Content over a brand strip: the lockup centred at the foot of the frame and nothing beside it.
 * The disclaimer that used to share the strip (r6 to r11) is gone at the owner's request, and the
 * height it took went to the pages.
 */
const frame = (inner, backdrop, style) => {
  // The same blurred collage the single page sits on (r12, owner's ask): the cream either side
  // of a height-bound spread reads as the binder's own colours instead of empty margin. The
  // stamp's ink is measured against what is behind it, as on the single page.
  //
  // THE CLEAN STYLE (owner, 2026-10-25): the picture as it is, with no cream scrim over it. The
  // ink is measured against the bare picture, so the halo does the work the scrim used to.
  const clean = style === 'clean';
  const ink = backdrop ? chromeInk(backdrop.bottom, clean ? 0 : SCRIM) : null;
  const layers = [];
  if (backdrop) {
    layers.push(
      h('img', {
        src: backdrop.uri,
        width: W,
        height: H,
        style: { display: 'flex', position: 'absolute', left: 0, top: 0, objectFit: 'cover' },
      }),
    );
    if (!clean) layers.push(
      h('div', {
        style: {
          display: 'flex',
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          backgroundColor: `rgba(250,246,239,${SCRIM})`,
        },
      }),
    );
  }
  layers.push(
    h(
      'div',
      {
        style: {
          display: 'flex',
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          flexDirection: 'column',
        },
      },
      [
        h(
          'div',
          { style: { display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center' } },
          inner,
        ),
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: BRAND_STRIP,
            },
          },
          brand(ink),
        ),
      ],
    ),
  );
  return h(
    'div',
    {
      style: {
        width: W,
        height: H,
        display: 'flex',
        position: 'relative',
        background: 'linear-gradient(135deg, #FAF6EF 0%, #EFE7D9 100%)',
      },
    },
    layers,
  );
};

/**
 * The page's cream card. `edge` draws a hairline around it, which the banded single-page frame
 * needs and the spread does not: there the mat sits on open cream and its shadow is enough, but
 * over the bands it is cream on cream, so the part of the page that overhangs the header and
 * footer simply disappears. The line is what makes the overhang read as an overhang.
 */
const mat = (children, tilt, edge) =>
  h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        padding: 18 * S,
        borderRadius: 24 * S,
        backgroundColor: '#fbfaf7',
        ...(edge
          ? { borderWidth: MAT_EDGE, borderStyle: 'solid', borderColor: '#000000' }
          : {}),
        boxShadow: `0 ${26 * S}px ${70 * S}px rgba(60,50,35,0.30)`,
        transform: `rotate(${tilt}deg)`,
      },
    },
    children,
  );

/**
 * A small, heavily blurred JPEG of one card, as a data URI, to sit behind a single page.
 *
 * Blurred at LOW resolution ON PURPOSE: enlarging an already-blurred 560px image is
 * indistinguishable from blurring the full-size one and costs a fraction of the time. The result
 * is a few KB, so it inlines without meaningfully changing the response size.
 *
 * Returns null on any failure — a missing backdrop just means the plain cream frame, never a
 * failed render.
 */
async function blurBackdrop(src, shape = { w: 560, h: 470 }, opts) {
  if (!src) return null;
  try {
    const bytes = src.startsWith('data:')
      ? Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')
      : Buffer.from(await (await fetch(src)).arrayBuffer());
    // `shape` matches the canvas the blur will cover (single 1800x1512 by default; the spread
    // passes its own), so the strips sampled below map to the same fraction of that canvas.
    //
    // A CHOSEN BACKDROP (opts.sharp, 2026-09-15) is the owner's own picture and is drawn as it is:
    // no blur, at a size the canvas can show, so the wave or the sky they picked stays a wave or
    // a sky. The strips are still measured, so the chrome's ink still answers to what is behind it.
    const sharpen = opts && opts.sharp;
    // THE CLEAN STYLE (owner, 2026-10-25) draws the picture at the canvas's own size, so a poster
    // at 4x is not an upscaled 1680px copy, and leaves its colours alone.
    const size = opts && opts.size;
    let pipe = sharp(bytes).resize(size ? size.w : sharpen ? shape.w * 3 : shape.w, size ? size.h : sharpen ? shape.h * 3 : shape.h, { fit: 'cover' });
    if (!sharpen) pipe = pipe.blur(22).modulate({ brightness: 1.06, saturation: 1.15 });
    const out = await pipe.jpeg({ quality: size ? 86 : sharpen ? 80 : 62 }).toBuffer();
    if (sharpen) {
      // The strips are read from a small copy at the measuring shape.
      const small = await sharp(out).resize(shape.w, shape.h, { fit: 'cover' }).jpeg({ quality: 60 }).toBuffer();
      const stripH = Math.round(shape.h * 0.21);
      const strip = async (top, height) => {
        const st = await sharp(small).extract({ left: 0, top, width: shape.w, height }).stats();
        return st.channels.slice(0, 3).map((c) => c.mean);
      };
      return { uri: `data:image/jpeg;base64,${out.toString('base64')}`, top: await strip(0, stripH), bottom: await strip(shape.h - stripH, stripH) };
    }
    // Mean colour of the top and bottom strips, so the chrome can be coloured against what is
    // actually behind it. The blurred image and the canvas share an aspect ratio to within 0.1%
    // (560/470 vs 1800/1512) and it is drawn objectFit:cover, so a strip here maps to the same
    // fraction of the canvas. Approximate by design: the blur has no detail for a finer sample to
    // find, and chromeInk only needs the ground it is judging against.
    const stripH = Math.round(shape.h * 0.21);
    const strip = async (top, height) => {
      const st = await sharp(out).extract({ left: 0, top, width: shape.w, height }).stats();
      return st.channels.slice(0, 3).map((c) => c.mean);
    };
    return {
      uri: `data:image/jpeg;base64,${out.toString('base64')}`,
      top: await strip(0, stripH),
      bottom: await strip(shape.h - stripH, stripH),
    };
  } catch {
    return null;
  }
}

/** Whatever this page can offer as backdrop art: a card image, else a custom artwork. */
function backdropSource(page, manifest, art) {
  const slots = page.binder_slots || [];
  const card = slots.find((s) => s.card_id && manifestUrl(manifest, s.card_id, 'image'));
  if (card) return manifestUrl(manifest, card.card_id, 'image');
  for (const s of slots) {
    const key = artUrl(s.image_url);
    const inlined = key && art ? art.get(key) : null;
    if (inlined) return inlined;
  }
  return null;
}


/**
 * The single-page frame's chrome, settled 2026-08-27 after rendering five variants through this
 * same path (scripts/og-preview.mjs).
 *
 * THE PROBLEM. The mark is a 3x3 grid of pale cream pockets and the backdrop is an enlargement of
 * whatever art the page holds, so over a light busy blur the mark's nine tiles and the caption
 * beneath it all but vanish. At Discord's ~550px that chrome is the one part of the image that has
 * to survive being seen.
 *
 * WHAT WAS REJECTED, and why it is worth recording. Opaque bands behind the header and footer fix
 * the contrast completely, and so does deepening the scrim until any ink reads. Both work by
 * covering the blurred collage, which is the thing this frame exists to show (owner call: do not
 * sacrifice a good blurred background collage). So the scrim stays where it is and the CHROME
 * adapts instead.
 *
 * HOW THE GUARANTEE WORKS. We render the blur ourselves, so we can measure the strip each piece of
 * chrome sits on and pick whichever ink, near-black or near-white, scores higher against it. Two
 * inks at opposite ends of the range mean the worst case is a mid-grey ground, where the better of
 * the two still clears about 3:1; where the winner lands under MIN_CONTRAST a halo in the opposing
 * colour separates the glyphs from the art without hiding any of it.
 */
const CREAM = [250, 246, 239];
const INK_DARK = [38, 30, 20];
const INK_LIGHT = [253, 252, 249];
/** WCAG AA for large text. Below this the lockup stops being legible at the size it is displayed. */
const MIN_CONTRAST = 4.5;
const MAT_EDGE = Math.round(2 * S);
/** Opaque enough to be a ground of its own; the 6% of art left showing keeps it from reading flat. */
const BAND_FILL_ALPHA = 0.94;
const BAND_FILL = `rgba(250,246,239,${BAND_FILL_ALPHA})`;

/**
 * Which of the two treatments a render gets: the blurred collage edge to edge, or opaque cream
 * bands behind the header and footer. Owner call 2026-08-27, having liked both: flip a coin, every
 * time the image is rendered, which in practice means every time a share preview is warmed.
 *
 * A FRESH FLIP PER RENDER, not a stable assignment per binder. That is the ask, and the reasoning
 * is that this is shaped like an A/B test without being one: nothing is being measured, so there is
 * no arm to keep anyone in and no result to protect.
 *
 * The consequence, said once here so nobody rediscovers it as a bug: the image is cached per URL,
 * so a binder wears whichever face it drew until that cache entry is replaced, and a later re-warm
 * can hand an already-shared link the other one. A link's look is therefore not a promise. Both
 * faces are held to the same contrast guarantee (see chromeInk), so whichever one it lands on is
 * legible; only the styling is left to chance.
 */
const flipChrome = () => (Math.random() < 0.5 ? 'collage' : 'bands');

/** WCAG relative luminance. */
function relLum(rgb) {
  const f = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}
const contrastRatio = (a, b) => {
  const pair = [relLum(a), relLum(b)].sort((x, y) => y - x);
  return (pair[0] + 0.05) / (pair[1] + 0.05);
};
const blend = (over, under, alpha) => under.map((c, i) => Math.round(over[i] * alpha + c * (1 - alpha)));

/**
 * Ink for a piece of chrome sitting on `bg`, the mean colour of the blurred strip behind it, seen
 * through the frame's cream scrim.
 *
 * Never touches the backdrop. Returns the better of the two inks, a pocket colour for the mark a
 * step softer than the ink (so the grid reads as a mark rather than nine solid blocks), and a halo
 * that is null whenever the ink already clears MIN_CONTRAST on its own.
 */
function chromeInk(bg, scrim) {
  const ground = blend(CREAM, bg, scrim);
  const dark = contrastRatio(INK_DARK, ground);
  const light = contrastRatio(INK_LIGHT, ground);
  const useDark = dark >= light;
  const ratio = Math.max(dark, light);
  const halo = useDark ? INK_LIGHT : INK_DARK;
  return {
    ink: 'rgb(' + (useDark ? INK_DARK : INK_LIGHT).join(',') + ')',
    pocket: useDark ? '#6f6656' : '#efe9dd',
    // Alpha rises with the shortfall, so a near miss gets a whisper and a mid-grey ground gets a
    // real edge. Only ever drawn when the ink needs the help.
    halo:
      ratio >= MIN_CONTRAST
        ? null
        : '0 0 ' + Math.round(6 * S) + 'px rgba(' + halo.join(',') + ',' +
          Math.min(0.95, 0.45 + (MIN_CONTRAST - ratio) * 0.3).toFixed(2) + ')',
    ratio,
  };
}

/**
 * One page on the narrow canvas, over a blurred enlargement of its own art.
 *
 * The brand lockup is centred in the band ABOVE the page, and that band's height is DERIVED from
 * the mat rather than set as a padding — so the lockup stays optically centred between the top
 * edge and the top of the page whatever shape the page turns out to be (a 2-row page and a 4-row
 * page do not share a magic number).
 */
const SCRIM = 0.34;

function singleFrame(page, manifest, art, backdrop, chrome, look, style) {
  const bands = chrome === 'bands';
  // THE CLEAN STYLE (owner, 2026-10-25): no scrim over the picture, and the lockup centred in a
  // strip under the page instead of tucked in the corner. The page gives up the strip's height.
  const clean = style === 'clean';
  // The strip is just tall enough for the lockup, and the clean page keeps a slimmer margin, so
  // the page is as large as it can be (owner, 2026-10-25: 'could be a bit bigger').
  const STRIP = clean ? 28 * S : 0;
  // The SAME measurement serves both faces; only the ground differs. Under bands the chrome sits
  // on 94% cream, so this reliably returns the dark ink at about 11:1 — which is the point: the
  // band face is not exempt from the guarantee, it simply always passes it.
  const groundScrim = bands ? BAND_FILL_ALPHA : clean ? 0 : SCRIM;
  // With no backdrop the frame is flat cream, where the dark ink already reads at about 12:1, so
  // the fallback needs no measurement.
  const flat = { ink: 'rgb(38,30,20)', pocket: BRAND_POCKET, halo: null };
  const cols = page.cols || 3;
  const rows = page.rows || 3;

  // ── THE PAGE TAKES THE FRAME (owner, 2026-09-15) ────────────────────────────────────────
  //
  // The lockup used to sit in a band above the page and the page took what was left. Now the
  // page stands the full height of the frame less a small margin, centred, and the lockup is a
  // small stamp in the bottom-right corner, over the backdrop (and over a small pill on the band
  // face). Level, not tilted: see the note on `rotate` in compose().
  const MARGIN = clean ? 2 * S : 14 * S;
  // Clean: the room the page leaves above and below the page-and-lockup column, which is centred.
  const TOP = clean ? 10 * S : MARGIN;
  // The mat's own padding and hairline, both sides of each, are not available to the cards.
  const matChrome = 36 * S + 2 * MAT_EDGE;
  const { cw, ch } = cardSize(cols, rows, SINGLE_W - matChrome - MARGIN * 2, SINGLE_H - STRIP - matChrome - TOP - MARGIN);
  const GAP = gapOf(cw);
  const matW = cols * cw + (cols - 1) * GAP + matChrome;
  const matH = rows * ch + (rows - 1) * GAP + matChrome;
  const stampInk = backdrop ? chromeInk(backdrop.bottom, groundScrim) : flat;
  const layers = [];
  if (backdrop) {
    layers.push(
      h('img', {
        src: backdrop.uri,
        width: SINGLE_W,
        height: SINGLE_H,
        style: { display: 'flex', position: 'absolute', left: 0, top: 0, objectFit: 'cover' },
      }),
    );
    // Scrim: the text has to stay readable over whatever art happens to land behind it. The clean
    // style leaves the picture alone and lets the stamp's halo carry the contrast.
    if (!clean) layers.push(
      h('div', {
        style: {
          display: 'flex',
          position: 'absolute',
          left: 0,
          top: 0,
          width: SINGLE_W,
          height: SINGLE_H,
          backgroundColor: `rgba(250,246,239,${SCRIM})`,
        },
      }),
    );
  }
  // The stamp: mark and wordmark, small, bottom right. On the band face a pill sits under it so
  // the ink keeps its contrast whatever the backdrop's corner holds. In the clean style it is
  // larger, centred, and FOLLOWS THE PAGE: it sits in the same column, a few px under the mat, so
  // it hugs the page however tall the page turns out (the sized box used to leave a gap).
  const markPx = clean ? 20 * S : 16 * S;
  const wordPx = clean ? 13 * S : 11 * S;
  const stamp = h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        ...(clean
          ? { marginTop: 3 * S, height: markPx + 4 * S, justifyContent: 'center' }
          : { position: 'absolute', right: 14 * S, bottom: 10 * S, paddingTop: 5 * S, paddingBottom: 5 * S, paddingLeft: 9 * S, paddingRight: 10 * S, borderRadius: 14 * S }),
        ...(bands && !clean ? { backgroundColor: BAND_FILL } : {}),
      },
    },
    [
      logoMark(markPx, stampInk.pocket),
      h(
        'div',
        {
          style: {
            display: 'flex',
            marginLeft: (clean ? 10 : 7) * S,
            fontSize: wordPx,
            color: stampInk.ink,
            ...(stampInk.halo ? { textShadow: stampInk.halo } : {}),
          },
        },
        'michi-maker.com',
      ),
    ],
  );
  const pageNode = look
    ? pageMat(pageGrid(page, cw, ch, manifest, art, look), look, cols * cw + (cols - 1) * GAP, rows * ch + (rows - 1) * GAP)
    : mat(pageGrid(page, cw, ch, manifest, art), 0, true);
  layers.push(
    h(
      'div',
      {
        style: {
          display: 'flex',
          position: 'absolute',
          left: 0,
          top: 0,
          width: SINGLE_W,
          height: SINGLE_H,
          // Clean: a column, the page then the stamp under it, centred between the top and
          // bottom edges (owner, 2026-10-26).
          ...(clean
            ? { flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }
            : { alignItems: 'center', justifyContent: 'center' }),
        },
      },
      clean
        ? [h('div', { style: { display: 'flex', width: matW } }, pageNode), stamp]
        : h('div', { style: { display: 'flex', width: matW, height: matH } }, pageNode),
    ),
  );
  if (!clean) layers.push(stamp);
  return h(
    'div',
    {
      style: {
        display: 'flex',
        position: 'relative',
        width: SINGLE_W,
        height: SINGLE_H,
        background: 'linear-gradient(135deg, #FAF6EF 0%, #EFE7D9 100%)',
      },
    },
    layers,
  );
}

function compose(pages, manifest, art, backdrop, looks, style) {
  if (pages.length >= 2) {
    // Open spread: shared card size so both pages align; sized to a half-frame box.
    const cols = Math.max(pages[0].cols || 3, pages[1].cols || 3);
    const rows = Math.max(pages[0].rows || 3, pages[1].rows || 3);
    // Height: the frame less the brand strip, the mat's padding and a small margin above and
    // below. Width: half the canvas less the spine and the mat's padding. Whichever binds wins,
    // so a 3x3 spread is as tall as the frame allows and a 3x4 spread as wide.
    const { cw, ch } = cardSize(cols, rows, (W - 36 * S - 60 * S) / 2, H - BRAND_STRIP - 36 * S - 20 * S);
    const GAP = gapOf(cw);
    const spineH = rows * ch + (rows - 1) * GAP;
    if (looks) {
      // v2: two mats, each its own page, and the binder's spine (or v1's rings) between them.
      const gw = cols * cw + (cols - 1) * GAP;
      const ridge = looks[0].spine ? spineV2(spineH + PAGE_PAD * 2, looks[0]) : spine(spineH);
      return frame(
        h(
          'div',
          // LEVEL (owner, 2026-09-15). Satori applies a rotate here to the card images inside
          // their clipped pockets and not to the mats, so every card came out turned a degree
          // and cropped against a level pocket. The book lies flat instead.
          { style: { display: 'flex', alignItems: 'center' } },
          [
            pageMat(pageGrid(pages[0], cw, ch, manifest, art, looks[0]), looks[0], gw, spineH),
            ridge,
            pageMat(pageGrid(pages[1], cw, ch, manifest, art, looks[1]), looks[1], gw, spineH),
          ],
        ),
        backdrop,
        style,
      );
    }
    return frame(
      mat(
        [
          pageGrid(pages[0], cw, ch, manifest, art),
          spine(spineH),
          pageGrid(pages[1], cw, ch, manifest, art),
        ],
        -1,
        Boolean(backdrop),
      ),
      backdrop,
      style,
    );
  }
  const page = pages[0];
  const { cw, ch } = cardSize(page.cols || 3, page.rows || 3, 760 * S, H - BRAND_STRIP - 36 * S - 20 * S);
  if (looks) {
    const GAP = gapOf(cw);
    const gw = (page.cols || 3) * cw + ((page.cols || 3) - 1) * GAP;
    const gh = (page.rows || 3) * ch + ((page.rows || 3) - 1) * GAP;
    return frame(h('div', { style: { display: 'flex' } }, pageMat(pageGrid(page, cw, ch, manifest, art, looks[0]), looks[0], gw, gh)), backdrop, style);
  }
  return frame(mat(pageGrid(page, cw, ch, manifest, art), -1.5, Boolean(backdrop)), backdrop, style);
}

/**
 * Rasterise, then re-encode. If sharp ever fails, the PNG still ships — big beats nothing.
 *
 * `single` comes from the URL, not from counting pages here: whoever wrote the meta tags already
 * committed to a width and a height, and the render must match what was declared. So when the
 * narrow canvas is asked for, only the first page is drawn even if `pickPages` found two.
 */
async function render(pages, manifest, art, single, chrome, opts) {
  // @vercel/og is ESM-only and this file is CJS; the import is cached after the first invocation.
  const { ImageResponse } = await import('@vercel/og');
  // v2 (opts.look): the binder's look, resolved per page. The outer edge is the page's side of the
  // book: on a spread the first page is the left leaf; a single page goes by its position.
  const binder = opts && opts.binder;
  const looks =
    opts && opts.look && binder
      ? pages.map((p, i) => pageLook(p, binder, art, pages.length >= 2 ? (i === 0 ? 'left' : 'right') : (p.position || 0) % 2 === 1 ? 'left' : 'right'))
      : null;
  if (looks && looks.length >= 2) looks[0].noPull = true;
  // THE OWNER'S OWN BACKDROP (2026-09-15) replaces the blurred page art when it loaded, as itself.
  const chosen = binder && isImageRef(binder.share_backdrop) && art ? art.get(binder.share_backdrop) || null : null;
  // THE STYLE (owner, 2026-10-25): 'soft' is the original (a cream scrim over the picture, the
  // stamp in the corner of a single page); 'clean' leaves the picture alone, drawn at the canvas's
  // own size, and centres the lockup under the page.
  const style = opts && opts.style === 'clean' ? 'clean' : 'soft';
  const cleanSize = style === 'clean' ? (single ? { w: SINGLE_W, h: SINGLE_H } : { w: W, h: H }) : undefined;
  const node = single
    ? singleFrame(
        pages[0],
        manifest,
        art,
        chosen ? await blurBackdrop(chosen, undefined, { sharp: true, size: cleanSize }) : await blurBackdrop(backdropSource(pages[0], manifest, art)),
        // A chosen picture is the point of the image, so it is never hidden behind the bands.
        chosen ? 'collage' : chrome || flipChrome(),
        looks ? looks[0] : null,
        style,
      )
    : compose(
        pages,
        manifest,
        art,
        // The spread's blur, at the spread's own aspect. Whichever page has art supplies it.
        chosen
          ? await blurBackdrop(chosen, { w: 800, h: Math.round((800 * H) / W) }, { sharp: true, size: cleanSize })
          : await blurBackdrop(
              backdropSource(pages[0], manifest, art) ||
                (pages[1] ? backdropSource(pages[1], manifest, art) : null),
              { w: 800, h: Math.round((800 * H) / W) },
            ),
        looks,
        style,
      );
  const png = Buffer.from(
    await new ImageResponse(node, {
      width: single ? SINGLE_W : W,
      height: single ? SINGLE_H : H,
      fonts: matFonts(),
    }).arrayBuffer(),
  );
  try {
    // A LIGHT SHARPEN before the JPEG. The rasteriser shrinks each full-size card into its pocket
    // with a plain filter, which leaves the card text and art edges a touch soft; an unsharp mask
    // at this radius brings them back without haloing the blurred backdrop. Rendering larger and
    // downscaling was tried first and is not an option here: time grows faster than the pixels
    // (see the note on S above), and a scraper that times out shows nothing.
    let img = sharp(png);
    if (SHARPEN > 0) img = img.sharpen({ sigma: SHARPEN, m1: 0.8, m2: 0.5 });
    return { body: await img.jpeg(JPEG).toBuffer(), type: 'image/jpeg' };
  } catch {
    return { body: png, type: 'image/png' };
  }
}

module.exports = async (req, res) => {
  const id = String((req.query && req.query.id) || '').trim();
  // The shape the meta tags committed to. Only the two known canvases are honoured, so a hand-typed
  // width can't make this render something no og:image:width ever declared.
  const single = String((req.query && req.query.w) || '') === String(SINGLE_W);
  // v2 (an experiment, 2026-09-15): draw the binder's look. Opt-in by URL while it is judged.
  const look = String((req.query && req.query.v) || '') === '2';
  let cover = `${SITE}/og.png`;
  try {
    if (id) {
      const [binder, pokemon] = await Promise.all([fetchBinder(id), fetchManifest()]);
      const manifest = await completeManifest(pokemon, binder);
      if (binder) {
        cover = manifestUrl(manifest, binder.cover_card_id, 'image') || cover;
        const pages = pickPages(binder);
        // THE ART VIEW AT THREE LEVELS (2026-10-27, artView.ts resolveArtView): the binder's
        // page_style.artView under every page, a page's own art_view over it, 'card' meaning the
        // full card. Resolved onto each page here so the frames read one value a page; a pocket's
        // own art_view is read where the pocket is drawn (pageGrid).
        attachStyles(pages, binder);
        const [art] = await Promise.all([loadArt(pages, look ? binder : null), loadFacts(pages)]);
        if (look) await sampleTones(pages, manifest);
        // Only compose when at least one pocket actually resolves to an image — otherwise
        // an all-blank page is worse than the cover fallback.
        const anyImage = pages.some((page) =>
          (page.binder_slots || []).some((s) => slotArt(s, manifest, art)),
        );
        if (pages.length && anyImage) {
          const { body, type } = await render(pages, manifest, art, single, undefined, { look, binder });
          res.setHeader('content-type', type);
          res.setHeader('cache-control', CACHE_RENDERED);
          return res.end(body);
        }
      }
    }
  } catch {
    // fall through to the cover fallback
  }
  // Serve the fallback as a real 200 image, NOT a 302 redirect: Discord (and some other scrapers)
  // don't follow redirects on og:image, so a redirect reads as "no preview image" — which is what
  // made shares show no image whenever the composer fell back.
  try {
    const r = await fetch(cover);
    if (r.ok) {
      res.setHeader('content-type', r.headers.get('content-type') || 'image/png');
      res.setHeader('cache-control', CACHE);
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
  } catch {
    /* fall through to the redirect as a last resort */
  }
  res.statusCode = 302;
  res.setHeader('location', cover);
  return res.end();
};

// Tooling seam for scripts/og-preview.mjs, which renders a binder's real share image to a file so
// a design change can be judged on the shipping path rather than on a mock, and for the test that
// pins SECONDARY_PREFIXES to src/lib/otherGameKeys.ts. Not reachable from the handler.
/**
 * FULL CARDS (owner, 2026-10-27): the share picture drawn with every pocket as the whole card,
 * whatever art view the binder, its pages or its pockets carry. `?a=cards` on the quick and hires
 * handlers. The link preview the scrapers fetch always follows the binder.
 */
function fullCards(pages) {
  for (const p of pages) {
    p.art_view = null;
    for (const s of p.binder_slots || []) s.art_view = null;
  }
  return pages;
}

module.exports.__tooling = {
  fullCards,
  attachStyles,
  stockText,
  normalizeMat,
  SECONDARY_PREFIXES,
  fetchBinder,
  fetchManifest,
  completeManifest,
  manifestUrl,
  pickPages,
  loadArt,
  loadFacts,
  sampleTones,
  render,
  blurBackdrop,
  backdropSource,
  chromeInk,
  flipChrome,
  SCRIM,
};
