'use client';

import { Suspense, useState } from 'react';
import Link, { usePortalRouter } from '@/components/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  Download,
  Flag,
  Globe,
  Hash,
  Info,
  Pencil,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { AssignTask } from '@/components/assign-task';
import { Feed } from '@/components/feed';
import { Facts, InfoPill, Roadmap } from '@/components/project-overview';
import { ProjectSetup } from '@/components/project-setup';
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
import { SignCard, SignatureList } from '@/components/signing';
import { TaskRow } from '@/components/task-row';
import { Team } from '@/components/team';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, fileUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  PROJECT_STATUS,
  ROLES,
  TASK_STATUS,
  formatDateTime,
  formatDay,
  hasStarted,
  meetingStatus,
} from '@/lib/labels';
import { useWorkspace } from '@/lib/workspace';

function Agreement({ project, isLead, onChange }) {
  const base = `/projects/${project._id}`;
  const [editing, setEditing] = useState(false);
  const isDraft = project.status === 'draft';

  async function save(form) {
    const changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => value !== project[key]),
    );
    if (isDraft) await api(base, { method: 'PATCH', body: changes });
    else await api(`${base}/amend`, { method: 'POST', body: { changes } });
    setEditing(false);
    await onChange();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>The agreement</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-2.5 py-0.5 text-xs font-medium text-brand-6 ring-1 ring-line">
            <CalendarDays className="size-3.5 text-brand-5" />
            Deadline {formatDay(project.deadline)}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-2.5 py-0.5 text-xs font-medium text-brand-6 ring-1 ring-line">
            <Globe className="size-3.5 text-brand-5" />
            {project.timezone}
          </span>
        </CardDescription>
        {isLead && project.status !== 'completed' && (
          <CardAction>
            <Button variant="outline" size="sm" onClick={() => setEditing(!editing)}>
              {!editing && <Pencil />}
              {editing ? 'Cancel' : isDraft ? 'Edit' : 'Change signed text'}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {editing ? (
          <Form
            onSubmit={save}
            submitLabel={isDraft ? 'Save' : 'Save and ask everyone to sign again'}
            success="Saved"
          >
            {!isDraft && (
              <p className="rounded-xl bg-brand-3/10 p-3 text-sm text-brand-6 ring-1 ring-brand-4/25">
                Saving a change cancels the current signatures. Everyone must sign again.
              </p>
            )}
            <Field
              label="Project name"
              name="title"
              defaultValue={project.title}
              required
            />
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
              defaultValue={project.deadline}
              required
            />
          </Form>
        ) : (
          <div className="rounded-2xl border-l-4 border-brand-4/70 bg-surface-2 p-4 text-[15px] leading-7 whitespace-pre-wrap text-foreground">
            {project.description}
          </div>
        )}
        {project.signedVersions.length > 0 && (
          <Button asChild variant="outline" className="mt-4">
            <a href={fileUrl(`${base}/pdf`)}>
              <Download /> Download signed copy (PDF)
            </a>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function MeetingList({ projectId, meetings }) {
  const nextId = meetings.find((m) => meetingStatus(m).label === 'Upcoming')?._id;
  if (meetings.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-edge p-8 text-center text-brand-6/80">
        No meetings. They start 7 days after the last signature and stop at the deadline.
      </p>
    );
  }
  return meetings.map((m) => (
    <Link
      key={m._id}
      href={`/projects/${projectId}/meetings/${m._id}`}
      className={`group flex flex-wrap items-center gap-4 rounded-2xl border bg-surface-2 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-brand-4/40 hover:shadow-md shadow-black/15 ${
        m._id === nextId ? 'border-brand-4/50 bg-surface-2' : 'border-line'
      }`}
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-4 to-brand-2 text-sm font-bold text-white shadow-md shadow-black/15">
        W{m.weekNumber}
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-base">Week {m.weekNumber}</strong>
        <span className="text-sm text-brand-6/80">{formatDateTime(m.scheduledAt)}</span>
      </span>
      <span className="flex gap-2">
        {m._id === nextId && <Status label="Next" tone="info" />}
        <Status {...meetingStatus(m)} />
      </span>
    </Link>
  ));
}

function TaskBoard({ projectId, tasks, myRole, done }) {
  const { user } = useAuth();
  const [mineOnly, setMineOnly] = useState(false);
  const shown = tasks.filter((t) => !mineOnly || t.assigneeId?._id === user.id);
  return (
    <div className="space-y-5">
      <div className="flex gap-2">
        {[
          [false, 'Everyone'],
          [true, 'Only mine'],
        ].map(([value, label]) => (
          <Button
            key={label}
            size="sm"
            variant={mineOnly === value ? 'default' : 'outline'}
            aria-pressed={mineOnly === value}
            onClick={() => setMineOnly(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {shown.length === 0 && (
        <p className="rounded-2xl border border-dashed border-edge p-8 text-center text-brand-6/80">
          No tasks yet.
        </p>
      )}
      {Object.entries(TASK_STATUS).map(([status, label]) => {
        const group = shown.filter((t) => t.status === status);
        if (!group.length) return null;
        return (
          <section key={status} className="space-y-2.5">
            <h2 className="flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-brand-6/60 uppercase">
              {label}
              <span className="rounded-full bg-brand-3/25 px-2 py-0.5 text-[11px] text-brand-6">
                {group.length}
              </span>
            </h2>
            {group.map((task) => (
              <TaskRow
                key={task._id}
                task={task}
                projectId={projectId}
                canEdit={
                  !done &&
                  Boolean(myRole) &&
                  (myRole === 'lead' || task.assigneeId?._id === user.id)
                }
                onChange={() => {}}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Channel() {
  const { projectId } = useParams();
  const requested = useSearchParams().get('tab');
  const router = usePortalRouter();
  const { user } = useAuth();
  const { tasks: myTasks } = useWorkspace();
  const base = `/projects/${projectId}`;
  const { data, error, reload } = useLoad(async () => {
    const [detail, meetings, actions] = await Promise.all([
      api(base),
      api(`${base}/meetings`),
      api(`${base}/actions`),
    ]);
    return { ...detail, ...meetings, ...actions };
    // `myTasks` changes after any task update, which reloads the task list.
  }, [base, myTasks]);
  const action = useAction();

  if (!data) {
    return (
      <div className="p-6">
        <Loading error={error} />
      </div>
    );
  }
  const { project, members, myRole, meetings, actionItems } = data;
  const { status } = project;
  const isLead = myRole === 'lead';
  const isActive = status === 'active';
  const mustSign =
    status === 'pending_signatures' && project.pendingSignerIds.includes(user.id);
  const canAssign = isActive && ['lead', 'member'].includes(myRole);
  const next = meetings.find((m) => m.status === 'scheduled' && !hasStarted(m));
  const hasMeetings = project.signedVersions.length > 0;

  const defaultTab = ['draft', 'pending_signatures'].includes(status)
    ? 'about'
    : 'updates';
  const allowed = ['updates', 'about', 'tasks', ...(hasMeetings ? ['meetings'] : [])];
  const tab = allowed.includes(requested) ? requested : defaultTab;
  const setTab = (value) => router.replace(`${base}?tab=${value}`, { scroll: false });

  const post = (path, success) =>
    action.run(async () => {
      await api(`${base}/${path}`, { method: 'POST' });
      await reload();
    }, success);

  // A draft is a set-up job: lead it step by step instead of showing a dashboard.
  if (status === 'draft' && isLead) {
    return (
      <ProjectSetup
        project={project}
        members={members}
        onChange={reload}
        onSend={() => post('request-signoff', 'Sent for signing')}
        busy={action.busy}
      />
    );
  }

  let notice = null;
  if (status === 'draft') {
    notice = isLead
      ? 'This is a draft. Check the text and team, then send it for signing.'
      : 'The admin is still writing this project.';
  } else if (status === 'pending_signatures') {
    notice = mustSign
      ? 'Your signature is needed. Read the agreement and sign it.'
      : `Waiting for ${project.pendingSignerIds.length} signature(s).`;
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex h-full flex-col gap-0">
      <header className="border-b border-line bg-surface/70 px-6 pt-4 pb-3">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ocean-cyan/15 ring-1 ring-ocean-cyan/30">
            <Hash className="size-5 text-ice-1" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight">{project.title}</h1>
              <Status {...PROJECT_STATUS[status]} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <InfoPill icon={myRole ? UserRound : ShieldCheck}>
                You are the {myRole ? ROLES[myRole].label : 'admin (read only)'}
              </InfoPill>
              <InfoPill icon={CalendarDays}>Due {formatDay(project.deadline)}</InfoPill>
              {next && (
                <InfoPill icon={CalendarClock}>
                  Next meeting {formatDateTime(next.scheduledAt)}
                </InfoPill>
              )}
            </div>
          </div>
          <div className="ml-auto">
            {canAssign && (
              <AssignTask projectId={projectId} members={members} onAssigned={reload} />
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <TabsList>
            <TabsTrigger value="updates">Updates</TabsTrigger>
            <TabsTrigger value="tasks">
              Tasks ({actionItems.filter((t) => t.status !== 'done').length})
            </TabsTrigger>
            {hasMeetings && <TabsTrigger value="meetings">Meetings</TabsTrigger>}
            <TabsTrigger value="about">About</TabsTrigger>
          </TabsList>
          {notice && (
            <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-3 rounded-xl border border-ocean-cyan/25 bg-ocean-cyan/[0.07] px-3.5 py-2">
              <Info className="size-[18px] shrink-0 text-brand-5" />
              <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
                {notice}
              </span>
              {mustSign && tab !== 'about' && (
                <Button size="sm" onClick={() => setTab('about')}>
                  Read and sign
                </Button>
              )}
              {isLead && status === 'draft' && (
                <Confirm
                  trigger={
                    <Button size="sm" disabled={action.busy}>
                      Send for signing
                    </Button>
                  }
                  title="Send this project for signing?"
                  description="Editing the draft stops here. Any later change means everyone signs again."
                  confirmLabel="Send for signing"
                  onConfirm={() => post('request-signoff', 'Sent for signing')}
                />
              )}
            </div>
          )}
        </div>
        <ErrorNote error={error} />
      </header>

      <TabsContent value="updates" className="min-h-0 flex-1">
        <Feed
          projectId={projectId}
          canPost={Boolean(myRole)}
          actions={
            isActive && next && ['lead', 'member'].includes(myRole) ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`${base}/meetings/${next._id}?tab=checkins`}>
                  <ClipboardCheck /> Week {next.weekNumber} check-in
                </Link>
              </Button>
            ) : null
          }
        />
      </TabsContent>
      <TabsContent value="tasks" className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-5xl">
          <TaskBoard
            projectId={projectId}
            tasks={actionItems}
            myRole={myRole}
            done={status === 'completed'}
          />
        </div>
      </TabsContent>
      {hasMeetings && (
        <TabsContent
          value="meetings"
          className="min-h-0 flex-1 overflow-y-auto px-6 py-5"
        >
          <div className="mx-auto max-w-5xl space-y-3">
            <MeetingList projectId={projectId} meetings={meetings} />
          </div>
        </TabsContent>
      )}
      <TabsContent value="about" className="min-h-0 flex-1 overflow-hidden px-6 py-4">
        <div className="stagger mx-auto flex h-full w-full max-w-[1500px] flex-col gap-4">
          <Roadmap status={status} />
          <Facts
            project={project}
            members={members}
            meetings={meetings}
            hasMeetings={hasMeetings}
          />
          <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2">
            <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
              <Agreement project={project} isLead={isLead} onChange={reload} />
              {mustSign && (
                <SignCard
                  key={project.documentHash}
                  project={project}
                  onSigned={reload}
                />
              )}
              {status !== 'draft' && (
                <SignatureList project={project} members={members} />
              )}
            </div>
            <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
              <Team
                project={project}
                members={members}
                isLead={isLead}
                onChange={reload}
              />
              {isLead && isActive && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Flag className="size-5 text-brand-5" /> Finish this project
                    </CardTitle>
                    <CardDescription>
                      Future meetings are removed. This cannot be undone.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Confirm
                      trigger={
                        <Button variant="outline" disabled={action.busy}>
                          Mark project finished
                        </Button>
                      }
                      title="Mark this project finished?"
                      description="Future meetings are removed. This cannot be undone."
                      confirmLabel="Finish project"
                      onConfirm={() => post('complete', 'Project finished')}
                    />
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}

export default function ProjectPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Channel />
    </Suspense>
  );
}
