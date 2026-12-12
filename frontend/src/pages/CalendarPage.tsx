import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import type { EventChangeArg } from '@fullcalendar/core';
import { api, type CalEvent } from '../api';
import { nowIn } from '../format';
import { useData, useStore } from '../store';

const pad = (n: number) => String(n).padStart(2, '0');
// Events are handed to the calendar as wall-clock strings, so local getters give them back unchanged.
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export default function CalendarPage({ view }: { view: string }) {
  const { openEditor, refresh, notify, settings } = useStore();
  const events = useData<CalEvent[]>('/events', []);

  async function move(change: EventChangeArg) {
    const { event } = change;
    try {
      await api(`/events/${event.id}`, 'PATCH', {
        date: dayOf(event.start!),
        start_time: timeOf(event.start!),
        ...(event.end ? { end_time: timeOf(event.end) } : {}),
      });
      notify(`Moved “${event.title}”.`);
      refresh();
    } catch (e) {
      change.revert();
      notify((e as Error).message, 'error');
    }
  }

  return (
    <div className="h-full min-h-[440px]">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        initialView={view}
        headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay' }}
        buttonText={{ today: 'Today', month: 'Month', week: 'Week', day: 'Day' }}
        height="100%"
        firstDay={1}
        nowIndicator
        now={() => nowIn(settings?.timezone ?? 'Asia/Kolkata')}
        scrollTime="08:00:00"
        editable
        dayMaxEvents
        events={events.map((e) => ({
          id: String(e.id), title: e.title,
          start: e.start_at.slice(0, 19), end: e.end_at.slice(0, 19),
          classNames: e.status === 'completed' ? ['done'] : [],
        }))}
        eventClick={(info) => openEditor(events.find((e) => String(e.id) === info.event.id)!)}
        dateClick={(info) => openEditor({
          date: dayOf(info.date),
          start_time: info.allDay ? '09:00' : timeOf(info.date),
        })}
        eventDrop={move}
        eventResize={move}
      />
    </div>
  );
}
