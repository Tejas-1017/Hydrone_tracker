'use client';

import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  FileText,
  Hash,
  Plus,
  Rocket,
  Send,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import Link, { usePortalRouter } from '@/components/link';
import { Avatar } from '@/components/avatar';
import { Confirm, ErrorNote, Field, Form, Status, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/lib/api';
import { CHOOSABLE_ROLES, ROLES, formatDay } from '@/lib/labels';
import { cn } from '@/lib/utils';

const STEPS = [
  { key: 'details', title: 'Project details', icon: FileText },
  { key: 'team', title: 'Team', icon: Users },
  { key: 'send', title: 'Review and send', icon: Rocket },
];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** A navy panel with a numbered heading, used for each step. */
function Panel({ icon: Icon, title, hint, children }) {
  return (
    <section className="rounded-3xl border border-line bg-surface p-6 animate-in duration-500 fade-in slide-in-from-bottom-2">
      <div className="mb-5 flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ocean-cyan/15 ring-1 ring-ocean-cyan/30">
          <Icon className="size-6 text-brand-5" />
        </span>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
          {hint && <p className="mt-1 text-[15px] text-brand-6/80">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------ step 1 */
function DetailsStep({ project, onSaved }) {
  const base = `/projects/${project._id}`;
  async function save(form) {
    const changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => value !== project[key]),
    );
    if (Object.keys(changes).length) {
      await api(base, { method: 'PATCH', body: changes });
    }
    await onSaved();
  }
  return (
    <Panel
      icon={FileText}
      title="Project details"
      hint="This is the text everyone will read and sign, so be clear."
    >
      <Form onSubmit={save} submitLabel="Save and continue">
        <Field label="Project name" name="title" defaultValue={project.title} required />
        <Field
          label="What is the project about?"
          name="description"
          multiline
          rows={6}
          defaultValue={project.description}
          required
        />
        <Field
          label="Final deadline"
          name="deadline"
          type="date"
          min={today()}
          defaultValue={project.deadline}
          hint="Meetings happen every week until this date."
          required
        />
      </Form>
    </Panel>
  );
}

/* ------------------------------------------------------------ step 2 */
function TeamStep({ project, members, onChange, onBack, onNext }) {
  const base = `/projects/${project._id}`;
  const { data, error } = useLoad(() => api('/assignments/people'), []);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [mustSign, setMustSign] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const inProject = new Set(members.map((m) => m.email));
  const available = (data?.people ?? []).filter((p) => !inProject.has(p.email));

  async function run(task) {
    setBusy(true);
    setProblem('');
    try {
      await task();
      await onChange();
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }

  const add = () =>
    run(async () => {
      await api(`${base}/members`, {
        method: 'POST',
        body: { email, projectRole: role, mustSign },
      });
      setEmail('');
    });
  const remove = (m) =>
    run(() => api(`${base}/members/${m.userId}`, { method: 'DELETE' }));

  const signers = members.filter((m) => m.mustSign).length;

  return (
    <Panel
      icon={Users}
      title="Who is on this project?"
      hint="Pick people who already have an account. Everyone marked “must sign” has to sign before work starts."
    >
      <div className="space-y-6">
        {/* Add a person */}
        <div className="rounded-2xl border border-line bg-surface-2 p-4">
          <p className="mb-3 text-sm font-semibold tracking-wide text-brand-6/80 uppercase">
            Add a person
          </p>
          <ErrorNote error={error || problem} />
          {data && available.length === 0 ? (
            <p className="text-[15px] text-brand-6/80">
              Everyone you have added is already here.{' '}
              <Link
                href="/employees"
                className="font-semibold text-brand-5 hover:underline"
              >
                Add more people in Employees
              </Link>
              .
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <Select value={email} onValueChange={setEmail}>
                <SelectTrigger className="w-full" aria-label="Person">
                  <SelectValue placeholder="Choose a person…" />
                </SelectTrigger>
                <SelectContent>
                  {available.map((p) => (
                    <SelectItem key={p.id} value={p.email}>
                      {p.name} ({p.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="w-full" aria-label="Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHOOSABLE_ROLES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {ROLES[value].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-2.5 text-[15px] sm:col-span-1">
                <Checkbox
                  checked={mustSign}
                  onCheckedChange={(v) => setMustSign(v === true)}
                />
                Must sign the project
              </label>
              <Button
                onClick={add}
                disabled={!email || busy}
                className="sm:justify-self-end"
              >
                <Plus /> Add to project
              </Button>
            </div>
          )}
          <p className="mt-3 text-sm text-brand-6/60">{ROLES[role].help}.</p>
        </div>

        {/* Who is here */}
        <div>
          <p className="mb-3 text-sm font-semibold tracking-wide text-brand-6/80 uppercase">
            On this project ({members.length})
          </p>
          <ul className="max-h-[34vh] space-y-2.5 overflow-y-auto pr-1">
            {members.map((m) => (
              <li
                key={m.userId}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3 transition-colors hover:border-brand-4/40"
              >
                <Avatar name={m.name} className="size-11" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[15px] font-semibold">{m.name}</p>
                    <Status
                      label={ROLES[m.projectRole].label}
                      tone={m.projectRole === 'lead' ? 'info' : 'neutral'}
                    />
                    {m.mustSign && <Status label="Must sign" tone="warn" />}
                  </div>
                  <p className="truncate text-sm text-brand-6/60">{m.email}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => remove(m)}
                  aria-label={`Remove ${m.name}`}
                  className="text-brand-6/80 hover:text-foreground"
                >
                  <UserMinus /> Remove
                </Button>
              </li>
            ))}
          </ul>
          {signers === 0 && (
            <p className="mt-3 text-sm text-brand-6">
              At least one person must sign. Tick “Must sign” for someone.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between pt-2">
          <Button variant="outline" onClick={onBack}>
            <ArrowLeft /> Back
          </Button>
          <Button onClick={onNext}>
            Continue <ArrowRight />
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------ step 3 */
function SendStep({ project, members, checks, onBack, onSend, busy, goTo }) {
  // The "recommended" check never blocks sending.
  const ready = checks.filter((c) => !c.soft).every((c) => c.ok);
  const signers = members.filter((m) => m.mustSign);
  return (
    <Panel
      icon={Rocket}
      title="Review and send"
      hint="Check everything once. After you send it, any change means everyone signs again."
    >
      <div className="space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface-2 p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold tracking-wide text-brand-6/80 uppercase">
                Details
              </p>
              <button
                type="button"
                onClick={() => goTo(0)}
                className="text-sm font-semibold text-brand-5 hover:underline"
              >
                Edit
              </button>
            </div>
            <p className="text-lg font-bold">{project.title}</p>
            <p className="mt-1 line-clamp-4 text-[15px] leading-6 whitespace-pre-wrap text-brand-6/80">
              {project.description}
            </p>
            <p className="mt-3 flex items-center gap-2 text-sm font-medium text-brand-6">
              <CalendarDays className="size-4 text-brand-5" />
              Deadline {formatDay(project.deadline)}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface-2 p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold tracking-wide text-brand-6/80 uppercase">
                Team
              </p>
              <button
                type="button"
                onClick={() => goTo(1)}
                className="text-sm font-semibold text-brand-5 hover:underline"
              >
                Edit
              </button>
            </div>
            <ul className="space-y-2">
              {members.map((m) => (
                <li key={m.userId} className="flex items-center gap-2.5">
                  <Avatar name={m.name} className="size-8 text-xs" />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                    {m.name}
                  </span>
                  {m.mustSign && <Status label="Signs" tone="warn" />}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-brand-6/80">
              {signers.length} {signers.length === 1 ? 'person has' : 'people have'} to
              sign.
            </p>
          </div>
        </div>

        {/* What happens next */}
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            ['1', 'Everyone signs', 'Each person marked “must sign” reads and signs.'],
            [
              '2',
              'The project locks',
              'After the last signature the text can no longer change quietly.',
            ],
            [
              '3',
              'Weekly work begins',
              'Meetings start 7 days later and run until the deadline.',
            ],
          ].map(([n, title, text]) => (
            <li key={n} className="rounded-2xl border border-line bg-surface-2 p-4">
              <span className="mb-2 grid size-7 place-items-center rounded-full bg-surface-3 text-sm font-bold text-ice-1">
                {n}
              </span>
              <p className="font-semibold">{title}</p>
              <p className="mt-0.5 text-sm text-brand-6/60">{text}</p>
            </li>
          ))}
        </ol>

        {/* Checklist */}
        <ul className="space-y-2">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-3 text-[15px]">
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full',
                  c.ok
                    ? 'bg-ocean-cyan text-[#04121c]'
                    : 'bg-hover text-brand-6/60 ring-1 ring-edge',
                )}
              >
                {c.ok ? (
                  <Check className="size-4" />
                ) : (
                  <span className="size-1.5 rounded-full bg-current" />
                )}
              </span>
              <span className={c.ok ? 'text-foreground' : 'text-brand-6/60'}>
                {c.label}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-between pt-2">
          <Button variant="outline" onClick={onBack}>
            <ArrowLeft /> Back
          </Button>
          <Confirm
            trigger={
              <Button size="lg" disabled={!ready || busy}>
                <Send /> Send for signing
              </Button>
            }
            title="Send this project for signing?"
            description="Editing the draft stops here. Any later change means everyone signs again."
            confirmLabel="Send for signing"
            onConfirm={onSend}
          />
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------ the page */
export function ProjectSetup({ project, members, onChange, onSend, busy }) {
  const router = usePortalRouter();
  const [step, setStep] = useState(0);

  const hasDeadline = project.deadline > today();
  const signers = members.filter((m) => m.mustSign).length;
  const others = members.filter((m) => m.projectRole !== 'lead').length;
  const checks = [
    {
      label: 'Name and description are written',
      ok: Boolean(project.title.trim() && project.description.trim()),
    },
    { label: 'The deadline is in the future', ok: hasDeadline },
    { label: 'At least one person must sign', ok: signers > 0 },
    {
      label: 'Someone besides you is on the team (recommended)',
      ok: others > 0,
      soft: true,
    },
  ].map((c) => ({ ...c }));
  const required = checks.filter((c) => !c.soft);
  const gate = [...required, ...checks.filter((c) => c.soft)];
  const done = [
    required[0].ok && required[1].ok,
    required[2].ok,
    required.every((c) => c.ok),
  ];
  const summaries = [
    `Due ${formatDay(project.deadline)}`,
    `${members.length} ${members.length === 1 ? 'person' : 'people'}, ${signers} to sign`,
    done[2] ? 'Ready to send' : 'Not ready yet',
  ];

  async function deleteDraft() {
    await api(`/projects/${project._id}`, { method: 'DELETE' });
    window.dispatchEvent(new Event('data-changed'));
    router.replace('/');
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-ocean-cyan/15 ring-1 ring-ocean-cyan/30">
            <Hash className="size-7 text-brand-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold tracking-wide text-brand-5 uppercase">
              Set up your project
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold tracking-tight">{project.title}</h1>
              <Status label="Draft" tone="neutral" />
            </div>
          </div>
          <div className="ml-auto">
            <Confirm
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-brand-6/80 hover:text-foreground"
                >
                  <Trash2 /> Delete draft
                </Button>
              }
              title="Delete this draft?"
              description="The draft and its team list are removed. This cannot be undone."
              confirmLabel="Delete draft"
              onConfirm={deleteDraft}
            />
          </div>
        </header>

        <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Steps */}
          <nav
            aria-label="Setup steps"
            className="rounded-3xl border border-line bg-surface p-5 lg:sticky lg:top-0"
          >
            <div className="mb-4">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-brand-6">Setup progress</span>
                <span className="text-brand-6/80">
                  {done.filter(Boolean).length} of {STEPS.length}
                </span>
              </div>
              <Progress value={(done.filter(Boolean).length / STEPS.length) * 100} />
            </div>
            <ol className="space-y-1.5">
              {STEPS.map(({ key, title, icon: Icon }, i) => {
                const active = step === i;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => setStep(i)}
                      aria-current={active ? 'step' : undefined}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-all duration-200',
                        active
                          ? 'bg-ocean-cyan/10 ring-1 ring-ocean-cyan/30'
                          : 'hover:bg-surface-3',
                      )}
                    >
                      <span
                        className={cn(
                          'grid size-10 shrink-0 place-items-center rounded-full ring-1 transition-colors',
                          done[i] &&
                            !active &&
                            'bg-ocean-cyan text-[#04121c] ring-ocean-cyan',
                          active && 'bg-ocean-cyan/15 text-ice-1 ring-2 ring-ocean-cyan',
                          !done[i] && !active && 'bg-hover text-brand-6/80 ring-edge',
                        )}
                      >
                        {done[i] && !active ? (
                          <Check className="size-5" />
                        ) : (
                          <Icon className="size-[18px]" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15px] font-semibold">
                          {i + 1}. {title}
                        </span>
                        <span className="block truncate text-sm text-brand-6/60">
                          {summaries[i]}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {/* Active step */}
          <div key={step}>
            {step === 0 && (
              <DetailsStep
                project={project}
                onSaved={async () => {
                  await onChange();
                  setStep(1);
                }}
              />
            )}
            {step === 1 && (
              <TeamStep
                project={project}
                members={members}
                onChange={onChange}
                onBack={() => setStep(0)}
                onNext={() => setStep(2)}
              />
            )}
            {step === 2 && (
              <SendStep
                project={project}
                members={members}
                checks={gate}
                onBack={() => setStep(1)}
                onSend={onSend}
                busy={busy}
                goTo={setStep}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
