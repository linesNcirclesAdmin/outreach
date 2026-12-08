// Picks due sequence steps and sends them one at a time, human-paced.
import { db, getSettings, tx } from './db.js';
import { sendEmail } from './mailer.js';

const DAY = 86400000;
let busy = false;
let nextAllowedAt = 0;
export const state = { lastError: null, lastSentAt: null };

export function inWindow(s, now = new Date()) {
  const days = s.window_days.split(',').map(Number);
  if (!days.includes(now.getDay())) return false;
  const hm = now.getHours() * 60 + now.getMinutes();
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
  return hm >= toMin(s.window_start) && hm < toMin(s.window_end);
}

export function sentToday() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return db.prepare(`SELECT COUNT(*) n FROM messages WHERE direction='out' AND status='sent' AND mode!='dry_run' AND at >= ?`)
    .get(start.toISOString()).n;
}

export function dueCount() {
  return db.prepare(`SELECT COUNT(*) n FROM enrollments WHERE status='active' AND next_send_at <= ?`).get(new Date().toISOString()).n;
}

export function enroll(leadIds, sequenceId, startAt = new Date()) {
  const seq = db.prepare('SELECT id FROM sequences WHERE id=?').get(sequenceId);
  if (!seq) throw new Error('Sequence not found');
  const first = db.prepare('SELECT delay_days FROM steps WHERE sequence_id=? ORDER BY step_order LIMIT 1').get(sequenceId);
  if (!first) throw new Error('Sequence has no steps');
  let enrolled = 0, skipped = 0;
  tx(() => {
    for (const id of leadIds) {
      const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
      const busyEnr = db.prepare(`SELECT 1 FROM enrollments WHERE lead_id=? AND status IN ('active','paused')`).get(id);
      if (!lead || busyEnr || ['unsubscribed', 'bounced'].includes(lead.status)) { skipped++; continue; }
      const at = new Date(startAt.getTime() + first.delay_days * DAY).toISOString();
      db.prepare('INSERT INTO enrollments(lead_id, sequence_id, next_step, next_send_at) VALUES(?,?,1,?)').run(id, sequenceId, at);
      db.prepare(`UPDATE leads SET status='active' WHERE id=?`).run(id);
      enrolled++;
    }
  });
  return { enrolled, skipped };
}

/** Send the next due step for one enrollment. */
export async function sendStep(enr) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(enr.lead_id);
  const steps = db.prepare('SELECT * FROM steps WHERE sequence_id=? ORDER BY step_order').all(enr.sequence_id);
  const step = steps.find((s) => s.step_order === enr.next_step);
  if (!step) { db.prepare(`UPDATE enrollments SET status='completed' WHERE id=?`).run(enr.id); return null; }

  // Thread follow-ups under the earlier emails of this enrollment.
  const prior = db.prepare(`SELECT message_id, subject FROM messages WHERE enrollment_id=? AND direction='out' AND status='sent' ORDER BY id`).all(enr.id);
  const subject = step.subject.trim() || (prior[0] ? `Re: ${prior[0].subject.replace(/^re:\s*/i, '')}` : steps[0].subject);
  const refs = prior.map((p) => p.message_id);

  let res;
  try {
    res = await sendEmail({ lead, enrollmentId: enr.id, stepOrder: step.step_order, kind: 'sequence',
      subject, body: step.body, inReplyTo: refs.at(-1), references: refs });
  } catch (e) {
    // Retry this step in an hour instead of hammering the server.
    db.prepare('UPDATE enrollments SET next_send_at=? WHERE id=?').run(new Date(Date.now() + 3600000).toISOString(), enr.id);
    throw e;
  }

  const next = steps.find((s) => s.step_order > step.step_order);
  if (next) {
    db.prepare('UPDATE enrollments SET next_step=?, next_send_at=? WHERE id=?')
      .run(next.step_order, new Date(Date.now() + next.delay_days * DAY).toISOString(), enr.id);
  } else {
    db.prepare(`UPDATE enrollments SET status='completed', next_send_at=NULL WHERE id=?`).run(enr.id);
    db.prepare(`UPDATE leads SET status='no_reply' WHERE id=? AND status='active'`).run(lead.id);
  }
  state.lastSentAt = new Date().toISOString();
  return res;
}

function nextDue() {
  return db.prepare(`SELECT * FROM enrollments WHERE status='active' AND next_send_at <= ? ORDER BY next_send_at LIMIT 1`)
    .get(new Date().toISOString());
}

/** Send one due email now (ignores the time window and pacing delay; still respects the daily cap). */
export async function sendNextNow() {
  const s = getSettings();
  if (s.mode !== 'dry_run' && sentToday() >= Number(s.daily_cap)) throw new Error(`Daily cap of ${s.daily_cap} reached`);
  const enr = nextDue();
  if (!enr) return null;
  return sendStep(enr);
}

async function tick() {
  if (busy) return;
  const s = getSettings();
  if (s.sending_on !== '1' || Date.now() < nextAllowedAt || !inWindow(s)) return;
  if (s.mode !== 'dry_run' && sentToday() >= Number(s.daily_cap)) return;
  const enr = nextDue();
  if (!enr) return;
  busy = true;
  try { await sendStep(enr); state.lastError = null; }
  catch (e) { state.lastError = `${new Date().toLocaleString()}: ${e.message}`; console.error('[send]', e.message); }
  finally {
    busy = false;
    const min = Number(s.delay_min_sec), max = Math.max(min, Number(s.delay_max_sec));
    nextAllowedAt = Date.now() + (min + Math.random() * (max - min)) * 1000;
  }
}

export function startScheduler() { setInterval(tick, 15000); }
