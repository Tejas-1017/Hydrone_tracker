'use client';

import { InfoTip } from '@/components/info-tip';
import { useState } from 'react';
import Link from '@/components/link';
import { useParams } from 'next/navigation';
import { Download } from 'lucide-react';
import {
  Confirm,
  Field,
  Form,
  Loading,
  Status,
  Steps,
  useAction,
  useLoad,
} from '@/components/shared';
import { SignForm, TermsFields, readTerms } from '@/components/work-forms';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api, fileUrl } from '@/lib/api';
import { formatDateTime, formatDay } from '@/lib/labels';
import {
  DIFFICULTY,
  POINT_RESULT,
  STEPS,
  agreementOf,
  canSign,
  needsSignature,
  myAction,
  stepOf,
  waitingText,
  workStatus,
} from '@/lib/work';

function Signature({ record }) {
  if (record.signatureType === 'typed') {
    return <p className="font-serif text-2xl italic">{record.signature}</p>;
  }
  return (
    // A stored data URL, so no image optimisation is needed.
    <img src={record.signature} alt="Drawn signature" className="h-16 border-b" />
  );
}

function Promise_({ record, name, heading, children }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-semibold">{heading}</p>
      <dl className="grid gap-1">
        {[
          ['Finish by', formatDay(record.dueDate)],
          ['Hours', record.hours],
          ['Task', record.terms.title],
          ['Done means', record.terms.doneMeans],
          ['Details', record.terms.details],
          ['Employee note', record.note],
        ]
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="inline text-muted-foreground">{label}: </dt>
              <dd className="inline whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
      </dl>
      <Signature record={record} />
      <p className="text-muted-foreground">
        Signed by {name}, {formatDateTime(record.signedAt)}
      </p>
      {children}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Fingerprint (SHA-256)</summary>
        <p className="break-all">{record.hash}</p>
      </details>
    </div>
  );
}

function SignedDocument({ work, url }) {
  const { agreements, activeVersion, employeeName } = work;
  const signed = agreements.at(-1);
  return (
    <Card className={signed ? 'border-brand-5/60' : ''}>
      <CardHeader>
        <CardTitle className="text-lg">Signed document</CardTitle>
        <CardDescription>
          {signed
            ? `${employeeName} signed on ${formatDateTime(signed.signedAt)}.`
            : `${employeeName} has not signed yet.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {agreements.toReversed().map((g) => (
          <Promise_
            key={g.version}
            record={g}
            name={employeeName}
            heading={`Signature ${g.version}: ${
              g.version === activeVersion ? 'in force' : 'replaced (kept on record)'
            }`}
          />
        ))}
        {!activeVersion && (
          <p className="text-sm text-muted-foreground">
            Nothing is signed for the task as it stands, so it cannot count as late.
          </p>
        )}
        {signed && (
          <Button asChild>
            <a href={fileUrl(`${url}/pdf`)}>
              <Download /> Download signed document (PDF)
            </a>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Updates({ work }) {
  if (!work.agreements.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Work updates</CardTitle>
        <CardDescription>These appear on the task sheet.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!work.updates?.length && <p>No updates yet.</p>}
        {work.updates?.toReversed().map((u) => (
          <div key={u.at} className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">{formatDateTime(u.at)}</p>
            <p className="whitespace-pre-wrap">{u.text}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ActionCard({ title, description, children }) {
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

/** Only the forms this person can use right now. */
function NextActions({ work, post }) {
  const { status, myRole, notices } = work;

  if (myRole === 'employee') {
    const waiting = notices.filter((n) => !n.repliedAt);
    return (
      <>
        {waiting.map((n) => (
          <ActionCard key={n._id} title="Late notice from your admin">
            <p className="rounded-lg bg-hover ring-1 ring-brand-6/20 p-3 text-sm text-brand-6">
              {n.message}
            </p>
            <Form
              onSubmit={(body) => post(`notices/${n._id}/reply`, body)}
              submitLabel="I have seen this: send my reply"
              success="Reply saved"
            >
              <Field label="Your reply" name="reply" multiline rows={3} required />
            </Form>
          </ActionCard>
        ))}
        {needsSignature(work) &&
          (canSign(work) ? (
            <ActionCard
              title={`Sign: finish by ${formatDay(work.neededBy)}`}
              description="Read the task below, then sign. Work starts when you sign."
            >
              <SignForm work={work} onSend={(body) => post('sign', body)} />
            </ActionCard>
          ) : (
            <ActionCard
              title="You cannot sign yet"
              description="Ask your admin to set a new finish date."
            />
          ))}
        {status === 'in_progress' && (
          <>
            <ActionCard
              title="Add a work update"
              description="What have you done so far? Your admin sees it on the task sheet."
            >
              <Form
                onSubmit={(body) => post('updates', body)}
                submitLabel="Add update"
                success="Update added"
                reset
              >
                <Field label="Update" name="text" multiline rows={3} required />
              </Form>
            </ActionCard>
            <ActionCard
              title="Finished?"
              description="Say what you did. The submit time is recorded."
            >
              <Form
                onSubmit={(body) => post('submit', body)}
                submitLabel="Submit work"
                success="Work submitted"
              >
                <Field label="What did you complete?" name="note" multiline required />
              </Form>
            </ActionCard>
          </>
        )}
      </>
    );
  }

  if (myRole !== 'boss') return null;

  return (
    <>
      {status === 'submitted' && (
        <ActionCard title="Review the finished work">
          <p className="rounded-lg bg-surface-2 p-3 text-sm">
            {work.events.findLast((e) => e.text.startsWith('submitted'))?.comment}
          </p>
          <Button onClick={() => post('review', { approve: true })}>
            Approve the work
          </Button>
          <div className="border-t pt-3">
            <Form
              onSubmit={({ comment }) => post('review', { approve: false, comment })}
              submitLabel="Send it back"
            >
              <Field label="What is missing?" name="comment" multiline required />
            </Form>
          </div>
        </ActionCard>
      )}
      {(work.overdue || work.submittedLate) &&
        !notices.some((n) => n.dueDate === agreementOf(work).dueDate) && (
          <ActionCard
            title="This work is late"
            description={`The signed date was ${formatDay(agreementOf(work).dueDate)}.`}
          >
            <Form
              onSubmit={(body) => post('late-notice', body)}
              submitLabel="Send late notice"
              success="Notice sent"
              reset
            >
              <Field
                label="Message to the employee"
                name="message"
                multiline
                defaultValue={`You agreed to finish "${work.title}" by ${formatDay(
                  agreementOf(work).dueDate,
                )}. It is late. Please explain.`}
                required
              />
            </Form>
          </ActionCard>
        )}
    </>
  );
}

function Notices({ work }) {
  if (!work.notices.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Late notices</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {work.notices.map((n) => (
          <div key={n._id} className="space-y-2 rounded-lg border p-3 text-sm">
            <p className="text-brand-5">
              ✓ Sent by {work.bossName}, {formatDateTime(n.sentAt)}
            </p>
            <p className="rounded bg-hover ring-1 ring-brand-6/20 p-2 text-brand-6">
              {n.message}
            </p>
            {n.repliedAt ? (
              <p className="rounded bg-surface-3 p-2">
                <strong>
                  {work.employeeName} replied, {formatDateTime(n.repliedAt)}:
                </strong>{' '}
                {n.reply}
              </p>
            ) : (
              <p className="text-brand-6">No reply yet.</p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function BossTools({ work, post }) {
  const [editing, setEditing] = useState(false);
  const action = useAction();
  if (work.myRole !== 'boss' || ['completed', 'cancelled'].includes(work.status)) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Change or cancel
          <InfoTip>
            Changing the task ends the current promise: the employee must sign again. The
            old one stays in the record.
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing(!editing)}>
            {editing ? 'Close' : 'Change the task'}
          </Button>
          <Confirm
            trigger={
              <Button variant="destructive" disabled={action.busy}>
                Cancel work
              </Button>
            }
            title="Cancel this work?"
            description="It cannot be reopened. The record is kept."
            confirmLabel="Cancel work"
            onConfirm={() =>
              action.run(
                () => post('cancel', { reason: 'Cancelled by the admin' }),
                'Cancelled',
              )
            }
          />
        </div>
        {editing && (
          <Form
            onSubmit={async (form) => {
              await post('revise', readTerms(form));
              setEditing(false);
            }}
            submitLabel="Save and ask for a new signature"
          >
            <TermsFields values={work} />
          </Form>
        )}
      </CardContent>
    </Card>
  );
}

export default function WorkRecord() {
  const { id } = useParams();
  const url = `/assignments/${id}`;
  const { data, error, reload } = useLoad(() => api(url), [url]);
  const action = useAction();
  if (!data) return <Loading error={error} />;
  const work = data.assignment;
  const next = myAction(work);

  const post = async (path, body) => {
    await api(`${url}/${path}`, { method: 'POST', body });
    await reload();
  };
  // For plain buttons: shows a failure as a message.
  const postSafely = (path, body) =>
    path === 'review' && body.approve
      ? action.run(() => post(path, body), 'Approved')
      : post(path, body);

  return (
    <>
      <Link href="/" className="text-sm text-brand-5 hover:underline">
        ← All work
      </Link>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">{work.title}</h1>
          <Status {...workStatus(work)} />
        </div>
        <p className="text-sm text-muted-foreground">
          {work.bossName} gave this to {work.employeeName}
        </p>
        {work.status !== 'cancelled' && (
          <Steps steps={STEPS} current={stepOf(work.status)} />
        )}
        <p
          className={`rounded-lg p-3 text-sm font-semibold text-foreground ${
            work.myRole === 'boss'
              ? 'bg-surface-3 ring-1 ring-ocean-cyan/30'
              : 'bg-surface-2 ring-1 ring-line'
          }`}
        >
          {work.myRole === 'boss' && 'ADMIN VIEW: you gave out this work.'}
          {work.myRole === 'employee' && 'EMPLOYEE VIEW: this work is yours to do.'}
          {work.myRole === 'admin' && 'READ-ONLY VIEW: you are watching this work.'}
        </p>
        <p className="rounded-lg bg-brand-3/10 ring-1 ring-line p-3 text-sm font-medium">
          {next
            ? `Your turn: ${next}.`
            : ['completed', 'cancelled'].includes(work.status)
              ? 'This work is closed. The record stays available.'
              : waitingText(work)}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>The task</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {work.details && <p className="whitespace-pre-wrap">{work.details}</p>}
          <p>
            <strong>Done means:</strong> {work.doneMeans}
          </p>
          <p>
            <strong>Difficulty:</strong> {DIFFICULTY[work.difficulty]}
          </p>
          {work.points && (
            <p className="rounded-lg bg-brand-5/10 ring-1 ring-brand-5/20 p-3 font-semibold text-brand-5">
              {work.points.total} appraisal points (base {work.points.base}, adjustment{' '}
              {work.points.bonus > 0 && '+'}
              {work.points.bonus}, {POINT_RESULT[work.points.result].label.toLowerCase()})
            </p>
          )}
          {work.neededBy && (
            <p>
              <strong>Finish by:</strong> {formatDay(work.neededBy)}
            </p>
          )}
          <p className="text-muted-foreground">Dates use {work.timezone} time.</p>
        </CardContent>
      </Card>

      <SignedDocument work={work} url={url} />

      <NextActions key={work.rev} work={work} post={postSafely} />
      <Updates work={work} />
      <Notices work={work} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Full history
            <InfoTip>Everything that happened, in order.</InfoTip>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ol className="space-y-3 border-l-2 pl-4 text-sm">
            {work.events.map((e, i) => (
              <li key={i}>
                <p className="text-xs text-muted-foreground">{formatDateTime(e.at)}</p>
                <p>
                  <strong>{e.byName}</strong> {e.text}
                </p>
                {e.comment && (
                  <p className="mt-1 rounded bg-surface-2 px-3 py-1.5">“{e.comment}”</p>
                )}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <BossTools work={work} post={post} />
    </>
  );
}
