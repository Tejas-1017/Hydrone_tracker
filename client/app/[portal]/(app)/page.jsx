'use client';

import { useState } from 'react';
import Link from '@/components/link';
import { CircleCheck, Plus } from 'lucide-react';
import { MeetingCard, isSoon } from '@/components/meeting-card';
import { ErrorNote, Status } from '@/components/shared';
import { TaskSheet } from '@/components/task-sheet';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { DIFFICULTY, dateLine, isLate, myAction, workStatus } from '@/lib/work';
import { useWorkspace } from '@/lib/workspace';
import { cn } from '@/lib/utils';

const FILTERS = [
  ['needsYou', 'Needs you', (a) => Boolean(myAction(a))],
  ['late', 'Late', isLate],
  ['open', 'All open', (a) => !['completed', 'cancelled'].includes(a.status)],
  ['finished', 'Finished', (a) => ['completed', 'cancelled'].includes(a.status)],
];

function WorkCard({ a }) {
  const action = myAction(a);
  const other =
    a.myRole === 'employee'
      ? `From ${a.bossName}`
      : a.myRole === 'boss'
        ? `Given to ${a.employeeName}`
        : `${a.bossName} → ${a.employeeName}`;
  return (
    <Link
      href={`/work/${a._id}`}
      className={cn(
        'block space-y-1 rounded-lg border p-4 hover:border-primary',
        a.overdue && 'border-l-4 border-l-red-500',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{a.title}</p>
        <Status {...workStatus(a)} />
      </div>
      <p className="text-sm text-muted-foreground">
        {other} · {DIFFICULTY[a.difficulty]} · {dateLine(a)}
        {a.points && ` · ${a.points.total} points`}
      </p>
      {action && <p className="text-sm font-semibold text-primary">→ {action}</p>}
    </Link>
  );
}

export default function Work() {
  const { user } = useAuth();
  const { assignments, meetings, error } = useWorkspace();
  const soon = meetings.filter(isSoon);
  const [chosen, setChosen] = useState(null);
  const count = (test) => assignments.filter(test).length;
  // Open on what needs action, or on all open work when nothing does.
  const filter = chosen ?? (count(FILTERS[0][2]) ? 'needsYou' : 'open');
  const shown = assignments.filter(FILTERS.find(([key]) => key === filter)[2]);
  const canAssign = user.globalRole === 'admin' || user.canAssignWork;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Work</h1>
          <p className="text-muted-foreground">
            {canAssign
              ? 'Work you gave out. Every promise is signed and saved.'
              : 'Work given to you. Sign it, then add updates as you go.'}
          </p>
        </div>
        {canAssign && (
          <Button asChild>
            <Link href="/work/new">
              <Plus /> Assign work
            </Link>
          </Button>
        )}
      </div>
      <ErrorNote error={error} />
      <TaskSheet assignments={assignments} forBoss={canAssign} />
      {soon.map((m) => (
        <MeetingCard key={m._id} meeting={m} />
      ))}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {FILTERS.map(([key, label, test]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setChosen(key)}
            className={cn(
              'rounded-lg border p-3 text-left',
              filter === key && 'border-primary bg-blue-50',
            )}
          >
            <span
              className={cn(
                'block text-2xl font-bold',
                key === 'late' && count(test) > 0 && 'text-red-600',
              )}
            >
              {count(test)}
            </span>
            <span className="text-sm">{label}</span>
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {shown.length === 0 && (
          <p className="flex items-center gap-2 rounded-lg border p-4 text-sm">
            <CircleCheck className="size-5 text-emerald-600" /> Nothing here.
          </p>
        )}
        {shown.map((a) => (
          <WorkCard key={a._id} a={a} />
        ))}
      </div>
    </>
  );
}
