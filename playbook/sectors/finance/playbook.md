# Sector: Finance companies

Accounting and bookkeeping firms, wealth management and financial planning practices, credit unions, lenders, insurance brokers, and in-house finance teams at mid-size companies.

## Who to write to

| Role | Cares about | Lead with |
|---|---|---|
| Managing partner (accounting firm) | Busy season, staff hours on client packages | Client reports and year-end summaries from the ledger export |
| Financial planner / advisor (practice owner) | Client review meetings, looking professional | Review decks built from the portfolio export |
| CFO / controller / FP&A lead | Month-end and quarterly reporting, board decks | Quarterly summaries and board decks from data dumps |
| Compliance / IT at credit unions and insurers | Data never leaving their control | On-prem, air-gapped, zero retention, audit trails |

## Their pains

- Month-end, quarter-end and year-end means rebuilding the same reports and decks from new exports.
- Client-facing packages (financial statements commentary, review meetings, tax-season summaries).
- **Strict data rules:** client financial data can't go into consumer AI. Regulators include OSFI, FSRA and provincial securities commissions.
- Staff shortages in accounting.

## Our offer for this sector (see 01_linesncircles.md → "What linesNcircles Inc. sells")

- **Credit unions, insurers, lenders, finance departments: Offer 1, integration.** Data analysis tool on their exports, RAG over policies and past reports, report and deck generation. Lead with the deployment choice: **self-hosted application or self-hosted model**, so client data stays on their servers.
- **Small accounting and advisory practices: Offer 2, business workspace**, a separate instance for them, with a co-designed tool for their recurring client package (e.g. year-end summary).
- No certifications yet: say "we customize the outputs and deployment to your compliance requirements", never "compliant" or "certified".

## What LinesNcircles and TheBar do for them (✅ facts only)

- **Data handling tool:** attach the CSV/Excel export (trial balance, GL, portfolio holdings), and TheBar computes real totals, variances and tables with code.
- **Quarterly report + board deck from one data file, in parallel.** The website says "Automate quarterly earnings reports and internal financial summaries directly from data dumps."
- Exports to editable PPTX and DOCX.
- **Enterprise security:** zero data retention, on-premise / air-gapped deployment, access controls and audit trails, BYOM.

Don't claim: accuracy guarantees, audit-ready output, any certification (SOC 2, ISO etc.: we have none yet), or anything that sounds like financial advice. Every output is a draft for a professional's review.

## Samples to show

In [samples/](samples/README.md). Suggested:
- [SAMPLE: quarterly-summary] A quarterly financial summary from a fake trial balance CSV, with real computed variances.
- [SAMPLE: board-deck-kpis] A 6–8 slide KPI board deck.
- [SAMPLE: client-review-deck] An advisor client review deck (fake portfolio).

Attachments: finance mail filters are strict. **Links only**, even in email 2, until they reply.

## Angles that work

1. **Month-end time:** "the two days after month-end".
2. **Security first** for credit unions and insurers: lead with on-prem and zero retention, then the reports.
3. **Busy season** for accounting firms (January to April): client summaries.

## Objections and answers

- *"We can't put client data in AI."* → On-prem / air-gapped, so it never leaves your servers. Or start with anonymized data.
- *"We use Excel and Power BI."* → TheBar starts from those exports and writes the narrative and deck around them.
- *"Accuracy?"* → The numbers are calculated by code from your file, not generated text. Your team still reviews.

## Email 1 skeleton

> Hi {first_name}, {specific: their niche, client type or a recent announcement}. After each month-end someone turns the export into the same summary and deck again. TheBar takes the spreadsheet, calculates the real figures with code, and drafts the report and the board deck at the same time, for your team to review. It can run fully on-premise, so client data stays on your servers. Worth a 15-minute look with fake data?
