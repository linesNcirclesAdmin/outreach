// Reads the mailbox over IMAP to detect replies, unsubscribes, auto-replies and bounces.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { db, getSettings, setSettings, tx } from './db.js';
import { isMicrosoft, getAccessToken } from './msauth.js';

export const inboxState = { lastError: null, lastRun: null, running: false };

export function imapConfig() {
  return {
    host: process.env.IMAP_HOST || (isMicrosoft() ? 'outlook.office365.com' : ''),
    port: Number(process.env.IMAP_PORT || 993),
    secure: process.env.IMAP_SECURE ? process.env.IMAP_SECURE === 'true' : true,
    auth: { user: process.env.IMAP_USER || process.env.SMTP_USER || process.env.FROM_EMAIL || '', pass: process.env.IMAP_PASS || process.env.SMTP_PASS || '' },
    logger: false,
  };
}
async function imapConnectConfig() {
  const cfg = imapConfig();
  if (isMicrosoft()) cfg.auth = { user: cfg.auth.user, accessToken: await getAccessToken() };
  return cfg;
}

const ids = (v) => (Array.isArray(v) ? v : String(v || '').split(/\s+/)).map((s) => s.trim()).filter(Boolean);

/** Keep only the new part of a reply (drop quoted history). */
export function stripQuoted(text = '') {
  const lines = text.replace(/\r/g, '').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^\s*On .+wrote:\s*$/i.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From:\s.+/i.test(l) && out.length) break;
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n').trim();
}

export function classify(parsed, freshText) {
  const from = parsed.from?.value?.[0]?.address?.toLowerCase() || '';
  const subj = parsed.subject || '';
  const h = parsed.headers;
  const auto = h?.get?.('auto-submitted');
  if (/mailer-daemon|postmaster/i.test(from) || /undeliver|delivery status notification|returned mail|delivery failure/i.test(subj)) return 'bounce';
  if ((auto && String(auto).toLowerCase() !== 'no') || /out of (the )?office|automatic reply|auto.?reply|away from/i.test(subj)) return 'auto_reply';
  if (/^\s*(stop|unsubscribe|remove)\s*\.?\s*$/i.test(freshText) ||
      /\b(unsubscribe|remove me|opt[ -]?out|stop (emailing|contacting|sending)|take me off|do not (email|contact))\b/i.test(freshText) ||
      /^\s*unsubscribe\b/i.test(subj)) return 'unsubscribe';
  return 'reply';
}

/** Match one parsed inbound email to a lead and update state. Returns a short description or null. */
export function processInbound(parsed) {
  const messageId = parsed.messageId || null;
  // Skip anything already processed, and our own sent emails (in test mode they land in this inbox).
  if (messageId && db.prepare(`SELECT 1 FROM messages WHERE message_id=?`).get(messageId)) return null;

  const fresh = stripQuoted(parsed.text || '');
  const kind = classify(parsed, fresh);
  const threadIds = [...ids(parsed.inReplyTo), ...ids(parsed.references)];
  const fromAddr = parsed.from?.value?.[0]?.address?.toLowerCase() || '';

  // 1) Thread match: the reply references one of our sent Message-IDs (works in test mode too).
  let ours = null;
  for (const id of threadIds) {
    ours = db.prepare(`SELECT lead_id, enrollment_id FROM messages WHERE direction='out' AND message_id=?`).get(id);
    if (ours) break;
  }
  let lead = ours ? db.prepare('SELECT * FROM leads WHERE id=?').get(ours.lead_id) : null;
  // 2) Bounce: find a lead address mentioned in the bounce body.
  if (!lead && kind === 'bounce') {
    const found = (parsed.text || '').match(/[\w.+'-]+@[\w-]+(\.[\w-]+)+/g) || [];
    for (const a of found) { lead = db.prepare('SELECT * FROM leads WHERE email=?').get(a); if (lead) break; }
  }
  // 3) Sender address match: a lead wrote to us directly.
  if (!lead && fromAddr) lead = db.prepare('SELECT * FROM leads WHERE email=?').get(fromAddr);
  if (!lead) return null;

  const enr = db.prepare(`SELECT * FROM enrollments WHERE lead_id=? AND status IN ('active','paused') ORDER BY id DESC LIMIT 1`).get(lead.id);

  tx(() => {
    db.prepare(`INSERT INTO messages(lead_id, enrollment_id, direction, kind, status, to_addr, from_addr, subject, body,
        message_id, in_reply_to, refs, at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(lead.id, enr?.id ?? ours?.enrollment_id ?? null, 'in', kind, 'received',
        parsed.to?.value?.[0]?.address || '', fromAddr, parsed.subject || '', fresh || (parsed.text || '').slice(0, 5000),
        messageId, ids(parsed.inReplyTo)[0] || null, ids(parsed.references).join(' '),
        (parsed.date || new Date()).toISOString());

    if (kind === 'auto_reply') return; // out-of-office: keep the sequence going
    const leadStatus = { reply: 'replied', unsubscribe: 'unsubscribed', bounce: 'bounced' }[kind];
    const enrStatus = { reply: 'replied', unsubscribe: 'unsubscribed', bounce: 'bounced' }[kind];
    // Never downgrade an unsubscribe back to "replied".
    db.prepare(`UPDATE leads SET status=?, personal_next_at=NULL WHERE id=? AND status NOT IN ('unsubscribed')`).run(leadStatus, lead.id);
    db.prepare(`UPDATE enrollments SET status=?, next_send_at=NULL WHERE lead_id=? AND status IN ('active','paused')`).run(enrStatus, lead.id);
  });
  return `${kind} from ${lead.email}`;
}

/** Poll INBOX for mail since the last check. */
export async function checkInbox() {
  const cfg = imapConfig();
  if (!cfg.host || !cfg.auth.user) throw new Error('IMAP is not configured — fill in IMAP_* in .env to detect replies.');
  if (inboxState.running) return { skipped: true };
  const client = new ImapFlow(await imapConnectConfig());
  inboxState.running = true;
  const results = [];
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const s = getSettings();
      // Look back to 1 day before the last check (IMAP SINCE is date-only); duplicates are skipped by Message-ID.
      const firstOut = db.prepare(`SELECT MIN(at) t FROM messages WHERE direction='out'`).get().t;
      const base = s.imap_last_check || firstOut || new Date().toISOString();
      const since = new Date(new Date(base).getTime() - 86400000);
      const uids = await client.search({ since }, { uid: true });
      // Cheap envelope pass first; only download full messages that could be ours.
      const wanted = [];
      if (uids?.length) {
        for await (const m of client.fetch(uids, { envelope: true }, { uid: true })) {
          const e = m.envelope || {};
          const from = e.from?.[0]?.address?.toLowerCase() || '';
          const mine = e.inReplyTo && db.prepare(`SELECT 1 FROM messages WHERE direction='out' AND message_id=?`).get(e.inReplyTo.trim());
          const isLead = from && db.prepare('SELECT 1 FROM leads WHERE email=?').get(from);
          if (mine || isLead || /mailer-daemon|postmaster/i.test(from) || /^\s*(re|aw|sv|antw)\s*:|unsubscribe|undeliver|delivery/i.test(e.subject || '')) wanted.push(m.uid);
        }
      }
      for (const uid of wanted) {
        const msg = await client.fetchOne(uid, { source: true }, { uid: true });
        if (!msg?.source) continue;
        const parsed = await simpleParser(msg.source);
        const r = processInbound(parsed);
        if (r) results.push(r);
      }
      setSettings({ imap_last_check: new Date().toISOString() });
    } finally { lock.release(); }
    await client.logout();
    inboxState.lastError = null;
  } catch (e) {
    inboxState.lastError = `${new Date().toLocaleString()}: ${e.message}`;
    try { await client.close(); } catch {}
    throw e;
  } finally {
    inboxState.running = false;
    inboxState.lastRun = new Date().toISOString();
  }
  return { found: results };
}

export function startInboxPoller() {
  let last = 0;
  setInterval(() => {
    const s = getSettings();
    if (!imapConfig().host) return;
    if (Date.now() - last < Number(s.imap_poll_minutes || 5) * 60000) return;
    last = Date.now();
    checkInbox().then((r) => r.found?.length && console.log('[inbox]', r.found.join(', ')))
      .catch((e) => console.error('[inbox]', e.message));
  }, 30000);
}
