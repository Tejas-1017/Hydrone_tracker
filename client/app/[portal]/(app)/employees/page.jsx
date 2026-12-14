'use client';

import { Avatar } from '@/components/avatar';
import { InfoTip } from '@/components/info-tip';
import { useEffect, useState } from 'react';
import {
  Download,
  KeyRound,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api, fileUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { DESIGNATIONS, TEAMS, teamName } from '@/lib/labels';

// Form fields sit side by side instead of one long column.
const FORM_GRID = 'grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3';

const readDetails = (form) => ({
  name: form.name,
  phone: form.phone.replace(/[\s-]/g, ''),
  whatsappOptIn: form.whatsappOptIn === 'on',
  team: form.team ?? '',
  designation: form.designation ?? '',
});

function DetailFields({ values = {} }) {
  return (
    <>
      <Field label="Name" name="name" defaultValue={values.name} required />
      <Field
        label="Team"
        name="team"
        options={TEAMS}
        placeholder="Choose a team"
        defaultValue={values.team || undefined}
        required
      />
      <Field
        label="Designation"
        name="designation"
        options={[...new Set([...DESIGNATIONS, values.designation].filter(Boolean))].map(
          (d) => [d, d],
        )}
        placeholder="Choose a designation"
        defaultValue={values.designation || undefined}
        required
      />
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

const statusOf = (e) =>
  e.temporary ? 'Temporary password' : e.waiting ? 'Invite pending' : 'Active';

/** A compact card in a team column; clicking it opens details and actions. */
function EmployeeRow({ employee, onChange, onInvitation }) {
  const [open, setOpen] = useState(false);
  const [setting, setSetting] = useState(false);
  const [editing, setEditing] = useState(false);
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
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface-2 px-2.5 py-2 text-left transition duration-200 animate-in fade-in hover:border-brand-4/50 hover:bg-hover active:scale-[0.98]"
        >
          <Avatar name={employee.name} className="size-8 rounded-lg text-xs" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold">{employee.name}</span>
            <span className="block truncate text-xs text-brand-5">
              {employee.designation || 'No designation'}
            </span>
          </span>
          <span
            title={statusOf(employee)}
            className={cn(
              'size-2 shrink-0 rounded-full',
              employee.waiting ? 'bg-brand-6/50' : 'bg-ocean-cyan',
            )}
          />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="items-center gap-3 text-center">
          <Avatar name={employee.name} className="size-16 text-xl" />
          <DialogTitle className="text-xl font-bold">{employee.name}</DialogTitle>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {employee.designation && <Status label={employee.designation} tone="info" />}
            {teamName(employee.team) && <Status label={teamName(employee.team)} />}
            <Status
              label={statusOf(employee)}
              tone={employee.waiting ? 'warn' : 'good'}
            />
          </div>
        </DialogHeader>

        <dl className="divide-y divide-line rounded-xl border border-line bg-surface-2 text-sm">
          {[
            [Mail, 'Email', employee.email],
            [Phone, 'Phone', employee.phone || 'Not added'],
            [
              MessageCircle,
              'WhatsApp',
              employee.whatsappOptedOut
                ? 'Turned off by them'
                : employee.whatsappOptIn
                  ? 'On'
                  : 'Off',
            ],
          ].map(([Icon, label, value]) => (
            <div key={label} className="flex items-center gap-3 px-3.5 py-2.5">
              <Icon className="size-4 shrink-0 text-brand-5" />
              <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 flex-1 truncate text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>
            <Pencil /> {editing ? 'Close editing' : 'Edit details'}
          </Button>
          <Confirm
            trigger={
              <Button size="sm" variant="outline" disabled={action.busy}>
                <Send /> Test message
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
                <KeyRound /> {setting ? 'Close password' : 'Temporary password'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    const data = await api(`${base}/invite`, { method: 'POST' });
                    setOpen(false);
                    onInvitation(data.invitation);
                    toast.success('Invitation created');
                  })
                }
              >
                <Mail /> New invitation
              </Button>
              <Confirm
                trigger={
                  <Button size="sm" variant="outline" disabled={action.busy}>
                    <Trash2 /> Remove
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
        )}
        {editing && (
          <Form
            onSubmit={async (form) => {
              await api(base, { method: 'PATCH', body: readDetails(form) });
              setOpen(false);
              await onChange();
            }}
            submitLabel="Save"
            success="Saved"
          >
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <DetailFields values={employee} />
            </div>
          </Form>
        )}
      </DialogContent>
    </Dialog>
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

/** One column per team, side by side; people stack downwards and scroll. */
function TeamTable({ employees, renderRow }) {
  return (
    <div
      className="stagger grid min-h-0 flex-1 gap-4"
      style={{ gridTemplateColumns: `repeat(${TEAMS.length}, minmax(200px, 1fr))` }}
    >
      {TEAMS.map(([key, name]) => {
        const members = employees.filter((e) => e.team === key);
        return (
          <section
            key={key}
            className="flex min-h-0 flex-col rounded-2xl border border-line bg-surface"
          >
            <h2 className="flex items-center justify-between border-b border-line px-4 py-3 text-base font-bold">
              {name}
              <span className="grid min-w-7 place-items-center rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                {members.length}
              </span>
            </h2>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {members.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">Nobody yet</p>
              ) : (
                members.map(renderRow)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Directory() {
  const { data, error, reload } = useLoad(() => api('/employees'), []);
  const [adding, setAdding] = useState(false);
  const [invitation, setInvitation] = useState(null);
  if (!data) return <Loading error={error} />;

  return (
    <div className="flex h-[calc(100dvh-104px)] flex-col gap-3 overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Users className="size-7" />
          </span>
          <div>
            <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
              Employees
              <InfoTip>
                Their email and phone are used for work and meeting messages.
              </InfoTip>
            </h1>
            <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {data.employees.length > 0 && (
            <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
              <a href={fileUrl('/employees/sheet')}>
                <Download /> Download employee sheet
              </a>
            </Button>
          )}
          <Button
            size="lg"
            className="h-12 px-6 text-base"
            onClick={() => {
              setAdding(!adding);
              setInvitation(null);
            }}
          >
            <Plus /> {adding ? 'Close' : 'Add employee'}
          </Button>
        </div>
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
            <div className={FORM_GRID}>
              <Field label="Email" name="email" type="email" required />
              <DetailFields />
              <TemporaryPasswordField />
            </div>
          </Form>
        </div>
      )}
      <TeamTable
        employees={data.employees}
        renderRow={(e) => (
          <EmployeeRow
            key={`${e.id}:${e.name}:${e.phone}:${e.whatsappOptIn}:${e.team}:${e.designation}`}
            employee={e}
            onChange={reload}
            onInvitation={setInvitation}
          />
        )}
      />
    </div>
  );
}

export default function Employees() {
  const { user } = useAuth();
  if (user.globalRole !== 'admin' && !user.canAssignWork) {
    return <ErrorNote inline error="Only an admin can open this page." />;
  }
  return <Directory />;
}
