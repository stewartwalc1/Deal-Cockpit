# DeliveryScreen agent: input and output

## What the app sends

On the Storyboard page, **Lock Storyboard & Generate Slide Deck** sends the DeliveryScreen
orchestration one message: this JSON, as text. Each upstream stage is sent **in the shape its own
agent produced**, with the team's edits written back in, so the agents read what they already know.

```json
{
  "request": "Produce the client-ready executive deck and the internal response blueprint for this opportunity from the locked storyboard and approved solution below.",
  "deal_id": "deal-1658125b",
  "client_name": "Hormel Foods Corporation",
  "triage_decision": "BID",
  "deal_viability_score": 95,
  "storyboard_edited_by_team": false,
  "storyboard": {
    "deck_title": "...", "golden_thread": "...",
    "columns": [{ "id": "col-1", "title": "...", "purpose": "...", "cardIds": ["c-1", "c-2"] }],
    "cards": { "c-1": { "id": "c-1", "section_id": "col-1", "title": "...", "description": "...", "visual": "...", "visual_spec": "...", "key_points": [], "speaker_notes": "...", "rain_stage": "...", "win_theme": "...", "rfp_requirements": [], "evidence": [], "data_points": [], "data_source": "..." } },
    "slide_order": ["c-1", "c-2"], "slide_count": 14,
    "requirement_trace": [], "slide_data_pack": [], "approved_facts": [], "messaging_guardrails": []
  },
  "slides": [{ "order": 1, "section": "...", "...same card fields...": "" }],
  "solution_package": { "...Sign-Off solution_package with team edits and approvals...": "" },
  "storyboard_brief": { "approved_facts": [], "must_include_slides": [], "messaging_guardrails": [] },
  "strategy": { "...reviewed strategy...": "" },
  "team_intel": null,
  "triage": { "...reviewed triage...": "" }
}
```

- `storyboard` is the board **as the team locked it**: their order, sections and card edits.
  `slides` is the same board flattened in deck order.
- `solution_package` carries the approved figures. Numbers in the deck should come from it, and
  `storyboard_brief.messaging_guardrails` applies.

## What the Deliverables window reads

The agent returns everything under `delivery_package` (seen on deal-d07c5366). The page reads:

| Key | Fills |
| --- | --- |
| `deck.meta.deck_title`, `deck_subtitle`, `tagline` | The page header and the .pptx title slide |
| `deck.theme_palette` | Slide colours, by each slide's `theme` name |
| `deck.slides[]` `{ card_id, section, title, subtitle, layout, theme, theme_colors, key_points, callout, visual, speaker_notes, sources, win_theme, generation, quality_issues }` | The carousel and the .pptx. Title, message, key points and notes are editable |
| `deck.slides[].visual` `{ type, caption, <type_in_snake_case>: { ...data } }` | The slide visual, drawn natively when data is present (below); otherwise a labelled placeholder with the caption |
| `blueprint[]` `{ number, title, body, table: { headers, rows }, visual, writer_guidance, sme_owner_role, evidence_to_collect, rfp_requirements }` | The blueprint (body editable) and the .docx |
| `extended.cover_letter` | Cover letter, editable, with Copy |
| `extended.response_plan` `{ submission_due, workstreams[], review_cycle[] }` | Response plan table and Pink/Red/Gold reviews |
| `extended.open_items[]` | Open items before submission |
| `files[]` `{ name, url }` or `{ name, content_base64, mime_type }` | If present, used instead of the files the page builds |

Visual data the page and the .pptx draw (looked for under `visual.<kind>`, then on `visual` itself):

| `visual.type` | Data |
| --- | --- |
| Bar Chart | `categories[]`, `series[{ name, values[] }]`, `unit` (native PowerPoint chart) |
| Table | `headers[]`, `rows[][]` |
| Timeline / Process Flow | `phases[]` or `steps[]` `{ label, days, text }` |
| Org Chart | `nodes[{ id, label, detail, parent_id }]`, one root with `parent_id: ""` |
| Icon Grid | `items[{ label, text, icon }]` |
| Quote Callout | `quote`, `attribution` |
| Big Number | `value`, `label` (or the slide's `callout`) |

A slide with `generation` containing "fallback" was rebuilt from its storyboard card. When every slide is a
fallback, the page says the slide builders did not run.

**Download Executive Deck (.pptx)** and **Download Full Blueprint (.docx)** are built in the browser
(pptxgenjs, docx) from the page, so team edits are included. The .pptx has a title slide, one slide per
deck slide, and speaker notes. The .docx has the cover letter, blueprint with writer guidance, response plan,
open items and the deck outline with notes.

If you add a structured output schema in Qi Studio, every key in a `required` list must also be in
`properties`, or Gemini rejects the schema.
