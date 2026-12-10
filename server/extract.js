// Document text extraction.
//
// The agent runtime takes a text `message`, so uploaded RFP documents are
// converted to plain text here and folded into the prompt. Runs server-side
// because these parsers are Node-only and the files can be large.

import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import ExcelJS from 'exceljs';
import { parseCsv, profileWorkbooks, workbookToText } from '../shared/workbook.js';

// Guards against one oversized document blowing out the prompt. The agent has
// its own context limit, so sending more is wasted effort either way.
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_CHARS_PER_FILE = 60_000;

function truncate(text, name) {
  const clean = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (clean.length <= MAX_CHARS_PER_FILE) return clean;
  return `${clean.slice(0, MAX_CHARS_PER_FILE)}\n\n[...${name} truncated at ${MAX_CHARS_PER_FILE} characters]`;
}

async function extractPdf(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const { text } = await parser.getText();
    // pdf-parse inserts "-- 3 of 12 --" page separators; they add nothing to
    // the prompt and burn tokens on long documents.
    return (text ?? '').replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '');
  } finally {
    await parser.destroy();
  }
}

/** A cell's plain value: formulas give their result, rich text its text. */
function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return cellValue(v.text);
    return null;
  }
  return v;
}

/** An .xlsx/.xlsm workbook as a plain grid: { file, sheets: [{ name, rows }] }. */
async function readXlsx(buffer, name) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== 'visible') return;
    const rows = [];
    // Formula cells are the client's own calculations; they are never filled.
    const formulas = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      const out = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        out[c - 1] = cellValue(cell.value);
        if (cell.formula || cell.sharedFormula) formulas.push(`${r}:${c}`);
      });
      rows[r - 1] = out;
    });
    sheets.push({ name: ws.name, rows: Array.from(rows, (r) => r ?? []), formulas });
  });
  return { file: name, sheets };
}

async function extractDocx(buffer) {
  const { value } = await mammoth.extractRawText({ buffer });
  return value ?? '';
}

/**
 * Extract plain text from one uploaded document.
 *
 * @param {{name: string, type?: string, data: string}} file data is base64
 * @returns {Promise<{name: string, text: string, chars: number, error?: string}>}
 */
export async function extractFileText(file) {
  const { name = 'document', type = '', data } = file ?? {};

  if (typeof data !== 'string' || !data) {
    return { name, text: '', chars: 0, error: 'No file data received.' };
  }

  const buffer = Buffer.from(data, 'base64');
  if (buffer.length > MAX_FILE_BYTES) {
    return {
      name,
      text: '',
      chars: 0,
      error: `File is ${(buffer.length / 1024 / 1024).toFixed(1)}MB, over the ${MAX_FILE_BYTES / 1024 / 1024}MB limit.`,
    };
  }

  const lower = name.toLowerCase();
  const isPdf = type.includes('pdf') || lower.endsWith('.pdf');
  const isDocx = type.includes('wordprocessingml') || lower.endsWith('.docx');
  const isXlsx = /\.(xlsx|xlsm)$/.test(lower) || type.includes('spreadsheetml');
  const isCsv = lower.endsWith('.csv') || type === 'text/csv';
  const isPlain = /\.(txt|md)$/.test(lower) || (type.startsWith('text/') && !isCsv);

  if (lower.endsWith('.xls') && !isXlsx) {
    return { name, text: '', chars: 0, error: 'Old .xls workbooks are not supported. Save it as .xlsx and upload again.' };
  }

  try {
    let text;
    let workbook = null;
    if (isXlsx || isCsv) {
      workbook = isXlsx
        ? await readXlsx(buffer, name)
        : { file: name, sheets: [{ name: name.replace(/\.csv$/i, ''), rows: parseCsv(buffer.toString('utf8')) }] };
      text = workbookToText(workbook);
    } else if (isPdf) text = await extractPdf(buffer);
    else if (isDocx) text = await extractDocx(buffer);
    else if (isPlain) text = buffer.toString('utf8');
    else {
      return { name, text: '', chars: 0, error: `Unsupported file type. Use PDF, DOCX, XLSX, CSV, TXT or MD.` };
    }

    const trimmed = truncate(text, name);
    if (!trimmed) {
      return {
        name,
        text: '',
        chars: 0,
        // A scanned PDF parses fine but yields nothing - worth saying plainly.
        error: 'No text found. If this is a scanned document it needs OCR first.',
      };
    }
    return { name, text: trimmed, chars: trimmed.length, ...(workbook ? { workbook } : {}) };
  } catch (err) {
    return { name, text: '', chars: 0, error: `Could not read the file: ${err.message}` };
  }
}

/**
 * Build the agent prompt from notes plus extracted document text.
 *
 * @returns {Promise<{message: string, extracted: object[]}>}
 */
export async function buildPromptFromUpload({ notes = '', files = [] }) {
  const extracted = await Promise.all(files.map(extractFileText));

  const sections = [];
  if (notes.trim()) {
    sections.push(`## Conversational notes\n\n${notes.trim()}`);
  }

  for (const file of extracted) {
    if (!file.text) continue;
    if (file.workbook) {
      sections.push(
        `## Workbook: ${file.name}\n\nEach sheet is a table. "Row" is the Excel row number; the column letters are Excel columns.\n\n${file.text}`
      );
    } else {
      sections.push(`## Document: ${file.name}\n\n${file.text}`);
    }
  }

  // Structured fields from any workbooks, for the agents to read directly.
  const books = extracted.filter((f) => f.workbook).map((f) => f.workbook);
  const workbook = books.length ? profileWorkbooks(books) : null;
  if (workbook) {
    const json = JSON.stringify(workbook, null, 2);
    sections.push(
      '## Client workbook profile (structured)\n\n' +
        "Fields read from the client's workbook(s). Row numbers are Excel rows; use them when filling the client's pricing, SLA or transition templates.\n\n" +
        '```json\n' + json + '\n```'
    );
  }

  // The parsed grids stay server-side; only the profile goes back to the app.
  return {
    message: sections.join('\n\n---\n\n'),
    extracted: extracted.map(({ workbook: _grid, ...f }) => f),
    workbook,
  };
}
