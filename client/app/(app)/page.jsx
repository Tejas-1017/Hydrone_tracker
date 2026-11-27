'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck } from 'lucide-react';
import { Field, Form, Loading, Status, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PROJECT_STATUS, formatDay } from '@/lib/labels';
import { loadDashboard } from '@/lib/todos';

function NewProject() {
  const router = useRouter();
  return (
    <Form
      onSubmit={async (body) => {
        const { project } = await api('/projects', { method: 'POST', body });
        router.push(`/projects/${project._id}`);
      }}
      submitLabel="Create draft"
    >
      <Field label="Project name" name="title" required />
      <Field
        label="What is the project about?"
        name="description"
        multiline
        rows={4}
        hint="This is the text everyone will sign."
        required
      />
      <Field
        label="Final deadline"
        name="deadline"
        type="date"
        hint="Meetings happen weekly until this date, so allow at least two weeks."
        required
      />
      <Field
        label="Time zone"
        name="timezone"
        defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}
        required
      />
    </Form>
  );
}

export default function Home() {
  const { user } = useAuth();
  const { data, error } = useLoad(() => loadDashboard(user), [user.id]);
  const [creating, setCreating] = useState(false);
  const canCreate = user.globalRole === 'admin' || user.canCreateProjects;

  if (!data) return <Loading error={error} />;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">What you need to do</CardTitle>
          <CardDescription>Things waiting for you right now.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.todos.length === 0 ? (
            <p className="flex items-center gap-2 text-sm">
              <CircleCheck className="size-5 text-emerald-600" />
              You are all caught up.
            </p>
          ) : (
            <ul className="space-y-2">
              {data.todos.map((todo) => (
                <li
                  key={todo.key}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3"
                >
                  <div>
                    <p className="font-medium">{todo.text}</p>
                    <p className="text-sm text-muted-foreground">{todo.detail}</p>
                  </div>
                  <Button asChild size="sm">
                    <Link href={todo.href}>{todo.action}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Your projects</CardTitle>
          {canCreate && (
            <CardAction>
              <Button
                variant={creating ? 'outline' : 'default'}
                onClick={() => setCreating(!creating)}
              >
                {creating ? 'Close' : 'New project'}
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {creating && (
            <div className="rounded-lg border bg-slate-50 p-4">
              <NewProject />
            </div>
          )}
          {data.projects.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {canCreate
                ? 'No projects yet. Create your first one.'
                : 'No projects yet. A project lead needs to add you.'}
            </p>
          )}
          {data.projects.map((p) => (
            <Link
              key={p._id}
              href={`/projects/${p._id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 hover:border-primary"
            >
              <span className="font-medium">{p.title}</span>
              <span className="flex items-center gap-3 text-sm text-muted-foreground">
                Due {formatDay(p.deadline)}
                <Status {...PROJECT_STATUS[p.status]} />
              </span>
            </Link>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
