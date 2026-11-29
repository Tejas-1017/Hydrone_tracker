// The wording of the signed work document, kept apart from PDF drawing so it can
// be tested. It is available as soon as the employee signs.

const clock = require('./clock');

/** A calendar date (YYYY-MM-DD) as "8 December 2026". */
const day = (value) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  );

/** A moment, shown in the record's time zone. */
const moment = (value, timeZone) =>
  `${new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value))} (${timeZone})`;

/** One signature. Older records also show the boss's approval. */
function signedBlocks(record, signed, title) {
  const at = (value) => moment(value, record.timezone);
  const blocks = [
    ['heading', title],
    ['strong', `Date signed: ${at(signed.signedAt)}`],
    ['strong', `Finish date: ${day(signed.dueDate)}`],
  ];
  if (signed.approvedAt) {
    blocks.push([
      'text',
      `Approved: ${at(signed.approvedAt)} by ${signed.approvedByName}`,
    ]);
  }
  blocks.push(
    ['text', `Task: ${signed.terms.title}`],
    ['text', `Done means: ${signed.terms.doneMeans}`],
    ['text', `Difficulty: ${signed.terms.difficulty}`],
  );
  if (signed.terms.details) blocks.push(['text', `Details: ${signed.terms.details}`]);
  if (signed.hours) blocks.push(['text', `Estimated effort: ${signed.hours} hours`]);
  if (signed.note) blocks.push(['text', `Employee note: ${signed.note}`]);
  blocks.push(
    [
      'text',
      `Promise: I, ${record.employeeName}, will finish "${signed.terms.title}" by ${day(signed.dueDate)}.`,
    ],
    ['signature', signed],
    ['text', `Signed by ${record.employeeName} on ${at(signed.signedAt)}`],
    ['text', `Fingerprint (SHA-256): ${signed.hash}`],
  );
  return blocks;
}

function updateBlocks(record) {
  const blocks = [['heading', 'Work updates']];
  if (!record.updates?.length) blocks.push(['text', 'No updates yet.']);
  for (const u of record.updates ?? []) {
    blocks.push(['text', `${moment(u.at, record.timezone)} - ${u.text}`]);
  }
  return blocks;
}

/** The status in words, worked out from the record. */
function statusWords(record) {
  if (record.status === 'in_progress') {
    return record.overdue ? 'OVERDUE, not finished' : 'In progress';
  }
  const late = record.submittedLate ? 'late' : 'on time';
  if (record.status === 'submitted') return `Submitted ${late}, waiting for review`;
  if (record.status === 'completed') return `Completed ${late}`;
  if (record.status === 'cancelled') return 'Cancelled';
  return 'Not signed yet';
}

const RECENT_DAYS = 14;

/** Open work, plus work completed recently (or since the date `from`). */
function onSheet(records, from, now = clock.now()) {
  const since = from
    ? new Date(`${from}T00:00:00Z`)
    : new Date(now.getTime() - RECENT_DAYS * 24 * 3600 * 1000);
  return records.filter(
    (r) =>
      r.status !== 'completed' || new Date(r.points?.awardedAt ?? r.updatedAt) >= since,
  );
}

/** One combined sheet: every task with its updates, date and signature. */
function taskSheetDocument(records, generatedAt) {
  const people = new Map();
  for (const r of records) {
    const key = String(r.employeeId);
    people.set(key, [...(people.get(key) ?? []), r]);
  }
  const blocks = [];
  for (const tasks of people.values()) {
    if (blocks.length) blocks.push(['page', '']);
    blocks.push(
      ['title', 'Task sheet'],
      ['strong', `Employee: ${tasks[0].employeeName}`],
      ['text', `Created: ${moment(generatedAt, tasks[0].timezone)}`],
      ['text', `Tasks on this sheet: ${tasks.length}`],
    );
    tasks.forEach((r, i) => {
      blocks.push(
        ['heading', `${i + 1}. ${r.title}`],
        ['strong', `Work status: ${statusWords(r)}`],
        ['strong', `Deadline: ${r.neededBy ? day(r.neededBy) : 'not set'}`],
        ['text', `Assigned by ${r.bossName} on ${moment(r.events[0].at, r.timezone)}`],
        ['text', `Done means: ${r.doneMeans}`],
      );
      if (r.details) blocks.push(['text', `Details: ${r.details}`]);
      blocks.push(...updateBlocks(r));
      if (['submitted', 'completed'].includes(r.status)) {
        const done = r.events.findLast((e) => e.text.startsWith('submitted'));
        if (done) blocks.push(['text', `Submitted as: ${done.comment}`]);
      }
      const signed = r.agreements.find((g) => g.version === r.activeVersion);
      blocks.push(
        ...(signed
          ? signedBlocks(r, signed, 'Signature')
          : [
              ['heading', 'Signature'],
              ['text', 'Not signed yet for the task as it stands.'],
            ]),
      );
    });
  }
  return blocks;
}

function workDocument(record, generatedAt) {
  const at = (value) => moment(value, record.timezone);
  const blocks = [
    ['title', 'Signed work document'],
    ['strong', record.title],
    ['text', `Assigned by: ${record.bossName}`],
    ['text', `Assigned to: ${record.employeeName}`],
    ['text', `Date assigned: ${at(record.events[0].at)}`],
    ['text', `Document created: ${at(generatedAt)}`],
    ['text', `Current status: ${statusWords(record)}`],
  ];

  const signatures = record.agreements.toReversed();
  for (const agreement of signatures) {
    const state = agreement.version === record.activeVersion ? 'in force' : 'replaced';
    blocks.push(
      ...signedBlocks(record, agreement, `Signature ${agreement.version} (${state})`),
    );
  }
  if (record.proposal) {
    blocks.push(...signedBlocks(record, record.proposal, 'Earlier signed estimate'));
  }
  if (!signatures.length && !record.proposal) {
    blocks.push(['heading', 'Signature'], ['text', 'The employee has not signed yet.']);
  }
  blocks.push(...updateBlocks(record));

  if (record.points) {
    const { total, base, bonus, result } = record.points;
    blocks.push(
      ['heading', 'Appraisal points'],
      [
        'strong',
        `${total} points (base ${base}, adjustment ${bonus}, ${result.replace('_', ' ')})`,
      ],
    );
  }

  blocks.push(['heading', 'History']);
  for (const e of record.events) {
    blocks.push(['text', `${at(e.at)} - ${e.byName} ${e.text}`]);
    if (e.comment) blocks.push(['text', `    "${e.comment}"`]);
  }
  return blocks;
}

module.exports = { workDocument, taskSheetDocument, onSheet };
