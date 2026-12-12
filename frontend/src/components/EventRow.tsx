import { Bell, MapPin, Users } from 'lucide-react';
import type { CalEvent } from '../api';
import { clockLabel, dayLabel } from '../format';
import { useStore } from '../store';

export default function EventRow({ event, showDay = true }: { event: CalEvent; showDay?: boolean }) {
  const { openEditor, today } = useStore();
  return (
    <button onClick={() => openEditor(event)}
      className="flex w-full gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none">
      <div className="w-24 shrink-0 text-sm tabular-nums">
        {showDay && <div className="font-medium">{dayLabel(event.date, today())}</div>}
        <div className={showDay ? 'text-muted-foreground' : 'font-medium'}>{clockLabel(event.start_time)}</div>
        {!showDay && <div className="text-muted-foreground">{clockLabel(event.end_time)}</div>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{event.title}</div>
        {event.description && <div className="truncate text-sm text-muted-foreground">{event.description}</div>}
        <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground empty:hidden">
          {event.participants.length > 0 && <span className="flex items-center gap-1"><Users className="size-3" />{event.participants.join(', ')}</span>}
          {event.location && <span className="flex items-center gap-1"><MapPin className="size-3" />{event.location}</span>}
          {event.reminders.length > 0 && <span className="flex items-center gap-1"><Bell className="size-3" />{event.reminders.length}</span>}
        </div>
      </div>
    </button>
  );
}
