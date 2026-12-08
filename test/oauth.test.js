// Checks the Microsoft (OAuth2 / XOAUTH2) sending path against a local fake SMTP server.
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = mkdtempSync(path.join(tmpdir(), 'outreach-oauth-'));
const got = []; const auths = [];
const smtp = new SMTPServer({
  authMethods: ['XOAUTH2'], allowInsecureAuth: true, disabledCommands: ['STARTTLS'], logger: false,
  onAuth(a, s, cb) { auths.push(a); a.accessToken === 'tok-123' ? cb(null, { user: a.username }) : cb(new Error('bad token')); },
  onData(stream, s, cb) { simpleParser(stream).then((m) => { got.push(m); cb(); }).catch(cb); },
});
await new Promise((r) => smtp.listen(2527, '127.0.0.1', r));
Object.assign(process.env, { DATA_DIR: dir, MAIL_AUTH: 'microsoft', SMTP_HOST: '127.0.0.1', SMTP_PORT: '2527', SMTP_SECURE: 'false', FROM_EMAIL: 'me@contoso.test' });

const { db, setSettings } = await import('../src/db.js');
const ms = await import('../src/msauth.js');
const { verifySmtp, sendEmail, smtpConfig, sendTestEmail } = await import('../src/mailer.js');
const { imapConfig } = await import('../src/inbox.js');
try {
  delete process.env.SMTP_HOST; delete process.env.SMTP_PORT;
  assert.equal(smtpConfig().host, 'smtp.office365.com'); assert.equal(smtpConfig().port, 587); assert.equal(smtpConfig().requireTLS, true);
  assert.equal(imapConfig().host, 'outlook.office365.com'); assert.equal(imapConfig().auth.user, 'me@contoso.test');
  console.log('  ✓ Microsoft defaults: smtp.office365.com:587 STARTTLS, outlook.office365.com:993');
  process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = '2527';

  const st = await ms.msStatus();
  assert.equal(st.connected, false); assert.equal(st.client_id_set, false);
  await assert.rejects(ms.getAccessToken(), /MS_CLIENT_ID/);
  console.log('  ✓ not signed in → clear error, status reports missing client id');

  ms.setTokenProviderForTests(() => 'tok-123');
  await verifySmtp();
  setSettings({ mode: 'test', test_redirect_to: 'me@contoso.test', from_name: 'Sam' });
  const id = db.prepare(`INSERT INTO leads(email, first_name) VALUES('lead@x.test','Lee')`).run().lastInsertRowid;
  await sendEmail({ lead: db.prepare('SELECT * FROM leads WHERE id=?').get(id), subject: 'Hi {{first_name}}', body: 'Hello' });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(auths.at(-1).method, 'XOAUTH2'); assert.equal(auths.at(-1).username, 'me@contoso.test');
  assert.equal(got.length, 1); assert.match(got[0].subject, /Hi Lee/);
  console.log('  ✓ sends with XOAUTH2 using the Microsoft access token');
  const tr = await sendTestEmail(); await new Promise((r) => setTimeout(r, 200));
  assert.equal(tr.to, 'me@contoso.test'); assert.equal(got.length, 2); assert.equal(got[1].subject, 'Outreach app: test email');
  console.log('  ✓ "Send me a test email" really delivers one email to the test address');

  ms.setTokenProviderForTests(() => 'wrong');
  await assert.rejects(verifySmtp());
  console.log('  ✓ bad/expired token is rejected');
  console.log('\nOAuth checks passed');
} catch (e) { console.error('FAILED:', e); process.exitCode = 1; }
finally { smtp.close(); db.close(); try { rmSync(dir, { recursive: true, force: true }); } catch {} setTimeout(() => process.exit(), 50); }
