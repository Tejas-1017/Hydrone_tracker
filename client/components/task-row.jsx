'use client';

import { Status, useAction } from '@/components/shared';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/lib/api';
import { TASK_STATUS, formatDay } from '@/lib/labels';
import { cn } from '@/lib/utils';

export const isOverdue = (task) =>
  task.status !== 'done' && task.dueDate < new Date().toLocaleDateString('en-CA');

/** One task: what, who, when, and a status dropdown for those allowed. */
export function TaskRow({ task, projectId, canEdit, detail, onChange }) {
  const action = useAction();
  const move = (status) =>
    action.run(async () => {
      await api(`/projects/${projectId}/actions/${task._id}`, {
        method: 'PATCH',
        body: { status },
      });
      await onChange?.();
    }, 'Task updated');

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 p-3">
      <div className="min-w-0">
        <p
          className={cn(
            'font-medium',
            task.status === 'done' && 'text-muted-foreground line-through',
          )}
        >
          {task.title}
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{detail ?? task.assigneeId?.name}</span>
          <span>· due {formatDay(task.dueDate)}</span>
          {isOverdue(task) && <Status label="Overdue" tone="bad" />}
          {task.carriedFromMeetingId && task.status !== 'done' && (
            <span>· carried over</span>
          )}
        </p>
      </div>
      {canEdit ? (
        <Select value={task.status} disabled={action.busy} onValueChange={move}>
          <SelectTrigger className="w-36" aria-label={`Status of ${task.title}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(TASK_STATUS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className="text-sm">{TASK_STATUS[task.status]}</span>
      )}
    </div>
  );
}
