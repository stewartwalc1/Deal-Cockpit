import { useEffect, useState } from 'react';
import { currentUser, devUsers, signInAs, signOut } from '../../data/session.js';

/** Dev-only: switch to another seeded user to try the approval flow. */
function UserSwitcher() {
  const me = currentUser();
  const [users, setUsers] = useState([]);
  useEffect(() => {
    devUsers()
      .then(setUsers)
      .catch(() => setUsers([]));
  }, []);
  if (!me) return null;
  return (
    <div className="ml-auto flex items-center gap-2 text-sm">
      <span className="hidden text-slate-500 sm:inline">Signed in as</span>
      {users.length > 0 ? (
        <select
          value={me.id}
          onChange={(e) => signInAs(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-medium text-slate-800"
          aria-label="Switch user (development only)"
          title="Development only: switch user"
        >
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      ) : (
        <span className="font-medium text-slate-800">{me.name}</span>
      )}
      <button type="button" onClick={signOut} className="text-xs text-slate-500 hover:text-slate-800 hover:underline">
        Sign out
      </button>
    </div>
  );
}

export default function Header({ onMenuClick }) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <button
        type="button"
        onClick={onMenuClick}
        className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
        aria-label="Open navigation"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      <h1 className="text-lg font-semibold tracking-tight text-brand-900">GEP Deal Cockpit</h1>
      <UserSwitcher />
    </header>
  );
}
