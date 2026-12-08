# Email outreach (local)

A small cold-outreach system that runs on your computer. You send from your own linesncircles.com mailbox, and it:

- keeps your **leads** (add them by hand or import a CSV)
- sends a **sequence**: a first email, then follow-ups after N days *only if they haven't replied*. Follow-ups go in the same thread ("Re: …").
- **reads your inbox (IMAP)** to spot replies. A reply stops that lead's sequence. "Unsubscribe / remove me" marks them unsubscribed and blocks future email. Bounces are suppressed. Out-of-office replies don't stop anything.
- shows each lead's **conversation** and lets you reply from the dashboard
- paces sending like a human: daily cap, random 90–240 s gaps, Mon–Fri 9–5 window
- **dashboard**: contacted, reply rate, and replies per step (so you can see which email works)

Nothing is hosted anywhere. The data lives in `data/outreach.db`.

## Setup (once)

1. Node 22.13+ (you have 24).
2. In this folder:
   ```powershell
   npm install
   ```
   ```powershell
   Copy-Item .env.example .env
   ```
3. Open `.env` and fill in your mailbox's SMTP + IMAP details. Most providers need an **app password**, not your normal password (see the notes in `.env.example`).
4. Start it:
   ```powershell
   npm start
   ```
   Then open http://localhost:4321

## Microsoft 365 / Exchange Online setup

Exchange Online no longer accepts plain passwords for reading mail (IMAP), and from the end of December 2026 it turns them off for sending too. So this app signs in with Microsoft (OAuth) instead. Do this once. Steps A and B need a Microsoft 365 **admin** account.

**A. Register the app** in https://entra.microsoft.com
1. *Identity → Applications → App registrations → New registration*. Name it `Outreach (local)`. Choose *Accounts in this organizational directory only*. Leave Redirect URI empty. Click **Register**.
2. On the Overview page, copy the **Application (client) ID** and **Directory (tenant) ID** into `.env` as `MS_CLIENT_ID` and `MS_TENANT_ID`.
3. *Authentication* → **Allow public client flows: Yes** → Save. The app's sign-in code flow needs this.
4. *API permissions → Add a permission →* **Microsoft Graph** → **Delegated permissions**. Search `SMTP` and tick **SMTP.Send**. Search `IMAP` and tick **IMAP.AccessAsUser.All**. Click Add permissions, then **Grant admin consent**. (These are not under "Office 365 Exchange Online", and not under "Application permissions". Mail.Send isn't needed.)

**B. Allow SMTP and IMAP on your mailbox** in https://admin.microsoft.com
*Users → Active users →* your user *→ Mail → Manage email apps* → tick **IMAP** and **Authenticated SMTP** → Save. These are often off by default, and it can take up to an hour to apply.

**C. Connect**
1. `.env`: `MAIL_AUTH=microsoft`, the two IDs, and `FROM_EMAIL=` your address.
2. `npm start` → open **Settings** → **Sign in with Microsoft**. It shows a code. Open the link, enter the code and sign in with that same mailbox.
3. Click **Test sending (SMTP)** and **Test reading replies (IMAP)**. Both should say they work.

Common errors:
- `535 5.7.139 ... SmtpClientAuthentication is disabled` → step B isn't applied yet.
- `AADSTS7000218` → step A.3.
- `AADSTS65001` → admin consent is missing (step A.4).
- `SendAsDenied` → you signed in as a different user than `FROM_EMAIL`.

## Trying it out safely

It starts in **Dry run**: nothing is sent, and emails are written to `data/outbox/*.eml` (double-click to open in Outlook/Mail).

1. **Settings**: set your name, replace `[YOUR MAILING ADDRESS]` in the footer, and click *Test SMTP connection*.
2. Switch to **Test** mode and set "Send test emails to" to your own address. Every email now goes to *you* with `[TEST → lead@…]` in the subject. **Reply to one** from your phone, click **Check replies**, and watch the lead flip to *replied*.
3. When you're happy, switch to **Live** and turn on **Auto-send**.

Use **Send next** to push one due email out right away (it skips the time window but not the daily cap).

## Daily use

- **Leads**: import or add, tick them, pick a sequence, then *Enroll selected*. Click a row to see the thread.
- **Replies**: newest replies first. A red edge means you haven't answered yet. Click one to answer it.
- **Sequences**: edit the wording and timing. Merge fields: `{{first_name}}`, `{{company}}`, `{{title}}`, `{{sender_first_name}}`, with fallbacks like `{{first_name|there}}`. Use *Preview* before saving.

The app has to be running for auto-send and reply checks to happen. If your PC is off, due emails simply go out next time inside the window.

## Staying legal and out of spam

- **CASL (Canada)**: cold B2B email is allowed only when the person's address is *conspicuously published* (e.g. on their company site) **without** a "no unsolicited email" note, *and* your message is relevant to their role. Record where you found each address in the lead's **Source** field; that's your evidence. Every email must identify you, give a mailing address and offer an unsubscribe. The footer does this, and Live mode stays locked until it's filled in. Honour unsubscribes within 10 business days (this app does it instantly).
- **US (CAN-SPAM)** has similar rules. **EU/UK (GDPR/PECR)** are stricter, so be careful emailing there.
- Deliverability: start with **20–40 emails/day** from a mailbox that has SPF, DKIM and DMARC set up on linesncircles.com. Keep emails plain and short with one question. Don't buy lists. Bounce rates above about 3% will hurt your domain.

## Limits (it's a study prototype)

- No open/click tracking. That needs a public server, and it hurts deliverability for cold email anyway. Replies are the metric that matters.
- One mailbox, one user, runs only while the app is open.
- Reply detection reads INBOX only. If your provider filters replies into other folders, check those by hand and use *Mark replied*.

## Tests

```powershell
npm test
```
This runs a full flow against a fake local mail server (24 checks: import, sequences, threading, replies, unsubscribes, bounces, test/dry-run modes, daily cap).

## Writing the emails: the playbook

`playbook/` is the knowledge base for personalized emails. It holds the facts sheet, the writing rules, 9 sector playbooks with `samples/` folders, and one file per company. The `write-outreach-email` skill (`.claude/skills/`) uses it to draft each sequence into the company's file for review. Start at `playbook/00_INDEX.md`.

### Making a company's branded samples

```
bash tools/start_local_thebar.sh          # once, in its own terminal (local TheBar, local database only)
npm run samples -- <slug>                # brand kit → TheBar → slide sheet → grid; stops at each check
npm run samples -- <slug> --logo-ok      # after checking the logo
npm run samples -- <slug> --slides 1,2,5 # after picking slides from shots/deck_sheet.jpg
```
Output: `playbook/companies/assets/<slug>/grid.jpg`. Nothing is ever sent by this command.

## Moving the app to another machine (cloud or PC)

The database travels as `db_snapshot/outreach.db` (made by `tools/db_snapshot.mjs`). Only ONE machine may send at a time.

1. On the machine that has been sending: stop the app, `node --no-warnings tools/db_snapshot.mjs save`, commit, push.
2. On the other machine: pull, `node --no-warnings tools/db_snapshot.mjs restore` (refuses to overwrite a live DB), add `.env`, start the app, sign in to Microsoft again, then turn sending on.

The snapshot always has sending OFF. `.env` and the Microsoft token cache are never committed. Keep this repository private: the snapshot holds lead emails and reply text.
