'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Download } from 'lucide-react';
import {
  Confirm,
  ErrorNote,
  Field,
  Form,
  Loading,
  NextStep,
  Status,
  Steps,
  useAction,
  useLoad,
} from '@/components/shared';
import { SignCard, SignatureList } from '@/components/signing';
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
  formatDateTime,
  formatDay,
  meetingStatus,
} from '@/lib/labels';

const STAGES = ['Write', 'Sign', 'Weekly work', 'Finished'];
const STAGE_OF = { draft: 0, pending_signatures: 1, active: 2, completed: 4 };

function nextStepText(project, isLead, mustSign) {
  if (project.status === 'draft') {
    return isLead
      ? 'Check the text and add your team. When it is ready, send it for signing.'
      : 'The lead is still writing this project.';
  }
  if (project.status === 'pending_signatures') {
    const waiting = `Waiting for ${project.pendingSignerIds.length} signature(s). The project locks after the last one.`;
    return mustSign ? `${waiting} Yours is one of them: sign below.` : waiting;
  }
  if (project.status === 'active') {
    return 'The project is signed and locked. Open a meeting to check in, read the report or write minutes.';
  }
  return 'This project is finished. Everything stays available to read.';
}

function Overview({ project, isLead, onChange }) {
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

function Meetings({ projectId }) {
  const { data, error } = useLoad(
    () => api(`/projects/${projectId}/meetings`),
    [projectId],
  );
  if (!data) return <Loading error={error} />;
  const nextId = data.meetings.find((m) => meetingStatus(m).label === 'Upcoming')?._id;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Weekly meetings</CardTitle>
        <CardDescription>
          Pick a week to see its check-ins, report and minutes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <ErrorNote error={error} />
        {data.meetings.length === 0 && (
          <p className="text-sm">
            No meetings. They start 7 days after the last signature and stop at the
            deadline.
          </p>
        )}
        {data.meetings.map((m) => (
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
        ))}
      </CardContent>
    </Card>
  );
}

export default function ProjectPage() {
  const { projectId } = useParams();
  const { user } = useAuth();
  const base = `/projects/${projectId}`;
  const { data, error, reload } = useLoad(() => api(base), [base]);
  const action = useAction();
  const [tab, setTab] = useState(null);

  if (!data) return <Loading error={error} />;
  const { project, members, myRole } = data;
  const isLead = myRole === 'lead';
  const { status } = project;
  const hasMeetings = project.signedVersions.length > 0;
  const mustSign =
    status === 'pending_signatures' && project.pendingSignerIds.includes(user.id);
  const current = tab ?? (status === 'active' ? 'meetings' : 'overview');

  const post = (path, success) =>
    action.run(async () => {
      await api(`${base}/${path}`, { method: 'POST' });
      setTab(null);
      await reload();
    }, success);

  let leadAction = null;
  if (isLead && status === 'draft') {
    leadAction = (
      <Confirm
        trigger={<Button disabled={action.busy}>Send for signing</Button>}
        title="Send this project for signing?"
        description="Editing the draft stops here. Any later change means everyone signs again."
        confirmLabel="Send for signing"
        onConfirm={() => post('request-signoff', 'Sent for signing')}
      />
    );
  } else if (isLead && status === 'active') {
    leadAction = (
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
    );
  }

  return (
    <>
      <Link href="/" className="text-sm text-primary hover:underline">
        ← All projects
      </Link>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{project.title}</h1>
          <Status {...PROJECT_STATUS[status]} />
        </div>
        <p className="text-sm text-muted-foreground">
          Your role: {myRole ? ROLES[myRole].label : 'Admin (read only)'}
        </p>
        <Steps steps={STAGES} current={STAGE_OF[status]} />
      </div>
      <NextStep action={leadAction}>{nextStepText(project, isLead, mustSign)}</NextStep>

      <Tabs value={current} onValueChange={setTab} className="space-y-3">
        <TabsList>
          <TabsTrigger value="overview">Agreement</TabsTrigger>
          {hasMeetings && <TabsTrigger value="meetings">Meetings</TabsTrigger>}
          <TabsTrigger value="team">Team ({members.length})</TabsTrigger>
          {status !== 'draft' && <TabsTrigger value="signatures">Signatures</TabsTrigger>}
        </TabsList>
        <TabsContent value="overview" className="space-y-4">
          <Overview project={project} isLead={isLead} onChange={reload} />
          {mustSign && (
            <SignCard
              key={project.documentHash}
              project={project}
              onSigned={async () => {
                setTab(null);
                await reload();
              }}
            />
          )}
        </TabsContent>
        {hasMeetings && (
          <TabsContent value="meetings">
            <Meetings key={status} projectId={projectId} />
          </TabsContent>
        )}
        <TabsContent value="team">
          <Team project={project} members={members} isLead={isLead} onChange={reload} />
        </TabsContent>
        {status !== 'draft' && (
          <TabsContent value="signatures">
            <SignatureList project={project} members={members} />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
