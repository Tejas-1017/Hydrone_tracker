const cron = require('node-cron');
const lifecycle = require('../services/lifecycle');
const meetings = require('../services/meetings');
const reports = require('../services/reports');
const notifications = require('../services/notifications');

// Every task must be idempotent: a re-run is a no-op for processed records.
const tasks = [
  ['reconcile', lifecycle.reconcileActive],
  ['missed-meetings', meetings.sweepMissed],
  ['signature-reminders', notifications.remindSigners],
  ['meeting-reminders', notifications.remindMeetings],
  ['pre-meeting-reports', reports.generateDueReports],
];

async function runJobs() {
  for (const [name, task] of tasks) {
    try {
      await task();
    } catch (err) {
      console.error(`Job ${name} failed:`, err.message);
    }
  }
}

function startJobs() {
  return cron.schedule('*/15 * * * *', runJobs, { noOverlap: true });
}

module.exports = { tasks, runJobs, startJobs };
