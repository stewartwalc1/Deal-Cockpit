# StrategyScreen agent: input and output

## What the app sends

When **Accept & Generate Strategy Dossier** (or **Override & Proceed to Strategy**) is clicked, the
app sends the StrategyScreen orchestration one message: this JSON, as text.

```json
{
  "request": "Generate the strategy dossier for this opportunity from the reviewed triage below.",
  "deal_id": "deal-4810bdd2",
  "client_name": "Hormel Foods",
  "triage_decision": "BID",
  "deal_viability_score": 92,
  "executive_override_rationale": "(only present when a NO_BID was overridden)",
  "team_edited_fields": ["commercial_hints.estimated_value", "leadership_and_strategic_priorities.cio_priorities"],
  "team_intel": "Free text from the Team Intel box, or null",
  "triage": { "...the full triage output, including the team's edits...": "" }
}
```

`team_edited_fields` lists every triage field the team wrote or corrected. Tell the agents to treat
those fields, and `team_intel`, as ground truth over their own research.

## What the Strategy window reads

These are the keys the first real run returned (1 December 2026), and where each one appears.

| Key | Shape | Fills |
| --- | --- | --- |
| `delivery_model` | `{ classification, confidence, rationale, runner_up }` (a plain string also works) | Classified Delivery Model banner |
| `executive_summary` | string | Executive Summary card. Without it, the Triage summary is shown |
| `rain_framework` | `{ rapport, aspirations_afflictions, impact, future_reality, solution_approach, reasons_to_believe }`, each `{ title, body }` or a string | The six RAIN cards |
| `competitive_landscape` | `[{ name, threat_level, strengths[], counters[], landmine_questions[] }]` | Competitive Landscape battlecards. This is the editor's final list; `battlecards` (the draft) is used only if it is missing |
| `win_themes` | `[{ title, body, proof_point }]` | Core Win Themes |
| `discovery_questions` | string[] | Discovery Questions |
| `open_risks` | string[] | Open Risks |
| `gep_proof_points` | `{ case_studies[], analyst_recognition[], differentiators[], erp_integration_evidence }` | GEP Proof Points |
| `passed`, `issues` | boolean, string[] | "The strategy editor flagged N issues" notice when `passed` is false |

The page also accepts common alternative names (for example `competitor_battlecards`,
`aspirations_and_afflictions`, `description` for a theme's body), so renaming a key is less likely
to break a section. Implementation Considerations and Team Intel always come from Triage.

A section the run leaves out shows sample copy marked **Sample**, and the page lists the missing
keys at the top. **Download run data (JSON)** on the Strategy page shows exactly what came back.

If you add a structured output schema in Qi Studio, every key in a `required` list must also be in
`properties`, or Gemini rejects the schema. That was the cause of the earlier Strategic Advisory
crash.
