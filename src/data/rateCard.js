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
const LOW_HEADER = /\b(min|minimum|low|lower|floor|from)\b/i;
const HIGH_HEADER = /\b(max|maximum|high|upper|ceiling|to)\b/i;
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
    const rateLike = (c) => RATE_HEADER.test(c) && !/currency/i.test(c);
    // A rate card may give a range (Min/Max, Low/High) instead of one rate.
    const low = headers.findIndex((c) => rateLike(c) && LOW_HEADER.test(c));
    const high = headers.findIndex((c, i) => i !== low && rateLike(c) && HIGH_HEADER.test(c));
    const single = headers.findIndex((c, i) => i !== low && i !== high && rateLike(c));
    const rate = single >= 0 ? single : low >= 0 && high >= 0 ? low : -1;
    const shore = headers.findIndex((c, i) => i !== rate && i !== low && i !== high && SHORE_HEADER.test(c));
    if (rate >= 0 && shore >= 0) {
      const role = headers.findIndex((c, i) => ![rate, low, high, shore].includes(i) && ROLE_HEADER.test(c));
      // A second location-ish column ("Country" beside "Tier") helps place rows.
      const extra = headers.findIndex((c, i) => ![rate, low, high, shore, role].includes(i) && SHORE_HEADER.test(c));
      return { h, headers, rate, shore, role, extra, low: low >= 0 && high >= 0 ? low : -1, high: low >= 0 && high >= 0 ? high : -1 };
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
    const [unit, factor] = unitOf(cols.headers[cols.low >= 0 ? cols.low : cols.rate]);
    const rows = [];
    let skipped = 0;
    for (const raw of sheet.rows.slice(cols.h + 1)) {
      if (!raw?.some((c) => String(c ?? '').trim())) continue;
      const label = String(raw[cols.shore] ?? '').trim();
      const extra = cols.extra >= 0 ? String(raw[cols.extra] ?? '') : '';
      const lowV = cols.low >= 0 ? toNumber(raw[cols.low]) : null;
      const highV = cols.high >= 0 ? toNumber(raw[cols.high]) : null;
      const single = cols.rate !== cols.low ? toNumber(raw[cols.rate]) : null;
      // With a range and no single rate, the midpoint is the starting rate.
      const rate = single ?? (lowV !== null && highV !== null ? (lowV + highV) / 2 : lowV ?? highV);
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
        ...(lowV !== null && highV !== null ? { low: Math.round(lowV * factor), high: Math.round(highV * factor) } : {}),
      });
    }
    if (!rows.length) continue;
    const rates = {};
    const ranges = {};
    const avg = (list, k) => Math.round(list.reduce((n, r) => n + r[k], 0) / list.length);
    for (const shore of SHORES) {
      const list = rows.filter((r) => r.shore === shore);
      if (!list.length) continue;
      rates[shore] = avg(list, 'annual');
      const ranged = list.filter((r) => r.low !== undefined);
      if (ranged.length) ranges[shore] = { low: avg(ranged, 'low'), high: avg(ranged, 'high') };
    }
    return { fileName: file.name, sheet: sheet.name, unit, rows, rates, ranges: Object.keys(ranges).length ? ranges : null, skipped };
  }
  throw new Error(
    'No rate card found. The file needs a column naming the shore, tier or location (e.g. "Offshore", "India") and a column with the rate or cost per FTE.'
  );
}
