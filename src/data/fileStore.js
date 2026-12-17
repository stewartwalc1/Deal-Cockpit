// A deal's intake documents (the client's workbook, the RFP files), kept on
// the server (deal_files) so the pricing response can be written back into
// the workbook and Triage can be re-run without uploading again.
//
// Files picked at intake arrive before the deal exists on the server, so they
// are held here and uploaded as soon as the deal has been created.

import { api } from './api.js';
import { dealMeta, onDealCreated } from './dealStore.js';

export const isWorkbookFile = (f) => /\.(xlsx|xlsm|csv)$/i.test(f?.name ?? '');

const pending = new Map(); // dealId -> File[]

const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

async function upload(dealId, files) {
  const body = { files: await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, data: await toBase64(f) }))) };
  await api(`/api/deals/${encodeURIComponent(dealId)}/files`, { method: 'POST', body });
  pending.delete(dealId);
}

onDealCreated((dealId) => {
  const files = pending.get(dealId);
  if (files) upload(dealId, files).catch((e) => console.warn('Could not keep the intake files for this deal:', e));
});

/** Store a deal's intake files. Failures are non-fatal (the run still works). */
export async function saveDealFiles(dealId, files) {
  const list = [...files];
  if (!list.length) return;
  pending.set(dealId, list);
  if (!dealMeta(dealId)?.saved) return; // uploaded once the deal is created
  try {
    await upload(dealId, list);
  } catch (e) {
    console.warn('Could not keep the intake files for this deal:', e);
  }
}

/** The deal's stored intake files as [{ name, type, blob }], or []. */
export async function getDealFiles(dealId) {
  const held = pending.get(dealId);
  if (held) return held.map((f) => ({ name: f.name, type: f.type, blob: f }));
  try {
    const base = `/api/deals/${encodeURIComponent(dealId)}/files`;
    const { files } = await api(base);
    return await Promise.all(
      files.map(async (f) => {
        const res = await fetch(`${base}/${encodeURIComponent(f.id)}`, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`Could not read ${f.name} (${res.status}).`);
        return { name: f.name, type: f.mime ?? '', blob: await res.blob() };
      })
    );
  } catch (e) {
    console.warn('Could not read the intake files for this deal:', e);
    return [];
  }
}

/** The stored intake files as File objects, ready to send again. */
export async function getDealUploads(dealId) {
  const files = await getDealFiles(dealId);
  return files.map((f) => new File([f.blob], f.name, { type: f.type }));
}
