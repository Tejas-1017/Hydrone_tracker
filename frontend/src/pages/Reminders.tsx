import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, type CalEvent, type Reminder } from '../api';
import PageTitle from '../components/PageTitle';
import { clockLabel, dayLabel, offsetLabel } from '../format';
import { useData, useStore } from '../store';

type Item = Reminder & { event: CalEvent };

export default function Reminders() {
  const [scope, setScope] = useState('upcoming');
  const { today, openEditor, refresh, notify } = useStore();
  const items = useData<Item[]>(`/reminders?scope=${scope}`, []);

  const remove = (item: Item) =>
    api(`/events/${item.event_id}`, 'PATCH', {
      reminders: item.event.reminders.filter((r) => r.id !== item.id).map((r) => r.offset_minutes),
    }).then(() => { notify('Reminder removed.'); refresh(); }).catch((e) => notify(e.message, 'error'));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageTitle title="Reminders" hint="Select a reminder to change the event’s reminder times.">
        <Tabs value={scope} onValueChange={setScope}>
          <TabsList><TabsTrigger value="upcoming">Upcoming</TabsTrigger><TabsTrigger value="history">History</TabsTrigger></TabsList>
        </Tabs>
      </PageTitle>
      {items.length === 0 && <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Nothing here.</p>}
      {items.length > 0 && (
        <div className="divide-y rounded-lg border">
          {items.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-4 py-3">
              <button className="min-w-0 flex-1 text-left" onClick={() => openEditor(r.event)}>
                <div className="truncate text-sm font-medium">{r.event.title}</div>
                <div className="text-sm text-muted-foreground">
                  {dayLabel(r.remind_at.slice(0, 10), today())} at {clockLabel(r.remind_at.slice(11, 16))} · {offsetLabel(r.offset_minutes)}
                </div>
              </button>
              {scope === 'history'
                ? <Badge variant={r.status === 'missed' ? 'destructive' : 'secondary'}>{r.status}</Badge>
                : <Button variant="ghost" size="icon-sm" aria-label="Remove reminder" onClick={() => remove(r)}><Trash2 /></Button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
