export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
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
