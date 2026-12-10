// Read an uploaded GEP rate card (.xlsx, .xlsm or .csv) into a cost per FTE
// for each shore, for the Sign-Off levers.
//
// A rate card is any sheet with a column naming the shore, tier or location
// and a column with a rate or cost. Role-level cards are averaged per shore.
// Hourly, daily and monthly rates are converted to annual.

import { parseCsv } from '../../shared/workbook.js';
import { SHORES, shoreOf } from './levers.js';

const HOURS_PER_YEAR = 1880;
const DAYS_PER_YEAR = 235;

const RATE_HEADER = /rate|cost|price|salary|ctc|fee|loaded/i;
const SHORE_HEADER = /shore|tier|delivery ?(location|centre|center)|location|country|region|site|geo/i;
const ROLE_HEADER = /role|position|title|level|grade|designation/i;

const cellText = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
  }
  return String(v).trim();
};
const toNumber = (v) => {
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && String(v).match(/\d/) ? n : null;
};

async function readRows(file) {
  if (/\.csv$/i.test(file.name)) return [{ name: null, rows: parseCsv(await file.text()) }];
  if (!/\.xls[xm]$/i.test(file.name)) throw new Error('Upload the rate card as .xlsx, .xlsm or .csv.');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  return wb.worksheets
    .filter((ws) => ws.state !== 'hidden')
    .map((ws) => {
      const rows = [];
      ws.eachRow({ includeEmpty: true }, (row, r) => {
        const out = [];
        row.eachCell({ includeEmpty: true }, (cell, c) => (out[c - 1] = cellText(cell.value)));
        rows[r - 1] = out;
      });
      return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) };
    });
}

/** The unit a rate column is in, from its header ("Hourly rate (USD)"). */
function unitOf(header) {
  if (/hour|hr\b|\/h\b/i.test(header)) return ['hour', HOURS_PER_YEAR];
  if (/day|daily/i.test(header)) return ['day', DAYS_PER_YEAR];
  if (/month/i.test(header)) return ['month', 12];
  return ['year', 1];
}

/** Find the header row and columns in one sheet, or null. */
function findColumns(rows) {
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const headers = (rows[h] ?? []).map((c) => String(c ?? ''));
    const rate = headers.findIndex((c) => RATE_HEADER.test(c) && !/currency/i.test(c));
    const shore = headers.findIndex((c, i) => i !== rate && SHORE_HEADER.test(c));
    if (rate >= 0 && shore >= 0) {
      const role = headers.findIndex((c, i) => i !== rate && i !== shore && ROLE_HEADER.test(c));
      // A second location-ish column ("Country" beside "Tier") helps place rows.
      const extra = headers.findIndex((c, i) => i !== rate && i !== shore && i !== role && SHORE_HEADER.test(c));
      return { h, headers, rate, shore, role, extra };
    }
  }
  return null;
}

/**
 * Parse a rate card file.
 * @returns {{ fileName, sheet, unit, rows: [{shore, label, role, rate, annual}], rates: {shore: annual}, skipped }}
 */
export async function readRateCard(file) {
  const sheets = await readRows(file);
  for (const sheet of sheets) {
    const cols = findColumns(sheet.rows);
    if (!cols) continue;
    const [unit, factor] = unitOf(cols.headers[cols.rate]);
    const rows = [];
    let skipped = 0;
    for (const raw of sheet.rows.slice(cols.h + 1)) {
      if (!raw?.some((c) => String(c ?? '').trim())) continue;
      const label = String(raw[cols.shore] ?? '').trim();
      const extra = cols.extra >= 0 ? String(raw[cols.extra] ?? '') : '';
      const rate = toNumber(raw[cols.rate]);
      const shore = shoreOf(label, extra);
      if (!shore || rate === null || rate <= 0) {
        skipped++;
        continue;
      }
      rows.push({
        shore,
        label: [label, extra].filter(Boolean).join(' · '),
        role: cols.role >= 0 ? String(raw[cols.role] ?? '').trim() : '',
        rate,
        annual: Math.round(rate * factor),
      });
    }
    if (!rows.length) continue;
    const rates = {};
    for (const shore of SHORES) {
      const list = rows.filter((r) => r.shore === shore);
      if (list.length) rates[shore] = Math.round(list.reduce((n, r) => n + r.annual, 0) / list.length);
    }
    return { fileName: file.name, sheet: sheet.name, unit, rows, rates, skipped };
  }
  throw new Error(
    'No rate card found. The file needs a column naming the shore, tier or location (e.g. "Offshore", "India") and a column with the rate or cost per FTE.'
  );
}
