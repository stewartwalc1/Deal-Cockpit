// Keeps each deal's intake documents in the browser (IndexedDB): the client's
// workbook, so the pricing response can be written into it, and the RFP
// documents, so Triage can be re-run without uploading them again.
//
// sessionStorage is too small for files, so they live here instead. Like the
// deal store, this is a prototype stand-in for a real backend.

const DB_NAME = 'gep-deal-cockpit-files';
const STORE = 'files';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result?.result ?? result);
    t.onerror = () => reject(t.error);
  });
}

export const isWorkbookFile = (f) => /\.(xlsx|xlsm|csv)$/i.test(f?.name ?? '');

/** Store a deal's intake files ({ name, type, blob }). Failures are non-fatal. */
export async function saveDealFiles(dealId, files) {
  const kept = files.map((f) => ({ name: f.name, type: f.type, blob: f }));
  if (!kept.length) return;
  try {
    await tx('readwrite', (s) => s.put(kept, dealId));
  } catch (e) {
    console.warn('Could not keep the workbook files for this deal:', e);
  }
}

/** The deal's stored intake files, or []. */
/** The stored intake files as File objects, ready to send again. */
export async function getDealUploads(dealId) {
  const files = await getDealFiles(dealId);
  return files.map((f) => new File([f.blob], f.name, { type: f.type }));
}

export async function getDealFiles(dealId) {
  try {
    const req = await tx('readonly', (s) => s.get(dealId));
    return Array.isArray(req) ? req : [];
  } catch {
    return [];
  }
}
