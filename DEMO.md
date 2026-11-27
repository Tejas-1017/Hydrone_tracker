# Demo and decision guide

## Start

```sh
npm install     # first time only
npm run demo    # then open http://localhost:5173
```

No MongoDB, `.env`, API key or email account is needed. The data is temporary:
stop with Ctrl+C and run it again for a fresh start. The first run may download
MongoDB (several hundred MB). Ports 4000 and 5173 must be free.

**The report text in the demo is not AI.** A fixed template
(`offline-demo-template`) fills it in so you can try the workflow.

All accounts use the password `demo-password`.

| Account            | Role            |
| ------------------ | --------------- |
| `lead@demo.test`   | Project lead    |
| `member@demo.test` | Member / scribe |
| `boss@demo.test`   | Approver (Boss) |
| `viewer@demo.test` | Viewer          |
| `admin@demo.test`  | Global admin    |

## 10-minute walkthrough

Use a private window if you want two people signed in at once.

1. **Boss, before publishing:** open _Survey drone payload_ → _Week 2_. There is
   no report, because drafts are hidden.
2. **Lead:** open the same meeting. A draft is there. Try _Source data_ (every
   number comes from code), _Edit_, then _Publish_. Download the PDF.
3. **Boss:** reload. The report is now visible.
4. **Boss:** open _Flight log analyser_ and draw a signature. It is the last one,
   so the project locks and weekly meetings appear. Download the signed PDF.
5. **Lead:** on that project press _Amend_ and change the description.
   Signatures reset and everyone must sign again.
6. **Member:** on the drone project, _Week 2_, update your check-in and move a
   task to _done_.
7. **Lead:** open _Battery swap station_ (draft). Edit it, change members and
   request sign-off.
8. **Member:** on the drone project open _Week 1_ to see locked minutes. Add an
   addendum: the original text stays.
9. **Viewer:** confirm everything is read-only.
10. **Admin:** open _Users_ to choose who may create projects.

New minutes only open after a meeting's start time. To try that, the lead can
reschedule a meeting a few minutes ahead (_Lead controls_).

## What the work is

| Step     | What happens                                          | Main code (`server/src`)                 |
| -------- | ----------------------------------------------------- | ---------------------------------------- |
| Accounts | Login cookie, global and per-project roles            | `middleware/auth.js`                     |
| Projects | Draft → pending signatures → active → completed       | `services/projects.js`, `projectLock.js` |
| Signing  | SHA-256 of the content, locks on the last signature   | `services/signing.js`                    |
| Meetings | Weekly until the deadline, `missed` if no minutes     | `services/meetings.js`                   |
| Weekly   | Check-ins and tasks; open tasks carry over            | `services/actions.js`                    |
| Reports  | Code computes numbers, the LLM writes, lead publishes | `services/reportInput.js`, `reports.js`  |
| Minutes  | Locked on submit, corrected by addenda                | `services/minutes.js`                    |
| Extras   | PDFs, email reminders, rate limits, audit log         | `services/pdf.js`, `notifications.js`    |

The screens are in `client/src/pages` and `client/src/components`.

## Decide: keep or change

These were chosen for you. The first seven were suggested defaults that you
accepted with "ok"; confirm they match how your team works.

| #   | Current behaviour                                                                                                                          | Change it in                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| 1   | Anyone can register. An admin grants project creation. The creator becomes lead and must sign.                                             | `routes/auth.js`, `services/projects.js`    |
| 2   | Admins can view every project but cannot sign or edit unless they are members. They do not see drafts.                                     | `middleware/auth.js`                        |
| 3   | An amendment keeps past meetings, drops future ones and rebuilds them after re-signing. Signed versions are kept.                          | `services/lifecycle.js`, `meetings.js`      |
| 4   | After sign-off, title, deadline and members change only by amendment. The screen amends text and deadline; member amendments are API only. | `services/signing.js`, `pages/Project.jsx`  |
| 5   | The lead assigns a scribe per meeting.                                                                                                     | `routes/meetings.js`                        |
| 6   | One time zone per project. A meeting on the deadline day counts. A daylight-saving change can shift the local hour.                        | `services/meetings.js`                      |
| 7   | `missed` after 48 hours without minutes (late minutes are still accepted). The lead marks the project completed.                           | `MISSED_AFTER_MS` in `services/meetings.js` |

Other choices made while building:

| Current behaviour                                                                                       | Change it in                   |
| ------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Meetings start at the time of day of the last signature.                                                | `weeklyDates`                  |
| The draft report is made 24h ahead. Later check-ins need _Regenerate_, which replaces the lead's edits. | `services/reports.js`          |
| Meeting and check-in reminders go 48h ahead; signature reminders daily.                                 | `services/notifications.js`    |
| All project members can read check-ins and tasks, even before the report is published.                  | `routes/meetings.js`           |
| The report editor covers summary, status and lists, not member highlights.                              | `components/Report.jsx`        |
| The minutes form adds one new task at a time (the API accepts up to 50).                                | `components/Minutes.jsx`       |
| Model is `claude-sonnet-5`, as in `build.md`. Set `LLM_MODEL` to change it.                             | `server/.env`                  |
| The look is deliberately plain.                                                                         | `client/src/components/ui.jsx` |

## Before real use

- [ ] Run with a real `LLM_API_KEY` and read several reports. Only a mock and
      the offline template have been tried. Schema checks cannot prove the text
      is true, so the lead's review matters.
- [ ] Set up real SMTP and send test reminders. No real email has been sent.
- [ ] Use a persistent MongoDB (Atlas or local) with backups.
- [ ] Serve the built client and API from one HTTPS origin, set
      `NODE_ENV=production` and `CLIENT_ORIGIN`, and set Express `trust proxy`
      if behind a proxy (rate limits and signature IPs depend on it). The server
      does not serve the client files yet.
- [ ] Run one server instance, or move the rate limit store to a shared one.
- [ ] There is no password reset or email verification: anyone can register with
      any address.
- [ ] PDFs support Latin text only. Add a Unicode font for other scripts.
- [ ] Check with a lawyer whether drawn or typed signatures with a hash meet
      your legal needs.
- [ ] Review the development-dependency warnings from `npm audit`.
