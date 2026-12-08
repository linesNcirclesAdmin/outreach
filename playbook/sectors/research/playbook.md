# Sector: Research

University research labs and centres, hospital research institutes (e.g. Lawson in London), think tanks, market-research and survey firms, and grant-funded research nonprofits.

## Who to write to

| Role | Cares about | Lead with |
|---|---|---|
| Principal investigator / lab director | Grant reports, conference decks, students' time | Report + deck from the data file |
| Research coordinator / project manager | Progress reports to funders, consistent formatting | Templated reports from spreadsheets |
| Market-research firm owner / analyst | Turning survey data into client deliverables | Survey CSV → findings report + client deck |
| Research office (grants / knowledge mobilization) | Plain-language summaries, infographics, one-pagers | One-pagers and lay summaries from a paper |

## Their pains

- Survey and experiment data sits in spreadsheets, and someone has to build tables, charts and a write-up every time.
- Many outputs from the same findings: funder report, conference slides, a plain-language summary and a web page.
- Formatting time for students and postdocs, not science time.
- **Data sensitivity:** human-subjects and REB/ethics rules, and unpublished results.

## Our offer for this sector (see 01_linesncircles.md → "What linesNcircles Inc. sells")

- **Institutes, university centres and hospital research: Offer 1, integration.** RAG over their papers, protocols and datasets; data analysis tool for real figures; reports and decks. For unpublished or human-subjects data, **self-hosted model** (nothing leaves their infrastructure).
- **Small market-research firms: Offer 2, business workspace** with a custom survey-to-report tool co-designed with them.

## What LinesNcircles and TheBar do for them (✅ facts only)

- **Data handling tool:** attach CSV/Excel/JSON and TheBar runs real code for totals, breakdowns and tables. Then the document or deck uses those real numbers.
- **One findings set → report + slide deck + project web page, in parallel.**
- **Plain-language one-pagers** and summaries for knowledge mobilization.
- Export to DOCX (keeps headings, so they can keep editing in Word) and PPTX.
- **On-prem / air-gapped deployment and zero retention** for sensitive or unpublished data. This is the key message for institutes.

Don't claim: statistical validity, peer-review quality or citation accuracy. Position it as a drafting and formatting layer, with the researcher reviewing everything.

## Samples to show

In [samples/](samples/README.md). Suggested:
- [SAMPLE: survey-findings-report] A report built from a fake survey CSV, with real computed tables.
- [SAMPLE: conference-deck] A 10-slide findings deck.
- [SAMPLE: lay-summary] A one-page plain-language summary.

## Angles that work

1. **"From spreadsheet to funder report."** Use a named public project of theirs.
2. **Knowledge mobilization:** one paper → summary page + one-pager + slides.
3. **Market research:** client deliverables faster, using the survey export.

## Objections and answers

- *"REB / ethics won't allow uploading data."* → On-prem / air-gapped, so nothing leaves their infrastructure. Or use the tool on de-identified aggregates only.
- *"Will it make up numbers?"* → The data tool runs real calculations on the file, and the numbers come from code, not guesses. Still review everything.

## Email 1 skeleton

> Hi {first_name}, I read about {project/paper/centre}. Projects like that usually mean the same findings get rebuilt into a funder report, a deck and a public summary. TheBar takes the data file, runs the real numbers, and drafts all three at once for you to review. For unpublished data there's an on-premise option. Would it help to see it on a sample dataset shaped like yours?
