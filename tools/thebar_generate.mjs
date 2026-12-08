// Makes one company's branded samples with TheBar, the way a real user would: one USER prompt with
// attachments (logo + homepage screenshot) through the master agent, then every build tool in its plan.
// Runs against the LOCAL Orchestrator only; everything it makes is saved there (Prompt, Interaction,
// Creation rows in the local database, files in its local storage).
//
//   node tools/thebar_generate.mjs <slug>
//
// Reads  playbook/companies/assets/<slug>/prompts.json   { company, model?, user_prompt, attachments? }
//        (see playbook/03_thebar_prompts.md), plus logo_onsite.png / homepage.jpg
// Writes playbook/companies/assets/<slug>/thebar/<kind>/*.html   (kind = website | document | presentation)
//        playbook/companies/assets/<slug>/thebar/run.json         (chat, prompt id, plan, creation ids)
//        playbook/companies/assets/<slug>/thebar/<kind>/_stream.txt (raw streams, for debugging)
//
// Device token: data/thebar_device.json (an android device on the local server: phones get an
// account straight away, and phone tools return complete standalone HTML).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fixUploadLinks } from './fix_upload_links.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = (process.env.THEBAR_API || 'http://127.0.0.1:3011/api/v2').replace(/\/+$/, '');
const slug = process.argv[2];
if (!slug) { console.error('usage: node tools/thebar_generate.mjs <slug>'); process.exit(1); }
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) {
  console.error(`Refusing to use ${API}: this tool only talks to the LOCAL Orchestrator.`);
  process.exit(1);
}

const DIR = path.join(ROOT, 'playbook/companies/assets', slug);
const OUT = path.join(DIR, 'thebar');
const spec = JSON.parse(fs.readFileSync(path.join(DIR, 'prompts.json'), 'utf8'));
if (!spec.user_prompt) throw new Error('prompts.json needs "user_prompt" (the full request a user would type)');

const TOOL_KIND = { website_builder: 'website', document_writer_tool: 'document', presentation_maker_tool: 'presentation' };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };

// ---- device -------------------------------------------------------------------------
const DEV_FILE = path.join(ROOT, 'data/thebar_device.json');
async function token() {
  if (fs.existsSync(DEV_FILE)) {
    const d = JSON.parse(fs.readFileSync(DEV_FILE, 'utf8'));
    if (d.api === API && d.token) return d.token;
  }
  const deviceId = 'outreach-' + randomUUID();
  const r = await fetch(`${API}/devices/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId, os: 'android', name: 'Outreach sample generator' }),
  });
  const j = await r.json();
  if (!r.ok || !j.token) throw new Error('device register failed: ' + JSON.stringify(j));
  fs.mkdirSync(path.dirname(DEV_FILE), { recursive: true });
  fs.writeFileSync(DEV_FILE, JSON.stringify({ api: API, deviceId, token: j.token }, null, 2));
  return j.token;
}
const tok = await token();
const auth = { authorization: `Bearer ${tok}` };

// ---- SSE ------------------------------------------------------------------------------
async function central(message, rawFile) {
  const res = await fetch(`${API}/central`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...auth },
    body: JSON.stringify(message),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${await res.text().catch(() => '')}`);
  const out = { text: '', events: [], final: null, error: null, creation: null };
  let raw = '', buf = '';
  const dec = new TextDecoder();
  for await (const chunk of res.body) {
    const s = dec.decode(chunk, { stream: true });
    raw += s; buf += s;
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, i); buf = buf.slice(i + 2);
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (!d || d === '{}') continue;
        let ev; try { ev = JSON.parse(d); } catch { continue; }
        if (typeof ev === 'string') { out.text += ev; continue; }
        if (ev.stop_reason === 'end_of_stream') out.final = ev.message;
        else if (ev.error) out.error = ev.error;
        else if (ev.creation) out.creation = ev.creation;
        else if (!ev.thought) out.events.push(ev);
      }
    }
  }
  if (rawFile) fs.writeFileSync(rawFile, raw);
  return out;
}

const emptyContext = () => ({ browserContext: [], uploadedFilesUrls: [], otherToolContext: [], localFilesPaths: [], screenShots: [], currentToolContext: '', userUploadedFiles: [] });

// ---- 1. chat + USER prompt with attachments ----------------------------------------------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const chat = await (await fetch(`${API}/chats`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...auth },
  body: JSON.stringify({ name: `Outreach samples: ${spec.company || slug}` }),
})).json();
if (!chat.chatId) throw new Error('create chat failed: ' + JSON.stringify(chat));

const attachNames = spec.attachments || ['logo_onsite.png', 'homepage.jpg'];
const attachments = attachNames.map((f) => path.join(DIR, f)).filter((f) => fs.existsSync(f)).map((f) => ({
  // the logo goes up as logo.png so the prompt can say "the attached logo.png"
  name: /^logo_(onsite|wordmark)/.test(path.basename(f)) ? 'logo' + path.extname(f) : path.basename(f),
  mimetype: MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
  data: fs.readFileSync(f).toString('base64'),
}));

const t0 = Date.now();
console.log(`master agent: sending the user prompt (${spec.user_prompt.length} chars) with ${attachments.map((a) => a.name).join(', ')}`);
const master = await central({
  type: 'USER', chatId: chat.chatId, prompt: spec.user_prompt, model: spec.model || 'Cocktail',
  datetime: new Date().toISOString(), context: { ...emptyContext(), userUploadedFiles: attachments },
}, path.join(OUT, '_master_stream.txt'));
if (master.error) throw new Error('master agent: ' + master.error);
const payload = master.final || {};
const plan = payload.output?.executionPlan;
const userPromptId = payload.userPromptId ?? null;
const files = (payload.context?.userUploadedFiles || []).filter((f) => f?.url).map(({ name, mimetype, url }) => ({ name, mimetype, url }));
const blocks = (plan?.EXECUTION || []).filter((b) => b?.TOOLS?.some((t) => TOOL_KIND[t.name]));
console.log(`master agent: prompt #${userPromptId}, ${blocks.reduce((n, b) => n + b.TOOLS.length, 0)} tools planned, ${files.length} files uploaded (${Math.round((Date.now() - t0) / 1000)}s)`);
if (!blocks.length) {
  fs.writeFileSync(path.join(OUT, 'run.json'), JSON.stringify({ chatId: chat.chatId, userPromptId, payload }, null, 2));
  throw new Error('The master agent planned no build tools. Its reply is in thebar/run.json.');
}

// ---- 2. run the plan like the apps do ------------------------------------------------------
const results = [];
const seen = {};
async function runTool(tool) {
  let kind = TOOL_KIND[tool.name];
  seen[kind] = (seen[kind] || 0) + 1;
  if (seen[kind] > 1) kind = `${kind}${seen[kind]}`;
  const dir = path.join(OUT, kind);
  fs.mkdirSync(dir, { recursive: true });
  const r = await central({
    type: 'AI', chatId: chat.chatId, prompt: tool.prompt, model: spec.model || 'Cocktail', userPromptId,
    datetime: new Date().toISOString(), output: { tool: tool.name },
    context: { ...emptyContext(), executionPlan: plan, userUploadedFiles: files },
  }, path.join(dir, '_stream.txt'));
  if (r.error) throw new Error(`${kind}: ${r.error}`);
  const items = parseItems(r.text).filter((x) => x.file_name && x.code);
  if (!items.length) throw new Error(`${kind}: no files in the response`);
  for (const f of items) fs.writeFileSync(path.join(dir, path.basename(f.file_name)), f.code);
  results.push({ kind, tool: tool.name, files: items.map((f) => f.file_name), creation: r.creation ? { id: r.creation.id, project: r.creation.project, version: r.creation.version, type: r.creation.type } : null });
  console.log(`✓ ${kind}: ${items.map((f) => f.file_name).join(', ')}${r.creation ? ` (creation #${r.creation.id})` : ''}`);
}
for (const b of blocks) {
  const tools = b.TOOLS.filter((t) => TOOL_KIND[t.name]);
  const settled = b.TYPE === 'PARALLEL'
    ? await Promise.allSettled(tools.map(runTool))
    : await tools.reduce(async (acc, t) => [...(await acc), await runTool(t).then(() => ({ status: 'fulfilled' }), (e) => ({ status: 'rejected', reason: e }))], Promise.resolve([]));
  for (const s of settled) if (s.status === 'rejected') { console.log(`✗ ${s.reason.message}`); process.exitCode = 1; }
}

fs.writeFileSync(path.join(OUT, 'run.json'), JSON.stringify({
  api: API, chatId: chat.chatId, userPromptId, uploaded: files, plan, projectName: payload.output?.projectName, results,
  seconds: Math.round((Date.now() - t0) / 1000),
}, null, 2));
console.log(`done in ${Math.round((Date.now() - t0) / 1000)}s · run.json written`);
// models sometimes retype the uploaded logo URL with a typo: repair those links
const fixed = fixUploadLinks(slug);
if (fixed) console.log(`repaired ${fixed} mistyped link(s) to uploaded files`);

// the tools answer with one JSON array of {message, project_name, file_name, code, final_message}
function parseItems(text) {
  const start = text.indexOf('['), end = text.lastIndexOf(']');
  if (start !== -1 && end > start) { try { return JSON.parse(text.slice(start, end + 1)); } catch {} }
  const out = []; let depth = 0, s = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') { if (depth++ === 0) s = i; }
    else if (c === '}' && --depth === 0 && s !== -1) { try { out.push(JSON.parse(text.slice(s, i + 1))); } catch {} s = -1; }
  }
  return out;
}
