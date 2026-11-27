import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '../api/client.js';
import Members from '../components/Members.jsx';
import Signing from '../components/Signing.jsx';
import Meetings from '../components/Meetings.jsx';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Field,
  Form,
  useAction,
  useLoad,
} from '../components/ui.jsx';

export default function Project() {
  const { projectId } = useParams();
  const base = `/projects/${projectId}`;
  const { data, error, reload } = useLoad(() => api(base), [base]);
  const action = useAction();
  const [editing, setEditing] = useState(false);

  if (!data) return error ? <ErrorText error={error} /> : <p>Loading…</p>;
  const { project, members, myRole } = data;
  const isLead = myRole === 'lead';
  const isDraft = project.status === 'draft';

  const post = (path) =>
    action.run(async () => {
      await api(`${base}/${path}`, { method: 'POST' });
      await reload();
    });

  async function save(form) {
    // Send only what changed.
    const changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => value !== project[key]),
    );
    if (isDraft) await api(base, { method: 'PATCH', body: changes });
    else await api(`${base}/amend`, { method: 'POST', body: { changes } });
    setEditing(false);
    await reload();
  }

  return (
    <>
      <Card
        title={project.title}
        actions={
          <>
            <Badge value={project.status} />
            {isLead && project.status !== 'completed' && (
              <Button variant="plain" onClick={() => setEditing(!editing)}>
                {editing ? 'Cancel' : isDraft ? 'Edit' : 'Amend'}
              </Button>
            )}
            {isLead && project.status === 'active' && (
              <Button disabled={action.busy} onClick={() => post('complete')}>
                Mark completed
              </Button>
            )}
            {isLead && isDraft && (
              <Button disabled={action.busy} onClick={() => post('request-signoff')}>
                Request sign-off
              </Button>
            )}
          </>
        }
      >
        <ErrorText error={action.error} />
        {editing ? (
          <Form
            onSubmit={save}
            submitLabel={isDraft ? 'Save' : 'Amend (everyone must sign again)'}
          >
            <Field label="Title" name="title" defaultValue={project.title} required />
            <Field
              label="Description"
              name="description"
              as="textarea"
              rows={5}
              defaultValue={project.description}
              required
            />
            <Field
              label="Final deadline"
              name="deadline"
              type="date"
              defaultValue={project.deadline}
              required
            />
          </Form>
        ) : (
          <>
            <p className="text-sm whitespace-pre-wrap">{project.description}</p>
            <p className="mt-2 text-sm text-gray-600">
              Deadline: {project.deadline} ({project.timezone}) · your role:{' '}
              {myRole ?? 'admin (read only)'}
            </p>
          </>
        )}
      </Card>
      {!isDraft && <Signing project={project} onChange={reload} />}
      {project.signedVersions.length > 0 && (
        <Meetings key={project.status} projectId={projectId} />
      )}
      {project.signedVersions.length > 0 && (
        <a className="block text-sm text-blue-700 underline" href={`/api${base}/pdf`}>
          Download signed project (PDF)
        </a>
      )}
      <Members
        projectId={projectId}
        members={members}
        editable={isLead && isDraft}
        onChange={reload}
      />
    </>
  );
}
