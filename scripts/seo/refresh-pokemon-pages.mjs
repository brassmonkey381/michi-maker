/**
 * REFRESH THE /pokemon PAGES' DATA BEFORE A DEPLOY (MIC-093). One command:
 *
 *   node scripts/seo/refresh-pokemon-pages.mjs [--data <folder holding catalog.json and catalog_jp.json>]
 *
 * Cards come from the two local exports in ../tcgscan-data/pipeline/work (or --data, or
 * TCGSCAN_DATA_WORK). Current prices and the image manifest are downloaded from the data server's
 * public browse bucket into state/ and deleted after. Leaves scripts/seo/pokemon-pages.json,
 * api/_pokemon.json and api/_pokemonOg.json changed for you to commit. No key is used or printed; the bucket URL comes from
 * EXPO_PUBLIC_CATALOG_BROWSE_URL (environment or .env), read silently.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function browseUrl() {
  if (process.env.EXPO_PUBLIC_CATALOG_BROWSE_URL) return process.env.EXPO_PUBLIC_CATALOG_BROWSE_URL;
  const env = path.join(ROOT, '.env');
  if (!fs.existsSync(env)) return '';
  const line = fs.readFileSync(env, 'utf8').split(/\r?\n/).find((l) => l.startsWith('EXPO_PUBLIC_CATALOG_BROWSE_URL='));
  return line ? line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '') : '';
}

/** The exports' folder: --data, the environment, or the sibling repo (one level further up in a worktree). */
function dataDir() {
  const i = process.argv.indexOf('--data');
  const named = i > 0 ? process.argv[i + 1] : process.env.TCGSCAN_DATA_WORK;
  const tries = named ? [named] : ['..', '../..'].map((up) => path.join(ROOT, up, 'tcgscan-data/pipeline/work'));
  return tries.find((d) => fs.existsSync(path.join(d, 'catalog.json')) && fs.existsSync(path.join(d, 'catalog_jp.json')));
}

async function download(url, to) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${path.basename(to)}`);
  fs.writeFileSync(to, new Uint8Array(await res.arrayBuffer()));
  console.log(`  ${path.basename(to)}: ${(fs.statSync(to).size / 1e6).toFixed(1)} MB`);
}

let tmp;
try {
  const bucket = browseUrl();
  if (!bucket) throw new Error('EXPO_PUBLIC_CATALOG_BROWSE_URL is not set (environment or .env)');
  const data = dataDir();
  if (!data) throw new Error('catalog.json and catalog_jp.json not found; pass --data <folder>');
  fs.mkdirSync(path.join(ROOT, 'state'), { recursive: true });
  tmp = fs.mkdtempSync(path.join(ROOT, 'state', 'pokemon-'));
  console.log('[1/3] Downloading prices and the image manifest');
  await download(`${bucket}/prices-summary.json`, path.join(tmp, 'prices.json'));
  await download(`${bucket}/images.json`, path.join(tmp, 'images.json'));
  console.log('[2/3] Snapshot');
  execFileSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      path.join(ROOT, 'scripts/seo/snapshot-pokemon-pages.mjs'),
      '--catalog', path.join(data, 'catalog.json'), '--catalog-ja', path.join(data, 'catalog_jp.json'),
      '--prices', path.join(tmp, 'prices.json'), '--images', path.join(tmp, 'images.json'),
    ],
    { stdio: 'inherit' },
  );
  console.log('[3/3] Share picture list');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/seo/build-pokemon-og-data.mjs')], { stdio: 'inherit' });
  console.log('DONE: commit scripts/seo/pokemon-pages.json, api/_pokemon.json and api/_pokemonOg.json together, then ship.');
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}
