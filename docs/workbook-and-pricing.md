# Client workbooks, volume-based staffing and the pricing workbook

## 1. Ingestion (done in the app)

The Intake Portal accepts `.xlsx`, `.xlsm` and `.csv` alongside PDF and DOCX. Old `.xls` files are
rejected with a request to save as `.xlsx`. `server/extract.js` parses them and
`shared/workbook.js` reads them:

- **Every sheet becomes a labelled table** in the Triage message:
  `### Sheet: Pricing: 9 rows × 7 columns`, then a markdown table. The `Row` column is the Excel row
  number and the column letters are Excel columns. Large sheets are capped at 150 rows and 30 columns
  in the text.
- **A structured profile** is appended as a JSON block headed `## Client workbook profile (structured)`.
  It is also saved with the deal as `deal.workbook`:

| Field | What it holds |
| --- | --- |
| `sheets[]` | Each sheet's `kind` (pricing, volume, sla, transition, other), header row and columns |
| `service_lines[]` | Distinct service lines from the volume and pricing sheets |
| `volumes[]` | `{ service_line, item, metric, volume, period, annual_volume, unit, source }`. Monthly, weekly and daily figures are annualised |
| `pricing_template` | `{ file, sheet, header_row, columns, column_numbers, formula_columns, price_columns, label_column, lines[{ row, label, service_line, is_total, cells }] }` |
| `sla_template_columns[]`, `sla_template` | The client's SLA columns and rows |
| `transition_activities[]`, `transition_template` | The client's transition rows |
| `operating_hours` | E.g. "Operating hours: Monday-Friday, 7am - 7pm CST" |

Every field is optional. An RFP with no workbook has `client_workbook: null`.

The original workbook file is kept in the browser (IndexedDB) so the pricing response can be written
back into it.

## 2. What the app now sends

- **Strategy:** `client_workbook` (the profile).
- **Sign-Off:** `client_workbook`, plus `staffing_basis` set to `"client_volumes"` when volumes were
  found and `"estimate"` when they were not.
- **Storyboard and Delivery:** `pricing_policy`, a rule that dollar figures stay off slides because
  they belong in the pricing workbook. The Storyboard also gets `volume_sizing`, `client_sla_rows` and
  `client_transition_rows` inside `solution_package`. Line pricing is deliberately left out of the
  hand-off.

## 3. Orchestration changes needed (Qi Studio)

### Triage

No schema change is needed. The workbook tables and profile are in the message. Optionally, use the
profile's `volumes` and `service_lines` in scope and maturity scoring.

### Sign-Off: new output keys

Put these in `solution_package` (or `solution_package.extended`), and add them to the structured
output schema. Every key in `required` must also be in `properties`.

```json
"volume_sizing": [
  { "service_line": "Requisition to PO", "annual_volume": 63000, "volume_unit": "POs",
    "productivity_per_fte": 9000, "fte": 7.0, "basis": "client_volume",
    "source": "acme-pricing.xlsx / Baseline Volumes rows 2-3" }
],
"client_pricing_lines": [
  { "row": 4, "label": "Requisition-to-PO processing", "values": { "Unit Price (USD)": 4.10, "Comments": "..." } }
],
"client_sla_rows": [
  { "row": 2, "label": "PO cycle time", "values": { "Service Credit %": "2%", "Vendor Response": "Accept" } }
],
"client_transition_rows": [
  { "row": 2, "label": "Mobilization", "values": { "Start Week": 1, "End Week": 4, "Owner": "GEP", "Vendor Approach": "..." } }
]
```

Rules for the Sign-Off agents:

1. **Size from volumes.** When `client_workbook.volumes` exists:
   - FTE per service line = annual volume ÷ productivity per FTE.
   - The resource structure's delivery FTEs should equal the sum of `volume_sizing[].fte`.
   - Leadership, transition and coverage roles are added on top and named as such.
   - Give each productivity figure a source.
2. **Fall back to estimates.** When `staffing_basis` is `"estimate"`, set `basis: "estimate"` on each
   row. Add a clarification question asking for annual volumes per service line.
3. **Mirror the client's layout.** Answer only the columns the client left blank, using the client's
   exact column names as the keys in `values`. Key each row by `row`, the Excel row number from the
   profile. Never write to `formula_columns` or to rows where `is_total` is true.
4. **Respect operating hours.** Use `client_workbook.operating_hours` for coverage planning.

### Storyboard and Delivery

Follow `pricing_policy`. No dollar amounts on slides: use %, FTE, timelines and SLAs, and refer to
"the pricing workbook". The Delivery page flags any slide that still shows a $ amount.

## 4. The pricing workbook (done in the app)

**Download Pricing Workbook (.xlsx)** appears on Sign-Off and on Delivery.

- **When the client sent an .xlsx,** GEP's answers are written into that file, in the same cells.
  Formulas, fills and number formats are kept, and Excel recalculates totals on open.
- **Otherwise,** a workbook with Pricing, SLA and Transition sheets is built from the templates.
- **Both** get a **GEP Response Summary** sheet with:
  - approval status, marked DRAFT while approvals are pending;
  - commercials;
  - the ROI model;
  - the resource structure;
  - sizing by service line;
  - pricing assumptions.

## 5. Planned: knowledge library (Qi Studio side)

A knowledge library in Qi Studio that the Sign-Off agents read before sizing and pricing:

- **Productivity benchmarks** per service line and metric (units per FTE per year, by location).
  These replace the app's built-in defaults (`defaultProductivity` in `src/data/clientTemplates.js`),
  which are shown as "benchmark productivity" and are only a fallback.
- **GEP rate cards** by tier and location, so line prices and run-rates come from approved rates
  rather than web research.
- **Past SLA responses and service credits**, so `client_sla_rows` reuse approved positions.
- **Standard transition plans** by deal size, for `client_transition_rows`.
- **Win themes and proof points** by vertical, for Strategy and Storyboard.

When the library is live, have the Sign-Off agent cite each figure's library entry in `source` or
`productivity_source`. The page already shows the source line under each sizing row.
