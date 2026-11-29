'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Field } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { fileUrl } from '@/lib/api';

/** The combined PDF for the next meeting: tasks, updates, deadlines, signatures. */
export function TaskSheet({ assignments, forBoss }) {
  const [employeeId, setEmployeeId] = useState('all');
  const listed = assignments.filter((a) => a.status !== 'cancelled');
  if (!listed.length) return null;
  const people = [...new Map(listed.map((a) => [a.employeeId, a.employeeName]))];
  const query = employeeId === 'all' ? '' : `?employeeId=${employeeId}`;
  // fileUrl may add its own query, so join with "&" when it does.
  const base = fileUrl('/assignments/sheet');
  const href = query ? `${base}${base.includes('?') ? '&' : '?'}${query.slice(1)}` : base;

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div>
        <p className="font-semibold">Task sheet for the meeting</p>
        <p className="text-sm text-muted-foreground">
          One PDF with each task, its deadline, work status, updates and signature. It has
          open work and work completed in the last 14 days.
        </p>
      </div>
      {forBoss && people.length > 1 && (
        <Field
          label="Employee"
          value={employeeId}
          onValueChange={setEmployeeId}
          options={[['all', 'All employees'], ...people]}
        />
      )}
      <Button asChild>
        <a href={href}>
          <Download /> Download task sheet (PDF)
        </a>
      </Button>
    </div>
  );
}
