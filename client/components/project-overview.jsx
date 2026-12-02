import {
  CalendarClock,
  CalendarDays,
  Check,
  Flag,
  Pencil,
  PenLine,
  Users,
} from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { formatDateTime, formatDay } from '@/lib/labels';
import { cn } from '@/lib/utils';

/** A small rounded fact with an icon, used in the project header. */
export function InfoPill({ icon: Icon, children, className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-[13px] font-medium text-brand-6 ring-1 ring-line',
        className,
      )}
    >
      <Icon className="size-3.5 text-brand-5" />
      {children}
    </span>
  );
}

const STAGES = [
  { title: 'Write', icon: Pencil },
  { title: 'Sign', icon: PenLine },
  { title: 'Weekly work', icon: CalendarClock },
  { title: 'Finished', icon: Flag },
];
const STAGE_OF = { draft: 0, pending_signatures: 1, active: 2, completed: 4 };
const NOW_TEXT = [
  'Write the agreement and add people, then send it for signing.',
  'Waiting for the required signatures. Weekly meetings start after the last one.',
  'The project is running. A meeting happens every week until the deadline.',
];

/** Where the project is: four stages on one line, with a one-sentence "now". */
export function Roadmap({ status }) {
  const current = STAGE_OF[status];
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-line bg-surface px-5 py-3.5">
      <ol className="flex flex-1 items-center">
        {STAGES.map(({ title, icon: Icon }, i) => {
          const done = i < current;
          const now = i === current;
          return (
            <li
              key={title}
              aria-current={now ? 'step' : undefined}
              className="flex flex-1 items-center last:flex-none"
            >
              <span className="flex items-center gap-2.5">
                <span
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-full transition-colors duration-500',
                    done && 'bg-ocean-cyan text-[#04121c]',
                    now && 'bg-ocean-cyan/15 text-ice-1 ring-2 ring-ocean-cyan',
                    !done && !now && 'bg-surface-3 text-brand-6/50',
                  )}
                >
                  {done ? <Check className="size-4" /> : <Icon className="size-4" />}
                </span>
                <span
                  className={cn(
                    'text-sm font-semibold whitespace-nowrap',
                    now ? 'text-foreground' : done ? 'text-brand-6' : 'text-brand-6/50',
                  )}
                >
                  {title}
                </span>
              </span>
              {i < STAGES.length - 1 && (
                <span className="mx-3 h-px min-w-6 flex-1 bg-hover">
                  <span
                    className={cn(
                      'block h-px bg-ocean-cyan transition-all duration-700',
                      done ? 'w-full' : 'w-0',
                    )}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {current < 3 && (
        <p className="max-w-md text-sm text-brand-6/80">
          <strong className="font-semibold text-foreground">Now: </strong>
          {NOW_TEXT[current]}
        </p>
      )}
    </div>
  );
}

function daysLeft(deadline) {
  const end = new Date(`${deadline}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const n = Math.round((end - today) / 86_400_000);
  if (n > 1) return `${n} days left`;
  if (n === 1) return '1 day left';
  if (n === 0) return 'Due today';
  return `${-n} day${n === -1 ? '' : 's'} overdue`;
}

function Fact({ icon: Icon, label, value, sub, children }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3 transition-colors duration-300 hover:border-edge">
      <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-brand-6/60 uppercase">
        <Icon className="size-3.5 text-brand-5" />
        {label}
      </div>
      <p className="font-heading mt-1.5 truncate text-xl leading-tight font-semibold">
        {value}
      </p>
      {children}
      {sub && <p className="mt-0.5 truncate text-[13px] text-brand-6/70">{sub}</p>}
    </div>
  );
}

/** Four numbers that answer "how is this project doing?". */
export function Facts({ project, members, meetings, hasMeetings }) {
  const required = members.filter((m) => m.mustSign).length;
  const pending = project.pendingSignerIds.length;
  const signed = project.status === 'draft' ? 0 : Math.max(0, required - pending);
  const real = meetings.filter((m) => !['cancelled', 'superseded'].includes(m.status));
  const held = real.filter((m) => m.status === 'completed').length;
  const next = real.find(
    (m) => m.status === 'scheduled' && new Date(m.scheduledAt) > new Date(),
  );

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Fact
        icon={CalendarDays}
        label="Deadline"
        value={formatDay(project.deadline)}
        sub={project.status === 'completed' ? 'Finished' : daysLeft(project.deadline)}
      />
      <Fact
        icon={Users}
        label="Team"
        value={`${members.length} ${members.length === 1 ? 'person' : 'people'}`}
        sub={`${required} must sign`}
      />
      <Fact
        icon={PenLine}
        label="Signatures"
        value={project.status === 'draft' ? 'Not sent yet' : `${signed} of ${required}`}
        sub={
          project.status === 'draft'
            ? 'Send it when ready'
            : pending
              ? `${pending} still to sign`
              : 'Everyone has signed'
        }
      >
        {project.status !== 'draft' && required > 0 && (
          <Progress value={(signed / required) * 100} className="mt-1.5 h-1.5" />
        )}
      </Fact>
      <Fact
        icon={CalendarClock}
        label="Meetings"
        value={
          hasMeetings
            ? next
              ? formatDateTime(next.scheduledAt)
              : 'None coming up'
            : 'After signing'
        }
        sub={
          hasMeetings
            ? `${held} of ${real.length} held`
            : 'Start 7 days after the last signature'
        }
      />
    </div>
  );
}
