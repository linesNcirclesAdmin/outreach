# Writing TheBar prompts for outreach samples

Each company gets three samples made by TheBar in **their** brand: a **website**, a **document** and a **presentation**. The grid image in the email is built from them. The samples are the proof, so each prompt is a full creative brief, never one line.

Files per company in `companies/assets/<slug>/`:
- `brand.json`, `logo_onsite.png`, `homepage.jpg`, `fullpage.jpg`: made by `tools/brandkit.mjs`. **Look at the screenshots before writing prompts.** The numbers alone miss the feel.
- `prompts.json`: written by Claude from this guide.
- `thebar/<kind>/`: TheBar's output, made by `tools/thebar_generate.mjs`.
- `grid.jpg`: the email image, made by `tools/grid.mjs`.

## prompts.json shape

```json
{
  "company": "Digital Clicks Marketing",
  "project": "digital_clicks_samples",
  "model": "Cocktail",
  "tools": [
    { "kind": "website",      "tool": "website_builder",         "prompt": "..." },
    { "kind": "document",     "tool": "document_writer_tool",    "prompt": "..." },
    { "kind": "presentation", "tool": "presentation_maker_tool", "prompt": "..." }
  ]
}
```

## Choosing the three deliverables

Pick what **this company** produces again and again for **its** clients. The company file's "Their document-heavy work" line names it. The samples should look like something their team could have sent last week.

| Sector | Website | Document | Presentation |
|---|---|---|---|
| Marketing agency | Client results page or campaign landing page | Weekly or monthly client performance report | Monthly or quarterly review deck |
| Consulting | Program or offer page | Strategic plan or assessment report | Workshop or board deck |
| Print shop | The shop's product or order page | Rack card, flyer and business card set (print-ready) | Customer proof deck / catalogue |
| Finance | Client portal-style summary page | Quarterly financial summary | Board KPI deck |
| Education | Interactive lesson page | Worksheet | Lesson slides |
| Government | Public information page | Council report / briefing note | Council presentation |

## Every prompt has these sections, in this order

1. **Role and goal:** one line. "You are the in-house designer at {Company}. Make {deliverable} that {Company} would send to its client."
2. **Brand system (exact values):**
   - Colours as hex with roles: page background, surface/cards, ink (headings), body text, accent (buttons, highlights), a secondary accent, borders.
   - Fonts: the real font names from `brand.json`. If they're licensed or self-hosted, name the **closest Google Font** to load (`<link>` from fonts.googleapis.com) and say why it's the match.
   - Shapes: button radius, card radius, shadows, texture (e.g. subtle grain), spacing feel (airy / dense).
   - Voice: 3–5 of their own phrases from `brand.json` copy, to echo (not copy whole).
3. **Logo rule (copy exactly):** `Use the company logo with exactly <img src="logo.png" alt="{Company} logo" style="height:{N}px;width:auto">. The file sits next to the page. Never redraw, recolour, re-type or replace the logo with text or an icon.`
4. **Content, fully specified:** every section in order, with headings, real-looking numbers, table columns and rows, chart types and their data. **Fictional client data only**, with a fictional client name. Never use their real clients' names, results or logos.
5. **Layout and format:** page size or slide count and size, grid, what goes above the fold. Documents: Letter size, print-ready, 1–2 pages. Decks: 16:9, 5–7 slides, one idea per slide.
6. **Quality bar:** "Production quality. No lorem ipsum, no placeholder boxes, no stock-photo URLs. Charts in inline SVG or Chart.js from a CDN with real data. Everything readable when shrunk to a thumbnail: large headings, high contrast."
7. **Sample label:** a small, unobtrusive line: "Sample prepared with fictional data".

## Rules

- **Don't impersonate:** the samples are private pitch material shown only to that company. Never publish them (no Publish button, no public link) and never send them to anyone else.
- **Don't use real client data or real client names** from their site. Make up a plausible client in their main industry (e.g. a fictional car dealership for an agency that serves dealerships).
- Keep it believable: numbers that add up, dates in the current month, units that match the industry.
- One brief per deliverable. Don't ask one tool for several deliverables.
- After generating, **look at every output and at the grid before using it.** Re-run a tool with a sharper prompt if anything looks off: wrong colours, a broken logo, empty charts or overflowing text.
