'use client';

import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  Confirm,
  ErrorNote,
  Field,
  Form,
  Loading,
  Status,
  useAction,
  useLoad,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const readDetails = (form) => ({
  name: form.name,
  phone: form.phone.replace(/[\s-]/g, ''),
  whatsappOptIn: form.whatsappOptIn === 'on',
});

function DetailFields({ values = {} }) {
  return (
    <>
      <Field label="Name" name="name" defaultValue={values.name} required />
      <Field
        label="Phone number (for WhatsApp)"
        name="phone"
        type="tel"
        placeholder="+91 99999 99999"
        hint="Start with + and the country code. Optional."
        defaultValue={values.phone}
      />
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          name="whatsappOptIn"
          defaultChecked={values.whatsappOptIn}
          disabled={values.whatsappOptedOut}
        />
        <span>
          {values.whatsappOptedOut
            ? 'This person turned WhatsApp off.'
            : 'This person has agreed to receive WhatsApp messages from this app'}
        </span>
      </label>
    </>
  );
}

const TemporaryPasswordField = ({ required }) => (
  <Field
    label={required ? 'New temporary password' : 'Temporary password (optional)'}
    name="password"
    type="text"
    autoComplete="off"
    minLength={8}
    required={required}
    hint={
      required
        ? 'At least 8 characters. Use a different one for each person.'
        : 'At least 8 characters, different for each person. Give it to them yourself; they must change it at first sign-in. Leave empty to send a set-password link instead.'
    }
  />
);

/** What happened to the invitation, and the link only if nothing delivered it. */
function Invitation({ invitation }) {
  if (!invitation) return null;
  if (invitation.temporary) {
    return (
      <div className="space-y-1 rounded-lg bg-brand-5/10 ring-1 ring-brand-5/20 p-3 text-sm text-brand-5">
        <p>
          <strong>Now give the employee these three things:</strong> the sign-in address,
          their email and the temporary password you typed. They will then choose their
          own password.
        </p>
        <p className="break-all">Address: {invitation.address}</p>
        <p className="break-all">Email: {invitation.email}</p>
        <p>
          {invitation.sent.length
            ? `The address and email were also accepted for sending by ${invitation.sent.join(' and ')}. The password was not sent.`
            : 'No message was sent.'}
        </p>
      </div>
    );
  }
  if (!invitation.link) {
    return (
      <p className="rounded-lg bg-brand-5/10 ring-1 ring-brand-5/20 p-3 text-sm text-brand-5">
        The invitation was accepted for sending by {invitation.sent.join(' and ')}. Ask
        them to check that it arrived.
      </p>
    );
  }
  return (
    <div className="space-y-2 rounded-lg bg-brand-6/10 ring-1 ring-brand-6/20 p-3 text-sm text-brand-6">
      <p>
        <strong>The invitation was not sent</strong>
        {invitation.failed.length
          ? ` (${invitation.failed.join(' and ')} failed)`
          : ' (no email or WhatsApp is available for this person)'}
        . Give this link to the employee only. It works once, for 72 hours, and sets their
        password.
      </p>
      <p className="rounded bg-surface-2 p-2 break-all">{invitation.link}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          navigator.clipboard
            .writeText(invitation.link)
            .then(() => toast.success('Link copied'))
        }
      >
        Copy link
      </Button>
    </div>
  );
}

function EmployeeRow({ employee, onChange, onInvitation }) {
  const [editing, setEditing] = useState(false);
  const [setting, setSetting] = useState(false);
  const action = useAction();
  const base = `/employees/${employee.id}`;

  const test = () =>
    action.run(async () => {
      const { sent, failed } = await api(`${base}/test-message`, { method: 'POST' });
      if (failed.length) throw new Error(`${failed.join(' and ')} failed.`);
      if (!sent.length) {
        throw new Error(
          'Nothing was sent: email or WhatsApp is not set up, or this person has not agreed to WhatsApp.',
        );
      }
      toast.success(`Accepted for sending by ${sent.join(' and ')}`);
    });

  return (
    <div className="space-y-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{employee.name}</p>
        <Status
          label={
            employee.temporary
              ? 'Temporary password, not changed yet'
              : employee.waiting
                ? 'Has not set a password yet'
                : 'Active'
          }
          tone={employee.waiting ? 'warn' : 'good'}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        {employee.email} · {employee.phone || 'no phone number'} · WhatsApp{' '}
        {employee.whatsappOptIn ? 'on' : 'off'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>
          {editing ? 'Close' : 'Edit'}
        </Button>
        <Confirm
          trigger={
            <Button size="sm" variant="outline" disabled={action.busy}>
              Send test message
            </Button>
          }
          title={`Send a real test message to ${employee.name}?`}
          description="It goes by email and WhatsApp, where these are set up and agreed."
          confirmLabel="Send"
          onConfirm={test}
        />
        {employee.waiting && (
          <>
            <Button size="sm" variant="outline" onClick={() => setSetting(!setting)}>
              {setting ? 'Close password' : 'Set temporary password'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  const data = await api(`${base}/invite`, { method: 'POST' });
                  onInvitation(data.invitation);
                })
              }
            >
              New invitation
            </Button>
            <Confirm
              trigger={
                <Button size="sm" variant="outline" disabled={action.busy}>
                  Remove
                </Button>
              }
              title={`Remove ${employee.name}?`}
              description="Possible only if they have no work, meetings or projects."
              confirmLabel="Remove"
              onConfirm={() =>
                action.run(async () => {
                  await api(base, { method: 'DELETE' });
                  await onChange();
                }, 'Removed')
              }
            />
          </>
        )}
      </div>
      {setting && employee.waiting && (
        <div className="rounded-lg bg-surface-2 p-3">
          <Form
            onSubmit={async (form) => {
              await api(`${base}/temporary-password`, {
                method: 'POST',
                body: { password: form.password },
              });
              setSetting(false);
              await onChange();
            }}
            submitLabel="Set password"
            success="Temporary password set. Give it to the employee."
          >
            <TemporaryPasswordField required />
          </Form>
        </div>
      )}
      {editing && (
        <div className="rounded-lg bg-surface-2 p-3">
          <Form
            onSubmit={async (form) => {
              await api(base, { method: 'PATCH', body: readDetails(form) });
              setEditing(false);
              await onChange();
            }}
            submitLabel="Save"
            success="Saved"
          >
            <DetailFields values={employee} />
          </Form>
        </div>
      )}
    </div>
  );
}

const MESSAGE_STATES = {
  pending: ['Waiting for the laptop', 'warn'],
  sending: ['Sending', 'warn'],
  sent: ['Sent', 'good'],
  failed: ['Failed', 'bad'],
  blocked: ['Not sent: WhatsApp is off', 'bad'],
  expired: ['Not sent: waited over 6 hours', 'bad'],
};

/** Online only: is the laptop that sends WhatsApp connected? */
function WhatsAppStatus() {
  const { data, reload } = useLoad(() => api('/employees/whatsapp'), []);
  useEffect(() => {
    const timer = setInterval(reload, 15_000);
    return () => clearInterval(timer);
  }, [reload]);
  if (!data?.relay) return null;
  const [label, tone] = !data.laptopOnline
    ? ['Laptop not connected', 'bad']
    : data.whatsappReady
      ? ['Ready to send', 'good']
      : ['Laptop connected, WhatsApp is not', 'warn'];

  return (
    <div className="space-y-2 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">WhatsApp</p>
        <Status label={label} tone={tone} />
      </div>
      <p className="text-muted-foreground">
        {data.whatsappReady
          ? 'Messages are sent from the laptop within a few seconds.'
          : 'On the laptop, start Docker Desktop and open start-whatsapp. Messages wait up to 6 hours.'}
        {data.waiting > 0 && ` Waiting now: ${data.waiting}.`}
      </p>
      {data.recent.length > 0 && (
        <details>
          <summary className="cursor-pointer">Latest messages</summary>
          <ul className="mt-2 space-y-1">
            {data.recent.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {m.name} · {new Date(m.createdAt).toLocaleString()}
                </span>
                <Status
                  label={MESSAGE_STATES[m.status][0]}
                  tone={MESSAGE_STATES[m.status][1]}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Directory() {
  const { data, error, reload } = useLoad(() => api('/employees'), []);
  const [adding, setAdding] = useState(false);
  const [invitation, setInvitation] = useState(null);
  if (!data) return <Loading error={error} />;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Employees</h1>
          <p className="text-muted-foreground">
            Their email and phone are used for work and meeting messages.
          </p>
        </div>
        <Button
          onClick={() => {
            setAdding(!adding);
            setInvitation(null);
          }}
        >
          <Plus /> {adding ? 'Close' : 'Add employee'}
        </Button>
      </div>
      <WhatsAppStatus />
      <Invitation invitation={invitation} />
      {adding && (
        <div className="rounded-2xl border border-line bg-surface-2 p-4">
          <Form
            onSubmit={async (form) => {
              const result = await api('/employees', {
                method: 'POST',
                body: {
                  ...readDetails(form),
                  email: form.email.trim(),
                  ...(form.password && { password: form.password }),
                },
              });
              setInvitation(result.invitation);
              setAdding(false);
              await reload();
            }}
            submitLabel="Add employee"
            success="Employee added"
          >
            <Field label="Email" name="email" type="email" required />
            <DetailFields />
            <TemporaryPasswordField />
          </Form>
        </div>
      )}
      {data.employees.length === 0 && <p className="text-sm">No employees yet.</p>}
      {data.employees.map((e) => (
        <EmployeeRow
          key={`${e.id}:${e.name}:${e.phone}:${e.whatsappOptIn}`}
          employee={e}
          onChange={reload}
          onInvitation={setInvitation}
        />
      ))}
    </>
  );
}

export default function Employees() {
  const { user } = useAuth();
  if (user.globalRole !== 'admin' && !user.canAssignWork) {
    return <ErrorNote error="Only an admin can open this page." />;
  }
  return <Directory />;
}
