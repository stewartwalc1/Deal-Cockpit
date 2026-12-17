// The signed-in user, and the dev-only sign-in used until Microsoft sign-in
// replaces it. Only signInAs() is dev-specific.

import { api, ApiError } from './api.js';
import { hydrateDeals } from './dealStore.js';

let user = null;

/** The signed-in user ({ id, name, email, role }), or null. */
export const currentUser = () => user;

/**
 * Load the user and their deals before the app renders.
 * @returns {Promise<{ user: object|null, devAuth: boolean, error?: string }>}
 */
export async function bootstrap() {
  try {
    ({ user } = await api('/api/me'));
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return { user: null, devAuth: err.payload?.devAuth !== false };
    return { user: null, devAuth: false, error: err.message };
  }
  const { deals } = await api('/api/deals');
  hydrateDeals(deals);
  return { user, devAuth: true };
}

/** Users that can be picked on the dev sign-in screen and switcher. */
export async function devUsers() {
  return (await api('/api/dev/users')).users;
}

/** Dev sign-in as another user, then reload so everything is loaded as them. */
export async function signInAs(userId) {
  await api(`/api/dev/login?user=${encodeURIComponent(userId)}`);
  window.location.reload();
}

export async function signOut() {
  await api('/api/dev/logout', { method: 'POST' });
  window.location.reload();
}

/** Typeahead for the approver picker. */
export async function searchUsers(q) {
  return (await api(`/api/users?q=${encodeURIComponent(q)}`)).users;
}

export async function approvalsWaitingOnMe() {
  return (await api('/api/approvals/mine')).approvals;
}
