'use client';

import { usePortalRouter } from '@/components/link';
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import { Loading } from '@/components/shared';
import { Sidebar } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { api, setScreenUser } from '@/lib/api';
import { AuthContext } from '@/lib/auth';
import { loadWorkspace } from '@/lib/todos';
import { portalOf, stripPortal } from '@/lib/portal';
import { WorkspaceContext } from '@/lib/workspace';
import { cn } from '@/lib/utils';

export default function AppLayout({ children }) {
  const router = usePortalRouter();
  const fullPath = usePathname();
  const pathname = stripPortal(fullPath);
  const portal = portalOf(fullPath);
  const [user, setUser] = useState(null);
  const [workspace, setWorkspace] = useState(null);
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

  const refresh = useCallback(() => {
    if (!user) return;
    loadWorkspace(user)
      .then((data) => {
        setWorkspace(data);
        setError('');
      })
      .catch((err) => setError(err.message));
  }, [user]);

  // Refresh counts on navigation, after any change and once a minute.
  useEffect(() => {
    refresh();
  }, [refresh, pathname]);
  useEffect(() => {
    window.addEventListener('data-changed', refresh);
    const timer = setInterval(() => !document.hidden && refresh(), 60_000);
    return () => {
      window.removeEventListener('data-changed', refresh);
      clearInterval(timer);
    };
  }, [refresh]);

  if (!user || !workspace) {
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
      <WorkspaceContext.Provider value={{ ...workspace, error, refresh }}>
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
