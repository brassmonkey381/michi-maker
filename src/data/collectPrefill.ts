/**
 * MIC-093: /collect opened from a link, already asked. The /pokemon/<slug> pages link to
 * `/collect?kind=species&pokemon=<slug>&lang=both&cameos=1`; this turns those params into the
 * builder's own state (Pokédex names, as the name chips hold them). Pure: the screen applies it
 * once per link. Anything unreadable gives null, which leaves the page as it opens today. A kind
 * with no Pokémon named (the button on /pokemon) opens that kind, ready for a name.
 */
import { type CollectorLanguage, POKEDEX } from './collectorBinders.ts';

/** Names one binder can hold (MIC-091); the screen's chips use the same number. */
export const MAX_SUBJECTS = 12;

export type CollectPrefill = {
  kind: 'species' | 'line';
  subjects: string[];
  /** null when the link names no language: the page keeps its own default. */
  lang: CollectorLanguage | null;
  cameos: boolean;
  /** MIC-095: `level=master` asks for every print; anything else is complete, as links always were. */
  level: 'complete' | 'master';
};

type Param = string | string[] | undefined;
export type CollectParams = { kind?: Param; pokemon?: Param; lang?: Param; cameos?: Param; level?: Param };

/** The slug a species has in /pokemon/<slug>: lowercase ascii kebab, the Nidorans by -f and -m. */
export function pokemonSlug(name: string): string {
  return name
    .replace('♀', '-f')
    .replace('♂', '-m')
    .normalize('NFD')
    .replace(/[\u0300-\u036f'\u2019.]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The search for a Pokémon's cameos. The data's tags are slugs; a name with a space, a dot, an
 *  apostrophe or an accent matches none of them. */
export const cameoQuery = (name: string): string => `cameo:${pokemonSlug(name)}`;

const NAME_BY_SLUG: ReadonlyMap<string, string> = new Map(POKEDEX.map((n) => [pokemonSlug(n), n]));

const first = (v: Param): string => (Array.isArray(v) ? v[0] : v) ?? '';

export function parseCollectPrefill(params: CollectParams): CollectPrefill | null {
  const kind = first(params.kind).trim().toLowerCase();
  if (kind !== 'species' && kind !== 'line') return null;
  // `pokemon=a,b` and `pokemon=a&pokemon=b` read the same.
  const slugs = [params.pokemon ?? []].flat().join(',').split(',');
  const names = slugs.map((s) => NAME_BY_SLUG.get(s.trim().toLowerCase())).filter((n) => n !== undefined);
  const subjects = [...new Set(names)].slice(0, MAX_SUBJECTS);
  if (!subjects.length && slugs.some((s) => s.trim())) return null;
  const lang = first(params.lang).trim().toLowerCase();
  return { kind, subjects, lang: lang === 'en' || lang === 'ja' || lang === 'both' ? lang : null, cameos: first(params.cameos) === '1', level: first(params.level).trim().toLowerCase() === 'master' ? 'master' : 'complete' };
}
