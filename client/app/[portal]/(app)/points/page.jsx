'use client';

import { useState } from 'react';
import { Award, CircleAlert, Clock, Gauge, Timer, Zap } from 'lucide-react';
import Link from '@/components/link';
import { Loading, Status, useLoad } from '@/components/shared';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { TEAMS } from '@/lib/labels';
import { DIFFICULTY, POINT_RESULT } from '@/lib/work';
import { cn } from '@/lib/utils';

const day = (date) => date.toISOString().slice(0, 10);
const PERIODS = {
  month: [
    'This month',
    (now) => day(new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1))),
  ],
  quarter: [
    'This quarter',
    (now) =>
      day(
        new Date(Date.UTC(now.getFullYear(), now.getMonth() - (now.getMonth() % 3), 1)),
      ),
  ],
  year: ['This year', (now) => day(new Date(Date.UTC(now.getFullYear(), 0, 1)))],
  all: ['All time', () => null],
};

const RULES = [
  [Gauge, 'Base points', 'Easy 10 · Medium 20 · Hard 30.'],
  [
    Zap,
    'Early',
    "2 extra points for each full day early, up to half the task's points. A later, extended date does not earn extra.",
  ],
  [Clock, 'On time', "The task's full points."],
  [Timer, 'Late', 'Half of the points.'],
  [
    Award,
    'Approval',
    'Points are given only when the admin approves the work. They are one input to an appraisal, so check that estimates and difficulty were fair.',
  ],
];

/** The "!" beside the heading: how points work, in a centred popup. */
function HowPointsWork() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="How points work"
          title="How points work"
          className="inline-grid size-6 shrink-0 place-items-center rounded-full text-brand-5 transition hover:scale-110 hover:bg-ocean-cyan/15"
        >
          <CircleAlert className="size-5" />
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-xl font-bold">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground">
              <Award className="size-5" />
            </span>
            How points work
          </DialogTitle>
        </DialogHeader>
        <ul className="space-y-2">
          {RULES.map(([Icon, title, text]) => (
            <li
              key={title}
              className="flex gap-3 rounded-xl border border-line bg-surface-2 p-3"
            >
              <Icon className="mt-0.5 size-5 shrink-0 text-brand-5" />
              <div>
                <p className="font-semibold">{title}</p>
                <p className="text-sm text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** The finished work that adds up to a total. */
function History({ tasks }) {
  if (tasks.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-edge p-6 text-center text-brand-6">
        No points in this period yet.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {tasks.map((t) => (
        <li key={t.id}>
          <Link
            href={`/work/${t.id}`}
            className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 transition hover:border-brand-4/50 hover:bg-hover"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{t.title}</span>
              <span className="block text-xs text-muted-foreground">
                {DIFFICULTY[t.difficulty]}
                {t.points.awardedAt &&
                  ` · ${new Date(t.points.awardedAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })}`}
                {t.points.bonus > 0 && ` · ${t.points.base} + ${t.points.bonus} early`}
              </span>
            </span>
            <Status {...POINT_RESULT[t.points.result]} />
            <strong className="w-10 text-right text-base text-brand-5">
              +{t.points.total}
            </strong>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** An employee's own page: the total, and below it everything that adds up to it. */
function OwnPoints({ person }) {
  const { total, tasks } = person;
  const count = (result) => tasks.filter((t) => t.points.result === result).length;
  const tiles = [
    ['Total points', total],
    ['Completed', tasks.length],
    ['Early', count('early')],
    ['On time', count('on_time')],
    ['Late', count('late')],
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([label, value], i) => (
          <div
            key={label}
            className={cn(
              'rounded-2xl border p-4',
              i === 0
                ? 'col-span-2 border-primary bg-primary text-primary-foreground shadow-lg shadow-primary/30 md:col-span-1'
                : 'border-line bg-surface',
            )}
          >
            <p className="font-heading text-4xl leading-none font-extrabold">{value}</p>
            <p className={cn('mt-2 text-sm font-medium', i > 0 && 'text-brand-6')}>
              {label}
            </p>
          </div>
        ))}
      </div>
      <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-lg font-bold">History</h2>
        <History tasks={tasks} />
      </section>
    </>
  );
}

/** One person's total, and in a popup the finished work that adds up to it. */
function PersonPoints({ person }) {
  const { name, total, tasks } = person;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-left transition hover:border-brand-4/50 hover:bg-hover active:scale-[0.98]"
        >
          <span className="min-w-0 truncate text-sm font-semibold">{name}</span>
          <span
            className={cn(
              'font-heading text-xl leading-none font-extrabold',
              total ? 'text-brand-5' : 'text-muted-foreground',
            )}
          >
            {total}
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="items-center gap-2 text-center">
          <DialogTitle className="text-xl font-bold">{name}</DialogTitle>
          <p className="font-heading text-5xl leading-none font-extrabold text-brand-5">
            {total}
          </p>
          <p className="text-xs font-semibold tracking-wide text-brand-6 uppercase">
            points
          </p>
        </DialogHeader>
        <History tasks={tasks} />
      </DialogContent>
    </Dialog>
  );
}

/** Team columns like the Employees page, highest points first. */
function PointsBoard({ people }) {
  return (
    <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-3 lg:grid-cols-5">
      {TEAMS.map(([key, name]) => {
        const members = people
          .filter((p) => p.team === key)
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
        return (
          <section
            key={key}
            className="min-w-0 rounded-2xl border border-line bg-surface"
          >
            <h2 className="flex items-center justify-between gap-2 border-b border-line px-3 py-3 text-base font-bold">
              <span className="truncate">{name}</span>
              <span className="grid min-w-7 place-items-center rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                {members.length}
              </span>
            </h2>
            <div className="max-h-[60dvh] space-y-1.5 overflow-y-auto p-2">
              {members.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">Nobody yet</p>
              ) : (
                members.map((p) => <PersonPoints key={p.id} person={p} />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Everyone the viewer manages, including those with no points yet. */
function withEveryone(employees, scores) {
  const scoreOf = new Map(scores.map((s) => [s.employeeId, s]));
  return employees.map((e) => ({
    id: e.id,
    name: e.name,
    team: e.team,
    total: scoreOf.get(e.id)?.total ?? 0,
    tasks: scoreOf.get(e.id)?.tasks ?? [],
  }));
}

export default function Points() {
  const { user } = useAuth();
  const isBoss = user.globalRole === 'admin' || user.canAssignWork;
  const [period, setPeriod] = useState('year');
  const { data, error } = useLoad(async () => {
    const from = PERIODS[period][1](new Date());
    const [{ scores }, directory] = await Promise.all([
      api(`/assignments/scores${from ? `?from=${from}` : ''}`),
      isBoss ? api('/employees') : null,
    ]);
    // An employee sees only their own total, even before earning any.
    const own = scores.find((s) => s.employeeId === user.id);
    return isBoss
      ? withEveryone(directory.employees, scores)
      : [
          {
            id: user.id,
            name: user.name,
            total: own?.total ?? 0,
            tasks: own?.tasks ?? [],
          },
        ];
  }, [period]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Award className="size-7" />
          </span>
          <div>
            <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
              Points
              <HowPointsWork />
            </h1>
            <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
          </div>
        </div>
        <div className="flex rounded-full border border-line bg-surface p-1">
          {Object.entries(PERIODS).map(([key, [label]]) => (
            <button
              key={key}
              type="button"
              aria-pressed={period === key}
              onClick={() => setPeriod(key)}
              className={cn(
                'rounded-full px-4 py-2 text-sm font-semibold transition',
                period === key
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/30'
                  : 'text-brand-6 hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!data && <Loading error={error} />}
      {data && (isBoss ? <PointsBoard people={data} /> : <OwnPoints person={data[0]} />)}
    </>
  );
}
