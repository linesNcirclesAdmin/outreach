// One command for a company's branded samples + email grid:
//
//   npm run samples -- <slug> [options]
//   node tools/make_samples.mjs <slug> [options]
//
// Steps (each runs only when needed):
//   1. brand kit     tools/brandkit.mjs      → assets/<slug>/brand.json, logo, screenshots
//   ■ CHECK          logo + prompts.json     → stops until prompts.json exists (written by Claude,
//                                              see playbook/03_thebar_prompts.md) and asks you to check the logo
//   2. generate      tools/thebar_generate.mjs (LOCAL TheBar, real prompt + attachments)
//   3. slide sheet   tools/deck_contact_sheet.mjs → assets/<slug>/shots/deck_sheet.jpg
//   ■ CHECK          grid_slides             → stops until you pick slides (--slides 1,2,5)
//   4. grid          tools/grid.mjs          → assets/<slug>/grid.jpg
//
// It never sends email. Sending is a separate, explicit step (see the write-outreach-email skill).
//
// Options:
//   --website <url>     site for the brand kit (default: the Website row in playbook/companies/<slug>.md)
//   --refresh-brand     re-run the brand kit even if brand.json exists
//   --regenerate        run TheBar again even if outputs exist (costs ~40 credits / ~$0.08)
//   --slides 1,2,5      the 3 deck slides for the grid (saved to brand.json for next time)
//   --logo-ok           confirm the logo was checked (skips the logo stop on later runs)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--') && !isValueOf(a));
const opt = (name) => { const i = args.indexOf(`--${name}`); return i === -1 ? null : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
function isValueOf(a) { const i = args.indexOf(a); return i > 0 && ['--website', '--slides'].includes(args[i - 1]); }

if (!slug) {
  console.log('usage: npm run samples -- <slug> [--website <url>] [--slides 1,2,5] [--logo-ok] [--regenerate] [--refresh-brand]');
  process.exit(1);
}

const A = path.join(ROOT, 'playbook/companies/assets', slug);
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const brandFile = path.join(A, 'brand.json');
const promptsFile = path.join(A, 'prompts.json');
const outDir = path.join(A, 'thebar');
const readBrand = () => JSON.parse(fs.readFileSync(brandFile, 'utf8'));
const saveBrand = (b) => fs.writeFileSync(brandFile, JSON.stringify(b, null, 2));

const step = (n, title) => console.log(`\n── ${n}. ${title} ──`);
const stop = (title, lines) => {
  console.log(`\n■ STOP: ${title}`);
  for (const l of lines) console.log('  ' + l);
  console.log(`\nThen run again: npm run samples -- ${slug}`);
  process.exit(2);
};
function run(script, ...params) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', script), ...params], { cwd: ROOT, stdio: 'inherit', env: process.env });
  if (r.status !== 0) { console.log(`\n✗ ${script} failed (exit ${r.status}).`); process.exit(r.status || 1); }
}

// ---- 1. brand kit -----------------------------------------------------------------
if (!fs.existsSync(brandFile) || opt('refresh-brand')) {
  step(1, 'Brand kit');
  let site = opt('website');
  if (!site) {
    const md = path.join(ROOT, 'playbook/companies', `${slug}.md`);
    site = fs.existsSync(md) && fs.readFileSync(md, 'utf8').match(/^\| Website \| (https?:\/\/[^\s|]+)/m)?.[1];
  }
  if (!site) stop('no website to read the brand from', [`Pass --website <url>, or add a "| Website | https://… |" row to playbook/companies/${slug}.md.`, 'No website (or it is down)? Build brand.json by hand from their Instagram/LinkedIn, as for stellar-media.']);
  run('brandkit.mjs', site, slug);
} else {
  step(1, `Brand kit: already there (${rel(brandFile)}); --refresh-brand to redo`);
}

// ---- check: logo + prompts -----------------------------------------------------------
let brand = readBrand();
if (opt('logo-ok')) { brand.logo_checked = true; saveBrand(brand); }
const logoFiles = ['logo_wordmark.png', 'logo_onsite.png', 'logo_onsite.jpg', 'logo_render.png', 'logo.png'].filter((f) => fs.existsSync(path.join(A, f)));
if (!brand.logo_checked) {
  stop('check the logo before anything is generated', [
    `Open: ${logoFiles.map((f) => rel(path.join(A, f))).join(', ') || '(no logo file found)'} and ${rel(path.join(A, 'homepage.jpg'))}`,
    'Wrong crop / grey box / not the real logo? Fix it (transparent wordmark as logo_wordmark.png is best).',
    'When it is right, run again with --logo-ok.',
  ]);
}
if (!fs.existsSync(promptsFile)) {
  stop('prompts.json is missing', [
    `Write ${rel(promptsFile)} following playbook/03_thebar_prompts.md:`,
    '{ "company", "model": "Cocktail", "attachments": ["logo_wordmark.png", "homepage.jpg"], "user_prompt": "<full brief: brand system, 3 deliverables, fictional data>" }',
    '(In Claude Code: ask "write the TheBar prompt for <company>".)',
  ]);
}

// ---- 2. generate ------------------------------------------------------------------------
const hasOutputs = ['website', 'document', 'presentation'].every((k) => fs.existsSync(path.join(outDir, k)) && fs.readdirSync(path.join(outDir, k)).some((f) => f.endsWith('.html')));
if (!hasOutputs || opt('regenerate')) {
  step(2, 'TheBar samples (local Orchestrator)');
  const api = (process.env.THEBAR_API || 'http://127.0.0.1:3011/api/v2').replace(/\/+$/, '');
  const up = await fetch(`${api}/devices/register`, { method: 'OPTIONS' }).then(() => true, () => false);
  if (!up) stop('the local TheBar Orchestrator is not running', ['Start it (separate terminal, keep it open):', '  bash tools/start_local_thebar.sh', 'It uses a separate local database (thebar_outreach) and never production.']);
  run('thebar_generate.mjs', slug);
} else {
  step(2, `TheBar samples: already there (${rel(outDir)}); --regenerate to redo (~$0.08)`);
}

// ---- 3. slide sheet + check ----------------------------------------------------------------
step(3, 'Deck contact sheet');
run('deck_contact_sheet.mjs', slug);
brand = readBrand();
const slidesArg = opt('slides');
if (typeof slidesArg === 'string') {
  if (!/^\d+(,\d+){0,2}$/.test(slidesArg)) stop('bad --slides value', ['Use up to three slide numbers, e.g. --slides 1,2,5']);
  brand.grid_slides = slidesArg; saveBrand(brand);
}
if (!brand.grid_slides) {
  stop('pick the 3 deck slides for the grid', [
    `Open ${rel(path.join(A, 'shots/deck_sheet.jpg'))} (every slide, numbered).`,
    'Skip slides with overflowing charts or cut-off text; prefer cover + a numbers slide + one echoing their own method.',
    'Run again with --slides 1,2,5 (saved for next time).',
  ]);
}

// ---- 4. grid -----------------------------------------------------------------------------------
step(4, `Grid (slides ${brand.grid_slides})`);
const shotsDir = path.join(A, 'shots');
for (const f of fs.existsSync(shotsDir) ? fs.readdirSync(shotsDir) : []) if (/^slide\d+\.png$/.test(f)) fs.rmSync(path.join(shotsDir, f));
run('grid.mjs', slug);

const grid = path.join(A, 'grid.jpg');
const runInfo = fs.existsSync(path.join(outDir, 'run.json')) ? JSON.parse(fs.readFileSync(path.join(outDir, 'run.json'), 'utf8')) : null;
console.log(`\n✓ Done: ${rel(grid)} (${Math.round(fs.statSync(grid).size / 1024)} KB)`);
if (runInfo) console.log(`  TheBar: prompt #${runInfo.userPromptId}, creations ${(runInfo.results || []).map((r) => '#' + r.creation?.id).join(', ')}`);
console.log('  Next: look at the grid, then write the email draft in the company file. Nothing has been sent.');
