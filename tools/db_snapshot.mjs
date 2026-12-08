// Writes a consistent, sending-OFF snapshot of the outreach database for git, or restores it.
//
//   node --no-warnings tools/db_snapshot.mjs save      data/outreach.db  ->  db_snapshot/outreach.db
//   node --no-warnings tools/db_snapshot.mjs restore   db_snapshot/outreach.db  ->  data/outreach.db
//
// Rules (one sender at a time, or people get emailed twice):
//  - Only ONE machine runs the app and sends. Before moving work to another machine: stop the app,
//    run "save", commit and push. On the other machine: pull, run "restore", start the app.
//  - The snapshot always has sending_on = 0, so a restored copy never sends until you switch it on.
//  - The Microsoft sign-in (data/ms_token_cache.json) and .env are NEVER in the snapshot or in git.
//  - The snapshot holds lead emails and reply text: keep the repository PRIVATE.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';

const mode = process.argv[2];
const LIVE = 'data/outreach.db';
const SNAP = 'db_snapshot/outreach.db';

if (mode === 'save') {
  if (!existsSync(LIVE)) throw new Error(`${LIVE} not found`);
  mkdirSync('db_snapshot', { recursive: true });
  rmSync(SNAP, { force: true });
  const src = new DatabaseSync(LIVE, { readOnly: true });
  src.exec(`VACUUM INTO '${SNAP}'`); // consistent copy, includes everything still in the WAL
  src.close();
  const snap = new DatabaseSync(SNAP);
  snap.prepare(`UPDATE settings SET value='0' WHERE key='sending_on'`).run();
  const leads = snap.prepare('SELECT COUNT(*) c FROM leads').get().c;
  const msgs = snap.prepare('SELECT COUNT(*) c FROM messages').get().c;
  snap.close();
  console.log(`saved ${SNAP}: ${leads} leads, ${msgs} messages, sending OFF`);
} else if (mode === 'restore') {
  if (!existsSync(SNAP)) throw new Error(`${SNAP} not found`);
  if (existsSync(LIVE)) throw new Error(`${LIVE} already exists. Move it away first; restore never overwrites a live database.`);
  mkdirSync('data', { recursive: true });
  copyFileSync(SNAP, LIVE);
  console.log(`restored ${LIVE} (sending is OFF; turn it on in the dashboard when you are the only sender)`);
} else {
  console.error('usage: node --no-warnings tools/db_snapshot.mjs save|restore');
  process.exit(1);
}
