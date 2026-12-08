// Contact sheet of every slide in a company's TheBar deck, numbered, to pick the best ones for the grid.
//   node tools/deck_contact_sheet.mjs <slug>   ->  playbook/companies/assets/<slug>/shots/deck_sheet.jpg
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slug = process.argv[2];
const dir = path.join(ROOT, 'playbook/companies/assets', slug, 'thebar/presentation');
const file = fs.readdirSync(dir).find((f) => f.endsWith('.html'));
const b = await chromium.launch({ channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto(pathToFileURL(path.join(dir, file)).href, { waitUntil: 'load' });
await p.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(1500);
await p.evaluate(() => document.body.focus());
const n = await p.evaluate(() => document.querySelectorAll('section.slide, .slide').length) || 6;
const shots = [];
for (let i = 0; i < n; i++) {
  if (i) await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(900);
  shots.push((await p.screenshot({ type: 'jpeg', quality: 70 })).toString('base64'));
}
await p.setViewportSize({ width: 1500, height: 600 });
await p.setContent(`<body style="margin:0;background:#888;display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px">${shots
  .map((s, i) => `<div style="position:relative"><img style="width:100%;display:block" src="data:image/jpeg;base64,${s}"><b style="position:absolute;top:4px;left:6px;background:#e00;color:#fff;padding:2px 8px;font:bold 22px Arial">${i + 1}</b></div>`)
  .join('')}</body>`);
const out = path.join(ROOT, 'playbook/companies/assets', slug, 'shots/deck_sheet.jpg');
fs.mkdirSync(path.dirname(out), { recursive: true });
await p.screenshot({ path: out, type: 'jpeg', quality: 80, fullPage: true });
await b.close();
console.log(path.relative(ROOT, out), `${n} slides`);
