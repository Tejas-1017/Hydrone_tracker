'use client';

import Link from 'next/link';
import { CircleCheck } from 'lucide-react';
import { ErrorNote } from '@/components/shared';
import { TaskRow } from '@/components/task-row';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { useWorkspace } from '@/lib/workspace';

export default function Home() {
  const { user } = useAuth();
  const { todos, tasks, projects, error } = useWorkspace();
  const open = tasks.filter(
    (t) => t.status !== 'done' && t.project.status !== 'completed',
  );
  const canCreate = user.globalRole === 'admin' || user.canCreateProjects;

  return (
    <>
      <div>
        <h1 className="text-2xl font-bold">Hello, {user.name}</h1>
        <p className="text-muted-foreground">Here is what needs you.</p>
      </div>
      <ErrorNote error={error} />

      <section className="space-y-2">
        <h2 className="font-semibold">Waiting for you ({todos.length})</h2>
        {todos.length === 0 && (
          <p className="flex items-center gap-2 rounded-lg border p-4 text-sm">
            <CircleCheck className="size-5 text-emerald-600" /> You are all caught up.
          </p>
        )}
        {todos.map((todo) => (
          <div
            key={todo.key}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-l-4 border-l-primary p-3"
          >
            <div>
              <p className="font-medium">{todo.text}</p>
              <p className="text-sm text-muted-foreground">{todo.detail}</p>
            </div>
            <Button asChild size="sm">
              <Link href={todo.href}>{todo.action}</Link>
            </Button>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Your next tasks</h2>
          <Link href="/tasks" className="text-sm text-primary hover:underline">
            See all
          </Link>
        </div>
        {open.length === 0 && (
          <p className="text-sm text-muted-foreground">No tasks assigned to you.</p>
        )}
        {open.slice(0, 4).map((task) => (
          <TaskRow
            key={task._id}
            task={task}
            projectId={task.project._id}
            detail={`# ${task.project.title}`}
            canEdit
          />
        ))}
      </section>

      {projects.length === 0 && (
        <p className="text-sm">
          {canCreate
            ? 'Create your first project with the + button next to "Projects".'
            : 'A project lead needs to add you to a project.'}
        </p>
      )}
    </>
  );
}
