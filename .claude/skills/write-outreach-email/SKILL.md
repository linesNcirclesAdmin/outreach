---
name: write-outreach-email
description: Write and (only when the user says so) send fully personal cold-outreach emails for linesNcircles / TheBar prospects, each with an inline image grid of samples TheBar made in that company's own brand (logo, colours, fonts pulled from their website). Grounded in email_outreach/playbook/ (facts sheet, writing rules, TheBar prompt guide, sector playbooks, per-company files). Also researches and adds new prospect companies and keeps samples indexed. Use whenever the user asks to write, draft, rewrite, personalize or send an outreach / prospecting email or follow-up, make branded samples or a sample grid for a company, research or add leads, say how linesNcircles or TheBar can help a company or sector, or organize email samples. Sectors: education, marketing agencies, research, print shops, consulting firms, finance, government (Canada, UAE, Saudi).
---

# Personal outreach emails with branded samples

Everything lives in `email_outreach/`. Read `playbook/00_INDEX.md` first. The playbook is the only source of claims. If something isn't in it, don't say it.

**The workflow the user chose (2026-11-30):** Claude composes each email per company, with an inline grid of samples TheBar made in that company's brand. The user reviews it. **Claude sends only when the user explicitly says to send that company's email** (step by step). The dashboard (`npm start`, http://127.0.0.1:4321) is for watching status.

## A. Make the branded samples and grid for a company

**One command:** `npm run samples -- <slug>`. It runs brand kit → TheBar → slide sheet → grid, skips what already exists, and STOPS (exit 2) at each check with what to do next: check the logo (`--logo-ok`), write `prompts.json`, start the local Orchestrator, pick slides (`--slides 1,2,5`). Options: `--website <url>`, `--refresh-brand`, `--regenerate` (~$0.08). It never sends. The steps below are what it does, and what to do at each stop.

1. **Brand kit:** `node tools/brandkit.mjs <website> <slug>` → `playbook/companies/assets/<slug>/` (brand.json, logo_onsite.png, homepage.jpg, fullpage.jpg). **Open homepage.jpg and logo_onsite.png and check them.** If the logo crop is wrong, fix the extractor or crop it by hand before going on. Licensed fonts need a Google Fonts look-alike, which you choose in the prompts.
2. **Prompts:** write `assets/<slug>/prompts.json` following `playbook/03_thebar_prompts.md`. That means three comprehensive briefs (website, document, presentation) for the deliverables this company produces for its clients, in their exact brand, with fictional client data.
3. **Local TheBar:** the Orchestrator must be running locally. Start it with `bash tools/start_local_thebar.sh` (run it in the background; it listens on 127.0.0.1:3011 and refuses non-local databases). Never point the generator at production.
4. **Generate:** `node tools/thebar_generate.mjs <slug>` (or `--only document` to redo one). Outputs go to `assets/<slug>/thebar/<kind>/`.
5. **Pick slides:** `node tools/deck_contact_sheet.mjs <slug>` → `assets/<slug>/shots/deck_sheet.jpg` (every slide, numbered). Look at it and choose the 3 best: no overflowing charts, no cut-off text, ideally the cover + a numbers slide + one that echoes their own method. Save them as `"grid_slides": "1,2,5"` in `assets/<slug>/brand.json`.
6. **Grid:** `node tools/grid.mjs <slug>` → `assets/<slug>/grid.jpg` (1200 px wide, under 200 KB).
7. **Look at grid.jpg and the shots/ before using them.** Re-run a tool with a sharper prompt if anything looks off: wrong colours, a broken or redrawn logo, empty charts, overflowing text, lorem ipsum.

Samples are private pitch material for that one company. Never publish them or send them to anyone else.

## B. Write the emails

1. **Load:** `playbook/01_linesncircles.md` (claims, offers, sign-off table), `playbook/02_writing_rules.md` (the user's own plain style and template), the company file `playbook/companies/<slug>.md`, and its sector playbook.
2. **Email 1** follows the plain template in 02: short, plain, one personal line about them, what we do, `[[IMAGE]]` where the grid goes, and an easy ask ("Worth a quick call? Or tell me one report or deck you make every month, and I'll send you one made in your format."). Never ask a cold lead to share their data.
3. **Emails 2 and 3**: short follow-ups in the same thread, without an image unless the user asks.
4. **Save** under `## Drafts` in the company file:

   ```
   ### Draft vN (YYYY-MM-DD): awaiting review
   Image: playbook/companies/assets/<slug>/grid.jpg  (alt: "<alt text>")
   **Email 1**, day 0. Subject: ...
   <body with [[IMAGE]]>
   **Email 2**, day +3. (same thread)
   ...
   **Email 3**, day +10. (same thread)
   ...
   ```
   Never overwrite a draft the user edited or marked **APPROVED**. Add a new version below it.
5. **Show the user** the drafts and the grid image (send grid.jpg with SendUserFile) and wait.

## C. Send (only on the user's explicit instruction for that company and step)

1. Check the app is running and its mode (`GET /api/status`). For the **first** send of a new kind of email, suggest **Test** mode so it lands in the user's own Outlook first.
2. Find the lead id (`GET /api/leads?q=<email>`). Then:
   ```
   POST http://127.0.0.1:4321/api/leads/<id>/send-personal
   { "step": 1, "subject": "...", "body": "...with [[IMAGE]]...",
     "image": "playbook/companies/assets/<slug>/grid.jpg", "image_alt": "...",
     "next_in_days": 3, "next_note": "step 2" }
   ```
   Step 2+ leave `subject` empty (it threads as "Re:"). The server refuses follow-ups after a reply, unsubscribe or bounce, refuses images from outside `playbook/companies/assets/`, and refuses step 1 twice.
3. Send exactly the approved text. Use a JSON file and `curl --data-binary @file` so quotes and newlines survive.
4. Update the company file: mark the draft **SENT (date, mode)**, and set `Status`.
5. Report what was sent, to whom and in which mode.

## D. Research and add a new company

1. Facts only from the company's **own website** (plus official directories like a Chamber listing), each with a source URL.
2. **Only email addresses the company publishes.** Never guess patterns and never use data brokers. Record where the address appears and the date in `Email source (CASL)`. No published email → no lead.
3. Copy `playbook/companies/_TEMPLATE.md` and fill every section. Assign one of the 9 sectors, or ask.
4. Flag anything uncertain (HQ elsewhere, very small, weak fit).

## E. Improve the playbook

When the user gives a new fact, update `01_linesncircles.md` or the sector playbook, turn the ❓ into ✅ with the date, and say which emails could now be stronger.

## Hard rules

- Never send without the user's explicit "send" for that company and step. Approval of one email doesn't cover the next.
- No invented customers, logos, quotes, metrics, meetings or relationships. Samples use fictional client data only.
- No iOS, no browsing on web or phone, no switched-off tools (see 01).
- Never claim any certification (none yet), AODA-compliant exports, or a partner/reseller program. Never quote a price or pilot length in email 1. Arabic/RTL output and print bleed ARE verified.
- One inline image per email at most (the grid), under 200 KB, with alt text. No file attachments.
- Gulf government: check the timing notes. Send at a time that suits their time zone.
