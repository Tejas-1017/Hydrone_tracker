import { useState, type FormEvent, type ReactNode } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, ApiError, type CalEvent } from '../api';
import { offsetLabel, REMINDER_CHOICES } from '../format';
import { useStore, type Draft } from '../store';

export default function EventEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { settings, refresh, notify, today } = useStore();
  const isNew = draft.id === undefined;
  const [form, setForm] = useState({
    title: draft.title ?? '',
    description: draft.description ?? '',
    date: draft.date ?? today(),
    start_time: draft.start_time ?? '09:00',
    end_time: draft.end_time ?? '',
    participants: draft.participants?.join(', ') ?? '',
    location: draft.location ?? '',
    meeting_link: draft.meeting_link ?? '',
  });
  const [reminders, setReminders] = useState<number[]>(
    draft.reminders?.map((r) => r.offset_minutes) ?? [settings?.default_reminder ?? 15]);
  const [custom, setCustom] = useState('');
  const [unit, setUnit] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  // One key per open form: a retried save cannot create a second event.
  const [clientKey] = useState(() => crypto.randomUUID());

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const addCustom = () => {
    const minutes = Math.round(Number(custom) * unit);
    if (minutes > 0 && !reminders.includes(minutes)) setReminders((r) => [...r, minutes]);
    setCustom('');
  };

  async function save(allowDuplicate: boolean) {
    setBusy(true);
    setError('');
    const body = {
      ...form,
      end_time: form.end_time || null,
      participants: form.participants.split(',').map((p) => p.trim()).filter(Boolean),
      reminders,
    };
    try {
      const saved = isNew
        ? await api<CalEvent>('/events', 'POST', { ...body, client_key: clientKey, allow_duplicate: allowDuplicate })
        : await api<CalEvent>(`/events/${draft.id}`, 'PATCH', body);
      const skipped = saved.skipped_reminders ?? [];
      notify(skipped.length
        ? `Saved. Not set because the time has passed: ${skipped.map(offsetLabel).join(', ')}`
        : `Saved “${saved.title}”.`);
      refresh();
      onClose();
    } catch (err) {
      setDuplicate((err as ApiError).status === 409);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    try {
      await api(`/events/${draft.id}`, 'DELETE');
      notify(`Deleted “${draft.title}”.`);
      refresh();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(false);
  };
  const choices = [...new Set([...REMINDER_CHOICES, ...reminders])].sort((a, b) => a - b);

  const field = (id: string, label: string, control: ReactNode) => (
    <div className="grid gap-1.5"><Label htmlFor={id}>{label}</Label>{control}</div>
  );

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{isNew ? 'New event' : 'Event details'}</SheetTitle>
          <SheetDescription>
            {!isNew && draft.updated_at
              ? `Last updated ${draft.updated_at.slice(0, 16).replace('T', ' ')}`
              : 'Times are in your configured timezone.'}
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex flex-1 flex-col gap-4 px-4 pb-4">
          {field('title', 'Title', <Input id="title" value={form.title} onChange={set('title')} required maxLength={200} autoFocus />)}
          <div className="grid grid-cols-2 gap-2 [&>*:first-child]:col-span-2">
            {field('date', 'Date', <Input id="date" type="date" value={form.date} onChange={set('date')} required />)}
            {field('start', 'Start', <Input id="start" type="time" value={form.start_time} onChange={set('start_time')} required />)}
            {field('end', 'End', <Input id="end" type="time" value={form.end_time} onChange={set('end_time')} />)}
          </div>
          {field('description', 'Description', <Textarea id="description" value={form.description} onChange={set('description')} maxLength={5000} />)}
          {field('participants', 'Participants (comma separated)', <Input id="participants" value={form.participants} onChange={set('participants')} />)}
          {field('location', 'Location', <Input id="location" value={form.location} onChange={set('location')} maxLength={300} />)}
          {field('link', 'Meeting link', <Input id="link" type="url" value={form.meeting_link} onChange={set('meeting_link')} placeholder="https://" />)}
          {draft.meeting_link && (
            <a className="flex items-center gap-1 text-sm underline underline-offset-4" href={draft.meeting_link} target="_blank" rel="noreferrer">
              Open meeting link <ExternalLink className="size-3" /></a>
          )}
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Reminders</legend>
            <ToggleGroup type="multiple" variant="outline" size="sm" spacing={1} className="flex-wrap"
              value={reminders.map(String)} onValueChange={(values) => setReminders(values.map(Number))}>
              {choices.map((offset) => (
                <ToggleGroupItem key={offset} value={String(offset)}
                  className="data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                  {offsetLabel(offset)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="mt-1 flex gap-2">
              <Input type="number" min="1" placeholder="Custom" aria-label="Custom reminder amount"
                value={custom} onChange={(e) => setCustom(e.target.value)} />
              <NativeSelect className="w-28 shrink-0" value={unit} onChange={(e) => setUnit(Number(e.target.value))} aria-label="Unit">
                <NativeSelectOption value={1}>minutes</NativeSelectOption>
                <NativeSelectOption value={60}>hours</NativeSelectOption>
                <NativeSelectOption value={1440}>days</NativeSelectOption>
              </NativeSelect>
              <Button type="button" variant="outline" onClick={addCustom} disabled={!custom}>Add</Button>
            </div>
          </fieldset>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <div className="mt-auto flex gap-2 pt-2">
            {!isNew && (
              <Button type="button" variant="destructive" onClick={remove}>
                <Trash2 /> {confirmDelete ? 'Confirm delete' : 'Delete'}
              </Button>
            )}
            <span className="flex-1" />
            {duplicate && <Button type="button" variant="outline" onClick={() => save(true)}>Save anyway</Button>}
            <Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
