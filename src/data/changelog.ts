/**
 * The public changelog behind `/whats-new`: what shipped, in the user's language, grouped by
 * date, newest first.
 *
 * HOW TO UPDATE IT, step by step (finding what landed, dating it from git, the sister-app
 * switch): docs/WHATS-NEW.md. The rules below are about the WRITING.
 *
 * HOUSE RULES for entries, so the page stays worth reading:
 *   - User-facing outcomes only. "Binders start out public once you turn sharing on", never
 *     "refactored the provenance gate". If a change has no visible effect, it does not belong.
 *   - Honest about scope: if existing data is untouched, say so; if a feature needs a plan or an
 *     account, say so.
 *   - One entry per batch, dated by the day its last change was COMMITTED to the branch, not
 *     the day it was pushed or promoted. Append at the TOP; the page renders this array in order.
 *   - EVERY ITEM SAYS WHICH PRODUCTS IT LANDED IN. The page is the changelog for michi-maker
 *     AND for TCGScan, and a reader who only uses one of them filters the other out. Plenty of
 *     what ships is genuinely both, because the two share a browse kit and a card catalogue;
 *     those list both products rather than being written twice or quietly filed under one.
 *   - TAG EVERY ITEM: kind (new, better, fix) and area. The tags are how the page is read; the
 *     prose is for the one item in ten the reader stops on. Mark `big` on at most two or three
 *     items in a release, and never on a fix.
 *   - NEVER CLAIM MORE THAN SHIPPED. "Everywhere", "every" and "always" are almost always wrong:
 *     a rename that reached one screen, a badge that needs a setting turned on, a picker that
 *     appears for a sixth of cards. Say where it works. A changelog that overstates is worse than
 *     no changelog, because the reader finds out by being disappointed.
 *   - Plain punctuation. No em-dashes, no decorative emoji.
 *   - PINNED IS CURATED, AND SMALL. `pinned: true` puts an item on the short list the page shows
 *     under Pinned. The owner picks them. Do not pin on your own initiative, and do not let one go
 *     stale: see the note on the field.
 *   - ONE OR TWO SENTENCES PER ITEM. Nobody reads a changelog the way it was written; they scan
 *     it for the one line that affects them. A paragraph explaining the reasoning behind a change
 *     buries the four other items next to it. Say what changed and what the reader should do, and
 *     let the ones who want the story ask.
 */

/**
 * The two things a reader might be here about. The web app where binders are built, and the phone
 * app that scans cards into a collection. They share an account, a catalogue and a browse kit, so
 * a good deal of what ships touches both.
 */
export type ChangelogProduct = 'michi' | 'tcgscan';

/** In the order the filter shows them, with the names used in the products' own copy. */
export const CHANGELOG_PRODUCTS: { id: ChangelogProduct; label: string }[] = [
  { id: 'michi', label: 'michi-maker' },
  { id: 'tcgscan', label: 'TCGScan' },
];

/**
 * WHAT KIND OF CHANGE IT IS. Three, because three is the most a reader will hold while scanning,
 * and because every change really is one of these: something that was not there before, something
 * that was there and got better, or something that was broken.
 */
export type ChangeKind = 'new' | 'better' | 'fix';

export const CHANGE_KINDS: { id: ChangeKind; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'better', label: 'Improved' },
  { id: 'fix', label: 'Fixed' },
];

/**
 * WHERE IN THE PRODUCTS IT LANDED. Named for the part of the app a reader would say they were in,
 * not for the code that changed: someone looking for "did scanning get better" should not have to
 * know that scanning, review and sessions are three different screens.
 */
export type ChangeArea =
  | 'binders'
  | 'browse'
  | 'scanning'
  | 'collection'
  | 'sharing'
  | 'account'
  | 'cards';

export const CHANGE_AREAS: Record<ChangeArea, string> = {
  binders: 'Binders',
  browse: 'Browse',
  scanning: 'Scanning',
  collection: 'Collection',
  sharing: 'Sharing',
  account: 'Account',
  cards: 'Cards and prices',
};

export interface ChangelogItem {
  head: string;
  body: string;
  /**
   * Which products this landed in. Usually one. A change to the shared browse kit or to the card
   * catalogue lands in BOTH, and saying so once beats writing it twice: a reader filtering to one
   * product still sees it, and a reader with both filters on does not read it twice.
   */
  products: ChangelogProduct[];
  kind: ChangeKind;
  area: ChangeArea;
  /**
   * One of the few things worth stopping for. Kept SCARCE on purpose: at most two or three a
   * release, and never a fix. If everything is a headline the page is a wall again, which is
   * exactly what this flag exists to prevent.
   */
  big?: boolean;
  /**
   * ON THE PINNED LIST: the short, hand-picked set the page shows when a reader presses Pinned,
   * with every other filter set aside. Not the same thing as `big`. `big` says "this was the
   * headline of its week"; `pinned` says "if someone reads sixteen things about this product,
   * this is one of them", which is a claim about the WHOLE history and is the owner's to make.
   * Keep it to roughly twenty: past that it is just the changelog again. And keep a pinned item
   * TRUE: it is read long after its date, so when a plan or a price it names changes, its words
   * are brought up to date (the date stays).
   */
  pinned?: boolean;
  /**
   * FEATURED (owner, 2026-09-21): the tier above pinned. A handful of items, hand-picked, that
   * the page lifts OUT of their dated batch into a card of their own at the very top, whatever
   * the date and whatever the recency window, with a bigger head and the loudest ground on the
   * page. Featured implies pinned (the test holds it to that). At most FOUR (owner, 2026-11-18:
   * "make the max 4 FEATURED"), and the test caps it there: the third tier only means something
   * while it is the smallest.
   */
  featured?: boolean;
}

export interface ChangelogEntry {
  /** ISO date: the day the batch's last change was committed. */
  date: string;
  /** Short name for the batch. */
  title: string;
  items: ChangelogItem[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    // MIC-097 Share panel, MIC-096 puzzle art (the 50 puzzles to come were fixed 2026-12-22).
    date: '2026-12-22',
    title: 'A tidier Share panel',
    items: [
      {
        products: ['michi'],
        head: 'A shorter Share panel',
        kind: 'better',
        area: 'sharing',
        body: 'Share now fits on about one screen: one page grid for hiding pages or picking the two the link preview shows, the backdrop right above the link, and Share, Quick look and Download in one row.',
      },
      {
        products: ['michi'],
        head: 'Each Daily Puzzle shows a picture once',
        kind: 'fix',
        area: 'binders',
        body: 'Puzzles from now on no longer show two prints of the same card art on one page.',
      },
    ],
  },
  {
    // MIC-093 Pokemon pages (live for everyone, linked from /sets and Set Binders), MIC-091 several
    // Pokemon + Add all (kit 0.9.105), MIC-095 What to collect / How complete, MIC-092 Art window panel.
    // Featured rotation proposed 2026-12-24 (MIC-101): the Pokemon pages take Want and Trade's card.
    date: '2026-12-21',
    title: 'A page for every Pokémon, and Master sets',
    items: [
      {
        products: ['michi'],
        head: 'A page for every Pokémon',
        kind: 'new',
        area: 'browse',
        big: true,
        pinned: true,
        featured: true,
        body: 'michi-maker.com/pokemon has a page for each of the 1,025 Pokémon with every one of its cards, in English and Japanese. “Make this binder” opens Set Binders ready to build it.',
      },
      {
        products: ['michi'],
        head: 'Set Binders: What to collect, then How complete',
        kind: 'better',
        area: 'binders',
        big: true,
        body: 'Pick a set, a series, Pokémon, an evolution line or the living Pokédex, then Complete (one of each card) or Master (every print, with reverse holos, 1st Edition and the Poké Ball and Master Ball patterns in their own pockets).',
      },
      {
        products: ['michi'],
        head: 'Several Pokémon in one Set Binder',
        kind: 'new',
        area: 'binders',
        body: 'Add more than one Pokémon or evolution line as name chips. Each one starts its own page unless you turn that off.',
      },
      {
        products: ['michi'],
        head: '“Add all” from a search',
        kind: 'new',
        area: 'browse',
        body: 'Search results have an “Add all N to binder” button. In a binder it asks whether they go in your hand or at the back of the binder, up to your plan’s page limit, with one Undo.',
      },
      {
        products: ['michi'],
        head: 'The Art window panel fits a phone',
        kind: 'better',
        area: 'binders',
        body: 'The panel stays open while you pick, folds into three groups, and a small picture across a page can now Stretch to fill.',
      },
    ],
  },
  {
    // MIC-090 New binder first; MIC-089 /sets counts (12-06) folded in.
    date: '2026-12-17',
    title: 'New binder comes first',
    items: [
      {
        products: ['michi'],
        head: '“New binder” is the first tile again',
        kind: 'better',
        area: 'binders',
        body: 'On My Binders the New binder tile is first on page 1 whatever the sort, and “+ New binder” is back in the header.',
      },
      {
        products: ['michi'],
        head: 'Correct card counts on six set planners',
        kind: 'fix',
        area: 'browse',
        body: 'Six pages on michi-maker.com/sets counted the wrong number of cards and pages. They now match the set.',
      },
    ],
  },
  {
    // 11-26 to 11-29, after the Nov 26 batch: phone hand (MIC-017), lists as card grids (MIC-041),
    // BUILT! stamp (MIC-085), bug hunt 2026-11-29 fixes members notice, print return (MIC-084).
    date: '2026-11-29',
    title: 'Bigger cards in the phone hand, and lists as cards',
    items: [
      {
        products: ['michi'],
        head: 'Bigger cards in the phone hand',
        kind: 'better',
        area: 'binders',
        body: 'On a phone the hand shows 4 cards at a time at about twice the size. Turn it with the arrows over the cards or a sideways swipe.',
      },
      {
        products: ['michi'],
        head: 'Want and Trade as a card grid',
        kind: 'better',
        area: 'collection',
        body: 'My lists and the Want and Trade lists on a profile now show the cards themselves, with search, sort and filters, and more load as you scroll.',
      },
      {
        products: ['michi'],
        head: 'Tips you can dismiss',
        kind: 'better',
        area: 'binders',
        body: '“Got it” hides the move hint, the first-visit tip and the PRO trial reminder for good on that device.',
      },
      {
        products: ['michi'],
        head: 'Built ideas on Vote on what’s next',
        kind: 'new',
        area: 'account',
        body: 'An idea we built wears a BUILT! stamp and keeps its vote count. Want and Trade lists are the first.',
      },
      {
        products: ['michi'],
        head: 'Want and Trade lists load every card',
        kind: 'fix',
        area: 'collection',
        body: 'Long lists load in full, and a list that fails to load tries again instead of showing up empty.',
      },
      {
        products: ['michi'],
        head: 'Invites still count after a cancelled trial',
        kind: 'fix',
        area: 'sharing',
        body: 'If a friend you invited cancels their trial and later starts again or subscribes, the invite still counts for you.',
      },
      {
        products: ['michi'],
        head: 'The print sheet opens once after checkout',
        kind: 'fix',
        area: 'binders',
        body: 'Back from a print checkout, the binder opens the print sheet once, on the page you started from.',
      },
    ],
  },
  {
    // MIC-041 Want/Trade (+ 041b instant circle), MIC-077 chips, MIC-069 + MIC-073 holiday launch.
    // Featured rotation (owner, 2026-11-26): holiday, Invite Friends, Want and Trade, Set Binders.
    // 2026-12-24 (MIC-101, proposed): the Pokemon pages take Want and Trade's place.
    date: '2026-11-26',
    title: 'Want and Trade lists, and a holiday gift',
    items: [
      {
        products: ['michi'],
        head: 'Happy Holidays! PRO is free until Jan 1',
        kind: 'new',
        area: 'account',
        big: true,
        pinned: true,
        featured: true,
        body: 'Start the free trial today and keep PRO through the holidays, even if you tried PRO before and never subscribed. Cancelling during the trial ends PRO right away. After Jan 1, $2.99 a month or $24.99 a year.',
      },
      {
        products: ['michi'],
        head: 'Invite Friends, earn free prints',
        kind: 'new',
        area: 'sharing',
        big: true,
        pinned: true,
        featured: true,
        body: 'Share your link from “Invite Friends”. When your friend starts the trial, you get 1 code for a free print unlock. When that friend becomes a paying subscriber, you each get 1 additional code, for a total of 3 free prints. Enter a code under “Add promotion code” at checkout and the binder PDF is free.',
      },
      {
        products: ['michi'],
        head: 'A holiday gift code for every account made before Nov 26',
        kind: 'new',
        area: 'account',
        body: 'Every signed-up account made before Nov 26 got one free binder PDF code, good until Jan 31. Your codes, and whether each one is used, are on the “Invite Friends” page.',
      },
      {
        products: ['michi'],
        head: 'Want and Trade lists',
        kind: 'new',
        area: 'collection',
        big: true,
        pinned: true,
        // featured until 2026-12-24 (rotation, MIC-101), still pinned
        body: 'Tap a card’s corner circle in a binder to move it through ♥ Want, ✓ Owned and ⇄ Trade. “My lists” on My Binders shows owned, want and trade for every card, with a “For trade” switch on each copy, so a graded copy can stay off the list.',
      },
      {
        products: ['michi'],
        head: '“Mark all ♥”',
        kind: 'new',
        area: 'collection',
        body: 'In a binder’s View settings, “Mark all ♥” adds every card you don’t own to your Want list, after one confirm.',
      },
      {
        products: ['michi'],
        head: 'Share your lists on your profile',
        kind: 'new',
        area: 'sharing',
        body: 'Turn on “Show my lists on my profile” in My lists, and other collectors see your Want and Trade lists. It stays off until you turn it on.',
      },
      {
        products: ['michi'],
        head: 'The owned circle answers right away',
        kind: 'fix',
        area: 'binders',
        body: 'Tapping a card’s circle now jumps straight to its next state, with no blank or owned flash in between.',
      },
      {
        products: ['michi'],
        head: 'View chips switch again',
        kind: 'fix',
        area: 'binders',
        body: '“Owned”, “Prices” and the other view chips turn on and off at once again, without a reload.',
      },
    ],
  },
  {
    // MIC-072 (ships with mic-072-view-bar; this update's ship runs after it), MIC-068 colour words,
    // MIC-070 search privacy fix.
    date: '2026-11-25',
    title: 'A view bar on My Binders',
    items: [
      {
        products: ['michi'],
        head: 'A view bar at the top of My Binders',
        kind: 'new',
        area: 'binders',
        big: true,
        body: 'Turn on “Owned” to see how much of each binder you own on every cover, and “Prices” to see what each binder is worth. “Sort” orders them by Recent, Name, Most owned or Most valuable, and “Show” picks All, Public, Private or Puzzles (on a phone, both are under “Sort”).',
      },
      {
        products: ['michi'],
        head: 'Your view settings follow you',
        kind: 'better',
        area: 'account',
        body: '“Owned”, “Prices”, the sort and your card labels are now one setting across My Binders, every binder and My collection. Signed in, they are saved to your account, so they are still there next visit.',
      },
      {
        products: ['michi'],
        head: 'Type a colour in Discover',
        kind: 'new',
        area: 'sharing',
        body: 'Typing a colour word like green, emerald or pastel pink in Discover also finds pages in that colour. On its own the colour pages come first; inside a longer search they follow the other results.',
      },
      {
        products: ['michi'],
        head: 'Private pages stay out of search',
        kind: 'fix',
        area: 'sharing',
        body: 'A page title from a private binder no longer matches in Discover search. Only public pages can be found.',
      },
    ],
  },
  {
    // TCG-035: "Pull these cards" makes a BiBo pull list (BIBO_PULL_LINK_LIVE on).
    date: '2026-11-19',
    title: 'Pull these cards',
    items: [
      {
        products: ['michi'],
        head: 'Pull the cards for a binder',
        kind: 'new',
        area: 'collection',
        body: '“Pull these cards” in a binder’s menu makes a pull list of one copy you own for each pocket, with the page and pocket it goes in. “Open in BiBo” takes you to the list to check the cards off as you sleeve them.',
      },
    ],
  },
  {
    // MIC-063 name ideas, MIC-065 share image speed, MIC-037 /sets planners.
    date: '2026-11-18',
    title: 'Better name ideas and faster link pictures',
    items: [
      {
        products: ['michi'],
        head: 'Name ideas that find the thread',
        kind: 'better',
        area: 'binders',
        body: '✨ Ideas now names what ties a page’s cards together in a few words and one short sentence, instead of listing the cards.',
      },
      {
        products: ['michi'],
        head: 'Shared links show their picture sooner',
        kind: 'better',
        area: 'sharing',
        body: 'The picture a binder link shows in chats and on social sites now takes a few seconds to make instead of up to half a minute, so it is there when you post.',
      },
      {
        products: ['michi'],
        head: 'Set binder planners',
        kind: 'new',
        area: 'browse',
        body: 'michi-maker.com/sets has a planner for 26 sets: how many pages each binder size needs, a 9-pocket page plan and the full checklist. Each set’s start button opens a new binder on that set.',
      },
    ],
  },
  {
    // MIC-040 (owner 2026-11-18, Triage window): a FEATURED pin for % owned and completion tracking.
    // Live pieces (ships AFTER mic-059-completion): MIC-059's "X of Y owned · N%" meters on each
    // My Binders tile (once a card is owned), each set in My collection's "By set" view, and the
    // whole binder and each page in view with Owned on; Browse Cards set tiles (kit showCompletion);
    // the Set Binders preview's Whole set / Page N counts. NOT SetBuildView's "(N%)" meter, which
    // the live /collect layout never draws.
    date: '2026-11-18',
    title: 'See how much you own',
    items: [
      {
        products: ['michi'],
        head: 'See how much you own, by binder, set and page',
        kind: 'new',
        area: 'collection',
        big: true,
        pinned: true,
        // featured until 2026-11-26 (rotation), still pinned
        body: 'Once you own a card, each binder in “My Binders” (with “Owned” on in the bar at the top) and each set in My collection’s “By set” view shows how many of its cards you have, with a percentage and a bar; turn on “Owned” in a binder (Settings, “My view”) to count the whole binder and the page you are on. Cards you scan in BiBoScan count, and so do cards you tick in a binder.',
      },
    ],
  },
  {
    // TCG-030: Scan Cards moves to biboscan.com and asks first. Ship only after TCGScan's first-visit fix.
    date: '2026-11-17',
    title: 'Scan Cards opens BiBoScan',
    items: [
      {
        products: ['michi'],
        head: 'Scan Cards now opens biboscan.com',
        kind: 'better',
        area: 'account',
        body: 'Scan Cards now tells you where your scans go first: cards you scan in BiBoScan show up under “My collection” on the “My Binders” screen. “Scan on the web” opens biboscan.com, signed in with the same account.',
      },
    ],
  },
  {
    // THE REDESIGN LAUNCH (MIC-017, MIC-040, MIC-045): shipped with the flip of every redesign flag to
    // 'live' (newbinder-chat off; pockets-sleeves, firstrun-a and play-board still dev).
    date: '2026-11-17',
    title: "A new look for michi-maker",
    items: [
      {
        products: ['michi'],
        head: 'A new look for michi-maker',
        kind: 'new',
        area: 'binders',
        big: true,
        pinned: true,
        // featured until 2026-11-26 (rotation), still pinned
        body: 'Home opens on your last binder with Keep going, and on a computer it sits beside today’s puzzle and the latest from this page. The side menu is plainer, with bigger words and no icons.',
      },
      {
        products: ['michi'],
        head: 'Browse results as binder pages',
        kind: 'new',
        area: 'browse',
        big: true,
        pinned: true,
        body: 'English and Japanese cards alike lay out as binder pages at S, M or L; on a computer, turn them with the mouse wheel or the Left and Right arrow keys. Select several cards and add them to a binder in one go.',
      },
      {
        products: ['michi'],
        head: 'Discover finds binders and makers',
        kind: 'better',
        area: 'sharing',
        body: 'One search box finds public binders by Pokémon, theme, art style or set, and the colour dots find pages in that colour. Makers lists Top makers and Recently active, each with their best three binders.',
      },
      {
        products: ['michi'],
        head: 'The tray is now your hand',
        kind: 'better',
        area: 'binders',
        body: 'Suggest or Deal fills your hand, Ctrl or Shift picks several cards to add to the page at once, and on a phone you can spread the hand across the screen. Drag a card to the trash can at the bottom to clear it.',
      },
      {
        products: ['michi'],
        head: 'Real sleeves, and a binder that reads like a book',
        kind: 'better',
        area: 'binders',
        body: 'Cards slide in and out of their pockets through a sleeve with a lip and a little glare. Binders sit open like a book on a desk, with a slim page count and dots underneath.',
      },
      {
        products: ['michi'],
        head: 'Swipe to turn pages on a phone',
        kind: 'better',
        area: 'binders',
        body: 'On a phone, swipe to turn pages while you view or edit, with small arrows on the page’s edges; the page strip is a switch in Settings.',
      },
      {
        products: ['michi'],
        head: 'Pages and binders name themselves',
        kind: 'new',
        area: 'binders',
        body: 'A page or binder takes a name and a short description from its cards until you edit it or press Keep. ✨ Ideas beside each one offers three more.',
      },
      {
        products: ['michi'],
        head: 'Set Binders as a checklist',
        kind: 'new',
        area: 'collection',
        body: 'Pick a complete or master set, English or Japanese, and see it as a binder in number order: your cards in place, each gap labelled with its number, name and price, and the price to finish.',
      },
      {
        products: ['michi'],
        head: 'Your profile as a collector card',
        kind: 'new',
        area: 'sharing',
        body: 'Your profile page is a holo card with three featured cards you choose, your bio and stats, with your binders underneath.',
      },
      {
        products: ['michi'],
        head: 'Share to Instagram or with a QR code',
        kind: 'better',
        area: 'sharing',
        body: 'The Share sheet leads with an Instagram story, a square post or the page itself, with a caption ready to copy, and a QR code you can save as a printable card.',
      },
      {
        products: ['michi'],
        head: 'My Binders as a grid or a shelf',
        kind: 'better',
        area: 'binders',
        body: 'Switch My Binders between a grid of covers and a wooden shelf of spines; your device remembers which you picked.',
      },
      {
        products: ['michi'],
        head: 'Settings in two tabs',
        kind: 'better',
        area: 'binders',
        body: 'The editor’s Settings are split into This binder and My view.',
      },
      {
        products: ['michi'],
        head: 'A smaller account sheet',
        kind: 'better',
        area: 'account',
        body: 'Create account and Sign in are tabs at the top, and the whole sheet fits on screen.',
      },
      {
        products: ['michi'],
        head: 'Plans as membership cards',
        kind: 'better',
        area: 'account',
        body: 'The Plans page shows PRO and Free as membership cards. Prices and plans are unchanged.',
      },
      {
        products: ['michi'],
        head: 'How-To pages lead with pictures',
        kind: 'better',
        area: 'account',
        body: 'The How-To guides lead with big pictures and short titles.',
      },
      {
        products: ['michi'],
        head: 'Clearer menus, dialogs and messages',
        kind: 'better',
        area: 'binders',
        body: 'On a computer a pocket’s menu opens beside it as one panel of tiles. Delete and other big steps say what will go and have an X to close. A card you add to your hand says so, with its picture and Undo. A binder or page that can’t open says why and where to go next.',
      },
      {
        products: ['michi'],
        head: 'Buttons show they are working',
        kind: 'better',
        area: 'binders',
        body: 'The theme dice, Copy link, Share, Make public, Sign out and Manage billing show they are busy and ignore a second press.',
      },
    ],
  },
  {
    date: '2026-11-11',
    title: "A pocket menu that fits, a Sign in link you can see",
    items: [
      {
        products: ['michi'],
        head: "The pocket menu on bottom-row cards",
        kind: 'better',
        area: 'binders',
        body: "On a card in the bottom row the pocket menu opens upward, sits above the tool bars, and closes from its top-right corner.",
      },
      {
        products: ['michi'],
        head: "Sign in no longer cut off",
        kind: 'fix',
        area: 'account',
        body: "On short screens the account sheet fits the window, so “Already have an account? Sign in” shows without scrolling.",
      },
    ],
  },
  {
    date: '2026-11-10',
    title: "Shorter tips, a share picture for any card, safer public binders",
    items: [
      {
        products: ['michi'],
        head: "Share any card as a picture",
        kind: 'new',
        area: 'sharing',
        big: true,
        pinned: true,
        body: "Share picture is on every card sheet: Browse, Add to pocket and the new-binder wizard.",
      },
      {
        products: ['michi'],
        head: "Shorter first-run tips",
        kind: 'better',
        area: 'binders',
        body: "Every walkthrough step and editor tip is now one short line.",
      },
      {
        products: ['michi'],
        head: "A safety check for public binders",
        kind: 'new',
        area: 'sharing',
        body: "Pictures in public binders get a quick check; a held page shows you a note in the editor.",
      },
      {
        products: ['michi'],
        head: "Add to pocket keeps loading",
        kind: 'fix',
        area: 'browse',
        body: "The card grid in Add to pocket keeps drawing as you scroll.",
      },
    ],
  },
  {
    date: '2026-11-08',
    title: "Theme search finds similar words, clearer sharing",
    items: [
      {
        products: ['michi'],
        head: "Theme search understands similar words",
        kind: 'better',
        area: 'browse',
        big: true,
        // unpinned 2026-12-24 (MIC-101, proposed) to keep the list at 20; "Theme search, all the way through" stays pinned
        body: "A theme word also finds its close synonyms in Browse; put it in quotes for the exact word.",
      },
      {
        products: ['michi'],
        head: "Sharing says who can see a binder",
        kind: 'fix',
        area: 'sharing',
        body: "The Share panel says who can really see it, with a one-tap fix for a private profile.",
      },
      {
        products: ['michi'],
        head: "Email sign-in keeps the code box open",
        kind: 'fix',
        area: 'account',
        body: "After Email me a code, the sign-in sheet stays up with the code field.",
      },
    ],
  },
  {
    date: '2026-11-06',
    title: "Pages and cards as pictures, a shorter phone home",
    items: [
      {
        products: ['michi'],
        head: "A page as a full-size picture",
        kind: 'new',
        area: 'sharing',
        body: "The Share panel makes this page a full-resolution picture with our mark.",
      },
      {
        products: ['michi'],
        head: "A card as a picture, with its price",
        kind: 'new',
        area: 'sharing',
        body: "From a card sheet: the card, its price, today’s date and the illustrator.",
      },
      {
        products: ['michi'],
        head: "A shorter home page on phones",
        kind: 'better',
        area: 'account',
        body: "One header row, one row of quick chips, and the feeds folded.",
      },
      {
        products: ['michi'],
        head: "H shows the keyboard shortcuts",
        kind: 'new',
        area: 'binders',
        body: "Press H in the editor to show or hide the shortcuts card.",
      },
    ],
  },
  {
    date: '2026-11-05',
    title: "A phone editor and a new-binder wizard",
    items: [
      {
        products: ['michi'],
        head: "A tool bar for the phone editor",
        kind: 'new',
        area: 'binders',
        big: true,
        body: "Add, Multi-select, Complete, Arrange and Settings along the bottom of the screen.",
      },
      {
        products: ['michi'],
        head: "A new-binder wizard",
        kind: 'new',
        area: 'binders',
        big: true,
        body: "Start from one Pokémon, one set, one artist, or three cards you like.",
      },
      {
        products: ['michi'],
        head: "You bring the art",
        kind: 'better',
        area: 'binders',
        body: "Add art is Upload, Free photos or a pasted link; card scans are no longer offered as pictures.",
      },
      {
        products: ['michi'],
        head: "Small or large tray pictures",
        kind: 'better',
        area: 'binders',
        body: "Switch the card tray’s picture size from its header.",
      },
    ],
  },
  {
    date: '2026-11-04',
    title: "Mats, picture inserts and a longer Discover",
    items: [
      {
        products: ['michi'],
        head: "Design your mats",
        kind: 'new',
        area: 'binders',
        body: "The art window mat has its own options, and page backgrounds and mats take a picture.",
      },
      {
        products: ['michi'],
        head: "Picture inserts",
        kind: 'new',
        area: 'binders',
        body: "The Inserts tab offers a Picture insert: your upload, at the shape you pick.",
      },
      {
        products: ['michi'],
        head: "Discover keeps going",
        kind: 'better',
        area: 'browse',
        body: "The public shelf loads more at its end, and coming back keeps your place.",
      },
    ],
  },
  {
    date: '2026-11-02',
    title: "Delete your account, find binders by page titles",
    items: [
      {
        products: ['michi'],
        head: "Delete account",
        kind: 'new',
        area: 'account',
        body: "In the account sheet, behind a typed DELETE.",
      },
      {
        products: ['michi'],
        head: "Search binders by page titles",
        kind: 'better',
        area: 'browse',
        body: "My Binders and Discover also match the titles of a binder’s pages.",
      },
    ],
  },
  {
    date: '2026-10-30',
    title: "Try PRO features free, smoother sign-in",
    items: [
      {
        products: ['michi'],
        head: "Try each PRO feature free",
        kind: 'new',
        area: 'account',
        body: "Free accounts get a few uses of each PRO feature before the plans page.",
      },
      {
        products: ['michi'],
        head: "Sign-in brings you back",
        kind: 'better',
        area: 'account',
        body: "Signing in returns you to where you started; Continue with Google is first.",
      },
    ],
  },
  {
    date: '2026-10-27',
    title: 'Set binders, a vote on what comes next, art views everywhere, and a new menu',
    items: [
      {
        products: ['michi'],
        head: 'Set Binders: the newest sets offered, and a looser set search',
        kind: 'better',
        area: 'binders',
        body:
          'The newest sets of your game are one tap each. A code works with or without the dash '
          + '(OP-01, op01), a prefix lists its family, and a name matches word by word.',
      },
      {
        products: ['michi'],
        head: 'Set Binders on 2×2, 3×4 and 4×4 pages',
        kind: 'new',
        area: 'binders',
        body:
          'All four real page sizes. Plain pages take any of them; Michi layouts come on 3×3 and 3×4. '
          + 'Filter chips follow the game: Color for One Piece, Ink for Lorcana, Characters only.',
      },
      {
        products: ['michi'],
        head: 'One character and One of everything binders for every game',
        kind: 'new',
        area: 'binders',
        body:
          'For every game beside Pokémon: One character gives every card of a name, oldest first. One '
          + 'of everything, for One Piece, Lorcana, Digimon and Riftbound, is one card per name in the '
          + 'game, in order of debut.',
      },
      {
        products: ['michi'],
        head: 'The left menu in four groups, with a glyph on every line',
        kind: 'better',
        area: 'account',
        body:
          'Make, Explore, Learn and Account, in the order you reach for them. Home is the wordmark, '
          + 'Plans and Purchases share a line, and the phone drawer matches.',
      },
      {
        products: ['michi'],
        head: 'The share picture asks first: soft or clean, art views or full cards',
        kind: 'better',
        area: 'sharing',
        body:
          'Q and F now ask two things before drawing: soft or clean, and the binder’s art views or '
          + 'whole cards. The Share panel has the same choices.',
      },
      {
        products: ['michi'],
        head: 'Vote on what we build next',
        kind: 'new',
        area: 'account',
        body:
          'A new page in the left menu, above Leave Feedback: a dozen ideas, one tap each to vote, '
          + 'with everyone’s counts, and a box for anything not on the list. No account needed.',
      },
      {
        products: ['michi'],
        head: 'Arrange the whole spread, every take, and Shuffle',
        kind: 'better',
        area: 'binders',
        body:
          'Arrange (G) offers every take it finds, Shuffle adds three more, and a double-sided binder '
          + 'gets Spread: both facing pages seated as one.',
      },
      {
        products: ['michi'],
        head: 'The art view for the whole binder, a page, or a pocket',
        kind: 'better',
        area: 'binders',
        pinned: true,
        body:
          'One setting for the binder, behind the gear under Pockets, with a page or a pocket free to '
          + 'say otherwise, the way sleeves work. Mats and shared pictures follow.',
      },
      {
        products: ['michi'],
        head: 'Collector binders for every game',
        kind: 'new',
        area: 'binders',
        body:
          'Collect starts with the game: Pokémon, One Piece, Lorcana, Riftbound, Digimon, Magic and '
          + 'the rest. Pick a set and the complete set becomes a binder, plain pages or michi layouts.',
      },
      {
        products: ['michi'],
        head: 'Collector binders: one choice for the pages',
        kind: 'better',
        area: 'binders',
        body:
          'One choice of three for the pages: Plain, nine a page in your sort; Michi layouts, art '
          + 'panels on every page; or Curated, one idea a page. Your sort decides the sequence.',
      },
      {
        products: ['michi'],
        head: 'The print sheet says which PDFs you get, and brings them after checkout',
        kind: 'better',
        area: 'binders',
        body:
          'The print sheet lists every PDF with its sheet count and paper before you download. Coming '
          + 'back from checkout, it opens and the files download by themselves.',
      },
      {
        products: ['michi'],
        head: 'Set Binders (Beta): ask for a set and get the binder',
        kind: 'new',
        area: 'binders',
        big: true,
        pinned: true,
        featured: true,
        body:
          'A new page under Make. A complete set, a master set with its reverse holos, one Pokémon, '
          + 'an evolution line, or the living Pokédex, 1 to 1025; the other games get a complete set, '
          + 'one character and one of everything. Print the placeholders free, or make it a binder: '
          + 'plain pages, michi layouts with art panels, or curated pages one idea at a time. Every '
          + 'shape sorts and filters, and the Owned view says how many you already have.',
      },
      {
        products: ['michi'],
        head: 'Add art opens on Find art, and stock cards carry the dex number',
        kind: 'better',
        area: 'binders',
        body:
          'Add art opens with Find art ready: the page’s Pokémon named, every art site one chip away, '
          + 'then free photos. Stock cards lead with the dex number, on screen and on the mat.',
      },
      {
        products: ['michi'],
        head: 'Art-view pages share and print as they look',
        kind: 'new',
        area: 'binders',
        body:
          'Pages set to the art window or connected art share that way too. On the print sheet they '
          + 'print as black or white mats, with the window cut out and the card details under it. No '
          + 'card art is printed.',
      },
      {
        products: ['michi'],
        head: 'Tap the owned tick to mark a card as yours',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'With the Owned view on, every card pocket carries a tick: green when yours, hollow when '
          + 'not. Tap it to flip. Signed in only.',
      },
      {
        products: ['michi'],
        head: 'A clean style for the share picture',
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'Soft or Clean in the Share sheet. Clean keeps your backdrop as it is, the page as large as '
          + 'the frame allows, and the mark centred under it.',
      },
      {
        products: ['michi'],
        head: 'Quick look and the full-size download sit together',
        kind: 'better',
        area: 'sharing',
        body:
          'The share picture is one block in the Share sheet: its style, Quick look and Download '
          + 'full-size image together. The quick look has its own download button.',
      },
      {
        products: ['michi'],
        head: 'The card browser keeps loading to the end of the results',
        kind: 'fix',
        area: 'browse',
        body:
          'A search could stop at the first page when the list was already at the bottom. It carries '
          + 'on now, with a Load more row at the foot.',
      },
      {
        products: ['tcgscan'],
        head: 'The card browser keeps loading to the end of the results',
        kind: 'fix',
        area: 'browse',
        body:
          'A long search could stop after the first page when the list was already at the bottom '
          + 'as more arrived. It now carries on, with a Load more row at the foot as a fallback.',
      },
      {
        products: ['tcgscan'],
        head: 'Photographed binder pages read the card names too',
        kind: 'better',
        area: 'scanning',
        body:
          'On the web scanner, a photo of a binder page now goes through a name-reading pass as '
          + 'well as the picture match, and the review shows each scan beside its match. A Sessions '
          + 'link in the header opens your past scans.',
      },
    ],
  },
  {
    date: '2026-10-25',
    title: 'The card browser starts with cards',
    items: [
      {
        products: ['michi'],
        head: 'Sleeves and art backings for several pockets at once',
        kind: 'new',
        area: 'binders',
        body:
          'Select pockets, open the actions, and "Sleeves & backing" colours every selected card '
          + 'sleeve or art backing in one go. One undo step takes it all back.',
      },
      {
        products: ['michi'],
        head: 'The daily puzzle reacts: the cards hop, the box shakes, a stamp lands',
        kind: 'better',
        area: 'binders',
        body:
          'A right word hops the cards and stamps YES; a wrong one shakes the box and stamps NOPE. '
          + 'Solving it brings confetti. Off under reduced motion.',
      },
      {
        products: ['michi'],
        head: 'A shorter top on the card browser, so a phone shows a full row of cards',
        kind: 'better',
        area: 'binders',
        body:
          'The game is a dropdown beside Color and Theme, and the search tools sit beside the search '
          + 'box. About 200 pixels less before the first card on a phone.',
      },
    ],
  },
  {
    date: '2026-10-24',
    title: 'Art views: a page that shows its cards as their artwork',
    items: [
      {
        products: ['michi'],
        head: 'Art window: each card on the page becomes its illustration on a plain black stock card',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'A page setting: each card’s picture at full width on a black stock card with its name, '
          + 'set, number and illustrator, so mixed eras read as one set of pictures. Full-art cards '
          + 'stay whole. PRO to set, visible to everyone.',
      },
      {
        products: ['michi'],
        head: 'Connected art: the illustrations edge to edge, for cards that share one picture',
        kind: 'new',
        area: 'binders',
        body:
          'The same page setting: every art window butted with no pockets or gaps, so connecting '
          + 'artwork reads as the picture it was drawn as. A page of full arts is cut inside the border '
          + 'instead. Pokémon only for now.',
      },
      {
        products: ['michi'],
        head: 'The daily puzzle shows its cards as full cards, art windows or connected art',
        kind: 'new',
        area: 'binders',
        body: 'A three-way switch over the cards. Try the puzzle with the art edge to edge.',
      },
      {
        products: ['michi'],
        head: 'Double-sided: a page with nothing facing it shows at full size',
        kind: 'better',
        area: 'binders',
        body:
          'The first page, and the last page of an odd count, used to sit at half width beside an '
          + 'empty half. In a binder with no cover they now take the room a single page would.',
      },
      {
        products: ['michi'],
        head: 'Arrange has four more layouts for nine-card pages',
        kind: 'better',
        area: 'binders',
        body:
          'Marquee, Edge Rail, Post and Rest and Waistband join Nameplate and Placeholder, so a '
          + 'binder of nine-card pages stops wearing the same layout on every page.',
      },
    ],
  },
  {
    date: '2026-10-23',
    title: 'Print preview works for binders with other games in them',
    items: [
      {
        products: ['michi'],
        head: 'Print preview no longer spins forever on a binder with One Piece, Lorcana or another game in it',
        kind: 'fix',
        area: 'binders',
        body:
          'A binder with cards from more than one game loaded each game in turn and threw the preview '
          + 'away each time. It now builds once.',
      },
    ],
  },
  {
    date: '2026-10-22',
    title: 'The daily puzzle celebrates a right word',
    items: [
      {
        products: ['michi'],
        head: 'Add art in two moves: pick a picture, and it is on the page',
        kind: 'better',
        area: 'binders',
        big: true,
        body:
          'Add art asks one thing: Card art, Upload or Find art, and the picture lands on the page as '
          + 'one pocket. Drag it, resize it from the corner, and Advanced editing has the rest. Just '
          + 'the art is retired.',
      },
      {
        products: ['michi'],
        head: 'Tidy up the Artwork panel',
        kind: 'new',
        area: 'binders',
        body:
          'The Artwork panel knows which pieces are in a binder. Tidy up shows every unused piece, '
          + 'grouped by picture and ticked for deletion; untick what to keep and delete the rest in one '
          + 'go.',
      },
      {
        products: ['michi'],
        head: 'One Add art button, and art searches that start where you left off',
        kind: 'better',
        area: 'binders',
        body:
          'One Add art button opens the Slice Studio, with Find art inside it. Art searches start '
          + 'from your last card browser search or the last card you placed.',
      },
      {
        products: ['michi'],
        head: 'Confetti for a right word, and red or green on every guess',
        kind: 'better',
        area: 'browse',
        body:
          'A right word throws confetti, and the guess box goes green for a hit and red for a miss. '
          + 'Reduced motion keeps the colours and skips the confetti.',
      },
    ],
  },
  {
    date: '2026-10-20',
    title: 'Arrange a page, and a tray for cards between pages',
    items: [
      {
        products: ['michi'],
        head: 'Arrange: one tap seats the cards a page already has',
        kind: 'new',
        area: 'binders',
        big: true,
        // unpinned 2026-11-26 (owner: pinned rotation)
        body:
          'In the page tools, Arrange reads a page’s cards and proposes seatings: rows by depth, '
          + 'evolution lines in order, frame colours grouped, lookalikes side by side, connected art '
          + 'joined. Step through them on the page, Keep one, Undo brings the old order back. Press G.',
      },
      {
        products: ['michi'],
        head: 'A tray for cards that are in the binder but not on a page',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Take a card off a page with the Tray button, or drag it to the tray at the top of the '
          + 'Cards side. Drag or tap it back into any pocket on any page.',
      },
    ],
  },
  {
    date: '2026-10-20',
    title: 'Five more card games, with search and scanning foundations',
    items: [
      {
        products: ['michi'],
        head: 'Eight card games in michi-maker',
        pinned: true,
        // featured until 2026-11-26 (rotation), still pinned
        kind: 'new',
        area: 'cards',
        big: true,
        body:
          'Riftbound, Digimon, Magic: The Gathering, Yu-Gi-Oh! and Cyberpunk TCG join Pokémon, One '
          + 'Piece and Disney Lorcana, with names, art and prices, and the foundations of theme and '
          + 'colour search. Deeper tags are planned.',
      },
      {
        products: ['michi'],
        head: 'Puzzle binders no longer block an edit',
        kind: 'fix',
        area: 'binders',
        body:
          'Editing a page that feeds the daily puzzle could fail with “A change didn’t save”. Edits '
          + 'now always save, and the puzzle catches up once the page is finished.',
      },
      {
        products: ['tcgscan'],
        head: 'First scanner models for five new games',
        kind: 'new',
        area: 'scanning',
        body:
          'Riftbound, Digimon, Magic: The Gathering, Yu-Gi-Oh! and Cyberpunk TCG have first scanner '
          + 'models. They stay out of the game chips for now: more cards and better scanning models '
          + 'are planned before they are switched on.',
      },
    ],
  },
  {
    date: '2026-10-19',
    title: 'A theme toolbar that fits a phone, and tidier daily puzzles',
    items: [
      {
        products: ['michi'],
        head: 'The theme toolbar fits a phone',
        kind: 'better',
        area: 'browse',
        body:
          'On a phone the energy chips, the counts and the Group switch fold into two rows, so the '
          + 'cards start higher on the screen.',
      },
      {
        products: ['michi'],
        head: 'Every daily puzzle is nine cards',
        kind: 'better',
        area: 'browse',
        body:
          'A day whose themes cannot fill a full 3x3 page is skipped for one that can, so the puzzle '
          + 'is never a four-card grid.',
      },
      {
        products: ['michi'],
        head: 'Puzzle binders stay out of the way',
        kind: 'better',
        area: 'sharing',
        body:
          'The binders behind the daily puzzle no longer show on their owner’s public profile or '
          + 'count in the People ranking. Under My binders they sit in their own Puzzles chip.',
      },
    ],
  },
  {
    date: '2026-10-16',
    title: 'Theme search for Lorcana and One Piece, and fills with only the cards you mean',
    items: [
      {
        products: ['michi'],
        head: 'Theme search, all the way through',
        kind: 'new',
        area: 'browse',
        big: true,
        pinned: true,
        body:
          'Searching by what is in the picture reaches more than 20,000 Pokémon cards and works in '
          + 'Lorcana and One Piece. A toolbar narrows to Full art or Windowed and a type, and Fill page '
          + 'with Same scene lays a page out in that order.',
      },
      {
        products: ['michi'],
        head: 'Search Lorcana and One Piece by what is in the picture',
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'Type theme: and a word, or press Theme, and the Lorcana and One Piece cards whose art '
          + 'shows it come up. The toolbar narrows by ink or colour, and by Full art or Windowed.',
      },
      {
        products: ['michi'],
        head: 'Full art or windowed, your pick',
        kind: 'new',
        area: 'browse',
        body:
          'Every theme search has a toolbar: All art, Full art or Windowed, plus the energy, ink or '
          + 'colour you want.',
      },
      {
        products: ['michi'],
        head: 'Theme search reaches more than 20,000 Pokemon cards',
        kind: 'better',
        area: 'browse',
        body:
          'Searching by what is in the picture now covers over twenty thousand Pokemon cards, up '
          + 'from a fraction of that, so an unusual theme finds a page instead of a card or two.',
      },
      {
        products: ['michi'],
        head: 'The Theme button rotates in every game',
        kind: 'better',
        area: 'browse',
        body:
          'In Lorcana and One Piece the Theme button offered one theme. It now draws a different one '
          + 'each press from a list made for that game, the way it does for Pokemon.',
      },
      {
        products: ['michi'],
        head: 'Only: a frame and a type for every fill',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'The Fill page sheet has an Only row: Any art, Full art, Illustration rares or Windowed, '
          + 'plus energy types. Every method honours it, and it sticks from page to page.',
      },
      {
        products: ['michi'],
        head: 'Same scene fills in browse order',
        kind: 'better',
        area: 'binders',
        body:
          'Same scene lays the page out the way a theme search lists them: closest first, artwork '
          + 'cards leading.',
      },
      {
        products: ['michi'],
        head: 'Press P to preview your print',
        kind: 'new',
        area: 'binders',
        body:
          'In your binder, P opens the Print sheet with the preview of your fill sheets already '
          + 'drawing.',
      },
      {
        products: ['michi'],
        head: 'Sharing a binder needs an account',
        kind: 'better',
        area: 'binders',
        body:
          'A public binder carries its maker’s name, so the Share panel asks a guest to create an '
          + 'account first. Everything you made as a guest comes with you.',
      },
      {
        products: ['michi'],
        head: 'Press F for the full-size image',
        kind: 'new',
        area: 'binders',
        body:
          'F downloads your public binder’s share picture at poster size. A private binder opens the '
          + 'Share panel instead.',
      },
      {
        products: ['michi'],
        head: 'Settings stays on the right',
        kind: 'better',
        area: 'binders',
        body:
          'The Settings button sat in a different place in Edit Mode and Viewing Mode. It is now '
          + 'the last thing on the tools row in both, so your hand goes to the same spot.',
      },
      {
        products: ['michi'],
        head: 'Daily puzzle: reveal the answer after five guesses',
        kind: 'new',
        area: 'browse',
        body:
          'Five guesses in, Reveal the answer shows the words and every card that matches. A revealed '
          + 'day is not a win.',
      },
      {
        products: ['michi'],
        head: 'The daily puzzle takes less scrolling',
        kind: 'better',
        area: 'browse',
        body:
          'A smaller heading, the countdown beside the lead, and the found words in the guess row, so '
          + 'the guess box sits nearer the cards.',
      },
    ],
  },
  {
    date: '2026-10-15',
    title: 'The CSV importer shows its work',
    items: [
      {
        products: ['michi'],
        head: 'See your CSV as a sheet before you import it',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'Paste or pick a file and the rows draw as a grid, header pinned. A green tick over each '
          + 'column says how we read it, a red cross says it is not used, and skipped rows say why.',
      },
      {
        products: ['michi'],
        head: 'Tap a column to say what it is',
        kind: 'new',
        area: 'collection',
        body:
          'A quantity column called "Count Owned" used to be ignored without a word. Now tap its '
          + 'heading and pick Quantity; the import reads it at once. No editing the file.',
      },
      {
        products: ['michi'],
        head: 'A column guide, and a warning when nothing can be read',
        kind: 'better',
        area: 'collection',
        body:
          'The ? beside the importer lists every column we read and what it does. A file that cannot '
          + 'name a card gets a plain warning with three ways to fix it.',
      },
      {
        products: ['michi'],
        head: 'A product id has to be real, and a name needs its set and number',
        kind: 'fix',
        area: 'collection',
        body:
          'An id must be in the catalog and agree with its row’s name, set and number. Without an id, '
          + 'all three are needed, matched loosely. Every skipped row says which check failed.',
      },
      {
        products: ['michi'],
        head: 'Locked binders come back whenever there is room',
        kind: 'fix',
        area: 'binders',
        body:
          'Room under your limit, after a delete or a plan change, pulls the newest locked binders '
          + 'back on sign-in, on every plan.',
      },
    ],
  },
  {
    date: '2026-10-14',
    title: 'Stock soundtracks, in Settings',
    items: [
      {
        products: ['michi'],
        head: 'Ready-made soundtracks, one tap',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Settings in the editor offers seventeen stock tracks on a carousel, each with its length. '
          + 'Press play to hear one, tap it and the binder has music. Your own upload still works. PRO.',
      },
      {
        products: ['michi'],
        head: 'One soundtrack per binder',
        kind: 'better',
        area: 'binders',
        body:
          'A binder has one track, from the first page to the last, set in Settings with the rest of '
          + 'how the binder looks.',
      },
      {
        products: ['michi'],
        head: 'Titles show a pen while you edit',
        kind: 'better',
        area: 'binders',
        body:
          'The binder title and every page title carry a small pen in edit mode, so it is clear a '
          + 'tap opens them for renaming. Viewing, the titles are plain as before.',
      },
      {
        products: ['michi'],
        head: 'Take from a card is a button',
        kind: 'better',
        area: 'browse',
        body:
          'In Search by color the eyedropper is a proper button above the mix bar, with a line on '
          + 'where to tap next. Mixing by hand sits underneath.',
      },
    ],
  },
  {
    date: '2026-10-13',
    title: 'Every puzzle has a hint',
    items: [
      {
        products: ['michi'],
        head: 'Public or private, right in the header',
        kind: 'new',
        area: 'binders',
        body:
          'Your binders now wear a PUBLIC or PRIVATE chip beside Share, so you can tell at a glance '
          + 'which way one faces. Tap it to open sharing, or press R on a keyboard.',
      },
      {
        products: ['michi'],
        head: 'Art credits show on the art',
        kind: 'better',
        area: 'binders',
        body:
          'The artist and source of an art pocket sit across the bottom of the picture, on by default '
          + 'as the Art label.',
      },
      {
        products: ['michi'],
        head: 'Find art for the page you are on',
        kind: 'new',
        area: 'binders',
        body:
          'Press Find art and each art site opens on what the page is about: Art of Pokémon, '
          + 'Bulbagarden, DeviantArt, Pixiv, Bluesky and more.',
      },
      {
        products: ['michi'],
        head: 'Ready-made textures for sleeves and art backings',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Press Picture on a sleeve or art backing and ten textures wait: rainbow, gold, silver, '
          + 'marble, wood, leather, linen, carbon and more.',
      },
      {
        products: ['michi'],
        head: 'Twenty backdrops for the share image',
        kind: 'new',
        area: 'sharing',
        body:
          'Twenty themes behind your share image, from water, fire and forest to city, space and '
          + 'sunset. Arrows, wheel or a swipe page through them.',
      },
      {
        products: ['michi'],
        head: 'A new binder cover shows on the shelf straight away',
        kind: 'better',
        area: 'binders',
        body:
          'Choosing a binder turns on Show cover by itself, and the list starts with No binder cover.',
      },
      {
        products: ['michi'],
        head: 'Scan Cards in the menu takes you to TCGScan, signed in',
        kind: 'new',
        area: 'account',
        body:
          'Under Browse Cards there is now Scan Cards. It opens tcgscan.ai in a new tab and signs '
          + 'you in there with the same account, so your scans and your binders share one login.',
      },
      {
        products: ['michi'],
        head: 'Every daily puzzle now comes with an easy hint',
        kind: 'better',
        area: 'browse',
        body:
          'Every puzzle, past and scheduled, has a plain hint that points at both answers without '
          + 'naming either.',
      },
    ],
  },
  {
    date: '2026-10-12',
    title: 'N for a new page',
    items: [
      {
        products: ['michi'],
        head: 'Press N to add a page',
        kind: 'better',
        area: 'binders',
        body:
          'In the editor, N adds a page at the end, the same as the + Page button.',
      },
      {
        products: ['tcgscan'],
        head: 'Try TCGScan PRO free for 3 days, from checkout',
        kind: 'better',
        area: 'account',
        body:
          'The TCGScan PRO trial now starts when you pick a plan on the website: checkout shows 3 '
          + 'days free, your card is not charged until they end, and you can cancel before then. The '
          + 'one-press trial button is gone. Trying one app never spends the other app\'s trial days.',
      },
    ],
  },
  {
    date: '2026-10-11',
    title: 'The first contest has its winners',
    items: [
      {
        products: ['michi'],
        head: 'Try PRO free for 3 days, from checkout',
        kind: 'better',
        area: 'account',
        body:
          'The trial starts at checkout: 3 days free, no charge until they end, cancel before then. '
          + 'Every PRO button says so for accounts that have not tried it.',
      },
      {
        products: ['michi'],
        head: 'PRO is half price: $2.99 a month or $24.99 a year',
        pinned: true,
        kind: 'better',
        area: 'account',
        big: true,
        body:
          'Every PRO plan is 50% less, as the regular price. Subscribers move to the new price at '
          + 'their next renewal. Founder stays $119.99 once.',
      },
      {
        products: ['michi'],
        head: 'First Annual Michi Binder Contest: winners announced',
        kind: 'new',
        area: 'account',
        body:
          'Best Aesthetic won lifetime PRO and Best 2x2 a year of PRO. Both wear a trophy on their '
          + 'profile, and the contest page is the Hall of Fame.',
      },
      {
        products: ['tcgscan'],
        head: 'Continue with Google works on tcgscan.ai',
        kind: 'fix',
        area: 'account',
        body:
          'Signing in with Google on the website used to land you on michi-maker.com, or on a page '
          + 'that did not exist. It now brings you back to tcgscan.ai, signed in.',
      },
    ],
  },
  {
    date: '2026-10-04',
    title: 'A puzzle every day, without gaps',
    items: [
      {
        products: ['michi'],
        head: 'The daily puzzle no longer runs out',
        kind: 'fix',
        area: 'browse',
        body:
          'On October 4 there was no puzzle to play. The queue now keeps two weeks scheduled ahead, '
          + 'and a day that is empty is filled on the spot.',
      },
      {
        products: ['michi'],
        head: 'Your email is kept only when you tick the box',
        kind: 'fix',
        area: 'account',
        body:
          'The feedback form stored your address even without consent. It is kept only with the box '
          + 'ticked, as the page always said.',
      },
    ],
  },
  {
    date: '2026-09-30',
    title: 'Discover leads with what is new',
    items: [
      {
        products: ['michi'],
        head: 'Discover shows the newest public binders first',
        kind: 'better',
        area: 'browse',
        body:
          'A binder you make public today is on the first shelf today, instead of behind the same '
          + 'few most-liked binders from August. Most liked is still one chip away.',
      },
      {
        products: ['michi'],
        head: 'Discover remembers your place',
        kind: 'better',
        area: 'browse',
        body:
          'Open a binder from the fourth shelf page and come back to it. The ordering and page are in '
          + 'the address.',
      },
      {
        products: ['michi'],
        head: 'Every binder on a shelf can be reached',
        kind: 'fix',
        area: 'browse',
        body:
          'On a desktop, Discover packed five binders onto a shelf page that showed four, so about one '
          + 'binder in five could not be scrolled to. Shelves now measure their own width.',
      },
      {
        products: ['michi'],
        head: 'The puzzle accepts a different word for the same thing',
        kind: 'better',
        area: 'browse',
        body:
          'Forest counts for trees, lake for water, ice for snow. Guessing the thing in the picture '
          + 'with an ordinary word for it is no longer marked wrong.',
      },
    ],
  },
  {
    date: '2026-09-24',
    title: 'A puzzle every day',
    items: [
      {
        products: ['michi'],
        head: 'Daily puzzle: name what the cards have in common',
        pinned: true,
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'A page of cards that share one or two ideas, and you name them, one word at a time. A new '
          + 'one every morning, free on every plan, signed in so your streak is kept.',
      },
      {
        products: ['michi'],
        head: 'Tap a puzzle card to see it full size',
        kind: 'better',
        area: 'browse',
        body:
          'What the cards share is often a small detail, so every card on the puzzle opens to the '
          + 'full picture.',
      },
    ],
  },
  {
    date: '2026-09-23',
    title: 'A menu on the phone, and the editor stops losing cards',
    items: [
      {
        products: ['michi'],
        head: 'The phone gets a menu',
        kind: 'new',
        area: 'account',
        big: true,
        body:
          'A button in the bottom corner opens the whole site on a narrow screen. It slides out of '
          + 'the way while you scroll.',
      },
      {
        products: ['michi'],
        head: 'Cards no longer vanish when you rearrange a page quickly',
        kind: 'fix',
        area: 'binders',
        body:
          'Moving several cards in quick succession could drop one. A move is now one step that '
          + 'either happens or does not.',
      },
      {
        products: ['michi'],
        head: 'Delete removes the card you picked, and the picker aims where you clicked',
        kind: 'fix',
        area: 'binders',
        body:
          'Pressing Delete sometimes did nothing, and clicking a pocket could target a different one '
          + 'with no way to change it. Both were the same stuck selection.',
      },
      {
        products: ['michi'],
        head: 'The plans page fits a phone',
        kind: 'better',
        area: 'account',
        body:
          'The comparison was a wide table you could not reach the right-hand side of. On a narrow '
          + 'screen it is now one card per plan.',
      },
    ],
  },
  {
    date: '2026-09-22',
    title: 'Unlocks expire when they should',
    items: [
      {
        products: ['michi'],
        head: 'An expired unlock no longer reads as owned',
        kind: 'fix',
        area: 'account',
        body:
          'A one-off unlock with an end date kept working past it. Anything you bought outright, '
          + 'with no end date, is unaffected and stays yours.',
      },
    ],
  },
  {
    date: '2026-09-22',
    title: 'Tell us what to build next',
    items: [
      {
        products: ['michi'],
        head: 'Leave Feedback, in the left menu',
        kind: 'new',
        area: 'account',
        big: true,
        body:
          'A page for what is working, what is not, and what you want next. Every question is '
          + 'optional, no account needed. Also at the bottom of every page.',
      },
    ],
  },
  {
    date: '2026-09-21',
    title: 'Preview your print, and printing at $1.99',
    items: [
      {
        products: ['michi'],
        head: 'Preview your own binder before you buy its print',
        pinned: true,
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Open Print on any binder and press Preview your print: every sheet as it will be laid out, '
          + 'watermarked. Free on every plan, on the web.',
      },
      {
        products: ['michi'],
        head: 'A binder’s print-ready PDF is $1.99',
        pinned: true,
        kind: 'better',
        area: 'account',
        body:
          'Down from $3.99, one time per binder. The version you buy is yours to download again; '
          + 'printing later edits needs a new unlock.',
      },
      {
        products: ['michi'],
        head: 'Founder: lifetime PRO for one payment',
        pinned: true,
        kind: 'new',
        area: 'account',
        big: true,
        body:
          // words changed 2026-12-24 (MIC-101): the plans page does not show a count (michi_founder_count is not applied)
          'A Founder membership is PRO for good, for $119.99 once. There are 100 of them.',
      },
      {
        products: ['michi'],
        head: 'PRO is $49.99 a year or $5.99 a month',
        kind: 'better',
        area: 'account',
        body:
          'Checkout is open again at the new prices, and the earlier sale has ended. Anyone already '
          + 'subscribed keeps the price they signed up at.',
      },
      {
        products: ['michi'],
        head: 'Named binders, hardware and covers are together, and they are PRO',
        kind: 'better',
        area: 'binders',
        body:
          'The cover is chosen in binder settings beside the named binder it goes with. On Free the '
          + 'group shows but does not change anything.',
      },
      {
        products: ['michi'],
        head: 'Contest prizes are PRO memberships',
        kind: 'better',
        area: 'sharing',
        body:
          'VIP is no longer a plan, so the grand prize is lifetime PRO, each category winner gets a '
          + 'year of PRO, and second place gets six months. The other places are unchanged.',
      },
    ],
  },
  {
    date: '2026-09-20',
    title: 'Two plans instead of three',
    items: [
      {
        products: ['michi'],
        head: 'Free and PRO, and PRO has no limits',
        kind: 'better',
        area: 'account',
        big: true,
        body:
          'Two plans. PRO has unlimited binders, pages and artworks, and everything else: Find '
          + 'similar, Tri-Color Search, unmetered theme search, covers and soundtracks.',
      },
      {
        products: ['michi'],
        head: 'New Free accounts start smaller; yours does not change',
        kind: 'better',
        area: 'account',
        body:
          'Accounts made from 21 September get 2 binders of 9 pages and 25 artworks on Free. Older '
          + 'accounts keep 3 binders, 16 pages and 100 artworks.',
      },
      {
        products: ['michi'],
        head: 'Prints are bought one binder at a time',
        kind: 'better',
        area: 'account',
        body:
          'Monthly included prints have ended on every plan. A print you already made or bought is '
          + 'still yours to download.',
      },
      {
        products: ['michi'],
        head: 'The free PRO trial is 3 days',
        kind: 'better',
        area: 'account',
        body:
          'It was 14. Still no card, still ends by itself. A trial that was already running keeps '
          + 'the end date it was given.',
      },
      {
        products: ['tcgscan'],
        head: 'TCGScan has two plans too',
        kind: 'better',
        area: 'account',
        body:
          'Free is one collection of 150 cards with a month of price history, and PRO is unlimited. '
          + 'Accounts that existed before the change keep their old Free limits. The free trial is 3 '
          + 'days.',
      },
      {
        products: ['michi'],
        head: 'Discover loads about ten times less, and no longer stops at 40',
        kind: 'better',
        area: 'sharing',
        body:
          'Each tile loads only the page it shows. Discover and its search show 24 binders at a time '
          + 'with Load more, so every public binder can be reached.',
      },
      {
        products: ['michi'],
        head: 'A removed binder no longer holds a place in Discover',
        kind: 'fix',
        area: 'sharing',
        body:
          'A binder taken down by moderation could not be opened, but it still took a slot in the '
          + 'ranking, so the page could come up short.',
      },
      {
        products: ['michi'],
        head: 'The soundtrack stops erroring while it fades',
        kind: 'fix',
        area: 'binders',
        body: 'A fade between tracks could throw an error in the viewer. It no longer does.',
      },
    ],
  },
  {
    date: '2026-09-19',
    title: 'Move a card anywhere, and find more like it',
    items: [
      {
        products: ['michi'],
        head: 'Move sends a pocket to any page',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Select a pocket, press Move, turn to any page and tap where it should go. An empty pocket '
          + 'takes it; a filled pocket of the same shape trades places with it. Esc cancels.',
      },
      {
        products: ['michi'],
        head: 'Similar and Colors on a single card',
        kind: 'new',
        area: 'binders',
        body:
          'Similar opens the browser on lookalike cards (PRO). Colors opens it on that card’s '
          + 'palette; on Free, the energy colours.',
      },
      {
        products: ['michi'],
        head: 'A shorter action bar over a selected card',
        kind: 'better',
        area: 'binders',
        body:
          'The bar shows Replace, Fill page, Similar, Colors and Move. More turns it over to '
          + 'Duplicate, My card and Sleeve. Remove stays on both.',
      },
      {
        products: ['michi'],
        head: 'Two hints, once each',
        kind: 'better',
        area: 'binders',
        body:
          'A note the first time you select a card, another when a page is half full. Got it ends '
          + 'each for good.',
      },
    ],
  },
  {
    date: '2026-09-17',
    title: 'Two more games, auto flip, and art that joins up',
    items: [
      {
        products: ['michi'],
        head: 'One Piece cards are in michi-maker',
        kind: 'new',
        area: 'cards',
        big: true,
        body:
          'A binder can hold One Piece cards beside Pokémon ones, with names, art and prices '
          + 'everywhere. The card picker has a row of games at the top.',
      },
      {
        products: ['michi'],
        head: 'Disney Lorcana cards are in michi-maker',
        kind: 'new',
        area: 'cards',
        big: true,
        body:
          'Lorcana cards work the same way, from the same row of games in the card picker, with '
          + 'their inks in the colour search and their prices on the tile.',
      },
      {
        products: ['michi'],
        head: 'A binder can turn its own pages',
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'When viewing a binder, press play beside the page strip. It flips every 4 seconds, from '
          + 'wherever you are to the back cover, and the speed steps by half a second.',
      },
      {
        products: ['michi'],
        head: 'Merge two pieces of art, or split one, on the page',
        kind: 'new',
        area: 'binders',
        body:
          'Ctrl-click two neighbouring pieces from the same picture and Merge, or select a wide piece '
          + 'and Split, without a trip back to Slice Studio.',
      },
      {
        products: ['michi'],
        head: 'Art can be any shape, and printing tells you what it cuts',
        pinned: true,
        kind: 'better',
        area: 'binders',
        body:
          'The page accepts any art shape. The print sheet cuts an odd piece into singles and folded '
          + 'pairs, and lists each by page, row and column.',
      },
      {
        products: ['michi'],
        head: 'Cut lines, to see it before you print',
        kind: 'new',
        area: 'binders',
        body:
          'In your own binder, settings has a Cut lines overlay: red dashes where the print would cut '
          + 'a piece of art, grey where a pair folds.',
      },
      {
        products: ['michi'],
        head: 'Changing a binder’s page size moves the cards with it',
        kind: 'better',
        area: 'binders',
        body:
          'Going from 3x3 to 3x4 reflows your cards across the new pages and says how many moved. A '
          + 'new page can also be added right after the one you are on.',
      },
      {
        products: ['michi'],
        head: 'Take a colour mix from any card you can see',
        pinned: true,
        kind: 'new',
        area: 'browse',
        body:
          'In Tri-Color Search, arm the eyedropper and tap a card in your binder or in the results. '
          + 'Its colours load into the mix. Results now put full-art cards first.',
      },
      {
        products: ['michi'],
        head: 'Sliced art lines up across pockets',
        kind: 'fix',
        area: 'binders',
        body:
          'A picture cut across several pockets could step slightly at each gap, in the editor and in '
          + 'the share image. Pieces cut before this may need cutting again.',
      },
      {
        products: ['michi'],
        head: 'A tile shows the first page with something on it',
        kind: 'fix',
        area: 'sharing',
        body: 'A binder that opens on a blank page used to show that blank page on Home and Discover.',
      },
      {
        products: ['michi'],
        head: 'Sign in is always at the top right',
        kind: 'better',
        area: 'account',
        body: 'On Home and on My Binders, for anyone who is not signed in to an account.',
      },
      {
        products: ['tcgscan'],
        head: 'On the web, a card goes to a place, not just a collection',
        kind: 'new',
        area: 'collection',
        body:
          'Adding or moving a card on the web puts it in a binder pocket or a position in a pile, and '
          + 'a binder’s pockets can be filled by hand from any collection.',
      },
    ],
  },
  {
    date: '2026-09-16',
    title: 'Let people copy your binder',
    items: [
      {
        products: ['michi'],
        head: 'A public binder can be duplicated, when you say so',
        // unpinned 2026-11-26 (owner: pinned rotation)
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'A Share sheet switch, off by default, gives signed-in visitors a Duplicate button and a '
          + 'private copy, with your art credited to you.',
      },
      {
        products: ['michi'],
        head: 'More of the editor from the keyboard',
        kind: 'new',
        area: 'binders',
        body:
          'S settings, Q share image, W move page, Esc closes, M merge or split, and a typed page '
          + 'number jumps. The shortcuts card lists them.',
      },
      {
        products: ['michi'],
        head: 'Thirty Years, Thirty Pages is on Featured',
        kind: 'new',
        area: 'binders',
        body:
          'One thirty-page binder of the 30th Celebration, with its own cover and soundtrack, takes '
          + 'the place of the four anniversary examples.',
      },
      {
        products: ['tcgscan'],
        head: 'Edit a whole selection at once',
        kind: 'new',
        area: 'collection',
        body:
          'Select several cards and set the price paid, split across them, the printing, the '
          + 'condition and the date in one step.',
      },
    ],
  },
  {
    date: '2026-09-15',
    title: 'Binders that look like binders',
    items: [
      {
        products: ['michi'],
        head: 'Six named binders',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Classic White, Anniversary Gold, Midnight Black, Navy, Forest and Crimson. One tap sets '
          + 'cloth, zip and spine together.',
      },
      {
        products: ['michi'],
        head: 'The share image shows the binder as you dressed it',
        kind: 'better',
        area: 'sharing',
        big: true,
        body:
          'Link previews and the full-size download draw the material, seams, zip and sleeves. Set '
          + 'your own backdrop in the Share sheet; Q gives a quick look.',
      },
      {
        products: ['michi'],
        head: 'Seams where a real page has them',
        kind: 'better',
        area: 'binders',
        body:
          'Stitching runs along every sealed edge of a pocket and leaves the side the cards load '
          + 'from bare, the way a side-loading binder is welded.',
      },
      {
        products: ['michi'],
        head: 'A sleeve, a backing or a background can be a picture',
        kind: 'new',
        area: 'binders',
        body: 'Paste a picture link in any of the three, and it applies as you type and says whether it loaded.',
      },
      {
        products: ['michi'],
        head: 'Settings are grouped: Pages, Binder, Pockets, Your view',
        kind: 'better',
        area: 'binders',
        body:
          'The background and multi-select moved to the bar along the bottom edge of the page you '
          + 'are editing.',
      },
      {
        products: ['michi'],
        head: 'Contest binders have their own page',
        kind: 'better',
        area: 'sharing',
        body: 'Recent and Upcoming now leads Home, and the contest is one line in the side rail.',
      },
    ],
  },
  {
    date: '2026-09-14',
    title: 'Pages made of something',
    items: [
      {
        products: ['michi'],
        head: 'Page materials: stitched fabric, a zip, sleeves and art backing',
        // unpinned 2026-11-26 (owner: pinned rotation)
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'A binder’s pages can be dressed in binder settings, with a spine and a zip round the '
          + 'outside edge. Sleeves go round cards and a backing goes under art.',
      },
      {
        products: ['michi'],
        head: 'Sleeves and backing per pocket, per page, or for the whole binder',
        kind: 'new',
        area: 'binders',
        body:
          'The most specific choice wins, and a page or a pocket can be set to wear nothing. Select '
          + 'a pocket and press Sleeve or Backing for just that one.',
      },
      {
        products: ['michi'],
        head: 'The editor fits a phone',
        kind: 'better',
        area: 'binders',
        body: 'A two-row header, no side docks, and an Art button in their place.',
      },
      {
        products: ['michi'],
        head: 'The header is for getting around; the tools have their own row',
        kind: 'better',
        area: 'binders',
        body: 'Undo, page tools and Settings sit in one row under the title, and the side rails say their names.',
      },
      {
        products: ['michi'],
        head: 'No white corners on a sleeved card',
        kind: 'fix',
        area: 'binders',
        body: 'A framed card is clipped at the card’s own corner, so a scan’s white corners no longer show.',
      },
      {
        products: ['tcgscan'],
        head: 'Find a card on TCGplayer, PriceCharting and eBay',
        kind: 'new',
        area: 'cards',
        body:
          'On the web, card and sealed product pages link to a search on each marketplace, written '
          + 'the way that marketplace names the card.',
      },
    ],
  },
  {
    date: '2026-09-12',
    title: 'A link can open on a page',
    items: [
      {
        products: ['michi'],
        head: 'Binder links can point at a page',
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'Add ?page=N to a binder’s link and it opens on page N. A link copied from the Share sheet '
          + 'already carries the page its preview shows.',
      },
      {
        products: ['michi'],
        head: 'The add-page button says Page',
        kind: 'better',
        area: 'binders',
        body: 'It was a bare plus among five other symbols. The first-binder walkthrough now points at it.',
      },
      {
        products: ['michi'],
        head: 'Deleting a page no longer breaks the pages added after it',
        kind: 'fix',
        area: 'binders',
        body: 'Pages added after a delete could fail to save. They save now.',
      },
      {
        products: ['michi'],
        head: 'Two things you could not read in dark mode',
        kind: 'fix',
        area: 'binders',
        body: 'The Undo on a toast, and the michi-maker wordmark in the side rail.',
      },
      {
        products: ['michi'],
        head: 'A search the server did not answer says so',
        kind: 'fix',
        area: 'browse',
        body: 'The card browser used to show no results, which read as no cards.',
      },
      {
        products: ['tcgscan'],
        head: 'Riffle stops adding one card twice',
        kind: 'fix',
        area: 'scanning',
        body:
          'Riffle could split one card into two runs, which was the cause of every double add. Riffle '
          + 'and binder review also have a Discard for the whole scan.',
      },
      {
        products: ['tcgscan'],
        head: 'Binders say what they are worth',
        kind: 'new',
        area: 'collection',
        body: 'A binder shows its total value, and the pile view shows what each card cost.',
      },
    ],
  },
  {
    date: '2026-09-11',
    title: 'Two anniversary binders, and a page that shows the same card twice',
    items: [
      {
        products: ['michi'],
        head: 'Example binders for the two 30th anniversary sets',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Thirty Years, Thirty Cards reads the Classic Collection as thirty years of the game; '
          + 'Pikachu, By Many Hands is thirty illustrators. Both on Home, both duplicable.',
      },
      {
        products: ['michi'],
        head: 'Then and now, in two pockets',
        kind: 'new',
        area: 'binders',
        body:
          'The Classic Collection binder seats each anniversary reprint beside the print it came '
          + 'from, six unambiguous pairs. The other does the same with Special Illustration Rares.',
      },
    ],
  },
  {
    date: '2026-09-10',
    title: 'The binder editor stops hiding its tools',
    items: [
      {
        products: ['michi'],
        head: 'The editor opens ready to edit',
        kind: 'better',
        area: 'binders',
        big: true,
        body:
          'Opening a binder from My Binders starts in edit mode. The toggle reads Edit Mode and '
          + 'Viewing Mode, so it says which you are in.',
      },
      {
        products: ['michi'],
        head: 'A walkthrough for your first card',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'An empty binder shows three callouts: where to search, which card to tap, which Fill Page '
          + 'to press. Once, until you place a card.',
      },
      {
        products: ['michi'],
        head: 'The closed docks look like docks',
        kind: 'better',
        area: 'binders',
        body:
          'The collapsed card browser and art dock are wider, with chevrons and a grip. An open dock '
          + 'shows its edge can be dragged.',
      },
      {
        products: ['michi'],
        head: 'The photo library has its own area',
        kind: 'better',
        area: 'binders',
        body:
          'Searching photos to use as binder art sat in the same row as Upload and Load URL and read '
          + 'as part of them. It is its own band below now.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Color Search, and a different theme every press',
        kind: 'better',
        area: 'browse',
        body:
          'The demo buttons are Color Search and Theme, and Theme draws a different word each press '
          + 'from thirty checked against the catalogue.',
      },
      {
        products: ['michi'],
        head: 'The artwork offer starts the free trial',
        kind: 'better',
        area: 'browse',
        body:
          'Pressing the row that says how many more matches there are opens the offer with a one '
          + 'press free PRO trial, instead of sending you to the plans page to work it out.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'A metered artwork search stopped calling itself broken',
        kind: 'fix',
        area: 'browse',
        body:
          'A free theme search said artwork search was unavailable. Seeing the top matches is the '
          + 'free experience, and it says so now.',
      },
      {
        products: ['michi'],
        head: 'A PRO trial can become a paid plan',
        kind: 'fix',
        area: 'account',
        body:
          'During a trial the plans page offered no way to start paying. Every paid plan is a '
          + 'purchase during a trial now.',
      },
      {
        products: ['michi'],
        head: 'TCGScan members are not sold artwork search',
        kind: 'fix',
        area: 'browse',
        body:
          'A paid TCGScan membership already searches every match, but michi-maker still offered to '
          + 'unlock it, because it read the michi plan rather than the account.',
      },
    ],
  },
  {
    date: '2026-09-09',
    title: 'Binders on a phone, and the way across to TCGScan',
    items: [
      {
        products: ['michi'],
        head: 'On a phone, the cards and nothing else',
        kind: 'better',
        area: 'binders',
        big: true,
        body:
          'Opening a binder in a phone browser hides the card labels and docks the page controls at '
          + 'the bottom, so the pockets get the screen. Desktop is unchanged.',
      },
      {
        products: ['michi'],
        head: 'A one page binder fills the width',
        kind: 'fix',
        area: 'binders',
        body:
          'In double sided mode a single page was drawn at half width. It uses the whole width now.',
      },
      {
        products: ['michi'],
        head: 'The pairing button says it is working',
        kind: 'fix',
        area: 'account',
        body:
          'Start Scanning takes a second or two to hand your account across, and the button looked '
          + 'dead while it did. It disables itself and says it is opening TCGScan.',
      },
      {
        products: ['michi'],
        head: 'A shared binder title clears the controls on a phone',
        kind: 'fix',
        area: 'sharing',
        body: 'The title of a shared binder ran under the heart and the settings icon on narrow screens.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Arriving from TCGScan keeps your account',
        kind: 'fix',
        area: 'account',
        body:
          'Opening michi-maker from TCGScan could race the guest sign in and land you as a visitor. '
          + 'The handoff wins now.',
      },
    ],
  },
  {
    date: '2026-09-08',
    title: 'Artwork search on every plan, scene pages, and a guide',
    items: [
      {
        products: ['michi', 'tcgscan'],
        head: 'Search the artwork on every plan',
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'theme:, art: and scene: run for everyone. Free sees the top matches and how many more '
          + 'there are; PRO sees every match.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Be exact about the picture, or take an idea away',
        kind: 'new',
        area: 'browse',
        body:
          'pokemon:pikachu finds cards that show a Pikachu; scene:, object:, mood: and action: narrow '
          + 'the same way. A leading minus excludes.',
      },
      {
        products: ['michi'],
        head: 'A guide to searching by what the artwork shows',
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'On Learn, with every example live: the query, the cards your account gets for it, and a '
          + 'Try it that opens Browse.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'The ? panel is tabs',
        kind: 'better',
        area: 'browse',
        body:
          'The search help beside the box is now five tabs, Basics, Fields, Artwork, Collection and '
          + 'More, and remembers the one you were on. The Artwork tab is new.',
      },
      {
        products: ['michi'],
        head: 'Same scene, in the fill sheet',
        kind: 'new',
        area: 'binders',
        body:
          'Fill page around an Illustration Rare offers Same scene: a page of cards whose artwork '
          + 'shows the same kind of picture. PRO and VIP.',
      },
      {
        products: ['michi'],
        head: 'Build a binder proposes scene pages',
        kind: 'better',
        area: 'binders',
        body:
          'When your collection allows it, about three in ten of the proposed pages are about what '
          + 'the pictures show, one scene each, right after the chase board. PRO and VIP.',
      },
      {
        products: ['michi'],
        head: 'Fill page is a different page each time',
        kind: 'better',
        area: 'binders',
        body:
          'A fill method samples from its best candidates instead of placing the same nine cards '
          + 'every run.',
      },
      {
        products: ['michi'],
        head: 'My Binders comes first',
        kind: 'better',
        area: 'binders',
        body: 'On My binders the shelf is the top of the page for everyone; the curator card and the TCGScan pairing follow it.',
      },
      {
        products: ['michi'],
        head: 'Theme Search is included with PRO',
        kind: 'better',
        area: 'account',
        body: 'Every match of an artwork search now comes with PRO as well as VIP. The plans table says so.',
      },
    ],
  },
  {
    date: '2026-09-06',
    title: 'Share images, a sign-in that follows you, and faster shelves',
    items: [
      {
        products: ['michi'],
        head: 'Share images show the binder',
        kind: 'better',
        area: 'sharing',
        big: true,
        body:
          'A shared link’s picture gives the pages the whole frame on a blurred collage of the '
          + 'binder’s own art.',
      },
      {
        products: ['michi'],
        head: 'Export a public binder for Instagram',
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'A public binder can export its pages as stills and a thirteen-second Reel of the turns, '
          + 'sized for the feed. From the binder header, for owners.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Signed in on one, signed in on the other',
        kind: 'new',
        area: 'account',
        body:
          'Every link from michi-maker to TCGScan, and back, carries your sign-in with it. Arrive '
          + 'on either side already signed in, no second login.',
      },
      {
        products: ['michi'],
        head: 'Shelves list your latest work first',
        kind: 'better',
        area: 'binders',
        body: 'My binders and every profile page order binders by when they were last edited, newest at the top.',
      },
      {
        products: ['michi'],
        head: 'Shelf tiles stand on their own art',
        kind: 'better',
        area: 'binders',
        body: 'A 3x4 binder on the shelf no longer floats in white space: a blur of its own page sits behind it.',
      },
      {
        products: ['michi'],
        head: 'Swapping cards across pages saves cleanly',
        kind: 'fix',
        area: 'binders',
        body: 'Swapping two pockets on different pages in double-sided view no longer asks you to reload.',
      },
      {
        products: ['michi'],
        head: 'A card shows its priciest finish',
        kind: 'better',
        area: 'binders',
        body: 'Where a card has several finishes and you have not picked one, the pocket shows the most valuable instead of a question mark.',
      },
      {
        products: ['michi'],
        head: 'New cards go to the back',
        kind: 'better',
        area: 'binders',
        body: 'Cards added from Browse or your collection land on an empty page at the back of the binder, or a new page there, never in the middle.',
      },
      {
        products: ['michi'],
        head: 'A shared binder fills the window',
        kind: 'better',
        area: 'sharing',
        body:
          'Viewing someone else’s binder uses the whole width on desktop, starts higher on the '
          + 'screen, and fits a 3x3 on a phone with the filmstrip underneath.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'A photographed binder rebuilt whole',
        kind: 'fix',
        area: 'scanning',
        body: 'A binder photographed page by page in TCGScan and rebuilt in michi-maker showed half its cards. It shows all of them.',
      },
      {
        products: ['michi'],
        head: 'Soundtracks play for visitors, with a volume dial',
        kind: 'better',
        area: 'binders',
        body:
          'A binder’s track plays for the people you share it with. The player has a remembered '
          + 'volume dial and one-press play.',
      },
      {
        products: ['michi'],
        head: 'Stock photos in the Art dock',
        kind: 'new',
        area: 'binders',
        body: 'Search Pexels and Pixabay from the Art dock for cover art and for Slice Studio, without leaving the binder.',
      },
      {
        products: ['michi'],
        head: 'Art sheets print tighter',
        kind: 'better',
        area: 'binders',
        body:
          'Art pieces pack edge to edge and folded pieces go four to a sheet, so a print needs fewer '
          + 'sheets. The instructions are their own PDF.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'One control strip in Browse',
        kind: 'better',
        area: 'browse',
        body:
          'Sort, size and the facets sit in one strip that flows or drops down; nothing scrolls '
          + 'sideways. The card sheet shows the card at least as large as a large tile.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Phone feeds breathe',
        kind: 'better',
        area: 'browse',
        body: 'On a phone the Recent and Upcoming feeds show fewer sealed products per set, and set tiles that fit the width.',
      },
      {
        products: ['michi'],
        head: 'Wider guides, four layouts across',
        kind: 'better',
        area: 'binders',
        body:
          'Learn, The michi method, What’s new and the contest page use more of the screen, with '
          + 'bigger pictures.',
      },
      {
        products: ['michi'],
        head: 'The curator card lives on My binders',
        kind: 'better',
        area: 'collection',
        body:
          'Curate from my collection moved from Home to My binders, and shows for guests too.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'The 20% sale runs to December 31st',
        kind: 'better',
        area: 'account',
        body: 'Coupon OFF20_2026, on both apps, through the end of the year.',
      },
    ],
  },
  {
    date: '2026-09-03',
    title: 'Dressed covers, theme search, and guides with pictures',
    items: [
      {
        products: ['michi'],
        head: 'Dress the covers',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Text, stickers and art on all four cover surfaces: fonts including a marker, post-its and '
          + 'postcards, set and series logos, your own art cropped in place, up to twelve pieces a '
          + 'surface. PRO.',
      },
      {
        products: ['michi'],
        head: 'A soundtrack for your binder',
        kind: 'new',
        area: 'binders',
        body:
          'A binder can carry a track of your own, and a page its own. It plays when the binder opens '
          + 'and crossfades on a page turn, with a small player in the header.',
      },
      {
        products: ['michi'],
        head: 'Search the artwork by theme',
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'A Theme Search button beside Tri-Color Search, and theme:, art: and scene: in the search '
          + 'box. Free shows the top results, PRO shows them all.',
      },
      {
        products: ['michi'],
        head: 'Curate from my collection, wherever you are',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'Home, Discover, The michi method, Learn and Welcome all offer the curator: import the '
          + 'cards you own and get a binder built from them.',
      },
      {
        products: ['michi'],
        head: 'Guides show before they tell',
        kind: 'better',
        area: 'binders',
        body:
          'Every how-to on Learn opens on a picture of its subject and gives each step a drawn scene, '
          + 'with buttons that open the real thing.',
      },
      {
        products: ['michi'],
        head: 'The michi method, on real pages',
        kind: 'better',
        area: 'binders',
        body:
          'Each of the eight page styles is now shown as an actual page from one of our binders, with '
          + 'real cards, and tapping one opens the binder it lives in.',
      },
      {
        products: ['michi'],
        head: 'Print from the binder itself',
        kind: 'better',
        area: 'binders',
        body:
          'Print now sits in the binder header next to Share for owners, and next to Duplicate for '
          + 'visitors. The print sampler binder has it too.',
      },
      {
        products: ['michi'],
        head: 'The cheatsheet opens on the good stuff',
        kind: 'better',
        area: 'browse',
        body:
          'New recipes up top: Illustration Rares newest first, Special Illustration Rares by value, '
          + 'full arts, and new and upcoming sets. Every Try it button now reads as a button.',
      },
      {
        products: ['michi'],
        head: 'Binder tiles say their shape',
        kind: 'better',
        area: 'binders',
        body:
          'Every binder tile reads like "3×4 · 12 pages", and a 3×4 binder takes the same box on '
          + 'the shelf as a 3×3 instead of coming out smaller.',
      },
      {
        products: ['michi'],
        head: 'Titles and art explain themselves on hover',
        kind: 'better',
        area: 'binders',
        body:
          'Hovering a binder title, a page title or an art placeholder shows its description at once.',
      },
      {
        products: ['michi'],
        head: 'The contest runs in two rounds',
        kind: 'better',
        area: 'sharing',
        body: 'The binder contest now has a qualifying round and a final, and the final starts from zero.',
      },
      {
        products: ['michi'],
        head: 'The 20% sale is back until November 1st',
        kind: 'better',
        area: 'account',
        body: 'The launch discount on PRO and VIP runs again through November 1st.',
      },
      {
        products: ['michi'],
        head: 'Your sign-up username is the one you get',
        kind: 'fix',
        area: 'account',
        body:
          'The username you choose at sign-up is set when you confirm your email, not asked again on '
          + 'first login. Sign-in offers email and Google.',
      },
      {
        products: ['michi'],
        head: 'An undo cannot touch pages it did not change',
        kind: 'fix',
        area: 'binders',
        body:
          'Undo and redo now write back only the pages they changed. A stale copy of a binder in one '
          + 'tab could previously overwrite a page edited elsewhere.',
      },
      {
        products: ['michi'],
        head: 'The left page title hovers after the first turn',
        kind: 'fix',
        area: 'binders',
        body: 'On a binder with a cover, the left page title stopped responding to hover once you turned past the first spread.',
      },
    ],
  },
  {
    date: '2026-09-01',
    title: 'The binder feels like a binder',
    items: [
      {
        products: ['michi'],
        head: 'Binders turn their pages',
        kind: 'better',
        area: 'binders',
        big: true,
        body:
          'Every binder, in the editor, on a shared link and on the landing page, now turns a '
          + 'real sheet on its rings instead of sliding the whole spread sideways.',
      },
      {
        products: ['michi'],
        head: 'Cards move like cards',
        kind: 'better',
        area: 'binders',
        body:
          'A card springs into its new pocket instead of jumping there, grows and tilts as you '
          + 'pick it up, and shows you the pocket it will land in while you are still dragging.',
      },
      {
        products: ['michi'],
        head: 'Labels sit on the card itself',
        kind: 'better',
        area: 'binders',
        body:
          'Artist, set, number, price, owned and finish sit in fixed places on the card and scale '
          + 'with the pocket. Your picks follow your account.',
      },
      {
        products: ['michi'],
        head: 'Say which printing a pocket shows',
        kind: 'new',
        area: 'binders',
        body:
          'With card labels switched on, a pocket badges its print finish whether or not you own '
          + 'the card, and tapping the badge changes it.',
      },
      {
        products: ['michi'],
        head: 'Search sits beside your binder',
        kind: 'better',
        area: 'binders',
        body:
          'On a wide window the card picker docks in its own column, collapses to a rail, and stays '
          + 'open as you place card after card.',
      },
      {
        products: ['michi'],
        head: 'Framing art got hands',
        kind: 'better',
        area: 'binders',
        body:
          'Slice Studio zooms by how far you pinched, snaps art to pocket lines with guides you can '
          + 'switch off, and a long press picks up a second piece to merge.',
      },
      {
        products: ['michi'],
        head: 'Discover leads with real binders',
        kind: 'better',
        area: 'sharing',
        body:
          'Discover now skips public binders with nothing in them yet, so the shelf is people’s '
          + 'actual work.',
      },
      {
        products: ['tcgscan'],
        head: 'Read a scanned binder page by page',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'Open a binder and see one page at a time in its real pocket layout, turning pages by '
          + 'swipe or tap and tapping a filled pocket for the card in it.',
      },
      {
        products: ['tcgscan'],
        head: 'Photograph a whole binder page',
        kind: 'new',
        area: 'scanning',
        big: true,
        body:
          'One photo of a binder page is now read as a page, empty pockets included, and goes '
          + 'through the same review and filing as a live scan, on the phone and in the browser.',
      },
      {
        products: ['tcgscan'],
        head: 'Choose how sure a pocket must be',
        kind: 'better',
        area: 'scanning',
        body:
          'Binder mode’s Commit tolerance of High, Medium or Low, which decides how many pockets '
          + 'arrive already filled in on the review, is now in the browser scanner too and follows '
          + 'one shared rule.',
      },
    ],
  },
  {
    date: '2026-08-31',
    title: 'Show me the ones I own',
    items: [
      {
        products: ['michi', 'tcgscan'],
        head: 'Show me mine, in one tap',
        kind: 'better',
        area: 'browse',
        big: true,
        body:
          'The Collection and size chips now sit on the series and set screens instead of only '
          + 'after a search, and the Collection chip opens on Owned.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Favourites that recognise themselves',
        kind: 'fix',
        area: 'browse',
        body:
          'A starred search now matches however you tapped the filters in, so the star stops '
          + 'going hollow and piling up duplicates, and a favourite can hold a whole set or series.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Release tags on new and upcoming sets',
        kind: 'new',
        area: 'browse',
        body:
          'Sets, rails and sealed products carry one badge: Upcoming, a countdown, Just Released, '
          + 'Very Recent or Recent.',
      },
      {
        products: ['michi'],
        head: 'The binder gets the screen',
        kind: 'better',
        area: 'binders',
        body:
          'Edit mode opens on your artwork with the forms folded away, the page you are on grows, and '
          + 'the filmstrip stays docked at the bottom.',
      },
      {
        products: ['michi'],
        head: 'Two tabs in one browser can no longer erase each other',
        kind: 'fix',
        area: 'binders',
        body:
          'Only the focused tab writes to a binder, and a failed save shows a banner offering the '
          + 'server’s version instead of failing in silence.',
      },
      {
        products: ['tcgscan'],
        head: 'Your whole catalogue, on the phone',
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'A signed-in phone now holds the full card catalogue, so ownership filters, set '
          + 'completion and instant search work on the device instead of coming back empty.',
      },
      {
        products: ['tcgscan'],
        head: 'Sealed products get their own shelf',
        kind: 'new',
        area: 'browse',
        big: true,
        body:
          'Browse splits into Cards and Sealed, with around 3,000 products grouped by kind, each '
          + 'with its own page, price history and Add to collection, counted against their own '
          + 'allowance rather than scored as zero cards.',
      },
      {
        products: ['tcgscan'],
        head: 'The card page says what a card is',
        kind: 'better',
        area: 'cards',
        body:
          'A card now shows its number, rarity, illustrator, release date, HP, type and evolution, '
          + 'when each copy was scanned, what you paid drawn against the price line, and which '
          + 'binder page and pocket each copy sits in.',
      },
      {
        products: ['tcgscan'],
        head: 'Every copy keeps its own scan photo',
        kind: 'new',
        area: 'collection',
        body:
          'A confirmed card stores the crop the camera actually saw, and switching Card images to '
          + 'My scans in Appearance shows your own photograph on each row instead of catalogue art.',
      },
      {
        products: ['tcgscan'],
        head: 'A card’s own printings before the catalogue',
        kind: 'better',
        area: 'scanning',
        body:
          'When a scanned card has known alternate printings, choosing Not listed now offers just '
          + 'those, each with a hint on telling them apart, before any full catalogue search.',
      },
    ],
  },
  {
    date: '2026-08-30',
    title: 'Your collection, card for card',
    items: [
      {
        products: ['michi'],
        head: 'Rebuild a scanned binder in one tap',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'A binder you scanned in the phone app appears under its collection here and rebuilds '
          + 'pocket for pocket, keeping each page’s shape.',
      },
      {
        products: ['michi'],
        head: 'A pocket holds one of your cards',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'Placing a card you own claims a specific copy: the app asks which when there is a choice, '
          + 'and a My card button changes or hands it back.',
      },
      {
        products: ['michi'],
        head: 'Collections, not Portfolios',
        kind: 'better',
        area: 'collection',
        body:
          'My collection calls its groups Collections, opens on them by default, and splits its '
          + 'controls into what you are looking at and what you are about to do.',
      },
      {
        products: ['michi'],
        head: 'Browse People finds more than the As',
        kind: 'better',
        area: 'sharing',
        body:
          'The People list is ranked by community upvotes, with Show more, so builders past the first '
          + 'thirty can be found by browsing.',
      },
      {
        products: ['tcgscan'],
        head: 'Move, rename and delete your buckets',
        kind: 'new',
        area: 'collection',
        body:
          'Cards can be repositioned inside a pile, moved between piles or filed in from a search, '
          + 'and a binder or pile can be renamed or dismantled without running a scan.',
      },
      {
        products: ['tcgscan'],
        head: 'TCGplayer links beside eBay',
        kind: 'new',
        area: 'cards',
        body:
          'Card pages, sealed pages, browse, collection rows and scan results now offer a direct '
          + 'TCGplayer link next to the existing eBay search, and the disclosure names both as '
          + 'affiliate partners.',
      },
      {
        products: ['tcgscan'],
        head: 'Keep the page art from an empty pocket',
        kind: 'new',
        area: 'scanning',
        body:
          'A pocket the scanner reads nothing in now shows its crop and asks whether it is art '
          + 'worth keeping, and a binder submit that saved some offers to open it on michi-maker.',
      },
      {
        products: ['tcgscan'],
        head: 'One purchase date, remembered everywhere',
        kind: 'fix',
        area: 'collection',
        body:
          'A purchase date chosen anywhere now applies to the scanner and the add sheet alike and '
          + 'survives a restart.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Card prices up to date again',
        kind: 'fix',
        area: 'cards',
        body:
          'Five weeks of price collection had failed silently. The backlog is swept and published, '
          + 'with a check that makes an empty sweep fail loudly.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Sealed price history back to daily',
        kind: 'fix',
        area: 'cards',
        body:
          'A month of sealed prices had been stored weekly. The window is refetched, so a chart shows '
          + 'about thirty points instead of three.',
      },
    ],
  },
  {
    date: '2026-08-29',
    title: 'Limits that explain themselves',
    items: [
      {
        products: ['michi'],
        head: 'Hitting a limit now shows the way out',
        kind: 'better',
        area: 'account',
        body:
          'The first time you hit a plan limit each day, a dialog names the wall and what opens it; '
          + 'after that, a toast with the same button.',
      },
      {
        products: ['michi'],
        head: 'The PRO trial waits where you hit the wall',
        kind: 'better',
        area: 'account',
        body:
          'The free trial is offered at the binder, page and artwork caps, and says plainly that no '
          + 'card is required.',
      },
      {
        products: ['michi'],
        head: 'Filter your shelf by public or private',
        kind: 'new',
        area: 'binders',
        body:
          'My binders gains All, Public and Private filters each carrying its count, and the '
          + 'confirmation toast stays up long enough to read and links straight to the binder.',
      },
      {
        products: ['michi'],
        head: 'Shared links unfurl with the right preview',
        kind: 'fix',
        area: 'sharing',
        body:
          'A shared binder link changes whenever its preview changes, so a re-shared binder no longer '
          + 'unfurls with an old picture.',
      },
      {
        products: ['michi'],
        head: 'Your own card photos in your binder',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'If you scan cards in the phone app, a Scans switch draws your own photographs in the '
          + 'pockets instead of catalogue art. Only you see them.',
      },
      {
        products: ['michi'],
        head: 'Deleting a collection frees its cards',
        kind: 'better',
        area: 'collection',
        body:
          'Cards you had placed from a collection you delete stay in their pockets but stop '
          + 'counting as owned copies, and the delete dialog says so before you confirm.',
      },
      {
        products: ['tcgscan'],
        head: 'Search, sort and scope a collection',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'A collection can be narrowed to one binder, one pile or the loose cards, searched by '
          + 'name, set or number, and sorted by value, name, date or where a card lives, with '
          + 'multiple copies collapsed into one row you can open.',
      },
      {
        products: ['tcgscan'],
        head: 'A screen for every scan session',
        kind: 'new',
        area: 'scanning',
        body:
          'Each scan session is listed with where it went, the pages it created and the cards it '
          + 'could not name, and a session already committed can be reversed or moved onto '
          + 'different binder pages afterwards.',
      },
      {
        products: ['tcgscan'],
        head: 'Piles record which way you stacked',
        kind: 'new',
        area: 'collection',
        body:
          'A pile now asks whether you dropped each card on top or sent it to the back and '
          + 'remembers the answer, and every row says where it sits, such as 3 from the front of 58.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Illustrator and evolution data filled in',
        kind: 'better',
        area: 'cards',
        body:
          'Recovering 5,517 cards lifts illustrator credits from 61 to 73 percent of the catalogue '
          + 'and evolution lines from 54 to 62 percent.',
      },
    ],
  },
  {
    date: '2026-08-27',
    title: 'Where your cards actually live',
    items: [
      {
        products: ['tcgscan'],
        head: 'Binders and piles inside a collection',
        kind: 'new',
        area: 'collection',
        big: true,
        body:
          'A collection now records where cards physically live, so a scan can file into a named '
          + 'binder or pile, and the list shows each one with its card count, what you paid and '
          + 'what it is worth.',
      },
      {
        products: ['tcgscan'],
        head: 'The review adds the cards, not the scan',
        kind: 'better',
        area: 'scanning',
        body:
          'A batched binder or riffle session stages everything and adds nothing to a collection '
          + 'until you press Add, which names the collection and the count, so a discard genuinely '
          + 'keeps a card out instead of reporting on one already filed.',
      },
      {
        products: ['tcgscan'],
        head: 'A camera that works like the camera',
        kind: 'better',
        area: 'scanning',
        big: true,
        body:
          'The scan screen gains a video and photo switch and a real shutter with riffle or binder '
          + 'mode and set scope either side of it, and the photo review reuses the same layout so '
          + 'the controls do not move under your thumb.',
      },
      {
        products: ['tcgscan'],
        head: 'The viewfinder says what it believes',
        kind: 'better',
        area: 'scanning',
        body:
          'Card boxes read amber while the scanner is deciding, blue when it has an answer and '
          + 'green with a tick once the session has counted the card, and the scanner names each '
          + 'loading step instead of stalling silently on the first shot.',
      },
      {
        products: ['tcgscan'],
        head: 'Hands-free adding armed by default',
        kind: 'better',
        area: 'scanning',
        body:
          'Live riffle and binder scanning opens with hands-free adding switched on, shows the last '
          + 'card added with an Undo beside it, and lets you change any card it took.',
      },
    ],
  },
  {
    date: '2026-08-26',
    title: 'Sharing, opened up',
    items: [
      {
        products: ['michi'],
        head: 'Your profile photo is yours to give',
        kind: 'better',
        area: 'account',
        body:
          'Photos copied from your Google account have been taken down. Next time you sign in we '
          + 'will show you yours and ask whether to put it on your profile.',
      },
      {
        products: ['michi'],
        head: 'Share once, and new binders start out public',
        kind: 'better',
        area: 'sharing',
        big: true,
        body:
          'Turn sharing on once and every new binder starts out public. Existing binders are '
          + 'untouched, and anything can be made private again.',
      },
      {
        products: ['michi'],
        head: 'Profiles get a face and a voice',
        kind: 'new',
        area: 'account',
        body:
          'Add a photo and a short bio from your account sheet. The photo shows on your profile '
          + 'and in people search, and the bio on your profile.',
      },
      {
        products: ['michi'],
        head: 'Imported art can be shared',
        kind: 'better',
        area: 'sharing',
        body:
          'Art you bring in from a link can now appear in your public binders, shown with its '
          + 'credit. If it is not saved to your account yet, Share offers to save copies in one tap.',
      },
      {
        products: ['michi'],
        head: 'Better reporting',
        kind: 'better',
        area: 'sharing',
        body: 'Profiles can be reported as well as binders, not just binders.',
      },
      {
        products: ['michi'],
        head: 'Every binder shows who made it',
        kind: 'new',
        area: 'sharing',
        body:
          'Discover tiles, the featured shelf on the home page and the binder page itself now '
          + 'carry the builder’s picture and name, and their picture opens their profile.',
      },
      {
        products: ['michi'],
        head: 'Profile links read as your name',
        kind: 'better',
        area: 'account',
        body:
          'Your public profile now lives at /u/yourname instead of a long id, and every link '
          + 'already shared in the old form still opens.',
      },
      {
        products: ['michi'],
        head: 'Signing in from www works again',
        kind: 'fix',
        area: 'account',
        body:
          'Google sign-in started from www.michi-maker.com used to land on a dead address, and www '
          + 'now redirects to the main site before the app loads.',
      },
    ],
  },
  {
    date: '2026-08-24',
    title: 'A catalogue with its cards back',
    items: [
      {
        products: ['michi'],
        head: 'New cards land on the page you are on',
        kind: 'better',
        area: 'binders',
        body:
          'Adding a batch fills the page in front of you and grows forward, and any added page takes '
          + 'the binder’s own pocket layout.',
      },
      {
        products: ['michi'],
        head: 'Fill page spreads across the family',
        kind: 'better',
        area: 'binders',
        big: true,
        body:
          'Fill page places one of every subject before a second of any, so an Eevee page is the '
          + 'whole evolution line. A guide at /auto-fill-methods shows all eight methods.',
      },
      {
        products: ['michi'],
        head: 'New accounts stop being treated as guests',
        kind: 'fix',
        area: 'account',
        body:
          'Upgrading a guest account to a real one no longer leaves you on guest limits for up to '
          + 'an hour, so the trial, likes and upvotes work from the moment you sign up.',
      },
      {
        products: ['michi'],
        head: 'See what the community has built',
        kind: 'new',
        area: 'sharing',
        body:
          'The landing page carries five running totals of what everyone here has made: '
          + 'collectors, binders, pages, cards placed and artwork placed.',
      },
      {
        products: ['tcgscan'],
        head: 'A newer model, and more cards found',
        kind: 'better',
        area: 'scanning',
        big: true,
        body:
          'Scanning runs an updated recognition model that can be rolled out or pulled back '
          + 'without an app release, About names the model and the date it changed, and a lower '
          + 'detection floor recovers energy cards that were being dropped before.',
      },
      {
        products: ['tcgscan'],
        head: 'Syncing on the web stops getting stuck',
        kind: 'fix',
        area: 'collection',
        body:
          'A collection synced in the browser could hit a storage limit and then refuse to sync '
          + 'again with an error that could not be cleared, which is fixed, and the app now says '
          + 'what went wrong instead of only that something did.',
      },
      {
        products: ['tcgscan'],
        head: 'Sign in with Google on a cold launch',
        kind: 'fix',
        area: 'account',
        body:
          'A returning user can sign in with Google again after a fresh launch, where the attempt '
          + 'used to be refused because the app had already made them an anonymous guest.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Missing cards back in the catalogue',
        kind: 'fix',
        area: 'cards',
        big: true,
        body:
          'A paging bug in the card feed had been silently skipping products, dropping 247 cards '
          + 'including 215 from World Championship Decks, and they are searchable again.',
      },
      {
        products: ['michi', 'tcgscan'],
        head: 'Different printings no longer collapse',
        kind: 'new',
        area: 'cards',
        body:
          'Cards now record their printing and stamp, so 4,527 print variants and 504 stamped '
          + 'cards are stored and priced as their own entries instead of merging into one.',
      },
    ],
  },
  {
    date: '2026-08-23',
    title: 'Discover',
    items: [
      {
        products: ['michi'],
        head: 'A place to browse everything public',
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'The Discover page shows public binders newest-first or most-liked, with current '
          + 'contest entries up front.',
      },
    ],
  },
  {
    date: '2026-08-04',
    title: 'Link previews, your pick',
    items: [
      {
        products: ['michi'],
        head: 'Choose the pages your share link shows',
        kind: 'new',
        area: 'sharing',
        body:
          'Pick up to two pages to feature in the preview image when you share a binder link, '
          + 'or leave it on auto and we pick your fullest pages.',
      },
    ],
  },
  {
    date: '2026-07-25',
    title: 'The contest, and search',
    items: [
      {
        products: ['michi'],
        head: 'The First Annual Binder Contest',
        kind: 'new',
        area: 'sharing',
        big: true,
        body:
          'Enter a public binder, pick a category, and climb the leaderboard on likes.',
      },
      {
        products: ['michi'],
        head: 'Search public binders',
        kind: 'new',
        area: 'sharing',
        body: 'Find binders by title, description, or the builder’s @username.',
      },
    ],
  },
  {
    date: '2026-07-22',
    title: 'Pro plans',
    items: [
      {
        products: ['michi'],
        head: 'michi Pro launched',
        kind: 'new',
        area: 'account',
        big: true,
        body:
          'Higher binder, page, and artwork caps, plus a bigger print allowance, for the '
          + 'collectors who build in bulk.',
      },
    ],
  },
  {
    date: '2026-07-16',
    title: 'Print-ready exports',
    items: [
      {
        products: ['michi'],
        head: 'From screen to sleeve',
        kind: 'new',
        area: 'binders',
        big: true,
        body:
          'Export binder pages as print-ready PDFs at true card size, built in your browser and '
          + 'ready for home printing.',
      },
    ],
  },
  {
    date: '2026-07-11',
    title: 'Community basics',
    items: [
      {
        products: ['michi'],
        head: 'Likes, featured binders, and people search',
        kind: 'new',
        area: 'sharing',
        body:
          'Like public binders, see a rolling shelf of the community’s favorites on the '
          + 'home page, and find (and upvote) other builders in people search.',
      },
    ],
  },
];

/**
 * HOW FAR BACK THE PAGE LOOKS (owner, 2026-09-21). A changelog that opens on July is a history
 * book; three months is what a returning reader would call "lately". The window is applied to the
 * batch date, so a batch is in or out whole, the way it is read.
 */
export const RECENCY_OPTIONS = [
  { id: '1w', label: '1 Week', days: 7 },
  { id: '3w', label: '3 Weeks', days: 21 },
  { id: '3m', label: '3 Months', days: 91 },
  { id: '1y', label: '1 Year', days: 365 },
  { id: 'all', label: 'All Time', days: null },
] as const;
export type RecencyId = (typeof RECENCY_OPTIONS)[number]['id'];
export const DEFAULT_RECENCY: RecencyId = '3m';

/**
 * FRESH means within the last week. A pinned item this new is the one thing a returning visitor
 * has not seen yet: the page highlights it, and the rail's What's New link lights up while one
 * exists (nav/AppRail.web), so the light goes out by itself seven days after the batch's date.
 */
export const FRESH_DAYS = 7;

const DAY_MS = 86_400_000;

/** True when the batch dated `iso` is within `days` of `now`; a null window is all time. */
export function isWithin(iso: string, days: number | null, now: number = Date.now()): boolean {
  if (days === null) return true;
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t)) return true; // a malformed date is a bug in the entry, not a reason to hide it
  return now - t <= days * DAY_MS;
}

/** The pinned items on batches dated within the last week: what the rail's glow stands for. */
export function freshPinned(now: number = Date.now()): ChangelogItem[] {
  return CHANGELOG.filter((e) => isWithin(e.date, FRESH_DAYS, now)).flatMap((e) => e.items.filter((i) => i.pinned));
}
