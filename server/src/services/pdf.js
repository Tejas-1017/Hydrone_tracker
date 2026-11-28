// Note: pdfkit's built-in Helvetica covers Latin text only. Register a Unicode
// font here if names or content use other scripts.
const PDFDocument = require('pdfkit');

function render(res, filename, draw) {
  const doc = new PDFDocument({ margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  doc.pipe(res);
  draw(doc);
  doc.end();
}

const heading = (doc, text) =>
  doc.moveDown().font('Helvetica-Bold').fontSize(13).text(text).font('Helvetica');
const body = (doc, text) => doc.fontSize(10).text(text);
const bullets = (doc, items) =>
  body(doc, items.length ? items.map((i) => `• ${i}`).join('\n') : 'None');
const stamp = (date) => new Date(date).toISOString();

function signedProject(res, { version, signatures, names }) {
  const { snapshot, documentHash, lockedAt, revision } = version;
  render(res, `signed-project-v${revision}.pdf`, (doc) => {
    doc.font('Helvetica-Bold').fontSize(18).text(snapshot.title).font('Helvetica');
    body(doc, `Deadline: ${snapshot.deadline} (${snapshot.timezone})`);
    body(doc, `Revision ${revision}, locked ${stamp(lockedAt)}`);
    body(doc, `SHA-256: ${documentHash}`);
    heading(doc, 'Description');
    body(doc, snapshot.description);
    heading(doc, 'Members');
    bullets(
      doc,
      snapshot.members.map(
        (m) =>
          `${names.get(m.userId) ?? m.userId} — ${m.projectRole}${m.mustSign ? ' (signer)' : ''}`,
      ),
    );
    heading(doc, 'Signatures');
    for (const s of signatures) {
      doc.moveDown(0.5);
      body(doc, `${names.get(String(s.userId)) ?? s.userId} — ${stamp(s.signedAt)}`);
      if (s.type === 'typed') {
        doc.font('Helvetica-Oblique').fontSize(14).text(s.signature).font('Helvetica');
        continue;
      }
      try {
        doc.image(Buffer.from(s.signature.split(',')[1], 'base64'), { fit: [200, 60] });
      } catch {
        body(doc, '(signature image could not be read)');
      }
    }
  });
}

function meetingRecord(res, { project, meeting, report, minutes, names }) {
  render(res, `week-${meeting.weekNumber}.pdf`, (doc) => {
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(`${project.title} — week ${meeting.weekNumber}`)
      .font('Helvetica');
    body(doc, `Meeting: ${stamp(meeting.scheduledAt)}`);
    const r = report.generatedJson;
    heading(doc, `Progress report (${r.status.replaceAll('_', ' ')})`);
    body(doc, r.summary);
    for (const [label, key] of [
      ['Achievements', 'achievements'],
      ['Blockers', 'blockers'],
      ['Risks', 'risks'],
      ['Suggested agenda', 'suggestedAgenda'],
    ]) {
      heading(doc, label);
      bullets(doc, r[key]);
    }
    heading(doc, 'Member highlights');
    bullets(
      doc,
      r.memberHighlights.map((h) => `${h.member}: ${h.highlight}`),
    );
    heading(doc, 'Minutes');
    if (!minutes) {
      body(doc, 'Not submitted yet.');
      return;
    }
    body(
      doc,
      `By ${names.get(String(minutes.writtenBy)) ?? 'unknown'} at ${stamp(minutes.submittedAt)}`,
    );
    body(doc, minutes.content);
    heading(doc, 'Decisions');
    bullets(doc, minutes.decisions);
    for (const a of minutes.addenda) {
      heading(doc, `Addendum — ${stamp(a.at)}`);
      body(doc, a.text);
    }
  });
}

function drawSignature(doc, record) {
  if (record.signatureType === 'typed') {
    doc.font('Helvetica-Oblique').fontSize(14).text(record.signature).font('Helvetica');
    return;
  }
  try {
    doc.image(Buffer.from(record.signature.split(',')[1], 'base64'), { fit: [200, 60] });
  } catch {
    body(doc, '(signature image could not be read)');
  }
}

/** The full evidence for one piece of assigned work. */
function workRecord(res, record) {
  render(res, 'work-record.pdf', (doc) => {
    doc.font('Helvetica-Bold').fontSize(18).text(record.title).font('Helvetica');
    body(doc, `Assigned by ${record.bossName} to ${record.employeeName}`);
    body(doc, `Status: ${record.status.replaceAll('_', ' ')}`);
    body(doc, `Dates are judged in the time zone ${record.timezone}.`);
    heading(doc, 'Signed agreements');
    if (!record.agreements.length) body(doc, 'None. Nothing has been agreed yet.');
    for (const g of record.agreements) {
      doc.moveDown(0.5);
      const state = g.version === record.activeVersion ? 'in force' : 'replaced';
      body(doc, `Version ${g.version} (${state}): finish by ${g.dueDate}`);
      body(doc, `Task: ${g.terms.title}`);
      if (g.terms.details) body(doc, `Details: ${g.terms.details}`);
      body(doc, `Done means: ${g.terms.doneMeans}`);
      if (g.hours) body(doc, `Estimated effort: ${g.hours} hours`);
      if (g.note) body(doc, `Employee note: ${g.note}`);
      body(doc, `Signed by ${record.employeeName} at ${stamp(g.signedAt)}`);
      drawSignature(doc, g);
      body(doc, `Approved by ${g.approvedByName} at ${stamp(g.approvedAt)}`);
      body(doc, `SHA-256: ${g.hash}`);
    }
    heading(doc, 'History');
    for (const e of record.events) {
      body(doc, `${stamp(e.at)} - ${e.byName} ${e.text}`);
      if (e.comment) body(doc, `    "${e.comment}"`);
    }
    doc.moveDown();
    body(doc, 'All times are UTC.');
  });
}

module.exports = { signedProject, meetingRecord, workRecord };
