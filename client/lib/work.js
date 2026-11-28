// Plain-English view of an assignment for the person looking at it.
import { formatDay } from './labels';

export const DIFFICULTY = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const POINT_RESULT = {
  early: { label: 'Early', tone: 'good' },
  on_time: { label: 'On time', tone: 'info' },
  late: { label: 'Late', tone: 'bad' },
};

export const today = () => new Date().toLocaleDateString('en-CA');

export const agreementOf = (a) =>
  a.agreements.find((g) => g.version === a.activeVersion) ?? null;

export const isLate = (a) => a.overdue || a.submittedLate;

const unanswered = (a) => a.notices.some((n) => !n.repliedAt);

/** What this person has to do now, or null if they are not the one to act. */
export function myAction(a) {
  if (a.myRole === 'employee') {
    if (unanswered(a)) return 'Reply to the late notice';
    if (a.status === 'awaiting_estimate') return 'Give your finish date and sign';
    if (a.overdue) return 'Finish and submit the work, which is late';
  }
  if (a.myRole === 'boss') {
    if (a.status === 'awaiting_approval') return 'Approve the estimate';
    if (a.status === 'in_progress' && a.proposal) return 'Answer the date change';
    if (a.status === 'submitted') return 'Review the finished work';
    if (a.status === 'declined')
      return 'Change or cancel the work the employee did not accept';
    const agreed = agreementOf(a)?.dueDate;
    if (a.overdue && !a.notices.some((n) => n.dueDate === agreed)) {
      return 'Send a late notice';
    }
  }
  return null;
}

export function workStatus(a) {
  if (a.overdue) return { label: 'Overdue', tone: 'bad' };
  if (a.status === 'submitted' && a.submittedLate) {
    return { label: 'Submitted late, waiting for review', tone: 'warn' };
  }
  if (a.status === 'completed') {
    return a.submittedLate
      ? { label: 'Completed late', tone: 'warn' }
      : { label: 'Completed on time', tone: 'good' };
  }
  return {
    awaiting_estimate: { label: 'Not accepted yet', tone: 'warn' },
    declined: { label: 'Employee did not accept', tone: 'bad' },
    awaiting_approval: { label: 'Waiting for boss approval', tone: 'info' },
    in_progress: { label: 'In progress', tone: 'info' },
    submitted: { label: 'Waiting for review', tone: 'info' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  }[a.status];
}

export function dateLine(a) {
  const agreed = agreementOf(a);
  const signed = a.proposal ?? agreed;
  const signedOn = signed
    ? ` · signed ${new Date(signed.signedAt).toLocaleDateString(undefined, {
        dateStyle: 'medium',
      })}`
    : '';
  if (agreed) return `Finish by ${formatDay(agreed.dueDate)}${signedOn}`;
  if (a.proposal) {
    return `Proposed finish ${formatDay(a.proposal.dueDate)}${signedOn} (not approved)`;
  }
  return a.neededBy
    ? `Not signed yet. Boss needs it by ${formatDay(a.neededBy)}`
    : 'Not signed yet';
}

/** Who the work is waiting on, for someone with nothing to do. */
export function waitingText(a) {
  if (['awaiting_approval', 'submitted'].includes(a.status)) {
    return `Waiting for ${a.bossName}.`;
  }
  if (a.status === 'declined') return `Waiting for ${a.bossName} to change the task.`;
  return `Waiting for ${a.employeeName}.`;
}

export const STEPS = [
  'Assigned',
  'Estimate signed',
  'Approved',
  'Submitted',
  'Completed',
];

export const stepOf = (status) =>
  ({
    awaiting_estimate: 1,
    declined: 1,
    awaiting_approval: 2,
    in_progress: 3,
    submitted: 4,
    completed: 5,
  })[status];
