// SQLite storage (Node's built-in node:sqlite — no native build needed).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'outreach.db'));
export { DATA_DIR };

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  first_name TEXT DEFAULT '', last_name TEXT DEFAULT '',
  company TEXT DEFAULT '', title TEXT DEFAULT '', website TEXT DEFAULT '',
  source TEXT DEFAULT '',          -- where you found the address (consent evidence)
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new', -- new | active | replied | no_reply | unsubscribed | bounced
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sequences (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS steps (
  id INTEGER PRIMARY KEY,
  sequence_id INTEGER NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  delay_days REAL NOT NULL DEFAULT 0, -- days after the previous step (step 1: after enrolment)
  subject TEXT NOT NULL DEFAULT '',   -- blank on follow-ups = "Re: <step 1 subject>" in the same thread
  body TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  sequence_id INTEGER NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  next_step INTEGER NOT NULL DEFAULT 1,
  next_send_at TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | paused | replied | completed | unsubscribed | bounced | stopped
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE SET NULL,
  direction TEXT NOT NULL,          -- out | in
  step_order INTEGER,               -- null for manual replies / inbound
  kind TEXT DEFAULT '',             -- out: sequence | manual ; in: reply | unsubscribe | auto_reply | bounce
  mode TEXT DEFAULT '',             -- out: live | test | dry_run
  status TEXT NOT NULL DEFAULT 'sent', -- sent | failed | received
  to_addr TEXT, from_addr TEXT,
  subject TEXT, body TEXT,
  message_id TEXT, in_reply_to TEXT, refs TEXT,
  error TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_msg_mid ON messages(message_id);
CREATE INDEX IF NOT EXISTS idx_msg_lead ON messages(lead_id);
CREATE INDEX IF NOT EXISTS idx_enr_due ON enrollments(status, next_send_at);
`);

// Columns added after the first version: add them to databases that predate them.
function addColumn(table, col, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addColumn('messages', 'image', 'TEXT');            // inline image sent with this email (path on disk)
addColumn('leads', 'personal_step', 'INTEGER');    // personal emails: the step sent last (1, 2, 3...)
addColumn('leads', 'personal_next_at', 'TEXT');    // personal emails: when the next one is planned (Claude sends it when asked)
addColumn('leads', 'personal_next_note', 'TEXT');

export const DEFAULT_SETTINGS = {
  from_name: process.env.FROM_NAME || '',
  mode: 'dry_run',              // live | test (everything goes to test_redirect_to) | dry_run (nothing is sent)
  test_redirect_to: '',
  daily_cap: '40',
  delay_min_sec: '90',
  delay_max_sec: '240',
  window_start: '09:00',
  window_end: '17:00',
  window_days: '1,2,3,4,5',     // 0 = Sunday
  footer:
    '--\n{{sender_name}}\nlinesNcircles · linesncircles.com\n[YOUR MAILING ADDRESS]\n\n' +
    'If this isn\'t relevant, just reply "unsubscribe" and I won\'t email you again.',
  imap_poll_minutes: '5',
  sending_on: '0',
  imap_last_check: '',
};

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}

export function setSettings(obj) {
  const st = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(obj)) {
    if (k in DEFAULT_SETTINGS) st.run(k, String(v ?? ''));
  }
}

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Seed one starter sequence so the app is usable on first run.
if (!db.prepare('SELECT 1 FROM sequences LIMIT 1').get()) {
  tx(() => {
    const { lastInsertRowid: sid } = db.prepare('INSERT INTO sequences(name) VALUES(?)').run('TheBar — enterprise intro (3 steps)');
    const add = db.prepare('INSERT INTO steps(sequence_id, step_order, delay_days, subject, body) VALUES(?,?,?,?,?)');
    add.run(sid, 1, 0, 'Quick question about reporting at {{company|your team}}',
`Hi {{first_name|there}},

How long does it take {{company|your team}} to turn a data dump into a finished quarterly report or board deck?

I'm building TheBar, a desktop AI assistant that drafts documents, presentations and websites in parallel — about 8 seconds to a first draft. Nothing is stored, cached or used for training, and there's an on-premise option for regulated teams.

Would a 15-minute walkthrough be useful, or should I just send the free download link?

Thanks,
{{sender_first_name}}`);
    add.run(sid, 2, 3, '',
`Hi {{first_name|there}},

Following up on my note below. The short version: one prompt in TheBar can produce the report, the slide deck and a one-page summary at the same time, so your team reviews drafts instead of building them from scratch.

Worth a quick look?

{{sender_first_name}}`);
    add.run(sid, 3, 7, '',
`Hi {{first_name|there}},

I'll close the loop here. If AI drafting for documents and decks is on your radar later, TheBar is free to try with no sign-up: linesncircles.com/Download

All the best,
{{sender_first_name}}`);
  });
}
