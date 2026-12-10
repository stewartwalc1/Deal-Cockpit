# Sign-Off commercial levers

The **Commercial Levers** panel on the Sign-Off page lets the team refine the agent's quote. Every
control starts at the agent's own figure. Moving one recalculates Section A (staffing), Section B
(timeline) and Section C (commercials). **Reset to agent quote** restores the original numbers.

| Lever | Effect |
| --- | --- |
| Shore mix (onshore / nearshore / offshore %) | Splits delivery FTE. The other two shores rebalance to keep the total at 100% |
| Sizing basis | Either the agent's FTE baseline or the client's volumes (the A2 sizing card), when the RFP had a workbook |
| Automation / productivity gain % | Reduces delivery FTE. Leaders are not automated |
| Coverage uplift % | Extra shifts, extended hours, holiday and attrition cover |
| Span of control | Delivery FTE per team lead. Each active site keeps at least one lead |
| Loaded cost per FTE by shore | Comes from the run's `roi_model.rate_card`, otherwise the editable defaults ($84K / $48K / $21K), otherwise an uploaded rate card |
| Rate adjustment % | -30% to +30% on the all-in rates (GEP rate cards already include overhead) |
| Position in rate card range | Only when the uploaded card has Min/Max (Low/High) columns: 0% = low end, 100% = high end, starts at the midpoint |
| Client's current run-rate | The baseline the savings are measured against |
| Transition length (months) | Stretches the Section B timeframes and scales the transition cost |

The calculations follow the agent's own `roi_model.method`:

- **Steady-state FTE** = delivery FTE × (1 − automation) × (1 + coverage) + leadership
- **GEP run-rate** = Σ(FTE × all-in cost by shore) × (1 + rate adjustment) + technology
- There is no separate overhead. The agent's overhead % is folded into its starting rates, so the defaults still reproduce its quote exactly. Lever settings saved before this change are converted the same way.
- **18-month takeout** = monthly savings × (18 − transition months) − transition cost

With the levers untouched, these reproduce the agent's quote exactly. For d07c5366 that is
44.7 FTE, $1,333,935 run-rate, 24.4% savings, $237,904 takeout and 11.4 months payback.

**What happens when the numbers change:**

- **Approvals:** any approval recorded before a lever change goes back to pending.
- **Approver briefs:** a note says the briefs were written for the agent's original quote.
- **Storyboard:** receives `roi_model` with the adjusted figures (`adjusted_by_team: true`,
  `fte_by_shore`, `shore_mix_pct`, plus the rate card and its sources), together with `lever_settings`
  and `team_levers`. Staffing, milestones and commercials are flagged as team-edited sections.
- **Pricing workbook:** uses the adjusted figures.

## Rate card upload

**Upload rate card** accepts .xlsx, .xlsm or .csv files.

- **Required columns:** one that names the shore, tier or location, and one with the rate or cost.
- **Optional:** a role column. Role-level cards are averaged per shore.
- **Units:** hourly rates are converted at 1,880 hours a year, daily at 235 days, monthly at ×12.
- **Unmatched rows:** rows that can't be placed on a shore (such as totals) are skipped and counted.

The rates are applied to the levers straight away. **Re-run Sign-Off with this rate card** sends the
rate card and the current lever settings to the Sign-Off agent and rebuilds the package.

## Orchestration changes (SignOffScreen)

1. **Keep these in the output.** The levers rely on them:
   - `roi_model.rate_card[]` (tier, location, `loaded_annual_cost_per_fte`, source)
   - `roi_model.productivity_pct_applied`, `gep_overhead_pct` (now null), `rates_all_in`, `rate_adjustment_pct`, `rate_range_position_pct`, `technology_annual_cost`
   - `roi_model.current_run_rate_annual`, `one_time_transition_cost`, `transition_months`
   - `role_detail[].role_type` (Leadership or Delivery) on each staffing tier

   Without `role_type`, every FTE is treated as delivery and the span-of-control lever is hidden.
2. **Read the new optional inputs:**
   - `rate_card`: `{ file_name, loaded_annual_cost_per_fte_by_shore, rows[] }`. When present, use these
     costs instead of researched rates and cite the file in `rate_card[].source`.
   - `team_levers`: the team's shore mix, automation %, coverage %, span of control, all-in rates, rate adjustment % and range position,
     current run-rate and transition months from the previous package. Start from them, and explain
     any change in `fte_bridge`.
3. **Knowledge library (planned):** default rate cards by shore and location, productivity benchmarks
   and standard spans of control. These replace the app's editable defaults on the first run.
