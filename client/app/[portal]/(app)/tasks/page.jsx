'use client';

import { InfoTip } from '@/components/info-tip';
import { TaskRow, isOverdue } from '@/components/task-row';
import { Loading } from '@/components/shared';
import { useWorkspace } from '@/lib/workspace';

export default function MyTasks() {
  const { tasks, extrasReady } = useWorkspace();
  if (!extrasReady) return <Loading />;
  // A finished project's tasks can no longer change.
  const live = tasks.filter((t) => t.project.status !== 'completed');
  const open = live.filter((t) => t.status !== 'done');
  const groups = [
    ['Overdue', open.filter(isOverdue)],
    ['To do', open.filter((t) => !isOverdue(t))],
    ['Done', live.filter((t) => t.status === 'done')],
  ];

  return (
    <>
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
          Project tasks
          <InfoTip>
            Work assigned to you in all projects. Change the status as you go.
          </InfoTip>
        </h1>
      </div>
      {live.length === 0 && <p className="text-sm">Nothing is assigned to you yet.</p>}
      {groups.map(
        ([label, group]) =>
          group.length > 0 && (
            <section key={label} className="space-y-2">
              <h2 className="font-semibold">
                {label} ({group.length})
              </h2>
              {group.map((task) => (
                <TaskRow
                  key={task._id}
                  task={task}
                  projectId={task.project._id}
                  detail={`# ${task.project.title}`}
                  canEdit
                />
              ))}
            </section>
          ),
      )}
    </>
  );
}
