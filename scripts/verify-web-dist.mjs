/**
 * Verify web/dist is self-consistent before it can be deployed.
 *
 * A single stale-file cleanup once deleted the CSS bundle (its hash differs from
 * the JS hash), and the site shipped as unstyled raw HTML. The build output's
 * own manifest is the only truth: every asset `index.html` references must
 * exist on disk, and there must be a CSS file, or the build fails loudly here
 * rather than silently in production.
 *
 * Exit 0 = safe to deploy. Exit 1 = do not deploy.
 */
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve from THIS file, not the CWD — the script is invoked from an npm
// script whose working directory may be browser-relative.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const dist = join(ROOT, 'web', 'dist');
const assetsDir = join(dist, 'assets');

const problems = [];

if (!existsSync(dist)) {
  console.error('verify-web-dist: web/dist does not exist — run `npm run build:web` first.');
  process.exit(1);
}

const files = readdirSync(assetsDir);
const html = readFileSync(join(dist, 'index.html'), 'utf8');

// 1. Every referenced asset must exist.
const refs = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
if (refs.length === 0) problems.push('index.html references no /assets/ files');
for (const r of refs) {
  if (!existsSync(join(dist, r.slice(1)))) problems.push(`missing asset: ${r}`);
}

// 2. There must be a stylesheet, or the site renders unstyled.
const css = refs.filter((r) => r.endsWith('.css'));
if (css.length === 0) problems.push('index.html references no stylesheet');

// 3. Stale ENTRY bundles only. `index-*` chunks that index.html no longer
//    references are dead weight and are the exact thing that once made a
//    missing-CSS build look confusing. Runtime chunks (dynamically imported
//    bundles such as jsQR, tesseract) are NOT in the manifest by design, so
//    they must never be pruned here.
const referenced = new Set(refs.map((r) => r.replace(/^\//, '')));
for (const f of files) {
  if (/^index-.+\.(js|css)$/.test(f) && !referenced.has('assets/' + f)) {
    rmSync(join(assetsDir, f), { force: true });
    console.log(`  removed stale entry bundle: assets/${f}`);
  }
}

if (problems.length) {
  console.error('verify-web-dist: BUILD OUTPUT IS NOT DEPLOYABLE');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}

console.log(`verify-web-dist: OK — ${css.length} css, ${refs.filter((r) => r.endsWith('.js')).length} js, all referenced assets present.`);