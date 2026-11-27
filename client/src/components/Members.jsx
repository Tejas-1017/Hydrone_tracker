import { api } from '../api/client.js';
import { Button, Card, ErrorText, Field, Form, useAction } from './ui.jsx';

const ROLES = ['lead', 'member', 'approver', 'viewer'];

export default function Members({ projectId, members, editable, onChange }) {
  const action = useAction();

  async function add({ email, projectRole, mustSign }) {
    await api(`/projects/${projectId}/members`, {
      method: 'POST',
      body: { email, projectRole, mustSign: mustSign === 'on' },
    });
    await onChange();
  }

  const remove = (userId) =>
    action.run(async () => {
      await api(`/projects/${projectId}/members/${userId}`, { method: 'DELETE' });
      await onChange();
    });

  return (
    <Card title="Members">
      <ErrorText error={action.error} />
      <ul className="mb-3 divide-y divide-gray-100 text-sm">
        {members.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-2 py-2">
            <span>
              {m.name} · {m.projectRole}
              {m.mustSign && ' · must sign'}
            </span>
            {editable && (
              <Button variant="plain" onClick={() => remove(m.userId)}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Form onSubmit={add} submitLabel="Add member" reset>
          <Field label="Registered email" name="email" type="email" required />
          <Field label="Role" name="projectRole" as="select" defaultValue="member">
            {ROLES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Field>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" name="mustSign" /> Must sign
          </label>
        </Form>
      )}
    </Card>
  );
}
