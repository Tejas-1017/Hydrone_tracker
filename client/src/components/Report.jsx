import { useState } from 'react';
import { api } from '../api/client.js';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Field,
  Form,
  useAction,
  useLoad,
} from './ui.jsx';

const LISTS = [
  ['achievements', 'Achievements'],
  ['blockers', 'Blockers'],
  ['risks', 'Risks'],
  ['suggestedAgenda', 'Suggested agenda'],
];

function ReportBody({ content }) {
  return (
    <div className="space-y-3 text-sm">
      <p>
        <Badge value={content.status} />
      </p>
      <p>{content.summary}</p>
      {LISTS.map(([key, label]) => (
        <div key={key}>
          <h3 className="font-semibold">{label}</h3>
          {content[key].length ? (
            <ul className="list-disc pl-5">
              {content[key].map((text, i) => (
                <li key={i}>{text}</li>
              ))}
            </ul>
          ) : (
            <p className="text-gray-500">None</p>
          )}
        </div>
      ))}
      <div>
        <h3 className="font-semibold">Member highlights</h3>
        <ul className="list-disc pl-5">
          {content.memberHighlights.map((h, i) => (
            <li key={i}>
              {h.member}: {h.highlight}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Lists are edited as one entry per line.
function ReportEditor({ content, onSave }) {
  const toLines = (text) =>
    text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  async function save(form) {
    await onSave({
      ...content,
      summary: form.summary,
      status: form.status,
      ...Object.fromEntries(LISTS.map(([key]) => [key, toLines(form[key])])),
    });
  }
  return (
    <Form onSubmit={save} submitLabel="Save draft">
      <Field
        label="Summary"
        name="summary"
        as="textarea"
        rows={4}
        defaultValue={content.summary}
      />
      <Field label="Status" name="status" as="select" defaultValue={content.status}>
        {['on_track', 'at_risk', 'off_track'].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </Field>
      {LISTS.map(([key, label]) => (
        <Field
          key={key}
          label={`${label} (one per line)`}
          name={key}
          as="textarea"
          rows={3}
          defaultValue={content[key].join('\n')}
        />
      ))}
    </Form>
  );
}

export default function Report({ base, isLead }) {
  const url = `${base}/report`;
  const { data, error, reload } = useLoad(
    () =>
      api(url).catch((err) => {
        if (err.status === 404) return { report: null };
        throw err;
      }),
    [url],
  );
  const action = useAction();
  const [view, setView] = useState('report');
  const report = data?.report;

  const run = (path) =>
    action.run(async () => {
      await api(`${url}/${path}`, { method: 'POST' });
      setView('report');
      await reload();
    });

  return (
    <Card
      title="Progress report"
      actions={
        <>
          {report && <Badge value={report.status} />}
          {report && (
            <Button
              variant="plain"
              onClick={() => setView(view === 'source' ? 'report' : 'source')}
            >
              {view === 'source' ? 'Show report' : 'Source data'}
            </Button>
          )}
          {isLead && report?.status !== 'published' && (
            <Button
              variant="plain"
              disabled={action.busy}
              onClick={() => run('generate')}
            >
              {action.busy ? 'Working…' : report ? 'Regenerate' : 'Generate draft'}
            </Button>
          )}
          {isLead && report?.status === 'draft' && (
            <>
              <Button
                variant="plain"
                onClick={() => setView(view === 'edit' ? 'report' : 'edit')}
              >
                {view === 'edit' ? 'Cancel edit' : 'Edit'}
              </Button>
              <Button disabled={action.busy} onClick={() => run('publish')}>
                Publish
              </Button>
            </>
          )}
          {report?.status === 'published' && (
            <a className="text-sm text-blue-700 underline" href={`/api${base}/pdf`}>
              Download PDF
            </a>
          )}
        </>
      }
    >
      <ErrorText error={error || action.error} />
      {data && !report && (
        <p className="text-sm">
          {isLead
            ? 'No report yet. A draft is generated 24 hours before the meeting.'
            : 'No published report yet.'}
        </p>
      )}
      {report && (
        <p className="mb-2 text-xs text-gray-500">
          Written by {report.model}
          {report.editedBy && ', edited by a lead'}
        </p>
      )}
      {report && view === 'report' && <ReportBody content={report.generatedJson} />}
      {report && view === 'source' && (
        <pre className="overflow-auto rounded bg-gray-100 p-3 text-xs">
          {JSON.stringify(report.inputJson, null, 2)}
        </pre>
      )}
      {report && view === 'edit' && (
        <ReportEditor
          content={report.generatedJson}
          onSave={async (body) => {
            await api(url, { method: 'PUT', body });
            setView('report');
            await reload();
          }}
        />
      )}
    </Card>
  );
}
