// Document text extraction.
//
// The agent runtime takes a text `message`, so uploaded RFP documents are
// converted to plain text here and folded into the prompt. Runs server-side
// because these parsers are Node-only and the files can be large.

import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';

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
  const isPlain = /\.(txt|md|csv)$/.test(lower) || type.startsWith('text/');

  try {
    let text;
    if (isPdf) text = await extractPdf(buffer);
    else if (isDocx) text = await extractDocx(buffer);
    else if (isPlain) text = buffer.toString('utf8');
    else {
      return { name, text: '', chars: 0, error: `Unsupported file type. Use PDF, DOCX, TXT, MD or CSV.` };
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
    return { name, text: trimmed, chars: trimmed.length };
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
    if (file.text) sections.push(`## Document: ${file.name}\n\n${file.text}`);
  }

  return { message: sections.join('\n\n---\n\n'), extracted };
}
