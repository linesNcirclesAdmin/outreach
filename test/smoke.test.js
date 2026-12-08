// End-to-end smoke test against a local fake SMTP server. Uses a throwaway data dir.
// Run: npm test
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = mkdtempSync(path.join(tmpdir(), 'outreach-test-'));
const inbox = [];
const smtp = new SMTPServer({
  authOptional: true, allowInsecureAuth: true, disabledCommands: ['STARTTLS'], logger: false,
  onAuth: (a, s, cb) => cb(null, { user: a.username }),
  onData(stream, session, cb) {
    simpleParser(stream).then((m) => { inbox.push(m); cb(); }).catch(cb);
  },
});
await new Promise((r) => smtp.listen(2526, '127.0.0.1', r));

Object.assign(process.env, {
  DATA_DIR: dir, PORT: '4399', SMTP_HOST: '127.0.0.1', SMTP_PORT: '2526', SMTP_SECURE: 'false',
  SMTP_USER: 'me@linesncircles.test', SMTP_PASS: 'x', FROM_EMAIL: 'me@linesncircles.test',
});
await import('../server.js');
const { db } = await import('../src/db.js');
const { processInbound } = await import('../src/inbox.js');
await new Promise((r) => setTimeout(r, 300));

const B = 'http://127.0.0.1:4399/api';
async function api(p, body, method) {
  const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json(); return { ok: r.ok, ...j, _arr: Array.isArray(j) ? j : null };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reply = (raw) => simpleParser(Buffer.from(raw.replace(/\n/g, '\r\n')));
let passed = 0; const ok = (msg) => { passed++; console.log('  ✓', msg); };

try {
  const seq = (await api('/sequences'))._arr[0];
  assert.equal(seq.steps.length, 3); ok('starter sequence seeded with 3 steps');

  // Leads: manual + CSV
  const a = await api('/leads', { email: 'Jane@Acme.test', first_name: 'Jane', company: 'Acme' });
  assert.ok(a.id); ok('manual lead added (email lower-cased)');
  assert.equal((await api('/leads', { email: 'jane@acme.test' })).ok, false); ok('duplicate lead rejected');
  const imp = await api('/leads/import', {
    csv: 'Email,Name,Company Name,Job Title\nbob@beta.test,Bob Builder,Beta,CTO\ncarol@gamma.test,Carol,Gamma,COO\nnot-an-email,X,Y,Z\njane@acme.test,Jane,Acme,\n',
    source: 'test directory',
  });
  assert.deepEqual([imp.added, imp.duplicates, imp.invalid.length], [2, 1, 1]); ok('CSV import: 2 added, 1 duplicate, 1 invalid');
  const leads = (await api('/leads'))._arr;
  const bob = leads.find((l) => l.email === 'bob@beta.test');
  assert.equal(bob.last_name, 'Builder'); assert.equal(bob.title, 'CTO'); assert.equal(bob.source, 'test directory');
  ok('CSV header aliases + name split + default source');

  // Live mode is locked until footer is compliant
  assert.equal((await api('/settings', { mode: 'live' }, 'PUT')).ok, false); ok('live mode blocked with placeholder footer');
  const footer = '--\n{{sender_name}}\n123 Test St, London ON\nReply "unsubscribe" to opt out.';
  assert.ok((await api('/settings', { mode: 'live', from_name: 'Sam Sender', footer, delay_min_sec: 0, delay_max_sec: 0 }, 'PUT')).ok);
  ok('live mode allowed after footer + sender set');

  const en = await api('/enroll', { lead_ids: leads.map((l) => l.id), sequence_id: seq.id });
  assert.equal(en.enrolled, 3); ok('3 leads enrolled');
  assert.equal((await api('/enroll', { lead_ids: [bob.id], sequence_id: seq.id })).enrolled, 0); ok('double enrolment prevented');

  for (let i = 0; i < 3; i++) assert.ok((await api('/send-next', {})).messageId);
  await wait(200);
  assert.equal(inbox.length, 3); ok('3 step-1 emails delivered to SMTP');
  const toBob = inbox.find((m) => m.to.value[0].address === 'bob@beta.test');
  assert.equal(toBob.subject, 'Quick question about reporting at Beta');
  assert.match(toBob.text, /^Hi Bob,/); assert.match(toBob.text, /123 Test St/); assert.match(toBob.text, /\nSam\n/);
  assert.equal(toBob.from.value[0].name, 'Sam Sender');
  assert.ok(toBob.headerLines.some((h) => h.key === 'list-unsubscribe' && /mailto:me@linesncircles\.test\?subject=unsubscribe/.test(h.line)));
  ok('merge fields, sender name, footer and List-Unsubscribe header present');
  assert.equal((await api('/send-next', {})).none, true); ok('nothing else due (follow-ups wait 3 days)');

  // Bob replies -> sequence stops
  const bobMid = db.prepare(`SELECT message_id FROM messages WHERE to_addr='bob@beta.test' AND direction='out'`).get().message_id;
  const r1 = processInbound(await reply(`From: Bob <bob@beta.test>\nTo: me@linesncircles.test\nSubject: Re: Quick question\nMessage-ID: <r1@beta.test>\nIn-Reply-To: ${bobMid}\nReferences: ${bobMid}\n\nSure, Tuesday works.\n\nOn Mon, Sam wrote:\n> Hi Bob,\n> quoted\n`));
  assert.equal(r1, 'reply from bob@beta.test');
  let t = await api(`/leads/${bob.id}/thread`);
  assert.equal(t.lead.status, 'replied'); assert.equal(t.enrollments[0].status, 'replied');
  assert.equal(t.messages.at(-1).body, 'Sure, Tuesday works.'); ok('reply matched by thread, quoted text stripped, sequence stopped');
  assert.equal(processInbound(await reply(`From: bob@beta.test\nSubject: Re: x\nMessage-ID: <r1@beta.test>\n\nSure\n`)), null); ok('same reply not processed twice');

  // Carol: out-of-office (keeps going), then unsubscribe
  const carol = leads.find((l) => l.email === 'carol@gamma.test');
  assert.equal(processInbound(await reply(`From: carol@gamma.test\nSubject: Automatic reply: Quick question\nAuto-Submitted: auto-replied\nMessage-ID: <oo@g>\n\nI'm away until Monday.\n`)), 'auto_reply from carol@gamma.test');
  t = await api(`/leads/${carol.id}/thread`); assert.equal(t.enrollments[0].status, 'active'); ok('out-of-office does not stop the sequence');
  processInbound(await reply(`From: carol@gamma.test\nSubject: Re: Quick question\nMessage-ID: <u1@g>\n\nPlease remove me from your list.\n`));
  t = await api(`/leads/${carol.id}/thread`); assert.equal(t.lead.status, 'unsubscribed'); assert.equal(t.enrollments[0].status, 'unsubscribed');
  assert.equal((await api(`/leads/${carol.id}/reply`, { body: 'hello?' })).ok, false);
  assert.equal((await api('/enroll', { lead_ids: [carol.id], sequence_id: seq.id })).enrolled, 0);
  ok('unsubscribe detected by sender; manual email + re-enrolment blocked');

  // Jane: follow-up threads under step 1
  const jane = leads.find((l) => l.email === 'jane@acme.test');
  db.prepare(`UPDATE enrollments SET next_send_at=? WHERE lead_id=?`).run(new Date(Date.now() - 1000).toISOString(), jane.id);
  await api('/send-next', {}); await wait(200);
  const fu = inbox.at(-1);
  const janeMid = db.prepare(`SELECT message_id FROM messages WHERE to_addr='jane@acme.test' AND step_order=1`).get().message_id;
  assert.equal(fu.subject, 'Re: Quick question about reporting at Acme'); assert.equal(fu.inReplyTo, janeMid);
  ok('follow-up sent as "Re:" in the same thread (In-Reply-To set)');

  // Our own sent email showing up in the inbox (test mode) is ignored
  const ownMid = db.prepare(`SELECT message_id FROM messages WHERE to_addr='jane@acme.test' AND step_order=2`).get().message_id;
  assert.equal(processInbound(await reply(`From: me@linesncircles.test\nTo: me@linesncircles.test\nSubject: Re: x\nMessage-ID: ${ownMid}\nIn-Reply-To: ${janeMid}\n\nbody\n`)), null);
  ok('own outgoing email in inbox is not counted as a reply');

  // Bounce
  processInbound(await reply(`From: Mail Delivery System <MAILER-DAEMON@mx.test>\nSubject: Undelivered Mail Returned to Sender\nMessage-ID: <b1@mx>\n\nDelivery to jane@acme.test failed: mailbox not found\n`));
  t = await api(`/leads/${jane.id}/thread`); assert.equal(t.lead.status, 'bounced'); ok('bounce detected and lead suppressed');

  // Manual reply to Bob threads under his reply
  const mr = await api(`/leads/${bob.id}/reply`, { body: 'Great, sending an invite.' }); await wait(200);
  assert.ok(mr.messageId); assert.equal(inbox.at(-1).inReplyTo, '<r1@beta.test>'); assert.equal(inbox.at(-1).subject, 'Re: Quick question');
  ok('manual reply from dashboard threads under the lead\'s reply');

  // Test mode redirects
  await api('/settings', { mode: 'test', test_redirect_to: 'me+test@linesncircles.test' }, 'PUT');
  await api('/leads', { email: 'dan@delta.test', first_name: 'Dan', sequence_id: seq.id });
  await api('/send-next', {}); await wait(200);
  assert.equal(inbox.at(-1).to.value[0].address, 'me+test@linesncircles.test'); assert.match(inbox.at(-1).subject, /^\[TEST → dan@delta.test\]/);
  ok('test mode redirects to your own address');

  // Dry run sends nothing
  await api('/settings', { mode: 'dry_run' }, 'PUT');
  const n = inbox.length;
  await api('/leads', { email: 'eve@eps.test', sequence_id: seq.id }); await api('/send-next', {}); await wait(200);
  assert.equal(inbox.length, n); ok('dry run writes .eml only, sends nothing');

  // Daily cap
  await api('/settings', { mode: 'live', daily_cap: 1 }, 'PUT');
  await api('/leads', { email: 'fay@phi.test', sequence_id: seq.id });
  assert.equal((await api('/send-next', {})).ok, false); ok('daily cap enforced');

  // Personal emails with an inline image (composed per lead, sent on request)
  const imgDir = path.resolve('playbook/companies/assets/_smoketest');
  mkdirSync(imgDir, { recursive: true });
  const imgFile = path.join(imgDir, 'grid.jpg');
  writeFileSync(imgFile, Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64'));
  const gil = await api('/leads', { email: 'gil@gamma2.test', first_name: 'Gil', company: 'Gamma2' });
  assert.equal((await api(`/leads/${gil.id}/send-personal`, { step: 1, subject: 'x', body: 'hi', image: 'C:/Windows/win.ini' })).ok, false);
  ok('personal send refuses images outside playbook/companies/assets');
  const p1 = await api(`/leads/${gil.id}/send-personal`, {
    step: 1, subject: 'weekly updates at gamma2', body: 'Hi Gil,\n\nFirst paragraph.\n\n[[IMAGE]]\n\nWorth a quick call?\n\nMohamed',
    image: imgFile, image_alt: 'Samples for Gamma2', next_in_days: 3, next_note: 'step 2',
  }); await wait(200);
  assert.ok(p1.messageId, JSON.stringify(p1));
  const pm = inbox.at(-1);
  // mailparser swaps cid: references for data URIs, so either form means the image is inline
  assert.match(pm.html, /<img src="(cid:samples@outreach|data:image\/jpeg;base64,)/);
  assert.match(pm.text, /\[Image: Samples for Gamma2\]/);
  const att = pm.attachments.find((x) => x.cid === 'samples@outreach');
  assert.ok(att && att.contentDisposition === 'inline' && att.related !== false);
  ok('personal step 1: HTML + plain text, image inline by CID, text alternative');
  let gl = (await api('/leads'))._arr.find((l) => l.id === gil.id);
  assert.equal(gl.status, 'active'); assert.equal(gl.personal_step, 1); assert.ok(gl.personal_next_at);
  ok('lead shows personal step 1 and the planned follow-up');
  assert.equal((await api(`/leads/${gil.id}/send-personal`, { step: 1, subject: 'weekly updates at gamma2', body: 'x' })).ok, false);
  ok('step 1 cannot be sent twice');
  const p2 = await api(`/leads/${gil.id}/send-personal`, { step: 2, body: 'Hi Gil,\n\nOne more thought.\n\nMohamed' }); await wait(200);
  assert.ok(p2.messageId); assert.equal(inbox.at(-1).subject, 'Re: weekly updates at gamma2'); assert.equal(inbox.at(-1).inReplyTo, p1.messageId);
  assert.equal(inbox.at(-1).html, false); // no image → plain text only
  ok('personal step 2 threads under step 1, plain text when no image');
  processInbound(await reply(`From: gil@gamma2.test\nSubject: Re: weekly updates at gamma2\nMessage-ID: <g1@g2>\nIn-Reply-To: ${p2.messageId}\n\nSounds interesting.\n`));
  assert.equal((await api(`/leads/${gil.id}/send-personal`, { step: 3, body: 'closing the loop' })).ok, false);
  gl = (await api('/leads'))._arr.find((l) => l.id === gil.id);
  assert.equal(gl.status, 'replied'); assert.equal(gl.personal_next_at, null);
  ok('after a reply: follow-up refused and the planned step cleared');
  rmSync(imgDir, { recursive: true, force: true });

  const st = await api('/stats');
  assert.equal(st.replies, 2); ok(`stats: ${st.sent} sent, ${st.replies} replies, step-1 replies ${st.sequences[0].steps[0].replies}`);
  console.log(`\n${passed} checks passed`);
} catch (e) {
  console.error('\nFAILED:', e); process.exitCode = 1;
} finally {
  smtp.close(); db.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(), 50);
}
