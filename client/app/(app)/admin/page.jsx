'use client';

import { ErrorNote, Loading, useAction, useLoad } from '@/components/shared';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function UserList() {
  const { data, error, reload } = useLoad(() => api('/users'), []);
  const action = useAction();
  if (!data) return <Loading error={error} />;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Who can do what</CardTitle>
        <CardDescription>
          Whoever creates a project becomes its lead. Admins can always create.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.users.map((u) => (
          <div key={u.id} className="space-y-2 rounded-lg border p-3 text-sm">
            <p>
              <strong>{u.name}</strong> · {u.email}
            </p>
            <div className="flex flex-wrap gap-4">
              {[
                ['canAssignWork', 'Boss: can assign work'],
                ['canCreateProjects', 'Can create projects'],
              ].map(([flag, label]) => (
                <label key={flag} className="flex items-center gap-2">
                  <Checkbox
                    checked={u.globalRole === 'admin' || Boolean(u[flag])}
                    disabled={u.globalRole === 'admin' || action.busy}
                    onCheckedChange={(checked) =>
                      action.run(async () => {
                        await api(`/users/${u.id}`, {
                          method: 'PATCH',
                          body: { [flag]: checked === true },
                        });
                        await reload();
                      }, 'Saved')
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default function Admin() {
  const { user } = useAuth();
  if (user.globalRole !== 'admin')
    return <ErrorNote error="Only admins can open this page." />;
  return <UserList />;
}
