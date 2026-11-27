import { api } from '../api/client.js';
import { useAuth } from '../context/auth.js';
import { Card, ErrorText, Field, Form, useAction } from './ui.jsx';

const STATUSES = ['not_started', 'in_progress', 'blocked', 'done'];

export default function ActionBoard({ projectId, items, members, myRole, onChange }) {
  const { user } = useAuth();
  const action = useAction();
  const base = `/projects/${projectId}/actions`;

  const move = (item, status) =>
    action.run(async () => {
      await api(`${base}/${item._id}`, { method: 'PATCH', body: { status } });
      await onChange();
    });

  async function add(body) {
    await api(base, { method: 'POST', body });
    await onChange();
  }

  return (
    <Card title="Action items">
      <ErrorText error={action.error} />
      <div className="grid gap-3 sm:grid-cols-4">
        {STATUSES.map((status) => (
          <div key={status} className="rounded bg-gray-50 p-2">
            <h3 className="mb-2 text-xs font-semibold text-gray-600 uppercase">
              {status.replaceAll('_', ' ')}
            </h3>
            {items
              .filter((i) => i.status === status)
              .map((i) => (
                <div
                  key={i._id}
                  className="mb-2 rounded border border-gray-200 bg-white p-2 text-sm"
                >
                  <p>{i.title}</p>
                  <p className="text-xs text-gray-500">
                    {i.assigneeId?.name} · due {i.dueDate}
                    {i.carriedFromMeetingId && ' · carried over'}
                  </p>
                  {(myRole === 'lead' || i.assigneeId?._id === user.id) && (
                    <select
                      aria-label={`Status of ${i.title}`}
                      className="mt-1 w-full rounded border border-gray-300 text-xs"
                      value={i.status}
                      disabled={action.busy}
                      onChange={(e) => move(i, e.target.value)}
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replaceAll('_', ' ')}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
          </div>
        ))}
      </div>
      {['lead', 'member'].includes(myRole) && (
        <div className="mt-3">
          <Form onSubmit={add} submitLabel="Add action item" reset>
            <Field label="Task" name="title" required />
            <Field label="Assignee" name="assigneeId" as="select">
              {members
                .filter((m) => m.projectRole !== 'viewer')
                .map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
            </Field>
            <Field label="Due date" name="dueDate" type="date" required />
          </Form>
        </div>
      )}
    </Card>
  );
}
