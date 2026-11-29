'use client';

import { usePortalRouter } from '@/components/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import { ChangePassword } from '@/components/change-password';
import { Loading } from '@/components/shared';
import { Sidebar } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { api, setScreenUser } from '@/lib/api';
import { AuthContext } from '@/lib/auth';
import { loadCore, loadProjectExtras } from '@/lib/todos';
import { portalOf, stripPortal } from '@/lib/portal';
import { WorkspaceContext } from '@/lib/workspace';
import { cn } from '@/lib/utils';

// Moving between pages reuses data this fresh instead of loading it again.
const CORE_FRESH_MS = 20_000;
const EXTRAS_FRESH_MS = 90_000;

export default function AppLayout({ children }) {
  const router = usePortalRouter();
  const fullPath = usePathname();
  const pathname = stripPortal(fullPath);
  const portal = portalOf(fullPath);
  const [user, setUser] = useState(null);
  const [core, setCore] = useState(null);
  const [extras, setExtras] = useState(null);
  const loadedAt = useRef({ core: 0, extras: 0 });
  const [error, setError] = useState('');
  // The path on which the phone menu was opened; navigating closes it.
  const [menuPath, setMenuPath] = useState(null);
  const menuOpen = menuPath === pathname;

  // The server enforces access; this only sends signed-out visitors to sign in.
  useEffect(() => {
    api('/auth/me')
      .then((data) => {
        setScreenUser(data.user.id);
        setUser(data.user);
      })
      .catch((err) => {
        // 403 here means this account belongs in the other section.
        if ([401, 403].includes(err.status)) router.replace('/login');
        else setError('Cannot reach the server. Is it running?');
      });
  }, [router]);

  // Coming back to this tab: if someone else signed in meanwhile, start again.
  useEffect(() => {
    if (!user) return undefined;
    const check = () => {
      if (document.hidden) return;
      api('/auth/me')
        .then((data) => {
          if (data.user.id !== user.id) window.location.assign(`/${portal}`);
        })
        .catch((err) => {
          if (err.status === 401) router.replace('/login');
        });
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [user, router, portal]);

  /** `force` after a change; otherwise only what has gone stale is loaded. */
  const refresh = useCallback(
    async (force = true) => {
      if (!user || user.mustChangePassword) return;
      const now = Date.now();
      const stale = (key, age) => force || now - loadedAt.current[key] > age;
      if (!stale('core', CORE_FRESH_MS) && !stale('extras', EXTRAS_FRESH_MS)) return;
      const needExtras = stale('extras', EXTRAS_FRESH_MS);
      loadedAt.current.core = now;
      if (needExtras) loadedAt.current.extras = now;
      try {
        const data = await loadCore();
        setCore(data);
        setError('');
        // The screen is already showing; fill in project details afterwards.
        if (needExtras) setExtras(await loadProjectExtras(data.projects, user));
      } catch (err) {
        loadedAt.current = { core: 0, extras: 0 };
        setError(err.message);
      }
    },
    [user],
  );

  useEffect(() => {
    refresh(false);
  }, [refresh, pathname]);
  // After any change, and once a minute while the tab is visible.
  useEffect(() => {
    let timer;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refresh(true), 250);
    };
    window.addEventListener('data-changed', changed);
    const every = setInterval(() => !document.hidden && refresh(false), 60_000);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('data-changed', changed);
      clearInterval(every);
    };
  }, [refresh]);

  if (user?.mustChangePassword) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-bold">Choose your own password</h1>
        <p className="text-muted-foreground">
          You signed in with a temporary password. Choose one that only you know. Until
          then nothing else opens.
        </p>
        <ChangePassword
          currentLabel="Temporary password"
          onDone={() => window.location.assign(`/${portal}`)}
        />
        <Button
          variant="link"
          className="px-0"
          onClick={() =>
            api('/auth/logout', { method: 'POST' }).then(() => router.replace('/login'))
          }
        >
          Sign out
        </Button>
      </main>
    );
  }

  if (!user || !core) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <Loading error={error} />
      </main>
    );
  }

  // A project channel fills the whole area and scrolls its own parts.
  const isChannel = /^\/projects\/[^/]+$/.test(pathname);

  return (
    <AuthContext.Provider value={{ user }}>
      <WorkspaceContext.Provider
        value={{
          ...core,
          todos: extras?.todos ?? [],
          tasks: extras?.tasks ?? [],
          extrasReady: Boolean(extras),
          error,
          refresh,
        }}
      >
        <div className="flex h-dvh bg-white">
          <div
            className={cn(
              'fixed inset-y-0 left-0 z-40 w-64 shrink-0 md:static md:block',
              menuOpen ? 'block' : 'hidden',
            )}
          >
            <Sidebar />
          </div>
          {menuOpen && (
            <button
              type="button"
              aria-label="Close menu"
              className="fixed inset-0 z-30 bg-black/40 md:hidden"
              onClick={() => setMenuPath(null)}
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b p-2 md:hidden">
              <Button variant="outline" size="sm" onClick={() => setMenuPath(pathname)}>
                <Menu /> Menu
              </Button>
            </div>
            <main key={pathname} className="min-h-0 flex-1 overflow-y-auto">
              {isChannel ? (
                children
              ) : (
                <div className="mx-auto max-w-3xl space-y-5 p-6">{children}</div>
              )}
            </main>
          </div>
        </div>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>
  );
}
