# SignOffScreen agent: input and output

## What the app sends

On the Strategy page, **Proceed to Solution Sign-Off** sends the SignOffScreen orchestration one
message: this JSON, as text. `strategy` is the Strategy window **as the team left it**, edits
included, and in the Strategy agent's own key names. Sections still showing sample copy are left
out.

```json
{
  "request": "Build the solution sign-off package (resource structure, implementation plan and commercials) for this opportunity from the reviewed strategy below.",
  "deal_id": "deal-20a99b72",
  "client_name": "Hormel Foods Corporation",
  "triage_decision": "BID",
  "deal_viability_score": 92,
  "team_edited_sections": ["win_themes", "delivery_model"],
  "team_intel": "Free text from the Triage page's Team Intel box, or null",
  "strategy": {
    "delivery_model": { "classification": "Managed Services", "confidence": "High", "rationale": "...", "runner_up": "Hybrid", "overridden_by_team": false },
    "executive_summary": "...",
    "rain_framework": { "rapport": { "title": "...", "body": "..." } },
    "competitive_landscape": [{ "name": "...", "threat_level": "...", "strengths": [], "counters": [], "landmine_questions": [] }],
    "win_themes": [{ "title": "...", "body": "...", "proof_point": "..." }],
    "discovery_questions": [],
    "open_risks": [],
    "gep_proof_points": {}
  },
  "triage": { "...the full reviewed triage, including scope_and_requirements, commercial_hints and stated_timeline...": "" }
}
```

`team_edited_sections` lists the Strategy sections the team changed, plus `delivery_model` when the
team overrode it. Tell the agents to treat those sections as decided.

## What the Sign-Off window reads

These are the keys from the first real run (PCI Pharma Services, 1 December 2026). The page reads
**`solution_package`**, the agent's final, revised UI package, and falls back to the matching
top-level keys if it is missing.

| Key | Fills |
| --- | --- |
| `solution_package.delivery_model` | Delivery Model banner (shown in the agent's own wording) |
| `solution_package.staffing[]` `{ tier, location, fte, roles, role_detail[] }` | Section A: resource pyramid, FTE total and a role breakdown per tier |
| `solution_package.milestones[]` `{ days, label, key_activities[], exit_criteria[], client_dependencies[] }` | Section B: timeline with expandable milestone detail |
| `solution_package.commercials[]` `{ label, value, note }` | Section C: commercial figures |
| `solution_package.approvals[]` `{ role, brief }` | Approval cards with an expandable approver brief (focus areas, key numbers, concerns, questions) |
| `extended.executive_summary` | Solution Summary |
| `extended.readiness` `{ recommendation, rationale, conditions[], blocking_issues[], warnings[] }` | Approval Readiness card |
| `extended.roi_model` | "How these numbers were worked out" under the commercials. A note appears when the current run-rate basis is *Estimated* |
| `extended.pricing` `{ model, rationale, assumptions[] }` | Pricing Recommendation |
| `extended.resource_detail`, `extended.transition_detail` | Staffing & Transition Approach |
| `extended.service_towers`, `coverage_requirements`, `current_state_baseline` | Solution Scope |
| `extended.sla_kpis[]`, `extended.governance[]` | SLAs & KPIs and Governance tables |
| `extended.risk_register[]` | Risk Register table |
| `extended.assumptions`, `client_dependencies`, `clarification_questions` | Editable lists |
| `extended.compliance_matrix[]` | RFP Compliance Matrix |
| `extended.benchmark_sources.rates[]` | Benchmark Sources |

Not shown on this page:
- **`extended.slide_data_pack`** and **`storyboard_alignment.missing_slides`** are kept on the deal
  for the Storyboard step, which now comes after Sign-Off.
- **Top-level `passed` / `issues`** are not used. In the first run they described the draft
  ($960K run-rate, 8 FTEs), not the revised package ($488K, 4.7 FTEs), so they were stale. The page
  uses `extended.readiness` instead.

**Approvals are recorded by the team on the page, never by the agent.** Every approval starts as
Pending.

A core section the run leaves out shows sample figures marked **Sample**, and the page lists the
missing keys at the top. **Download run data (JSON)** shows exactly what came back.

If you add a structured output schema in Qi Studio, every key in a `required` list must also be in
`properties`, or Gemini rejects the schema.
