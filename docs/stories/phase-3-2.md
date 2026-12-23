# Phase 3.2 — Team Lead interview, reschedule, result, candidate emails · User stories

> **Planning only. The owner has not approved the build.** Open product points are marked **OQ Q-nnn** (`docs/OPEN_QUESTIONS.md`, Q-222 … Q-240). A criterion that depends on an OQ shows the recommended default and is not final.
> Sources: PRD PIPE-01/02/04..10, RESCH-01..05, HIST-01..03, VIS-01..03, UI-01/05/07, D7, D64, D177–D198 (there is no D199 in the PRD); ADR-024 §2, §6–§8, §15; `docs/pipeline-state-machine.md` (T08–T10, T23–T25, T29, interview sub-actions); `docs/authz-matrix.md` §2.3; `docs/phase-3-questions.md` (part 3.2, block Б). Technical design is ADR-025. Labels: `docs/ux/glossary.md`.

## 1. Scope

| In 3.2                                                                   | PRD / decision                         | Source of the assignment                                  |
| ------------------------------------------------------------------------ | -------------------------------------- | --------------------------------------------------------- |
| T08 schedule the TL interview (Meet link, date, duration)                | §6.1 #4, PIPE-04, RESCH-05, D179, D186 | ADR-024 §2 row 1; state machine header                    |
| T09 «Пройдено», T10 «Не пройдено», by the TL or on his behalf            | PIPE-08, D178, D186                    | same                                                      |
| Recruiter changes time or link; TL request, confirm, counter-proposal    | RESCH-01..03, RESCH-05                 | state machine header («interview sub-actions»)            |
| No-show                                                                  | RESCH-04, D186                         | same                                                      |
| Reject from `TL_INTERVIEW`                                               | T23                                    | state machine T23 («arrives with 3.2»)                    |
| Withdraw, move back and undo from `TL_INTERVIEW`                         | T24, T25, T29, D181                    | **inferred**: 3.1 built them only up to `SUBMITTED_TO_TL` |
| Screening invitation when the Meet link is first added                   | D187, D194 (9)                         | ADR-024 §17 Q9                                            |
| TL interview invitation, «Позначити як надіслане вручну»                 | PIPE-05, D7, D187                      | ADR-024 §15                                               |
| Candidate reminders 24 h and 1 h                                         | PIPE-05, D187                          | **conflict** with D177 / §15 phase 5 → OQ Q-222           |
| Read-only «Календар» (screenings and TL interviews), «Додати в календар» | D177, D64, UI-04                       | PRD §15 row 3; `phase-3-questions.md` 3.2                 |
| «Мої задачі» for the interview                                           | UI-01, D186                            | D177                                                      |

| Not in 3.2                                                                                    | Goes to                       | Source               |
| --------------------------------------------------------------------------------------------- | ----------------------------- | -------------------- |
| Routing hand-over, successor application, «Повернути в роботу» (T02, T03)                     | 3.3                           | ADR-024 §2, §15      |
| Polygraph attempt, assignment, result, review (T11–T14d), polygraph email and calendar events | 3.4                           | state machine header |
| Offer and offer email; probation                                                              | 3.5; 3.6                      | same                 |
| Comments, @mentions, private notes                                                            | 3.1b (not built by this plan) | D194 (11)            |
| Bell, staff emails, staff reminders                                                           | Phase 5                       | D177                 |
| Statistics screens                                                                            | Phase 4                       | ADR-024 §15          |
| Rejection email to the candidate                                                              | never in v1                   | D187                 |
| Google Calendar creation or sync                                                              | Phase 6 / post-launch         | PIPE-04, D61         |
| Real sending domain and DNS                                                                   | launch (Phase 7)              | D192                 |

## 2. Shared rules (all stories)

- Write order, errors, `expectedVersion`, idempotency, rate limit and soft delete: as `phase-3-1.md`. Every interview write bumps the application `version`; the loser of a race gets 409 `STALE_STATE` and «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»
- **Out of scope → 404. Finance → 404. No grant → 403.** Recruiter who is only the sourcer reads and gets 403 on writes. A recruiter who is not the owner sees the D198 line.
- **Vacancy guard:** T08 and T09 are refused on `ON_HOLD` (`VACANCY_ON_HOLD`) and `FILLED`/`CANCELLED` (`VACANCY_NOT_OPEN`). T10, reject, withdraw and move back stay possible (D182, D194 (8)). Interview sub-actions on such a vacancy: OQ Q-229.
- Time is stored in UTC and shown in Europe/Kyiv. Winter offset UTC+2, summer UTC+3.
- One event per change, append-only; no addresses, phone numbers or feedback text in the event payload. Free text goes to the purgeable side. Staff notifications are events with addressees only (D177).
- Live updates: every write refreshes the card, board, «Мої задачі» and calendar of other users who can see the application, without a page reload. A dialog opened on old data ends with `STALE_STATE`.
- Statistics: nothing is displayed in 3.2. The events keep what STAT-03/05 need (reschedule requests, no-shows by side, on-behalf flag, result dates). Stage counters move in the same transaction.
- Deleted candidate, application or vacancy → 404, gone from calendar and tasks. Restored → visible again. Purge cancels unsent emails.
- Deactivated TL: the result can be recorded on behalf; reassignment follows ROLE-06. Deactivated owner: Head Recruiter or Admin act.

### 2.1 Who may do what

| Action                                                  | Admin | Head Recruiter (vertical) | Recruiter owner        | Team Lead of the application         | Head HR / HR                             | Finance |
| ------------------------------------------------------- | ----- | ------------------------- | ---------------------- | ------------------------------------ | ---------------------------------------- | ------- |
| Schedule; change time/link; confirm or counter; no-show | yes   | yes                       | yes                    | 403                                  | 403                                      | 404     |
| Request reschedule; accept a counter-proposal           | yes   | 403                       | 403                    | yes                                  | 403                                      | 404     |
| Result Pass / Reject                                    | yes   | yes, on behalf            | yes, on behalf         | yes                                  | 403                                      | 404     |
| Reject / withdraw at `TL_INTERVIEW`                     | yes   | yes                       | yes                    | 403 (reject only through the result) | 403                                      | 404     |
| Move back to «У тімліда»                                | yes   | yes                       | 403                    | 403                                  | 403                                      | 404     |
| Mark «надіслано вручну» (OQ Q-227)                      | yes   | yes                       | yes                    | 403                                  | 403                                      | 404     |
| Calendar (read)                                         | all   | vertical                  | own (owner or sourcer) | own applications                     | only applications that reached Polygraph | 404     |

Team Lead of another vacancy and users of another vertical → 404.

### 2.2 Worked dates (fixed clock in tests)

| Rule                                      | Example                                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Interview                                 | Tue 12.01.2027 15:00–15:45 Kyiv (13:00 UTC), duration 45                                                        |
| Reminders (OQ Q-222)                      | Mon 11.01 15:00 and Tue 12.01 14:00 Kyiv                                                                        |
| After a confirmed move to Thu 14.01 11:00 | old reminders cancelled; new ones Wed 13.01 11:00 and Thu 14.01 10:00                                           |
| Summer time starts 28.03.2027             | interview Mon 29.03 10:00 Kyiv (07:00 UTC) → 24 h reminder Sun 28.03 07:00 UTC = 10:00 Kyiv                     |
| Scheduled under 24 h ahead                | at 12.01 09:00 for 15:00: invitation now, no 24 h reminder, 1 h reminder at 14:00                               |
| «Позначте явку» (D186)                    | from 17:00 on 12.01 if there is no result and no no-show mark                                                   |
| Undo of «Не пройдено»                     | 5 s for the person who recorded it; Head Recruiter/Admin until the end of Tue 19.01.2027 Kyiv if recorded 12.01 |

## 3. Stories

### STORY-PIPE-04-1: Schedule the Team Lead interview («Призначити співбесіду», T08)

As a **Recruiter in Гемблінг** (owner), I want to set the Meet link, time and duration, so that the Team Lead and candidate meet.

- Given «У тімліда» with «Прийнято тімлідом» and an `OPEN` vacancy, When I enter a valid Meet link, a future Kyiv time and confirm, Then the stage is «Співбесіда», one `TL_INTERVIEW` is scheduled (duration default 45 min, editable), counters move, the invitation flow starts (STORY-PIPE-05-1).
- Given the TL has not accepted, Then 409 `TL_NOT_ACCEPTED`; the board does not allow the drop.
- Given an empty or wrong link, or a time in the past, Then 400 on the field and nothing is saved.
- Given the vacancy became `ON_HOLD` while the dialog was open, Then 409 `VACANCY_ON_HOLD`.
- (negative) Team Lead, HR, Head HR, sourcer-only recruiter → 403; other vertical → 404; Finance → 404.

**Data:** `expectedVersion`, `meetUrl` (PIPE-04), `scheduledAt` ≥ now, `durationMinutes` 5–480, interviewer = the application's Team Lead (OQ Q-230). **Events:** `interview.scheduled`, `application.stage_changed`. **Notifications:** TL (event only). **Statistics:** time-to-interview date.
**Edges:** two recruiters schedule at once → one interview only; TL deactivated → scheduling still needs an eligible TL (ROLE-06 reassignment first); overlapping times → OQ Q-230.

### STORY-PIPE-04-2: Change the screening call and add the Meet link

As a **Recruiter** (owner), I want to add or change the screening time and link in «В роботі», so that the candidate gets the invitation (D194 (9)). Behaviour depends on **OQ Q-226**.

- Given a screening without a link and a future time, When I save a link for the first time, Then the invitation flow starts once.
- Given the call time is in the past, or the link first appears in «Передати тімліду», Then no invitation is sent or offered (recommended default).
- Given the link was already sent and I change link or future time, Then OQ Q-225 applies.
- (negative) Team Lead and HR → 403; application not in «В роботі» → 409 `INVALID_TRANSITION`.

**Data:** `meetUrl?`, `scheduledAt?`. **Events:** `interview.updated {field, old, new}`. **Edges:** two quick saves send one invitation; reject or withdraw cancels the screening (D196).

### STORY-RESCH-05-1: The recruiter changes time, link or duration

As a **Recruiter** (owner), I want to move the interview myself, for example at the candidate's request.

- Given a scheduled interview, When I save a new time, link or duration, Then it applies at once, history shows old → new, the TL gets an event and may request another time, reminders are recalculated.
- Given a TL request is pending, When I change the time directly, Then the request closes as answered (OQ Q-231).
- Given a no-show, When I set a new time, Then the interview is scheduled again and «Потрібно перепризначити» disappears.
- Given a past new time or a bad link → 400. Change after the start without a no-show mark: OQ Q-232.
- (negative) Team Lead → 403 (he uses the request); HR → 403; Finance → 404.

**Events:** `interview.updated`. **Notifications:** TL. **Candidate:** OQ Q-225. **Edges:** direct change and TL request at once → loser `STALE_STATE`.

### STORY-RESCH-01-1: The Team Lead requests another time («Запит на перенесення»)

As a **Team Lead in Гемблінг**, I want to propose 1–3 other slots with a comment from my phone.

- Given my scheduled interview, When I send 1–3 future slots and a comment, Then it shows «Очікує перенесення», the old time stays valid and visible until a slot is confirmed, and the recruiter gets a task.
- Given 0 or 4 slots, a past slot or two equal slots → 400. Comment rules: OQ Q-231.
- Given a request is already pending → 409.
- Given this is my second request for this application, Then the Head Recruiter gets a task and an event (RESCH-03, D186). Example: requests on 11.01 and 13.01 → the second one escalates.
- (negative) Team Lead of another vacancy → 404; Recruiter and Head Recruiter → 403 (no on-behalf request); HR → 403.

**Data:** slots, comment (purgeable), `expectedVersion`. **Events:** `interview.reschedule_requested`; `…_escalated`. **Statistics:** TL reschedules (STAT-05). **Edges:** request against a result or a withdrawal → loser `STALE_STATE`.

### STORY-RESCH-02-1: Confirm a slot or counter-propose

As a **Recruiter** (owner), I want to confirm one of the slots or propose others; as a **Team Lead**, I want to accept a counter-proposal.

- Given a pending request, When I confirm a slot (optionally with a new link), Then the interview is scheduled at that time, «Очікує перенесення» disappears, reminders are recalculated, the TL sees the new time.
- Given none fits, When I send 1–3 slots, Then the turn passes to the TL, who accepts one or proposes again (OQ Q-231).
- Given the chosen slot is already in the past → refused; choose another or counter (OQ Q-232).
- (negative) TL cannot confirm his own request; the recruiter cannot accept his own counter-proposal (Admin excepted by the matrix); HR → 403; other vertical → 404.

**Events:** `interview.reschedule_answered`, `interview.updated`. **Edges:** two confirmations → one wins; the recruiter is deactivated while pending → Head Recruiter answers.

### STORY-RESCH-04-1: No-show («Кандидат не зʼявився» / «Тімлід не зʼявився»)

As a **Recruiter** (owner), I want to record who did not come.

- Given the interview start has passed, When I mark one side, Then the card shows «Потрібно перепризначити», the stage stays «Співбесіда», reminders stop.
- Given the start is in the future → refused (OQ Q-233).
- Given this is the second candidate no-show, Then rejection is proposed; nothing closes by itself (D186).
- Given no result and no mark 2 h after the start, Then the task «Позначте явку» appears.
- (negative) Team Lead → 403 (matrix); HR → 403; Finance → 404.

**Events:** `interview.no_show {who}`. **Statistics:** no-shows by side. **Edges:** TL records a result while the recruiter marks a no-show → loser `STALE_STATE`; screening no-show: OQ Q-233.

### STORY-PIPE-08-1: Record the interview result (T09, T10)

As a **Team Lead in Гемблінг**, I want to record «Пройдено» or «Не пройдено» with feedback; as a **Recruiter or Head Recruiter**, I want to record it on his behalf.

- Given a scheduled interview whose start has passed and no pending request, When «Пройдено» with feedback ≥ 10 characters, Then the interview is completed and the application moves to «Поліграф».
- When «Не пройдено» with reason (default «Співбесіду з тімлідом не пройдено») and feedback, Then «Відмова» at once, hand-over after 5 s with «Скасувати» (as a decline; no routing until 3.3).
- Given someone other than the application's TL records it, Then history shows «від імені тімліда» and the TL gets «Зафіксовано за вас» until the end of Kyiv day 3 (D196).
- Given feedback under 10 characters → 400; before the start or with a pending request → 409 `INTERVIEW_NOT_HELD`.
- Given an `ON_HOLD` vacancy: «Пройдено» → 409 `VACANCY_ON_HOLD`; «Не пройдено» is allowed.
- (negative) HR, Head HR, sourcer-only recruiter → 403; another Team Lead → 404; Finance → 404.

**Data:** `expectedVersion`, result, `reasonCode` (OQ Q-234), feedback (purgeable; maximum OQ Q-234; readers OQ Q-235). The next Team Lead never sees reason or feedback (D188). **Events:** `interview.completed {onBehalf}`, `application.stage_changed`, later `application.handed_over`. **Notifications:** owner; TL if on behalf; Head HR/HR for «to schedule polygraph» (events only). **Statistics:** pass/reject, response time.
**Edges:** TL and recruiter record different results at once → one wins; «Пройдено» before 3.4 leaves the application at «Поліграф» (OQ Q-236).

### STORY-PIPE-07-3: Reject, withdraw, move back, undo at «Співбесіда»

As a **Head Recruiter or owning Recruiter**, I want to close or correct an application at the interview stage.

- Given «Співбесіда», When reject or withdraw, Then the open interview and any pending request are cancelled, reminders stop, no routing.
- When Head Recruiter moves back with a comment, Then «У тімліда» with «Прийнято тімлідом», interview cancelled.
- When a rejection is undone, Then the application returns to «Співбесіда» and the cancelled interview is scheduled again with its link (D196 (1)); a past time stays past and the recruiter reschedules. After «Не пройдено» the recorded result is removed from the live interview and stays in history.
- Given `CANCELLED` vacancy → undo refused (D197); «Самовідвід» is never undone.
- (negative) recruiter owner cannot move back (403); TL cannot withdraw (403); HR → 403.

**Events:** `stage_changed {via}`, `application.handover_revoked`. **Edges:** undo vs finalize as ADR-024 §6; the candidate already has another active application in the group → 409 `ACTIVE_APPLICATION_IN_GROUP`. Candidate message about a cancelled interview: OQ Q-225.

### STORY-PIPE-05-1: Candidate invitation by email

As a **Recruiter** (owner), I want the candidate to receive the date, time and Meet link automatically.

- Given an email and consent, When the interview is scheduled, Then one email in Ukrainian with Kyiv time and the link is sent and history shows it was sent.
- Given the mail service fails, Then scheduling still succeeds; the card shows the failure (OQ Q-228).
- Given no email or no consent, Then nothing is sent (STORY-PIPE-05-3).
- Given a repeated request or double click → one email.
- (negative) No email goes to a candidate without consent, or of a deleted or purged one. A Team Lead never sees the address or phone in the delivery block or history (D20).

**Data:** address read at send time and not stored in the event. Sender, texts: OQ Q-223, Q-224. **Events:** email sent / failed. **Edges:** email or consent changes between scheduling and sending → the current value counts.

### STORY-PIPE-05-2: Reminders 24 h and 1 h (depends on OQ Q-222)

As a **candidate**, I receive reminders before the Team Lead interview; as the **Recruiter**, I see they were sent.

- Given a scheduled TL interview, email and consent, When 24 h and 1 h remain, Then one reminder each, per §2.2.
- Given the time changed, Then only reminders for the new time go out; a job that runs twice sends once.
- (negative) No reminder for a screening (D187), a cancelled or completed interview, a no-show, a rejected or withdrawn application; `ON_HOLD`/`CANCELLED` vacancy: OQ Q-229.

**Events:** reminder sent / failed. **Edges:** summer-time change; pending reschedule keeps the old time valid, so reminders for it still go (OQ Q-232).

### STORY-PIPE-05-3: «Позначити як надіслане вручну»

As a **Recruiter** (owner) without the candidate's email or consent, I want a ready text to copy and a mark with a date (D187).

- Given no email or consent, Then the card shows the reason, the ready text with link and time, «Скопіювати» and the button.
- When I mark it with a date, Then history shows «Надіслано вручну», the date and who.
- Given a future date → 400. Other date rules and repeat after a time change: OQ Q-227.
- (negative) Team Lead and HR → 403 and no button; Finance → 404.

**Events:** manual send. **Edges:** two users mark at once → one record; email added later does not send by itself (OQ Q-227).

### STORY-UI-01-2: Interview items in «Мої задачі»

As a **Team Lead on a phone** or a **Recruiter**, I see what waits for me. Kinds, timing and texts: **OQ Q-239**.

- Given TL accepts, Then the owner gets «Призначте співбесіду».
- Given a pending request → recruiter task; a counter-proposal → TL task; 2 h after the start → «Позначте явку»; no-show → «Потрібно перепризначити»; second TL request → Head Recruiter task.
- Given the matter is resolved, closed or deleted, Then the task disappears.
- (negative) No one sees a task for an application he cannot open; HR gets no interview tasks; Finance → 404.

### STORY-UI-04-1: Calendar and «Додати в календар»

As a **Team Lead in Гемблінг**, I want to see my interviews by day and add one to my phone calendar.

- Given screenings and TL interviews I may read, Then «Календар» shows them in Kyiv time (week on desktop, day list on mobile) with Meet link, «Приєднатися», card link and «Очікує перенесення».
- Given I press «Додати в календар», Then a calendar file downloads (content OQ Q-237).
- Given no events → an empty state; load errors → retry.
- Given an event at 23:30 UTC on 11.01, Then it shows on 12.01 at 01:30.
- (negative) No dragging or editing in the calendar (read-only, D177); a foreign event is never returned, counts included; Finance → 404; a TL cannot download the file of another TL's interview (404).

**Edges:** rescheduled events move; an old downloaded file does not update; cancelled and no-show display: OQ Q-238.

### STORY-HIST-01-1: History, stepper and live refresh

As a user who can read the card, I want every interview step visible.

- Given scheduling, changes, requests, answers, no-shows, result and candidate emails, Then history shows who, when and what, and the stepper shows «Співбесіда» with date.
- Given another user acts, Then my open card, board, tasks and calendar update without reload.
- (negative) History never shows the email address or feedback text; HR sees these rows only after the application reaches Polygraph.

## 4. Slices (product view; ADR-025 owns files and data)

| #   | Slice                                                      | Stories                | Depends on                | Can run in parallel with |
| --- | ---------------------------------------------------------- | ---------------------- | ------------------------- | ------------------------ |
| V0  | Data, state-machine rows, permissions                      | all                    | 3.1                       | —                        |
| V1  | Schedule the interview                                     | PIPE-04-1              | V0                        | V6, V7                   |
| V2  | Result, undo, reject/withdraw/move back                    | PIPE-08-1, PIPE-07-3   | V1                        | V3, V6, V7               |
| V3  | Recruiter change; screening link                           | RESCH-05-1, PIPE-04-2  | V1                        | V2, V7                   |
| V4  | TL request, confirm, counter                               | RESCH-01-1, RESCH-02-1 | V3                        | V2, V5                   |
| V5  | No-show                                                    | RESCH-04-1             | V1                        | V4, V7                   |
| V6  | Email queue, invitation, manual mark                       | PIPE-05-1, PIPE-05-3   | V0, triggers from V1      | V2, V7                   |
| V7  | Calendar (read) and calendar file                          | UI-04-1                | V0                        | V1–V6                    |
| V8  | Reminders job                                              | PIPE-05-2              | V6, V3; Q-222             | V4, V5                   |
| V9  | «Мої задачі» kinds                                         | UI-01-2                | V1–V6                     | V8                       |
| V10 | Board column drop, history, live refresh, E2E, screenshots | HIST-01-1              | V1–V9; 3.1 board UI (S10) | —                        |

- Card panel, `messages/uk.json` and the API description are shared: card UI parts of V1–V6 merge one after another.
- The card route was 182.61 kB of 185 kB (PROGRESS, 3.1 S12): dialogs must stay lazy.
- Before V0: 3.1 S10, S14, S15 are listed as open in `PROGRESS.md`; confirm their state.

## 5. Traceability

| PRD / decision      | Stories                               | Tests      |
| ------------------- | ------------------------------------- | ---------- |
| PIPE-04             | PIPE-04-1, PIPE-04-2                  | pending QA |
| PIPE-05, D7, D187   | PIPE-05-1, -2, -3                     | pending QA |
| PIPE-07, D181, D196 | PIPE-07-3, PIPE-08-1                  | pending QA |
| PIPE-08, D178       | PIPE-08-1                             | pending QA |
| RESCH-01, -03       | RESCH-01-1                            | pending QA |
| RESCH-02            | RESCH-02-1                            | pending QA |
| RESCH-04            | RESCH-04-1                            | pending QA |
| RESCH-05            | PIPE-04-1, RESCH-05-1, PIPE-08-1      | pending QA |
| UI-01               | UI-01-2                               | pending QA |
| D64, D177, UI-04    | UI-04-1                               | pending QA |
| HIST-01..03, VIS-02 | HIST-01-1 and every negative scenario | pending QA |

## 6. Status

- **Ready for design:** scheduling (PIPE-04-1), result and close paths (PIPE-08-1, PIPE-07-3), the reschedule main path (RESCH-01/02/05), manual mark main path.
- **Blocked by questions:** reminders (Q-222); email texts and sender (Q-223, Q-224); screening invitation (Q-226); tasks and UI texts (Q-239, Q-240); actions at «Поліграф» (Q-236).
