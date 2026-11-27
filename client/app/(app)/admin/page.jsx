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
        <CardTitle className="text-lg">Who can create projects</CardTitle>
        <CardDescription>
          Whoever creates a project becomes its lead. Admins can always create.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.users.map((u) => (
          <label key={u.id} className="flex items-center gap-3 text-sm">
            <Checkbox
              checked={u.globalRole === 'admin' || u.canCreateProjects}
              disabled={u.globalRole === 'admin' || action.busy}
              onCheckedChange={(checked) =>
                action.run(async () => {
                  await api(`/users/${u.id}`, {
                    method: 'PATCH',
                    body: { canCreateProjects: checked === true },
                  });
                  await reload();
                }, 'Saved')
              }
            />
            <span>
              <strong>{u.name}</strong> · {u.email}
            </span>
          </label>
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
