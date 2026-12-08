// Outreach dashboard — vanilla JS, talks to the local API.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS_LABEL = { new: 'new', active: 'in sequence', replied: 'replied', no_reply: 'no reply', unsubscribed: 'unsubscribed', bounced: 'bounced' };

async function api(path, opts = {}) {
  const r = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function toast(msg, err = false) {
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), err ? 6000 : 3000);
}
const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
function when(iso) {
  if (!iso) return '';
  const d = new Date(iso), diff = d - Date.now(), abs = Math.abs(diff);
  const rel = abs < 60000 ? 'now' : abs < 3600000 ? `${Math.round(abs / 60000)} min` : abs < 86400000 ? `${Math.round(abs / 3600000)} h` : `${Math.round(abs / 86400000)} d`;
  if (rel === 'now') return diff > 0 ? 'due now' : 'just now';
  return diff > 0 ? `in ${rel}` : `${rel} ago`;
}
const fullName = (l) => [l.first_name, l.last_name].filter(Boolean).join(' ') || '—';
// Clickable website link (opens in a new tab). Only http(s) URLs are allowed.
function siteLink(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { u = new URL(u).href; } catch { return ''; }
  const label = u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return `<a class="site" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="Open ${esc(label)} in a new tab">${esc(label)} ↗</a>`;
}

let sequences = [], status = {};

// ---------- tabs ----------
function showTab(name) {
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + name));
  ({ dashboard: loadDashboard, leads: loadLeads, inbox: loadInbox, sequences: loadSequences, settings: loadSettings })[name]?.();
  try { localStorage.setItem('tab', name); } catch {}
}
$$('#tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));

// ---------- header status ----------
async function loadStatus() {
  status = await api('/status');
  const mb = $('#modeBadge');
  mb.className = 'mode ' + status.mode;
  mb.textContent = { live: 'Live', test: 'Test mode', dry_run: 'Dry run' }[status.mode];
  $('#quota').textContent = `${status.sent_today}/${status.daily_cap} today · ${status.due} due${status.sending_on && !status.in_window ? ' · outside send window' : ''}`;
  $('#sendingOn').checked = status.sending_on;
  const alerts = [];
  if (!status.smtp_configured) alerts.push(['', 'SMTP isn\'t set up yet. Copy <code>.env.example</code> to <code>.env</code>, fill in your mailbox details and restart. Until then, use <b>Dry run</b> mode.']);
  if (!status.imap_configured) alerts.push(['', 'IMAP isn\'t set up, so replies won\'t be detected automatically. You can still mark leads as replied by hand.']);
  if (status.microsoft && !status.microsoft.connected) alerts.push(['', 'Microsoft 365 isn\'t signed in yet. Go to <b>Settings</b> and click <b>Sign in with Microsoft</b>.']);
  if (status.send_error) alerts.push(['err', 'Last send error: ' + esc(status.send_error)]);
  if (status.inbox_error) alerts.push(['err', 'Last reply-check error: ' + esc(status.inbox_error)]);
  $('#alerts').innerHTML = alerts.map(([c, m]) => `<div class="alert ${c}">${m}</div>`).join('');
}
$('#sendingOn').onchange = run(async (e) => {
  await api('/sending', { body: { on: e.target.checked } });
  toast(e.target.checked ? 'Auto-send on: due emails go out inside your send window.' : 'Auto-send paused.');
  loadStatus();
});
$('#btnSendNext').onclick = run(async () => {
  const r = await api('/send-next', { method: 'POST' });
  toast(r.none ? 'Nothing is due right now.' : `Sent (${r.mode}): ${r.subject}`);
  refreshCurrent();
});
$('#btnCheck').onclick = run(async () => {
  $('#btnCheck').disabled = true;
  try {
    const r = await api('/check-inbox', { method: 'POST' });
    toast(r.found?.length ? `Found: ${r.found.join(', ')}` : 'No new replies.');
  } finally { $('#btnCheck').disabled = false; }
  refreshCurrent();
});
function refreshCurrent() { loadStatus(); showTab($('#tabs button.on').dataset.tab); }

// ---------- dashboard ----------
async function loadDashboard() {
  const s = await api('/stats');
  const contacted = s.sequences.reduce((a, q) => a + q.contacted, 0);
  const rate = contacted ? Math.round((s.replies / contacted) * 100) : 0;
  $('#kpis').innerHTML = [
    [s.leads, 'Leads'], [contacted, 'Contacted'], [s.sent, 'Emails sent'],
    [s.replies, 'Replied'], [rate + '%', 'Reply rate'], [s.leadsByStatus.unsubscribed || 0, 'Unsubscribed'], [s.leadsByStatus.bounced || 0, 'Bounced'],
  ].map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('');
  $('#seqStats').innerHTML = s.sequences.map((q) => `
    <div class="seqcard"><h3>${esc(q.name)}</h3>
      <div class="muted small">${q.enrolled} enrolled · ${q.byStatus.active || 0} active · ${q.byStatus.replied || 0} replied · ${q.byStatus.completed || 0} finished with no reply · ${q.byStatus.unsubscribed || 0} unsubscribed · ${q.byStatus.bounced || 0} bounced</div>
      <div class="funnel">${q.steps.map((st) => `<div>Step ${st.step_order}<b>${st.sent} sent</b>${st.replies} repl${st.replies === 1 ? 'y' : 'ies'}${st.sent ? ` (${Math.round(st.replies / st.sent * 100)}%)` : ''}</div>`).join('')}</div>
    </div>`).join('') || '<p class="muted">No sequences.</p>';
  const max = Math.max(1, ...Object.values(s.leadsByStatus));
  $('#statusBars').innerHTML = Object.keys(STATUS_LABEL).map((k) => {
    const n = s.leadsByStatus[k] || 0;
    return `<div class="bar"><span>${STATUS_LABEL[k]}</span><i style="width:${(n / max) * 100}%"></i><span>${n}</span></div>`;
  }).join('');
}

// ---------- leads ----------
async function loadSeqOptions() {
  sequences = await api('/sequences');
  const opts = sequences.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  $('#enrollSeq').innerHTML = opts;
  return opts;
}
async function loadLeads() {
  await loadSeqOptions();
  const q = new URLSearchParams({ q: $('#leadSearch').value, status: $('#leadFilter').value });
  const leads = await api('/leads?' + q);
  $('#leadEmpty').hidden = leads.length > 0;
  $('#selAll').checked = false;
  $('#leadRows').innerHTML = leads.map((l) => `
    <tr data-id="${l.id}">
      <td><input type="checkbox" class="sel" value="${l.id}"></td>
      <td>${esc(fullName(l))}<div class="muted small">${esc(l.title)}</div></td>
      <td>${esc(l.email)}</td>
      <td>${esc(l.company)}<div class="small">${siteLink(l.website)}</div></td>
      <td><span class="chip ${l.status}">${STATUS_LABEL[l.status] || l.status}</span></td>
      <td class="small">${esc(l.sequence || (l.personal_step ? 'Personal' : ''))}</td>
      <td class="small">${l.next_send_at ? `Step ${l.next_step} · ${new Date(l.next_send_at) <= Date.now() ? 'due now' : when(l.next_send_at)}` : l.personal_next_at ? `${esc(l.personal_next_note || 'next')} · ${new Date(l.personal_next_at) <= Date.now() ? 'due now (ask Claude)' : when(l.personal_next_at)}` : l.personal_step ? `Sent step ${l.personal_step}` : ''}</td>
      <td>${l.replies || ''}</td>
      <td><button class="icon-btn del" title="Delete lead">🗑</button></td>
    </tr>`).join('');
  $$('#leadRows tr').forEach((tr) => tr.onclick = (e) => {
    if (e.target.closest('.sel') || e.target.closest('a.site')) return;
    if (e.target.closest('.del')) return delLead(tr.dataset.id);
    openThread(tr.dataset.id);
  });
}
const delLead = run(async (id) => {
  if (!confirm('Delete this lead and their email history? This cannot be undone.')) return;
  await api('/leads/' + id, { method: 'DELETE' }); loadLeads();
});
let searchT; $('#leadSearch').oninput = () => { clearTimeout(searchT); searchT = setTimeout(loadLeads, 250); };
$('#leadFilter').onchange = loadLeads;
$('#selAll').onchange = (e) => $$('.sel').forEach((c) => c.checked = e.target.checked);
$('#btnEnroll').onclick = run(async () => {
  const ids = $$('.sel:checked').map((c) => c.value);
  if (!ids.length) return toast('Tick some leads first.', true);
  const r = await api('/enroll', { body: { lead_ids: ids, sequence_id: $('#enrollSeq').value } });
  toast(`Enrolled ${r.enrolled}${r.skipped ? `, skipped ${r.skipped} (already in a sequence, unsubscribed or bounced)` : ''}.`);
  loadLeads(); loadStatus();
});

function modal(html) { $('#modalCard').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; }
$('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };

$('#btnAddLead').onclick = async () => {
  const opts = await loadSeqOptions();
  modal(`<h3>Add lead</h3><form class="form" id="leadForm">
    <div class="row"><label>First name<input name="first_name"></label><label>Last name<input name="last_name"></label></div>
    <label>Email *<input name="email" type="email" required></label>
    <div class="row"><label>Company<input name="company"></label><label>Job title<input name="title"></label></div>
    <label>Website<input name="website"></label>
    <label>Where you found this address<input name="source" placeholder="e.g. company website /contact page, LinkedIn, met at event"></label>
    <label>Notes<textarea name="notes" rows="2"></textarea></label>
    <label>Start a sequence<select name="sequence_id"><option value="">Don't start yet</option>${opts}</select></label>
    <div class="row-end"><button type="button" class="ghost" onclick="closeModal()">Cancel</button><button>Save lead</button></div>
  </form>`);
  $('#leadForm').onsubmit = run(async (e) => {
    e.preventDefault();
    await api('/leads', { body: Object.fromEntries(new FormData(e.target)) });
    closeModal(); toast('Lead added.'); loadLeads(); loadStatus();
  });
};

$('#btnImport').onclick = async () => {
  const opts = await loadSeqOptions();
  modal(`<h3>Import leads from CSV</h3>
    <p class="muted small">First row must be headers. Recognised columns: <code>email</code> (required), <code>first_name</code>, <code>last_name</code> (or one <code>name</code>), <code>company</code>, <code>title</code>, <code>website</code>, <code>source</code>, <code>notes</code>. Duplicates are skipped. Export from Excel or Google Sheets as CSV.</p>
    <form class="form" id="impForm">
      <input type="file" accept=".csv,text/csv" id="impFile">
      <label>…or paste CSV<textarea name="csv" rows="6" placeholder="email,first_name,company&#10;jane@acme.com,Jane,Acme"></textarea></label>
      <label>Source for rows without one<input name="source" placeholder="e.g. Ontario manufacturers directory"></label>
      <label>Start a sequence for new leads<select name="sequence_id"><option value="">Don't start yet</option>${opts}</select></label>
      <div class="row-end"><button type="button" class="ghost" onclick="closeModal()">Cancel</button><button>Import</button></div>
    </form>`);
  $('#impFile').onchange = async (e) => { const f = e.target.files[0]; if (f) $('#impForm [name=csv]').value = await f.text(); };
  $('#impForm').onsubmit = run(async (e) => {
    e.preventDefault();
    const r = await api('/leads/import', { body: Object.fromEntries(new FormData(e.target)) });
    closeModal();
    toast(`${r.added} added · ${r.duplicates} duplicates · ${r.invalid.length} invalid${r.enrolled ? ` · ${r.enrolled} enrolled` : ''}`);
    loadLeads(); loadStatus();
  });
};

// ---------- thread drawer ----------
let drawerLead = null;
async function openThread(id) {
  const t = await api(`/leads/${id}/thread`);
  drawerLead = t.lead;
  const l = t.lead, active = t.enrollments.find((e) => ['active', 'paused'].includes(e.status));
  $('#dName').textContent = fullName(l);
  $('#dMeta').innerHTML = `${esc(l.email)}${l.company ? ' · ' + esc(l.company) : ''}${l.title ? ' · ' + esc(l.title) : ''}
    ${l.website ? `<div>${siteLink(l.website)}</div>` : ''}
    <br><span class="chip ${l.status}">${STATUS_LABEL[l.status] || l.status}</span>
    ${active ? `<span class="small"> ${esc(active.sequence)} · next: step ${active.next_step} ${when(active.next_send_at)}</span>` : ''}
    ${l.source ? `<div class="small">Source: ${esc(l.source)}</div>` : ''}${l.notes ? `<div class="small">${esc(l.notes)}</div>` : ''}`;
  $('#dActions').innerHTML = [
    active && `<button class="ghost" data-a="stop">Stop sequence</button>`,
    l.status !== 'replied' && `<button class="ghost" data-a="replied">Mark replied</button>`,
    l.status !== 'unsubscribed' && `<button class="ghost danger" data-a="unsubscribed">Mark unsubscribed</button>`,
    l.status !== 'bounced' && `<button class="ghost danger" data-a="bounced">Mark bounced</button>`,
    !active && !['unsubscribed', 'bounced'].includes(l.status) && `<select id="dSeq">${sequences.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select><button class="ghost" data-a="enroll">Start sequence</button>`,
  ].filter(Boolean).join('');
  $$('#dActions button').forEach((b) => b.onclick = run(async () => {
    const a = b.dataset.a;
    if (a === 'stop') await api(`/leads/${l.id}/stop`, { method: 'POST' });
    else if (a === 'enroll') await api('/enroll', { body: { lead_ids: [l.id], sequence_id: $('#dSeq').value } });
    else await api(`/leads/${l.id}/status`, { body: { status: a } });
    openThread(l.id); refreshCurrent();
  }));
  $('#dThread').innerHTML = t.messages.map((m) => `
    <div class="msg ${m.direction} ${m.status === 'failed' ? 'failed' : ''}">
      <div class="meta">
        <b>${m.direction === 'out' ? 'You' : esc(m.from_addr)}</b> · ${new Date(m.at).toLocaleString()}
        ${m.direction === 'out' ? `<span class="chip">${m.kind === 'personal' ? 'personal · step ' + m.step_order : m.step_order ? 'step ' + m.step_order : 'manual'}</span>${m.mode !== 'live' ? `<span class="chip">${m.mode === 'test' ? 'test' : 'dry run'}</span>` : ''}` : `<span class="chip ${m.kind}">${m.kind.replace('_', ' ')}</span>`}
        ${m.status === 'failed' ? `<span class="chip unsubscribed">failed: ${esc(m.error)}</span>` : ''}
      </div>
      <div class="subj">${esc(m.subject)}</div><pre>${esc(m.body)}</pre>${m.image ? `<img class="msg-img" src="/api/messages/${m.id}/image" alt="inline image">` : ''}
    </div>`).join('') || '<p class="muted">No emails yet.</p>';
  $('#dThread').scrollTop = 1e9;
  $('#dSubject').value = ''; $('#dBody').value = '';
  $('#dSend').disabled = l.status === 'unsubscribed';
  $('#drawer').hidden = false;
}
$('#dClose').onclick = () => { $('#drawer').hidden = true; };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#drawer').hidden = true; closeModal(); } });
$('#dSend').onclick = run(async () => {
  if (!drawerLead) return;
  if (status.mode === 'live' && !confirm(`Send this email to ${drawerLead.email} now?`)) return;
  $('#dSend').disabled = true;
  try {
    const r = await api(`/leads/${drawerLead.id}/reply`, { body: { subject: $('#dSubject').value, body: $('#dBody').value } });
    toast(`Sent (${r.mode}).`);
  } finally { $('#dSend').disabled = false; }
  openThread(drawerLead.id); loadStatus();
});

// ---------- inbox ----------
async function loadInbox() {
  const items = await api('/inbox');
  $('#inboxEmpty').hidden = items.length > 0;
  $('#inboxList').innerHTML = items.map((m) => `
    <div class="inbox-item ${!m.answered && m.kind === 'reply' ? 'unanswered' : ''}" data-lead="${m.lead_id}">
      <div class="head"><b>${esc(fullName(m))}</b><span class="muted">${esc(m.email)}${m.company ? ' · ' + esc(m.company) : ''}</span>
        <span class="chip ${m.kind}">${m.kind.replace('_', ' ')}</span><span class="grow"></span><span class="muted small">${when(m.at)}</span></div>
      <div class="small">${esc(m.subject)}</div><div class="snippet">${esc(m.body)}</div>
    </div>`).join('');
  $$('.inbox-item').forEach((el) => el.onclick = () => openThread(el.dataset.lead));
  updateInboxBadge(items);
}
function updateInboxBadge(items) {
  const n = items.filter((m) => m.kind === 'reply' && !m.answered).length;
  $('#inboxBadge').hidden = !n; $('#inboxBadge').textContent = n;
}

// ---------- sequences ----------
let curSeq = null;
async function loadSequences(selectId) {
  await loadSeqOptions();
  $('#seqPick').innerHTML = sequences.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  const id = Number(selectId || curSeq?.id || sequences[0]?.id);
  if (id) $('#seqPick').value = id;
  curSeq = structuredClone(sequences.find((s) => s.id === Number($('#seqPick').value)) || null);
  renderSteps();
}
$('#seqPick').onchange = () => { curSeq = structuredClone(sequences.find((s) => s.id === Number($('#seqPick').value))); renderSteps(); };
function renderSteps() {
  if (!curSeq) { $('#steps').innerHTML = '<p class="muted">Create a sequence to get started.</p>'; $('#seqName').value = ''; return; }
  $('#seqName').value = curSeq.name;
  $('#steps').innerHTML = curSeq.steps.map((s, i) => `
    <div class="step" data-i="${i}">
      <div class="step-head"><b>${i === 0 ? 'Step 1 · first email' : `Step ${i + 1} · follow-up`}</b>
        <span class="delay">${i === 0 ? 'send' : 'if no reply, send'} <input type="number" min="0" step="0.5" class="d" value="${s.delay_days}"> days ${i === 0 ? 'after enrolling' : 'after the previous step'}</span>
        <span class="grow"></span><button class="ghost prev">Preview</button>${i ? '<button class="icon-btn rm" title="Remove step">✕</button>' : ''}</div>
      <input class="subj" placeholder="${i ? 'Blank = reply in same thread (Re: …)' : 'Subject'}" value="${esc(s.subject)}">
      <textarea class="b" rows="9">${esc(s.body)}</textarea>
    </div>`).join('');
  $$('.step').forEach((el) => {
    const i = Number(el.dataset.i), s = curSeq.steps[i];
    $('.d', el).oninput = (e) => s.delay_days = e.target.value;
    $('.subj', el).oninput = (e) => s.subject = e.target.value;
    $('.b', el).oninput = (e) => s.body = e.target.value;
    $('.rm', el) && ($('.rm', el).onclick = () => { curSeq.steps.splice(i, 1); renderSteps(); });
    $('.prev', el).onclick = run(async () => {
      const subj = s.subject || (i ? 'Re: ' + curSeq.steps[0].subject : '');
      const p = await api('/preview', { body: { subject: subj, body: s.body } });
      modal(`<h3>Preview — sample lead Alex Smith, Acme Corp</h3><p><b>${esc(p.subject)}</b></p><pre style="white-space:pre-wrap;font:inherit">${esc(p.body)}</pre><div class="row-end"><span></span><button onclick="closeModal()">Close</button></div>`);
    });
  });
}
$('#seqName').oninput = (e) => curSeq && (curSeq.name = e.target.value);
$('#btnAddStep').onclick = () => { if (!curSeq) return; curSeq.steps.push({ delay_days: 4, subject: '', body: 'Hi {{first_name|there}},\n\n\n\n{{sender_first_name}}' }); renderSteps(); };
$('#btnSaveSeq').onclick = run(async () => {
  if (!curSeq) return;
  await api('/sequences/' + curSeq.id, { method: 'PUT', body: curSeq });
  toast('Sequence saved.'); loadSequences(curSeq.id);
});
$('#btnNewSeq').onclick = run(async () => {
  const name = prompt('Name for the new sequence:', 'New sequence'); if (!name) return;
  const r = await api('/sequences', { body: { name } }); curSeq = null; loadSequences(r.id);
});
$('#btnDelSeq').onclick = run(async () => {
  if (!curSeq || !confirm(`Delete "${curSeq.name}"? Its history stays on each lead.`)) return;
  await api('/sequences/' + curSeq.id, { method: 'DELETE' }); curSeq = null; loadSequences();
});

// ---------- settings ----------
async function loadSettings() {
  const s = await api('/settings');
  const f = $('#settingsForm');
  for (const [k, v] of Object.entries(s)) {
    const els = f.querySelectorAll(`[name="${k}"]`);
    els.forEach((el) => { if (el.type === 'radio') el.checked = el.value === v; else el.value = v; });
  }
  await loadStatus();
  $('#fromEmail').textContent = status.from_email || '(not set)';
  $('#connInfo').textContent = `SMTP ${status.smtp_configured ? 'configured' : 'not configured'} · IMAP ${status.imap_configured ? 'configured' : 'not configured'}.`;
  if (status.live_blockers.length) $('#connInfo').textContent += ' Live mode needs: ' + status.live_blockers.join('; ') + '.';
  renderMs(status.microsoft);
}

// ---------- Microsoft 365 sign-in ----------
let msPoll = null;
function renderMs(ms) {
  const box = $('#msBox');
  box.hidden = !ms;
  if (!ms) return;
  if (!ms.client_id_set) {
    box.innerHTML = '<b>Microsoft 365</b><span class="muted">Add <code>MS_CLIENT_ID</code> and <code>MS_TENANT_ID</code> to <code>.env</code>, then restart. The README explains how to get them.</span>';
    return;
  }
  if (ms.connected) {
    const mismatch = status.from_email && ms.username && ms.username.toLowerCase() !== status.from_email.toLowerCase();
    box.innerHTML = `<b>Microsoft 365: signed in as ${esc(ms.username)}</b>
      ${mismatch ? `<span class="alert err">This doesn't match FROM_EMAIL (${esc(status.from_email)}). Microsoft will refuse to send unless they match or you have "Send As" rights.</span>` : ''}
      <div class="row-start"><button type="button" class="ghost" id="msOut">Sign out</button></div>`;
    $('#msOut').onclick = run(async () => { await api('/ms/logout', { method: 'POST' }); loadSettings(); });
    return;
  }
  if (ms.pending) {
    box.innerHTML = `<b>Finish signing in</b>
      <span>1. Open <a href="${esc(ms.pending.url)}" target="_blank" rel="noopener">${esc(ms.pending.url)}</a> &nbsp;2. Enter this code &nbsp;3. Sign in with your work account and accept.</span>
      <div class="code">${esc(ms.pending.userCode)}</div>
      <span class="muted small">Waiting for you… this page updates by itself.</span>`;
    return;
  }
  box.innerHTML = `<b>Microsoft 365: not signed in</b>
    ${ms.error ? `<span class="alert err">${esc(ms.error)}</span>` : ''}
    <span class="muted">Sign in once. The app keeps a token on this PC so it can send and read replies. Your password is never stored.</span>
    <div class="row-start"><button type="button" id="msIn">Sign in with Microsoft</button></div>`;
  $('#msIn').onclick = run(async () => {
    await api('/ms/login', { method: 'POST' });
    clearInterval(msPoll);
    msPoll = setInterval(async () => {
      const s = await api('/ms/status');
      status.microsoft = s; renderMs(s);
      if (!s.pending) { clearInterval(msPoll); if (s.connected) toast('Signed in to Microsoft.'); }
    }, 3000);
    loadSettings();
  });
}
$('#btnTestImap').onclick = run(async () => {
  $('#btnTestImap').disabled = true;
  try { const r = await api('/test-imap', { method: 'POST' }); toast(`Inbox connection works${r.found.length ? ' — ' + r.found.join(', ') : ''}.`); }
  finally { $('#btnTestImap').disabled = false; }
});
$('#settingsForm').onsubmit = run(async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  if (body.mode === 'live' && status.mode !== 'live' && !confirm('Switch to LIVE? Due emails will go to real leads.')) return;
  await api('/settings', { method: 'PUT', body });
  toast('Settings saved.'); loadSettings();
});
$('#btnTestSmtp').onclick = run(async () => {
  $('#btnTestSmtp').disabled = true;
  try {
    const r = await api('/test-smtp', { method: 'POST' });
    if (r.rejected.length) toast(`Microsoft refused it for ${r.rejected.join(', ')}: ${r.response}`, true);
    else toast(`Test email sent to ${r.to}. Check that inbox (and its spam folder) in a minute.`);
  } finally { $('#btnTestSmtp').disabled = false; }
});

// ---------- boot ----------
let startTab = 'dashboard';
try { startTab = localStorage.getItem('tab') || startTab; } catch {}
loadStatus().catch((e) => toast(e.message, true));
showTab(startTab);
api('/inbox').then(updateInboxBadge).catch(() => {});
setInterval(() => { loadStatus().catch(() => {}); api('/inbox').then(updateInboxBadge).catch(() => {}); }, 30000);
