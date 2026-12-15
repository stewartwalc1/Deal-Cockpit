import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { readRateCard } from '../src/data/rateCard.js';

const csv = (name, text) => new File([text], name, { type: 'text/csv' });

describe('readRateCard', () => {
  it('reads annual rates per shore and averages several rows', async () => {
    const card = await readRateCard(
      csv('rates.csv', 'Delivery Tier,Role,Annual Cost (USD)\nOffshore,Analyst,20000\nOffshore,Lead,30000\nNearshore,Analyst,50000\nOnshore,Lead,100000\n')
    );
    expect(card.rates).toEqual({ offshore: 25000, nearshore: 50000, onshore: 100000 });
    expect(card.unit).toBe('year');
    expect(card.sheet).toBeNull();
    expect(card.ranges).toBeNull();
  });

  it('converts hourly rates to annual (1,880 hours)', async () => {
    const card = await readRateCard(csv('hourly.csv', 'Location,Hourly Rate\nIndia,10\n'));
    expect(card.rates.offshore).toBe(18800);
    expect(card.unit).toBe('hour');
  });

  it('reads Min/Max columns as a range, starting at the midpoint', async () => {
    const card = await readRateCard(
      csv('range.csv', 'Delivery Tier,Country,Min Annual Cost (USD),Max Annual Cost (USD)\nOffshore,India,22000,30000\nOnshore,United States,95000,120000\n')
    );
    expect(card.ranges).toEqual({ offshore: { low: 22000, high: 30000 }, onshore: { low: 95000, high: 120000 } });
    expect(card.rates).toEqual({ offshore: 26000, onshore: 107500 });
  });

  it('counts rows it cannot place on a shore', async () => {
    const card = await readRateCard(csv('mixed.csv', 'Location,Annual Rate\nIndia,20000\nMars,99000\n'));
    expect(card.skipped).toBe(1);
  });

  it('reads an Excel rate card and names the sheet', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('2027 Rates');
    ws.addRow(['Tier', 'Loaded Cost per FTE']);
    ws.addRow(['Nearshore', 60000]);
    const buf = await wb.xlsx.writeBuffer();
    const card = await readRateCard(new File([buf], 'rates.xlsx'));
    expect(card.rates).toEqual({ nearshore: 60000 });
    expect(card.sheet).toBe('2027 Rates');
  });

  it('explains what it needs when there is no rate card', async () => {
    await expect(readRateCard(csv('notes.csv', 'Hello,World\nfoo,bar\n'))).rejects.toThrow(/No rate card found/);
  });
});
