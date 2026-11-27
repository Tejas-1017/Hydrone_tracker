'use client';

import { Field, Form, useAction } from '@/components/shared';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { TASK_STATUS, formatDay } from '@/lib/labels';

export const assignable = (members) =>
  members.filter((m) => m.projectRole !== 'viewer').map((m) => [m.userId, m.name]);

export function Tasks({ projectId, items, members, myRole, onChange }) {
  const { user } = useAuth();
  const action = useAction();
  const base = `/projects/${projectId}/actions`;
  const canAdd = ['lead', 'member'].includes(myRole);

  const move = (item, status) =>
    action.run(async () => {
      await api(`${base}/${item._id}`, { method: 'PATCH', body: { status } });
      await onChange();
    }, 'Task updated');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Tasks for this week</CardTitle>
          <CardDescription>
            Unfinished tasks move to the next meeting automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {items.length === 0 && <p className="text-sm">No tasks on this meeting.</p>}
          {items.map((item) => (
            <div
              key={item._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3"
            >
              <div>
                <p className="font-medium">{item.title}</p>
                <p className="text-sm text-muted-foreground">
                  {item.assigneeId?.name} · due {formatDay(item.dueDate)}
                  {item.carriedFromMeetingId && ' · carried over'}
                </p>
              </div>
              {myRole === 'lead' || item.assigneeId?._id === user.id ? (
                <Select
                  value={item.status}
                  disabled={action.busy}
                  onValueChange={(status) => move(item, status)}
                >
                  <SelectTrigger className="w-40" aria-label={`Status of ${item.title}`}>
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
                <span className="text-sm">{TASK_STATUS[item.status]}</span>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      {canAdd && (
        <Card>
          <CardHeader>
            <CardTitle>Add a task</CardTitle>
            <CardDescription>It goes on the next upcoming meeting.</CardDescription>
          </CardHeader>
          <CardContent>
            <Form
              onSubmit={async (body) => {
                await api(base, { method: 'POST', body });
                await onChange();
              }}
              submitLabel="Add task"
              success="Task added"
              reset
            >
              <Field label="What needs doing?" name="title" required />
              <Field
                label="Who will do it?"
                name="assigneeId"
                defaultValue={user.id}
                options={assignable(members)}
              />
              <Field label="Due date" name="dueDate" type="date" required />
            </Form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
