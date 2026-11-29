import Link from 'next/link';
import { Briefcase, UserRound } from 'lucide-react';
import { PORTALS } from '@/lib/portal';

const STYLE = {
  boss: { icon: Briefcase, box: 'bg-indigo-950 text-white' },
  employee: { icon: UserRound, box: 'bg-emerald-900 text-white' },
};

export default function ChooseSection() {
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-16">
      <div className="text-center">
        <h1 className="text-3xl font-bold">Project Tracker</h1>
        <p className="text-muted-foreground">
          Assign work, sign it, and follow it to completion.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(PORTALS).map(([key, portal]) => {
          const { icon: Icon, box } = STYLE[key];
          return (
            <Link
              key={key}
              href={`/${key}`}
              className={`rounded-xl p-6 shadow-sm hover:opacity-90 ${box}`}
            >
              <Icon className="mb-3 size-8" />
              <p className="text-xl font-bold">{portal.name} section</p>
              <p className="text-sm opacity-80">{portal.help}</p>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
