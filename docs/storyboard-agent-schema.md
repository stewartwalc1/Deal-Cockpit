# StoryboardScreen agent: input and output

## What the app sends

On the Sign-Off page, **Approve & Proceed to Storyboarding** sends the StoryboardScreen
orchestration one message: this JSON, as text. It asks first if any approval is still pending,
and refuses if one was rejected.

```json
{
  "request": "Build the proposal storyboard (deck title, golden thread, and sectioned slides with core message, visual and data points) for this opportunity from the approved solution below.",
  "deal_id": "deal-89db7c4a",
  "client_name": "Hormel Foods Corporation",
  "triage_decision": "BID",
  "deal_viability_score": 85,
  "signoff_team_edited_sections": ["commercials"],
  "approved_solution": {
    "delivery_model": "Managed Services",
    "solution_summary": "...",
    "staffing": [{ "tier": "Offshore", "location": "India", "fte": "47", "roles": "..." }],
    "total_fte": 49.6,
    "milestones": [{ "days": "Day 1-30", "label": "Mobilization & Planning" }],
    "commercials": [{ "label": "GEP Target Run-rate Cost", "value": "$1.16M", "note": "" }],
    "assumptions": [],
    "client_dependencies": [],
    "approvals": [{ "role": "Finance Department Approval", "status": "approved", "approved_by": "...", "decided_at": "..." }],
    "readiness": {}, "sla_kpis": [], "governance": [], "risk_register": []
  },
  "storyboard_brief": { "approved_facts": [], "must_include_slides": [], "messaging_guardrails": [] },
  "slide_data_pack": null,
  "strategy": { "delivery_model": {}, "executive_summary": "...", "rain_framework": {}, "competitive_landscape": [], "win_themes": [], "discovery_questions": [], "open_risks": [], "gep_proof_points": {} },
  "team_intel": null,
  "triage": { "...the reviewed triage...": "" }
}
```

- `solution_package` is the Sign-Off agent's own output shape with the team's edits and recorded
  approvals written back in. `approved_solution` is the same content, flattened.
- `approved_solution` is the Sign-Off window **as the team left it**. Where the team edited a
  section, it is listed in `signoff_team_edited_sections`, and it overrides the matching
  `storyboard_brief.approved_facts`, because those were written before the edits.
- Sections that still show sample figures on the Sign-Off page are left out.
- `strategy` is the Strategy window as the team left it, in the Strategy agent's key names.

## What the Storyboard window reads

From the first real run (Hormel, 1 December 2026), the agent returns a board-shaped
**`storyboard`** object, and the page uses it as-is:

| Key | Fills |
| --- | --- |
| `storyboard.deck_title`, `storyboard.golden_thread` | Deck title and golden thread (editable) |
| `storyboard.columns[]` `{ id, title, purpose, cardIds[] }` | The board's sections, in order, with the purpose under each title |
| `storyboard.cards{}` keyed by id: `{ title, description, visual, key_points[], visual_spec, speaker_notes, rain_stage, win_theme, rfp_requirements[], evidence[], data_points[], data_source }` | The slide cards. The card shows the visual, RAIN stage and data point count; the editor shows key points, visual brief, evidence, requirements and speaker notes |
| `storyboard.requirement_trace[]` `{ req_id, requirement, coverage, card_ids[] }` | RFP requirement coverage table |
| `storyboard.quality.remaining_issues[]` (or top-level `issues`) | "The storyboard editor flagged N issues" panel |
| `evidence_gaps[]` | Evidence still needed |
| `storyboard.inputs_status` | A red warning when an input (for example `signoff`) is reported as missing |

A flat `slides[]` or `sections[{ title, slides[] }]` shape is still accepted as a fallback.

Before a storyboard has been generated, the board drafts itself from
`storyboard_brief.must_include_slides` (marked "Required by Sign-Off"). The brief's guardrails and
approved facts show above the board. **Download run data (JSON)** shows exactly what came back.

If you add a structured output schema in Qi Studio, every key in a `required` list must also be in
`properties`, or Gemini rejects the schema.
