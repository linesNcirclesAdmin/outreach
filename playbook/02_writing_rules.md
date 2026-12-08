# Writing rules for every outreach email

## The test every email must pass

> Could this email only have been sent to this one company?

If you could swap in another company's name and the email still works, it isn't personal enough. Rewrite the opening with a fact from their company file.

## Voice

- A real person writing to another real person: plain, warm, direct. Write like a short note from a founder, not a marketing email.
- Lowercase-friendly subjects and no exclamation marks. No "I hope this email finds you well", "I wanted to reach out", "synergy", "revolutionary" or "game-changer".
- Verbs over adjectives: *drafts, builds, turns, exports, publishes*.
- Talk about **their** work in **their** words: "monthly client reports", "board packages", "lesson plans", "proof approvals". Don't talk about "AI-powered productivity".
- Honest about being early: "We're a small London team" beats fake scale.

## Mohamed's plain style (the current default, 2026-11-30)

The user said the researched, quote-heavy drafts "sound too AI". He writes **short, plain and direct**, and lets the branded sample image do the persuading. This overrides the longer structure further down when they conflict.

**Template for email 1** (adapt the words to the company; keep the shape):

> Hi {First name},
>
> I'm Mohamed from linesNcircles, a small AI company here in London.
>
> We think we can save your team a lot of hours on {their recurring deliverable, in their words}. Our platform designs websites, writes documents and makes presentations in parallel, in your own style and standards.
>
> We set up the workspace with you and your team around your outputs, so formatting work that takes hours becomes a few minutes and a simple prompt.
>
> Here's what it made for {Company}, with your logo and standards, and you can change anything any time:
>
> [[IMAGE]]
>
> Worth a quick call? Or tell me one report or deck you make every month, and I'll send you one made in your format.
>
> Mohamed
> Founder, linesNcircles Inc.
> linesncircles.com
> London, Ontario

Rules for this style:
- **The sign-off is the legal identification:** the footer is only `Not relevant? Just reply "unsubscribe"` (set 2026-11-30, the user disliked a repeated signature). Every email 1 must therefore end with name, title/company and city ("Mohamed / Founder, linesNcircles Inc. / linesncircles.com / London, Ontario[, Canada]"), so CASL's sender identification is in the message. Follow-ups in the same thread can sign just "Mohamed".
- **One** personal line about them (their recurring deliverable or process, in their words). No compliments stacked on quotes, no "I spent some time on your website".
- **No ad phrases or buzzwords:** "optimize your workflow", "unlock", "seamless", "game-changer".
- **Never ask a cold lead to share their data.** Close with: "Worth a quick call? Or tell me one report or deck you make every month, and I'll send you one made in your format." (chosen 2026-11-30): they name one recurring deliverable, no data needed from them.
- The image is the proof. The text doesn't describe what's in the image at length.
- Light personal warmth is fine (e.g. "Congratulations on 30 years"), at most one short clause.

## Structure of email 1 (60–120 words)

1. **Opening, 1–2 sentences:** a specific, true observation about them. Use a case study, an article they wrote, a client, a program or an award. Cite only what's in the company file.
2. **Bridge, 1 sentence:** the piece of their work this touches. Example: "That kind of work usually means a lot of reports and decks behind the scenes."
3. **Offer, 2–3 sentences:** what we do for exactly that, and nothing else. Use Offer 1 (integration into their systems, with the deployment choice) for corporations and government, or Offer 2 (business workspace + a tool built around their workflow) for small businesses; see the table in 01. One capability, not the feature list.
4. **Proof, optional, 1 sentence:** one link to a sample that fits their sector (see the sector's `samples/README.md`).
5. **Ask, 1 sentence:** low-friction and easy to answer yes or no. Examples: "Worth a 15-minute look?", "Want me to build one of your [X] as a sample?" Only one question.
6. Sign-off: first name, plus title and company on the next line. The app adds the footer.

## Follow-ups (same thread, "Re:" subject, blank subject in the app)

- **Email 2 (3–4 days later, 40–70 words):** a new angle or a new piece of value. Never write "just bumping this". Good options: offer to make a free sample from their own public material, share a different sample, or answer the likely objection.
- **Email 3 (6–8 days after email 2, 25–50 words):** a polite close-the-loop. Example: "Should I stop here, or is someone else better to talk to about [X]?" It makes it easy to say no or to refer you.
- Stop after 3. A reply of any kind stops the sequence, and the app handles that.

## Subject lines

- 2–6 words, specific, and boring in a good way. Examples: "monthly client reports at redrhino", "board packages", "lesson materials for [school]".
- No clickbait, emojis, ALL CAPS or fake "Re:"/"Fwd:" on the first email.
- For government in the Gulf: a formal title-case subject is fine, e.g. "Secure AI document drafting: on-premise option".

## Personalization sources, best to worst

1. Something they published recently: an article, case study, announcement or award.
2. A named client or program of theirs, and the work it implies.
3. Their niche, plus a concrete deliverable they must produce.
4. A local connection: London, Fanshawe, the London Chamber. Use at most one, and never as the whole hook.
5. Their job title alone. Too weak; don't send an email that only has this.

Never guess at private facts. Never say "I saw you visited our site" (we don't track). Never mention LinkedIn activity unless it's in the company file with a link.

## Addressing

- Named person at their own address: "Hi Wendy,"
- Named decision maker at a general inbox (info@, hello@): "Hi Scott," and write it so it still makes sense if an assistant reads it first. You can add "(or whoever handles new tools at Digital Clicks)" in email 3.
- No name published: "Hi [Company] team,". Never "Dear Sir/Madam".
- Gulf government: see those sector playbooks (honorifics, formality, Arabic).

## Samples and attachments

- **Email 1 carries one inline image:** the company's branded sample grid (`companies/assets/<slug>/grid.jpg`), embedded in the body (CID), never as a file attachment. Keep it under 200 KB and about 600 px wide, with alt text, and with enough text around it that the email reads fine if the image is blocked.
- No file attachments (PDF, PPTX) in cold emails. Send the actual files only after they reply.
- Government and finance filters may strip images. For those leads, keep the text self-sufficient and offer to send the samples.
- How the samples are made: `03_thebar_prompts.md`.

## Compliance (non-negotiable)

- **Canada (CASL):** email only addresses the organization publishes conspicuously, without a "no unsolicited email" notice, and only about something relevant to the person's role. The lead's `source` field records where the address came from. The footer (name, mailing address, unsubscribe) is added by the app.
- **US (CAN-SPAM):** the same footer covers it.
- **UAE / Saudi:** see their sector playbooks (PDPL, formality, procurement portals).
- Never claim a meeting, a referral or a relationship that didn't happen.
- Never use facts from the "don't claim" list in `01_linesncircles.md`.

## Before handing over a draft, check

- [ ] The opening uses a fact from the company file, and that fact has a source link there.
- [ ] Only one capability is pitched, and it's on the facts sheet.
- [ ] There's one link at most and one question at most.
- [ ] Email 1 is under 120 words.
- [ ] No ❓ OPEN item is claimed.
- [ ] The name and title are spelled exactly as published.
