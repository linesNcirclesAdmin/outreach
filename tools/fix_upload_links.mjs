// After a TheBar run: make sure every link to an UPLOADED file (logo, screenshot) in the outputs
// points at the real uploaded URL. Models sometimes retype the long uploaded URL with a typo
// (e.g. one hex character wrong), which leaves a broken logo. A link is repaired only when it
// clearly refers to one of the uploaded files (same file-name suffix, tiny edit distance).
//
//   node tools/fix_upload_links.mjs <slug>      (also run automatically by thebar_generate.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function fixUploadLinks(slug, log = console.log) {
  const OUT = path.join(ROOT, 'playbook/companies/assets', slug, 'thebar');
  const runFile = path.join(OUT, 'run.json');
  if (!fs.existsSync(runFile)) return 0;
  const uploaded = (JSON.parse(fs.readFileSync(runFile, 'utf8')).uploaded || []).map((u) => u.url).filter(Boolean);
  if (!uploaded.length) return 0;
  const dist = (a, b) => { // Levenshtein, small strings
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  };
  let fixes = 0;
  for (const kind of fs.readdirSync(OUT)) {
    const dir = path.join(OUT, kind);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir).filter((x) => /\.html?$/i.test(x))) {
      const file = path.join(dir, f);
      let html = fs.readFileSync(file, 'utf8');
      const before = html;
      html = html.replace(/https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/local-files\/[^"'\s)<>]+/g, (url) => {
        if (uploaded.includes(url)) return url;
        const tail = url.split('_').pop();
        const match = uploaded.filter((u) => u.split('_').pop() === tail).map((u) => ({ u, d: dist(u, url) })).sort((a, b) => a.d - b.d)[0];
        if (match && match.d <= 4) { fixes++; log(`  fixed link in ${kind}/${f}: …${url.slice(-40)} → …${match.u.slice(-40)}`); return match.u; }
        return url;
      });
      if (html !== before) fs.writeFileSync(file, html);
    }
  }
  return fixes;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const slug = process.argv[2];
  if (!slug) { console.error('usage: node tools/fix_upload_links.mjs <slug>'); process.exit(1); }
  const n = fixUploadLinks(slug);
  console.log(n ? `${n} link(s) fixed` : 'all uploaded-file links OK');
}
