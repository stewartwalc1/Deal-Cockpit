// Read RFP workbooks (Excel or CSV) into labelled tables and a structured
// profile: volumes, service lines, the client's pricing lines, SLA template
// columns, transition rows and operating hours.
//
// Library-free on purpose: the server parses files into a plain grid
// ({ file, sheets: [{ name, rows }] }) and everything here works on that, so
// the browser can use the same rules when it fills the client's template.
//
// Cell coordinates are kept 1-based (row/col as Excel numbers them), so a
// value can be written back into the client's own file at the same place.

const MAX_TABLE_ROWS = 150;
const MAX_TABLE_COLS = 30;
const MAX_LINES = 400;

const str = (v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const toNum = (v) => {
  if (isNum(v)) return v;
  const s = str(v).replace(/[$,£€\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

// --- CSV -------------------------------------------------------------------

/** RFC 4180-ish CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = String(text ?? '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((v) => (toNum(v) ?? (v.trim() === '' ? null : v.trim()))));
}

// --- Tables ----------------------------------------------------------------

function trimGrid(rows) {
  const kept = rows.map((r) => (Array.isArray(r) ? r : []));
  let last = kept.length;
  while (last > 0 && kept[last - 1].every((v) => str(v) === '')) last--;
  const width = Math.max(0, ...kept.slice(0, last).map((r) => {
    let w = r.length;
    while (w > 0 && str(r[w - 1]) === '') w--;
    return w;
  }));
  return { rows: kept.slice(0, last), width };
}

const fmtCell = (v) => (isNum(v) ? String(Math.round(v * 10000) / 10000) : str(v)).replace(/\|/g, '/');

/** One sheet as a labelled markdown table, with Excel row numbers. */
export function sheetToTable(sheet, fileName) {
  const { rows, width } = trimGrid(sheet.rows);
  const label = `### Sheet: ${sheet.name}${fileName ? ` (${fileName})` : ''}`;
  if (!rows.length || !width) return `${label}\n\n(empty)`;
  const cols = Math.min(width, MAX_TABLE_COLS);
  const header = `| Row | ${Array.from({ length: cols }, (_, i) => colLetter(i + 1)).join(' | ')} |`;
  const sep = `|---|${Array.from({ length: cols }, () => '---').join('|')}|`;
  const body = [];
  rows.forEach((r, i) => {
    if (body.length >= MAX_TABLE_ROWS) return;
    if (r.every((v) => str(v) === '')) return;
    body.push(`| ${i + 1} | ${Array.from({ length: cols }, (_, c) => fmtCell(r[c])).join(' | ')} |`);
  });
  const notes = [];
  const filled = rows.filter((r) => r.some((v) => str(v) !== '')).length;
  if (filled > MAX_TABLE_ROWS) notes.push(`showing first ${MAX_TABLE_ROWS} of ${filled} rows`);
  if (width > MAX_TABLE_COLS) notes.push(`showing first ${MAX_TABLE_COLS} of ${width} columns`);
  return `${label}: ${filled} rows × ${width} columns${notes.length ? ` (${notes.join('; ')})` : ''}\n\n${header}\n${sep}\n${body.join('\n')}`;
}

export function colLetter(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** A whole workbook as labelled tables, one per sheet. */
export function workbookToText(book) {
  return book.sheets.map((s) => sheetToTable(s, null)).join('\n\n');
}

// --- Profile ---------------------------------------------------------------

const KINDS = {
  pricing: {
    name: /pric|rate ?card|commercial|cost|fee|quote|bid ?sheet|financial/i,
    header: /price|rate|cost|fee|amount|total|\$|usd|charge/i,
  },
  volume: {
    name: /volume|baseline|transaction|workload|metrics?|statistic|demand/i,
    header: /volume|count|qty|quantity|annual|monthly|per (month|year|week)|# of|number of|transactions/i,
  },
  sla: {
    name: /\bsla|kpi|service level|performance/i,
    header: /\bsla|kpi|target|service level|measure|threshold|credit|metric/i,
  },
  transition: {
    name: /transition|onboard|migration|implementation|cutover|ramp/i,
    header: /activity|task|milestone|phase|start|end|finish|owner|week|duration|deliverable/i,
  },
};

const LABEL_HEADER = /description|service|process|activity|item|line|task|category|tower|function|role|scope|requirement|name|metric|kpi/i;
const SERVICE_HEADER = /service ?line|tower|category|process ?area|function|workstream/i;
const UNIT_HEADER = /unit|uom|basis|per\b|measure/i;
const QTY_HEADER = /volume|qty|quantity|count|annual|monthly|# of|number of|transactions/i;
const HOURS_TEXT = /(operating|business|support|service|coverage|working) hours|hours of (operation|coverage|support)|24\s*[x×/]\s*[57]|\b\d{1,2}(:\d{2})?\s*(am|pm)\s*(-|–|to)\s*\d{1,2}(:\d{2})?\s*(am|pm)\b/i;

/** The row (0-based) most likely to be the header: most text cells, early on. */
function findHeader(rows) {
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const r = rows[i] ?? [];
    const texts = r.filter((v) => !isNum(v) && str(v) !== '' && str(v).length < 80).length;
    const below = (rows[i + 1] ?? []).filter((v) => str(v) !== '').length;
    const score = texts * 2 + Math.min(below, 3) - i * 0.1;
    if (texts >= 2 && score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

function classify(sheet, headers) {
  const scores = {};
  for (const [kind, rx] of Object.entries(KINDS)) {
    scores[kind] = (rx.name.test(sheet.name) ? 3 : 0) + headers.filter((h) => rx.header.test(h)).length;
  }
  const [kind, score] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return score >= 2 ? kind : 'other';
}

function readSheet(file, sheet) {
  const { rows, width } = trimGrid(sheet.rows);
  const h = findHeader(rows);
  const headers = h >= 0 ? Array.from({ length: width }, (_, c) => str(rows[h][c])) : [];
  const columns = headers
    .map((name, i) => ({ name: name || colLetter(i + 1), col: i + 1, named: Boolean(name) }))
    .filter((c) => c.named || rows.slice(h + 1).some((r) => str(r[c.col - 1]) !== ''));
  const body = h >= 0
    ? rows.slice(h + 1).map((r, i) => ({ row: h + 2 + i, values: r })).filter((r) => r.values.some((v) => str(v) !== ''))
    : [];
  // Columns the client calculates (any formula below the header).
  const formulaCells = new Set(sheet.formulas ?? []);
  const formulaColumns = columns.filter((c) => body.some((r) => formulaCells.has(`${r.row}:${c.col}`))).map((c) => c.name);
  return { file, sheet: sheet.name, headerRow: h >= 0 ? h + 1 : null, headers, columns, body, formulaColumns, kind: classify(sheet, headers) };
}

const findCol = (columns, rx, exclude = []) => columns.find((c) => rx.test(c.name) && !exclude.includes(c.col));

// A column that can name rows: not a money or number column, and holding text
// (when the sheet has rows). "Line Value (USD)" matches "line" but is a price.
const LABEL_MONEY = /price|rate|cost|fee|charge|\$|usd|eur|gbp|amount|value|total|spend|volume|qty|quantity/i;
const textCol = (s, c) =>
  !LABEL_MONEY.test(c.name) &&
  (s.body.length === 0 || s.body.some((r) => str(r.values[c.col - 1]) && !isNum(r.values[c.col - 1])));
const findLabel = (s, rx, exclude = []) => s.columns.find((c) => rx.test(c.name) && !exclude.includes(c.col) && textCol(s, c));

/** The text column that names each row. */
function labelCol(s) {
  return (
    findLabel(s, LABEL_HEADER) ??
    s.columns.find((c) => s.body.filter((r) => str(r.values[c.col - 1]) && !isNum(r.values[c.col - 1])).length >= s.body.length / 2)
  );
}

const cellsOf = (s, r) => Object.fromEntries(s.columns.map((c) => [c.name, r.values[c.col - 1] ?? null]));

function periodOf(header) {
  if (/month/i.test(header)) return 'monthly';
  if (/week/i.test(header)) return 'weekly';
  if (/day|daily/i.test(header)) return 'daily';
  if (/annual|year|yearly|p\.?a\.?/i.test(header)) return 'annual';
  return 'unspecified';
}
const ANNUALISE = { monthly: 12, weekly: 52, daily: 250, annual: 1, unspecified: 1 };

/** The service-line column, then a different column naming each row. */
function lineCols(s) {
  const service = findLabel(s, SERVICE_HEADER);
  const label = findLabel(s, LABEL_HEADER, service ? [service.col] : []) ?? labelCol(s) ?? service;
  return { service: service && service.col !== label?.col ? service : null, label };
}

function readVolumes(s) {
  const { service, label } = lineCols(s);
  const unit = findCol(s.columns, UNIT_HEADER, [label?.col, service?.col]);
  const qtyCols = s.columns.filter(
    (c) => QTY_HEADER.test(c.name) && !/price|rate|cost|fee|\$/i.test(c.name) && s.body.some((r) => toNum(r.values[c.col - 1]) !== null)
  );
  const out = [];
  for (const r of s.body) {
    const name = str(r.values[(label?.col ?? 0) - 1]);
    if (!name || /^total/i.test(name)) continue;
    for (const q of qtyCols) {
      const n = toNum(r.values[q.col - 1]);
      if (n === null) continue;
      const period = periodOf(q.name);
      out.push({
        service_line: str(r.values[(service?.col ?? 0) - 1]) || name,
        item: name,
        metric: q.name,
        volume: n,
        period,
        annual_volume: Math.round(n * ANNUALISE[period]),
        unit: str(r.values[(unit?.col ?? 0) - 1]) || null,
        source: `${s.file} / ${s.sheet} row ${r.row}`,
      });
      if (out.length >= MAX_LINES) return out;
    }
  }
  return out;
}

function readPricing(s) {
  const { service, label } = lineCols(s);
  const priceCols = s.columns.filter((c) => KINDS.pricing.header.test(c.name) && c.col !== label?.col);
  const unit = findCol(s.columns, UNIT_HEADER, [label?.col, service?.col, ...priceCols.map((c) => c.col)]);
  const qty = findCol(s.columns, QTY_HEADER, [label?.col, ...priceCols.map((c) => c.col)]);
  return {
    file: s.file,
    sheet: s.sheet,
    header_row: s.headerRow,
    columns: s.columns.map((c) => c.name),
    column_numbers: Object.fromEntries(s.columns.map((c) => [c.name, c.col])),
    formula_columns: s.formulaColumns,
    label_column: label?.name ?? null,
    price_columns: priceCols.map((c) => c.name),
    unit_column: unit?.name ?? null,
    quantity_column: qty?.name ?? null,
    lines: s.body.slice(0, MAX_LINES).map((r) => ({
      row: r.row,
      // A blank label cell falls back to the row's first text, so no line is lost.
      label: str(r.values[(label?.col ?? 0) - 1]) || s.columns.map((c) => r.values[c.col - 1]).map(str).find((v) => v && !isNum(v)) || "",
      service_line: str(r.values[(service?.col ?? 0) - 1]) || null,
      is_total: /^\s*(grand |sub-?)?total/i.test(str(r.values[(label?.col ?? 0) - 1])) || /^\s*(grand |sub-?)?total/i.test(str(r.values[(service?.col ?? 0) - 1])),
      cells: cellsOf(s, r),
    })).filter((l) => l.label),
  };
}

function readTemplate(s) {
  const label = labelCol(s);
  return {
    file: s.file,
    sheet: s.sheet,
    header_row: s.headerRow,
    columns: s.columns.map((c) => c.name),
    column_numbers: Object.fromEntries(s.columns.map((c) => [c.name, c.col])),
    formula_columns: s.formulaColumns,
    label_column: label?.name ?? null,
    rows: s.body.slice(0, MAX_LINES).map((r) => ({ row: r.row, label: str(r.values[(label?.col ?? 0) - 1]), cells: cellsOf(s, r) })),
  };
}

function findHours(books) {
  for (const b of books) {
    for (const sh of b.sheets) {
      for (const r of sh.rows ?? []) {
        for (let c = 0; c < (r?.length ?? 0); c++) {
          const t = str(r[c]);
          if (!t || !HOURS_TEXT.test(t)) continue;
          // A label cell ("Operating hours") usually has its value beside it.
          const next = str(r[c + 1]);
          return next && t.length < 40 ? `${t}: ${next}` : t;
        }
      }
    }
  }
  return null;
}

/**
 * Structured fields from one or more workbooks. Every field is optional;
 * an RFP with no workbook simply has no profile.
 *
 * @param {{ file: string, sheets: { name: string, rows: any[][] }[] }[]} books
 */
export function profileWorkbooks(books) {
  const sheets = books.flatMap((b) => b.sheets.map((s) => readSheet(b.file, s)));
  const pick = (kind) => sheets.filter((s) => s.kind === kind);

  const volumeSheets = pick('volume');
  const volumes = (volumeSheets.length ? volumeSheets : pick('pricing')).flatMap(readVolumes).slice(0, MAX_LINES);

  const pricingSheet = pick('pricing').sort((a, b) => b.body.length - a.body.length)[0];
  const slaSheet = pick('sla')[0];
  const transitionSheet = pick('transition')[0];
  const pricing = pricingSheet ? readPricing(pricingSheet) : null;
  const sla = slaSheet ? readTemplate(slaSheet) : null;
  const transition = transitionSheet ? readTemplate(transitionSheet) : null;

  const serviceLines = [
    ...new Set([
      ...volumes.map((v) => v.service_line),
      ...(pricing?.lines ?? []).filter((l) => !l.is_total).map((l) => l.service_line ?? l.label),
    ].filter((x) => x && !/^(total|transition)|one-?time/i.test(x))),
  ].slice(0, 60);

  return {
    source_files: books.map((b) => b.file),
    sheets: sheets.map((s) => ({ file: s.file, name: s.sheet, kind: s.kind, header_row: s.headerRow, columns: s.columns.map((c) => c.name), rows: s.body.length })),
    service_lines: serviceLines,
    volumes,
    pricing_template: pricing,
    sla_template_columns: sla?.columns ?? [],
    sla_template: sla,
    transition_activities: (transition?.rows ?? []).map((r) => r.label).filter(Boolean),
    transition_template: transition,
    operating_hours: findHours(books),
  };
}

/** Annual volume per service line, summed across items and metrics. */
export function volumesByServiceLine(volumes = []) {
  const map = new Map();
  for (const v of volumes) {
    const key = v.service_line || v.item;
    const cur = map.get(key) ?? { service_line: key, annual_volume: 0, metrics: new Set(), sources: new Set() };
    cur.annual_volume += Number(v.annual_volume ?? v.volume) || 0;
    cur.metrics.add(v.metric);
    cur.sources.add(v.source);
    map.set(key, cur);
  }
  return [...map.values()].map((v) => ({ ...v, metrics: [...v.metrics], sources: [...v.sources] }));
}
