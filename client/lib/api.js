import { portalOf } from './portal';

const currentPortal = () => portalOf(window.location.pathname);

/** A download address that names this section. */
export const fileUrl = (path) =>
  typeof window === 'undefined' || !currentPortal()
    ? `/api${path}`
    : `/api${path}?portal=${currentPortal()}`;

// The user this tab is showing.
let screenUser = null;
export const setScreenUser = (id) => {
  screenUser = id;
};

export async function api(path, { method = 'GET', body, portal } = {}) {
  const section = portal ?? currentPortal();
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(section && { 'X-Portal': section }),
      // Not for /auth: that is how the tab finds out who is signed in.
      ...(screenUser && !path.startsWith('/auth') && { 'X-Screen-User': screenUser }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.details?.reason === 'user_changed')
      window.location.assign(section ? `/${section}` : '/');
    const fields = Object.entries(data?.details?.fieldErrors ?? {})
      .map(([key, messages]) => `${key}: ${messages.join(', ')}`)
      .join('; ');
    const error = new Error(
      [data?.error ?? `Request failed (${res.status})`, fields]
        .filter(Boolean)
        .join(' — '),
    );
    error.status = res.status;
    throw error;
  }
  // Lets the sidebar refresh its counts after any change.
  if (method !== 'GET' && !path.endsWith('/messages')) {
    window.dispatchEvent(new Event('data-changed'));
  }
  return data;
}

/** Like api(), but a missing item is null instead of an error. */
export const apiOrNull = (path) =>
  api(path).catch((err) => {
    if (err.status === 404) return null;
    throw err;
  });
