'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ClipboardCheck, Download, Hash } from 'lucide-react';
import { AssignTask } from '@/components/assign-task';
import { Feed } from '@/components/feed';
import {
  Confirm,
  ErrorNote,
  Field,
  Form,
  Loading,
  Status,
  Steps,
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
import { api } from '@/lib/api';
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

const STAGES = ['Write', 'Sign', 'Weekly work', 'Finished'];
const STAGE_OF = { draft: 0, pending_signatures: 1, active: 2, completed: 4 };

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
        <CardDescription>
          Deadline {formatDay(project.deadline)} ({project.timezone})
        </CardDescription>
        {isLead && project.status !== 'completed' && (
          <CardAction>
            <Button variant="outline" onClick={() => setEditing(!editing)}>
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
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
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
          <p className="leading-relaxed whitespace-pre-wrap">{project.description}</p>
        )}
        {project.signedVersions.length > 0 && (
          <Button asChild variant="outline" className="mt-4">
            <a href={`/api${base}/pdf`}>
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
      <p className="text-sm">
        No meetings. They start 7 days after the last signature and stop at the deadline.
      </p>
    );
  }
  return meetings.map((m) => (
    <Link
      key={m._id}
      href={`/projects/${projectId}/meetings/${m._id}`}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 hover:border-primary"
    >
      <span>
        <strong>Week {m.weekNumber}</strong>
        <span className="ml-3 text-sm text-muted-foreground">
          {formatDateTime(m.scheduledAt)}
        </span>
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
    <div className="space-y-4">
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
      {shown.length === 0 && <p className="text-sm">No tasks yet.</p>}
      {Object.entries(TASK_STATUS).map(([status, label]) => {
        const group = shown.filter((t) => t.status === status);
        if (!group.length) return null;
        return (
          <section key={status} className="space-y-2">
            <h2 className="text-sm font-semibold">
              {label} ({group.length})
            </h2>
            {group.map((task) => (
              <TaskRow
                key={task._id}
                task={task}
                projectId={projectId}
                canEdit={
                  !done &&
                  Boolean(myRole) &&
                  myRole !== 'viewer' &&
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
  const router = useRouter();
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

  let notice = null;
  if (status === 'draft') {
    notice = isLead
      ? 'This is a draft. Check the text and team, then send it for signing.'
      : 'The lead is still writing this project.';
  } else if (status === 'pending_signatures') {
    notice = mustSign
      ? 'Your signature is needed. Read the agreement and sign it.'
      : `Waiting for ${project.pendingSignerIds.length} signature(s).`;
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex h-full flex-col gap-0">
      <header className="space-y-2 border-b px-6 pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Hash className="size-5 text-muted-foreground" />
          <h1 className="text-xl font-bold">{project.title}</h1>
          <Status {...PROJECT_STATUS[status]} />
          <div className="ml-auto">
            {canAssign && (
              <AssignTask projectId={projectId} members={members} onAssigned={reload} />
            )}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          You are the {myRole ? ROLES[myRole].label : 'admin (read only)'} · due{' '}
          {formatDay(project.deadline)}
          {next && ` · next meeting ${formatDateTime(next.scheduledAt)}`}
        </p>
        {notice && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <span>{notice}</span>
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
        <TabsList>
          <TabsTrigger value="updates">Updates</TabsTrigger>
          <TabsTrigger value="tasks">
            Tasks ({actionItems.filter((t) => t.status !== 'done').length})
          </TabsTrigger>
          {hasMeetings && <TabsTrigger value="meetings">Meetings</TabsTrigger>}
          <TabsTrigger value="about">About</TabsTrigger>
        </TabsList>
        <ErrorNote error={error} />
      </header>

      <TabsContent value="updates" className="min-h-0 flex-1">
        <Feed
          projectId={projectId}
          canPost={Boolean(myRole) && myRole !== 'viewer'}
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
      <TabsContent value="tasks" className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <TaskBoard
          projectId={projectId}
          tasks={actionItems}
          myRole={myRole}
          done={status === 'completed'}
        />
      </TabsContent>
      {hasMeetings && (
        <TabsContent
          value="meetings"
          className="min-h-0 flex-1 space-y-2 overflow-y-auto px-6 py-4"
        >
          <MeetingList projectId={projectId} meetings={meetings} />
        </TabsContent>
      )}
      <TabsContent value="about" className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="max-w-3xl space-y-4">
          <Steps steps={STAGES} current={STAGE_OF[status]} />
          <Agreement project={project} isLead={isLead} onChange={reload} />
          {mustSign && (
            <SignCard key={project.documentHash} project={project} onSigned={reload} />
          )}
          {status !== 'draft' && <SignatureList project={project} members={members} />}
          <Team project={project} members={members} isLead={isLead} onChange={reload} />
          {isLead && isActive && (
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
          )}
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
