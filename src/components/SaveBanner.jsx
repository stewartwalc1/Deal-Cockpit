// A visible notice when a deal could not be saved to the server.

import { useSyncExternalStore } from 'react';
import { currentSaveError, retrySave, storeVersion, subscribe } from '../data/dealStore.js';

export default function SaveBanner() {
  useSyncExternalStore(subscribe, storeVersion);
  const error = currentSaveError();
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800 sm:px-6">
      <span className="min-w-0 flex-1">{error.message}</span>
      {!error.conflict && (
        <button type="button" onClick={retrySave} className="rounded-md border border-rose-300 bg-white px-3 py-1 text-xs font-semibold hover:bg-rose-100">
          Try again
        </button>
      )}
      <button type="button" onClick={() => window.location.reload()} className="rounded-md bg-rose-700 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-800">
        Reload
      </button>
    </div>
  );
}
