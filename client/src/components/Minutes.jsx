import { api } from '../api/client.js';
import { Card, ErrorText, Field, Form, formatDateTime, useLoad } from './ui.jsx';

export default function Minutes({ base, meeting, canWrite, members, onChange }) {
  const url = `${base}/minutes`;
  const { data, error, reload } = useLoad(() => api(url), [url]);
  const minutes = data?.minutes;
  const started = new Date(meeting.scheduledAt) <= new Date();
  const open = started && ['scheduled', 'missed'].includes(meeting.status);

  async function submit(form) {
    const item = form.actionTitle.trim();
    await api(url, {
      method: 'POST',
      body: {
        content: form.content,
        decisions: form.decisions
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        actionItems: item
          ? [{ title: item, assigneeId: form.assigneeId, dueDate: form.dueDate }]
          : [],
      },
    });
    await reload();
    await onChange();
  }

  async function addendum(form) {
    await api(`${url}/addenda`, { method: 'POST', body: form });
    await reload();
  }

  return (
    <Card title={minutes ? 'Minutes (locked)' : 'Minutes'}>
      <ErrorText error={error} />
      {minutes && (
        <div className="space-y-2 text-sm">
          <p className="text-gray-500">
            {minutes.writtenBy?.name} · {formatDateTime(minutes.submittedAt)}
          </p>
          <p className="whitespace-pre-wrap">{minutes.content}</p>
          <ul className="list-disc pl-5">
            {minutes.decisions.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          {minutes.addenda.map((a, i) => (
            <p key={i} className="border-l-4 border-gray-300 pl-2">
              Addendum — {a.writtenBy?.name}, {formatDateTime(a.at)}: {a.text}
            </p>
          ))}
          {canWrite && (
            <Form onSubmit={addendum} submitLabel="Add addendum" reset>
              <Field label="Correction" name="text" as="textarea" rows={2} required />
            </Form>
          )}
        </div>
      )}
      {data && !minutes && !(canWrite && open) && (
        <p className="text-sm">
          {started
            ? 'No minutes. Only the scribe or a lead can submit them.'
            : 'Minutes open once the meeting has started.'}
        </p>
      )}
      {data && !minutes && canWrite && open && (
        <Form onSubmit={submit} submitLabel="Submit and lock minutes">
          <Field label="What happened" name="content" as="textarea" rows={4} required />
          <Field label="Decisions (one per line)" name="decisions" as="textarea" />
          <Field label="New action item (optional)" name="actionTitle" />
          <Field label="Assignee" name="assigneeId" as="select">
            {members
              .filter((m) => m.projectRole !== 'viewer')
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
          </Field>
          <Field
            label="Due date (needed with an action item)"
            name="dueDate"
            type="date"
          />
        </Form>
      )}
    </Card>
  );
}
