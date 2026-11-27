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

The sign-in page has one-click buttons for each demo person. To type it instead,
all accounts use the password `demo-password`. The **How it works** page explains
the app, and **Home** lists what each person needs to do next.

| Account            | Role            |
| ------------------ | --------------- |
| `lead@demo.test`   | Project lead    |
| `member@demo.test` | Member / scribe |
| `boss@demo.test`   | Approver (Boss) |
| `viewer@demo.test` | Viewer          |
| `admin@demo.test`  | Global admin    |

## 10-minute walkthrough

Use a private window if you want two people signed in at once.

1. **Approver, before publishing:** open _Survey drone payload_, then _Week 2_,
   then the _Report_ tab. There is no report, because drafts are hidden.
2. **Lead:** on Home, press _Review_. Try _Show source data_ (every number comes
   from code) and _Edit_, then _Publish report_. Download the PDF.
3. **Approver:** the report is now visible.
4. **Approver:** on Home, press _Sign_ for _Flight log analyser_. It is the last
   signature, so the project locks and weekly meetings appear. Download the
   signed copy from the _Agreement_ tab.
5. **Lead:** on that project, press _Change signed text_ and edit the
   description. Signatures reset and everyone must sign again.
6. **Member:** on the drone project, _Week 2_, send a check-in and change a task
   to _Done_ in the _Tasks_ tab.
7. **Lead:** open _Battery swap station_ (draft). Edit it, use the _Team_ tab,
   then _Send for signing_.
8. **Member:** on the drone project, open _Week 1_, then _Minutes_. Add a
   correction: the original text stays.
9. **Viewer:** confirm everything is read-only.
10. **Admin:** open _Access_ to choose who may create projects.

New minutes only open after a meeting's start time. To try that, the lead can
reschedule a meeting a few minutes ahead (the _Settings_ tab).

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

The screens (Next.js and shadcn/ui) are in `client/app` and `client/components`.
The wording for statuses and roles is in `client/lib/labels.js`, and the Home
to-do list is in `client/lib/todos.js`.

## Decide: keep or change

These were chosen for you. The first seven were suggested defaults that you
accepted with "ok"; confirm they match how your team works.

| #   | Current behaviour                                                                                                   | Change it in                                 |
| --- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1   | Anyone can register. An admin grants project creation. The creator becomes lead and must sign.                      | `routes/auth.js`, `services/projects.js`     |
| 2   | Admins can view every project but cannot sign or edit unless they are members. They do not see drafts.              | `middleware/auth.js`                         |
| 3   | An amendment keeps past meetings, drops future ones and rebuilds them after re-signing. Signed versions are kept.   | `services/lifecycle.js`, `meetings.js`       |
| 4   | After sign-off, title, deadline and members change only by amendment. The Agreement and Team tabs do this.          | `services/signing.js`, `components/team.jsx` |
| 5   | The lead assigns a scribe per meeting.                                                                              | `routes/meetings.js`                         |
| 6   | One time zone per project. A meeting on the deadline day counts. A daylight-saving change can shift the local hour. | `services/meetings.js`                       |
| 7   | `missed` after 48 hours without minutes (late minutes are still accepted). The lead marks the project completed.    | `MISSED_AFTER_MS` in `services/meetings.js`  |

Other choices made while building:

| Current behaviour                                                                                       | Change it in                |
| ------------------------------------------------------------------------------------------------------- | --------------------------- |
| Meetings start at the time of day of the last signature.                                                | `weeklyDates`               |
| The draft report is made 24h ahead. Later check-ins need _Regenerate_, which replaces the lead's edits. | `services/reports.js`       |
| Meeting and check-in reminders go 48h ahead; signature reminders daily.                                 | `services/notifications.js` |
| All project members can read check-ins and tasks, even before the report is published.                  | `routes/meetings.js`        |
| The report editor covers summary, status and lists, not member highlights.                              | `components/report.jsx`     |
| The minutes form adds one new task at a time (the API accepts up to 50).                                | `components/minutes.jsx`    |
| Model is `claude-sonnet-5`, as in `build.md`. Set `LLM_MODEL` to change it.                             | `server/.env`               |
| The theme is light with a blue main colour.                                                             | `client/app/globals.css`    |

## Before real use

- [ ] Run with a real `LLM_API_KEY` and read several reports. Only a mock and
      the offline template have been tried. Schema checks cannot prove the text
      is true, so the lead's review matters.
- [ ] Set up real SMTP and send test reminders. No real email has been sent.
- [ ] Use a persistent MongoDB (Atlas or local) with backups.
- [ ] Run the API and the Next.js app (`npm run build -w client`, then
      `npm run start -w client`) behind HTTPS. Set `API_URL` when building the
      client, `NODE_ENV=production` and `CLIENT_ORIGIN` for the API, and Express
      `trust proxy` (all browser requests reach the API through a proxy, so rate
      limits and signature IPs depend on it).
- [ ] Run one server instance, or move the rate limit store to a shared one.
- [ ] There is no password reset or email verification: anyone can register with
      any address.
- [ ] PDFs support Latin text only. Add a Unicode font for other scripts.
- [ ] Check with a lawyer whether drawn or typed signatures with a hash meet
      your legal needs.
- [ ] Review the development-dependency warnings from `npm audit`.
