// Shown when nobody is signed in. Dev sign-in only: pick a seeded user.
// Microsoft sign-in will replace this screen.

import { useEffect, useState } from 'react';
import { devUsers, signInAs } from '../data/session.js';

export default function SignIn({ devAuth, error }) {
  const [users, setUsers] = useState(null);
  const [problem, setProblem] = useState(error ?? null);

  useEffect(() => {
    if (!devAuth) return;
    devUsers()
      .then(setUsers)
      .catch((e) => setProblem(e.message));
  }, [devAuth]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">GEP</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Deal Cockpit</h1>
        {problem && <p className="mt-4 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{problem}</p>}
        {!devAuth && !problem && (
          <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Sign-in is not set up. Add <code className="font-mono">DEV_AUTH=on</code> to <code className="font-mono">.env.local</code> and
            restart <code className="font-mono">npm run dev:api</code>.
          </p>
        )}
        {devAuth && (
          <>
            <p className="mt-4 text-sm text-slate-600">Development sign-in: choose who you are.</p>
            <ul className="mt-3 space-y-2">
              {(users ?? []).map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => signInAs(u.id).catch((e) => setProblem(e.message))}
                    className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-4 py-3 text-left hover:border-brand-400 hover:bg-brand-50"
                  >
                    <span>
                      <span className="block text-sm font-semibold text-slate-900">{u.name}</span>
                      <span className="block text-xs text-slate-500">{u.email}</span>
                    </span>
                    <span className="text-xs text-slate-400">{u.role}</span>
                  </button>
                </li>
              ))}
              {users === null && !problem && <li className="text-sm text-slate-400">Loading users…</li>}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
