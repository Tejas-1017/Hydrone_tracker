import { useState } from 'react';
import { Input } from '@/components/ui/input';
import type { CalEvent } from '../api';
import EventList from '../components/EventList';
import PageTitle from '../components/PageTitle';
import { useData } from '../store';

export default function EventsList({ mode }: { mode: 'upcoming' | 'completed' }) {
  const [q, setQ] = useState('');
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = new URLSearchParams({ status: mode === 'upcoming' ? 'scheduled' : 'completed' });
  if (q) query.set('q', q);
  if (who) query.set('participant', who);
  if (from) query.set('start', from);
  if (to) query.set('end', to);
  const events = useData<CalEvent[]>(`/events?${query}`, []);
  const ordered = mode === 'completed' ? [...events].reverse() : events;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageTitle title={mode === 'upcoming' ? 'Upcoming meetings' : 'Completed meetings'}
        hint={`${events.length} ${events.length === 1 ? 'meeting' : 'meetings'}`} />
      <div className="grid gap-2 sm:grid-cols-4">
        <Input placeholder="Search…" aria-label="Search events" value={q} onChange={(e) => setQ(e.target.value)} />
        <Input placeholder="Participant" aria-label="Filter by participant" value={who} onChange={(e) => setWho(e.target.value)} />
        <Input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <EventList events={ordered} empty="No events match." />
    </div>
  );
}
