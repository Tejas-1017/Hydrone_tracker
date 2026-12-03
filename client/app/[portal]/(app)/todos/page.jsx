'use client';

import { InfoTip } from '@/components/info-tip';
import Link from '@/components/link';
import { CircleCheck } from 'lucide-react';
import { Loading } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/lib/workspace';

export default function ProjectTodos() {
  const { todos, extrasReady } = useWorkspace();
  if (!extrasReady) return <Loading />;
  return (
    <>
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
          Project to-dos
          <InfoTip>Signatures, check-ins, reports and minutes waiting for you.</InfoTip>
        </h1>
      </div>
      {todos.length === 0 && (
        <p className="flex items-center gap-2 rounded-lg border p-4 text-sm">
          <CircleCheck className="size-5 text-brand-5" /> You are all caught up.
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
    </>
  );
}
