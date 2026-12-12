import type { CalEvent } from '../api';
import EventRow from './EventRow';

export default function EventList({ events, empty, showDay = true }: { events: CalEvent[]; empty: string; showDay?: boolean }) {
  if (!events.length) return <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="divide-y overflow-hidden rounded-lg border">
      {events.map((e) => <EventRow key={e.id} event={e} showDay={showDay} />)}
    </div>
  );
}
