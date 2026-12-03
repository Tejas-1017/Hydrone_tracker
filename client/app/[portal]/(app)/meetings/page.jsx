'use client';

import { InfoTip } from '@/components/info-tip';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { MeetingCard } from '@/components/meeting-card';
import { Confirm, Field, Form, Loading, useAction, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWorkspace } from '@/lib/workspace';

/** The value a date-and-time box needs, in this computer's time. */
function toLocalInput(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function MeetingForm({ meeting, onSaved }) {
  const { data, error } = useLoad(
    () =>
      Promise.all([api('/assignments/people'), api('/meetings/options')]).then(
        ([people, options]) => ({ ...people, ...options }),
      ),
    [],
  );
  const [zoomChoice, setZoomChoice] = useState(null);
  if (!data) return <Loading error={error} />;
  const chosen = new Set(meeting?.attendees.map((a) => a.id));
  // Ticked by default for new meetings once Zoom is connected.
  const autoZoom = !meeting && data.zoomEnabled && (zoomChoice ?? true);

  async function save(form) {
    const attendeeIds = data.people
      .filter((p) => form[`person-${p.id}`] === 'on')
      .map((p) => p.id);
    if (!attendeeIds.length) throw new Error('Choose at least one person.');
    await api(meeting ? `/meetings/${meeting._id}` : '/meetings', {
      method: meeting ? 'PUT' : 'POST',
      body: {
        title: form.title,
        ...(autoZoom ? { createZoom: true } : { link: form.link.trim() }),
        notes: form.notes,
        startsAt: new Date(form.startsAt).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        repeat: form.repeat,
        until: form.until || null,
        attendeeIds,
      },
    });
    onSaved();
  }

  return (
    <Form
      onSubmit={save}
      submitLabel={meeting ? 'Save and tell everyone' : 'Schedule and invite'}
      success="Meeting saved"
    >
      <Field label="Meeting name" name="title" defaultValue={meeting?.title} required />
      {!meeting && data.zoomEnabled && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={autoZoom}
            onCheckedChange={(value) => setZoomChoice(value === true)}
          />
          Create the Zoom meeting for me
        </label>
      )}
      {meeting?.zoomMeetingId ? (
        <>
          <p className="text-sm">This meeting was created in Zoom; its link stays.</p>
          <input type="hidden" name="link" value={meeting.link} />
        </>
      ) : (
        !autoZoom && (
          <Field
            label="Zoom, Google Meet or Teams link"
            name="link"
            type="url"
            placeholder="https://zoom.us/j/…"
            hint="Create the meeting there first, then paste its link. For a weekly meeting, use a link that stays valid every week."
            defaultValue={meeting?.link}
            required
          />
        )
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="First date and time"
          name="startsAt"
          type="datetime-local"
          defaultValue={toLocalInput(meeting?.nextAt)}
          required
        />
        <Field
          label="Repeat"
          name="repeat"
          defaultValue={meeting?.repeat ?? 'weekly'}
          options={[
            ['weekly', 'Every week'],
            ['none', 'Only once'],
          ]}
        />
      </div>
      <Field
        label="Last day (optional, for weekly meetings)"
        name="until"
        type="date"
        defaultValue={meeting?.until ?? ''}
      />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Who should attend?</legend>
        {data.people.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-sm">
            <Checkbox name={`person-${p.id}`} defaultChecked={chosen.has(p.id)} />
            {p.name} ({p.email})
          </label>
        ))}
      </fieldset>
      <Field
        label="Notes (optional)"
        name="notes"
        multiline
        rows={2}
        defaultValue={meeting?.notes}
      />
    </Form>
  );
}

export default function Meetings() {
  const { user } = useAuth();
  const { meetings } = useWorkspace();
  const action = useAction();
  // null = closed, 'new', or the id being edited
  const [editing, setEditing] = useState(null);
  const canSchedule = user.globalRole === 'admin' || user.canAssignWork;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
            Meetings
            <InfoTip>
              Reminders go to everyone invited, and the organiser, 24 hours and 1 hour
              before.
            </InfoTip>
          </h1>
        </div>
        {canSchedule && (
          <Button onClick={() => setEditing(editing === 'new' ? null : 'new')}>
            <Plus /> {editing === 'new' ? 'Close' : 'Schedule meeting'}
          </Button>
        )}
      </div>
      {editing === 'new' && (
        <div className="rounded-2xl border border-line bg-surface-2 p-4">
          <MeetingForm onSaved={() => setEditing(null)} />
        </div>
      )}
      {meetings.length === 0 && <p className="text-sm">No meetings yet.</p>}
      {meetings.map((m) => (
        <MeetingCard key={m._id} meeting={m}>
          {m.mine && m.status === 'active' && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditing(editing === m._id ? null : m._id)}
              >
                {editing === m._id ? 'Close' : 'Change'}
              </Button>
              <Confirm
                trigger={
                  <Button variant="outline" size="sm" disabled={action.busy}>
                    Cancel meeting
                  </Button>
                }
                title="Cancel this meeting?"
                description="This cancels all its future dates and tells everyone. It does not cancel the meeting inside Zoom, Meet or Teams."
                confirmLabel="Cancel meeting"
                onConfirm={() =>
                  action.run(
                    () => api(`/meetings/${m._id}/cancel`, { method: 'POST' }),
                    'Meeting cancelled',
                  )
                }
              />
              {editing === m._id && (
                <div className="w-full rounded-2xl border border-line bg-surface-2 p-4">
                  <MeetingForm meeting={m} onSaved={() => setEditing(null)} />
                </div>
              )}
            </>
          )}
        </MeetingCard>
      ))}
    </>
  );
}
