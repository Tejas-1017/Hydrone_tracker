import { useEffect, useState } from 'react';
import { getHealth } from '../api/health.js';

export default function Home() {
  const [status, setStatus] = useState('checking…');

  useEffect(() => {
    getHealth()
      .then((body) => setStatus(body.status))
      .catch(() => setStatus('unreachable'));
  }, []);

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">Project Tracker</h1>
      <p className="mt-2 text-gray-600">API status: {status}</p>
    </main>
  );
}
