// The client's own templates on the Sign-Off page: staffing sized from their
// volumes, and their pricing lines, SLA columns and transition rows with
// GEP's answers filled in.
//
// The client's workbook (read at intake, see shared/workbook.js) gives the
// layout; the Sign-Off agent's answers fill it:
//
//   volume_sizing[]          { service_line, annual_volume, volume_unit,
//                              productivity_per_fte, fte, basis, source }
//   client_pricing_lines[]   { row, label, values: { <client column>: value } }
//   client_sla_rows[]        { row, label, values: { ... } }
//   client_transition_rows[] { row, label, values: { ... } }
//
// read from solution_package or solution_package.extended. `row` is the
// client's Excel row number from the workbook profile.

import { volumesByServiceLine } from '../../shared/workbook.js';

const objRows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v).replace(/[$,£€\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
const norm = (s) => str(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function answers(output, key) {
  const pkg = output?.solution_package ?? output ?? {};
  return objRows(pkg[key] ?? pkg.extended?.[key] ?? output?.[key]);
}

/**
 * Annual units one FTE handles, by what is being counted. Benchmarks only:
 * the agent's figure, or the team's edit, always wins.
 */
const PRODUCTIVITY = [
  [/invoice|ap\b|payable/, 15000],
  [/catalog|item/, 25000],
  [/ticket|helpdesk|help desk|query|queries|call|inquir/, 8000],
  [/vendor|supplier|onboard/, 2000],
  [/contract/, 400],
  [/sourcing|rfx|rfq|rfp|event|bid/, 80],
  [/po\b|purchase order|requisition|order|change/, 10000],
];
export function defaultProductivity(label) {
  const t = norm(label);
  return PRODUCTIVITY.find(([rx]) => rx.test(t))?.[1] ?? 10000;
}

const round1 = (n) => Math.round(n * 10) / 10;

/** Staffing per service line: the agent's sizing, else sized here from the client's volumes. */
function buildSizing(output, workbook) {
  const agent = answers(output, 'volume_sizing').map((r) => {
    const volume = num(r.annual_volume ?? r.volume);
    const productivity = num(r.productivity_per_fte ?? r.productivity);
    const fte = num(r.fte);
    return {
      serviceLine: str(r.service_line ?? r.tower),
      annualVolume: volume,
      unit: str(r.volume_unit ?? r.unit),
      productivity,
      fte: fte ?? (volume && productivity ? round1(volume / productivity) : null),
      basis: /estimate/i.test(str(r.basis)) ? 'estimate' : 'client_volumes',
      source: str(r.source ?? r.productivity_source),
      productivitySource: 'agent',
    };
  }).filter((r) => r.serviceLine);

  if (agent.length) {
    return { rows: agent, basis: agent.every((r) => r.basis === 'estimate') ? 'estimate' : 'client_volumes', from: 'live' };
  }

  const lines = volumesByServiceLine(workbook?.volumes ?? []);
  if (lines.length) {
    return {
      from: 'workbook',
      basis: 'client_volumes',
      rows: lines.map((l) => {
        const productivity = defaultProductivity(`${l.service_line} ${l.metrics.join(' ')}`);
        return {
          serviceLine: l.service_line,
          annualVolume: l.annual_volume,
          unit: '',
          productivity,
          fte: round1(l.annual_volume / productivity),
          basis: 'client_volumes',
          source: l.sources.join('; '),
          productivitySource: 'benchmark',
        };
      }),
    };
  }
  return { rows: [], basis: 'estimate', from: 'none' };
}

/**
 * Columns that are blank in every client row are the ones the client wants
 * the bidder to fill; the rest are the client's own and stay read-only.
 */
function responseColumns(columns, rows, formulaColumns = []) {
  return columns.filter((c) => !formulaColumns.includes(c) && rows.every((r) => str(r.cells?.[c]) === ''));
}

// A total column the app can work out itself: quantity x unit price.
const MONEY = /price|rate|cost|fee|charge|\$|usd|eur|gbp|amount|value|total|spend|budget/i;
const UNIT_PRICE = /unit|per\b|each|rate|\/\s*(unit|item|txn|transaction|hour|hr|fte|month|user)/i;
const TOTAL = /total|annual|annualized|yearly|extended|\bext\b|amount|line value|year|monthly|subtotal|overall|\bsum\b/i;
const NOT_UNIT = /total|extended|annual|subtotal|overall/i;
const QUANTITY =
  /volume|qty|quantity|units|count|#\s*of|no\.?\s*of|number of|transactions|hours|ftes?\b|headcount|users|seats|licen[cs]es|items|invoices|tickets|documents|\bpos\b|orders|requests|months|term/i;
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Total columns in a template, each with the quantity and unit-price columns
 * it multiplies. Works whether or not the client's cell holds a formula.
 * A team-chosen setup (template.calcOverride) wins over detection.
 * @returns {{ col, qty, unit }[]}
 */
export function calcColumns(template) {
  const cols = template?.columns ?? [];
  if (Array.isArray(template?.calcOverride)) {
    return template.calcOverride.filter((d) => cols.includes(d.col) && cols.includes(d.qty) && cols.includes(d.unit));
  }
  const money = cols.filter((c) => MONEY.test(c));
  const plain = money.filter((c) => !TOTAL.test(c));
  const unit = money.find((c) => UNIT_PRICE.test(c) && !NOT_UNIT.test(c)) ?? (plain.length === 1 ? plain[0] : null);
  const qtyHint = template?.quantityColumn;
  const qty = qtyHint && cols.includes(qtyHint) ? qtyHint : cols.find((c) => QUANTITY.test(c) && !MONEY.test(c));
  if (!unit || !qty) return [];
  // Only columns GEP fills (or the client calculates) are worked out: a total
  // the client typed in themselves is their data and is never overwritten.
  const ours = new Set([...(template.responseColumns ?? cols), ...(template.formulaColumns ?? [])]);
  return money
    .filter((c) => c !== unit && c !== qty && TOTAL.test(c) && ours.has(c))
    .map((col) => ({ col, qty, unit }));
}

/** Fill calculated totals: each line's quantity x unit price, and total rows' sums. */
export function recalc(template) {
  const defs = calcColumns(template);
  if (!template || !defs.length) return template;
  const rows = template.rows.map((r) => {
    if (r.isTotal) return r;
    const cells = { ...r.cells };
    for (const { col, qty, unit } of defs) {
      const q = num(cells[qty]);
      const u = num(cells[unit]);
      cells[col] = q !== null && u !== null ? round2(q * u) : null;
    }
    return { ...r, cells };
  });
  // Total rows sum the line rows above them (back to the previous total row).
  let start = 0;
  const out = rows.map((r, i) => {
    if (!r.isTotal) return r;
    const lines = rows.slice(start, i).filter((x) => !x.isTotal);
    start = i + 1;
    const cells = { ...r.cells };
    for (const { col } of defs) {
      const vals = lines.map((x) => num(x.cells[col])).filter((v) => v !== null);
      cells[col] = vals.length ? round2(vals.reduce((a, b) => a + b, 0)) : null;
    }
    return { ...r, cells };
  });
  return { ...template, rows: out, calculated: defs };
}

/** Match the agent's answer to a client row: by Excel row, then by label. */
function answerFor(rows, list, labelKey) {
  const byRow = new Map(list.filter((a) => a.row !== undefined).map((a) => [Number(a.row), a]));
  return (r) => byRow.get(r.row) ?? list.find((a) => norm(a.label ?? a.line ?? a[labelKey]) === norm(r.label));
}

function mirror(template, list) {
  if (!template && !list.length) return null;
  if (!template) {
    // No client template: show the agent's rows as they came.
    const columns = [...new Set(list.flatMap((a) => Object.keys(a.values ?? {})))];
    return {
      file: null,
      sheet: null,
      columns: ['Item', ...columns],
      responseColumns: columns,
      rows: list.map((a, i) => ({ row: a.row ?? null, key: `a${i}`, label: str(a.label ?? a.line), cells: { Item: str(a.label ?? a.line), ...(a.values ?? {}) } })),
      columnNumbers: {},
      fromClient: false,
    };
  }
  const find = answerFor(template.rows ?? template.lines, list);
  const source = template.rows ?? template.lines ?? [];
  const respond = responseColumns(template.columns, source, template.formula_columns);
  return {
    file: template.file,
    sheet: template.sheet,
    columns: template.columns,
    responseColumns: respond,
    priceColumns: template.price_columns ?? [],
    formulaColumns: template.formula_columns ?? [],
    columnNumbers: template.column_numbers ?? {},
    headerRow: template.header_row ?? null,
    quantityColumn: template.quantity_column ?? null,
    fromClient: true,
    rows: source.map((r) => {
      const a = find(r);
      const cells = { ...r.cells };
      for (const c of respond) {
        const v = a?.values?.[c];
        if (v !== undefined && v !== null && v !== '') cells[c] = v;
      }
      return { row: r.row, key: `r${r.row}`, label: r.label, serviceLine: r.service_line ?? null, isTotal: Boolean(r.is_total), answered: Boolean(a), cells };
    }),
  };
}

/**
 * The client-template sections of the Sign-Off page.
 *
 * @param {object|null} output    the Sign-Off agent's output
 * @param {object|null} workbook  the workbook profile saved at intake
 */
export function buildClientTemplates(output, workbook) {
  const pricing = recalc(mirror(workbook?.pricing_template ?? null, answers(output, 'client_pricing_lines')));
  const sla = recalc(mirror(workbook?.sla_template ?? null, answers(output, 'client_sla_rows')));
  const transition = recalc(mirror(workbook?.transition_template ?? null, answers(output, 'client_transition_rows')));
  const sizing = buildSizing(output, workbook);
  const status = (t, key) => (!t ? 'none' : answers(output, key).length ? 'live' : 'template');
  return {
    hasWorkbook: Boolean(workbook),
    sourceFiles: workbook?.source_files ?? [],
    operatingHours: workbook?.operating_hours ?? null,
    sizing,
    pricing,
    sla,
    transition,
    sources: {
      sizing: sizing.from === 'live' ? 'live' : sizing.from === 'workbook' ? 'workbook' : 'none',
      pricing: status(pricing, 'client_pricing_lines'),
      sla: status(sla, 'client_sla_rows'),
      transition: status(transition, 'client_transition_rows'),
    },
  };
}

export const sizedTotal = (sizing) =>
  sizing?.rows?.length ? round1(sizing.rows.reduce((n, r) => n + (Number(r.fte) || 0), 0)) : null;

/** Recalculate one sizing row after the team edits its volume or productivity. */
export function resize(row, field, value) {
  const next = { ...row, [field]: num(value) ?? (field === 'fte' ? null : row[field]) };
  if (field !== 'fte' && next.annualVolume && next.productivity) next.fte = round1(next.annualVolume / next.productivity);
  if (field === 'productivity') next.productivitySource = 'team';
  return next;
}

/** The templates in the agent's own key names, for the next stage's hand-off. */
export function templatesForHandoff(t) {
  if (!t) return {};
  const rowsOut = (m) =>
    m?.rows?.map((r) => ({
      row: r.row,
      label: r.label,
      // A row the team added has no client cells: every column is GEP's answer.
      values: Object.fromEntries((r.added ? m.columns : m.responseColumns).map((c) => [c, r.cells[c] ?? null])),
      ...(r.added ? { added_by_team: true } : {}),
    })) ?? [];
  return {
    volume_sizing: t.sizing.rows.map((r) => ({
      service_line: r.serviceLine,
      annual_volume: r.annualVolume,
      volume_unit: r.unit || null,
      productivity_per_fte: r.productivity,
      fte: r.fte,
      basis: r.basis,
      source: r.source || null,
    })),
    staffing_basis: t.sizing.basis,
    ...(t.pricing ? { client_pricing_lines: rowsOut(t.pricing) } : {}),
    ...(t.sla ? { client_sla_rows: rowsOut(t.sla) } : {}),
    ...(t.transition ? { client_transition_rows: rowsOut(t.transition) } : {}),
  };
}
