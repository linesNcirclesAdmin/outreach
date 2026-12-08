# Outreach playbook: index

This folder is the knowledge base for writing outreach emails. The `write-outreach-email` skill (in `email_outreach/.claude/skills/`) reads it every time it drafts an email. Better notes here mean better emails.

## How the layers fit

```
01_linesncircles.md        What we sell and can prove (facts only; same for everyone)
02_writing_rules.md        How every email is written (Mohamed's plain style, template, compliance)
03_thebar_prompts.md       How to brief TheBar to make each company's branded samples
sectors/<sector>/          What we do for THIS kind of organization
    playbook.md              pains, what LnC + TheBar do for them, angles, objections, region rules
    samples/                 the work we can show them (PDFs, decks, links); see samples/README.md
companies/<slug>.md        One file per company: facts, people, hooks, how WE help THEM, drafts
companies/assets/<slug>/   Their brand kit, TheBar prompts + outputs, and grid.jpg (the email image)
```

An email is built in that order. First the facts from 01. Then the rules from 02. Then the sector's angle and a matching sample. Last, the company's own hooks. Most of what makes an email feel personal comes from the company file. The sector file makes sure the offer fits.

## Sectors

| Folder | Sector | Status |
|---|---|---|
| [sectors/education](sectors/education/playbook.md) | Schools, colleges, universities, training providers | Playbook drafted. Website samples exist |
| [sectors/marketing-agency](sectors/marketing-agency/playbook.md) | Marketing, creative and digital agencies | Playbook drafted. 9 London leads |
| [sectors/research](sectors/research/playbook.md) | University labs, research institutes, market research firms | Playbook drafted |
| [sectors/print-shops](sectors/print-shops/playbook.md) | Print shops, sign shops, copy centres | Playbook drafted |
| [sectors/consulting](sectors/consulting/playbook.md) | Management, strategy, HR, governance and nonprofit consultants | Playbook drafted. 8 London leads |
| [sectors/finance](sectors/finance/playbook.md) | Accounting firms, wealth managers, lenders, finance teams | Playbook drafted |
| [sectors/government](sectors/government/playbook.md) | Canadian municipal, provincial and federal bodies | Playbook drafted |
| [sectors/government-uae](sectors/government-uae/playbook.md) | UAE federal and emirate-level entities | Playbook drafted |
| [sectors/government-saudi](sectors/government-saudi/playbook.md) | Saudi ministries, authorities and giga-projects | Playbook drafted |

## Status markers used everywhere

- **✅** verified from the code, the website or the company's own site.
- **❓ OPEN** means it needs your answer before an email can claim it. Search for `❓` to see what's left.
- **[SAMPLE: name]** is a slot for a file you'll put in that sector's `samples/` folder.

## Workflow

**Shortcut:** `npm run samples -- <slug>` runs steps 1–3 and stops at each check (logo, prompts.json, local TheBar running, slide picks). Steps:

1. **Brand kit:** `node tools/brandkit.mjs <website> <slug>` pulls their logo, colours, fonts and screenshots.
2. **Samples:** Claude writes `assets/<slug>/prompts.json` (see 03). Then the local TheBar (`bash tools/start_local_thebar.sh`) generates a website, a document and a presentation in their brand (`node tools/thebar_generate.mjs <slug>`).
3. **Grid:** `node tools/grid.mjs <slug>` makes the one image that goes inside the email.
4. **Email:** Claude drafts it in the company file's **Drafts** section, in the plain style from 02.
5. **Review:** you read the draft and look at the grid.
6. **Send:** only when you tell Claude to send that company's email. Claude sends it through the app, which records it, and the dashboard shows the status.
