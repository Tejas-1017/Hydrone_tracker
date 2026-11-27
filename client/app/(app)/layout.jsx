'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Loading, useAction } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { AuthContext } from '@/lib/auth';
import { cn } from '@/lib/utils';

export default function AppLayout({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const action = useAction();

  // The server enforces access; this only sends signed-out visitors to sign in.
  useEffect(() => {
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch((err) => {
        if (err.status === 401) router.replace('/login');
        else setError('Cannot reach the server. Is it running?');
      });
  }, [router]);

  if (!user) {
    return (
      <main className="mx-auto max-w-4xl p-4">
        <Loading error={error} />
      </main>
    );
  }

  const links = [
    ['/', 'Home'],
    ['/help', 'How it works'],
    ...(user.globalRole === 'admin' ? [['/admin', 'Access']] : []),
  ];

  return (
    <AuthContext.Provider value={{ user }}>
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/" className="font-bold">
            Project Tracker
          </Link>
          <nav className="flex gap-1">
            {links.map(([href, label]) => (
              <Button
                key={href}
                asChild
                variant="ghost"
                size="sm"
                className={cn(pathname === href && 'bg-slate-100 font-semibold')}
              >
                <Link href={href}>{label}</Link>
              </Button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span>
              Signed in as <strong>{user.name}</strong>
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  await api('/auth/logout', { method: 'POST' });
                  router.replace('/login');
                })
              }
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">{children}</main>
    </AuthContext.Provider>
  );
}
