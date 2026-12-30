/**
 * MIC-128 (Brian, 2026-12-30: "i can't ask them what screen it was to settle it. can you please set up more
 * analytical tracking for figuring out why people would have issues there?"): the pure half of the glitch signals.
 * What a JS error, a failed request or a failed import may say in an analytics event, and what it never says.
 *
 * Pure: no react-native, no Supabase, so `node --test` covers it (glitchShape.test.ts). The wiring is
 * glitchTracking.ts.
 *
 * NEVER IN AN EVENT: an email, a token, a card name, a title, a note, a quoted value. Error text is clipped and has
 * quoted strings, emails, long numbers and ids replaced before it is kept, because a database message can quote the
 * row it refused and that row is the person's own text.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** One path segment that is an id. Not global: `.test` on a /g regex keeps state between calls. */
const IS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An error message as an event may carry it: quoted values, emails, ids and long numbers gone, clipped. */
export function scrubMessage(raw: unknown, max = 160): string {
  const text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw ?? '');
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
    .replace(/"[^"]*"/g, '"…"')
    .replace(/'[^']*'/g, "'…'")
    .replace(/\(([^()]*)\)=\(([^()]*)\)/g, '($1)=(…)')
    .replace(UUID, '<id>')
    .replace(/\b(eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, '<token>')
    .replace(/\b\d{6,}\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** The screen, as a route pattern: /binder/<uuid>?edit=1 is /binder/:id. No query, no hash. */
export function scrubRoute(pathname: string): string {
  const path = (pathname || '/').split(/[?#]/)[0];
  return (
    path
      .split('/')
      .map((seg) => (IS_ID.test(seg) || /^\d+$/.test(seg) || seg.length > 40 ? ':id' : seg))
      .join('/')
      .slice(0, 80) || '/'
  );
}

/** Which of our servers a request went to. 'other' requests are not reported. */
export type HostKind = 'app' | 'data' | 'site' | 'other';
export function hostKind(url: string, appHost: string | null, dataHost: string | null, siteHost: string | null): HostKind {
  let host = '';
  try {
    host = new URL(url, siteHost ? `https://${siteHost}` : 'https://localhost').host;
  } catch {
    return 'other';
  }
  if (appHost && host === appHost) return 'app';
  if (dataHost && host === dataHost) return 'data';
  if (siteHost && host === siteHost) return 'site';
  return 'other';
}

/**
 * A request path as an event may carry it: the API surface and the table or function, never the query (which holds
 * ids, filters and search words). /rest/v1/binder_slots?id=eq.… is /rest/v1/binder_slots.
 */
export function scrubApiPath(url: string): string {
  let path = url;
  try {
    path = new URL(url, 'https://localhost').pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  return path
    .split('/')
    .slice(0, 5)
    .map((seg) => (IS_ID.test(seg) || /^\d+$/.test(seg) || seg.length > 48 ? ':id' : seg))
    .join('/')
    .slice(0, 80);
}

/** Paths whose failures are never reported: the analytics writes themselves (a failure there would report itself). */
export function isAnalyticsPath(path: string): boolean {
  return /\/rest\/v1\/analytics_(events|sessions)/.test(path);
}

/** The browser family and major version from a user agent. Coarse on purpose: a family, never the full string. */
export function browserOf(ua: string): string {
  const m = (re: RegExp) => ua.match(re);
  let r: RegExpMatchArray | null;
  if ((r = m(/\b(?:FBAN|FBAV)\/(\d+)/))) return `facebook-inapp ${r[1]}`;
  if ((r = m(/\bInstagram (\d+)/))) return `instagram-inapp ${r[1]}`;
  if (/\breddit\b/i.test(ua)) return 'reddit-inapp';
  if ((r = m(/\bEdgA?\/(\d+)/))) return `edge ${r[1]}`;
  if ((r = m(/\b(?:OPR|Opera)\/(\d+)/))) return `opera ${r[1]}`;
  if ((r = m(/\bSamsungBrowser\/(\d+)/))) return `samsung ${r[1]}`;
  if ((r = m(/\b(?:Firefox|FxiOS)\/(\d+)/))) return `firefox ${r[1]}`;
  if ((r = m(/\bCriOS\/(\d+)/))) return `chrome-ios ${r[1]}`;
  if ((r = m(/\bChrome\/(\d+)/))) return `chrome ${r[1]}`;
  if ((r = m(/\bVersion\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari\//))) return `safari ${r[1]}`;
  if (/AppleWebKit/.test(ua) && /iPhone|iPad|iPod/.test(ua)) return 'ios-webview';
  return 'other';
}

/** The operating system family from a user agent, with a major version where one is cheap to read. */
export function osOf(ua: string, maxTouchPoints = 0): string {
  let r: RegExpMatchArray | null;
  if ((r = ua.match(/\b(?:iPhone|iPod).*? OS (\d+)/))) return `ios ${r[1]}`;
  if ((r = ua.match(/\biPad.*? OS (\d+)/))) return `ipados ${r[1]}`;
  // iPadOS 13+ asks for the desktop site and says Macintosh; a touch screen gives it away.
  if (/Macintosh/.test(ua) && maxTouchPoints > 1) return 'ipados';
  if ((r = ua.match(/\bAndroid (\d+)/))) return `android ${r[1]}`;
  if (/Windows NT/.test(ua)) return 'windows';
  if (/CrOS/.test(ua)) return 'chromeos';
  if (/Macintosh|Mac OS X/.test(ua)) return 'macos';
  if (/Linux/.test(ua)) return 'linux';
  return 'other';
}
