import { Link, useParams } from 'react-router';
import { api } from '../api/client.js';
import { useAuth } from '../context/auth.js';
import ActionBoard from '../components/ActionBoard.jsx';
import Minutes from '../components/Minutes.jsx';
import Report from '../components/Report.jsx';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Field,
  Form,
  formatDateTime,
  useAction,
  useLoad,
} from '../components/ui.jsx';

function LeadControls({ base, meeting, members, onChange }) {
  const action = useAction();
  const patch = async (body) => {
    await api(base, { method: 'PATCH', body });
    await onChange();
  };
  const scheduled = meeting.status === 'scheduled';
  return (
    <Card title="Lead controls">
      <ErrorText error={action.error} />
      <div className="space-y-3">
        <Field
          label="Scribe (writes the minutes)"
          as="select"
          value={meeting.scribeId ?? ''}
          onChange={(e) => action.run(() => patch({ scribeId: e.target.value || null }))}
        >
          <option value="">None</option>
          {members
            .filter((m) => m.projectRole !== 'viewer')
            .map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
        </Field>
        {scheduled && (
          <>
            <Form
              onSubmit={({ when }) =>
                patch({ scheduledAt: new Date(when).toISOString() })
              }
              submitLabel="Reschedule"
            >
              <Field label="New time" name="when" type="datetime-local" required />
            </Form>
            <Button
              variant="plain"
              disabled={action.busy}
              onClick={() => action.run(() => patch({ status: 'cancelled' }))}
            >
              Cancel meeting
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

function Checkins({ base, meeting, checkins, canSubmit, onChange }) {
  const { user } = useAuth();
  const mine = checkins.find((c) => c.userId?._id === user.id);
  return (
    <Card title="Check-ins">
      {checkins.length === 0 && <p className="text-sm">None submitted yet.</p>}
      <ul className="mb-3 space-y-2 text-sm">
        {checkins.map((c) => (
          <li key={c._id} className="rounded bg-gray-50 p-2">
            <strong>{c.userId?.name}</strong>
            <p>Done: {c.done || '—'}</p>
            <p>Blocked: {c.blocked || '—'}</p>
            <p>Next: {c.next || '—'}</p>
          </li>
        ))}
      </ul>
      {canSubmit && meeting.status === 'scheduled' && (
        <Form
          // Remount when a saved check-in arrives so the fields show it.
          key={mine?.submittedAt ?? 'new'}
          onSubmit={async (body) => {
            await api(`${base}/checkins/${user.id}`, { method: 'PUT', body });
            await onChange();
          }}
          submitLabel={mine ? 'Update my check-in' : 'Submit my check-in'}
        >
          {['done', 'blocked', 'next'].map((name) => (
            <Field
              key={name}
              label={name[0].toUpperCase() + name.slice(1)}
              name={name}
              as="textarea"
              rows={2}
              defaultValue={mine?.[name]}
            />
          ))}
        </Form>
      )}
    </Card>
  );
}

export default function Meeting() {
  const { projectId, meetingId } = useParams();
  const { user } = useAuth();
  const projectPath = `/projects/${projectId}`;
  const base = `${projectPath}/meetings/${meetingId}`;
  const { data, error, reload } = useLoad(
    () => Promise.all([api(projectPath), api(base)]).then(([p, m]) => ({ ...p, ...m })),
    [base],
  );

  if (!data) return error ? <ErrorText error={error} /> : <p>Loading…</p>;
  const { project, meeting, members, myRole, checkins, actionItems } = data;
  const isLead = myRole === 'lead';
  const canWrite =
    isLead || (myRole !== null && myRole !== 'viewer' && meeting.scribeId === user.id);

  return (
    <>
      <Link className="text-sm text-blue-700 underline" to={projectPath}>
        ← {project.title}
      </Link>
      <Card
        title={`Week ${meeting.weekNumber} meeting`}
        actions={<Badge value={meeting.status} />}
      >
        <p className="text-sm">{formatDateTime(meeting.scheduledAt)}</p>
      </Card>
      <Report base={base} isLead={isLead} />
      <Checkins
        base={base}
        meeting={meeting}
        checkins={checkins}
        canSubmit={['lead', 'member'].includes(myRole)}
        onChange={reload}
      />
      <ActionBoard
        projectId={projectId}
        items={actionItems}
        members={members}
        myRole={myRole}
        onChange={reload}
      />
      <Minutes
        base={base}
        meeting={meeting}
        members={members}
        canWrite={canWrite}
        onChange={reload}
      />
      {isLead && (
        <LeadControls base={base} meeting={meeting} members={members} onChange={reload} />
      )}
    </>
  );
}
