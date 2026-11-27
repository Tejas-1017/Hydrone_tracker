import { Link, Outlet } from 'react-router';
import { api } from '../api/client.js';
import { useAuth } from '../context/auth.js';
import { Button } from './ui.jsx';

export default function Layout() {
  const { user, setUser } = useAuth();
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 p-4">
          <Link to="/" className="font-semibold">
            Project Tracker
          </Link>
          <div className="flex items-center gap-3 text-sm">
            {user.globalRole === 'admin' && <Link to="/admin">Users</Link>}
            <span>{user.name}</span>
            <Button
              variant="plain"
              onClick={async () => {
                await api('/auth/logout', { method: 'POST' });
                setUser(null);
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 p-4">
        <Outlet />
      </main>
    </div>
  );
}
