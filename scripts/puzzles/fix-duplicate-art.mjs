/**
 * MIC-096: no Daily Puzzle page shows two prints of one picture. Dry run by default; --apply writes.
 *
 *   node scripts/puzzles/fix-duplicate-art.mjs            (reports, writes nothing)
 *   node scripts/puzzles/fix-duplicate-art.mjs --apply    (fixes the puzzles still to come)
 *
 * WHAT COUNTS AS ONE PICTURE: src/data/puzzleArt.ts (same base name + number + HP, or one printing
 * group in the data server's `alternates`). Brian, 2026-12-22: two Suicune 026/094 on one page,
 * an EB Games print and a GameStop print.
 *
 * WHAT IT FIXES: only puzzles dated AFTER today. Nobody has seen those (the read policy hides them
 * until their morning). Today's puzzle and earlier ones are counted and listed, never changed:
 * someone may be part way through today's.
 *
 * HOW: the second print on the puzzle page swaps places with a card from the same binder's spare
 * pages for that puzzle (the pages after it, up to the next puzzle page: the right-hand "nine more
 * matches" page of a fortnight binder, or the "Also matched" pages of an older one), so it still
 * shows both answers. The first spare whose picture is not already on the page wins, in page order.
 * The pocket moves whole (card, print, link to the collection entry), so the spare page stays full.
 * The puzzle row is rewritten in the same transaction with the new cards and picture addresses, and
 * the page-follow trigger then finds it already in line at commit.
 *
 * Output: state/out/mic096-duplicate-art.json (every puzzle with a repeat, before and after, with
 * picture addresses for stills). No secret is printed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT, appSql, cardImageUrl, dataSql, fail, imageManifest, puzzleToday, q, step, textArray } from '../lib/michi.mjs';
import { artGroups, duplicatePositions, planArtSwaps } from '../../src/data/puzzleArt.ts';

const APPLY = process.argv.includes('--apply');
const today = puzzleToday();
console.log(`MIC-096 duplicate art in Daily Puzzles. Today (puzzle day): ${today}. ${APPLY ? 'APPLY: puzzles after today get fixed.' : 'DRY RUN: nothing is written.'}`);

const out = join(ROOT, 'state', 'out', 'mic096-duplicate-art.json');
// The last report, if any: every puzzle still to come must hold exactly the cards it listed then,
// which proves an earlier run wrote nothing (or, after an apply, shows what changed).
const previous = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;

step(1, 'every puzzle, and the binder pages behind the ones still to come');
const puzzles = await appSql(`
  select d.id, d.publish_on::text as publish_on, d.card_ids, d.card_image_urls, d.rows, d.cols,
         d.source_page_id, p.binder_id, p.position
    from public.daily_puzzles d
    left join public.binder_pages p on p.id = d.source_page_id
   order by d.publish_on;
`);
console.log(`    ${puzzles.length} puzzles`);
const future = puzzles.filter((d) => d.publish_on > today && d.source_page_id);
const binderIds = [...new Set(future.map((d) => d.binder_id).filter(Boolean))];
const pages = binderIds.length ? await appSql(`
  select p.id, p.binder_id, p.position, p.rows, p.cols
    from public.binder_pages p where p.binder_id = any(${textArray(binderIds)}::uuid[]) order by p.binder_id, p.position;
`) : [];
const slots = pages.length ? await appSql(`
  select s.id, s.page_id, s.row_index, s.col_index, s.card_id
    from public.binder_slots s join public.binder_pages p on p.id = s.page_id
   where s.page_id = any(${textArray(pages.map((p) => p.id))}::uuid[]) and s.slot_type = 'card' and s.card_id is not null
     and s.row_index < p.rows and s.col_index < p.cols
   order by s.page_id, s.row_index, s.col_index;
`) : [];
const puzzlePageIds = new Set(puzzles.map((d) => d.source_page_id).filter(Boolean));
console.log(`    ${future.length} puzzles after today, from ${binderIds.length} binder(s): ${pages.length} pages, ${slots.length} pockets`);

step(2, 'which cards share a picture (catalogue + printing groups)');
const ids = [...new Set([...puzzles.flatMap((d) => d.card_ids ?? []), ...slots.map((s) => s.card_id)])].map(String);
const cards = ids.length ? await dataSql(`select id::text as id, name, number, hp, illustrator from public.cards where id::text = any(${textArray(ids)});`) : [];
const alt = ids.length ? await dataSql(`
  select a.product_id as canon, e->>'id' as member
    from public.alternates a, jsonb_array_elements(a.alternates) e
   where a.product_id = any(${textArray(ids)}) or e->>'id' = any(${textArray(ids)});
`) : [];
const known = new Set(cards.map((c) => c.id));
const missing = ids.filter((id) => !known.has(id));
if (missing.length) console.log(`    note: ${missing.length} card id(s) not in the catalogue, each treated as its own picture: ${missing.slice(0, 10).join(', ')}`);
const groups = artGroups(cards, alt.map((r) => [String(r.canon), String(r.member)]));
const groupOf = (id) => groups.get(String(id)) ?? `id:${id}`;
const nameOf = new Map(cards.map((c) => [c.id, `${c.name} ${c.number}`]));
const label = (id) => `${id} ${nameOf.get(String(id)) ?? '?'}`;
console.log(`    ${cards.length} cards, ${alt.length} printing-group links`);

step(3, 'pages that repeat a picture');
const manifest = await imageManifest();
const report = { today, apply: APPLY, counts: { past: 0, today: 0, future: 0, fixable: 0, unfixable: 0 }, puzzles: [] };
const plans = [];
for (const d of puzzles) {
  const cardIds = (d.card_ids ?? []).map(String);
  const dup = duplicatePositions(cardIds, groupOf);
  if (!dup.length) continue;
  const when = d.publish_on < today ? 'past' : d.publish_on === today ? 'today' : 'future';
  report.counts[when]++;
  const entry = {
    publish_on: d.publish_on, when, id: d.id, cols: d.cols,
    before: cardIds.map((id, i) => ({ id, name: nameOf.get(id) ?? '?', image: d.card_image_urls?.[i] ?? cardImageUrl(manifest, id) ?? null, repeat: dup.includes(i) })),
  };
  console.log(`    ${d.publish_on} (${when}): ${dup.map((i) => `row ${Math.floor(i / d.cols) + 1} card ${(i % d.cols) + 1} repeats, ${label(cardIds[i])}`).join('; ')}`);
  if (when === 'future') {
    const page = pages.find((p) => p.id === d.source_page_id);
    const onPage = slots.filter((s) => s.page_id === d.source_page_id);
    const sameOrder = onPage.map((s) => String(s.card_id)).join(',') === cardIds.join(',');
    const nextPuzzle = pages.filter((p) => p.binder_id === page?.binder_id && p.position > (page?.position ?? 0) && puzzlePageIds.has(p.id))[0];
    const sparePages = pages.filter((p) => p.binder_id === page?.binder_id && p.position > (page?.position ?? 0)
      && (!nextPuzzle || p.position < nextPuzzle.position) && !puzzlePageIds.has(p.id));
    const spareSlots = sparePages.flatMap((p) => slots.filter((s) => s.page_id === p.id));
    const { swaps, short } = planArtSwaps(onPage.map((x) => ({ ...x, card_id: String(x.card_id) })), spareSlots.map((x) => ({ ...x, card_id: String(x.card_id) })), groupOf);
    if (!page || !sameOrder || short > 0) {
      entry.problem = !page ? 'its source page is gone' : !sameOrder ? 'the page and the puzzle disagree (left alone)' : `only ${swaps.length} spare picture(s) for ${dup.length} repeat(s)`;
      report.counts.unfixable++;
      console.log(`        NOT FIXABLE: ${entry.problem}`);
    } else {
      const after = [...cardIds];
      swaps.forEach(({ spare }, k) => { after[dup[k]] = String(spare.card_id); });
      const urls = after.map((id) => cardImageUrl(manifest, id) ?? null);
      if (duplicatePositions(after, groupOf).length) fail(`${d.publish_on}: the fixed page still repeats a picture`);
      entry.after = after.map((id, i) => ({ id, name: nameOf.get(id) ?? '?', image: urls[i], swapped: dup.includes(i) }));
      for (const { repeat, spare } of swaps) console.log(`        swap: pocket ${repeat.id} (${label(repeat.card_id)}) <-> pocket ${spare.id} (${label(spare.card_id)}, page ${sparePages.find((p) => p.id === spare.page_id)?.position})`);
      report.counts.fixable++;
      plans.push({ d, swaps, after, urls });
    }
  }
  report.puzzles.push(entry);
}
console.log(`    repeats: ${report.counts.past} past, ${report.counts.today} today, ${report.counts.future} to come (${report.counts.fixable} fixable, ${report.counts.unfixable} not)`);
mkdirSync(join(ROOT, 'state', 'out'), { recursive: true });
if (previous) {
  const now = new Map(puzzles.map((d) => [d.id, (d.card_ids ?? []).map(String).join(',')]));
  const was = previous.puzzles.filter((p) => p.when === 'future' && p.publish_on > today);
  const same = was.filter((p) => now.get(p.id) === p.before.map((b) => b.id).join(','));
  console.log(`    since the last report (${previous.today}): ${same.length} of ${was.length} puzzles still to come hold the same cards${same.length === was.length ? ' (nothing changed)' : ''}`);
  for (const p of was.filter((x) => !same.includes(x))) console.log(`      changed: ${p.publish_on}`);
}
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`    report: ${out}`);

if (!APPLY) { console.log('DRY RUN DONE. Nothing was written.'); process.exitCode = 0; }
else {
  step(4, `fixing ${plans.length} puzzle(s) still to come`);
  for (const { d, swaps, after, urls } of plans) {
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const { repeat, spare } of swaps) for (const x of [repeat.id, spare.id, repeat.page_id, spare.page_id]) if (!UUID.test(String(x))) fail(`${d.publish_on}: ${x} is not a pocket or page id (nothing written)`);
    // Both pockets trade cells in one statement: unique (page_id, row_index, col_index) is
    // DEFERRABLE INITIALLY DEFERRED (20260906120000), so it is checked at commit, not row by row.
    const values = swaps.flatMap(({ repeat, spare }) => [
      `(${q(repeat.id)}::uuid, ${q(spare.page_id)}::uuid, ${spare.row_index}, ${spare.col_index})`,
      `(${q(spare.id)}::uuid, ${q(repeat.page_id)}::uuid, ${repeat.row_index}, ${repeat.col_index})`,
    ]).join(', ');
    const urlSql = urls.every(Boolean) ? textArray(urls) : 'null';
    await appSql(`
      begin;
      update public.binder_slots s
         set page_id = v.page_id, row_index = v.row_index, col_index = v.col_index
        from (values ${values}) as v(id, page_id, row_index, col_index)
       where s.id = v.id;
      update public.daily_puzzles
         set card_ids = ${textArray(after)}, card_image_urls = ${urlSql}
       where id = ${q(d.id)} and publish_on > public.puzzle_today();
      commit;
    `);
    const [back] = await appSql(`select card_ids from public.daily_puzzles where id = ${q(d.id)};`);
    const got = (back?.card_ids ?? []).map(String);
    if (got.join(',') !== after.join(',')) fail(`${d.publish_on}: read back ${got.join(',')}, expected ${after.join(',')}`);
    if (duplicatePositions(got, groupOf).length) fail(`${d.publish_on}: still repeats a picture after the write`);
    console.log(`    ${d.publish_on}: fixed and read back`);
  }
  console.log(`APPLY DONE: ${plans.length} puzzle(s) fixed. Today's and earlier puzzles were not touched.`);
  process.exitCode = 0;
}
