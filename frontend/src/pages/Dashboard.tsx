import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BellOff, Mic, Plus } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, type CalEvent, type Reminder, type SystemStatus } from '../api';
import EventList from '../components/EventList';
import PageTitle from '../components/PageTitle';
import CalendarPage from './CalendarPage';
import { clockLabel, dayLabel, nowIn } from '../format';
import { useData, useStore } from '../store';

type FullReminder = Reminder & { event: CalEvent };

export default function Dashboard() {
  const { settings, today, openEditor, refresh, notify } = useStore();
  const navigate = useNavigate();
  const day = today();
  const events = useData<CalEvent[]>(`/events?start=${day}&status=scheduled`, []);
  const todays = useData<CalEvent[]>(`/events?start=${day}&end=${day}`, []);
  const reminders = useData<FullReminder[]>('/reminders?scope=upcoming', []);
  const missed = useData<FullReminder[]>('/reminders?scope=missed', []);
  const [toastsOff, setToastsOff] = useState(false);
  useEffect(() => {
    api<SystemStatus>('/system/status').then((s) => setToastsOff(s.notifications === false)).catch(() => {});
  }, []);

  const hour = Number(nowIn(settings?.timezone ?? 'Asia/Kolkata').slice(11, 13));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const later = events.filter((e) => e.date > day).slice(0, 6);
  const long = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${day}T00:00:00Z`));

  const listen = () => {
    navigate('/assistant');
    api('/voice/listen', 'POST').catch((e) => notify(e.message, 'error'));
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <PageTitle title={`${greeting}${settings?.user_name ? `, ${settings.user_name}` : ''}`} hint={long}>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => openEditor({})}><Plus /> New event</Button>
          <Button onClick={listen}><Mic /> Talk to Buddy</Button>
        </div>
      </PageTitle>

      {toastsOff && (
        <Alert>
          <BellOff />
          <AlertTitle>Windows notifications are turned off</AlertTitle>
          <AlertDescription>
            Reminders will open as a pop-up window instead. Turn notifications on in Windows Settings, under System, then Notifications.
            {window.cally && <Button variant="link" className="h-auto p-0" onClick={() => window.cally!.openNotificationSettings()}>Open settings</Button>}
          </AlertDescription>
        </Alert>
      )}

      {missed.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>Missed reminders</AlertTitle>
          <AlertDescription className="w-full">
            {missed.map((r) => (
              <div key={r.id} className="flex w-full items-center justify-between gap-2 py-1">
                <span>{r.event.title} · {dayLabel(r.event.date, day)} {clockLabel(r.event.start_time)}</span>
                <Button size="sm" variant="outline" onClick={() => api(`/reminders/${r.id}/acknowledge`, 'POST').then(refresh)}>Dismiss</Button>
              </div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      <p className="text-sm text-muted-foreground">
        Click a date to add an event, click an event to change it, or say “Hey Buddy”.
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="h-[calc(100svh-15rem)] min-h-[440px]" aria-label="Calendar">
          <CalendarPage view="dayGridMonth" />
        </section>
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className="text-sm font-medium">Today’s schedule</h2>
            <EventList events={todays} showDay={false} empty="Nothing scheduled today." />
          </section>
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">Upcoming meetings</h2>
              <Link to="/upcoming" className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
            </div>
            <EventList events={later} empty="Nothing coming up." />
          </section>
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Upcoming reminders</h2>
          {reminders.length === 0 && <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No reminders pending.</p>}
          {reminders.length > 0 && (
            <div className="divide-y overflow-hidden rounded-lg border">
              {reminders.slice(0, 6).map((r) => (
                <button key={r.id} onClick={() => openEditor(r.event)} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-muted/60">
                  <div className="truncate font-medium">{r.event.title}</div>
                  <div className="text-muted-foreground">{dayLabel(r.remind_at.slice(0, 10), day)} at {clockLabel(r.remind_at.slice(11, 16))}</div>
                </button>
              ))}
            </div>
          )}
        </section>
        </div>
      </div>
    </div>
  );
}
