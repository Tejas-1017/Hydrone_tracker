'use client';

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
import { EstimateForm, TermsFields, readTerms } from '@/components/work-forms';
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
  const { proposal, agreements, activeVersion, employeeName } = work;
  const signed = proposal ?? agreements.at(-1);
  return (
    <Card className={signed ? 'border-emerald-600' : ''}>
      <CardHeader>
        <CardTitle className="text-lg">Signed document</CardTitle>
        <CardDescription>
          {signed
            ? `${employeeName} signed on ${formatDateTime(signed.signedAt)}.`
            : `${employeeName} has not signed yet.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {proposal && (
          <Promise_
            record={proposal}
            name={employeeName}
            heading="Signed, waiting for boss approval"
          />
        )}
        {agreements.toReversed().map((g) => (
          <Promise_
            key={g.version}
            record={g}
            name={employeeName}
            heading={`Version ${g.version}: ${
              g.version === activeVersion
                ? 'approved and locked'
                : 'replaced (kept on record)'
            }`}
          >
            <p className="text-emerald-700">
              ✓ Approved by {g.approvedByName}, {formatDateTime(g.approvedAt)}
            </p>
          </Promise_>
        ))}
        {!activeVersion && (
          <p className="text-sm text-muted-foreground">
            No promise is approved right now, so this work cannot count as late.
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
  const { status, myRole, proposal, notices } = work;
  const [panel, setPanel] = useState(null);
  const toggle = (name) => setPanel(panel === name ? null : name);

  if (myRole === 'employee') {
    const waiting = notices.filter((n) => !n.repliedAt);
    return (
      <>
        {waiting.map((n) => (
          <ActionCard key={n._id} title="Late notice from your boss">
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{n.message}</p>
            <Form
              onSubmit={(body) => post(`notices/${n._id}/reply`, body)}
              submitLabel="I have seen this: send my reply"
              success="Reply saved"
            >
              <Field label="Your reply" name="reply" multiline rows={3} required />
            </Form>
          </ActionCard>
        ))}
        {['awaiting_estimate', 'declined'].includes(status) && (
          <ActionCard
            title="When can you finish this?"
            description="Read the task below. Give your own date and sign it."
          >
            <EstimateForm work={work} onSend={(body) => post('estimate', body)} />
            {status === 'awaiting_estimate' && (
              <div className="border-t pt-3">
                <Button variant="outline" onClick={() => toggle('decline')}>
                  I cannot accept this
                </Button>
                {panel === 'decline' && (
                  <div className="mt-3">
                    <Form
                      onSubmit={({ reason }) =>
                        post('decline', { reason, termsHash: work.termsHash })
                      }
                      submitLabel="Send reason to boss"
                    >
                      <Field label="Why not?" name="reason" multiline required />
                    </Form>
                  </div>
                )}
              </div>
            )}
          </ActionCard>
        )}
        {status === 'in_progress' && (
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
            <div className="border-t pt-3">
              {proposal ? (
                <p className="text-sm">
                  Your request for {formatDay(proposal.dueDate)} is waiting. Your signed
                  date still counts until the boss approves.
                </p>
              ) : (
                <Button variant="outline" onClick={() => toggle('change')}>
                  I need a new date
                </Button>
              )}
              {panel === 'change' && !proposal && (
                <div className="mt-3">
                  <EstimateForm
                    work={work}
                    changing
                    onSend={(body) => post('estimate', body)}
                  />
                </div>
              )}
            </div>
          </ActionCard>
        )}
      </>
    );
  }

  if (myRole !== 'boss') return null;
  const decision = (approve, reason) =>
    post('decision', { approve, proposalHash: proposal.hash, ...(reason && { reason }) });

  return (
    <>
      {proposal && (
        <ActionCard
          title={
            status === 'in_progress'
              ? `${work.employeeName} asks for a new date`
              : `${work.employeeName} signed an estimate`
          }
          description="Approving locks it as the promise."
        >
          <p className="text-sm">Read the signed document above, then decide.</p>
          <Button onClick={() => decision(true)}>
            Approve: due {formatDay(proposal.dueDate)}
          </Button>
          <div className="border-t pt-3">
            <Form
              onSubmit={({ reason }) => decision(false, reason)}
              submitLabel="Do not approve"
            >
              <Field label="If not, why?" name="reason" multiline rows={2} required />
            </Form>
          </div>
        </ActionCard>
      )}
      {status === 'submitted' && (
        <ActionCard title="Review the finished work">
          <p className="rounded-lg bg-slate-50 p-3 text-sm">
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
            <p className="text-emerald-700">
              ✓ Sent by {work.bossName}, {formatDateTime(n.sentAt)}
            </p>
            <p className="rounded bg-red-50 p-2 text-red-900">{n.message}</p>
            {n.repliedAt ? (
              <p className="rounded bg-slate-100 p-2">
                <strong>
                  {work.employeeName} replied, {formatDateTime(n.repliedAt)}:
                </strong>{' '}
                {n.reply}
              </p>
            ) : (
              <p className="text-amber-700">No reply yet.</p>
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
        <CardTitle>Change or cancel</CardTitle>
        <CardDescription>
          Changing the task ends the current promise: the employee must sign again. The
          old one stays in the record.
        </CardDescription>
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
                () => post('cancel', { reason: 'Cancelled by the boss' }),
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
    ['decision', 'review'].includes(path) && body.approve
      ? action.run(() => post(path, body), 'Approved')
      : post(path, body);

  return (
    <>
      <Link href="/" className="text-sm text-primary hover:underline">
        ← All work
      </Link>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{work.title}</h1>
          <Status {...workStatus(work)} />
        </div>
        <p className="text-sm text-muted-foreground">
          {work.bossName} gave this to {work.employeeName}
        </p>
        {work.status !== 'cancelled' && (
          <Steps steps={STEPS} current={stepOf(work.status)} />
        )}
        <p
          className={`rounded-lg p-3 text-sm font-semibold text-white ${
            work.myRole === 'boss' ? 'bg-indigo-900' : 'bg-emerald-800'
          }`}
        >
          {work.myRole === 'boss' && 'BOSS VIEW: you gave out this work.'}
          {work.myRole === 'employee' && 'EMPLOYEE VIEW: this work is yours to do.'}
          {work.myRole === 'admin' && 'ADMIN VIEW: read only.'}
        </p>
        <p className="rounded-lg bg-blue-50 p-3 text-sm font-medium">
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
            <p className="rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-900">
              {work.points.total} appraisal points (base {work.points.base}, adjustment{' '}
              {work.points.bonus > 0 && '+'}
              {work.points.bonus}, {POINT_RESULT[work.points.result].label.toLowerCase()})
            </p>
          )}
          {work.neededBy && (
            <p>
              <strong>Boss needs it by:</strong> {formatDay(work.neededBy)}
            </p>
          )}
          <p className="text-muted-foreground">Dates use {work.timezone} time.</p>
        </CardContent>
      </Card>

      <SignedDocument work={work} url={url} />

      <NextActions key={work.rev} work={work} post={postSafely} />
      <Notices work={work} />

      <Card>
        <CardHeader>
          <CardTitle>Full history</CardTitle>
          <CardDescription>Everything that happened, in order.</CardDescription>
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
                  <p className="mt-1 rounded bg-slate-50 px-3 py-1.5">“{e.comment}”</p>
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
