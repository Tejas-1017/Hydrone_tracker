// Keeps copies of the signed documents and task sheets in a folder on the
// computer that runs the relay: one sub-folder per employee.
const fs = require('node:fs');
const path = require('node:path');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const { workDocument, taskSheetDocument, onSheet } = require('./workDocument');
const { lateness } = require('./assignments');
const { writeBlocks } = require('./pdf');
const clock = require('./clock');

const safe = (value) =>
  value
    .replace(/[^\p{L}\p{N} _()-]+/gu, ' ')
    .trim()
    .slice(0, 60) || 'unnamed';
const tail = (id) => String(id).slice(-6);

/**
 * Rewrites the files of employees whose work changed. `seen` remembers what was
 * already written. Returns the number of files written.
 */
async function syncRecords(folder, seen) {
  const filter = { status: { $ne: 'cancelled' } };
  const stamps = new Map();
  for (const a of await Assignment.find(filter).select('employeeId updatedAt').lean()) {
    const key = String(a.employeeId);
    stamps.set(key, `${stamps.get(key) ?? ''}${a._id}@${+a.updatedAt};`);
  }
  let written = 0;
  for (const [employeeId, stamp] of stamps) {
    if (seen.get(employeeId) === stamp) continue;
    const found = await Assignment.find({ ...filter, employeeId }).sort({ createdAt: 1 });
    const users = await User.find({
      _id: { $in: found.flatMap((a) => [a.bossId, a.employeeId]) },
    });
    const names = new Map(users.map((u) => [String(u._id), u.name]));
    const records = found.map((a) => ({
      ...a.toObject(),
      ...lateness(a),
      bossName: names.get(String(a.bossId)),
      employeeName: names.get(String(a.employeeId)),
    }));
    const who = path.join(
      folder,
      `${safe(records[0].employeeName ?? 'unknown')} (${tail(employeeId)})`,
    );
    fs.mkdirSync(who, { recursive: true });
    const now = clock.now();
    for (const r of records.filter((x) => x.agreements.length || x.proposal)) {
      const name = `Signed - ${safe(r.title)} (${tail(r._id)}).pdf`;
      await writeBlocks(path.join(who, name), workDocument(r, now));
      written += 1;
    }
    const current = onSheet(records);
    if (current.length) {
      // One sheet per day with changes, so earlier meetings keep theirs.
      const name = `Task sheet ${now.toLocaleDateString('en-CA')}.pdf`;
      await writeBlocks(path.join(who, name), taskSheetDocument(current, now));
      written += 1;
    }
    seen.set(employeeId, stamp);
  }
  return written;
}

module.exports = { syncRecords };
