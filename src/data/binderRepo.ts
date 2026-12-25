/**
 * Supabase persistence for user binders.
 *
 * The single boundary between the flat view-models (src/data/binderTypes.ts) and the
 * `binders` / `binder_pages` / `binder_slots` rows. Only *user* binders are persisted;
 * the bundled example binders never reach this module.
 *
 * RLS requires a session, so reads/writes are scoped to the signed-in user automatically.
 * The session (guest or real account) is established by the auth store (src/store/auth.tsx);
 * this module assumes one exists and simply reads/writes the current user's rows.
 */

import { demoteHouseAccounts } from '@/data/houseAccounts';
import type { SupabaseClient } from '@supabase/supabase-js';

import { requireSupabase } from '@/lib/supabase';
import type { Database, Json } from '@/types/database';
import { normalizeArtViewSetting, normalizePocketArtView } from '@/data/artView';
import { normalizeMatStyle } from '@/data/matStyle';
import type { BinderCover, BinderTrack, DemoBinder, DemoPage, DemoSlot, MichiLayoutStyle } from '@/data/binderTypes';
import { normalizeCover } from '@/data/coverDecorations';
import { isImageRef, normalizePageStyle, normalizeSurface, normalizeWear } from '@/data/pageStyle';

type Tables = Database['public']['Tables'];
type BinderUpdate = Tables['binders']['Update'];
type PageUpdate = Tables['binder_pages']['Update'];

// --- view-model -> row (writes) -------------------------------------------

function binderRow(binder: DemoBinder): Tables['binders']['Insert'] {
  // owner_id is omitted so the DB default (auth.uid()) applies.
  const row: Tables['binders']['Insert'] = {
    id: binder.id,
    title: binder.title,
    description: binder.description ?? null,
    // MIC-034: only when set, so a write never names a column before its migration is live.
    ...(binder.titleLocked !== undefined ? { title_locked: binder.titleLocked } : {}),
    ...(binder.descriptionLocked !== undefined ? { description_locked: binder.descriptionLocked } : {}),
    layout_style: binder.layoutStyle,
    cover_card_id: binder.coverCardId ?? null,
    is_public: binder.isPublic ?? false,
    is_demo: binder.isDemo ?? false,
  };
  // Like share_page_ids: only on the payload when set, so a save never names the column on a
  // database the tracks migration has not reached yet.
  if (binder.track) row.track = binder.track as unknown as Json;
  // Same rule: a binder with no page style never names the column on insert, so creation keeps
  // working on a database the page_style migration has not reached yet.
  if (binder.pageStyle) row.page_style = binder.pageStyle as unknown as Json;
  // Only send share_page_ids when actually set. Keeping it OFF the insert payload by default means
  // binder creation never references the column, so it can't break before the share_page_ids
  // migration is applied (new binders + clones have no selection anyway).
  if (binder.sharePageIds && binder.sharePageIds.length) row.share_page_ids = binder.sharePageIds;
  // Same rule again for the share backdrop (2026-09-15).
  if (binder.shareBackdrop) row.share_backdrop = binder.shareBackdrop;
  // And for allow_copies (2026-09-16): written only when on, so an older database never sees it.
  if (binder.allowCopies) row.allow_copies = true;
  return row;
}

function pageRow(page: DemoPage, binderId: string, position: number): Tables['binder_pages']['Insert'] {
  return {
    id: page.id,
    binder_id: binderId,
    position,
    title: page.title ?? null,
    notes: page.description ?? null,
    ...(page.titleLocked !== undefined ? { title_locked: page.titleLocked } : {}),
    ...(page.descriptionLocked !== undefined ? { notes_locked: page.descriptionLocked } : {}),
    rows: page.rows,
    cols: page.cols,
    background_color: page.backgroundColor ?? null,
    is_public: page.isPublic ?? true,
    ...(page.track ? { track: page.track as unknown as Json } : {}),
    // Only on the payload when set (null counts: it is a clearing), so a save never names the
    // column on a database the pocket-style migration has not reached yet.
    ...(page.sleeve !== undefined ? { sleeve: page.sleeve } : {}),
    ...(page.artBacking !== undefined ? { art_backing: page.artBacking } : {}),
    ...(page.artView !== undefined ? { art_view: page.artView } : {}),
    ...(page.mat !== undefined ? { mat: (page.mat ?? null) as unknown as Json } : {}),
  };
}

/**
 * A page row names its page. A TRAY row names its binder instead and no page (the migration's
 * check constraint wants exactly one of the two), with `col` as its position in the tray.
 *
 * BOTH KEYS, ALWAYS. A page row sends binder_id null on purpose: the same row may have been a
 * tray row a moment ago (an undo of "Tray", a card dragged back by a snapshot write), and an
 * upsert that names only page_id leaves the old binder_id standing, which the check constraint
 * refuses as a row on a page AND in the tray. That was the "change didn't save" banner on the
 * tray's first evening (2026-10-21). Requires migration 20261022120000, like the tray itself.
 */
function slotRow(slot: DemoSlot, pageId: string | null, binderId?: string): Tables['binder_slots']['Insert'] {
  return {
    id: slot.id,
    page_id: pageId,
    binder_id: pageId === null ? (binderId ?? null) : null,
    row_index: slot.row,
    col_index: slot.col,
    row_span: slot.rowSpan,
    col_span: slot.colSpan,
    slot_type: slot.type,
    card_id: slot.cardId ?? null,
    // No dedicated insert-colour column yet; stash it here (inserts aren't user-created yet).
    insert_image_url: slot.insertColor ?? null,
    // Why a template put art here, as "<templateId>:<role>". binder_slots.notes has never been
    // used for anything (the page description lives on binder_pages.notes), so this costs no
    // migration. Null for art the user placed themselves.
    // ...and a note that was not one of ours goes back exactly as it came, never re-parsed.
    notes: slot.artRole ? `${slot.artTemplateId ?? ''}:${slot.artRole}` : (slot.legacyNote ?? null),
    // Custom artwork (uploaded or pasted) + its slice crop + fit mode, so it survives reload.
    image_url: slot.imageUrl ?? null,
    image_crop: slot.imageCrop ?? null,
    image_fit: slot.imageFit ?? null,
    image_transform: slot.imageTransform ?? null,
    image_attribution: (slot.attribution ?? null) as Tables['binder_slots']['Insert']['image_attribution'],
    from_collection: slot.fromCollection ?? null,
    source_entry_id: slot.sourceEntryId ?? null,
    finish: slot.finish ?? null,
    ...(slot.sleeve !== undefined ? { sleeve: slot.sleeve } : {}),
    ...(slot.artBacking !== undefined ? { art_backing: slot.artBacking } : {}),
    ...(slot.artView !== undefined ? { art_view: slot.artView } : {}),
  };
}

// --- row -> view-model (reads) --------------------------------------------

interface SlotRowIn {
  id: string;
  row_index: number;
  col_index: number;
  row_span: number;
  col_span: number;
  slot_type: string;
  card_id: string | null;
  insert_image_url: string | null;
  notes?: string | null;
  image_url: string | null;
  image_crop: { x: number; y: number; w: number; h: number } | null;
  image_fit: string | null;
  image_transform: DemoSlot['imageTransform'] | null;
  image_attribution: DemoSlot['attribution'] | null;
  from_collection: boolean | null;
  source_entry_id?: string | null;
  // Optional: rows written before 20260901120000 have no such key.
  finish?: string | null;
  sleeve?: string | null;
  art_backing?: string | null;
  art_view?: string | null;
  updated_at?: string;
}

interface PageRowIn {
  id: string;
  updated_at?: string;
  title: string | null;
  notes: string | null;
  title_locked?: boolean | null;
  notes_locked?: boolean | null;
  rows: number;
  cols: number;
  background_color: string | null;
  sleeve?: string | null;
  art_backing?: string | null;
  art_view?: string | null;
  mat?: unknown;
  is_public: boolean;
  /** MIC-029: held from visitors by the image safety check. */
  moderation_hold?: boolean | null;
  position: number;
  track?: BinderTrack | null;
  binder_slots: SlotRowIn[] | null;
}

interface BinderRowIn {
  id: string;
  /** The tray: slot rows that name this binder and no page. Only the owner's own load asks for them. */
  binder_slots?: SlotRowIn[] | null;
  title: string;
  description: string | null;
  title_locked?: boolean | null;
  description_locked?: boolean | null;
  layout_style: MichiLayoutStyle;
  cover_card_id: string | null;
  cover: BinderCover | null;
  page_style?: unknown;
  track?: BinderTrack | null;
  is_public: boolean;
  is_demo: boolean | null;
  hidden_from_feeds?: boolean | null;
  cap_exempt?: boolean | null;
  share_page_ids: string[] | null;
  share_backdrop?: string | null;
  allow_copies?: boolean | null;
  share_key: string | null;
  made_public_at: string | null;
  updated_at?: string;
  binder_pages: PageRowIn[] | null;
}

/** The newest updated_at across a binder, its pages and its pockets (ISO strings compare as text). */
function lastEditedAt(row: BinderRowIn): string | undefined {
  let latest = row.updated_at;
  for (const page of row.binder_pages ?? []) {
    if (page.updated_at && (!latest || page.updated_at > latest)) latest = page.updated_at;
    for (const slot of page.binder_slots ?? []) {
      if (slot.updated_at && (!latest || slot.updated_at > latest)) latest = slot.updated_at;
    }
  }
  return latest;
}

function mapSlot(row: SlotRowIn): DemoSlot {
  return {
    id: row.id,
    row: row.row_index,
    col: row.col_index,
    rowSpan: row.row_span,
    colSpan: row.col_span,
    type: row.slot_type as DemoSlot['type'],
    cardId: row.card_id ?? undefined,
    insertColor: row.insert_image_url ?? undefined,
    // "<templateId>:<role>" — see the write side. A row from before templates, or one whose art
    // the user placed, has no notes and simply comes back without a reason attached.
    // Only a note in OUR format is a role. Anything else — there is nothing else today, but the
    // column is free text — is carried as legacyNote so the next save cannot mangle it: parsing
    // "hello" here used to make artRole "hello" and artTemplateId "hell", and write ":hello" back.
    ...(() => {
      const m = row.notes ? /^([A-Za-z0-9_-]*):([a-z_]+)$/.exec(row.notes) : null;
      if (m) return { artTemplateId: m[1] || undefined, artRole: m[2] };
      return row.notes ? { legacyNote: row.notes } : {};
    })(),
    imageUrl: row.image_url ?? undefined,
    imageCrop: row.image_crop ?? undefined,
    imageFit: (row.image_fit as DemoSlot['imageFit']) ?? undefined,
    imageTransform: row.image_transform ?? undefined,
    attribution: row.image_attribution ?? undefined,
    fromCollection: row.from_collection ?? undefined,
    sourceEntryId: row.source_entry_id ?? undefined,
    finish: row.finish ?? undefined,
    sleeve: normalizeWear(row.sleeve),
    artBacking: normalizeWear(row.art_backing),
    artView: normalizePocketArtView(row.art_view),
  };
}

/** A track is only a track with a URL and a name; anything else in the column is treated as silent. */
function trackOf(raw: BinderTrack | null | undefined): BinderTrack | undefined {
  if (!raw || typeof raw !== 'object' || typeof raw.url !== 'string' || !raw.url) return undefined;
  return { url: raw.url, name: typeof raw.name === 'string' ? raw.name : 'Soundtrack', bytes: raw.bytes, attestedAt: raw.attestedAt };
}

function mapPage(row: PageRowIn): DemoPage {
  const slots = (row.binder_slots ?? []).filter((s) => s.slot_type !== 'empty').map(mapSlot);
  return {
    id: row.id,
    title: row.title ?? undefined,
    description: row.notes ?? undefined,
    titleLocked: row.title_locked ?? undefined,
    descriptionLocked: row.notes_locked ?? undefined,
    rows: row.rows,
    cols: row.cols,
    backgroundColor: normalizeSurface(row.background_color),
    sleeve: normalizeWear(row.sleeve),
    artBacking: normalizeWear(row.art_backing),
    artView: normalizeArtViewSetting(row.art_view),
    mat: normalizeMatStyle(row.mat),
    isPublic: row.is_public,
    moderationHold: row.moderation_hold === true,
    track: trackOf(row.track),
    slots,
  };
}

function mapBinder(row: BinderRowIn): DemoBinder {
  const pages = [...(row.binder_pages ?? [])].sort((a, b) => a.position - b.position).map(mapPage);
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    titleLocked: row.title_locked ?? undefined,
    descriptionLocked: row.description_locked ?? undefined,
    layoutStyle: row.layout_style,
    isExample: false,
    isDemo: row.is_demo ?? undefined,
    coverCardId: row.cover_card_id ?? undefined,
    // A cover is only a cover if it names a model. Anything else in the column (an older shape, a
    // hand-edited row) is treated as undressed rather than handed to the renderer half-built.
    // ...and once it does, its decorations are checked one by one (normalizeCover): a broken row
    // is dropped rather than handed to the renderer, and a surface never carries more than the cap.
    cover:
      row.cover && typeof row.cover === 'object' && row.cover.modelId
        ? normalizeCover(row.cover as BinderCover)
        : undefined,
    pageStyle: normalizePageStyle(row.page_style),
    track: trackOf(row.track),
    isPublic: row.is_public,
    hiddenFromFeeds: row.hidden_from_feeds === true,
    capExempt: row.cap_exempt === true,
    sharePageIds: row.share_page_ids ?? undefined,
    shareBackdrop: isImageRef(row.share_backdrop) ? row.share_backdrop : undefined,
    allowCopies: row.allow_copies === true,
    shareKey: row.share_key ?? undefined,
    madePublicAt: row.made_public_at ?? undefined,
    updatedAt: lastEditedAt(row),
    pages,
    ...(row.binder_slots?.length
      ? { tray: [...row.binder_slots].sort((a, b) => a.col_index - b.col_index).map(mapSlot) }
      : {}),
  };
}

/** The owner's load, with each binder's tray embedded through binder_slots.binder_id. */
const OWNER_SELECT = '*, binder_pages(*, binder_slots(*)), binder_slots!binder_slots_binder_id_fkey(*)';
/** The same load on a database without the tray migration: everything but the trays. */
const OWNER_SELECT_NO_TRAY = '*, binder_pages(*, binder_slots(*))';

// --- reads -----------------------------------------------------------------

export async function fetchUserBinders(ownerId: string): Promise<DemoBinder[]> {
  const supabase = requireSupabase();
  // MUST filter by owner explicitly. The binders table has TWO permissive SELECT policies —
  // "owner can view" OR "public is viewable" — so an unfiltered select returns the caller's own
  // binders *plus every public binder in the system*. Without this eq(), another user's public
  // binder leaks into this user's "Your binders" list (the "same binder under both accounts" bug).
  const load = (select: string) =>
    supabase
      .from('binders')
      .select(select)
      .eq('owner_id', ownerId)
      // Archived binders (over-cap reclaim after a downgrade — see docs/PRO-TRIALS.md) are hidden
      // from the owner's grid and every cap count until they upgrade and restore them.
      .is('archived_at', null)
      .order('created_at', { ascending: true })
      .order('position', { referencedTable: 'binder_pages', ascending: true });
  let { data, error } = await load(OWNER_SELECT);
  // A web deploy and a migration are two separate steps in either order: until the tray
  // migration is applied the embed names a relationship that does not exist, and the shelf
  // must still load. Trays are then empty, which is also what they are.
  if (error && /binder_slots_binder_id_fkey|relationship/i.test(error.message)) ({ data, error } = await load(OWNER_SELECT_NO_TRAY));
  if (error) throw new Error(`load binders: ${error.message}`);
  return ((data ?? []) as unknown as BinderRowIn[]).map(mapBinder);
}

/**
 * How many of the owner's binders are currently ARCHIVED (soft-hidden by over-cap reclaim). Feeds
 * the "N binders locked — subscribe to unlock" upsell. Demo binders don't count against caps, so
 * they're excluded here too. Returns 0 on any failure (the upsell just doesn't show).
 */
export async function fetchArchivedBinderCount(ownerId: string): Promise<number> {
  try {
    const supabase = requireSupabase();
    const { count } = await supabase
      .from('binders')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', ownerId)
      .not('archived_at', 'is', null)
      .or('is_demo.is.null,is_demo.eq.false');
    return count ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Fetch a single binder (with pages + slots) by id, for the public `/binder/[id]` viewer.
 * RLS returns the row to the owner, or to *anyone* (incl. anonymous) when it is public —
 * so this resolves for a shared link without a session. Returns null when the binder
 * doesn't exist or isn't visible to the caller (private + not owner).
 */
/** Just the titles for a set of binder ids (RLS-visible ones: own + public). Missing ids are
 *  genuinely gone (deleted) or private to someone else — callers phrase that honestly. */
export async function fetchBinderTitles(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const supabase = requireSupabase();
  const { data, error } = await supabase.from('binders').select('id, title').in('id', ids);
  if (error) throw error;
  return new Map((data ?? []).map((r) => [r.id as string, (r.title as string) ?? 'Untitled binder']));
}

export async function fetchBinder(id: string): Promise<DemoBinder | null> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from('binders')
    .select('*, binder_pages(*, binder_slots(*))')
    .eq('id', id)
    .order('position', { referencedTable: 'binder_pages', ascending: true })
    .maybeSingle();
  if (error) throw new Error(`load binder: ${error.message}`);
  return data ? mapBinder(data as unknown as BinderRowIn) : null;
}

/**
 * A specific owner's PUBLIC binders — for their public profile page. RLS also requires the owner's
 * profile to be public, so a private profile yields nothing here even with a direct owner id.
 */
export async function fetchPublicBinders(ownerId: string): Promise<DemoBinder[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from('binders')
    .select('*, binder_pages(*, binder_slots(*))')
    .eq('owner_id', ownerId)
    .eq('is_public', true)
    // Showcase binders (the daily puzzles) are public only so their share image renders; the
    // feeds already leave them out and so does the profile (owner, 2026-10-18).
    .eq('hidden_from_feeds', false)
    // A removed (taken-down) binder is hidden from the public by RLS regardless; this filter is
    // for the OWNER, whose profile page should not present a removed binder as shared.
    .is('removed_at', null)
    .order('created_at', { ascending: true })
    .order('position', { referencedTable: 'binder_pages', ascending: true });
  if (error) throw new Error(`load public binders: ${error.message}`);
  return ((data ?? []) as unknown as BinderRowIn[]).map(mapBinder);
}

// --- writes ----------------------------------------------------------------

export async function insertBinder(binder: DemoBinder): Promise<void> {
  const supabase = requireSupabase();

  const { error: binderErr } = await supabase.from('binders').insert(binderRow(binder));
  if (binderErr) throw new Error(`insert binder: ${binderErr.message}`);

  // ALL OF IT OR NONE OF IT. Three unwrapped requests: the binder, its pages, its slots. A create
  // whose slot batch is rejected used to leave the first two behind — a binder with pages and
  // nothing in them, saved that way from birth, looking full in the app until the next reload.
  // "Rebuild in michi" is exactly this shape (createBinder with pages already attached), so the
  // rejected-stamp window could mint one of these on a single tap.
  //
  // It destroys nothing, which is why it is a failed save rather than the loss replaceBinder
  // caused — but a half-created binder is not a state the user asked for, and it is
  // indistinguishable afterwards from a binder that was emptied. Undo the halves that landed.
  try {
    if (binder.pages.length > 0) {
      const pages = binder.pages.map((page, index) => pageRow(page, binder.id, index));
      const { error: pageErr } = await supabase.from('binder_pages').insert(pages);
      if (pageErr) throw new Error(`insert pages: ${pageErr.message}`);

      const slots = binder.pages.flatMap((page) => page.slots.map((slot) => slotRow(slot, page.id)));
      if (slots.length > 0) {
        const { error: slotErr } = await supabase.from('binder_slots').insert(slots);
        if (slotErr) throw new Error(`insert slots: ${slotErr.message}`);
      }
    }
    const tray = (binder.tray ?? []).map((slot) => slotRow(slot, null, binder.id));
    if (tray.length > 0) {
      const { error: trayErr } = await supabase.from('binder_slots').insert(tray);
      if (trayErr) throw new Error(`insert tray: ${trayErr.message}`);
    }
  } catch (e) {
    // The binder row owns its pages and its tray by cascade, so removing it removes everything that landed.
    await supabase.from('binders').delete().eq('id', binder.id);
    throw e;
  }
}

/**
 * Provenance ledger: record that `copyId` was duplicated from `source`, so a binder's reshare chain
 * can always be traced (walk `source_binder_id` back up). Best-effort and fire-and-forget — any
 * failure (RLS, or the `binder_reshares` table not existing until its migration is applied) is
 * swallowed so it can never affect the duplicate itself. `source_binder_id` is TEXT because bundled
 * example ids ('ex-…') aren't uuids and a source may later be deleted.
 */
export async function recordReshare(copyId: string, source: DemoBinder): Promise<void> {
  try {
    const supabase = requireSupabase();
    await supabase.from('binder_reshares').insert({
      binder_id: copyId,
      source_binder_id: source.id,
      source_title: source.title,
      source_is_example: source.isExample ?? false,
    });
  } catch {
    /* ledger is best-effort — never block or surface on a duplicate */
  }
}

export async function updateBinder(id: string, patch: Partial<DemoBinder>): Promise<void> {
  const supabase = requireSupabase();
  const row: BinderUpdate = {};
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.description !== undefined) row.description = patch.description ?? null;
  if (patch.titleLocked !== undefined) row.title_locked = patch.titleLocked;
  if (patch.descriptionLocked !== undefined) row.description_locked = patch.descriptionLocked;
  if (patch.layoutStyle !== undefined) row.layout_style = patch.layoutStyle;
  if (patch.coverCardId !== undefined) row.cover_card_id = patch.coverCardId ?? null;
  // The column is jsonb, so the generated type is Json; a BinderCover is a plain object of
  // strings, numbers and arrays, which is exactly that, but structurally TS wants to be told.
  if (patch.cover !== undefined) row.cover = (patch.cover ?? null) as unknown as Json;
  if (patch.track !== undefined) row.track = (patch.track ?? null) as unknown as Json;
  if (patch.pageStyle !== undefined) row.page_style = (patch.pageStyle ?? null) as unknown as Json;
  if (patch.isPublic !== undefined) row.is_public = patch.isPublic;
  if (patch.sharePageIds !== undefined)
    row.share_page_ids = patch.sharePageIds && patch.sharePageIds.length ? patch.sharePageIds : null;
  if (patch.shareBackdrop !== undefined) row.share_backdrop = patch.shareBackdrop || null;
  if (patch.allowCopies !== undefined) row.allow_copies = patch.allowCopies;
  if (Object.keys(row).length === 0) return;
  const { error } = await supabase.from('binders').update(row).eq('id', id);
  if (error) throw new Error(`update binder: ${error.message}`);
}

/**
 * The binder's CURRENT share_key, straight from the row.
 *
 * The column is server-owned: a trigger rewrites it on every edit, so the copy in the store goes
 * stale the moment anything changes and the share sheet would hand out the pre-edit link. That is
 * precisely the link a scraper may already have cached, which would defeat the whole mechanism.
 * One row, read when the sheet opens.
 */
export async function fetchShareKey(id: string): Promise<string | null> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from('binders')
    .select('share_key')
    .eq('id', id)
    .maybeSingle();
  if (error) return null; // fall back to whatever the store holds; a link is better than none
  return (data as { share_key?: string | null } | null)?.share_key ?? null;
}

export async function deleteBinder(id: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binders').delete().eq('id', id);
  if (error) throw new Error(`delete binder: ${error.message}`);
}

export async function insertPage(binderId: string, page: DemoPage, position: number): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_pages').insert(pageRow(page, binderId, position));
  if (error) throw new Error(`insert page: ${error.message}`);
}

/**
 * Was a failed page write rejected by `unique (binder_id, position)`?
 *
 * That rule is declared inline in the table body (init_user_schema.sql:80) and is IMMEDIATE. It is
 * easy to assume otherwise from here, because `upsertSlot` a few lines down documents at length
 * how the neighbouring `binder_slots` cell rule is deferrable and self-healing. Pages have neither
 * property, so a caller that wants to survive a collision has to handle it itself.
 *
 * Matched on the message because that is all PostgREST's error hands back through our own wrapper.
 * The constraint's generated name is checked first; the generic duplicate-key text is the fallback
 * for a server that phrases it differently.
 */
export function isPagePositionConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return (
    message.includes('binder_pages_binder_id_position_key')
    || (message.includes('duplicate key') && message.includes('binder_pages'))
  );
}

export async function updatePage(id: string, patch: Partial<DemoPage>): Promise<void> {
  const supabase = requireSupabase();
  const row: PageUpdate = {};
  if (patch.title !== undefined) row.title = patch.title ?? null;
  if (patch.description !== undefined) row.notes = patch.description ?? null;
  if (patch.titleLocked !== undefined) row.title_locked = patch.titleLocked;
  if (patch.descriptionLocked !== undefined) row.notes_locked = patch.descriptionLocked;
  if (patch.rows !== undefined) row.rows = patch.rows;
  if (patch.cols !== undefined) row.cols = patch.cols;
  if (patch.backgroundColor !== undefined) row.background_color = patch.backgroundColor ?? null;
  if (patch.sleeve !== undefined) row.sleeve = patch.sleeve ?? null;
  if (patch.artBacking !== undefined) row.art_backing = patch.artBacking ?? null;
  if (patch.artView !== undefined) row.art_view = patch.artView ?? null;
  if (patch.mat !== undefined) row.mat = (patch.mat ?? null) as unknown as Json;
  if (patch.isPublic !== undefined) row.is_public = patch.isPublic;
  if (patch.track !== undefined) row.track = (patch.track ?? null) as unknown as Json;
  if (Object.keys(row).length === 0) return;
  const { error } = await supabase.from('binder_pages').update(row).eq('id', id);
  if (error) throw new Error(`update page: ${error.message}`);
}

export async function deletePage(id: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_pages').delete().eq('id', id);
  if (error) throw new Error(`delete page: ${error.message}`);
}

export async function upsertSlot(pageId: string, slot: DemoSlot): Promise<void> {
  const supabase = requireSupabase();
  // Clear any *other* slot sitting at this slot's top-left cell first — a stale row left by a
  // racing/failed prior write. Otherwise inserting a new-id slot there hits the
  // unique(page_id,row_index,col_index) constraint ("...binder_slots_page_id_row_index_col_index_key").
  // Makes the write idempotent w.r.t. the cell and self-heals any local↔DB divergence.
  //
  // THE SAME TRAP replaceBinder fell into, one pocket wide: this deletes before it knows the
  // replacement can land, so a rejected upsert used to leave the cell EMPTY — the incumbent gone
  // and nothing in its place. The constraint is why the delete cannot simply move to the end (two
  // rows cannot hold one cell), so the row is READ first and put back if the write fails.
  const { data: displaced } = await supabase
    .from('binder_slots')
    .select('*')
    .eq('page_id', pageId)
    .eq('row_index', slot.row)
    .eq('col_index', slot.col)
    .neq('id', slot.id);

  const { error: clearErr } = await supabase
    .from('binder_slots')
    .delete()
    .eq('page_id', pageId)
    .eq('row_index', slot.row)
    .eq('col_index', slot.col)
    .neq('id', slot.id);
  if (clearErr) throw new Error(`clear slot cell: ${clearErr.message}`);

  const { error } = await supabase
    .from('binder_slots')
    .upsert(slotRow(slot, pageId), { onConflict: 'id' });
  if (error) {
    // Put the pocket back exactly as it was. Best-effort by necessity — if this fails too the
    // original error is still what the caller needs to hear, and it is the one rethrown.
    const rows = displaced ?? [];
    if (rows.length > 0) await supabase.from('binder_slots').insert(rows);
    throw new Error(`upsert slot: ${error.message}`);
  }
}

/**
 * MIC-103 "Put them back": a PLAIN insert, never upsertSlot. upsertSlot clears whatever sits in the target cell
 * first; here a card someone placed since must win. The unique rule on (page_id, row_index, col_index) refuses the
 * insert when the pocket's TOP-LEFT cell was filled since ('taken'), and a slot id the server already has (a lost
 * reply, a retry) comes back 'exists', so nothing is overwritten and no duplicate is made.
 *
 * LIMIT: the rule sees only the top-left cell. A spanning pocket whose OTHER cells were filled on another device
 * between the planner's fresh read and this insert would still go in and overlap. planPutBack checks every covered
 * cell against that read, so the window is the few hundred ms between the two; closing it needs a server-side check
 * (an RPC or trigger), which is a migration and out of scope for v1.
 */
export async function insertSlotIfFree(pageId: string, slot: DemoSlot): Promise<'ok' | 'exists' | 'taken'> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_slots').insert(slotRow(slot, pageId));
  if (!error) return 'ok';
  if (error.code === '23505') return /pkey|\(id\)/i.test(`${error.message} ${error.details ?? ''}`) ? 'exists' : 'taken';
  throw new Error(`insert slot: ${error.message}`);
}

/**
 * A cell far outside any page, used to park a pocket for the length of one swap. row_index has a
 * `>= 0` check, so the parking space is a huge row rather than a negative one; no page is a
 * million rows tall, so nothing real can be sitting there.
 */
const PARK_ROW = 1_000_000;

/**
 * STRAYS OUT OF THE WAY BEFORE A SNAPSHOT WRITE. A snapshot (undo, redo) upserts the pockets a page
 * had and prunes the rest afterwards, in a later request; but a row that is about to be pruned may
 * still hold a cell the snapshot gives to another pocket, and the one-pocket-per-cell rule is
 * checked at the end of the upsert's own transaction, where the stray still sits there. That is
 * exactly an Undo of an Arrange that used an art template: the placeholders the template put in
 * are the strays, the cards coming back want their cells, and the write was refused (owner,
 * 2026-10-22: "UNDOing a chosen arrangement leads to that reload error"). So the strays are PARKED
 * first, by UPDATE (nothing destroyed), at rows no page reaches; the prune then removes them, and
 * a failed upsert puts them back where they were.
 */
async function parkStrays(pages: readonly { id: string; keep: readonly string[] }[]): Promise<{ id: string; row_index: number; col_index: number }[]> {
  const supabase = requireSupabase();
  const parked: { id: string; row_index: number; col_index: number }[] = [];
  for (const page of pages) {
    const base = supabase.from('binder_slots').select('id, row_index, col_index').eq('page_id', page.id);
    const { data, error } = page.keep.length > 0 ? await base.not('id', 'in', `(${page.keep.join(',')})`) : await base;
    if (error) throw new Error(`replace slots (strays): ${error.message}`);
    for (const row of (data ?? []) as { id: string; row_index: number; col_index: number }[]) {
      const { error: pErr } = await supabase.from('binder_slots').update({ row_index: PARK_ROW + parked.length, col_index: 0 }).eq('id', row.id);
      if (pErr) throw new Error(`replace slots (park): ${pErr.message}`);
      parked.push(row);
    }
  }
  return parked;
}

async function unparkStrays(parked: readonly { id: string; row_index: number; col_index: number }[]): Promise<void> {
  const supabase = requireSupabase();
  for (const row of parked) await supabase.from('binder_slots').update({ row_index: row.row_index, col_index: row.col_index }).eq('id', row.id);
}

/**
 * Call an RPC, and say whether it was THERE. A web deploy and a migration are two separate steps
 * in this project, in either order, so a bundle that assumes a function exists is a bundle that
 * can break every drag for as long as the gap lasts. PGRST202 is PostgREST's "no such function";
 * anything else is a real failure and is rethrown.
 *
 * The fallbacks below are the pre-20260923 multi-request paths, kept only for that window. Once
 * the migration is applied everywhere they are dead code and should go.
 */
async function tryRpc(name: string, args: Record<string, unknown>): Promise<boolean> {
  // Through the generic client: 20260923120000's functions are not in the generated database.ts
  // yet, the same escape hatch data/trial.ts and data/printRepo.ts use for their RPCs.
  const supabase = requireSupabase() as unknown as SupabaseClient;
  const { error } = await supabase.rpc(name, args);
  if (!error) return true;
  const missing = error.code === 'PGRST202' || /Could not find the function/i.test(error.message);
  if (missing) return false;
  throw new Error(`${name}: ${error.message}`);
}

/** One UPDATE that must land on exactly one row: RLS turns a miss into a silent zero-row PATCH. */
async function moveOne(id: string, to: { page_id?: string; row_index: number; col_index: number }, what: string): Promise<void> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.from('binder_slots').update(to).eq('id', id).select('id');
  if (error) throw new Error(`${what}: ${error.message}`);
  if (!data || data.length === 0) throw new Error(`${what}: pocket ${id.slice(0, 8)} is not on the server`);
}

/**
 * RESEAT MANY POCKETS AT ONCE (Arrange, docs/ARRANGE.md): every move lands in one transaction
 * through `reseat_slots` (20261021120000), or none does. Pockets may cross to the facing page.
 * There is no request-by-request fallback on purpose: twenty-four single moves are twenty-four
 * chances to leave the server between two layouts, which is the failure 20260923120000 ended.
 */
export async function reseatSlots(moves: readonly ReseatMove[]): Promise<void> {
  if (moves.length === 0) return;
  const landed = await tryRpc('reseat_slots', {
    p_moves: moves.map((m) =>
      m.pageId === null
        ? { id: m.slotId, page_id: null, binder_id: m.binderId, row_index: 0, col_index: m.col }
        : { id: m.slotId, page_id: m.pageId, binder_id: null, row_index: m.row, col_index: m.col },
    ),
  });
  if (!landed) throw new Error('reseat: the server does not have reseat_slots yet (apply 20261021120000)');
}

/** A pocket's destination: a cell on a page, or a position in the binder's tray (pageId null). */
export type ReseatMove =
  | { slotId: string; pageId: string; row: number; col: number }
  | { slotId: string; pageId: null; binderId: string; row: 0; col: number };

/**
 * SWAP TWO POCKETS' CELLS, on one page or across two, as a sequence of UPDATEs that never has two
 * rows on one cell. `a` and `b` carry the cells they END in; `fromA` / `fromB` are the pages they
 * start on. Nothing is deleted, so a failure part way is a failed save, not a lost pocket.
 *
 * WHY NOT ONE UPSERT. unique(page_id, row_index, col_index) is checked row by row, so a batch
 * that writes A into B's cell fails before B has moved. Migration 20260906120000 makes that check
 * wait for commit, which fixes the batch writers (undo, redo); this path is correct either way,
 * and it writes two cells instead of a whole binder.
 */
export async function swapSlotCells(
  fromA: string,
  a: DemoSlot,
  fromB: string,
  b: DemoSlot,
  toA: string = fromB,
  toB: string = fromA,
): Promise<void> {
  const supabase = requireSupabase();
  // ONE TRANSACTION, TWO UPDATES, NO PARK. Inside a single statement pair the two pockets may
  // transiently share a cell, which is exactly what the deferred unique constraint allows; the
  // check runs at COMMIT on the final layout. The park-and-sweep dance below existed only
  // because four separate requests are four separate transactions, and its opening DELETE was
  // one of the ways a live pocket disappeared.
  if (
    await tryRpc('swap_slot_cells', {
      p_a_id: a.id, p_a_page: toA, p_a_row: a.row, p_a_col: a.col,
      p_b_id: b.id, p_b_page: toB, p_b_row: b.row, p_b_col: b.col,
    })
  ) {
    return;
  }

  // ---- fallback: pre-20260923 servers only ----
  // The cell A started in is the cell B ends in, and vice versa; the callers' moved copies say so.
  const startA = { row_index: b.row, col_index: b.col };
  const startB = { row_index: a.row, col_index: a.col };

  // A stale row already parked in this space (a crash mid-swap) is garbage; clear it first.
  await supabase.from('binder_slots').delete().eq('page_id', fromA).eq('row_index', PARK_ROW).eq('col_index', a.col);
  await moveOne(a.id, { row_index: PARK_ROW, col_index: a.col }, 'swap (park)');
  try {
    await moveOne(b.id, { page_id: toB, ...startA }, 'swap (second pocket)');
  } catch (e) {
    await moveOne(a.id, startA, 'swap (unpark)').catch(() => undefined);
    throw e;
  }
  try {
    await moveOne(a.id, { page_id: toA, row_index: a.row, col_index: a.col }, 'swap (first pocket)');
  } catch (e) {
    // Put B back where it was, then A: the reverse of how they moved, so no step collides.
    await moveOne(b.id, { page_id: fromB, ...startB }, 'swap (undo second)').catch(() => undefined);
    await moveOne(a.id, { page_id: fromA, ...startA }, 'swap (unpark)').catch(() => undefined);
    throw e;
  }
}

/**
 * MOVE ONE POCKET to a free cell, possibly on another page. Clears a stale row at the destination
 * first (the same self-heal upsertSlot does), then one UPDATE; nothing else in the binder is
 * touched, which is what makes a cross-page drag cheap and safe.
 */
export async function moveSlotToCell(slot: DemoSlot, toPageId: string, row: number, col: number): Promise<void> {
  // The clear and the move in one transaction: if the move fails, the occupant comes back with
  // it. Separately, the clear landed and the move did not, and nothing ever put the occupant back.
  if (await tryRpc('move_slot_to_cell', { p_slot_id: slot.id, p_page_id: toPageId, p_row: row, p_col: col })) {
    return;
  }

  // ---- fallback: pre-20260923 servers only ----
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('binder_slots')
    .delete()
    .eq('page_id', toPageId)
    .eq('row_index', row)
    .eq('col_index', col)
    .neq('id', slot.id);
  if (error) throw new Error(`move (clear cell): ${error.message}`);
  await moveOne(slot.id, { page_id: toPageId, row_index: row, col_index: col }, 'move pocket');
}

export async function deleteSlot(id: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_slots').delete().eq('id', id);
  if (error) throw new Error(`delete slot: ${error.message}`);
}

/**
 * Replace a binder's entire persisted state with the given snapshot — used to re-sync a binder
 * after an undo/redo (which move between whole-state snapshots that the incremental writers can't
 * express). Upserts the binder row (so it also *restores* a binder an undo brings back), then
 * wipes its pages (slots cascade) and re-inserts the current pages + slots. Idempotent: replacing
 * to the same snapshot twice yields the same result, so it's safe to call more than once.
 */
export async function replaceBinder(binder: DemoBinder): Promise<void> {
  const supabase = requireSupabase();
  const { error: bErr } = await supabase.from('binders').upsert(binderRow(binder), { onConflict: 'id' });
  if (bErr) throw new Error(`replace binder: ${bErr.message}`);

  // WRITE FIRST, DESTROY LAST. This used to delete every page (cascading its slots) and then
  // insert the replacements, with no transaction between the two — so ANY rejected row cost the
  // user their binder. On 2026-08-29 that stopped being hypothetical: source_entry_id shipped as
  // uuid while entry ids are `lot-…` strings, every slot batch carrying a stamp was rejected with
  // 22P02, and the delete had already run. One account lost a binder's entire contents; the pages
  // survived, empty, because they had been re-inserted before the slots failed.
  //
  // PostgREST has no transaction to reach for, so the order does the work instead: park, upsert,
  // and only then prune. Nothing is deleted until the new state is already in the table, which
  // makes a rejected write a failed save rather than a data loss.
  const { data: existing, error: exErr } = await supabase
    .from('binder_pages')
    .select('id, position')
    .eq('binder_id', binder.id);
  if (exErr) throw new Error(`replace pages (read): ${exErr.message}`);
  const existingPages = (existing ?? []) as { id: string; position: number }[];

  // PARK. unique(binder_id, position) is enforced per row, so writing the new positions while the
  // old rows still hold them collides — the reason the old code deleted first. Parking at negative
  // positions is an UPDATE: it moves rows out of the way and destroys nothing, the same trick
  // reorderPages uses.
  if (existingPages.length > 0) {
    const parked = await Promise.all(
      existingPages.map((p, i) =>
        supabase.from('binder_pages').update({ position: -(i + 1) }).eq('id', p.id),
      ),
    );
    const parkErr = parked.find((r) => r.error);
    if (parkErr?.error) throw new Error(`replace pages (park): ${parkErr.error.message}`);
  }

  try {
    if (binder.pages.length > 0) {
      // Upsert, not insert: page and slot ids are stable in the store, so a page that is merely
      // moving position is UPDATED in place rather than deleted and recreated.
      const pages = binder.pages.map((page, index) => pageRow(page, binder.id, index));
      const { error: pErr } = await supabase
        .from('binder_pages')
        .upsert(pages, { onConflict: 'id' });
      if (pErr) throw new Error(`replace pages (upsert): ${pErr.message}`);

      const slots = binder.pages.flatMap((page) => page.slots.map((slot) => slotRow(slot, page.id)));
      if (slots.length > 0) {
        const parked = await parkStrays(binder.pages.map((page) => ({ id: page.id, keep: page.slots.map((slot) => slot.id) })));
        const { error: sErr } = await supabase
          .from('binder_slots')
          .upsert(slots, { onConflict: 'id' });
        if (sErr) {
          await unparkStrays(parked);
          throw new Error(`replace slots: ${sErr.message}`);
        }
      }
    }
    await writeTray(binder);
  } catch (e) {
    // Everything is still here — put the pages back where they were and let the caller hear it.
    // A failed save that leaves the binder exactly as it was is the whole point of this ordering.
    await Promise.all(
      existingPages.map((p) =>
        supabase.from('binder_pages').update({ position: p.position }).eq('id', p.id),
      ),
    );
    throw e;
  }

  // PRUNE, only now that the replacement is committed: pages that left the binder (their slots go
  // by cascade), then slots that left a page that stayed.
  const kept = new Set(binder.pages.map((p) => p.id));
  const goneIds = existingPages.filter((p) => !kept.has(p.id)).map((p) => p.id);
  if (goneIds.length > 0) {
    const { error } = await supabase.from('binder_pages').delete().in('id', goneIds);
    if (error) throw new Error(`replace pages (prune): ${error.message}`);
  }
  for (const page of binder.pages) {
    const ids = page.slots.map((slot) => slot.id);
    const query = supabase.from('binder_slots').delete().eq('page_id', page.id);
    const { error } = ids.length > 0 ? await query.not('id', 'in', `(${ids.join(',')})`) : await query;
    if (error) throw new Error(`replace slots (prune): ${error.message}`);
  }
  await pruneTray(binder);
}

/** Every tray row of a binder, in one delete. */
/** Cards straight into the tray (MIC-017 hand: "fill the hand" from a search or a suggestion). */
export async function insertTraySlots(binderId: string, slots: readonly DemoSlot[]): Promise<void> {
  if (slots.length === 0) return;
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_slots').insert(slots.map((slot) => slotRow(slot, null, binderId)));
  if (error) throw new Error(`add to tray: ${error.message}`);
}

export async function clearTray(binderId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_slots').delete().eq('binder_id', binderId);
  if (error) throw new Error(`clear tray: ${error.message}`);
}

/**
 * The tray as the snapshot has it: upsert what is there, and (after) delete what is not. A binder
 * that never had a tray (`tray` absent) writes nothing and prunes nothing, so a snapshot taken on
 * a database without the tray migration cannot fail on a column it has never heard of.
 */
async function writeTray(binder: DemoBinder): Promise<void> {
  if (!binder.tray || binder.tray.length === 0) return;
  const supabase = requireSupabase();
  const rows = binder.tray.map((slot) => slotRow(slot, null, binder.id));
  const { error } = await supabase.from('binder_slots').upsert(rows, { onConflict: 'id' });
  if (error) throw new Error(`replace tray: ${error.message}`);
}

async function pruneTray(binder: DemoBinder): Promise<void> {
  if (!binder.tray) return;
  const supabase = requireSupabase();
  const ids = binder.tray.map((slot) => slot.id);
  const query = supabase.from('binder_slots').delete().eq('binder_id', binder.id);
  const { error } = ids.length > 0 ? await query.not('id', 'in', `(${ids.join(',')})`) : await query;
  if (error) throw new Error(`replace tray (prune): ${error.message}`);
}

/**
 * WRITE PART OF A BINDER: its row if `meta`, and exactly the pages named — upserted in place with
 * their slots, then only THOSE pages' slots pruned. For an undo or redo that left the page list
 * alone (see diffSnapshots), so nothing outside what changed is ever touched: an untouched page
 * cannot be overwritten from a stale copy, which is what the whole-binder write allowed.
 *
 * Positions are written as they stand; the caller guarantees the page list (ids and order) is
 * unchanged, so no position can collide and nothing needs parking.
 */
export async function replaceBinderPages(binder: DemoBinder, pageIds: string[], meta: boolean, tray = false): Promise<void> {
  const supabase = requireSupabase();
  if (meta) {
    const { error } = await supabase.from('binders').upsert(binderRow(binder), { onConflict: 'id' });
    if (error) throw new Error(`replace binder: ${error.message}`);
  }
  const wanted = new Set(pageIds);
  const pages = binder.pages.map((page, index) => ({ page, index })).filter(({ page }) => wanted.has(page.id));
  // A pocket moving between a page and the tray changes both; the pages are written first so the
  // row exists on its page before the tray prune could see it as gone, and the tray prune runs
  // last for the same reason in the other direction (the row is already a tray row by then).
  if (pages.length === 0) {
    if (tray) {
      await writeTray(binder);
      await pruneTray(binder);
    }
    return;
  }
  const { error: pErr } = await supabase
    .from('binder_pages')
    .upsert(pages.map(({ page, index }) => pageRow(page, binder.id, index)), { onConflict: 'id' });
  if (pErr) throw new Error(`replace pages (upsert): ${pErr.message}`);
  const slots = pages.flatMap(({ page }) => page.slots.map((slot) => slotRow(slot, page.id)));
  if (slots.length > 0) {
    const parked = await parkStrays(pages.map(({ page }) => ({ id: page.id, keep: page.slots.map((slot) => slot.id) })));
    const { error: sErr } = await supabase.from('binder_slots').upsert(slots, { onConflict: 'id' });
    if (sErr) {
      await unparkStrays(parked);
      throw new Error(`replace slots: ${sErr.message}`);
    }
  }
  if (tray) await writeTray(binder);
  // Prune only within the pages written, and only after their new state is in the table.
  for (const { page } of pages) {
    const ids = page.slots.map((slot) => slot.id);
    const query = supabase.from('binder_slots').delete().eq('page_id', page.id);
    const { error } = ids.length > 0 ? await query.not('id', 'in', `(${ids.join(',')})`) : await query;
    if (error) throw new Error(`replace slots (prune): ${error.message}`);
  }
  if (tray) await pruneTray(binder);
}

/**
 * Persist a page reordering by writing the new `position` of each page. Done in two phases —
 * park every page at a distinct negative position, then set the final 0..n-1 — so the
 * `unique(binder_id, position)` constraint is never violated mid-update. `orderedPageIds` is the
 * binder's full page list in its new order.
 */
export async function reorderPages(binderId: string, orderedPageIds: string[]): Promise<void> {
  const supabase = requireSupabase();
  const park = await Promise.all(
    orderedPageIds.map((id, i) =>
      supabase.from('binder_pages').update({ position: -(i + 1) }).eq('id', id).eq('binder_id', binderId),
    ),
  );
  const parkErr = park.find((r) => r.error);
  if (parkErr?.error) throw new Error(`reorder pages (park): ${parkErr.error.message}`);

  const set = await Promise.all(
    orderedPageIds.map((id, i) =>
      supabase.from('binder_pages').update({ position: i }).eq('id', id).eq('binder_id', binderId),
    ),
  );
  const setErr = set.find((r) => r.error);
  if (setErr?.error) throw new Error(`reorder pages (set): ${setErr.error.message}`);
}

// --- likes -----------------------------------------------------------------

/** One person who liked a binder (for the owner's "who liked" list). */
export interface Liker {
  userId: string;
  /** null when the liker's profile is private or has no username (shown as "Someone"). */
  username: string | null;
  createdAt: string;
}

/**
 * Total likes for a binder. Goes through the `binder_like_count` RPC (SECURITY DEFINER) so it
 * works for anonymous public viewers, who can't read individual `binder_likes` rows under RLS.
 */
export async function fetchLikeCount(binderId: string): Promise<number> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('binder_like_count', { p_binder_id: binderId });
  if (error) throw new Error(`like count: ${error.message}`);
  return (data as number | null) ?? 0;
}

/** Whether `userId` has already liked this binder (RLS lets a user read their own like row). */
export async function hasLiked(binderId: string, userId: string): Promise<boolean> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from('binder_likes')
    .select('binder_id')
    .eq('binder_id', binderId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(`like state: ${error.message}`);
  return !!data;
}

/** Like a binder as the current user. `user_id`/`created_at` default in the DB (auth.uid()/now()). */
export async function likeBinder(binderId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from('binder_likes').insert({ binder_id: binderId });
  if (error) throw new Error(`like: ${error.message}`);
}

/** Remove the current user's like from a binder. */
export async function unlikeBinder(binderId: string, userId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from('binder_likes')
    .delete()
    .eq('binder_id', binderId)
    .eq('user_id', userId);
  if (error) throw new Error(`unlike: ${error.message}`);
}

/**
 * Everyone who liked a binder, most recent first — for the owner's "who liked" view (RLS lets the
 * owner read all like rows on their own binder). Resolves each liker's username in a second
 * query; a liker whose profile is private surfaces as `null` (the UI shows "Someone").
 */
export async function fetchLikers(binderId: string): Promise<Liker[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from('binder_likes')
    .select('user_id, created_at')
    .eq('binder_id', binderId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`likers: ${error.message}`);
  const rows = (data ?? []) as { user_id: string; created_at: string }[];
  if (rows.length === 0) return [];

  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data: profs, error: pErr } = await supabase
    .from('profiles')
    .select('id, username, is_public')
    .in('id', ids);
  if (pErr) throw new Error(`likers profiles: ${pErr.message}`);
  const byId = new Map(
    ((profs ?? []) as { id: string; username: string | null; is_public: boolean }[]).map((p) => [p.id, p]),
  );
  return rows.map((r) => {
    const p = byId.get(r.user_id);
    return {
      userId: r.user_id,
      username: p && p.is_public ? (p.username ?? null) : null,
      createdAt: r.created_at,
    };
  });
}

/**
 * Featured binders: the top public binders by likes received in the last rolling 3 days. The
 * `featured_binders` RPC (SECURITY DEFINER, excludes private profiles) returns the ranking; we
 * then load those binders' pages/slots via the public read path and re-attach each one's author
 * name + like count, preserving the RPC's order. Returns [] when nothing qualifies.
 */
export async function fetchFeaturedBinders(limit = 12): Promise<DemoBinder[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('featured_binders', { p_limit: limit });
  if (error) throw new Error(`featured: ${error.message}`);
  const ranked = (data ?? []) as RankedBinderRow[];
  if (ranked.length === 0) return [];
  // Community binders first. The house's own binders out-like everyone by seniority, which would
  // make this shelf a permanent showcase of the project's work instead of its members'.
  const binders = await hydrateRankedBinders(demoteHouseAccounts(ranked));
  return binders.map((binder) => ({ ...binder, isFeatured: true }));
}

/**
 * Shared hydration for vote-ranked RPC rows (featured_binders / search_binders /
 * contest_leaderboard all return this shape): load the ranked ids' pages/slots via the public
 * read path and re-attach author + like count, preserving the RPC's order. Rows whose binder
 * vanished or went private between the ranking and the fetch are dropped.
 */
export interface RankedBinderRow {
  binder_id: string;
  like_count: number;
  author_name: string | null;
  /** When the binder went public (else when it was made). Half of the paging cursor. */
  made_public_at?: string | null;
  /** Pages a visitor can see. Present on rankings that describe a tile. */
  page_count?: number | null;
  /** The one page a tile draws: the first public page holding anything. Null when none is public. */
  face_page_id?: string | null;
  /** search_binder_pages_by_cards: the 1-based public page numbers that matched. */
  match_pages?: number[] | null;
  /** search_binder_pages_by_cards: the ranking score (best page's share). Read by the search lab. */
  score?: number | null;
  /** search_binder_pages_by_cards: how many of the search's cards the binder holds. */
  hits?: number | null;
}

/** Where a list left off: the last ranked row. Opaque to callers; hand it back for the next page. */
export interface BinderListCursor {
  likes: number;
  at: string;
  id: string;
}

export interface BinderListPage {
  binders: DemoBinder[];
  /** Null when this page was the last. */
  next: BinderListCursor | null;
}

/** How many tiles a public list asks for at a time. A page size, not a wall: see `next`. */
export const BINDER_LIST_PAGE = 24;

function cursorAfter(rows: RankedBinderRow[], limit: number): BinderListCursor | null {
  const last = rows[rows.length - 1];
  // Fewer rows than were asked for means the list is finished. A row without a time cannot be
  // continued from (an older function that does not return one), so the list ends there too.
  if (!last || rows.length < limit || !last.made_public_at) return null;
  return { likes: Number(last.like_count), at: last.made_public_at, id: last.binder_id };
}

/**
 * A LIST TILE LOADS ONE PAGE, NOT THE BINDER (2026-09-20). Measured before this: forty tiles
 * pulled 425 pages and 3,475 pockets, 2.6 MB and most of a second, to draw one page each. The
 * rankings now name the page a tile draws (`face_page_id`) and the real page count, so this asks
 * for exactly those pages. The result is a TILE: `pages` holds that one page and `pageCount` the
 * truth. Nothing opens a binder from a tile; the viewer always fetches it whole.
 *
 * A ranking that names no face page (the contest leaderboard, or an older function) still gets
 * whole binders, exactly as before.
 */
export async function hydrateRankedBinders(rows: RankedBinderRow[]): Promise<DemoBinder[]> {
  if (rows.length === 0) return [];
  const supabase = requireSupabase();
  const ids = rows.map((r) => r.binder_id);
  const asTiles = rows.every((r) => r.face_page_id !== undefined);
  const faceIds = rows.map((r) => r.face_page_id).filter((id): id is string => !!id);

  let query = supabase.from('binders').select('*, binder_pages(*, binder_slots(*))').in('id', ids);
  // A filter on the EMBEDDED pages: it narrows which pages come back, never which binders.
  if (asTiles) query = query.in('binder_pages.id', faceIds);
  const { data: binders, error } = await query.order('position', {
    referencedTable: 'binder_pages',
    ascending: true,
  });
  if (error) throw new Error(`hydrate binders: ${error.message}`);
  const byId = new Map(((binders ?? []) as unknown as BinderRowIn[]).map((b) => [b.id, b]));
  return rows.flatMap((r) => {
    const row = byId.get(r.binder_id);
    if (!row) return []; // vanished or went private between the ranking and the fetch
    return [
      {
        ...mapBinder(row),
        authorName: r.author_name ?? undefined,
        likeCount: Number(r.like_count),
        ...(asTiles && r.page_count != null ? { pageCount: Number(r.page_count) } : {}),
        ...(r.match_pages?.length ? { matchPages: r.match_pages.map(Number) } : {}),
      },
    ];
  });
}

/**
 * Search ALL public binders (the Discover page) by title, description, or owner @username. The
 * `search_binders` RPC (SECURITY DEFINER, gated on is_public + a public owner profile, excluding
 * archived/demo binders) returns the ranking; an empty query yields the most-liked public binders.
 * We hydrate the ranked ids' pages/slots via the public read path and re-attach author + like
 * count, preserving the RPC's order — identical shape to fetchFeaturedBinders. Returns [] for none.
 */
export async function searchBindersPage(
  query: string,
  opts: { limit?: number; after?: BinderListCursor | null } = {},
): Promise<BinderListPage> {
  const supabase = requireSupabase();
  const limit = opts.limit ?? BINDER_LIST_PAGE;
  const { data, error } = await supabase.rpc('search_binders', {
    p_query: query,
    p_limit: limit,
    ...(opts.after
      ? { p_after_likes: opts.after.likes, p_after_at: opts.after.at, p_after_id: opts.after.id }
      : {}),
  });
  if (error) throw new Error(`search binders: ${error.message}`);
  const rows = (data ?? []) as RankedBinderRow[];
  return { binders: await hydrateRankedBinders(rows), next: cursorAfter(rows, limit) };
}

/** The first page of a search, as a plain list. */
export async function searchBinders(query: string, limit = 40): Promise<DemoBinder[]> {
  return (await searchBindersPage(query, { limit })).binders;
}

/** Discover's ordering for the main "Public binders" section. */
export type DiscoverSort = 'recent' | 'likes';

/**
 * The house account. It publishes plain reference binders (ordinary cards, little or no art),
 * which are worth keeping browsable but not worth putting ahead of real people's work, so
 * Discover gives them their own section at the bottom and leaves them out of the main one.
 */
export const OFFICIAL_AUTHOR = 'michimaker';

export interface DiscoverOptions {
  limit?: number;
  /** Leave out entries of this contest (they have their own feed above). */
  excludeContest?: string;
  /** Only this @username. */
  author?: string;
  /** Everything except this @username. */
  excludeAuthor?: string;
}

/**
 * Public binders for the Discover page, ordered by when they were made public or by likes.
 * Backed by the `discover_binders` RPC, which carries the same visibility gate as
 * `search_binders`.
 *
 * FALLS BACK when the RPC is absent or has an older signature (PGRST202 — the migration has not
 * reached this project yet). An unfiltered call degrades to the most-liked binders via
 * `search_binders`, which is what Discover showed before any of this existed. An AUTHOR-scoped
 * call cannot degrade that way — `search_binders` has no author filter, and returning everyone's
 * binders under a section headed with one person's name would be a lie — so it returns nothing
 * and the caller drops the section.
 */
export async function fetchDiscoverPage(
  sort: DiscoverSort,
  opts: DiscoverOptions & { after?: BinderListCursor | null } = {},
): Promise<BinderListPage> {
  const supabase = requireSupabase();
  const limit = opts.limit ?? BINDER_LIST_PAGE;
  const { data, error } = await supabase.rpc('discover_binders', {
    p_sort: sort,
    p_limit: limit,
    p_contest: opts.excludeContest ?? null,
    p_author: opts.author ?? null,
    p_exclude_author: opts.excludeAuthor ?? null,
    ...(opts.after
      ? { p_after_likes: opts.after.likes, p_after_at: opts.after.at, p_after_id: opts.after.id }
      : {}),
  });
  if (error) {
    if (error.code === 'PGRST202') {
      return { binders: opts.author ? [] : await searchBinders('', limit), next: null };
    }
    throw new Error(`discover binders: ${error.message}`);
  }
  const rows = (data ?? []) as RankedBinderRow[];
  return { binders: await hydrateRankedBinders(rows), next: cursorAfter(rows, limit) };
}

/**
 * Discover's ranking as ROWS only (no binder faces loaded): who made each public binder, its likes
 * and when it went public. Makers group these (data/makers). Empty when the RPC fails.
 */
export async function fetchDiscoverRows(sort: DiscoverSort, total = 300): Promise<RankedBinderRow[]> {
  // The RPC returns at most 100 a call: follow its cursor until `total` or the end.
  const out: RankedBinderRow[] = [];
  let after: BinderListCursor | null = null;
  while (out.length < total) {
    const { data, error } = await requireSupabase().rpc('discover_binders', {
      p_sort: sort,
      p_limit: 100,
      p_contest: null,
      p_author: null,
      p_exclude_author: null,
      ...(after ? { p_after_likes: after.likes, p_after_at: after.at, p_after_id: after.id } : {}),
    });
    if (error) break;
    const rows = (data ?? []) as RankedBinderRow[];
    out.push(...rows);
    after = cursorAfter(rows, 100);
    if (!after) break;
  }
  return out;
}

/** The first page of Discover, as a plain list. */
export async function fetchDiscoverBinders(
  sort: DiscoverSort,
  opts: DiscoverOptions = {},
): Promise<DemoBinder[]> {
  return (await fetchDiscoverPage(sort, { ...opts, limit: opts.limit ?? 40 })).binders;
}

/**
 * DISCOVER BY CARDS (MIC-017 piece 8): public binders ranked by how much of each one the given
 * cards fill (search_binders_by_cards). The caller turns a name, a theme or a colour into card ids
 * on the card server first. Returns null when the RPC is not on this project yet (PGRST202) or
 * fails, so Discover falls back to its title/creator search.
 */
export async function searchBindersByCardsRows(cardIds: readonly string[], limit = 40): Promise<RankedBinderRow[] | null> {
  if (!cardIds.length) return [];
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('search_binders_by_cards' as never, { p_card_ids: cardIds.slice(0, 2000), p_limit: limit } as never);
  if (error) return null;
  return (data ?? []) as RankedBinderRow[];
}

/**
 * DISCOVER BY PAGES (MIC-017 piece 8, owner 2026-11-11): public binders whose PAGES the given cards
 * fill, each card weighted by a share (a colour: how much of its art is that colour). A page
 * matches at `minShare` of its filled pockets; each binder comes back with its matching page
 * numbers (matchPages) and shows its best matching page. Falls back to the binder-only ranking
 * (no matchPages) until search_binder_pages_by_cards is on this project.
 */
export async function searchBinderPagesByShares(
  cardIds: readonly string[],
  shares: readonly number[],
  /** floor: a page's share is averaged over at least this many pockets (p_floor). */
  opts: { minShare: number; minCards: number; limit?: number; floor?: number },
): Promise<RankedBinderRow[] | null> {
  if (!cardIds.length) return [];
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('search_binder_pages_by_cards' as never, {
    p_card_ids: cardIds.slice(0, 20000),
    p_shares: shares.slice(0, 20000),
    p_min_share: opts.minShare,
    p_min_cards: opts.minCards,
    p_rank: 'page',
    p_limit: opts.limit ?? 60,
    ...(opts.floor ? { p_floor: opts.floor } : null),
  } as never);
  if (error) return searchBindersByCardsRows(cardIds.slice(0, 2000), opts.limit ?? 60);
  return (data ?? []) as RankedBinderRow[];
}

/**
 * DISCOVER'S ONE SEARCH (owner, 2026-11-11): any query (a Pokémon, a theme or scene, an art style,
 * set:, the full grammar) runs in full on the server and comes back as the public binders its
 * cards fill most (the discover-search edge function), as ranked ROWS: the screen loads each
 * binder's tile a carousel page at a time (hydrateRankedBinders). Everyone gets it.
 * Null when the function is not deployed or fails, so the caller falls back.
 */
export async function discoverByQuery(
  rpcBody: Record<string, unknown>,
  /** The search lab's ear (MIC-080): why the answer is null. Discover passes nothing. */
  onError?: (message: string) => void,
): Promise<RankedBinderRow[] | null> {
  try {
    const { data, error } = await requireSupabase().functions.invoke<{ rows?: RankedBinderRow[] }>('discover-search', { body: { rpc: rpcBody } });
    if (error || !data || !Array.isArray(data.rows)) {
      onError?.(error ? `discover-search: ${error.message}` : 'discover-search: no rows in the answer');
      return null;
    }
    return data.rows;
  } catch (e) {
    onError?.(e instanceof Error ? e.message : String(e));
    return null;
  }
}
