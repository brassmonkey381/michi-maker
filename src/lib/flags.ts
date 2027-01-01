/**
 * THE FEATURE FLAG REGISTRY (MIC-017). One line per redesign piece:
 *   'off'   hidden from everyone
 *   'dev'   shown only to a browser in dev mode (`?dev=1`, lib/devMode)
 *   'live'  shown to everyone. "Make <piece> live" = change its word here and ship.
 * Gate UI with `flag('name')`; a name not listed here is a type error.
 * A flag hides UI only: see the HARD RULE in lib/devMode and docs/DEV-FLAGS.md.
 */
import { flagOn, type FlagState } from '@/lib/devFlagRules';
import { DEV_MODE } from '@/lib/devMode';

export const FLAGS = {
  // MIC-017 redesign pieces (owner's picks, 2026-11-10)
  'side-nav': 'live',
  'pockets-sleeves': 'dev',
  'binder-book': 'live',
  'editor-hand': 'live',
  // Phone: pages turn by swipe (editing too) with small arrows over the page's edges; the page
  // strip is a Settings toggle, off by default (owner 2026-11-10).
  'phone-nav': 'live',
  // MIC-034: page and binder names and descriptions fill themselves from the cards until the
  // owner edits or keeps one (owner 2026-11-10). Needs the name-lock migration (20261110120000).
  'auto-names': 'live',
  // MIC-017 piece 5: Browse's compact header + theme dice + round-1 layout, the phone thumb dock,
  // results as binder pages, and no-results that explain (owner's picks, 2026-11-09/10).
  'browse-dock': 'live',
  // Every button whose action takes a moment shows it and takes no second press (owner 2026-11-10).
  'busy-buttons': 'live',
  // MIC-017 piece 6: My Binders gets a Grid / Shelf switch (grid the default, each viewer's choice
  // remembered on the device) and a quiet empty shelf (owner 2026-11-10: "shelf toggle").
  'mybinders-shelf': 'live',
  // MIC-017 piece 7: /new-binder as a conversation; page one builds beside it.
  // OFF (owner, 2026-11-11: "I don't think I chose a chat wizard for the ftue. I liked our simple
  // wizard"): the chat came from the build order, not a pick. ?dev shows the simple wizard again.
  'newbinder-chat': 'off',
  // MIC-017 piece 8: Discover ranks binders by how much of them a search's cards fill, searches by
  // colour and theme, and has a Binders | Makers switch.
  'discover-v2': 'live',
  // MIC-017 piece 9: the Share sheet leads with Instagram (story / square / page + caption), a QR
  // code (and a printable QR card) and the page picture.
  'share-minimal': 'live',
  // MIC-017 piece 10: the page-limit offer shows your own binder's next page; /plans as membership
  // cards. UI only: the same offers, checkout and prices.
  'plans-context': 'live',
  // MIC-017 piece 11: a profile is a holo collector card with three featured cards (needs the
  // additive profiles.featured_card_ids column, migration 20261110160000; fails soft without it).
  'profile-card': 'live',
  // MIC-017 piece 12: a complete or master set as a checklist binder (gaps labelled with number,
  // name and price) with the completion bar and the price to finish.
  'setbinders-build': 'live',
  // MIC-017 piece 13: Vote becomes a roadmap board (up for votes / being built / shipped), and
  // the daily puzzle's heading gets its colour.
  'play-board': 'dev',
  // MIC-017 piece 14: the How-To index is pictures first, titles only (owner: less text, bigger
  // pictures).
  'learn-clean': 'live',
  // MIC-017 B2-A: Home opens on your last binder ("Keep going") with New binder / My binders /
  // Discover, and featured binders as a grid (owner pick 2026-11-11).
  'home-first': 'live',
  // MIC-017 B1-A (owner pick 2026-11-11, "Michi first run A"): the same two wizard steps; a guest
  // over the page limit gets a note instead of a stop; then a reveal of page one; then the editor
  // with one tip.
  'firstrun-a': 'dev',
  // MIC-017 B4-A: the account sheet as a compact card, Create account | Sign in tabs at the top,
  // sized to its content so everything shows without scrolling (owner pick 2026-11-11).
  'auth-compact': 'live',
  // MIC-017 B5-A: the editor's Settings split into "This binder" | "My view" tabs.
  'settings-tabs': 'live',
  // MIC-045 UI revamp (owner approved all six mock-ups, 2026-11-16; TRI-006 board). Each needs
  // tcgscan-ui v0.14.
  // M6: one overlay system. Confirm dialogs on the kit Dialog (X, consequence block, equal
  // buttons, danger tint), DialogCard with an X and a bottom sheet on a phone, toasts in four tones.
  'ui-overlays': 'live',
  // MIC-086: one modal for the whole site (ModalShell + ModalParts); Share and Print remade on it.
  // 'dev' so ?dev=1 shows the new ones and everyone else keeps today's (owner compares side by side).
  'modal-shell': 'dev',
  // M1: the account sheet keeps the guest's binder in view (thumbnail + three perks), Google first,
  // labelled fields, an X instead of "Close".
  'auth-keep': 'live',
  // M2: the desktop pocket menu as one anchored pop-over of 3x3 tiles, no "More" step.
  'pocket-popover': 'live',
  // M3: not found / private / signed out / failed as one StatePanel inside the shell.
  'state-panel': 'live',
  // M4: Set Binders builder in numbered steps with a live checklist preview beside it.
  'setbinders-preview': 'live',
  // M5: a card added to the hand says so with its picture, the hand count and Undo.
  'toast-v2': 'live',
  // MIC-126 (owner picks 2026-12-30; first behind ?dev=1, live since 2027-01-01): the starter guide's step one
  // carries Fill this page and a Later, the account ask is step two, a look-alike swap is step
  // three, every guide card is centred, and a wizard binder arrives with the fill styles open.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'starter-guide-v2': 'live',
  // MIC-126 (owner, 2026-12-30: "5 per type, 10 total"): a free account gets 5 tries of each
  // counted search (5 Find similar + 5 fills) instead of 3, and no toast counts or advertises them. The count lives on the device and the profile only; no server caps it.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'free-tries-v2': 'live',
  // MIC-130: the pick-3 wizard says Pick, and on a desktop the three picks show at card size.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'pick3-queue': 'live',
  // MIC-132 (owner, 2026-12-30): a brand-new account that has not opened the wizard or a binder
  // editor on this browser lands in the wizard after sign-up; one that has goes home; inside the
  // wizard, a binder or a plan checkout they stay. The sign-up tracking is live regardless.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'signup-wizard': 'live',
  // MIC-131: the builder's live preview draws each pocket on its art-window mat, and "Art window,
  // white" builds on white paper with black ink (off, white builds as black, as before).
  'collect-preview-mats': 'dev',
  // MIC-133 (owner pick 2026-12-30: look C): the wizard opens on a dark stage that leads with Pick 3
  // (headline, white button, a fan of three cards), the other starts as a list below; the pick-3
  // head sits on the same dark band. Off, the plain "What kind of binder?" list.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'wizard-dark-start': 'live',
  // MIC-134 (owner 2026-12-31: behind ?dev=1 first; live 2027-01-01): on a phone every sheet sits above the
  // keyboard (hooks/use-keyboard-box) and the sign-in boxes are 16 px. Off: today's keyboard inset.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'keyboard-box': 'live',
  // MIC-135 (owner 2026-12-31): a card's Fill page previews each fill as a picture of the page (the
  // Complete this page look), with Language, card style and type behind one Filters control.
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'fill-previews': 'live',
  // MIC-126 phone QA (Triage 2026-12-31): 44 px Cancel / Back on the wizard and a bigger pick-3
  // queue on a phone. (The guide's one-line strip on a phone rides starter-guide-v2.)
  // LIVE for everyone (owner 2027-01-01, MIC-126 go-live).
  'phone-qa-fixes': 'live',
  // MIC-137 (owner 2026-12-31: "behind dev=1"): Match a picture. A picture's colours, what is in
  // it and how it is drawn find cards; doors in the colour search sheet and the wizard, web and
  // Pokemon only. The art-match function answers only its tester list until go-live.
  'art-match': 'dev',
} as const satisfies Record<string, FlagState>;

export type FlagName = keyof typeof FLAGS;

/** Whether the piece shows for this visitor. Constant for the page load. */
export function flag(name: FlagName): boolean {
  return flagOn((FLAGS as Record<string, FlagState>)[name], DEV_MODE);
}

export { DEV_MODE };
