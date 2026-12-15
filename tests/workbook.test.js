// Client workbooks go through the same reader the API server uses at intake.
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildPromptFromUpload } from '../server/extract.js';
import { colLetter, parseCsv } from '../shared/workbook.js';
import { buildClientTemplates, calcColumns } from '../src/data/clientTemplates.js';

async function profile(sheetName, rows, { formulas = {} } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  rows.forEach((r) => ws.addRow(r));
  for (const [cell, formula] of Object.entries(formulas)) ws.getCell(cell).value = { formula };
  const data = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  const built = await buildPromptFromUpload({ files: [{ name: 'client.xlsx', type: '', data }] });
  return built.workbook;
}

describe('pricing sheets', () => {
  it('keeps every row when a price column name contains "line"', async () => {
    // Regression: "Line Value (USD)" was taken as the row label, dropping every row.
    const wb = await profile('Commercial Response', [
      ['Workstream', 'Basis', 'Quantity', 'Charge', 'Line Value (USD)'],
      ['Sourcing support', 'Per event', 80, null, null],
      ['Contract admin', 'Per contract', 400, null, null],
    ]);
    const t = wb.pricing_template;
    expect(t.label_column).toBe('Workstream');
    expect(t.lines.map((l) => l.label)).toEqual(['Sourcing support', 'Contract admin']);
  });

  it('detects Total rows', async () => {
    const wb = await profile('Pricing', [
      ['Service Line', 'Unit of Measure', 'Est. Annual Volume', 'Unit Price (USD)', 'Total Annual Price (USD)'],
      ['Invoices', 'Per invoice', 72000, null, null],
      ['Grand Total', null, null, null, null],
    ]);
    expect(wb.pricing_template.lines.map((l) => l.is_total)).toEqual([false, true]);
    expect(wb.pricing_template.quantity_column).toBe('Est. Annual Volume');
  });

  it("records the client's formula columns", async () => {
    const wb = await profile(
      'Pricing',
      [
        ['Service Line', 'Volume', 'Unit Price', 'Annual Price'],
        ['Invoices', 72000, null, null],
      ],
      { formulas: { D2: 'B2*C2' } }
    );
    expect(wb.pricing_template.formula_columns).toEqual(['Annual Price']);
  });

  it('flows through to a Sign-Off template with a calculated total', async () => {
    const wb = await profile('Pricing', [
      ['Service Line', 'Est. Annual Volume', 'Unit Price (USD)', 'Total Annual Price (USD)'],
      ['Invoices', 72000, null, null],
      ['Total', null, null, null],
    ]);
    const { pricing } = buildClientTemplates(null, wb);
    expect(pricing.rows).toHaveLength(2);
    expect(calcColumns(pricing).map((d) => d.col)).toEqual(['Total Annual Price (USD)']);
  });
});

describe('shared workbook helpers', () => {
  it('parses quoted CSV', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });

  it.each([
    [1, 'A'],
    [26, 'Z'],
    [27, 'AA'],
    [703, 'AAA'],
  ])('column %i is %s', (n, letter) => {
    expect(colLetter(n)).toBe(letter);
  });
});
