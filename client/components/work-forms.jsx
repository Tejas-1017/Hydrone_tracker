'use client';

import { useRef, useState } from 'react';
import { Field, Form } from '@/components/shared';
import { DrawArea } from '@/components/signing';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth';
import { formatDay } from '@/lib/labels';
import { DIFFICULTY, today } from '@/lib/work';

const POINTS = { easy: 10, medium: 20, hard: 30 };

/** What the boss writes about a piece of work. */
export function TermsFields({ values = {} }) {
  return (
    <>
      <Field label="Task" name="title" defaultValue={values.title} required />
      <Field
        label="Details (optional)"
        name="details"
        multiline
        rows={3}
        defaultValue={values.details}
      />
      <Field
        label="What counts as done?"
        name="doneMeans"
        multiline
        rows={2}
        hint="Be exact. This is what the work is checked against."
        defaultValue={values.doneMeans}
        required
      />
      <Field
        label="How hard is it?"
        name="difficulty"
        defaultValue={values.difficulty ?? 'medium'}
        options={Object.entries(DIFFICULTY).map(([key, label]) => [
          key,
          `${label} (${POINTS[key]} points)`,
        ])}
        hint="Decides the appraisal points. The employee signs it too."
      />
      <Field
        label="When do you need it? (optional)"
        name="neededBy"
        type="date"
        min={today()}
        hint="This is your wish. The promise is the date the employee signs."
        defaultValue={values.neededBy ?? ''}
      />
    </>
  );
}

export const readTerms = (form) => ({
  title: form.title,
  details: form.details,
  doneMeans: form.doneMeans,
  difficulty: form.difficulty,
  neededBy: form.neededBy || null,
});

/** The employee's estimate and signature. `changing` asks for a new date. */
export function EstimateForm({ work, changing, onSend }) {
  const { user } = useAuth();
  const [type, setType] = useState('typed');
  const [agreed, setAgreed] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const pad = useRef(null);
  const promise = `I, ${user.name}, will finish "${work.title}" by ${
    dueDate ? formatDay(dueDate) : '(pick a date)'
  }.`;

  async function submit(form) {
    if (type === 'drawn' && pad.current.isEmpty()) {
      throw new Error('Draw your signature first.');
    }
    if (!agreed) throw new Error('Tick the box to confirm your promise.');
    await onSend({
      dueDate: form.dueDate,
      hours: form.hours ? Number(form.hours) : null,
      note: form.note,
      termsHash: work.termsHash,
      signatureType: type,
      signature: type === 'drawn' ? pad.current.toDataURL('image/png') : form.name,
      agreed: true,
    });
  }

  return (
    <Form
      onSubmit={submit}
      submitLabel={changing ? 'Sign and ask for this new date' : 'Sign and send to boss'}
      success="Signed and sent"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="I can finish by"
          name="dueDate"
          type="date"
          min={today()}
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          required
        />
        <Field
          label="Hours of work (optional)"
          name="hours"
          type="number"
          min="0.5"
          step="0.5"
        />
      </div>
      <Field
        label={changing ? 'Why do you need a new date?' : 'Note or concern (optional)'}
        name="note"
        multiline
        rows={2}
        hint="Raise problems now. This is saved with your signature."
        required={changing}
      />
      <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm">
        <Checkbox
          checked={agreed}
          onCheckedChange={(value) => setAgreed(value === true)}
        />
        <span>
          <strong>My promise:</strong> {promise} I understand this is saved with my
          signature.
        </span>
      </label>
      <Tabs value={type} onValueChange={setType}>
        <TabsList>
          <TabsTrigger value="typed">Type my name</TabsTrigger>
          <TabsTrigger value="drawn">Draw</TabsTrigger>
        </TabsList>
        <TabsContent value="typed">
          <Field label="Signature (your full name)" name="name" required />
        </TabsContent>
        <TabsContent value="drawn">
          <DrawArea padRef={pad} />
        </TabsContent>
      </Tabs>
    </Form>
  );
}
