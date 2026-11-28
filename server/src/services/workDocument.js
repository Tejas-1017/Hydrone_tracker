// The wording of the signed work document, kept apart from PDF drawing so it can
// be tested. It is available as soon as the employee signs.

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

/** One signed promise: pending (no approval yet) or approved. */
function signedBlocks(record, signed, title) {
  const at = (value) => moment(value, record.timezone);
  const approved = Boolean(signed.approvedAt);
  const blocks = [
    ['heading', title],
    ['strong', `Date signed: ${at(signed.signedAt)}`],
    ['strong', `Promised finish date: ${day(signed.dueDate)}`],
    [
      'strong',
      approved
        ? `Date approved: ${at(signed.approvedAt)} by ${signed.approvedByName}`
        : 'Boss approval: not approved yet',
    ],
    ['text', `Task: ${signed.terms.title}`],
    ['text', `Done means: ${signed.terms.doneMeans}`],
    ['text', `Difficulty: ${signed.terms.difficulty}`],
  ];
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

function workDocument(record, generatedAt) {
  const at = (value) => moment(value, record.timezone);
  const blocks = [
    ['title', 'Signed work document'],
    ['strong', record.title],
    ['text', `Assigned by: ${record.bossName}`],
    ['text', `Assigned to: ${record.employeeName}`],
    ['text', `Date assigned: ${at(record.events[0].at)}`],
    ['text', `Document created: ${at(generatedAt)}`],
    ['text', `Current status: ${record.status.replaceAll('_', ' ')}`],
  ];

  if (record.proposal) {
    blocks.push(
      ...signedBlocks(
        record,
        record.proposal,
        record.activeVersion
          ? 'Signed request for a new date (waiting for the boss)'
          : 'Signed by the employee (waiting for the boss)',
      ),
    );
  }
  for (const agreement of record.agreements.toReversed()) {
    const state = agreement.version === record.activeVersion ? 'in force' : 'replaced';
    blocks.push(
      ...signedBlocks(
        record,
        agreement,
        `Approved promise, version ${agreement.version} (${state})`,
      ),
    );
  }
  if (!record.proposal && !record.agreements.length) {
    blocks.push(
      ['heading', 'Signature'],
      ['text', 'The employee has not signed an approved or pending promise.'],
    );
  }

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

module.exports = { workDocument };
