import { describe, expect, it } from 'vitest';
import { calcColumns, recalc, templatesForHandoff } from '../src/data/clientTemplates.js';

const template = (columns, rows, extra = {}) => ({
  columns,
  responseColumns: columns.slice(-2),
  formulaColumns: [],
  rows: rows.map((cells, i) => ({ key: `r${i + 2}`, row: i + 2, label: cells[columns[0]], isTotal: /total/i.test(cells[columns[0]] ?? ''), cells })),
  ...extra,
});

describe('calcColumns: which column is a calculated total', () => {
  const find = (columns, extra = {}) =>
    calcColumns({ columns, responseColumns: columns.slice(-3), ...extra }).map((d) => `${d.col} = ${d.qty} x ${d.unit}`);

  it.each([
    [['Service Line', 'Est. Annual Volume', 'Unit Price (USD)', 'Total Annual Price (USD)'], 'Total Annual Price (USD) = Est. Annual Volume x Unit Price (USD)'],
    [['Item', 'Qty', 'Price', 'Extended Price'], 'Extended Price = Qty x Price'],
    [['Description', 'Number of Users', 'Price per User', 'Annual Cost'], 'Annual Cost = Number of Users x Price per User'],
    [['Role', 'Hours', 'Hourly Rate', 'Total'], 'Total = Hours x Hourly Rate'],
    [['Tower', 'FTE', 'Rate/FTE', 'Total Cost', 'Comments'], 'Total Cost = FTE x Rate/FTE'],
    [['Workstream', 'Quantity', 'Charge', 'Line Value (USD)'], 'Line Value (USD) = Quantity x Charge'],
  ])('%j', (columns, expected) => {
    expect(find(columns)).toEqual([expected]);
  });

  it('never calculates a total the client filled in themselves', () => {
    expect(calcColumns({ columns: ['Item', 'Qty', 'Unit Price', 'Total'], responseColumns: ['Unit Price'] })).toEqual([]);
  });

  it('calculates a client formula column', () => {
    const cols = ['Item', 'Qty', 'Unit Price', 'Total'];
    expect(calcColumns({ columns: cols, responseColumns: ['Unit Price'], formulaColumns: ['Total'] })).toHaveLength(1);
  });

  it('a team setup overrides detection, and an empty one turns it off', () => {
    const cols = ['A', 'B', 'C', 'D'];
    expect(calcColumns({ columns: cols, calcOverride: [{ col: 'D', qty: 'B', unit: 'C' }] })).toEqual([{ col: 'D', qty: 'B', unit: 'C' }]);
    expect(calcColumns({ columns: ['Item', 'Qty', 'Price', 'Extended Price'], calcOverride: [] })).toEqual([]);
  });

  it('returns nothing without a quantity and a price column', () => {
    expect(calcColumns({ columns: ['Item', 'Notes', 'Total'] })).toEqual([]);
  });
});

describe('recalc', () => {
  const cols = ['Service Line', 'Volume', 'Unit Price (USD)', 'Total Price (USD)'];

  it('multiplies quantity by unit price and sums total rows', () => {
    const t = recalc(
      template(cols, [
        { 'Service Line': 'Invoices', Volume: 72000, 'Unit Price (USD)': 2.95 },
        { 'Service Line': 'Tickets', Volume: '30,000', 'Unit Price (USD)': '$6.50' },
        { 'Service Line': 'Total' },
      ])
    );
    expect(t.rows.map((r) => r.cells['Total Price (USD)'])).toEqual([212400, 195000, 407400]);
    expect(t.calculated).toHaveLength(1);
  });

  it('leaves a total blank until the price is entered', () => {
    const t = recalc(template(cols, [{ 'Service Line': 'Invoices', Volume: 72000 }, { 'Service Line': 'Total' }]));
    expect(t.rows[0].cells['Total Price (USD)']).toBeNull();
    expect(t.rows[1].cells['Total Price (USD)']).toBeNull();
  });

  it('a subtotal only sums the lines since the previous total', () => {
    const t = recalc(
      template(cols, [
        { 'Service Line': 'A', Volume: 1, 'Unit Price (USD)': 10 },
        { 'Service Line': 'Subtotal' },
        { 'Service Line': 'B', Volume: 2, 'Unit Price (USD)': 10 },
        { 'Service Line': 'Total' },
      ])
    );
    expect(t.rows.map((r) => r.cells['Total Price (USD)'])).toEqual([10, 10, 20, 20]);
  });

  it('returns the template unchanged when nothing is calculated', () => {
    const t = template(['Item', 'Notes'], [{ Item: 'x' }]);
    expect(recalc(t)).toBe(t);
  });
});

describe('templatesForHandoff', () => {
  const t = {
    sizing: { basis: 'volumes', rows: [{ serviceLine: 'Invoices', annualVolume: 72000, unit: 'invoices', productivity: 18000, fte: 4, basis: 'benchmark' }] },
    pricing: {
      columns: ['Service Line', 'Volume', 'Unit Price', 'Total'],
      responseColumns: ['Unit Price', 'Total'],
      rows: [
        { row: 2, label: 'Invoices', cells: { 'Service Line': 'Invoices', Volume: 72000, 'Unit Price': 3, Total: 216000 } },
        { row: null, label: 'Extra line', added: true, cells: { 'Service Line': 'Extra line', Volume: 10, 'Unit Price': 5, Total: 50 } },
      ],
    },
  };
  const out = templatesForHandoff(t);

  it("sends GEP's columns for client rows", () => {
    expect(out.client_pricing_lines[0]).toEqual({ row: 2, label: 'Invoices', values: { 'Unit Price': 3, Total: 216000 } });
  });

  it('sends every column for rows the team added, marked as added', () => {
    expect(out.client_pricing_lines[1]).toMatchObject({ added_by_team: true, values: { 'Service Line': 'Extra line', Volume: 10, Total: 50 } });
  });

  it('sends the volume sizing', () => {
    expect(out.volume_sizing[0]).toMatchObject({ service_line: 'Invoices', annual_volume: 72000, fte: 4 });
    expect(out.staffing_basis).toBe('volumes');
  });

  it('is empty without templates', () => {
    expect(templatesForHandoff(null)).toEqual({});
  });
});
