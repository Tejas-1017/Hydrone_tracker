'use client';

import { useState } from 'react';
import Link from '@/components/link';
import { CircleCheck, Plus } from 'lucide-react';
import { MeetingCard, isSoon } from '@/components/meeting-card';
import { CountUp } from '@/components/count-up';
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
        'group block space-y-1.5 rounded-2xl border border-line bg-surface p-5 transition hover:-translate-y-0.5 hover:border-brand-4/40 hover:shadow-md shadow-black/15',
        a.overdue && 'border-l-4 border-l-brand-6',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold">{a.title}</p>
        <Status {...workStatus(a)} />
      </div>
      <p className="text-sm text-muted-foreground">
        {other} · {DIFFICULTY[a.difficulty]} · {dateLine(a)}
        {a.points && ` · ${a.points.total} points`}
      </p>
      {action && (
        <p className="pt-1 text-sm font-semibold text-brand-5 transition-transform group-hover:translate-x-0.5">
          → {action}
        </p>
      )}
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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Work</h1>
          <p className="mt-1 text-base text-brand-6/80">
            {canAssign
              ? 'Work you gave out. Every promise is signed and saved.'
              : 'Work given to you. Sign it, then add updates as you go.'}
          </p>
        </div>
        {canAssign && (
          <Button asChild size="lg">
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {FILTERS.map(([key, label, test]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setChosen(key)}
            className={cn(
              'rounded-2xl border border-line bg-surface p-4 text-left transition hover:-translate-y-0.5 hover:border-brand-4/40',
              filter === key && 'border-ocean-cyan/50 bg-ocean-cyan/[0.07]',
            )}
          >
            <span
              className={cn(
                'font-heading block text-4xl font-bold tracking-tight',
                key === 'late' && count(test) > 0 && 'text-brand-6',
              )}
            >
              <CountUp value={count(test)} />
            </span>
            <span className="mt-1 block text-sm font-medium text-brand-6/80">
              {label}
            </span>
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {shown.length === 0 && (
          <p className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-base text-brand-6/80">
            <CircleCheck className="size-6 text-brand-5" /> Nothing here.
          </p>
        )}
        {shown.map((a) => (
          <WorkCard key={a._id} a={a} />
        ))}
      </div>
    </>
  );
}
