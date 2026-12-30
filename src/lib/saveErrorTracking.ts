/**
 * MIC-100 (Brian, 2026-12-24: "I want to know if and when our users experience this, because it could be a hidden
 * source of churn"): what the "A change didn't save" banner reports, and the queue that gets an offline report home.
 *
 * Pure: no react-native, no Supabase, so `node --test` covers it (saveErrorTracking.test.ts). The wiring is
 * src/lib/saveErrorReporter.ts; the store and the banner call that.
 *
 * WHAT AN EVENT HOLDS, and what it never holds. Which write failed (the repo function's name), a short error class,
 * a code when the error carries a database or HTTP code, online or offline, the binder id, web / ios / android, and
 * guest or member. Never a card name, a title, a note or the raw error message: a PostgREST message can quote the
 * row it refused, and that row is the user's text.
 *
 * NEVER IN THE WAY OF A SAVE. Everything here is synchronous bookkeeping plus a send that nobody awaits; a storage
 * or network failure is swallowed.
 */

/** The four moments. analytics-studio reads them by these names (docs on the reporter). */
export const SAVE_ERROR_EVENTS = {
  shown: 'save_error.shown',
  reload: 'save_error.reload',
  dismissed: 'save_error.dismissed',
  reloadFailed: 'save_error.reload_failed',
  /** What the comparison found: counts only (cards, art, other) and whether it was checked against the server. */
  checked: 'save_error.checked',
  /** MIC-103 "Put them back" pressed: counts only (tried, restored, skipped, failed). */
  putBack: 'save_error.put_back',
} as const;
export type SaveErrorEventName = (typeof SAVE_ERROR_EVENTS)[keyof typeof SAVE_ERROR_EVENTS];

/** A fixed set: the studio groups on it, so a new value is a deliberate change. */
export type SaveErrorClass =
  | 'offline' // the device said it was offline
  | 'network' // the request never got an answer (fetch failed, connection reset)
  | 'timeout'
  | 'auth' // the session expired or was refused (401, JWT)
  | 'permission' // row-level security refused the write (42501, 403)
  | 'conflict' // a unique key or position clash (23505, 409)
  | 'missing_parent' // a foreign key: the page or binder is gone (23503)
  | 'not_found' // the row to update is gone (PGRST116, 404)
  | 'check' // a check constraint or bad value (23514, 22xxx)
  | 'cap' // a plan limit the server enforces (tier_cap_exceeded, P0001)
  | 'server' // the server failed (5xx)
  | 'other';

const CODE = /^(?:[0-9A-Z]{5}|PGRST\d{3}|\d{3})$/;

/**
 * The error's class and code, from its shape and its message. The message is READ here and never returned.
 * Most repo errors arrive as `new Error('load binders: <PostgREST message>')`, so the class mostly comes from words.
 */
export function classifySaveError(error: unknown, online: boolean | null): { error_class: SaveErrorClass; code: string | null; where: string | null } {
  const e = (error ?? {}) as { code?: unknown; status?: unknown; name?: unknown; message?: unknown };
  const rawCode = typeof e.code === 'string' ? e.code : typeof e.status === 'number' ? String(e.status) : null;
  const code = rawCode && CODE.test(rawCode) ? rawCode : null;
  const msg = typeof e.message === 'string' ? e.message : String(error ?? '');
  const has = (re: RegExp) => re.test(msg) || (code !== null && re.test(code));
  let error_class: SaveErrorClass = 'other';
  if (online === false) error_class = 'offline';
  else if (has(/tier_cap_exceeded|^P0001$/i)) error_class = 'cap';
  else if (has(/^23505$|^409$|duplicate key|unique constraint|already exists/i)) error_class = 'conflict';
  else if (has(/^23503$|foreign key/i)) error_class = 'missing_parent';
  else if (has(/^42501$|^403$|row-level security|permission denied/i)) error_class = 'permission';
  else if (has(/^401$|jwt|not authenticated|invalid claim|session/i)) error_class = 'auth';
  else if (has(/^PGRST116$|^404$|no rows|not found/i)) error_class = 'not_found';
  else if (has(/^23514$|^22\w{3}$|check constraint|invalid input/i)) error_class = 'check';
  else if (has(/timed? ?out|timeout|aborted/i)) error_class = 'timeout';
  else if (has(/failed to fetch|network|load failed|fetch failed|ECONN|socket|connection/i) || e.name === 'TypeError') error_class = 'network';
  else if (has(/^5\d\d$|internal server|bad gateway|service unavailable/i)) error_class = 'server';
  const where = typeof (e as { where?: unknown }).where === 'string' ? ((e as { where: string }).where) : whereOf(msg);
  return { error_class, code, where };
}

/**
 * MIC-129: A REPO ERROR THAT KEEPS ITS CODE. The repo used to rethrow `new Error('upsert slot: <message>')`, which
 * dropped the database's own code, so every class above was read from words and "check" or "permission" was a
 * guess. The message reads as before; `code` is the PostgREST/Postgres code, and `where` is the table or constraint
 * the message names (schema names only, never a value).
 */
export function dbError(what: string, error: { message?: string; code?: string | null } | null | undefined): Error {
  const message = error?.message ?? 'unknown error';
  const e = new Error(`${what}: ${message}`) as Error & { code?: string; where?: string };
  if (typeof error?.code === 'string' && error.code) e.code = error.code;
  const where = whereOf(message);
  if (where) e.where = where;
  return e;
}

/** The table or constraint an error message names, when it names one: `binder_slots`, `binder_slots_page_id_row_index_col_index_key`. */
export function whereOf(message: string): string | null {
  const m = message.match(/(?:constraint|table|relation) "([a-z0-9_]{1,63})"/i) ?? message.match(/for table ([a-z0-9_]{1,63})/i);
  return m ? m[1] : null;
}

/** Where the failure happened, attached to the error by the repo wrapper below. */
export interface SaveErrorTag {
  edit: string;
  binder_id: string | null;
  /** The call's arguments, kept IN MEMORY so the banner can say what the write was carrying (saveLoss.ts). Never
   *  sent: events take only `edit` and `binder_id`. */
  args?: readonly unknown[];
}
const TAG = '__michiSaveTag';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readTag(error: unknown): SaveErrorTag | null {
  const t = error && typeof error === 'object' ? (error as Record<string, unknown>)[TAG] : null;
  return t && typeof t === 'object' ? (t as SaveErrorTag) : null;
}

/** The repo functions whose first argument names the binder (an id, or the binder itself). */
const BINDER_FIRST = new Set(['insertBinder', 'updateBinder', 'deleteBinder', 'replaceBinder', 'replaceBinderPages', 'insertPage', 'insertTraySlots', 'clearTray', 'reorderPages', 'recordReshare']);
function binderOf(fn: string, args: unknown[]): string | null {
  if (!BINDER_FIRST.has(fn)) return null;
  const a = args[0];
  const id = typeof a === 'string' ? a : a && typeof a === 'object' ? (a as { id?: unknown }).id : null;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

/**
 * The repo with every function wrapped so a rejection carries WHICH write failed (the innermost call wins: in a
 * multi-step op it is the step that broke). Same functions, same results; only the error gains a tag.
 */
export function tagRepoErrors<T extends Record<string, unknown>>(mod: T): T {
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(mod)) {
    if (typeof f !== 'function') { out[name] = f; continue; }
    out[name] = (...args: unknown[]) => {
      const tag = (error: unknown) => {
        try {
          if (error && typeof error === 'object' && !(TAG in error)) {
            Object.defineProperty(error, TAG, { value: { edit: name, binder_id: binderOf(name, args), args }, enumerable: false });
          }
        } catch { /* a frozen error just goes untagged */ }
        return error;
      };
      try {
        const r = (f as (...a: unknown[]) => unknown)(...args);
        if (r && typeof (r as Promise<unknown>).then === 'function') return (r as Promise<unknown>).catch((e) => { throw tag(e); });
        return r;
      } catch (e) { throw tag(e); }
    };
  }
  return out as T;
}

export interface SaveErrorContext {
  online: boolean | null;
  platform: string;
  guest: boolean;
}

export interface QueuedEvent {
  /** Minted on the device, and sent as the analytics row's id: a resend after a lost reply is a duplicate key. */
  event_id: string;
  /** The account it happened to. Sent only while that same account is signed in; another account drops it. */
  uid: string;
  name: SaveErrorEventName;
  /** When it happened, so an event sent hours later still sits at its real time. */
  at: string;
  props: Record<string, string | number | boolean | null>;
}

/** The shown event: everything the studio segments on. */
export function shownEvent(error: unknown, ctx: SaveErrorContext & { uid: string }, key: string | null, id: string, at: string): QueuedEvent {
  const tag = readTag(error);
  const { error_class, code, where } = classifySaveError(error, ctx.online);
  const fromKey = key && UUID.test(key) ? key : null;
  return {
    event_id: id,
    uid: ctx.uid,
    name: SAVE_ERROR_EVENTS.shown,
    at,
    props: {
      incident_id: id,
      edit: tag?.edit ?? 'unknown',
      error_class,
      code,
      // MIC-129: the table or constraint the database named, so "permission" says binder_slots and "conflict" says
      // which unique rule.
      where,
      online: ctx.online,
      binder_id: tag?.binder_id ?? fromKey,
      platform: ctx.platform,
      guest: ctx.guest,
    },
  };
}

/** Reload, dismissed and reload_failed point back at the banner they answer. */
export function followEvent(
  name: Exclude<SaveErrorEventName, 'save_error.shown'>,
  incident: QueuedEvent,
  ctx: SaveErrorContext,
  id: string,
  at: string,
  error?: unknown,
  extra?: Record<string, string | number | boolean | null>,
): QueuedEvent {
  const p = incident.props;
  const props: QueuedEvent['props'] = {
    incident_id: incident.event_id,
    edit: p.edit,
    binder_id: p.binder_id,
    online: ctx.online,
    platform: ctx.platform,
    guest: ctx.guest,
    seconds_since_shown: Math.max(0, Math.round((Date.parse(at) - Date.parse(incident.at)) / 1000)),
  };
  if (name === SAVE_ERROR_EVENTS.reloadFailed) {
    const { error_class, code } = classifySaveError(error, ctx.online);
    props.error_class = error_class;
    props.code = code;
  }
  if (extra) Object.assign(props, extra);
  return { event_id: id, uid: incident.uid, name, at, props };
}

/**
 * sent / duplicate (stored by an earlier try) / drop (refused for good, or another account is signed in now) take it
 * off the queue; retry keeps it at the head and waits.
 */
export type SendResult = 'sent' | 'duplicate' | 'drop' | 'retry';

/**
 * What an analytics insert's error means for the queued event (Triage review of 41fc5a6: a refusal that can never
 * succeed must not sit at the head and block everything behind it).
 *   duplicate      23505: an earlier try was stored; the reply was lost.
 *   stale_session  23503: the session row it points at is gone; the sender tries once more without it.
 *   retry          could heal by itself: no answer (network, status 0), timeouts, 408, 429, 5xx, an expired session
 *                  (401, JWT, PGRST301/303), lock or resource errors (40001, 40P01, 55P03, 57014, 08xxx, 53xxx).
 *   drop           everything else the server answered: RLS (42501), not-null / check / bad value (23502, 23514,
 *                  22xxx), schema (42xxx, PGRST1xx / PGRST2xx), other 4xx. Sending it again changes nothing.
 */
export type SendErrorVerdict = 'duplicate' | 'stale_session' | 'retry' | 'drop';
export function classifySendError(error: { code?: unknown; message?: unknown } | null | undefined, status?: number | null): SendErrorVerdict {
  const code = typeof error?.code === 'string' ? error.code : '';
  const msg = typeof error?.message === 'string' ? error.message : '';
  const st = typeof status === 'number' ? status : 0;
  if (code === '23505') return 'duplicate';
  if (code === '23503') return 'stale_session';
  if (code === 'PGRST301' || code === 'PGRST303' || st === 401 || /jwt/i.test(msg)) return 'retry';
  if (/^(40001|40P01|55P03|57014|08\w{3}|53\w{3})$/.test(code)) return 'retry';
  if (st === 408 || st === 429 || st >= 500) return 'retry';
  if (!code && st === 0) return 'retry'; // no answer at all: offline, DNS, CORS, a fetch that threw
  return 'drop';
}

export interface QueueStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
}

/**
 * A small queue that survives a reload or a closed tab: every event is written to device storage first, then sent
 * one at a time, oldest first. 'sent', 'duplicate' and 'drop' take it off; 'retry' keeps it and stops.
 *
 * After a 'retry' the queue waits before the next ordinary try (30 s, doubling to 10 min), so a run of saves that
 * work does not each fire a request at a server that just said no. A forced flush (back online, back in the
 * foreground, sign-in, start) tries at once. Capped, oldest dropped: a device offline for a week should not grow
 * without end.
 */
export function createEventQueue(opts: {
  storage: QueueStorage;
  send: (e: QueuedEvent) => Promise<SendResult>;
  max?: number;
  now?: () => number;
  backoffMs?: { first: number; max: number };
}) {
  const max = opts.max ?? 50;
  const now = opts.now ?? Date.now;
  const backoff = opts.backoffMs ?? { first: 30_000, max: 600_000 };
  let items: QueuedEvent[] | null = null;
  let flushing: Promise<void> | null = null;
  let again = false;
  let wait = 0; // the current back-off; 0 = none
  let nextTryAt = 0;

  const load = async () => {
    if (items) return items;
    try {
      const raw = await opts.storage.read();
      const parsed = raw ? (JSON.parse(raw) as QueuedEvent[]) : [];
      items = Array.isArray(parsed) ? parsed.filter((x) => x && typeof x.event_id === 'string') : [];
    } catch {
      items = [];
    }
    return items;
  };
  const save = async () => {
    try { await opts.storage.write(JSON.stringify(items ?? [])); } catch { /* memory still holds it */ }
  };

  async function run(): Promise<void> {
    const list = await load();
    while (list.length) {
      const head = list[0];
      let r: SendResult = 'retry';
      try { r = await opts.send(head); } catch { r = 'retry'; }
      if (r === 'retry') {
        wait = wait ? Math.min(wait * 2, backoff.max) : backoff.first;
        nextTryAt = now() + wait;
        return;
      }
      wait = 0;
      nextTryAt = 0;
      list.shift();
      await save();
    }
  }

  /** force: try now even inside the back-off (the device just came back online, to the foreground, or started). */
  function flush(o?: { force?: boolean }): Promise<void> {
    if (flushing) { again = true; return flushing; }
    if (!o?.force && now() < nextTryAt) return Promise.resolve();
    flushing = (async () => {
      do { again = false; await run(); } while (again && now() >= nextTryAt);
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function enqueue(e: QueuedEvent): Promise<void> {
    const list = await load();
    if (list.some((x) => x.event_id === e.event_id)) return;
    list.push(e);
    while (list.length > max) list.shift();
    await save();
    void flush();
  }

  return {
    enqueue,
    flush,
    /** For tests and the reporter's cheap "anything waiting?" check. */
    size: async () => (await load()).length,
    /** For tests: when the next ordinary try may run (0 = now). */
    nextTryAt: () => nextTryAt,
    hasPending: () => (items === null ? true : items.length > 0),
  };
}
