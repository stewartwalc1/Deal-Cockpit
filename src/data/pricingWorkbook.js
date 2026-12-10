// The filled-in client pricing workbook, generated from the approved Sign-Off.
//
// When the client sent an .xlsx, GEP's answers are written into that file,
// into the same cells (pricing, SLA and transition sheets), leaving the
// client's formulas and formatting alone. Without one, a workbook with the
// same sections is built from scratch. Either way a "GEP Response Summary"
// sheet carries staffing, sizing and the commercials.
//
// Dollar figures belong here, not in the deck.

import { getDealFiles } from './fileStore.js';
import { totalFte } from './signoff.js';
import { calcColumns, recalc, sizedTotal } from './clientTemplates.js';
import { colLetter } from '../../shared/workbook.js';

const BRAND = 'FF1F57D1';
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
const ANSWER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };

const hasFormula = (cell) => cell.formula || cell.sharedFormula || (cell.value && typeof cell.value === 'object' && 'formula' in cell.value);
const toValue = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  return /^-?[\d,]+(\.\d+)?$/.test(s.replace(/[$\s]/g, '')) && /\d/.test(s) ? Number(s.replace(/[$,\s]/g, '')) : s;
};

/** Write a mirrored template's answers back into the client's sheet. */
function fillSheet(wb, template) {
  if (!template?.fromClient) return 0;
  const ws = wb.getWorksheet(template.sheet);
  if (!ws) return 0;
  let written = 0;
  // Totals go in as live formulas (quantity x unit price; SUM on total rows),
  // so the client's file keeps calculating. The client's own formulas stay.
  const calc = new Map(calcColumns(template).map((d) => [d.col, d]));
  const letter = (c) => colLetter(template.columnNumbers[c]);
  const writeCalc = (rowNum, c, r, sumFrom) => {
    const d = calc.get(c);
    const col = template.columnNumbers[c];
    if (!col || !template.columnNumbers[d.qty] || !template.columnNumbers[d.unit]) return;
    const cell = ws.getRow(rowNum).getCell(col);
    if (hasFormula(cell)) return;
    const result = typeof r.cells[c] === 'number' ? r.cells[c] : undefined;
    const formula = sumFrom ? `SUM(${letter(c)}${sumFrom}:${letter(c)}${rowNum - 1})` : `${letter(d.qty)}${rowNum}*${letter(d.unit)}${rowNum}`;
    cell.value = { formula, ...(result !== undefined ? { result } : {}) };
    cell.numFmt = '$#,##0.00';
    written++;
  };
  // Rows the team added go below the client's rows (or the header row).
  const added = template.rows.filter((r) => r.added && Object.values(r.cells).some((v) => v !== null && v !== ''));
  if (added.length) {
    const last = Math.max(0, template.headerRow ?? 0, ...template.rows.filter((r) => r.row).map((r) => r.row)) || ws.lastRow?.number || 1;
    added.forEach((r, i) => {
      const row = ws.getRow(last + 1 + i);
      for (const c of template.columns) {
        if (calc.has(c)) {
          writeCalc(last + 1 + i, c, r);
          continue;
        }
        const col = template.columnNumbers[c];
        const v = toValue(r.cells[c]);
        if (!col || v === null) continue;
        row.getCell(col).value = v;
        if (typeof v === 'number' && /price|rate|cost|fee|amount|\$|usd|charge/i.test(c)) row.getCell(col).numFmt = '$#,##0.00';
        written++;
      }
    });
  }
  let firstLine = null;
  for (const r of template.rows) {
    if (!r.row) continue;
    if (r.isTotal) {
      if (firstLine) for (const c of calc.keys()) writeCalc(r.row, c, r, firstLine);
      firstLine = null;
      continue;
    }
    firstLine ??= r.row;
    for (const c of calc.keys()) writeCalc(r.row, c, r);
    for (const c of template.responseColumns) {
      if (calc.has(c)) continue;
      const col = template.columnNumbers[c];
      const v = toValue(r.cells[c]);
      if (!col || v === null) continue;
      const cell = ws.getRow(r.row).getCell(col);
      if (hasFormula(cell)) continue; // the client's own calculation stays
      cell.value = v;
      if (typeof v === 'number' && /price|rate|cost|fee|amount|\$|usd|charge/i.test(c)) cell.numFmt = '$#,##0.00';
      written++;
    }
  }
  return written;
}

function addTable(ws, startRow, headers, rows, { money = [] } = {}) {
  const head = ws.getRow(startRow);
  headers.forEach((h, i) => {
    const cell = head.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true };
    cell.fill = HEAD_FILL;
  });
  rows.forEach((r, ri) => {
    const row = ws.getRow(startRow + 1 + ri);
    r.forEach((v, ci) => {
      const cell = row.getCell(ci + 1);
      cell.value = toValue(v);
      if (money.includes(ci) && typeof cell.value === 'number') cell.numFmt = '$#,##0.00';
    });
  });
  return startRow + rows.length + 2;
}

/** A template as a fresh sheet, when the client gave no file to fill. */
function templateSheet(wb, name, template) {
  if (!template) return;
  const ws = wb.addWorksheet(name);
  const money = template.columns.map((c, i) => (/price|rate|cost|fee|amount|\$|usd/i.test(c) ? i : -1)).filter((i) => i >= 0);
  addTable(ws, 1, template.columns, template.rows.map((r) => template.columns.map((c) => r.cells[c] ?? '')), { money });
  template.columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = Math.min(50, Math.max(12, c.length + 4));
    if (template.responseColumns.includes(c)) for (let r = 2; r <= template.rows.length + 1; r++) ws.getRow(r).getCell(i + 1).fill = ANSWER_FILL;
  });
}

function summarySheet(wb, { dealName, view, detail }) {
  const existing = wb.getWorksheet('GEP Response Summary');
  if (existing) wb.removeWorksheet(existing.id);
  const ws = wb.addWorksheet('GEP Response Summary');
  ws.getColumn(1).width = 34;
  ws.getColumn(2).width = 22;
  ws.getColumn(3).width = 22;
  ws.getColumn(4).width = 22;
  ws.getColumn(5).width = 40;

  const pending = view.approvals.filter((a) => a.status !== 'approved');
  ws.getCell('A1').value = `${dealName}: GEP Pricing Response`;
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: BRAND } };
  ws.getCell('A2').value = pending.length
    ? `DRAFT: ${pending.length} approval(s) pending (${pending.map((a) => a.role).join(', ')})`
    : `Approved: ${view.approvals.map((a) => `${a.role} (${a.by || 'recorded'})`).join('; ')}`;
  ws.getCell('A2').font = { bold: true, color: { argb: pending.length ? 'FFB45309' : 'FF047857' } };
  ws.getCell('A3').value = `Delivery model: ${view.deliveryModel}. Generated ${new Date().toISOString().slice(0, 10)}.`;

  let row = 5;
  ws.getCell(`A${row}`).value = 'Commercials';
  ws.getCell(`A${row}`).font = { bold: true, size: 13 };
  row = addTable(ws, row + 1, ['Item', 'Value', 'Note'], view.commercials.map((c) => [c.label, c.value, c.note ?? '']));

  if (detail?.roi?.rows?.length) {
    ws.getCell(`A${row}`).value = 'ROI model';
    ws.getCell(`A${row}`).font = { bold: true, size: 13 };
    row = addTable(ws, row + 1, ['Line', 'Value', 'Basis'], detail.roi.rows.map((r) => [r.label, r.value, r.basis ?? '']));
  }

  ws.getCell(`A${row}`).value = `Resource structure (${totalFte(view.staffing) ?? '?'} FTE)`;
  ws.getCell(`A${row}`).font = { bold: true, size: 13 };
  row = addTable(ws, row + 1, ['Tier', 'Location', 'FTE', 'Roles'], view.staffing.map((s) => [s.tier, s.location, s.fte, s.roles]));

  const sizing = view.templates?.sizing;
  if (sizing?.rows?.length) {
    ws.getCell(`A${row}`).value = `Sizing by service line (${sizedTotal(sizing)} FTE, ${sizing.basis === 'estimate' ? 'estimated' : 'from client volumes'})`;
    ws.getCell(`A${row}`).font = { bold: true, size: 13 };
    row = addTable(
      ws,
      row + 1,
      ['Service line', 'Annual volume', 'Units / FTE / year', 'FTE', 'Source'],
      sizing.rows.map((r) => [r.serviceLine, r.annualVolume, r.productivity, r.fte, r.source])
    );
  }

  if (view.assumptions?.length) {
    ws.getCell(`A${row}`).value = 'Pricing assumptions';
    ws.getCell(`A${row}`).font = { bold: true, size: 13 };
    view.assumptions.forEach((a, i) => (ws.getCell(`A${row + 1 + i}`).value = `• ${a}`));
  }
  return ws;
}

function save(buffer, name) {
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Build and download the pricing workbook.
 *
 * @returns {Promise<{ mode: 'client-file'|'new', written: number, fileName: string }>}
 */
export async function downloadPricingWorkbook({ dealId, dealName, view, detail }) {
  const ExcelJS = (await import('exceljs')).default;
  const raw = view.templates ?? {};
  const t = { ...raw, pricing: recalc(raw.pricing), sla: recalc(raw.sla), transition: recalc(raw.transition) };
  const files = await getDealFiles(dealId);
  const original = files.find((f) => /\.(xlsx|xlsm)$/i.test(f.name) && f.name === (t.pricing?.file ?? t.sla?.file ?? t.transition?.file));

  const wb = new ExcelJS.Workbook();
  let mode = 'new';
  let written = 0;
  if (original) {
    await wb.xlsx.load(await original.blob.arrayBuffer());
    mode = 'client-file';
    written += fillSheet(wb, t.pricing);
    written += fillSheet(wb, t.sla);
    written += fillSheet(wb, t.transition);
    // The client's totals are formulas: have Excel recalculate them on open.
    wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
  } else {
    wb.creator = 'GEP Deal Cockpit';
    templateSheet(wb, 'Pricing', t.pricing);
    templateSheet(wb, 'SLA', t.sla);
    templateSheet(wb, 'Transition', t.transition);
  }
  summarySheet(wb, { dealName, view, detail });

  const base = (original?.name ?? `${dealName} pricing`).replace(/\.(xlsx|xlsm)$/i, '');
  const fileName = `${base} - GEP response.xlsx`.replace(/[\\/:*?"<>|]+/g, '-');
  save(await wb.xlsx.writeBuffer(), fileName);
  return { mode, written, fileName };
}
