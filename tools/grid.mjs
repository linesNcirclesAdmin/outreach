// Grid composer: turns TheBar's outputs for one company into a single email image.
//
//   node tools/grid.mjs <slug>
//
// Reads  playbook/companies/assets/<slug>/brand.json
//        playbook/companies/assets/<slug>/thebar/{website,document,presentation}/*.html
// Writes playbook/companies/assets/<slug>/shots/*.png   (one render per output)
//        playbook/companies/assets/<slug>/grid.jpg       (1200px wide, shown at 600px in the email, <200 KB)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slug = process.argv[2];
if (!slug) { console.error('usage: node tools/grid.mjs <slug>'); process.exit(1); }
const DIR = path.join(ROOT, 'playbook/companies/assets', slug);
const brand = JSON.parse(fs.readFileSync(path.join(DIR, 'brand.json'), 'utf8'));
const SHOTS = path.join(DIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const htmlIn = (kind) => {
  const d = path.join(DIR, 'thebar', kind);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => /\.html?$/i.test(f)).sort((a, b) => (/^index/i.test(a) ? -1 : /^index/i.test(b) ? 1 : a.localeCompare(b))).map((f) => path.join(d, f));
};
const dataUri = (file) => 'data:image/' + (file.endsWith('.jpg') ? 'jpeg' : 'png') + ';base64,' + fs.readFileSync(file).toString('base64');

const browser = await chromium.launch({ channel: 'msedge' });
const shots = { website: null, document: null, slides: [] };

async function render(file, viewport, out, { fullHeight = false, clipHeight } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 60000 });
  await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200); // fonts, CDN Tailwind, chart animations
  // stop entrance animations from leaving things half-faded
  await p.addStyleTag({ content: '*{animation-delay:0s!important;animation-duration:0s!important;transition:none!important}' }).catch(() => {});
  await p.waitForTimeout(300);
  const h = fullHeight ? await p.evaluate(() => document.documentElement.scrollHeight) : viewport.height;
  await p.screenshot({ path: out, clip: { x: 0, y: 0, width: viewport.width, height: Math.min(h, clipHeight || h) } });
  await ctx.close();
  return out;
}

// website: the first screen at desktop width
const site = htmlIn('website')[0];
if (site) shots.website = await render(site, { width: 1440, height: Number(brand.website_height) || 900 }, path.join(SHOTS, 'website.png'));

// document: the first page (TheBar documents are page-sized HTML; render at A4/Letter width)
const doc = htmlIn('document')[0];
if (doc) shots.document = await render(doc, { width: 850, height: 1100 }, path.join(SHOTS, 'document.png'));

// presentation: one file per slide, or one file with many slides in it
const deckFiles = htmlIn('presentation');
if (deckFiles.length > 1) {
  for (const [i, f] of deckFiles.slice(0, 3).entries()) shots.slides.push(await render(f, { width: 1920, height: 1080 }, path.join(SHOTS, `slide${i + 1}.png`)));
} else if (deckFiles.length === 1 && /deck\.js/.test(fs.readFileSync(deckFiles[0], 'utf8'))) {
  // TheBar's deck viewer (deck.js): show the deck as a person would and step through it with
  // the arrow key, screenshotting each chosen slide exactly as the viewer lays it out
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(deckFiles[0]).href, { waitUntil: 'load', timeout: 60000 });
  await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const total = await p.evaluate(() => document.querySelectorAll('section.slide, .slide').length) || 6;
  const pick = (process.env.GRID_SLIDES || brand.grid_slides || '1,2,3').split(',').map((n) => Number(n) - 1).filter((i) => i >= 0 && i < total).slice(0, 3);
  let at = 0;
  await p.evaluate(() => document.body.focus()).catch(() => {});
  for (const [k, i] of pick.entries()) {
    while (at < i) { await p.keyboard.press('ArrowRight'); at++; await p.waitForTimeout(250); }
    await p.waitForTimeout(900); // slide transition + chart draw
    const out = path.join(SHOTS, `slide${k + 1}.png`);
    await p.screenshot({ path: out });
    shots.slides.push(out);
  }
  await ctx.close();
} else if (deckFiles.length === 1) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  // TheBar decks load a viewer script (deck.js) that shows one slide at a time: block it so the
  // slides render as plain stacked sections we can capture one by one
  await ctx.route((url) => url.pathname.endsWith('/deck.js'), (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(deckFiles[0]).href, { waitUntil: 'load' });
  await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200);
  // Decks are often a viewer showing one slide at a time: show each chosen slide alone,
  // full-frame, and screenshot the viewport.
  const sel = await p.evaluate(() => {
    for (const s of ['section.slide', '.slide', 'section']) if (document.querySelectorAll(s).length > 1) return s;
    return null;
  });
  const total = sel ? await p.locator(sel).count() : 0;
  const pick = (process.env.GRID_SLIDES || brand.grid_slides || '1,2,3').split(',').map((n) => Number(n) - 1).filter((i) => i >= 0 && i < total).slice(0, 3);
  if (sel && pick.length) {
    // each slide at its OWN designed size (e.g. 1280x720), stacked; never resize it, or the layout reflows
    await p.addStyleTag({ content: `*{animation-delay:0s!important;animation-duration:0s!important;transition:none!important}
      ${sel}{display:flex!important;position:relative!important;opacity:1!important;visibility:visible!important;transform:none!important;margin:0 0 20px 0!important}
      html,body,main{height:auto!important;overflow:visible!important}` });
    await p.waitForTimeout(800); // charts redraw at the new size
    for (const [k, i] of pick.entries()) {
      const out = path.join(SHOTS, `slide${k + 1}.png`);
      await p.locator(sel).nth(i).screenshot({ path: out }).catch((e) => console.error(`slide ${i + 1}:`, e.message));
      if (fs.existsSync(out)) shots.slides.push(out);
    }
  } else {
    const out = path.join(SHOTS, 'slide1.png');
    await p.screenshot({ path: out });
    shots.slides.push(out);
  }
  await ctx.close();
}

// ---- compose ----------------------------------------------------------------
const pal = brand.palette || {};
const accent = pal.primary || pal.button || '#111111';
// label text: dark on light accents (e.g. GIANT's #00FF7F), white on dark ones
const lumOf = (h) => { const v = [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const onAccent = lumOf(accent) > 0.55 ? '#0b0b0b' : '#ffffff';
const ink = pal.heading && pal.heading !== '#ffffff' ? pal.heading : '#111111';
const mdFile = path.join(ROOT, 'playbook/companies', slug + '.md');
const name = brand.display_name || (fs.existsSync(mdFile) && fs.readFileSync(mdFile, 'utf8').match(/^# (.+)$/m)?.[1].trim()) || brand.site_name || slug;
const logoBg = brand.logo?.onsite ? (pal.background || '#ffffff') : 'transparent';
const logoFile = brand.logo?.onsite || brand.logo?.png || brand.logo?.file;
const logo = logoFile ? dataUri(path.join(DIR, logoFile)) : null;
const img = (f) => (f ? `<img src="${dataUri(f)}">` : '<div class="missing"></div>');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0}
  body{width:1200px;background:#f4f4f6;font-family:Segoe UI,Arial,sans-serif;color:${ink};padding:28px}
  .head{display:flex;align-items:center;justify-content:space-between;margin-bottom:22px}
  .head .chip{background:${logoBg};border-radius:10px;padding:${brand.logo?.onsite ? '10px 16px' : '0'};display:inline-flex}
  .head img{height:44px;width:auto;max-width:360px;object-fit:contain}
  .head .tag{font-size:17px;color:#555;text-align:right;line-height:1.35}
  .head .tag b{color:${accent}}
  .row{display:grid;gap:18px}
  .r1{grid-template-columns:1.62fr 1fr;align-items:stretch}
  .r2{grid-template-columns:repeat(${Math.max(shots.slides.length, 1)},1fr);margin-top:18px}
  .card{background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.08);position:relative}
  .card img{display:block;width:100%;height:auto}
  .browser .bar{height:30px;background:#ececef;display:flex;align-items:center;gap:7px;padding:0 12px}
  .browser .bar i{width:10px;height:10px;border-radius:50%;background:#cfcfd4;display:block}
  .doc{padding:0}
  .doc img{position:absolute;inset:0;height:100%;object-fit:cover;object-position:top}
  .label{position:absolute;left:10px;bottom:10px;background:${accent};color:${onAccent};font-size:15px;font-weight:600;padding:5px 12px;border-radius:999px;box-shadow:0 0 0 2px #fff,0 2px 6px rgba(0,0,0,.25)}
  .missing{aspect-ratio:16/10;background:#e9e9ee}
  .foot{margin-top:20px;font-size:15px;color:#777;text-align:center}
</style></head><body>
  <div class="head">${logo ? `<span class="chip"><img src="${logo}"></span>` : `<b style="font-size:28px">${name}</b>`}
    <div class="tag">Samples made for <b>${name}</b><br>in your brand, from one request</div></div>
  <div class="row r1">
    <div class="card browser"><div class="bar"><i></i><i></i><i></i></div>${img(shots.website)}<span class="label">Website</span></div>
    <div class="card doc">${img(shots.document)}<span class="label">Report</span></div>
  </div>
  ${shots.slides.length ? `<div class="row r2">${shots.slides.map((s, i) => `<div class="card">${img(s)}${i === 0 ? '<span class="label">Presentation</span>' : ''}</div>`).join('')}</div>` : ''}
  <div class="foot">Made with TheBar by linesNcircles · editable as PowerPoint, Word or PDF</div>
</body></html>`;

const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
await p.setContent(html, { waitUntil: 'load' });
const out = path.join(DIR, 'grid.jpg');
// shrink quality until the file fits the 200 KB budget for an inline email image
for (const q of [82, 74, 66, 58, 50]) {
  await p.screenshot({ path: out, type: 'jpeg', quality: q, fullPage: true });
  if (fs.statSync(out).size <= 200 * 1024) break;
}
fs.writeFileSync(path.join(DIR, 'grid.html'), html);
await browser.close();
console.log(JSON.stringify({ grid: path.relative(ROOT, out), kb: Math.round(fs.statSync(out).size / 1024), website: !!shots.website, document: !!shots.document, slides: shots.slides.length }));
