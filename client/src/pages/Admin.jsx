import { api } from '../api/client.js';
import { Card, ErrorText, useAction, useLoad } from '../components/ui.jsx';

export default function Admin() {
  const { data, error, reload } = useLoad(() => api('/users'), []);
  const action = useAction();

  const toggle = (u) =>
    action.run(async () => {
      await api(`/users/${u.id}`, {
        method: 'PATCH',
        body: { canCreateProjects: !u.canCreateProjects },
      });
      await reload();
    });

  return (
    <Card title="Who can create projects">
      <ErrorText error={error || action.error} />
      {data?.users.map((u) => (
        <label key={u.id} className="flex items-center gap-2 py-1 text-sm">
          <input
            type="checkbox"
            checked={u.globalRole === 'admin' || u.canCreateProjects}
            disabled={u.globalRole === 'admin' || action.busy}
            onChange={() => toggle(u)}
          />
          {u.name} ({u.email})
        </label>
      ))}
    </Card>
  );
}
