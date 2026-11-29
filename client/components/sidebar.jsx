'use client';

import Link, { usePortalRouter } from '@/components/link';
import { usePathname } from 'next/navigation';
import {
  Award,
  Bell,
  CalendarClock,
  Briefcase,
  CircleHelp,
  Hash,
  ListChecks,
  LogOut,
  Phone,
  Plus,
  Users,
  ShieldCheck,
} from 'lucide-react';
import { isSoon } from '@/components/meeting-card';
import { useAction } from '@/components/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWorkspace } from '@/lib/workspace';
import { cn } from '@/lib/utils';
import { portalOf, stripPortal } from '@/lib/portal';
import { myAction } from '@/lib/work';

function Item({ href, icon: Icon, label, count, active, muted, hint }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-indigo-100 hover:bg-white/10',
        active && 'bg-white/20 font-semibold text-white',
        muted && !active && 'text-indigo-300',
      )}
    >
      <Icon className="size-4 shrink-0 opacity-80" />
      <span className="truncate">{label}</span>
      {hint && <span className="ml-auto text-xs text-indigo-300">{hint}</span>}
      {count > 0 && (
        <span
          className="ml-auto rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white"
          aria-label={`${count} waiting for you`}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

export function Sidebar() {
  const fullPath = usePathname();
  const pathname = stripPortal(fullPath);
  const bossSection = portalOf(fullPath) === 'boss';
  const router = usePortalRouter();
  const { user } = useAuth();
  const { projects, todos, tasks, assignments, meetings } = useWorkspace();
  const meetingsSoon = meetings.filter(isSoon).length;
  const waitingWork = assignments.filter(myAction).length;
  const action = useAction();
  const canCreate =
    user.globalRole === 'admin' || user.canCreateProjects || user.canAssignWork;
  const openTasks = tasks.filter(
    (t) => t.status !== 'done' && t.project.status !== 'completed',
  ).length;

  return (
    <nav
      className={cn(
        'flex h-full flex-col gap-1 overflow-y-auto p-3',
        bossSection ? 'bg-indigo-950' : 'bg-emerald-950',
      )}
    >
      <p className="px-3 py-2 text-lg font-bold text-white">Project Tracker</p>
      <p
        className={cn(
          'mx-1 mb-2 rounded-md px-3 py-1.5 text-center text-xs font-bold tracking-wide',
          user.globalRole === 'admin' || user.canAssignWork
            ? 'bg-amber-300 text-indigo-950'
            : 'bg-emerald-300 text-emerald-950',
        )}
      >
        {bossSection ? 'BOSS SECTION' : 'EMPLOYEE SECTION'}
      </p>
      <Item
        href="/"
        icon={Briefcase}
        label="Work"
        count={waitingWork}
        active={pathname === '/' || pathname.startsWith('/work')}
      />
      {(user.globalRole === 'admin' || user.canAssignWork) && (
        <Item
          href="/employees"
          icon={Users}
          label="Employees"
          active={pathname === '/employees'}
        />
      )}
      <Item
        href="/meetings"
        icon={CalendarClock}
        label="Meetings"
        count={meetingsSoon}
        active={pathname === '/meetings'}
      />
      <Item href="/points" icon={Award} label="Points" active={pathname === '/points'} />
      <Item
        href="/todos"
        icon={Bell}
        label="Project to-dos"
        count={todos.length}
        active={pathname === '/todos'}
      />
      <Item
        href="/tasks"
        icon={ListChecks}
        label="Project tasks"
        hint={openTasks ? `${openTasks} open` : undefined}
        active={pathname === '/tasks'}
      />

      <div className="mt-4 flex items-center justify-between px-3">
        <p className="text-xs font-semibold tracking-wide text-indigo-300 uppercase">
          Projects
        </p>
        {canCreate && (
          <Link
            href="/new"
            aria-label="New project"
            title="New project"
            className="rounded p-1 text-indigo-100 hover:bg-white/10"
          >
            <Plus className="size-4" />
          </Link>
        )}
      </div>
      {projects.length === 0 && (
        <p className="px-3 text-sm text-indigo-300">No projects yet</p>
      )}
      {projects.map((p) => (
        <Item
          key={p._id}
          href={`/projects/${p._id}`}
          icon={Hash}
          label={p.title}
          count={todos.filter((t) => t.projectId === p._id).length}
          muted={p.status === 'completed' || p.status === 'draft'}
          active={pathname.startsWith(`/projects/${p._id}`)}
        />
      ))}

      <div className="mt-auto space-y-1 border-t border-white/15 pt-3">
        <Item
          href="/profile"
          icon={Phone}
          label="My details and password"
          active={pathname === '/profile'}
        />
        <Item
          href="/help"
          icon={CircleHelp}
          label="How it works"
          active={pathname === '/help'}
        />
        {user.globalRole === 'admin' && (
          <Item
            href="/admin"
            icon={ShieldCheck}
            label="Access"
            active={pathname === '/admin'}
          />
        )}
        <div className="flex items-center justify-between gap-2 px-3 pt-2 text-sm text-white">
          <Link
            href="/profile"
            title="My details and password"
            className="truncate underline-offset-2 hover:underline"
          >
            {user.name}
          </Link>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            disabled={action.busy}
            className="rounded p-1 hover:bg-white/10"
            onClick={() =>
              action.run(async () => {
                await api('/auth/logout', { method: 'POST' });
                router.replace('/login');
              })
            }
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </nav>
  );
}
