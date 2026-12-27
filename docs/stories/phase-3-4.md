# Phase 3.4 — Polygraph · User stories

> **Approved by the owner on 2026-12-25** (PRD D240–D255, D257). D254 is option b: Head HR returns a result for correction. The owner approved D256 and D258 on 2026-12-26.
> Screens: `docs/ux/phase-3-4-polygraph.md`.
> Sources: PRD POLY-01..05, PIPE-02/03/06/07/10, HIST-01..03, VIS-01..03, UI-01/04/05, NOTIF, §2.3, ROUTE-05, ROLE-06, D3, D25, D88, D91, D177–D184, D189, D202, D208, D209, D211, D214; `docs/pipeline-state-machine.md` (T09, T11–T14d, T23b, T24, T25b, T29, §9.1); `docs/authz-matrix.md` §2.3; ADR-025; ADR-005; ERD (`polygraph`, `polygraph_location`).

## 1. Scope

| In 3.4                                                                                  | Source                                        |
| --------------------------------------------------------------------------------------- | --------------------------------------------- |
| Attempt table; attempt 1 on «Пройдено»; backfill for applications already at «Поліграф» | state machine T09, §9.1; ADR-025 §2           |
| Assign HR (T11)                                                                         | POLY-01, D246; PRD §15 row 3                  |
| Admin list of places                                                                    | POLY-02, D184, D250; ERD `polygraph_location` |
| Schedule and new date: city, address, date, time (T12)                                  | POLY-02, D184, D248                           |
| No-show (T12b)                                                                          | POLY-02, D184                                 |
| Result with PDF (T13)                                                                   | POLY-03                                       |
| Head HR review: confirm, not confirmed, retake, reject (T14–T14d)                       | POLY-05, D183                                 |
| Return a result for correction                                                          | D254                                          |
| Who sees result and PDF                                                                 | POLY-04, D3, D242, D243                       |
| Ready message and cancellation text; no letters                                         | D209, D211, D244                              |
| Reject, withdraw, move back, undo with an attempt                                       | T23b, T24, T25b, T29; D200-15, D251           |
| Reject, withdraw, move back at «Офер»                                                   | D241                                          |
| Polygraph in calendar, «Мої задачі», board, card, history                               | UI-01, UI-04, HIST-02, D249, D253             |
| HR and Head HR screen with the polygraph queue                                          | D88, D91, D252                                |
| Assigned polygraphs in the deactivation and role-removal dialogs                        | ROLE-06, D43                                  |
| New name of the stage button on the candidate card                                      | D255                                          |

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
- One open attempt per application. A finished or cancelled attempt never changes. Every attempt is kept, with every PDF saved in it.
- Every write refreshes card, board, calendar and «Мої задачі».
- Deleted candidate, application or vacancy → 404, gone from queue, calendar and tasks.

### 2.1 Sensitive data (D242)

| Rule                                                        | Detail                                                                                         |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Sensitive                                                   | result, review decision, result, review, return and no-show comments, PDF, PDF file name       |
| Not in events                                               | payload holds ids and attempt number only; no outcome, decision, comment or address            |
| Not in audit                                                | the fact, actor, time, changed field names; no values                                          |
| Not in logs, Sentry, URLs, notifications, idempotency store | same                                                                                           |
| Outcome for reading                                         | from the attempt row at read time, filtered by role (§2.3)                                     |
| Download name                                               | generated by the app, without the candidate name or the result                                 |
| Event class                                                 | events carry nothing sensitive, so they are `GENERAL`. The history reader shows only `GENERAL` |
| Signed URL                                                  | 60 s, on click only, rate limited, each issue audited (ADR-005)                                |
| Purge                                                       | removes every PDF and comment                                                                  |

### 2.2 Vacancy status (D240)

| Vacancy     | Assign, retake     | First schedule     | New date           | No-show, result, return, «Не підтверджено», confirm a fail | Confirm a pass → «Офер» | Reject, withdraw | Move back            |
| ----------- | ------------------ | ------------------ | ------------------ | ---------------------------------------------------------- | ----------------------- | ---------------- | -------------------- |
| `OPEN`      | yes                | yes                | yes                | yes                                                        | yes                     | yes              | yes                  |
| `ON_HOLD`   | `VACANCY_ON_HOLD`  | `VACANCY_ON_HOLD`  | yes                | yes                                                        | `VACANCY_ON_HOLD`       | yes              | yes                  |
| `FILLED`    | yes                | `VACANCY_NOT_OPEN` | yes                | yes                                                        | `VACANCY_NOT_OPEN`      | yes              | yes                  |
| `CANCELLED` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` | yes                                                        | `VACANCY_NOT_OPEN`      | yes              | no, any stage (D202) |

A refused confirm saves nothing; the attempt stays «Очікує перевірки».

### 2.3 Who may do what

| Action                                                          | Admin | Head Recruiter (vertical) | Recruiter (owner / sourcer) | Team Lead of the application | Head HR (vertical) | HR (vertical)            | Finance |
| --------------------------------------------------------------- | ----- | ------------------------- | --------------------------- | ---------------------------- | ------------------ | ------------------------ | ------- |
| Places list: manage                                             | yes   | 403                       | 403                         | 403                          | 403                | 403                      | 404     |
| Assign or reassign an HR                                        | yes   | 403                       | 403                         | 403                          | yes                | only himself, unassigned | 404     |
| Schedule, new date, no-show                                     | yes   | 403                       | 403                         | 403                          | yes                | yes                      | 404     |
| Enter or correct a result with PDF                              | yes   | 403                       | 403                         | 403                          | yes                | yes                      | 404     |
| Confirm, not confirmed, **return**, retake, reject after review | yes   | 403                       | 403                         | 403                          | yes                | 403                      | 404     |
| Open a PDF, also an earlier one                                 | yes   | 404                       | 404                         | 404                          | yes                | yes                      | 404     |
| See outcome after review                                        | yes   | yes                       | yes                         | yes                          | yes                | yes                      | 404     |
| See outcome before review                                       | yes   | no                        | no                          | no                           | yes                | yes                      | 404     |
| See comments, also the return comment                           | yes   | no                        | no                          | no                           | yes                | yes                      | 404     |
| See date, time, city, address                                   | yes   | yes                       | yes                         | yes                          | yes                | yes                      | 404     |
| Ready message                                                   | yes   | yes                       | owner only                  | no                           | yes                | yes                      | 404     |
| Reject at «Поліграф»                                            | yes   | yes                       | 403                         | 403                          | yes                | yes                      | 404     |
| Reason «Поліграф не пройдено»                                   | yes   | no                        | no                          | no                           | yes                | no                       | 404     |
| Withdraw                                                        | yes   | yes                       | owner only                  | 403                          | 403                | 403                      | 404     |
| Move back                                                       | yes   | yes                       | 403                         | 403                          | yes                | 403                      | 404     |
| Undo a rejection (7 days)                                       | yes   | yes                       | 403                         | 403                          | 403                | 403                      | 404     |

- Head HR and HR read only applications that reached «Поліграф» in their vertical.
- Another vertical, another Team Lead, another recruiter's candidate → 404.
- A user with several roles gets the union of them.

### 2.4 Attempt states

| Attempt                 | Card text                                                                           | Possible next                  | Final |
| ----------------------- | ----------------------------------------------------------------------------------- | ------------------------------ | ----- |
| no HR                   | Не призначено                                                                       | take, assign                   | no    |
| HR, no time             | Не призначено, second line HR-менеджер: {name}                                      | schedule, reassign             | no    |
| scheduled, before start | Заплановано на {time}                                                               | new date, reassign             | no    |
| scheduled, after start  | Очікує висновку                                                                     | result, no-show, reassign      | no    |
| no-show                 | Потрібно перепризначити                                                             | new date, reassign             | no    |
| waiting for review      | Очікує перевірки керівником HR                                                      | confirm, not confirmed, return | no    |
| returned (D254)         | HR, Head HR, Admin: Повернуто на виправлення (D256). Others: Очікує висновку (D258) | corrected result, reassign     | no    |
| passed                  | Пройдено                                                                            | — (stage «Офер»)               | yes   |
| failed                  | Не пройдено                                                                         | retake, reject                 | yes   |
| not confirmed           | Результат не підтверджено                                                           | retake, reject                 | yes   |
| cancelled               | Поліграф скасовано                                                                  | —                              | yes   |

Every open state can also be cancelled by reject, withdraw or move back. Before the Head HR decision, Recruiter, Head Recruiter and Team Lead never see the outcome.

### 2.5 Worked dates (fixed clock)

| Rule                           | Example                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Session                        | Thu 14.01.2027 11:00 Kyiv = 09:00 UTC                                                                           |
| New date                       | Fri 15.01.2027 14:00 Kyiv = 12:00 UTC                                                                           |
| Ready message                  | shown until the start; hidden from 14.01 11:00                                                                  |
| No-show and result             | allowed from 14.01 11:00, refused at 10:59                                                                      |
| Return and correction          | result saved 14.01 13:00; returned 15.01 10:00; corrected 15.01 10:30; session stays 14.01 11:00, attempt 1     |
| Summer time, 28.03.2027        | Mon 29.03 10:00 Kyiv = 07:00 UTC; 28.03 03:30 → «Такого часу немає через переведення годинника. Оберіть інший.» |
| Undo of a rejection made 14.01 | until the end of Thu 21.01.2027                                                                                 |
| Routing                        | Vasyl (priority 0) vacancy, candidate rejected at «Поліграф»: nothing goes to Taras (ROUTE-05)                  |

## 3. Stories

### STORY-POLY-01-1: Assign an HR (T11)

As a **Head HR in Гемблінг**, I want to give each polygraph to an HR, so that somebody owns it. As an **HR**, I want «Взяти собі».

- Given an application enters «Поліграф», Then attempt 1 exists, «Не призначено», and Head HR and HR of the vertical are addressees.
- When Head HR picks an active HR or Head HR of the vertical, Then the card shows «HR-менеджер: {name}» and that person gets a task.
- When an HR presses «Взяти собі» on an unassigned attempt, Then he is assigned. Given it is already assigned → 409 `STALE_STATE`.
- Given the attempt waits for review or is finished, Then no reassignment. A returned attempt can be reassigned.
- (negative) Recruiter, Head Recruiter, Team Lead → 403. HR cannot assign another person → 403. Head HR of Крипто → 404.

**Data:** `hrUserId`, `expectedVersion`. **Validation:** active, HR or Head HR in the vertical. **Events:** `polygraph.assigned`. **Notifications:** assignee (event). **Statistics:** polygraphs assigned per HR.
**Edges:** two HRs press «Взяти собі» → one wins. Assignee deactivated or loses the role → STORY-ROLE-06-1.

### STORY-POLY-02-1: Admin manages places (D250)

As an **Admin**, I want a list of polygraph places, so that HR does not type the same address again.

- When I add «Назва», «Місто», «Адреса» and optional «Як знайти», Then the place appears in the HR dialog for every vertical.
- When I edit a place, Then existing sessions keep their saved city and address. «Як знайти» is shown and sent only while both still match the place (D258).
- When I switch a place off, Then it leaves the picker; past and planned sessions do not change. No delete.
- Given the list is empty, Then the page shows «Ще немає місць», and scheduling still works with a typed address.
- Given the same name (any letter case) → «Місце з такою назвою вже є.»
- (negative) Head HR, HR and all other roles → 403. Admin without the second factor → MFA request. Finance → 404.

**Data:** name ≤ 100, city ≤ 100, address ≤ 200, directions ≤ 500, active. **Events:** none on applications; audit of the change (label D256). **Notifications:** none. **Statistics:** none.
**Edges:** place switched off after HR picked it, before the save → the save is refused with a field error on the place. A place already saved in the current attempt can stay when HR moves the session (D259).

**Seed and real addresses**

- The owner gives real addresses later. The build does not wait.
- Migrations add **no** places. Production starts empty; Admin adds places in the app.
- Local seed only: two clearly false places, «Демо-місце 1» and «Демо-місце 2», city «Демо-місто», address «вул. Демонстраційна, 1» / «2». Never in production.
- Tests create their own places.

### STORY-POLY-02-2: Schedule the session (T12)

As an **HR in Гемблінг**, I want to set city, address, date and time, so that the candidate knows where to come.

- Given an assigned attempt, When I pick a place, Then city and address are filled and stay editable. The session keeps the chosen place.
- «Як знайти» is shown in the dialog and goes to the candidate only while city and address match the place. After an edit of either field it is not shown and not sent (D258).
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
- (negative) Recruiter, Team Lead → 403. A finished, waiting or returned attempt → no new date, 409.

**Events:** `polygraph.rescheduled`. History keeps the fact, not the address. **Notifications:** owner. **Statistics:** none shown.
**Edges:** new date against result upload → loser `STALE_STATE`.

### STORY-POLY-02-4: Ready message for the candidate (D244)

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
- Before save the file can be replaced. After save HR cannot change anything until Head HR returns the result (STORY-POLY-05-3).
- Given the upload fails or the connection breaks, Then the outcome and comment stay in the form, nothing is saved.
- (negative) Recruiter, Head Recruiter, Team Lead → 403 on save; the PDF URL → 404. HR of another vertical → 404.

**Data:** PDF file, outcome, comment 1–2000, `expectedVersion`. **Events:** `polygraph.result_recorded {attemptNo}`; no separate file row in history. **Notifications:** Head HR of the vertical. **Statistics:** results per HR.
**Edges:** two uploads for one attempt → the first save wins; a file that was never saved with a result is removed by the file cleanup. Candidate rejected during the upload → `STALE_STATE`.

### STORY-POLY-05-1: Confirm the result (T14)

As a **Head HR**, I want to check the PDF and press «Підтвердити».

- Given «Очікує перевірки» with «Пройдено», When I confirm, Then the attempt is passed and the application moves to «Офер»; stage counters move; history shows «Результат поліграфа перевірено».
- Given «Очікує перевірки» with «Не пройдено», When I confirm, Then the attempt is failed and the application **stays** at «Поліграф» with «Відмовити» and «Призначити поліграф ще раз» (D183).
- The comment is optional. The confirm dialog states the outcome and the next step.
- The same Head HR may review a result he entered himself (D247).
- Given the vacancy is not `OPEN` and the outcome is a pass → refused (§2.2).
- A confirmed result cannot be returned or changed. A wrong confirmed pass: move back from «Офер», which starts a new attempt.
- (negative) HR → 403. Recruiter, Head Recruiter, Team Lead → 403. Head HR of Крипто → 404.

**Data:** review comment ≤ 2000. **Events:** `polygraph.reviewed {attemptNo}`; stage change on a pass. **Notifications:** owner, Team Lead, HR of the attempt; on a pass also Head HR («створити офер»). Text holds no result. **Statistics:** reviews; pass rate from final decisions only.
**Edges:** confirm against return, reject, withdraw or move back → one wins.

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

### STORY-POLY-05-3: Return the result for correction (D254)

As a **Head HR**, I want to send a wrong file or outcome back to HR, so that it is fixed without a new session.

- Given «Очікує перевірки», When I press «Повернути на виправлення» (D256) and write a comment, Then the attempt is returned; the stage stays «Поліграф»; session date and place do not change; the attempt number does not change.
- Given no comment → «Додайте коментар».
- Then the assigned HR sees the return comment, the saved outcome, the saved result comment and the PDF. The form is filled with them.
- When HR replaces the PDF and/or changes outcome or comment and saves, Then the attempt is again «Очікує перевірки керівником HR». The new file is not obligatory when only the outcome or comment was wrong.
- Then the earlier PDF stays in the attempt, with date and author. Head HR, HR and Admin can open every saved file. Nobody can delete one (only purge).
- There is no limit on returns. Each one is in history.
- Given the attempt is confirmed (pass or fail) or «Не підтверджено», Then there is no action; a direct call → 409 `POLYGRAPH_REVIEW_PENDING_REQUIRED`.
- Given a returned attempt, Then no confirm, «Не підтверджено», retake, no-show or new date until HR saves again.
- Given a returned attempt and a rejection, withdrawal or move back, Then the attempt is cancelled; the files stay; «Поліграф не пройдено» is not offered.
- Works on every vacancy status (§2.2).
- (negative) HR → 403 (cannot return own result). Recruiter, Head Recruiter, Team Lead → 403. Head HR of Крипто → 404. Finance → 404. Recruiter, Head Recruiter and Team Lead see the state «Очікує висновку» (D258), never the comment, outcome or files.

**Data:** return comment 1–2000 (sensitive), `expectedVersion`. **Events:** `polygraph.result_returned {attemptNo}`, then `polygraph.result_recorded {attemptNo}`. **Notifications:** assigned HR; after the correction Head HR. **Statistics:** a return is not a retake and not a result.
**Tasks:** «Перевірте результат поліграфа» goes away; the assigned HR gets «Завантажте висновок поліграфа» at once. The queue of Head HR drops the row; the HR queue keeps it.
**Edges:** return against confirm by a second reviewer → one wins. Assigned HR deactivated → Head HR reassigns.

### STORY-POLY-04-1: Each role sees only its part (D242, D243)

As a **Recruiter, Head Recruiter or Team Lead**, I want to know the state of the polygraph, so that I can plan. The company wants the details to stay with HR.

- Before the Head HR decision they see the state of §2.4; never «Пройдено» / «Не пройдено».
- After a confirmed result they see «Пройдено» or «Не пройдено». After «Не підтверджено»: «Результат не підтверджено».
- They see no PDF row, no comment, no file id: hidden, not disabled.
- Head HR, HR and Admin see all attempts with outcome, comments and every saved PDF.
- (negative) A PDF URL as Recruiter, Head Recruiter, Team Lead, other-vertical HR or Finance → 404. Card data, board, calendar, history, search and exports hold no file id or comment for them.

**Data:** none written. **Events:** none. **Audit:** each PDF URL issue. **Notifications / statistics:** none.
**Edges:** an HR moved to another vertical loses access at once; a URL already issued lives 60 s.

### STORY-PIPE-06-1: Close and move back (T23b, T24, T25b, T29)

As a **Head HR or Head Recruiter**, I want to close or return the candidature, so that mistakes can be fixed.

- Reject, withdraw at «Поліграф»: an open attempt, also one waiting for review or returned, is cancelled; finished attempts and all PDFs stay.
- Move back to «Співбесіда»: open attempt cancelled; the interview result is cleared and kept in history (D202). A new «Пройдено» creates a new attempt, unassigned.
- At «Офер» reject, withdraw and move back work in 3.4 (D241). Move back «Офер» → «Поліграф» creates a new attempt for the previous HR (unassigned if he is not available); the passed one stays.
- A withdrawal has no undo (D194). Undo of a rejection made at «Поліграф» returns the stage; if the close cancelled an attempt, a new attempt is created for the same HR, with the same city, address and time if the time is still in the future (D251).
- After a move back below «Поліграф» Head HR and HR lose access to the card; the dialog says so.
- (negative) HR cannot move back → 403; on the board: «Повертати кандидатів назад може лише керівник рекрутингу або керівник HR.» Team Lead cannot reject or withdraw → 403. Move back on `CANCELLED` → refused. HR or Head Recruiter sending reason «Поліграф не пройдено» → refused.

**Data:** reason and comment as in `phase-3-1.md`. **Events:** stage change; `polygraph.cancelled`. **Notifications:** owner, Team Lead; HR of the attempt. **Statistics:** rejection reasons; counters.
**Edges:** HR saves a result while the recruiter withdraws → one wins.

### STORY-UI-01-1: HR and Head HR screen, «Мої задачі» (D252)

As an **HR** or **Head HR**, I want to see what waits for me, so that no candidate is forgotten.

- HR and Head HR land on «Головна» with the block «Поліграф» and «Мої задачі».
- Queue: HR sees attempts assigned to him and unassigned ones of the vertical; Head HR sees unassigned ones, then those waiting for review.
- Sort: by session time, then by date of entry to «Поліграф». Each row opens the card. 30 rows, then «Показати ще».
- Empty queue and no candidate at «Поліграф» → «Немає кандидатів на етапі поліграфа».
- Head HR queue empty while candidates are at «Поліграф» (sessions scheduled, nothing to check) → «Немає результатів на перевірку» (D256).
- HR queue empty while other HR hold candidates at «Поліграф» in the vertical → «Немає поліграфів, призначених вам» (D262).
- A user who is HR or Head HR and also Recruiter or Team Lead lands on «Головна» (D262).
- Tasks have no inline buttons and no «Прострочено».

| Task                                      | For         | Appears                           | Goes away               |
| ----------------------------------------- | ----------- | --------------------------------- | ----------------------- |
| «Призначте HR-менеджера на поліграф»      | Head HR     | unassigned                        | assigned                |
| «Призначте поліграф»                      | assigned HR | assigned, no time                 | scheduled               |
| «Завантажте висновок поліграфа»           | assigned HR | from the start time, or on return | result saved or no-show |
| «Перепризначте поліграф»                  | assigned HR | no-show                           | new time or close       |
| «Перевірте результат поліграфа»           | Head HR     | waiting for review                | decision or return      |
| «Поліграф: відмовте або призначте ще раз» | Head HR     | failed or not confirmed           | action                  |

- «Призначте …» tasks show only while the vacancy is `OPEN` (as D208).
- (negative) Recruiter, Head Recruiter, Team Lead see no polygraph tasks and no queue. A queue of another vertical is never returned.

**Data:** read only. **Events / notifications / statistics:** none. **Edges:** assignee deactivated → the task goes to the new assignee (ROLE-06).

### STORY-UI-04-1: Polygraph in the calendar (D249, D253)

As any user who reads the application, I want to see sessions in «Календар».

- Scheduled sessions show as «Поліграф» in week, day and list; «Тип події» gets «Поліграф»; the subtitle of `calendar.md` is shown.
- Duration 60 minutes. The panel shows place instead of Google Meet, HR-менеджер, «Відкрити картку», «Додати в календар».
- No-show and finished sessions are muted (waiting and returned count as finished); cancelled ones are hidden. A new date moves the event.
- The calendar file: title «Поліграф: {candidate}, {vacancy}», place = city and address; no contacts, result or comment.
- The calendar is read-only.
- (negative) HR of another vertical and a recruiter without the candidate get no event and no file (404). Finance → 404.

**Data:** read only. **Events / notifications / statistics:** none. **Edges:** range over midnight or a clock change uses Kyiv days.

### STORY-HIST-02-1: Card, board and history

As a user with access, I want to see where the candidate is.

- Card: block «Поліграф» with state, HR, time, place; actions by §2.3; earlier attempts and earlier files for Head HR, HR, Admin.
- The button of the stage block is «Дії з кандидатурою»; the header button stays «Ще дії» (D255).
- Stepper «Поліграф» shows time, place and, by §2.3, outcome.
- Board chip: «Не призначено», «{date}», «Потрібно перепризначити», «Очікує перевірки», «Повернуто на виправлення» (HR, Head HR, Admin; others see «Очікує висновку»). No result on the board.
- Board: «Поліграф» → «Офер» is not a drag action: «На «Офер» кандидат переходить після підтвердження результату.» Back is the move-back dialog.
- History: assigned, scheduled, changed, no-show, result entered, returned, checked, new polygraph, cancelled. No result, comment or address. Actor and time as usual.
- Only authorized Head HR, HR and Admin see the return and second-file rows. Recruiter, Head Recruiter and Team Lead see neither row under any filter and keep «Очікує висновку» during correction (D258).
- (negative) A next or other Team Lead sees nothing of this application (404). No history row holds a result word.

**Data:** read only. **Events / notifications / statistics:** none. **Edges:** deactivated actor keeps the name with «неактивний».

### STORY-ROLE-06-1: Deactivation and role removal

As an **Admin**, I want open polygraphs handed over before I switch a person off.

- Given an HR has open attempts (also returned ones), When I deactivate him or remove the role, Then the dialog lists them and requires a new person for each.
- Head HR of the vertical may reassign in advance. An attempt waiting for review is handed over too, so that a return has an owner.
- Finished attempts keep the old name.
- (negative) A deactivated or other-vertical user cannot be chosen. Only Admin deactivates.

**Data:** new `hrUserId` per attempt. **Events:** `polygraph.assigned`. **Notifications:** new assignee. **Statistics:** none. **Edges:** an attempt created during the dialog → refusal, reload the list.

### 3.1 Phone (390 px)

- HR does all actions on a phone: take, schedule, upload a PDF from the phone files, mark a no-show, correct a result.
- Head HR reads the PDF, decides or returns on a phone.
- Dialogs are sheets; buttons at least 44 px; native date and time input; long address wraps.
- Team Lead and Recruiter: read the state only.

## 4. Build slices (each ≤ about 400 lines of diff; tests included per CLAUDE.md §1, split if larger)

| ID  | Slice                                                                                                                                                          | Depends on       | Main shared files                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------- |
| A0  | Tables (also: returned state, several saved files per attempt, result and return comments, chosen place), backfill of attempt 1; «Пройдено» creates an attempt | —                | `schema.ts`, migrations, interview-result service, repositories   |
| A1  | Places: service and API, Admin only                                                                                                                            | A0               | `openapi.json`, Postman, permissions tests                        |
| A2  | Places: settings screen                                                                                                                                        | A1               | `lib/nav.ts`, `uk.json`                                           |
| B1  | Machine and API: assign, schedule, new date, no-show; vacancy rules                                                                                            | A0               | `transitions.ts`, `machine.ts`, events, OpenAPI                   |
| B2  | PDF upload purpose, result, file URL, audit; files saved with a result are never cleaned                                                                       | B1               | file services and schemas                                         |
| B3a | Review: confirm, not confirmed, retake, reject; reason limit                                                                                                   | B2               | `transitions.ts`, `machine.ts`, rejection reasons                 |
| B3b | Return for correction and corrected result (D254)                                                                                                              | B3a              | `transitions.ts`, `machine.ts`, events, OpenAPI                   |
| B4  | Close, move back, undo with attempts; the same at «Офер»                                                                                                       | B3b              | close, move-back, undo services; `transitions.ts`                 |
| B5  | Card and board read data with role redaction; file list                                                                                                        | B3b              | `candidate-card-pipeline.ts`, board repository                    |
| U1  | Card: block, take and assign, schedule, no-show, ready message; D255 name with its E2E specs                                                                   | B5               | `candidate-pipeline-panel.tsx`, `uk.json`, `candidate-message.ts` |
| U2  | Card: result upload, review, return, correction, retake, attempts and files                                                                                    | B5, U1, D256     | same                                                              |
| U3  | Card close and move-back texts, history rows, board chip and drop                                                                                              | B4, B5, U1, D256 | history text, board files, `uk.json`                              |
| C1  | Calendar kind and `.ics`                                                                                                                                       | B1               | calendar repository, components, `ics.ts`                         |
| T1  | Tasks, queue, landing                                                                                                                                          | B3b              | `tasks.ts`, `task-scope.ts`, `lib/nav.ts`, `uk.json`              |
| R1  | Deactivation and role removal with polygraphs                                                                                                                  | B1               | user activation and roles services                                |
| Q1  | Seed (all attempt states, demo places, blank PDFs), E2E, screenshots                                                                                           | all              | seed, `tests/e2e`                                                 |

| Order | Parallel                           | Sequential because                                   |
| ----- | ---------------------------------- | ---------------------------------------------------- |
| 1     | A0                                 | everything needs it                                  |
| 2     | A1 and B1                          | OpenAPI and Postman files: merge one after the other |
| 3     | A2, B2, C1, R1                     | separate areas                                       |
| 4     | B3a, then B3b, then B4 and B5      | state machine files                                  |
| 5     | U1, then U2 and U3; T1 beside them | card panel and `uk.json`                             |
| 6     | Q1                                 | end of block                                         |

- Security review: B2, B3a, B3b, B5. Performance check: T1, C1, B5.
- `uk.json`, `openapi.json`, `collection.json` are touched by many slices: one merge at a time.

## 5. Decisions

Full text in PRD §14.

| ID   | Short                                                                                                                                                    |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D240 | vacancy status, table §2.2                                                                                                                               |
| D241 | reject, withdraw, move back at «Офер»                                                                                                                    |
| D242 | comments: Head HR, HR, Admin                                                                                                                             |
| D243 | outcome for others after the decision                                                                                                                    |
| D244 | place and time for all readers; message without Team Lead                                                                                                |
| D245 | «Поліграф не пройдено» only after review                                                                                                                 |
| D246 | HR takes unassigned; Head HR reassigns; any HR acts                                                                                                      |
| D247 | own result may be reviewed                                                                                                                               |
| D248 | after the start only through a no-show                                                                                                                   |
| D249 | 60 minutes                                                                                                                                               |
| D250 | place with optional «Як знайти»                                                                                                                          |
| D251 | undo creates a new attempt                                                                                                                               |
| D252 | queue on «Головна»                                                                                                                                       |
| D253 | calendar file                                                                                                                                            |
| D254 | return for correction                                                                                                                                    |
| D255 | «Дії з кандидатурою»                                                                                                                                     |
| D256 | **Approved:** five texts (three for D254, audit label, Head HR empty queue)                                                                              |
| D257 | texts of §7                                                                                                                                              |
| D258 | **Approved:** «Очікує висновку» during correction, no return or second-file rows for ordinary readers, and «Як знайти» only while city and address match |

## 6. Contradictions between documents (resolved)

| №   | Conflict                                                                    | Resolution                            | Document still to update |
| --- | --------------------------------------------------------------------------- | ------------------------------------- | ------------------------ |
| 1   | State machine events carry `outcome` and `decision`                         | payload without them (D242, §2.1)     | state machine            |
| 2   | AUD: before/after for all writes; result must not be in audit               | field names only for polygraph (D242) | —                        |
| 3   | State machine blocks T11–T13 on `ON_HOLD`; silent for `FILLED`, `CANCELLED` | D240, table §2.2                      | state machine            |
| 4   | D184, `flows.md` F-5, `phase-3-questions.md` rows 24–25 speak of an email   | D209 wins                             | `flows.md`               |
| 5   | `flows.md` F-5: fail → rejection; review «if enabled»                       | D183 and POLY-05 win                  | `flows.md`               |
| 6   | T11 guard «not COMPLETED»: no such status                                   | «open, not waiting for review»        | state machine            |
| 7   | §9.1 has no cancel from «waiting for review»; T23b says «if no result»      | every open attempt is cancelled       | state machine            |
| 8   | ERD has no column for the HR comment of POLY-03                             | added in A0                           | ERD                      |
| 9   | ERD place has no «як знайти»                                                | added in A0 (D250)                    | ERD                      |
| 10  | Glossary and `screens.md` say «Місце / Кімната»                             | «Місце», «Місто», «Адреса»            | glossary, `screens.md`   |
| 11  | Code offers «Поліграф не пройдено» to any reject                            | D245, B3a                             | —                        |
| 12  | POLY-02 «recruiter is notified»; notifications are Phase 5                  | event with addressee only             | —                        |
| 13  | D145 «landings unchanged» against D88                                       | D252                                  | —                        |

D254 also needs: the return step in the state machine §3 and §9.1 (which says HR cannot edit after «waiting for review»), a matrix line in `authz-matrix.md` under `polygraph.review`, and the returned state and file history in the ERD.

## 7. New Ukrainian texts (approved, D257)

**Reuse from `messages/uk.json`:** `applications.pipeline.message.*`; `…interview.pass`, `notPass`, `noShowCandidate`, `needsNewTime`, `changeTime`, `addToCalendar`, `downloadFailed`; `…cancellation.title`; `…moveBack.*`; `…error.*`; `…actions.more` (value becomes «Дії з кандидатурою», D255); `candidates.stages.*`; `candidates.close.*` («Відмовити», «Коментар», «Додайте коментар»); `calendar.panel.*`, `calendar.state.completed`, `noShowCandidate`; `dashboard.tasks.title`, `overdue`; in the place dialog «Введіть назву.», «Не більше {max} символів.», «Редагувати»; «Показати ще»; «Видано посилання на файл кандидата» (audit of a PDF link).

No new texts for dialog titles and audit labels of polygraph actions: titles reuse the action names, audit labels reuse the history lines. No success toasts.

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

| Case                  | Text                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Invitation            | Добрий день! Запрошуємо на поліграф {дата} о {час} (за Києвом). Місце: {місто}, {адреса}\nЯкщо час не підходить, напишіть мені.          |
| New time or place     | Добрий день! Поліграф перенесено. Новий час: {дата} о {час} (за Києвом). Місце: {місто}, {адреса}\nЯкщо час не підходить, напишіть мені. |
| Directions, if filled | Як знайти: {текст} (own line after «Місце»)                                                                                              |
| Cancellation          | Добрий день! Поліграф {дата} о {час} (за Києвом) скасовано.                                                                              |

**Proposed, not approved:**

| ID   | Where                                             | Text                                         |
| ---- | ------------------------------------------------- | -------------------------------------------- |
| D256 | action (also dialog title and confirm button)     | Повернути на виправлення                     |
| D256 | state                                             | Повернуто на виправлення                     |
| D256 | history (also audit label)                        | Результат поліграфа повернуто на виправлення |
| D256 | audit label for places                            | Змінено місця для поліграфа                  |
| D256 | Head HR queue: candidates exist, nothing to check | Немає результатів на перевірку               |

The return dialog reuses «Коментар» and «Додайте коментар».

D258: only authorized Head HR, HR and Admin see the return and second-file history rows.

## 8. Traceability

| PRD ID                 | Stories                     | Tests |
| ---------------------- | --------------------------- | ----- |
| POLY-01                | STORY-POLY-01-1, ROLE-06-1  |       |
| POLY-02                | STORY-POLY-02-1…5           |       |
| POLY-03, D254          | STORY-POLY-03-1, 05-3       |       |
| POLY-04                | STORY-POLY-04-1             |       |
| POLY-05                | STORY-POLY-05-1, 05-2, 05-3 |       |
| PIPE-03, ROUTE-05      | STORY-POLY-05-1, 05-2       |       |
| PIPE-06, PIPE-07       | STORY-PIPE-06-1             |       |
| UI-01, D88, D91        | STORY-UI-01-1               |       |
| UI-04                  | STORY-UI-04-1               |       |
| HIST-01, HIST-02, D255 | STORY-HIST-02-1             |       |
| ROLE-06                | STORY-ROLE-06-1             |       |

## 9. Status

- **Ready for design and build:** A0, A1, A2, B1, B2, B3a, B3b, B4, B5, U1, C1, T1, R1.
- D256 copy and D258 visibility rules are approved.
- **Data from the owner (does not block):** real addresses of polygraph places.
