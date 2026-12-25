# Phase 3.4 — Polygraph · User stories

> **Draft, not approved.** Questions D240–D254 (§5) are **PROPOSED**. Stories that depend on one carry its number and follow the recommendation.
> Sources: PRD POLY-01..05, PIPE-02/03/06/07/10, HIST-01..03, VIS-01..03, UI-01/04/05, NOTIF, §2.3, ROUTE-05, ROLE-06, D3, D25, D88, D91, D177–D184, D189, D202, D208, D209, D211, D214; `docs/pipeline-state-machine.md` (T09, T11–T14d, T23b, T24, T25b, T29, §9.1); `docs/authz-matrix.md` §2.3; ADR-025; ADR-005; ERD (`polygraph`, `polygraph_location`).

## 1. Scope

| In 3.4                                                                                  | Source                                                               |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Attempt table; attempt 1 on «Пройдено»; backfill for applications already at «Поліграф» | state machine T09, §9.1; ADR-025 §2                                  |
| Assign HR (T11)                                                                         | POLY-01; PRD §15 row 3                                               |
| Admin list of places                                                                    | POLY-02, D184; ERD `polygraph_location`                              |
| Schedule and new date: city, address, date, time (T12)                                  | POLY-02, D184                                                        |
| No-show (T12b)                                                                          | POLY-02, D184                                                        |
| Result with PDF (T13)                                                                   | POLY-03                                                              |
| Head HR review: confirm, not confirmed, retake, reject (T14–T14d)                       | POLY-05, D183                                                        |
| Who sees result and PDF                                                                 | POLY-04, D3                                                          |
| Ready message and cancellation text; no letters                                         | D209, D211                                                           |
| Reject, withdraw, move back, undo with an attempt                                       | T23b, T24, T25b, T29; D200-15 (built in 3.2 without attempts)        |
| Reject, withdraw, move back at «Офер» (D241)                                            | T23b, T24, T25b; «Офер» becomes reachable in 3.4                     |
| Polygraph in calendar, «Мої задачі», board, card, history                               | UI-01, UI-04; `calendar.md` («from 3.4»); HIST-02                    |
| HR and Head HR screen with the polygraph queue                                          | D88, D91; `phase-3-questions.md` («Рішення, що переходять у фазу 3») |
| Assigned polygraphs in the deactivation and role-removal dialogs                        | ROLE-06, D43                                                         |

| Not in 3.4                                   | Goes to                                  |
| -------------------------------------------- | ---------------------------------------- |
| Offer draft, send, answer; probation         | 3.5; 3.6                                 |
| Comments, @mentions, private notes           | 3.1b                                     |
| Bell, staff reminders, Telegram messages     | Phase 5; Phase 6                         |
| Statistics screens (pass rate, STAT-01)      | Phase 4                                  |
| Admin force move (T26)                       | not built                                |
| Online polygraph; any email to the candidate | not built (D184, D209)                   |
| PDF viewer inside the app                    | not planned: the file opens in a new tab |

**Already in the code:** stage `POLYGRAPH` (chip, board column, filters); T09 moves there; reject, withdraw, move back, undo at «Поліграф»; permission codes `polygraph.*` and `settings.reference_data.manage` (declared, `polygraph.*` granted, unused); file bucket `polygraph` (PDF ≤ 15 MB); event sensitivity `POLYGRAPH`; HR of the vertical as addressees of «Пройдено»; seed applications at «Поліграф».
**Not in the code:** tables `polygraph` and `polygraph_location`, any polygraph action or route, upload purpose for this file, calendar kind, task kinds, ready message, HR queue.

## 2. Shared rules (all stories)

- Write order, `expectedVersion`, idempotency, rate limit, soft delete: as `phase-3-2.md`. Every polygraph write raises the application `version`. The loser of a race gets 409 `STALE_STATE`, «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»
- Order of refusal: no `application.read` → 404; no grant → 403; application out of read scope → 404. Finance → 404. HR writing to an application before «Поліграф» → 404.
- A polygraph action on an application that is not at «Поліграф» → 409 `INVALID_TRANSITION`.
- Stored in UTC, shown in Europe/Kyiv (winter UTC+2, summer UTC+3).
- One open attempt per application. A finished or cancelled attempt never changes. Every attempt and PDF is kept.
- Every write refreshes card, board, calendar and «Мої задачі».
- Deleted candidate, application or vacancy → 404, gone from queue, calendar and tasks.

### 2.1 Sensitive data

| Rule                                                        | Detail                                                                                         |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Sensitive                                                   | result, review decision, result comment, review comment, no-show comment, PDF, PDF file name   |
| Not in events                                               | payload holds ids and attempt number only; no outcome, no decision, no comment, no address     |
| Not in audit                                                | the fact, actor, time, changed field names; no values (AUD-PRD conflict, §6)                   |
| Not in logs, Sentry, URLs, notifications, idempotency store | same                                                                                           |
| Outcome for reading                                         | from the attempt row at read time, filtered by role (§2.3)                                     |
| Download name                                               | generated by the app, without the candidate name or the result                                 |
| Event class                                                 | events carry nothing sensitive, so they are `GENERAL`. The history reader shows only `GENERAL` |
| Signed URL                                                  | 60 s, on click only, rate limited, each issue audited (ADR-005)                                |
| Purge                                                       | removes PDFs and comments                                                                      |

### 2.2 Vacancy status (D240, PROPOSED)

| Vacancy     | Assign, first schedule, retake                 | New date, no-show, result, «Не підтверджено», confirm a fail | Confirm a pass → «Офер» | Reject, withdraw | Move back            |
| ----------- | ---------------------------------------------- | ------------------------------------------------------------ | ----------------------- | ---------------- | -------------------- |
| `OPEN`      | yes                                            | yes                                                          | yes                     | yes              | yes                  |
| `ON_HOLD`   | `VACANCY_ON_HOLD`                              | yes                                                          | `VACANCY_ON_HOLD`       | yes              | yes                  |
| `FILLED`    | `VACANCY_NOT_OPEN` (assign and retake allowed) | yes                                                          | `VACANCY_NOT_OPEN`      | yes              | yes                  |
| `CANCELLED` | `VACANCY_NOT_OPEN`                             | new date and retake no; the rest yes                         | `VACANCY_NOT_OPEN`      | yes              | no, any stage (D202) |

A refused confirm saves nothing; the attempt stays «Очікує перевірки».

### 2.3 Who may do what

| Action                                              | Admin | Head Recruiter (vertical) | Recruiter (owner / sourcer) | Team Lead of the application | Head HR (vertical) | HR (vertical)       | Finance |
| --------------------------------------------------- | ----- | ------------------------- | --------------------------- | ---------------------------- | ------------------ | ------------------- | ------- |
| Places list: manage                                 | yes   | 403                       | 403                         | 403                          | 403                | 403                 | 404     |
| Assign or reassign an HR                            | yes   | 403                       | 403                         | 403                          | yes                | only himself (D246) | 404     |
| Schedule, new date, no-show                         | yes   | 403                       | 403                         | 403                          | yes                | yes                 | 404     |
| Enter result with PDF                               | yes   | 403                       | 403                         | 403                          | yes                | yes                 | 404     |
| Confirm, not confirmed, retake, reject after review | yes   | 403                       | 403                         | 403                          | yes                | 403                 | 404     |
| Open the PDF                                        | yes   | 404                       | 404                         | 404                          | yes                | yes                 | 404     |
| See outcome after review (D243)                     | yes   | yes                       | yes                         | yes                          | yes                | yes                 | 404     |
| See outcome before review (D243)                    | yes   | no                        | no                          | no                           | yes                | yes                 | 404     |
| See comments (D242)                                 | yes   | no                        | no                          | no                           | yes                | yes                 | 404     |
| See date, time, city, address (D244)                | yes   | yes                       | yes                         | yes                          | yes                | yes                 | 404     |
| Ready message (D244)                                | yes   | yes                       | owner only                  | no                           | yes                | yes                 | 404     |
| Reject at «Поліграф»                                | yes   | yes                       | 403                         | 403                          | yes                | yes                 | 404     |
| Withdraw                                            | yes   | yes                       | owner only                  | 403                          | 403                | 403                 | 404     |
| Move back                                           | yes   | yes                       | 403                         | 403                          | yes                | 403                 | 404     |
| Undo a rejection (7 days)                           | yes   | yes                       | 403                         | 403                          | 403                | 403                 | 404     |

- Head HR and HR read only applications that reached «Поліграф» in their vertical.
- Another vertical, another Team Lead, another recruiter's candidate → 404.
- A user with several roles gets the union of them.

### 2.4 Worked dates (fixed clock)

| Rule                           | Example                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Session                        | Thu 14.01.2027 11:00 Kyiv = 09:00 UTC                                                                           |
| New date                       | Fri 15.01.2027 14:00 Kyiv = 12:00 UTC                                                                           |
| Ready message                  | shown until the start; hidden from 14.01 11:00                                                                  |
| No-show and result             | allowed from 14.01 11:00, refused at 10:59                                                                      |
| Summer time, 28.03.2027        | Mon 29.03 10:00 Kyiv = 07:00 UTC; 28.03 03:30 → «Такого часу немає через переведення годинника. Оберіть інший.» |
| Undo of a rejection made 14.01 | until the end of Thu 21.01.2027                                                                                 |
| Routing                        | Vasyl (priority 0) vacancy, candidate rejected at «Поліграф»: nothing goes to Taras (ROUTE-05)                  |

## 3. Stories

### STORY-POLY-01-1: Assign an HR (T11)

As a **Head HR in Гемблінг**, I want to give each polygraph to an HR, so that somebody owns it. As an **HR**, I want «Взяти собі».

- Given an application enters «Поліграф», Then attempt 1 exists, «Не призначено», and Head HR and HR of the vertical are addressees.
- When Head HR picks an active HR or Head HR of the vertical, Then the card shows «HR-менеджер: {name}» and that person gets a task.
- When an HR presses «Взяти собі» on an unassigned attempt, Then he is assigned. Given it is already assigned → 409 `STALE_STATE` (D246).
- Given the attempt waits for review or is finished, Then no reassignment.
- (negative) Recruiter, Head Recruiter, Team Lead → 403. HR cannot assign another person → 403. Head HR of Крипто → 404.

**Data:** `hrUserId`, `expectedVersion`. **Validation:** active, HR or Head HR in the vertical. **Events:** `polygraph.assigned`. **Notifications:** assignee (event). **Statistics:** polygraphs assigned per HR.
**Edges:** two HRs press «Взяти собі» → one wins. Assignee deactivated or loses the role → ROLE-06 dialog requires a new person (STORY-ROLE-06-1).

### STORY-POLY-02-1: Admin manages places

As an **Admin**, I want a list of polygraph places, so that HR does not type the same address again.

- When I add «Назва», «Місто», «Адреса» and optional «Як знайти» (D250), Then the place appears in the HR dialog.
- When I edit a place, Then existing sessions keep their saved city and address.
- When I switch a place off, Then it leaves the picker; past and planned sessions do not change. No delete.
- Given the list is empty, Then the page shows «Ще немає місць», and scheduling still works with a typed address.
- Given the same name (any letter case) → «Місце з такою назвою вже є.»
- (negative) Head HR, HR and all other roles → 403. Admin without the second factor → MFA request. Finance → 404.

**Data:** name ≤ 100, city ≤ 100, address ≤ 200, directions ≤ 500, active. **Events:** none on applications; audit of the change. **Notifications:** none. **Statistics:** none.
**Edges:** place switched off while HR has the dialog open → the save is accepted with the values in the fields.

**Seed and real addresses**

- The owner gives real addresses later. The build does not wait.
- Migrations add **no** places. Production starts empty; Admin adds places in the app.
- Local seed only: two clearly false places, «Демо-місце 1» and «Демо-місце 2», city «Демо-місто», address «вул. Демонстраційна, 1» / «2». Never in production.
- Tests create their own places.

### STORY-POLY-02-2: Schedule the session (T12)

As an **HR in Гемблінг**, I want to set city, address, date and time, so that the candidate knows where to come.

- Given an assigned attempt, When I pick a place, Then city and address are filled and stay editable.
- Given city, address and a future time, When I save, Then the attempt is scheduled, history shows «Поліграф заплановано на {time}», the calendar shows it, and the ready message appears (STORY-POLY-02-4).
- Given any of the four is empty → field error, nothing saved. Past time → «Цей час уже минув.»
- Given no HR is assigned, Then there is no «Призначити поліграф» button; an HR takes it first.
- (negative) Recruiter, Head Recruiter, Team Lead → 403. HR of another vertical → 404. Finance → 404.

**Data:** `locationId` (optional), city, address, `scheduledAt`, `expectedVersion`. No online option. **Events:** `polygraph.scheduled`. **Notifications:** owner (event). **Statistics:** polygraphs scheduled.
**Edges:** two HRs save at once → one wins. Time overlaps are not checked.

### STORY-POLY-02-3: A new date

As an **HR**, I want to move a session, so that the candidate comes at a suitable time.

- Given a scheduled session before its start, When I save another time or place, Then it applies at once, history shows «Час або місце поліграфа змінено», the ready message about the move appears.
- Given nothing changed → «Змініть дату, час, місто або адресу.»
- Given the start has passed, Then only «Кандидат не зʼявився» or the result; a new time comes after a no-show (D248).
- Given a no-show, When I set a new time, Then the same attempt is scheduled again.
- (negative) Recruiter, Team Lead → 403. A finished attempt → no change, 409.

**Events:** `polygraph.rescheduled`. History keeps the fact, not the address. **Notifications:** owner. **Statistics:** none shown.
**Edges:** new date against result upload → loser `STALE_STATE`.

### STORY-POLY-02-4: Ready message for the candidate

As an **HR** (or the owner Recruiter), I want a ready text, so that I send it in Telegram.

- Given a future session, Then the card shows «Повідомлення для кандидата» with «Скопіювати» and «Відкрити Telegram» (if the card has a handle).
- After a new date or place the text is about the move (§7).
- Given a scheduled future session is cancelled by rejection, withdrawal or move back, Then «Повідомте кандидата» with the cancellation text is offered to whoever did it and may see messages. After a move back that removes the actor's access (Head HR), the text is shown before the card closes.
- Given the start has passed, a no-show, or a `CANCELLED` vacancy, Then no invitation text.
- The greeting is «Добрий день!», no name. Nothing is sent by the app. No «sent» mark.
- (negative) Team Lead and sourcer-only recruiter see no message. Finance → 404.

**Data:** none stored. **Events / notifications / statistics:** none. **Edges:** stale card shows an old time → live update replaces the text.

### STORY-POLY-02-5: No-show (T12b)

As an **HR**, I want to record that the candidate did not come.

- Given a scheduled session whose start has passed, When I save «Кандидат не зʼявився» with a comment, Then the attempt shows «Потрібно перепризначити», the stage stays «Поліграф».
- Then the next step is a new date or a rejection. Nothing closes by itself.
- Given the start is in the future → refused. Given no comment → «Додайте коментар».
- A wrong mark is corrected by a new date; the mark stays in history.
- (negative) Recruiter, Head Recruiter, Team Lead → 403. Finance → 404.

**Data:** comment 1–2000 (sensitive). **Events:** `polygraph.no_show`. **Notifications:** owner, Head HR. **Statistics:** polygraph no-shows. **Edges:** no-show against result → one wins.

### STORY-POLY-03-1: Enter the result (T13)

As an **HR**, I want to upload the PDF and mark «Пройдено» or «Не пройдено».

- Given the start has passed, When I upload a PDF, choose the outcome, write a comment and save, Then the attempt is «Очікує перевірки керівником HR»; the stage stays «Поліграф».
- Given no PDF, «Зберегти результат» is unavailable: «Спершу завантажте висновок (PDF).»
- Given a non-PDF, a renamed file or more than 15 MB → «Потрібен PDF-файл до 15 МБ».
- Given the start is in the future → «Результат можна внести після початку поліграфа.»
- Before save the file can be replaced. After save HR cannot change anything.
- Given the upload fails or the connection breaks, Then the outcome and comment stay in the form, nothing is saved.
- (negative) Recruiter, Head Recruiter, Team Lead → 403 on save; the PDF URL → 404. HR of another vertical → 404.

**Data:** PDF file, outcome, comment 1–2000, `expectedVersion`. **Events:** `polygraph.result_recorded {attemptNo}`; no separate file row in history. **Notifications:** Head HR of the vertical. **Statistics:** results per HR.
**Edges:** two uploads for one attempt → the first save wins; the other file is removed by the file cleanup. Candidate rejected during the upload → `STALE_STATE`.

### STORY-POLY-05-1: Confirm the result (T14)

As a **Head HR**, I want to check the PDF and press «Підтвердити».

- Given «Очікує перевірки» with «Пройдено», When I confirm, Then the attempt is passed and the application moves to «Офер»; stage counters move; history shows «Результат поліграфа перевірено».
- Given «Очікує перевірки» with «Не пройдено», When I confirm, Then the attempt is failed and the application **stays** at «Поліграф» with «Відмовити» and «Призначити поліграф ще раз» (D183).
- The comment is optional. The confirm dialog states the outcome and the next step.
- The same Head HR may review a result he entered himself (D247).
- Given the vacancy is not `OPEN` and the outcome is a pass → refused (§2.2).
- (negative) HR → 403. Recruiter, Head Recruiter, Team Lead → 403. Head HR of Крипто → 404.

**Data:** review comment ≤ 2000. **Events:** `polygraph.reviewed {attemptNo}`; stage change on a pass. **Notifications:** owner, Team Lead, HR of the attempt; on a pass also Head HR («створити офер»). Text holds no result. **Statistics:** reviews; pass rate from the attempt rows.
**Edges:** confirm against reject, withdraw or move back → one wins.

### STORY-POLY-05-2: Not confirmed, retake, reject (T14b–T14d)

As a **Head HR**, I want to refuse a doubtful result, order a new polygraph or reject the candidate.

- When I press «Не підтверджено» with a comment, Then the attempt is closed as not confirmed; the stage stays; the two actions below appear.
- Given the latest attempt is failed or not confirmed, When «Призначити поліграф ще раз» (HR, default the previous one; comment), Then attempt n+1 is assigned; old attempts and PDFs stay read-only; no limit.
- When «Відмовити», Then «Відмова» with reason «Поліграф не пройдено» (default); no routing; it appears in the rejected archive.
- Given the latest attempt is open or passed, Then these actions are refused.
- The reason «Поліграф не пройдено» is offered only here (D245).
- (negative) HR → 403. Head Recruiter cannot retake or confirm → 403.

**Data:** comment (required), `hrUserId`, `reasonCode`. **Events:** `polygraph.reviewed`, `polygraph.retake_requested {attemptNo}`, stage change. **Notifications:** HR of the attempt, owner; Team Lead on rejection. **Statistics:** retakes, attempts per hire, rejection reasons.
**Edges:** retake and reject at once → one wins. Previous HR deactivated → Head HR picks another.

### STORY-POLY-04-1: Each role sees only its part

As a **Recruiter, Head Recruiter or Team Lead**, I want to know the state of the polygraph, so that I can plan. The company wants the details to stay with HR.

- Before review they see «Не призначено», «Заплановано на {time}», «Потрібно перепризначити» or «Очікує перевірки»; never «Пройдено» / «Не пройдено» (D243).
- After a confirmed result they see «Пройдено» or «Не пройдено». After «Не підтверджено»: «Результат не підтверджено».
- They see no PDF row, no comment, no file id: hidden, not disabled.
- Head HR, HR and Admin see all attempts with outcome, comments and PDF.
- (negative) The PDF URL as Recruiter, Head Recruiter, Team Lead, other-vertical HR or Finance → 404. Card data, board, calendar, history, search and exports hold no file id or comment for them.

**Data:** none written. **Events:** none. **Audit:** each PDF URL issue. **Notifications / statistics:** none.
**Edges:** an HR moved to another vertical loses access at once; a URL already issued lives 60 s.

### STORY-PIPE-06-1: Close and move back (T23b, T24, T25b, T29)

As a **Head HR or Head Recruiter**, I want to close or return the candidature, so that mistakes can be fixed.

- Reject, withdraw at «Поліграф»: an open attempt, also one waiting for review, is cancelled; finished attempts stay.
- Move back to «Співбесіда»: open attempt cancelled; the interview result is cleared and kept in history (D202). A new «Пройдено» creates a new attempt, unassigned.
- At «Офер» reject, withdraw and move back work in 3.4 (D241). Move back «Офер» → «Поліграф» creates a new attempt for the previous HR (unassigned if he is not available); the passed one stays.
- A withdrawal has no undo (D194). Undo of a rejection made at «Поліграф» returns the stage; if the close cancelled an attempt, a new attempt is created for the same HR, with the same city, address and time if the time is still in the future (D251).
- After a move back below «Поліграф» Head HR and HR lose access to the card; the dialog says so.
- (negative) HR cannot move back → 403; on the board: «Повертати кандидатів назад може лише керівник рекрутингу або керівник HR.» Team Lead cannot reject or withdraw → 403. Move back on `CANCELLED` → refused.

**Data:** reason and comment as in `phase-3-1.md`. **Events:** stage change; `polygraph.cancelled`. **Notifications:** owner, Team Lead; HR of the attempt. **Statistics:** rejection reasons; counters.
**Edges:** HR saves a result while the recruiter withdraws → one wins.

### STORY-UI-01-1: HR and Head HR screen, «Мої задачі»

As an **HR** or **Head HR**, I want to see what waits for me, so that no candidate is forgotten.

- HR and Head HR land on «Головна» (D252) with the block «Поліграф» and «Мої задачі».
- Queue: HR sees attempts assigned to him and unassigned ones of the vertical; Head HR sees unassigned ones, then those waiting for review.
- Sort: by session time, then by date of entry to «Поліграф». Each row opens the card. Empty: «Немає кандидатів на етапі поліграфа».

| Task                                      | For         | Appears                 | Goes away         |
| ----------------------------------------- | ----------- | ----------------------- | ----------------- |
| «Призначте HR-менеджера на поліграф»      | Head HR     | unassigned              | assigned          |
| «Призначте поліграф»                      | assigned HR | assigned, no time       | scheduled         |
| «Завантажте висновок поліграфа»           | assigned HR | from the start time     | result or no-show |
| «Перепризначте поліграф»                  | assigned HR | no-show                 | new time or close |
| «Перевірте результат поліграфа»           | Head HR     | waiting for review      | decision          |
| «Поліграф: відмовте або призначте ще раз» | Head HR     | failed or not confirmed | action            |

- «Призначте …» tasks show only while the vacancy is `OPEN` (as D208).
- (negative) Recruiter, Head Recruiter, Team Lead see no polygraph tasks and no queue. A queue of another vertical is never returned.

**Data:** read only. **Events / notifications / statistics:** none. **Edges:** assignee deactivated → the task goes to Head HR as unassigned work after reassignment (ROLE-06).

### STORY-UI-04-1: Polygraph in the calendar

As any user who reads the application, I want to see sessions in «Календар».

- Scheduled sessions show as «Поліграф» in week, day and list; «Тип події» gets «Поліграф»; the subtitle of `calendar.md` is shown.
- Duration 60 minutes (D249). The panel shows place instead of Google Meet, HR-менеджер, «Відкрити картку», «Додати в календар».
- No-show and finished sessions are muted; cancelled ones are hidden. A new date moves the event.
- The calendar file: title «Поліграф: {candidate}, {vacancy}», place = city and address; no contacts, no result, no comment (D253).
- The calendar is read-only.
- (negative) HR of another vertical and a recruiter without the candidate get no event and no file (404). Finance → 404.

**Data:** read only. **Events / notifications / statistics:** none. **Edges:** range over midnight or a clock change uses Kyiv days.

### STORY-HIST-02-1: Card, board and history

As a user with access, I want to see where the candidate is.

- Card: block «Поліграф» with state, HR, time, place; actions by §2.3; list of earlier attempts for Head HR, HR, Admin.
- Stepper «Поліграф» shows time, place and, by §2.3, outcome.
- Board chip: «Не призначено», «{date}», «Потрібно перепризначити», «Очікує перевірки». No result on the board.
- Board: «Поліграф» → «Офер» is not a drag action: «На «Офер» кандидат переходить після підтвердження результату.» Back is the move-back dialog.
- History: assigned, scheduled, changed, no-show, result entered, checked, new polygraph. No result, comment or address. Actor and time as usual.
- (negative) A next or other Team Lead sees nothing of this application (404). No history row holds a result word.

**Data:** read only. **Events / notifications / statistics:** none. **Edges:** deactivated actor keeps the name with «неактивний».

### STORY-ROLE-06-1: Deactivation and role removal

As an **Admin**, I want open polygraphs handed over before I switch a person off.

- Given an HR has open attempts, When I deactivate him or remove the role, Then the dialog lists them and requires a new person for each.
- Head HR of the vertical may reassign in advance.
- Finished attempts keep the old name.
- (negative) A deactivated or other-vertical user cannot be chosen. Only Admin deactivates.

**Data:** new `hrUserId` per attempt. **Events:** `polygraph.assigned`. **Notifications:** new assignee. **Statistics:** none. **Edges:** an attempt created during the dialog → refusal, reload the list.

### 3.1 Phone (390 px)

- HR does all actions on a phone: take, schedule, upload a PDF from the phone files, mark a no-show.
- Head HR reads the PDF and decides on a phone.
- Dialogs are sheets; buttons at least 44 px; native date and time input; long address wraps.
- Team Lead and Recruiter: read the state only.

## 4. Build slices (each ≤ about 400 lines of diff; tests included per CLAUDE.md §1, split if larger)

| ID  | Slice                                                                   | Depends on | Main shared files                                                 |
| --- | ----------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------- |
| A0  | Tables, migration, backfill of attempt 1; «Пройдено» creates an attempt | —          | `schema.ts`, migrations, interview-result service, repositories   |
| A1  | Places: service and API, Admin only                                     | A0         | `openapi.json`, Postman, permissions tests                        |
| A2  | Places: settings screen                                                 | A1         | `lib/nav.ts`, `uk.json`                                           |
| B1  | Machine and API: assign, schedule, new date, no-show; vacancy rules     | A0         | `transitions.ts`, `machine.ts`, events, OpenAPI                   |
| B2  | PDF upload purpose, result, file URL, audit                             | B1         | file services and schemas                                         |
| B3  | Review: confirm, not confirmed, retake, reject; reason limit            | B2         | `transitions.ts`, `machine.ts`, rejection reasons                 |
| B4  | Close, move back, undo with attempts; the same at «Офер»                | B3         | close, move-back, undo services; `transitions.ts`                 |
| B5  | Card and board read data with role redaction                            | B3         | `candidate-card-pipeline.ts`, board repository                    |
| U1  | Card: block, take and assign, schedule, no-show, ready message          | B5         | `candidate-pipeline-panel.tsx`, `uk.json`, `candidate-message.ts` |
| U2  | Card: result upload, review, retake, attempts                           | B5, U1     | same                                                              |
| U3  | Card close and move-back texts, history rows, board chip and drop       | B4, B5, U1 | history text, board files, `uk.json`                              |
| C1  | Calendar kind and `.ics`                                                | B1         | calendar repository, components, `ics.ts`                         |
| T1  | Tasks, queue, landing                                                   | B3         | `tasks.ts`, `task-scope.ts`, `lib/nav.ts`, `uk.json`              |
| R1  | Deactivation and role removal with polygraphs                           | B1         | user activation and roles services                                |
| Q1  | Seed (all attempt states, demo places, a blank PDF), E2E, screenshots   | all        | seed, `tests/e2e`                                                 |

| Order | Parallel                           | Sequential because                                   |
| ----- | ---------------------------------- | ---------------------------------------------------- |
| 1     | A0                                 | everything needs it                                  |
| 2     | A1 and B1                          | OpenAPI and Postman files: merge one after the other |
| 3     | A2, B2, C1, R1                     | separate areas                                       |
| 4     | B3, then B4 and B5                 | state machine files                                  |
| 5     | U1, then U2 and U3; T1 beside them | card panel and `uk.json`                             |
| 6     | Q1                                 | end of block                                         |

- Security review: B2, B3, B5. Performance check: T1, C1, B5.
- `uk.json`, `openapi.json`, `collection.json` are touched by many slices: one merge at a time.

## 5. Open questions (PROPOSED)

| ID   | Question                                                                     | Why it matters                                                                                                     | Options                                                                                                                                         | Recommendation                         |
| ---- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| D240 | What may be done on a paused, filled or cancelled vacancy?                   | The state machine blocks all polygraph actions on «Призупинена»; HR could not save a session that already happened | a) table §2.2; b) on pause block assign, schedule and result entirely                                                                           | a) same as interviews (D200-8, D202-1) |
| D241 | «Офер» is reachable in 3.4, the offer screen comes in 3.5. What works there? | A wrong confirmation cannot be fixed                                                                               | a) reject, withdraw, move back now; b) nothing until 3.5                                                                                        | a)                                     |
| D242 | Who reads result, review and no-show comments?                               | Comments can hold the most sensitive facts                                                                         | a) Head HR, HR, Admin; b) also Recruiter and Head Recruiter                                                                                     | a) as the PDF                          |
| D243 | When do Recruiter, Head Recruiter and Team Lead see the outcome?             | An unchecked result can be wrong                                                                                   | a) after Head HR decides; b) as soon as HR saves. The rejection reason «Поліграф не пройдено» in history stays visible to them                  | a)                                     |
| D244 | Who sees place and time, and who gets the ready message?                     | PRD gives these roles «only the outcome»; D211 names interview managers only                                       | a) place and time: all readers; message: HR, Head HR, Head Recruiter, owner, Admin; b) place and time and message only for HR roles             | a)                                     |
| D245 | May HR reject with «Поліграф не пройдено» without review?                    | Today the reject button at «Поліграф» offers it and skips the mandatory check                                      | a) that reason only after review; other reasons any time, also while waiting for review; b) no restriction; c) block every reject while waiting | a)                                     |
| D246 | Assignment rules                                                             | Two HRs, absences                                                                                                  | a) HR takes only an unassigned one; Head HR reassigns; any HR of the vertical may schedule and enter a result; b) only the assigned HR acts     | a)                                     |
| D247 | May Head HR check a result he entered himself?                               | One Head HR per vertical would block the work                                                                      | a) yes, history shows both; b) no, needs Admin                                                                                                  | a)                                     |
| D248 | May HR change the time after the start without a no-show?                    | History of no-shows                                                                                                | a) no, as for interviews; b) yes                                                                                                                | a)                                     |
| D249 | Session length in the calendar                                               | No field exists                                                                                                    | a) fixed 60 minutes; b) field like the interview                                                                                                | a)                                     |
| D250 | Fields of a place                                                            | You asked to give «як знайти»; the data model has no field                                                         | a) name, city, address, optional «Як знайти» (goes into the message), one list for all verticals; b) without «Як знайти»                        | a)                                     |
| D251 | Undo of a rejection when the attempt was cancelled                           | A cancelled attempt cannot be reopened                                                                             | a) new attempt for the same HR, keep a future time; b) new empty attempt                                                                        | a)                                     |
| D252 | Where is the HR screen?                                                      | D88/D91 decided the screen, not the place                                                                          | a) block on «Головна», HR and Head HR land there; b) separate menu item; c) later, tasks only                                                   | a)                                     |
| D253 | Calendar file for a polygraph                                                | It leaves the app with candidate name and address                                                                  | a) yes, without result; b) no file                                                                                                              | a)                                     |
| D254 | HR uploaded a wrong PDF and saved                                            | Today the only way is «Не підтверджено» and a new session                                                          | a) keep; b) Head HR can return it to HR for correction                                                                                          | a)                                     |

## 6. Contradictions between documents

| №   | Conflict                                                                                                                                   | Proposed fix                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| 1   | State machine events carry `outcome` and `decision`; this phase forbids result text in events                                              | payload without them (§2.1)    |
| 2   | AUD: all writes logged before/after; result must not be in audit                                                                           | field names only for polygraph |
| 3   | State machine §1 blocks T11–T13 on `ON_HOLD`; interviews allow result and no-show (D200-8); `FILLED`, `CANCELLED` are silent for polygraph | D240                           |
| 4   | D184, `flows.md` F-5 and `phase-3-questions.md` rows 24–25 speak of an email to the candidate                                              | D209 wins                      |
| 5   | `flows.md` F-5: fail → rejection; review «if enabled»                                                                                      | D183 and POLY-05 win           |
| 6   | T11 guard «polygraph not COMPLETED»: no such status                                                                                        | «open, not waiting for review» |
| 7   | §9.1 diagram has no cancel from «waiting for review»; ERD allows any open status; T23b says «if no result»                                 | cancel (STORY-PIPE-06-1)       |
| 8   | ERD `polygraph` has no column for the HR comment required by POLY-03                                                                       | add in A0                      |
| 9   | ERD `polygraph_location` has no «як знайти»; owner list asks for it                                                                        | D250                           |
| 10  | Glossary and `screens.md` say «Місце / Кімната»; D184 requires city and address                                                            | use «Місце», «Місто», «Адреса» |
| 11  | Code offers «Поліграф не пройдено» to any reject at «Поліграф»                                                                             | D245                           |
| 12  | POLY-02 «recruiter is notified»; staff notifications are Phase 5 (D177)                                                                    | event with addressee only      |
| 13  | D145 «landings unchanged» against D88 (HR own screen)                                                                                      | D252                           |

## 7. New Ukrainian texts

**Reuse from `messages/uk.json`:** `applications.pipeline.message.*`; `…interview.pass`, `notPass`, `noShowCandidate`, `needsNewTime`, `changeTime`, `addToCalendar`, `downloadFailed`; `…cancellation.title`; `…moveBack.*`; `…error.*`; `…actions.more`; `candidates.stages.*`; `candidates.close.*` («Відмовити», «Коментар», «Додайте коментар»); `calendar.panel.*`, `calendar.state.completed`, `noShowCandidate`; `dashboard.tasks.title`, `overdue`.

**New:**

| Where        | Text                                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions      | Взяти собі · Призначити HR-менеджера · Призначити поліграф · Внести результат · Зберегти результат · Підтвердити · Не підтверджено · Призначити поліграф ще раз                                                                                              |
| Fields       | HR-менеджер · Місце зі списку · Місто · Адреса · Дата й час поліграфа · Результат · Висновок поліграфа (PDF)                                                                                                                                                 |
| States       | Не призначено · Заплановано на {time} · Очікує висновку · Очікує перевірки керівником HR · Результат не підтверджено · Спроба {n} · HR-менеджер: {name}                                                                                                      |
| Upload       | Завантажити PDF · Замінити файл · Відкрити висновок · Висновок завантажено · Спершу завантажте висновок (PDF). · Потрібен PDF-файл до 15 МБ                                                                                                                  |
| Errors       | Вкажіть місто. · Вкажіть адресу. · Оберіть результат. · Результат можна внести після початку поліграфа. · Змініть дату, час, місто або адресу.                                                                                                               |
| Confirm pass | Кандидатура перейде на етап «Офер».                                                                                                                                                                                                                          |
| Confirm fail | Кандидатура залишиться на етапі «Поліграф». Далі: відмова або новий поліграф.                                                                                                                                                                                |
| Retake       | Попередні спроби залишаться в історії.                                                                                                                                                                                                                       |
| Move back    | Незавершений поліграф буде скасовано. · from «Офер»: Буде створено нову спробу поліграфа.                                                                                                                                                                    |
| Board drop   | На «Офер» кандидат переходить після підтвердження результату.                                                                                                                                                                                                |
| History      | Призначено HR-менеджера на поліграф · Поліграф заплановано на {time} · Час або місце поліграфа змінено · Кандидат не зʼявився на поліграф · Висновок поліграфа завантажено · Результат поліграфа перевірено · Призначено новий поліграф · Поліграф скасовано |
| Tasks        | six titles in STORY-UI-01-1                                                                                                                                                                                                                                  |
| Queue        | Поліграф · Немає кандидатів на етапі поліграфа                                                                                                                                                                                                               |
| Calendar     | Поліграф · Місце · Усі події: скринінги, співбесіди та поліграфи · Поліграф: {candidate}, {vacancy}                                                                                                                                                          |
| Places       | Місця для поліграфа · Додати місце · Назва · Як знайти · Вимкнути · Увімкнути · Ще немає місць · Місце з такою назвою вже є. · Список місць порожній. Введіть місто й адресу вручну.                                                                         |

**Ready messages (greeting without a name, D211):**

| Case                         | Text                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Invitation                   | Добрий день! Запрошуємо на поліграф {дата} о {час} (за Києвом). Місце: {місто}, {адреса}\nЯкщо час не підходить, напишіть мені.          |
| New time or place            | Добрий день! Поліграф перенесено. Новий час: {дата} о {час} (за Києвом). Місце: {місто}, {адреса}\nЯкщо час не підходить, напишіть мені. |
| Directions, if filled (D250) | Як знайти: {текст} (own line after «Місце»)                                                                                              |
| Cancellation                 | Добрий день! Поліграф {дата} о {час} (за Києвом) скасовано.                                                                              |

## 8. Traceability

| PRD ID            | Stories                    | Tests |
| ----------------- | -------------------------- | ----- |
| POLY-01           | STORY-POLY-01-1, ROLE-06-1 |       |
| POLY-02           | STORY-POLY-02-1…5          |       |
| POLY-03           | STORY-POLY-03-1            |       |
| POLY-04           | STORY-POLY-04-1            |       |
| POLY-05           | STORY-POLY-05-1, 05-2      |       |
| PIPE-03, ROUTE-05 | STORY-POLY-05-1, 05-2      |       |
| PIPE-06, PIPE-07  | STORY-PIPE-06-1            |       |
| UI-01, D88, D91   | STORY-UI-01-1              |       |
| UI-04             | STORY-UI-04-1              |       |
| HIST-01, HIST-02  | STORY-HIST-02-1            |       |
| ROLE-06           | STORY-ROLE-06-1            |       |

## 9. Status

- **Ready for design:** all stories on the recommended answers; A0, A1, A2 can start (they depend only on D250).
- **Blocked by questions:** B1 (D240, D246, D248); B3 (D245, D247); B4 (D241, D251); B5 and U1 (D242–D244); T1 (D252); C1 (D249, D253).
- **Data from the owner (does not block):** real addresses of polygraph places.
