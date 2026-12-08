// Local outreach dashboard + API. Binds to 127.0.0.1 only.
import express from 'express';
import path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import { db, getSettings, setSettings, tx, DEFAULT_SETTINGS } from './src/db.js';
import { sendEmail, verifySmtp, sendTestEmail, liveBlockers, render, leadVars, smtpConfig, fromEmail } from './src/mailer.js';
import { enroll, sendNextNow, startScheduler, state as sendState, sentToday, dueCount, inWindow } from './src/scheduler.js';
import { checkInbox, startInboxPoller, inboxState, imapConfig } from './src/inbox.js';
import { msStatus, startLogin, logout, isMicrosoft } from './src/msauth.js';

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LEAD_FIELDS = ['first_name', 'last_name', 'company', 'title', 'website', 'source', 'notes'];
const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) { res.status(400).json({ error: e.message }); }
};

// ---------- status / settings ----------
app.get('/api/status', wrap(async () => {
  const s = getSettings();
  return {
    microsoft: await msStatus(),
    mode: s.mode, sending_on: s.sending_on === '1', in_window: inWindow(s),
    sent_today: sentToday(), daily_cap: Number(s.daily_cap), due: dueCount(),
    smtp_configured: !!smtpConfig().host, imap_configured: !!imapConfig().host, from_email: fromEmail(),
    live_blockers: liveBlockers(s),
    send_error: sendState.lastError, last_sent: sendState.lastSentAt,
    inbox_error: inboxState.lastError, inbox_last_run: inboxState.lastRun,
  };
}));
app.get('/api/settings', wrap(() => {
  const { imap_last_check, ...s } = getSettings();
  return s;
}));
app.put('/api/settings', wrap((req) => {
  const b = { ...req.body };
  if (b.mode && !['live', 'test', 'dry_run'].includes(b.mode)) throw new Error('Bad mode');
  if (b.test_redirect_to && !EMAIL_RE.test(b.test_redirect_to)) throw new Error('Test address is not a valid email');
  if (b.mode === 'live') {
    const blockers = liveBlockers({ ...getSettings(), ...b });
    if (blockers.length) throw new Error('Cannot switch to live: ' + blockers.join('; '));
  }
  setSettings(b);
  return getSettings();
}));
app.post('/api/sending', wrap((req) => { setSettings({ sending_on: req.body.on ? '1' : '0' }); return { ok: true }; }));
app.post('/api/test-smtp', wrap(() => sendTestEmail()));
app.post('/api/test-imap', wrap(async () => { const r = await checkInbox(); return { ok: true, found: r.found || [] }; }));
app.get('/api/ms/status', wrap(() => msStatus()));
app.post('/api/ms/login', wrap(() => startLogin()));
app.post('/api/ms/logout', wrap(async () => { await logout(); return { ok: true }; }));
app.post('/api/check-inbox', wrap(() => checkInbox()));
app.post('/api/send-next', wrap(async () => (await sendNextNow()) || { none: true }));

// ---------- dashboard stats ----------
app.get('/api/stats', wrap(() => {
  const q = (sql, ...a) => db.prepare(sql).get(...a).n;
  const leadsByStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM leads GROUP BY status').all().map((r) => [r.status, r.n]));
  const sequences = db.prepare('SELECT * FROM sequences ORDER BY id').all().map((seq) => {
    const enrolled = q('SELECT COUNT(*) n FROM enrollments WHERE sequence_id=?', seq.id);
    const byStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM enrollments WHERE sequence_id=? GROUP BY status').all(seq.id).map((r) => [r.status, r.n]));
    const steps = db.prepare(`SELECT s.step_order,
        (SELECT COUNT(*) FROM messages m JOIN enrollments e ON e.id=m.enrollment_id
          WHERE e.sequence_id=s.sequence_id AND m.direction='out' AND m.status='sent' AND m.step_order=s.step_order) sent,
        (SELECT COUNT(DISTINCT m.lead_id) FROM messages m JOIN enrollments e ON e.id=m.enrollment_id
          WHERE e.sequence_id=s.sequence_id AND m.direction='in' AND m.kind IN ('reply','unsubscribe')
          AND (SELECT MAX(o.step_order) FROM messages o WHERE o.enrollment_id=m.enrollment_id AND o.direction='out' AND o.status='sent' AND o.id < m.id)=s.step_order) replies
      FROM steps s WHERE s.sequence_id=? ORDER BY s.step_order`).all(seq.id);
    const contacted = q(`SELECT COUNT(DISTINCT e.id) n FROM enrollments e JOIN messages m ON m.enrollment_id=e.id AND m.direction='out' AND m.status='sent' WHERE e.sequence_id=?`, seq.id);
    return { id: seq.id, name: seq.name, enrolled, contacted, byStatus, steps };
  });
  return {
    leads: q('SELECT COUNT(*) n FROM leads'), leadsByStatus,
    sent: q(`SELECT COUNT(*) n FROM messages WHERE direction='out' AND status='sent'`),
    failed: q(`SELECT COUNT(*) n FROM messages WHERE direction='out' AND status='failed'`),
    replies: q(`SELECT COUNT(DISTINCT lead_id) n FROM messages WHERE direction='in' AND kind='reply'`),
    sequences,
  };
}));

// ---------- leads ----------
app.get('/api/leads', wrap((req) => {
  const { status, q } = req.query;
  const where = [], args = [];
  if (status) { where.push('l.status=?'); args.push(status); }
  if (q) { where.push(`(l.email LIKE ? OR l.first_name LIKE ? OR l.last_name LIKE ? OR l.company LIKE ?)`); args.push(...Array(4).fill(`%${q}%`)); }
  return db.prepare(`SELECT l.*,
      (SELECT s.name FROM enrollments e JOIN sequences s ON s.id=e.sequence_id WHERE e.lead_id=l.id ORDER BY e.id DESC LIMIT 1) sequence,
      (SELECT e.status FROM enrollments e WHERE e.lead_id=l.id ORDER BY e.id DESC LIMIT 1) enr_status,
      (SELECT e.next_step FROM enrollments e WHERE e.lead_id=l.id AND e.status='active' ORDER BY e.id DESC LIMIT 1) next_step,
      (SELECT e.next_send_at FROM enrollments e WHERE e.lead_id=l.id AND e.status='active' ORDER BY e.id DESC LIMIT 1) next_send_at,
      (SELECT MAX(at) FROM messages m WHERE m.lead_id=l.id) last_activity,
      (SELECT COUNT(*) FROM messages m WHERE m.lead_id=l.id AND m.direction='in' AND m.kind!='auto_reply') replies
    FROM leads l ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.id DESC`).all(...args);
}));

function cleanLead(b) {
  const email = String(b.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error(`Invalid email: "${b.email ?? ''}"`);
  const o = { email };
  for (const f of LEAD_FIELDS) o[f] = String(b[f] ?? '').trim();
  return o;
}
function insertLead(l) {
  return db.prepare(`INSERT INTO leads(email, ${LEAD_FIELDS.join(',')}) VALUES(?${',?'.repeat(LEAD_FIELDS.length)})`)
    .run(l.email, ...LEAD_FIELDS.map((f) => l[f])).lastInsertRowid;
}

app.post('/api/leads', wrap((req) => {
  const l = cleanLead(req.body);
  if (db.prepare('SELECT 1 FROM leads WHERE email=?').get(l.email)) throw new Error('That email is already a lead');
  const id = insertLead(l);
  if (req.body.sequence_id) enroll([id], Number(req.body.sequence_id));
  return { id };
}));
app.put('/api/leads/:id', wrap((req) => {
  const l = cleanLead(req.body);
  db.prepare(`UPDATE leads SET email=?, ${LEAD_FIELDS.map((f) => f + '=?').join(',')} WHERE id=?`)
    .run(l.email, ...LEAD_FIELDS.map((f) => l[f]), req.params.id);
  return { ok: true };
}));
app.delete('/api/leads/:id', wrap((req) => { db.prepare('DELETE FROM leads WHERE id=?').run(req.params.id); return { ok: true }; }));
app.post('/api/leads/:id/status', wrap((req) => {
  const st = req.body.status;
  if (!['new', 'replied', 'no_reply', 'unsubscribed', 'bounced'].includes(st)) throw new Error('Bad status');
  tx(() => {
    db.prepare('UPDATE leads SET status=? WHERE id=?').run(st, req.params.id);
    if (['replied', 'unsubscribed', 'bounced'].includes(st))
      db.prepare(`UPDATE enrollments SET status=?, next_send_at=NULL WHERE lead_id=? AND status IN ('active','paused')`).run(st === 'replied' ? 'replied' : st, req.params.id);
  });
  return { ok: true };
}));

// CSV import. Header names are matched loosely ("First Name", "first_name", "firstname"…).
const HEADER_MAP = {
  email: ['email', 'emailaddress', 'e-mail', 'mail'], first_name: ['firstname', 'first', 'givenname', 'name'],
  last_name: ['lastname', 'last', 'surname', 'familyname'], company: ['company', 'companyname', 'organization', 'organisation', 'org', 'business'],
  title: ['title', 'jobtitle', 'role', 'position'], website: ['website', 'url', 'domain', 'site'],
  source: ['source', 'foundat', 'where'], notes: ['notes', 'note', 'comments'],
};
app.post('/api/leads/import', wrap((req) => {
  const rows = parseCsv(String(req.body.csv || ''), { columns: true, skip_empty_lines: true, trim: true, bom: true, relax_column_count: true });
  const norm = (h) => h.toLowerCase().replace(/[\s_.]/g, '');
  const defaultSource = String(req.body.source || '').trim();
  let added = 0, duplicates = 0; const invalid = []; const newIds = [];
  tx(() => {
    for (const r of rows) {
      const o = {};
      for (const [k, v] of Object.entries(r)) {
        const field = Object.entries(HEADER_MAP).find(([, al]) => al.includes(norm(k)))?.[0];
        if (field && !o[field]) o[field] = v;
      }
      // Single "Name" column → split into first/last.
      if (o.first_name && !o.last_name && Object.keys(r).some((k) => norm(k) === 'name') && o.first_name.includes(' ')) {
        const [f, ...rest] = o.first_name.split(/\s+/); o.first_name = f; o.last_name = rest.join(' ');
      }
      if (!o.source && defaultSource) o.source = defaultSource;
      let l; try { l = cleanLead(o); } catch { invalid.push(o.email || JSON.stringify(r).slice(0, 60)); continue; }
      if (db.prepare('SELECT 1 FROM leads WHERE email=?').get(l.email)) { duplicates++; continue; }
      newIds.push(insertLead(l)); added++;
    }
  });
  const enrolled = req.body.sequence_id && newIds.length ? enroll(newIds, Number(req.body.sequence_id)).enrolled : 0;
  return { rows: rows.length, added, duplicates, invalid, enrolled };
}));

app.post('/api/enroll', wrap((req) => enroll((req.body.lead_ids || []).map(Number), Number(req.body.sequence_id))));
app.post('/api/leads/:id/stop', wrap((req) => {
  db.prepare(`UPDATE enrollments SET status='stopped', next_send_at=NULL WHERE lead_id=? AND status IN ('active','paused')`).run(req.params.id);
  db.prepare(`UPDATE leads SET status='no_reply' WHERE id=? AND status='active'`).run(req.params.id);
  return { ok: true };
}));

app.get('/api/inbox', wrap(() => db.prepare(`SELECT m.id, m.kind, m.subject, m.body, m.at, l.id lead_id, l.email, l.first_name, l.last_name, l.company, l.status,
    (SELECT COUNT(*) FROM messages o WHERE o.lead_id=l.id AND o.direction='out' AND o.status='sent' AND o.at > m.at) answered
  FROM messages m JOIN leads l ON l.id=m.lead_id WHERE m.direction='in' ORDER BY m.at DESC LIMIT 300`).all()));

// ---------- conversation thread ----------
app.get('/api/leads/:id/thread', wrap((req) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(req.params.id);
  if (!lead) throw new Error('Lead not found');
  const messages = db.prepare('SELECT * FROM messages WHERE lead_id=? ORDER BY at, id').all(lead.id);
  const enrollments = db.prepare(`SELECT e.*, s.name sequence FROM enrollments e JOIN sequences s ON s.id=e.sequence_id WHERE lead_id=? ORDER BY e.id DESC`).all(lead.id);
  return { lead, messages, enrollments };
}));
app.post('/api/leads/:id/reply', wrap(async (req) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(req.params.id);
  if (!lead) throw new Error('Lead not found');
  if (lead.status === 'unsubscribed') throw new Error('This lead unsubscribed — you can\'t email them.');
  const body = String(req.body.body || '').trim();
  if (!body) throw new Error('Write a message first');
  const all = db.prepare(`SELECT * FROM messages WHERE lead_id=? AND message_id IS NOT NULL AND status IN ('sent','received') ORDER BY at, id`).all(lead.id);
  const last = all.at(-1);
  const subject = String(req.body.subject || '').trim() || (last ? `Re: ${String(last.subject).replace(/^(re:\s*)+/i, '')}` : 'Hello');
  return sendEmail({ lead, kind: 'manual', subject, body, inReplyTo: last?.message_id, references: all.map((m) => m.message_id) });
}));

// ---------- personal emails (composed per lead by Claude, sent on the user's say-so) ----------
// body: { subject?, body, image?, image_alt?, step, next_in_days?, next_note? }
// Step 1 starts a thread; later steps reply in it (blank subject → "Re: ..."). Follow-ups are refused
// once the lead replied, unsubscribed or bounced, so nobody gets chased after answering.
const IMAGE_ROOT = path.resolve('playbook/companies/assets');
app.post('/api/leads/:id/send-personal', wrap(async (req) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(req.params.id);
  if (!lead) throw new Error('Lead not found');
  if (['unsubscribed', 'bounced'].includes(lead.status)) throw new Error(`This lead is ${lead.status}. Not sending.`);
  const step = Math.max(1, Number(req.body.step) || 1);
  if (step > 1 && lead.status === 'replied') throw new Error('This lead already replied: answer them personally instead of sending a follow-up.');
  if (db.prepare(`SELECT 1 FROM enrollments WHERE lead_id=? AND status='active'`).get(lead.id)) throw new Error('This lead is in an automatic sequence. Stop it first.');
  const body = String(req.body.body || '').trim();
  if (!body) throw new Error('The email body is empty');
  let imagePath = null;
  if (req.body.image) {
    imagePath = path.resolve(String(req.body.image));
    if (!imagePath.startsWith(IMAGE_ROOT + path.sep)) throw new Error('Images must come from playbook/companies/assets/');
  }
  const thread = db.prepare(`SELECT * FROM messages WHERE lead_id=? AND message_id IS NOT NULL AND status IN ('sent','received') ORDER BY at, id`).all(lead.id);
  const last = thread.at(-1);
  // the same step-1 email (same subject) never goes out twice; a different email starts its own thread
  const firstSubject = String(req.body.subject || '').trim().toLowerCase();
  // ...unless the caller explicitly asks to resend it (e.g. an updated test copy to yourself)
  if (step === 1 && req.body.resend !== true && thread.some((m) => m.direction === 'out' && m.kind === 'personal' && m.step_order === 1 && String(m.subject).trim().toLowerCase() === firstSubject)) throw new Error('This step-1 email was already sent to this lead');
  const subject = String(req.body.subject || '').trim() || (last ? `Re: ${String(last.subject).replace(/^(re:\s*)+/i, '')}` : '');
  if (!subject) throw new Error('Step 1 needs a subject');
  const r = await sendEmail({
    lead, kind: 'personal', stepOrder: step, subject, body, imagePath, imageAlt: req.body.image_alt,
    inReplyTo: step > 1 ? last?.message_id : undefined, references: step > 1 ? thread.map((m) => m.message_id) : [],
  });
  const days = Number(req.body.next_in_days);
  db.prepare(`UPDATE leads SET status=CASE WHEN status IN ('new','no_reply') THEN 'active' ELSE status END,
      personal_step=?, personal_next_at=?, personal_next_note=? WHERE id=?`)
    .run(step, days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null, days > 0 ? String(req.body.next_note || `step ${step + 1}`) : null, lead.id);
  return r;
}));
// the image a sent email carried, for the thread view
app.get('/api/messages/:id/image', (req, res) => {
  const m = db.prepare('SELECT image FROM messages WHERE id=?').get(req.params.id);
  if (!m?.image || !path.resolve(m.image).startsWith(IMAGE_ROOT + path.sep)) return res.status(404).end();
  res.sendFile(path.resolve(m.image));
});

// ---------- sequences ----------
app.get('/api/sequences', wrap(() => db.prepare('SELECT * FROM sequences ORDER BY id').all().map((s) => ({
  ...s, steps: db.prepare('SELECT * FROM steps WHERE sequence_id=? ORDER BY step_order').all(s.id),
}))));
function saveSteps(id, steps) {
  if (!Array.isArray(steps) || !steps.length) throw new Error('A sequence needs at least one step');
  if (!String(steps[0].subject || '').trim()) throw new Error('Step 1 needs a subject');
  db.prepare('DELETE FROM steps WHERE sequence_id=?').run(id);
  const add = db.prepare('INSERT INTO steps(sequence_id, step_order, delay_days, subject, body) VALUES(?,?,?,?,?)');
  steps.forEach((s, i) => add.run(id, i + 1, Math.max(0, Number(s.delay_days) || 0), String(s.subject || ''), String(s.body || '')));
}
app.post('/api/sequences', wrap((req) => tx(() => {
  const id = db.prepare('INSERT INTO sequences(name) VALUES(?)').run(String(req.body.name || 'New sequence')).lastInsertRowid;
  saveSteps(id, req.body.steps || [{ delay_days: 0, subject: 'Subject', body: 'Hi {{first_name|there}},\n\n' }]);
  return { id };
})));
app.put('/api/sequences/:id', wrap((req) => tx(() => {
  db.prepare('UPDATE sequences SET name=? WHERE id=?').run(String(req.body.name || 'Sequence'), req.params.id);
  saveSteps(req.params.id, req.body.steps);
  // Active enrollments pointing past the new last step are finished.
  const max = db.prepare('SELECT MAX(step_order) m FROM steps WHERE sequence_id=?').get(req.params.id).m;
  db.prepare(`UPDATE enrollments SET status='completed', next_send_at=NULL WHERE sequence_id=? AND status='active' AND next_step>?`).run(req.params.id, max);
  return { ok: true };
})));
app.delete('/api/sequences/:id', wrap((req) => {
  if (db.prepare(`SELECT 1 FROM enrollments WHERE sequence_id=? AND status='active'`).get(req.params.id)) throw new Error('Stop the active leads in this sequence first');
  db.prepare('DELETE FROM sequences WHERE id=?').run(req.params.id); return { ok: true };
}));
app.post('/api/preview', wrap((req) => {
  const lead = req.body.lead_id ? db.prepare('SELECT * FROM leads WHERE id=?').get(req.body.lead_id)
    : { first_name: 'Alex', last_name: 'Smith', company: 'Acme Corp', title: 'Head of Operations', email: 'alex@acme.com' };
  const s = getSettings(); const v = leadVars(lead, s);
  return { subject: render(req.body.subject, v), body: render(req.body.body, v).trim() + '\n\n' + render(s.footer, v).trim() };
}));

const PORT = Number(process.env.PORT || 4321);
startScheduler();
startInboxPoller();
app.listen(PORT, '127.0.0.1', () => console.log(`Outreach dashboard → http://localhost:${PORT}`));
export { app, DEFAULT_SETTINGS };
