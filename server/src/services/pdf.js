// Note: pdfkit's built-in Helvetica covers Latin text only. Register a Unicode
// font here if names or content use other scripts.
const fs = require('node:fs');
const { workDocument, taskSheetDocument } = require('./workDocument');
const clock = require('./clock');

function newDocument() {
  // Loaded on first use so the server starts quickly.
  const PDFDocument = require('pdfkit');
  return new PDFDocument({ margin: 50 });
}

function render(res, filename, draw) {
  const doc = newDocument();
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

function drawBlocks(doc, blocks) {
  for (const [kind, value] of blocks) {
    if (kind === 'title') {
      doc.font('Helvetica-Bold').fontSize(18).text(value).font('Helvetica');
    } else if (kind === 'heading') {
      heading(doc, value);
    } else if (kind === 'strong') {
      doc.font('Helvetica-Bold').fontSize(11).text(value).font('Helvetica');
    } else if (kind === 'signature') {
      drawSignature(doc, value);
    } else if (kind === 'page') {
      doc.addPage();
    } else {
      body(doc, value);
    }
  }
}

/** The signed work document. Its wording comes from workDocument.js. */
function workRecord(res, record) {
  const signedOn = record.agreements.at(-1) ?? record.proposal;
  const date = signedOn
    ? `-signed-${new Date(signedOn.signedAt).toISOString().slice(0, 10)}`
    : '';
  render(res, `work${date}.pdf`, (doc) =>
    drawBlocks(doc, workDocument(record, clock.now())),
  );
}

function taskSheet(res, records) {
  const date = clock.now().toISOString().slice(0, 10);
  render(res, `task-sheet-${date}.pdf`, (doc) =>
    drawBlocks(doc, taskSheetDocument(records, clock.now())),
  );
}

/** Writes one PDF to a file on this computer. */
function writeBlocks(file, blocks) {
  return new Promise((resolve, reject) => {
    const doc = newDocument();
    const out = fs.createWriteStream(file);
    out.on('finish', resolve);
    out.on('error', reject);
    doc.pipe(out);
    drawBlocks(doc, blocks);
    doc.end();
  });
}

module.exports = { signedProject, meetingRecord, workRecord, taskSheet, writeBlocks };
