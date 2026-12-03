'use client';

import { InfoTip } from '@/components/info-tip';
import { useState } from 'react';
import Link from '@/components/link';
import { Loading, Status, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DIFFICULTY, POINT_RESULT } from '@/lib/work';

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

export default function Points() {
  const { user } = useAuth();
  const [period, setPeriod] = useState('year');
  const { data, error } = useLoad(() => {
    const from = PERIODS[period][1](new Date());
    return api(`/assignments/scores${from ? `?from=${from}` : ''}`);
  }, [period]);
  const isBoss = user.globalRole === 'admin' || user.canAssignWork;

  return (
    <>
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
          Appraisal points
          <InfoTip>
            {isBoss ? 'Points earned on work you gave out.' : 'Points you have earned.'}
          </InfoTip>
        </h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            How points work
            <InfoTip>Given only when the admin approves the work.</InfoTip>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Easy 10 · Medium 20 · Hard 30 points.</li>
            <li>
              Early: 2 extra points for each full day early, up to half the task&apos;s
              points. A later, extended date does not earn extra.
            </li>
            <li>On time: the task&apos;s points. Late: half.</li>
            <li>
              Points are one input to an appraisal. Check that estimates and difficulty
              were fair.
            </li>
          </ul>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        {Object.entries(PERIODS).map(([key, [label]]) => (
          <Button
            key={key}
            size="sm"
            variant={period === key ? 'default' : 'outline'}
            aria-pressed={period === key}
            onClick={() => setPeriod(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      {!data && <Loading error={error} />}
      {data?.scores.length === 0 && (
        <p className="text-sm">No points in this period yet.</p>
      )}
      {data?.scores.map((s) => (
        <Card key={s.employeeId}>
          <CardHeader>
            <CardTitle className="flex justify-between gap-3 text-lg">
              <span>{s.name}</span>
              <span>{s.total} points</span>
            </CardTitle>
            <CardDescription>
              {s.completed} completed · {s.early} early · {s.on_time} on time · {s.late}{' '}
              late · {s.hard} hard
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {s.tasks.map((t) => (
              <Link
                key={t.id}
                href={`/work/${t.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm hover:border-primary"
              >
                <span>
                  <strong>{t.title}</strong> · {DIFFICULTY[t.difficulty]}
                </span>
                <span className="flex items-center gap-2">
                  <Status {...POINT_RESULT[t.points.result]} />
                  <strong>+{t.points.total}</strong>
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      ))}
    </>
  );
}
