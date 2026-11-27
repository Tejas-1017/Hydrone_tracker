import { useCallback, useEffect, useState } from 'react';

const inputClass = 'w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm';

export function Card({ title, actions, children }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = 'primary', className = '', ...props }) {
  const styles = {
    primary: 'bg-blue-700 text-white hover:bg-blue-800',
    plain: 'border border-gray-300 bg-white hover:bg-gray-100',
  };
  return (
    <button
      type="button"
      className={`rounded px-3 py-1.5 text-sm disabled:opacity-50 ${styles[variant]} ${className}`}
      {...props}
    />
  );
}

export function Field({ label, as: Tag = 'input', children, ...props }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-gray-600">{label}</span>
      <Tag className={inputClass} {...props}>
        {children}
      </Tag>
    </label>
  );
}

export function Badge({ value }) {
  return (
    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
      {String(value).replaceAll('_', ' ')}
    </span>
  );
}

export function ErrorText({ error }) {
  return error ? (
    <p role="alert" className="my-2 text-sm text-red-700">
      {error}
    </p>
  ) : null;
}

/** A form whose submit shows server errors and blocks double submits. */
export function Form({ onSubmit, submitLabel, children, reset = false }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function handle(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      if (reset) form.reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={handle} className="space-y-3">
      {children}
      <ErrorText error={error} />
      <Button type="submit" variant="primary" disabled={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** Runs a button action and keeps its error. */
export function useAction() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { run, error, busy };
}

export function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: '' });
  // The caller lists the dependencies of `loader`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);
  const reload = useCallback(
    () =>
      load()
        .then((data) => setState({ data, error: '' }))
        .catch((err) => setState({ data: null, error: err.message })),
    [load],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

export const formatDateTime = (value) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
