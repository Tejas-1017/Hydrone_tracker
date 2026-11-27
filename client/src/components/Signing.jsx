import { useEffect, useRef, useState } from 'react';
import SignaturePad from 'signature_pad';
import { api } from '../api/client.js';
import { useAuth } from '../context/auth.js';
import { Button, Card, ErrorText, Field, Form, useLoad } from './ui.jsx';
import { formatDateTime } from './ui.jsx';

function SignForm({ project, onSigned }) {
  const [type, setType] = useState('drawn');
  const canvas = useRef(null);
  const pad = useRef(null);

  useEffect(() => {
    if (type !== 'drawn') return undefined;
    pad.current = new SignaturePad(canvas.current);
    return () => pad.current.off();
  }, [type]);

  async function submit({ name }) {
    if (type === 'drawn' && pad.current.isEmpty()) {
      throw new Error('Draw your signature first');
    }
    await api(`/projects/${project._id}/signatures`, {
      method: 'POST',
      body: {
        type,
        signature: type === 'drawn' ? pad.current.toDataURL('image/png') : name,
        // The hash of the text on screen: the server rejects it if it changed.
        documentHash: project.documentHash,
      },
    });
    await onSigned();
  }

  return (
    <Form onSubmit={submit} submitLabel="Sign this document">
      <div className="flex gap-4 text-sm">
        {['drawn', 'typed'].map((option) => (
          <label key={option} className="flex gap-1">
            <input
              type="radio"
              checked={type === option}
              onChange={() => setType(option)}
            />
            {option === 'drawn' ? 'Draw' : 'Type my name'}
          </label>
        ))}
      </div>
      {type === 'drawn' ? (
        <div>
          <canvas
            ref={canvas}
            width={500}
            height={150}
            aria-label="Signature drawing area"
            className="max-w-full touch-none rounded border border-gray-400 bg-white"
          />
          <Button variant="plain" onClick={() => pad.current.clear()}>
            Clear
          </Button>
        </div>
      ) : (
        <Field label="Full name" name="name" required />
      )}
    </Form>
  );
}

export default function Signing({ project, onChange }) {
  const { user } = useAuth();
  const { data, error, reload } = useLoad(
    () => api(`/projects/${project._id}/signatures`),
    [project._id, project.revision, project.pendingSignerIds.length],
  );
  const mustSign =
    project.status === 'pending_signatures' && project.pendingSignerIds.includes(user.id);

  return (
    <Card title="Signatures">
      <p className="mb-2 text-xs break-all text-gray-500">
        Document hash (SHA-256): {project.documentHash}
      </p>
      <ErrorText error={error} />
      <ul className="mb-2 text-sm">
        {data?.signatures.map((s) => (
          <li key={s._id}>
            ✓ {s.userId?.name} — {formatDateTime(s.signedAt)} ({s.type})
          </li>
        ))}
      </ul>
      {project.status === 'pending_signatures' && (
        <p className="mb-2 text-sm">
          Waiting for {project.pendingSignerIds.length} signature(s).
        </p>
      )}
      {mustSign && (
        <SignForm
          project={project}
          onSigned={async () => {
            await reload();
            await onChange();
          }}
        />
      )}
    </Card>
  );
}
