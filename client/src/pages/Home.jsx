import { Link, useNavigate } from 'react-router';
import { api } from '../api/client.js';
import { useAuth } from '../context/auth.js';
import { Badge, Card, ErrorText, Field, Form, useLoad } from '../components/ui.jsx';

export default function Home() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, error } = useLoad(() => api('/projects'), []);
  const canCreate = user.globalRole === 'admin' || user.canCreateProjects;

  async function create(body) {
    const { project } = await api('/projects', { method: 'POST', body });
    navigate(`/projects/${project._id}`);
  }

  return (
    <>
      <Card title="Projects">
        <ErrorText error={error} />
        {data?.projects.length === 0 && <p className="text-sm">No projects yet.</p>}
        <ul className="divide-y divide-gray-100">
          {data?.projects.map((p) => (
            <li key={p._id} className="flex justify-between gap-2 py-2">
              <Link className="text-blue-700 underline" to={`/projects/${p._id}`}>
                {p.title}
              </Link>
              <span className="text-sm text-gray-600">
                due {p.deadline} <Badge value={p.status} />
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {canCreate && (
        <Card title="New project">
          <Form onSubmit={create} submitLabel="Create project">
            <Field label="Title" name="title" required />
            <Field
              label="Description"
              name="description"
              as="textarea"
              rows={4}
              required
            />
            <Field label="Final deadline" name="deadline" type="date" required />
            <Field
              label="Time zone"
              name="timezone"
              defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}
              required
            />
          </Form>
        </Card>
      )}
    </>
  );
}
