// Composing and sending outreach emails through the user's own mailbox (SMTP).
import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { db, getSettings, DATA_DIR } from './db.js';
import { isMicrosoft, getAccessToken } from './msauth.js';

export function smtpConfig() {
  const ms = isMicrosoft();
  const port = Number(process.env.SMTP_PORT || (ms ? 587 : 587));
  return {
    host: process.env.SMTP_HOST || (ms ? 'smtp.office365.com' : ''),
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    requireTLS: port === 587,
    auth: { user: process.env.SMTP_USER || process.env.FROM_EMAIL || '', pass: process.env.SMTP_PASS || '' },
  };
}
export const fromEmail = () => process.env.FROM_EMAIL || process.env.SMTP_USER || '';

let transport = null;
async function getTransport() {
  const cfg = smtpConfig();
  if (!cfg.host || !cfg.auth.user) throw new Error('SMTP is not configured — fill in .env (see .env.example) and restart.');
  if (isMicrosoft()) {
    // OAuth tokens expire hourly, so build the transport with a fresh token each time.
    const accessToken = await getAccessToken();
    return nodemailer.createTransport({ ...cfg, auth: { type: 'OAuth2', user: cfg.auth.user, accessToken } });
  }
  if (!transport) transport = nodemailer.createTransport(cfg);
  return transport;
}
export function resetTransport() { transport = null; }
export async function verifySmtp() { await (await getTransport()).verify(); return true; }

/** Log in AND actually deliver one email to the test address (or to yourself). Not tied to any lead. */
export async function sendTestEmail() {
  const s = getSettings();
  const from = fromEmail();
  const to = s.test_redirect_to || from;
  const t = await getTransport();
  await t.verify();
  const info = await t.sendMail({
    from: s.from_name ? { name: s.from_name, address: from } : from,
    to,
    subject: 'Outreach app: test email',
    text: `This is a test from your local outreach app.\n\nSent from ${from} at ${new Date().toLocaleString()}.\nIf you can read this, sending works.`,
  });
  return { to, accepted: info.accepted || [], rejected: info.rejected || [], response: info.response || '' };
}

// {{field}} or {{field|fallback}}
export function render(tpl, vars) {
  return String(tpl || '').replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (_, k, fb) => {
    const v = vars[k.toLowerCase()];
    return v != null && String(v).trim() !== '' ? String(v) : (fb ?? '');
  });
}

export function leadVars(lead, settings = getSettings()) {
  const senderName = settings.from_name || '';
  return {
    first_name: lead.first_name, last_name: lead.last_name,
    full_name: [lead.first_name, lead.last_name].filter(Boolean).join(' '),
    company: lead.company, title: lead.title, website: lead.website, email: lead.email,
    sender_name: senderName, sender_first_name: senderName.split(' ')[0] || senderName,
    sender_email: fromEmail(),
  };
}

/** Problems that block LIVE sending (compliance + config). */
export function liveBlockers(settings = getSettings()) {
  const p = [];
  if (!smtpConfig().host) p.push('SMTP is not configured in .env');
  if (!settings.from_name.trim()) p.push('Set your sender name in Settings');
  if (/\[YOUR MAILING ADDRESS\]/i.test(settings.footer)) p.push('Replace [YOUR MAILING ADDRESS] in the footer (CASL/CAN-SPAM need a real postal address)');
  if (!/unsubscribe/i.test(settings.footer)) p.push('Footer must tell people how to unsubscribe');
  return p;
}

const domainOf = (addr) => (addr.split('@')[1] || 'localhost').trim();

/**
 * Send (or simulate) one email and log it in `messages`.
 * opts: { lead, enrollmentId, stepOrder, kind, subject, body, inReplyTo, references[] }
 */
const IMAGE_CID = 'samples@outreach';
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function htmlEmail(main, footer, alt) {
  const para = (p) => `<p style="margin:0 0 14px">${escHtml(p).replace(/\n/g, '<br>')}</p>`;
  const img = `<p style="margin:4px 0 16px"><img src="cid:${IMAGE_CID}" alt="${escHtml(alt)}" width="600" style="width:100%;max-width:600px;height:auto;border:0;display:block;border-radius:8px"></p>`;
  const parts = main.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (!parts.some((p) => p.includes('[[IMAGE]]'))) parts.splice(Math.max(parts.length - 2, 1), 0, '[[IMAGE]]');
  return '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:640px">'
    + parts.map((p) => (p === '[[IMAGE]]' ? img : para(p.replace(/\[\[IMAGE\]\]/g, '').trim()))).join('')
    + `<p style="margin:22px 0 0;font-size:12px;line-height:1.4;color:#777">${escHtml(footer).replace(/\n/g, '<br>')}</p></div>`;
}

// opts: { lead, subject, body, kind?, stepOrder?, enrollmentId?, inReplyTo?, references?, imagePath?, imageAlt? }
// body may contain [[IMAGE]] to place the inline image.
export async function sendEmail(opts) {
  const settings = getSettings();
  const mode = settings.mode;
  const from = fromEmail();
  const vars = leadVars(opts.lead, settings);
  const subject = render(opts.subject, vars);
  const main = render(opts.body, vars).trim();
  const footer = render(settings.footer, vars).trim();
  if (opts.imagePath && !existsSync(opts.imagePath)) throw new Error('Image not found: ' + opts.imagePath);
  const image = opts.imagePath || null;
  const alt = String(opts.imageAlt || 'Samples').replace(/[\r\n]+/g, ' ');
  // plain-text part: the [[IMAGE]] marker becomes a short description
  const body = main.replace(/\[\[IMAGE\]\]/g, image ? `[Image: ${alt}]` : '').replace(/\n{3,}/g, '\n\n').trim()
    + '\n\n' + footer + '\n';
  // HTML part (only with an image): plain paragraphs, the image where [[IMAGE]] is (or before
  // the last paragraph), the footer small and grey, so it still reads like a personal email
  const html = image ? htmlEmail(main, footer, alt) : null;
  const messageId = `<${randomUUID()}@${domainOf(from || 'outreach@localhost')}>`;
  const refs = (opts.references || []).filter(Boolean);

  let to = opts.lead.email;
  let realSubject = subject;
  if (mode === 'live') {
    const b = liveBlockers(settings);
    if (b.length) throw new Error('Live sending blocked: ' + b.join('; '));
  }
  if (mode === 'test') {
    if (!settings.test_redirect_to) throw new Error('Test mode needs a "send test emails to" address in Settings.');
    to = settings.test_redirect_to;
    realSubject = `[TEST → ${opts.lead.email}] ${subject}`;
  }

  const mail = {
    from: settings.from_name ? { name: settings.from_name, address: from } : from,
    to, subject: realSubject, text: body, messageId,
    ...(html ? { html, attachments: [{ filename: 'samples.jpg', path: image, cid: IMAGE_CID, contentDisposition: 'inline' }] } : {}),
    inReplyTo: opts.inReplyTo || undefined,
    references: refs.length ? refs : undefined,
    headers: { 'List-Unsubscribe': `<mailto:${from}?subject=unsubscribe>` },
  };

  let status = 'sent', error = null;
  try {
    if (mode === 'dry_run') {
      const out = path.join(DATA_DIR, 'outbox');
      mkdirSync(out, { recursive: true });
      const raw = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail({ ...mail, to: opts.lead.email, subject });
      writeFileSync(path.join(out, `${Date.now()}_${opts.lead.email.replace(/[^a-z0-9@._-]/gi, '_')}.eml`), raw.message);
    } else {
      await (await getTransport()).sendMail(mail);
    }
  } catch (e) { status = 'failed'; error = e.message; }

  db.prepare(`INSERT INTO messages(lead_id, enrollment_id, direction, step_order, kind, mode, status, to_addr, from_addr,
      subject, body, message_id, in_reply_to, refs, error, image) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(opts.lead.id, opts.enrollmentId ?? null, 'out', opts.stepOrder ?? null, opts.kind || 'sequence', mode, status,
      opts.lead.email, from, subject, body, messageId, opts.inReplyTo || null, refs.join(' '), error, image);

  if (status === 'failed') throw new Error(error);
  return { messageId, subject, mode };
}
