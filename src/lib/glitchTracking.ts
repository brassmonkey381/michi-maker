/**
 * MIC-128: the glitch signals, web only. When someone says "it's glitching", the events should say which screen, what
 * broke and on what browser, without asking them.
 *
 *   app.error  an uncaught JS error or an unhandled promise rejection: kind, scrubbed message, file and line, screen.
 *   net.fail   a request to one of our servers that failed: which server, the API path without its query, method,
 *              HTTP status (0 when it never answered), screen.
 *
 * Both are capped per page load and deduped by what failed, so a loop that throws a thousand times is one event, not
 * a thousand. What the text may hold is glitchShape.ts's rule. Never throws, never in the way of the app.
 */
import { Platform } from 'react-native';

import { catalogApiUrl } from '@/lib/catalogConfig';
import { supabaseUrl } from '@/lib/env';
import { track } from '@/lib/analytics';
import { hostKind, isAnalyticsPath, scrubApiPath, scrubMessage, scrubRoute } from '@/lib/glitchShape';

/** Event names, for analytics-studio. */
export const GLITCH_EVENTS = { error: 'app.error', netFail: 'net.fail' } as const;

const MAX_ERRORS = 8;
const MAX_NET = 15;

let installed = false;

const hostOf = (url: string | undefined | null): string | null => {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
};

const route = () => scrubRoute(typeof window !== 'undefined' ? window.location.pathname : '/');

export function installGlitchTracking(): void {
  if (installed || Platform.OS !== 'web' || typeof window === 'undefined') return;
  installed = true;

  // ---- uncaught errors -------------------------------------------------------------------------------------------
  const seenErrors = new Set<string>();
  const reportError = (kind: 'js' | 'promise', message: string, file?: string, line?: number, col?: number) => {
    try {
      const msg = scrubMessage(message);
      const key = `${kind}|${msg}|${file ?? ''}|${line ?? ''}`;
      if (seenErrors.has(key) || seenErrors.size >= MAX_ERRORS) return;
      seenErrors.add(key);
      track(GLITCH_EVENTS.error, {
        kind,
        message: msg,
        // Only the bundle's file name: a URL can carry a query.
        file: file ? (file.split(/[?#]/)[0].split('/').pop() ?? '').slice(0, 60) : null,
        line: line ?? null,
        col: col ?? null,
        route: route(),
      });
    } catch {
      /* the reporter never adds an error of its own */
    }
  };
  window.addEventListener('error', (e: ErrorEvent) => {
    // A failed <img> or <script> also fires 'error' on window, with no message; those are not JS errors.
    if (!e.message) return;
    reportError('js', e.message, e.filename, e.lineno, e.colno);
  });
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    const r = e.reason as { message?: unknown } | undefined;
    reportError('promise', typeof r?.message === 'string' ? r.message : String(e.reason ?? 'unknown'));
  });

  // ---- failed requests -------------------------------------------------------------------------------------------
  const appHost = hostOf(supabaseUrl);
  const dataHost = hostOf(catalogApiUrl);
  const siteHost = window.location.host;
  const seenNet = new Set<string>();
  const origFetch = window.fetch.bind(window);
  const reportNet = (input: RequestInfo | URL, init: RequestInit | undefined, status: number) => {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const server = hostKind(url, appHost, dataHost, siteHost);
      if (server === 'other') return;
      const path = scrubApiPath(url);
      if (isAnalyticsPath(path)) return;
      const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
      const key = `${server}|${method}|${path}|${status}`;
      if (seenNet.has(key) || seenNet.size >= MAX_NET) return;
      seenNet.add(key);
      track(GLITCH_EVENTS.netFail, {
        server,
        path,
        method,
        status,
        online: typeof navigator !== 'undefined' ? navigator.onLine : null,
        route: route(),
      });
    } catch {
      /* never in the way of the request */
    }
  };
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const res = await origFetch(input, init);
      // 401 is a session refresh doing its job and 406 is "no row" from maybeSingle: both are normal answers.
      if (res.status >= 400 && res.status !== 401 && res.status !== 406) reportNet(input, init, res.status);
      return res;
    } catch (e) {
      // An abort is the app cancelling its own request, not a failure.
      if (!(e instanceof DOMException && e.name === 'AbortError')) reportNet(input, init, 0);
      throw e;
    }
  };
}
