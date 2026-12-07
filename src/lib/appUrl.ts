/**
 * Absolute app URLs for shareable links. On web the origin is the current host;
 * on native it comes from EXPO_PUBLIC_APP_URL (falling back to the production domain),
 * since a native build has no `window.location`.
 */
import { Platform } from 'react-native';

import { flag } from '@/lib/flags';

const FALLBACK_ORIGIN = 'https://michi-maker.com';

export function appOrigin(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return process.env.EXPO_PUBLIC_APP_URL ?? FALLBACK_ORIGIN;
}

/**
 * The public, shareable URL for a binder (the `/binder/[id]` route).
 *
 * `?v=` is the binder's share_key, and it exists for the scrapers rather than for us. Discord,
 * Slack and iMessage cache an unfurl against the URL that was posted, for a day or more, and
 * nothing in the page can shorten that: busting the IMAGE url (see ogImageUrl) does nothing for a
 * scraper that never re-fetches the PAGE. A different v is a URL they have not seen, so the new
 * preview shows immediately instead of after their cache expires.
 *
 * It is a short HASH of the preview's inputs, not a count. All the URL needs is to differ when the
 * preview differs — it is never ordered, compared or parsed — and a running total would instead
 * publish how many times the owner has edited the page (a six-minute-old binder reached ?v=157
 * once page and slot writes started touching the parent row). Same preview → same link; changed
 * preview → new link; and that is the whole contract.
 *
 * Omitting it is safe and resolves identically: nothing in the app reads `v`, so every link shared
 * before this — including ones carrying the old integer — still opens the same binder.
 */
export function binderShareUrl(id: string, shareKey?: string | null, page?: number | null): string {
  const q: string[] = [];
  if (shareKey) q.push(`v=${encodeURIComponent(shareKey)}`);
  // THE PAGE THE PREVIEW IMAGE SHOWS (see data/previewPages). Someone follows a link because of
  // the picture on it, so the binder opens where that picture left off rather than at the front and
  // making them hunt for what they just looked at. Omitted when the preview is page one, which is
  // where it opens anyway.
  if (page && page > 1) q.push(`page=${page}`);
  const base = `${appOrigin()}/binder/${id}`;
  return q.length ? `${base}?${q.join('&')}` : base;
}

/**
 * Ask the server to render this binder's link-preview image and park it in the CDN, so a link
 * posted moments later unfurls with a picture.
 *
 * Composing that image takes seconds (up to eighteen full-size card JPEGs, then a 2880×1512
 * raster) and no link scraper waits that long — it shows no image instead. Warming moves the cost
 * off the scraper and onto us, before the link is anywhere.
 *
 * Call it whenever a share link is about to be handed over, INCLUDING repeatedly for the same
 * binder: the preview URL is keyed on the binder's updated_at, so any edit puts it back on a cold
 * cache and the next call re-arms it rather than wasting a round trip. An already-warm binder
 * costs a CDN hit.
 *
 * Resolves when the image is actually in the CDN, so the share UI can say whether a link posted
 * right now would carry a picture. Nothing should BLOCK on it — the link works immediately either
 * way; a cold preview only means the first scraper to see it may get no image.
 */
/**
 * The share image at poster scale (api/og-image-hires.js): 5136x3024 for a spread, 3600x3024 for a
 * single page, as a download. `updatedAt` keys the CDN cache, so an edit gets a fresh render and a
 * repeat of the same version is instant.
 */
export function binderHiresImageUrl(id: string, updatedAt?: string | null, opts: ShareImageOptions = DEFAULT_SHARE_IMAGE): string {
  const stamp = updatedAt ? Date.parse(updatedAt) || 0 : 0;
  return `${appOrigin()}/api/og-image-hires?id=${encodeURIComponent(id)}&t=${stamp}&v=2${shareImageQuery(opts)}`;
}

/**
 * How the share image is drawn (owner, 2026-10-25). 'soft': a cream wash over the backdrop and
 * the stamp in the corner. 'clean': the backdrop as it is, and the lockup centred under the page.
 * The link preview itself stays soft; this picks the download and the quick look.
 */
export type ShareImageStyle = 'soft' | 'clean';
export const SHARE_IMAGE_STYLES: readonly { id: ShareImageStyle; label: string; blurb: string }[] = [
  { id: 'soft', label: 'Soft', blurb: 'A light wash over the backdrop, the stamp in the corner.' },
  { id: 'clean', label: 'Clean', blurb: 'The backdrop as it is, the logo centred under the page.' },
];

/**
 * Which cards the picture draws (owner, 2026-10-27: the share and full-size hotkeys "need an extra
 * step (clean, soft, with art view, etc)"). 'look' follows the binder's art views (windows,
 * connected art, a page or pocket's own choice); 'cards' draws every pocket as the whole card.
 */
export type ShareArtView = 'look' | 'cards';
export const SHARE_ART_VIEWS: readonly { id: ShareArtView; label: string; blurb: string }[] = [
  // MIC-086 round 6 (?dev=1): the shorter "As in the binder" on the modal shell.
  { id: 'look', label: flag('modal-shell') ? 'As in the binder' : 'As the binder shows them', blurb: 'Art windows and connected art as set on the binder, its pages and pockets.' },
  { id: 'cards', label: 'Full cards', blurb: 'Every pocket as the whole card, art views set aside.' },
];

export interface ShareImageOptions {
  style: ShareImageStyle;
  artView: ShareArtView;
}
export const DEFAULT_SHARE_IMAGE: ShareImageOptions = { style: 'soft', artView: 'look' };

/** The query the quick and hires handlers read: `s=clean`, `a=cards`; nothing for the defaults. */
export function shareImageQuery(opts: ShareImageOptions): string {
  return `${opts.style === 'clean' ? '&s=clean' : ''}${opts.artView === 'cards' ? '&a=cards' : ''}`;
}

/**
 * The share image at a glance (api/og-image-quick.js): the same picture at 1x, drawn in a few
 * seconds, for the Share sheet's preview. `updatedAt` keys it so a change shows on the next look.
 */
export function binderQuickPreviewUrl(id: string, updatedAt?: string | null, opts: ShareImageOptions = DEFAULT_SHARE_IMAGE): string {
  const stamp = updatedAt ? Date.parse(updatedAt) || 0 : 0;
  return `${appOrigin()}/api/og-image-quick?id=${encodeURIComponent(id)}&t=${stamp}&n=${Date.now()}${shareImageQuery(opts)}`;
}

/**
 * Fetch the poster-scale share image and hand it to the browser as a download. Takes half a minute
 * or more the first time (it is rendered on demand); resolves when the file is saved or the tab has
 * it open. On native the URL opens in the system browser instead.
 */
export async function downloadBinderHiresImage(id: string, updatedAt?: string | null, opts: ShareImageOptions = DEFAULT_SHARE_IMAGE): Promise<void> {
  const url = binderHiresImageUrl(id, updatedAt, opts);
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    const { Linking } = await import('react-native');
    await Linking.openURL(url);
    return;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`render failed (${res.status})`);
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `michi-maker-${id.slice(0, 8)}.jpg`;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export async function warmBinderPreview(id: string): Promise<'ready' | 'failed'> {
  if (!id) return 'failed';
  try {
    // keepalive: the request must survive the tab navigating away right after a copy.
    const res = await fetch(`${appOrigin()}/api/og-warm?id=${encodeURIComponent(id)}`, {
      keepalive: true,
    });
    const body = await res.json().catch(() => null);
    return res.ok && body && body.warmed ? 'ready' : 'failed';
  } catch {
    /* offline, or the render timed out — the preview just falls back to rendering on demand */
    return 'failed';
  }
}
