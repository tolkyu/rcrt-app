# Phase 3.2 — Team Lead interview, reschedule, result, candidate emails · User stories

> **Approved by the owner on 2026-12-23** (all recommendations for Q-222…Q-240 and the start of the build): PRD **D200**. `D200-n` below is item n of that decision. Follow-ups Q-241…Q-247 and the texts N1–N26 (`docs/ux/phase-3-2-interview.md` §9) were approved the same day: **D202** (`D202-n`). Q-248 is decided by D203.
> **D209 and D211 (2026-12-24):** the app sends no letters and no reminders to candidates. The recruiter copies a ready message and writes in Telegram (STORY-PIPE-05-4). Later decisions D208, D210, D213 and D214 are included.
> Sources: PRD PIPE-01/02/04..10, RESCH-01..05, HIST-01..03, VIS-01..03, UI-01/04/05/07, D7, D64, D177–D200; `docs/pipeline-state-machine.md` (T08–T10, T23–T25, T29); `docs/authz-matrix.md` §2.3; ADR-024; ADR-025 (design and slice ids). Labels: `docs/ux/glossary.md`.
> No company name is needed for candidate messages (D209).

## 1. Scope

| In 3.2                                                                | PRD / decision                         | Source of the assignment                                       |
| --------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------- |
| T08 schedule the TL interview                                         | §6.1 #4, PIPE-04, RESCH-05, D179, D186 | ADR-024 §2; state machine header                               |
| T09 «Пройдено», T10 «Не пройдено», by the TL or on his behalf         | PIPE-08, D178, D200-13                 | same                                                           |
| Recruiter changes time or link; TL request, confirm, counter-proposal | RESCH-01..03, -05, D200-10/11          | state machine header                                           |
| No-show                                                               | RESCH-04, D200-12                      | same                                                           |
| Reject, withdraw, move back, undo at `TL_INTERVIEW`                   | T23–T25, T29                           | state machine T23; 3.1 built them only up to `SUBMITTED_TO_TL` |
| Reject, withdraw, move back at `POLYGRAPH`                            | D200-15                                | owner                                                          |
| «Змінити скринінг-дзвінок» and screening invitation                   | D194 (9), D200-5                       | owner                                                          |
| Ready message for the candidate; calendar file for staff              | PIPE-05, D209, D211, D200-16           | owner                                                          |
| Read-only «Календар», «Додати в календар»                             | D64, D177, D200-16/17                  | PRD §15                                                        |
| «Мої задачі» for the interview                                        | UI-01, D200-18                         | owner                                                          |

| Not in 3.2                                                                              | Goes to                       |
| --------------------------------------------------------------------------------------- | ----------------------------- |
| Routing hand-over, «Повернути в роботу» (T02, T03)                                      | 3.3                           |
| Polygraph attempt, scheduling, result, review (T11–T14d), its email and calendar events | 3.4                           |
| Offer and offer email; probation                                                        | 3.5; 3.6                      |
| Comments, @mentions, private notes                                                      | 3.1b                          |
| Bell, staff emails, staff reminders; statistics screens                                 | Phase 5; Phase 4              |
| Any email or reminder to a candidate                                                    | not built (D209)              |
| Google Calendar sync; real domain, «Доставлено» status                                  | later; before launch (D200-7) |

## 2. Shared rules (all stories)

- Write order, errors, `expectedVersion`, idempotency, rate limit, soft delete: as `phase-3-1.md`. Every interview write bumps the application `version`; the loser of a race gets 409 `STALE_STATE` and «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»
- **Out of scope → 404. Finance → 404. No grant → 403.** A sourcer-only recruiter reads and gets 403 on writes; a recruiter who is not the owner sees the D198 line.
- Time is stored in UTC, shown in Europe/Kyiv (winter UTC+2, summer UTC+3).
- One append-only event per change; no address, phone or feedback text in the payload. Free text is purgeable. Staff notifications are events with addressees only (D177).
- Live updates: every write refreshes card, board, «Мої задачі» and calendar of users who can see the application.
- Statistics: nothing displayed in 3.2; events keep reschedule requests, no-shows by side, on-behalf flag and result dates (STAT-03/05). Stage counters move in the same transaction.
- Deleted candidate, application or vacancy → 404, gone from calendar and tasks.
- Deactivated TL: the result is recorded on behalf; reassignment per ROLE-06. Deactivated owner: Head Recruiter or Admin act.

### 2.1 Vacancy status (D182, D194 (8), D200-8, D202-1)

| Vacancy     | Schedule, «Пройдено» | Reschedule, no-show, «Не пройдено» | Reject, withdraw | Move back     | Ready message (D209)         |
| ----------- | -------------------- | ---------------------------------- | ---------------- | ------------- | ---------------------------- |
| `OPEN`      | yes                  | yes                                | yes              | yes           | yes                          |
| `ON_HOLD`   | `VACANCY_ON_HOLD`    | yes                                | yes              | yes           | yes; warning on the card     |
| `CANCELLED` | `VACANCY_NOT_OPEN`   | only no-show and «Не пройдено»     | yes              | no, any stage | none; cancellation text only |
| `FILLED`    | `VACANCY_NOT_OPEN`   | yes                                | yes              | yes           | yes                          |

### 2.2 Who may do what

| Action                                                  | Admin | Head Recruiter (vertical) | Recruiter owner        | Team Lead of the application | Head HR / HR                             | Finance |
| ------------------------------------------------------- | ----- | ------------------------- | ---------------------- | ---------------------------- | ---------------------------------------- | ------- |
| Schedule; change time/link; confirm or counter; no-show | yes   | yes                       | yes                    | 403                          | 403                                      | 404     |
| Request reschedule; accept a counter-proposal           | yes   | 403                       | 403                    | yes                          | 403                                      | 404     |
| Result «Пройдено» / «Не пройдено»                       | yes   | yes, on behalf            | yes, on behalf         | yes                          | 403                                      | 404     |
| Reject at «Співбесіда»                                  | yes   | yes                       | yes                    | only through the result      | 403                                      | 404     |
| Reject at «Поліграф»                                    | yes   | yes                       | 403                    | 403                          | Head HR, HR yes                          | 404     |
| Withdraw at «Співбесіда» / «Поліграф»                   | yes   | yes                       | yes                    | 403                          | 403                                      | 404     |
| Move back from «Співбесіда»                             | yes   | yes                       | 403                    | 403                          | 403                                      | 404     |
| Move back from «Поліграф»                               | yes   | yes                       | 403                    | 403                          | Head HR yes; HR 403                      | 404     |
| Ready message, cancellation text                        | yes   | yes                       | yes                    | not shown                    | not shown                                | 404     |
| Calendar (read)                                         | all   | vertical                  | own (owner or sourcer) | own applications             | only applications that reached Polygraph | 404     |

Team Lead of another vacancy and users of another vertical → 404. HR and Head HR do not see an application before «Поліграф» (404 on read).

### 2.3 Worked dates (fixed clock in tests)

| Rule                          | Example                                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Interview                     | Tue 12.01.2027 15:00–15:45 Kyiv (13:00 UTC)                                                                |
| Ready message                 | shown until 12.01 15:00; hidden from the start                                                             |
| Summer time starts 28.03.2027 | interview Mon 29.03 10:00 Kyiv is 07:00 UTC                                                                |
| «Позначте явку»               | from 17:00 on 12.01 without a result or no-show                                                            |
| Undo of «Не пройдено»         | 5 s for the person who recorded it; Head Recruiter/Admin until the end of Tue 19.01.2027 if recorded 12.01 |

## 3. Stories

### STORY-PIPE-04-1: Schedule the interview («Призначити співбесіду», T08)

As a **Recruiter in Гемблінг** (owner), I want to set link, time and duration, so that the Team Lead and candidate meet.

- Given «У тімліда» with «Прийнято тімлідом» and an `OPEN` vacancy, When I enter a valid Meet link and a future time, Then the stage is «Співбесіда», one TL interview exists (default 45 min, editable), counters move, the ready message appears (STORY-PIPE-05-4), history shows «Співбесіду призначено на {час}».
- The interviewer is always the application's Team Lead; there is no field and no overlap check (D200-9).
- Given the TL has not accepted, Then 409 `TL_NOT_ACCEPTED`, «Тімлід ще не прийняв кандидата.»
- Given an empty or wrong link or a past time, Then 400 on the field («Цей час уже минув.» for time); nothing saved.
- Given the vacancy became `ON_HOLD` while the dialog was open, Then 409 `VACANCY_ON_HOLD`.
- (negative) Team Lead, HR, Head HR, sourcer-only recruiter → 403; other vertical → 404; Finance → 404.

**Data:** `expectedVersion`, `meetUrl` (PIPE-04), `scheduledAt`, `durationMinutes` 5–480. **Events:** `interview.scheduled`, stage change. **Notifications:** TL (event). **Statistics:** time-to-interview.
**Edges:** two recruiters at once → one interview.

### STORY-PIPE-04-2: «Змінити скринінг-дзвінок» (D200-5)

As a **Recruiter** (owner), I want to change the screening time and link in «В роботі», so that I can tell the candidate.

- Given a future time and a Meet link, When I save, Then the card offers the ready message (invitation, moved time or new link; D209, D211).
- Given the call time is in the past or there is no link, Then no message is offered.
- Given nothing changed, Then the save is refused: «Змініть дату, час або посилання.» (D213).
- (negative) Team Lead, HR → 403; application not in «В роботі» → 409 `INVALID_TRANSITION`.

**Events:** `interview.updated {old, new}`. **Edges:** reject or withdraw cancels the screening (D196).

### STORY-RESCH-05-1: The recruiter changes time, link or duration («Змінити час»)

As a **Recruiter** (owner), I want to move the interview, for example at the candidate's request.

- Given a scheduled interview before its start, When I save a new time or link, Then it applies at once, history shows «Час співбесіди змінено», the TL gets an event and the task «Перегляньте час співбесіди» and may request another time, the card offers the ready message about the move.
- Given only the link changed, Then the ready message with the new link is offered (D211) and no TL task appears.
- Given nothing changed, Then the save is refused: «Змініть дату, час, тривалість або посилання.» (D213).
- Given a restored interview whose time has passed, Then the recruiter records a result or a no-show; a new time only after a no-show (D202-5).
- Given a TL request is pending, When I change the time, Then the request closes (D200-10).
- Given the start has passed and no no-show is marked, Then a time change is refused (D200-11).
- Given a no-show, When I set a new time, Then a new appointment exists and «Потрібно перепризначити» disappears.
- Given a past time or a bad link → 400.
- (negative) Team Lead → 403 (he requests); HR → 403; Finance → 404.

**Events:** `interview.updated`. **Edges:** direct change and TL request at once → loser `STALE_STATE`.

### STORY-RESCH-01-1: The Team Lead requests another time («Запросити інший час»)

As a **Team Lead in Гемблінг**, I want to propose 1–3 other slots with a comment from my phone.

- Given my scheduled interview before its start, When I send 1–3 future distinct slots and a comment of up to 500 characters, Then it shows «Очікує перенесення», the old time stays valid, the recruiter gets a task, history shows «Запит на перенесення».
- Given no comment, 0 or 4 slots, a past or repeated slot → 400. Given the interview has started → 409.
- Given my request is waiting for the recruiter → 409 on a second one. I cannot withdraw a request.
- Given this is my second request for this application (counted per application, D202-3), Then the Head Recruiter gets the task «Тімлід повторно переносить співбесіду» until the request is answered. Example: a request on 11.01, a counter-proposal, then a new proposal by the TL → the new proposal is the second request and escalates.
- (negative) Team Lead of another vacancy → 404; Recruiter and Head Recruiter → 403; HR → 403.

**Data:** slots, comment (purgeable). **Events:** `interview.reschedule_requested`, `…_escalated`. **Statistics:** TL reschedules. **Edges:** request against a result or a withdrawal → loser `STALE_STATE`.

### STORY-RESCH-02-1: Confirm a slot or counter-propose

As a **Recruiter** (owner) I confirm a slot («Підтвердити час») or propose others («Запропонувати інший час»); as a **Team Lead** I accept one or propose again.

- Given a pending request, When I confirm a future slot (optionally a new link), Then the interview is scheduled at that time, the card offers the ready message about the move, the TL sees the new time.
- Given no slot is chosen, Then «Оберіть варіант часу.» (D213).
- Given none fits, When I send 1–3 slots, Then the TL picks one or proposes again; a new proposal is a new request for RESCH-03 (D200-10).
- Given the chosen slot is past → refused, «Цей час уже минув.» The request stays until the recruiter answers, also after the old time passed (D200-11), unless a result or no-show closes it (D202-7).
- (negative) TL cannot confirm his own request; a recruiter cannot accept his own counter-proposal (Admin excepted); HR → 403; other vertical → 404.

**Events:** `interview.reschedule_answered`, `interview.updated`. **Edges:** two confirmations → one wins; owner deactivated while pending → Head Recruiter answers.

### STORY-RESCH-04-1: No-show («Кандидат не зʼявився» / «Тімлід не зʼявився»)

As a **Recruiter** (owner), I want to record who did not come.

- Given the interview start has passed, When I mark one side, Then the card shows «Потрібно перепризначити», the stage stays «Співбесіда».
- Given the start is in the future → refused. Screening calls have no no-show (D200-12).
- Given an open reschedule request and a passed start, When I mark a no-show, Then the request closes with a history row, also on a `CANCELLED` vacancy (D202-7).
- Given the second candidate no-show, Then a rejection with «Кандидат не виходить на звʼязок» is proposed; nothing closes by itself.
- Given a wrong mark, Then it is corrected only by a new appointment; the mark stays in history.
- (negative) Team Lead → 403; HR → 403; Finance → 404.

**Events:** `interview.no_show {who}`. **Statistics:** no-shows by side. **Edges:** result vs no-show at once → loser `STALE_STATE`.

### STORY-PIPE-08-1: Interview result (T09, T10)

As a **Team Lead in Гемблінг** I record «Пройдено» or «Не пройдено»; as a **Recruiter or Head Recruiter** I record it on his behalf.

- Given the start has passed and a request is open, When a result is saved, Then the request closes with a history row and the result is recorded, also «Не пройдено» on a `CANCELLED` vacancy (D202-7).
- Given the start has passed, When «Пройдено» with feedback of 10–2000 characters, Then the application moves to «Поліграф», history shows «Співбесіду пройдено».
- When «Не пройдено» with a reason («Співбесіду з тімлідом не пройдено» default, «Невідповідність зарплатних очікувань», «Інше») and feedback, which serves as the comment, Then «Відмова» at once, hand-over after 5 s with «Скасувати», history «Співбесіду не пройдено»; no routing until 3.3.
- Given someone other than the application's TL records it, Then history shows «від імені тімліда» and the TL gets «Зафіксовано за вас» until the end of Kyiv day 3.
- Given shorter or longer feedback → 400 (short: «Напишіть відгук: щонайменше 10 символів.», D213); before the start → 409 `INTERVIEW_NOT_HELD`, «Результат можна внести після початку співбесіди.» (D203-2).
- Given `ON_HOLD`: «Пройдено» refused, «Не пройдено» allowed.
- (negative) HR, Head HR, sourcer-only recruiter → 403; another Team Lead → 404; Finance → 404. The next Team Lead never reads reason or feedback.

**Data:** feedback is a card field, not a feed text, read by everyone who sees the application (HR and Head HR from «Поліграф») (D200-14). **Events:** `interview.result_recorded {onBehalf}`, stage change, later `application.handed_over`. **Notifications (events):** owner; TL if on behalf; Head HR and HR only on «Пройдено» (ADR-025 §9). **Statistics:** pass/reject, response time.
**Edges:** two different results at once → one wins.

### STORY-PIPE-07-3: Reject, withdraw, move back, undo at «Співбесіда»

As a **Head Recruiter or owning Recruiter**, I want to close or correct an application at the interview stage.

- When reject or withdraw, Then open interview and request are cancelled, no routing; the card shows «Повідомте кандидата» with «Добрий день! Співбесіду {дата} о {час} (за Києвом) скасовано.» and «Скопіювати», while that time is ahead (D200-4, D211).
- Given a `CANCELLED` vacancy, Then move back is refused at every stage (D202-1).
- When Head Recruiter moves back with a comment, Then «У тімліда» with «Прийнято тімлідом», interview cancelled, same ready text.
- When a rejection is undone, Then «Співбесіда» returns and the cancelled or completed interview is scheduled again with its link; the request stays cancelled; nothing is sent (D209); a past time stays past.
- Given `CANCELLED` vacancy → undo refused (D197); «Самовідвід» is never undone.
- (negative) recruiter owner cannot move back (403); TL cannot withdraw (403); HR → 403. A refused move back from «Поліграф» on the board shows «Повертати кандидатів назад може лише керівник рекрутингу або керівник HR.» (D214).

**Events:** `stage_changed {via}`, `application.handover_revoked`. **Edges:** undo vs finalize as ADR-024 §6; another active application in the group → 409 `ACTIVE_APPLICATION_IN_GROUP`.

### STORY-PIPE-02-2: Reject, withdraw, move back at «Поліграф» (D200-15)

As a **Head Recruiter in Гемблінг**, I want to correct a mistaken «Пройдено» or close the application before the polygraph part exists.

- Given «Поліграф», When move back with a comment, Then «Співбесіда», the interview is scheduled again with its result cleared and kept in history (D202-4); Head HR sees «Після повернення кандидатура стане вам недоступна.»; on a `CANCELLED` vacancy it is refused (D202-1).
- When reject (Head Recruiter, Head HR, HR, Admin) with a reason, Then «Відмова», no routing (ROUTE-05); 7-day undo returns it to «Поліграф».
- When withdraw (Admin, Head Recruiter, owning recruiter), Then «Самовідвід».
- (negative) Recruiter owner cannot reject or move back here (403); Team Lead → 403; HR cannot move back (403); other vertical → 404; Finance → 404.

**Events:** stage change. **Notifications (events):** owner, TL. **Edges:** HR reject and Head Recruiter move back at once → loser `STALE_STATE`; after move back the application is hidden from HR again (`max_stage_reached` below «Поліграф»).

### STORY-PIPE-05-1: Candidate letters: invitation and changed time

> Replaced by D209.

As a **candidate** I receive date, time and link; as the **Recruiter** I see that it was sent.

- Given email and consent, When the interview is scheduled, Then one letter with subject «Запрошення на співбесіду · {компанія}» and the D200-3 text is sent from «{Компанія} · рекрутинг», reply-to the responsible recruiter's email; history «Запрошення надіслано».
- Screening: the same text with «скринінг-дзвінок».
- Given a changed time (with or without a new link), Then «Співбесіду перенесено · {компанія}» with the D200-4 text.
- Given only the link changed, Then «Нове посилання на співбесіду · {компанія}»: «Добрий день, {імʼя}! Для співбесіди {дата} о {час} (за Києвом) змінилося посилання, час той самий. Нове посилання: {Meet}» (D202-9).
- TL interview invitation and change letters carry a calendar file titled «Співбесіда · {компанія}» with the Meet link and **without the vacancy name** (D200-16). Screening and reminder letters carry none (D202-2).
- `{імʼя}` is the full name on the card (D202-2).
- Given no domain yet, Then local letters land in the free local inbox; nothing is sent to real candidates.
- Given a failure, Then scheduling still succeeds; automatic retries, then «Лист не надіслано» and «Надіслати повторно» (D200-7).
- Given a repeated request or double click → one letter.
- (negative) No letter without consent or to a deleted or purged candidate; none for `ON_HOLD`/`CANCELLED`; no rejection or cancellation letter; a Team Lead never sees the address or letter text.

**Data:** company name from configuration; address read at send time, never stored in events or logs. **Edges:** email or consent changed before sending → current value counts.

### STORY-PIPE-05-2: Reminders 24 h and 1 h (D200-1)

> Replaced by D209.

As a **candidate**, I am reminded before the Team Lead interview.

- Given a scheduled interview, email and consent, When 24 h and 1 h remain, Then one letter each, «Нагадуємо: співбесіда {дата} о {час} (за Києвом). Посилання: {Meet}» with subject «Нагадування про співбесіду · {компанія}» (D202-2); history «Нагадування надіслано».
- Given an open reschedule request, Then the old time is valid and its reminders go (D200-11).
- Given a changed time, Then only reminders for the new time; a job run twice sends once.
- (negative) None for a screening, a cancelled or completed interview, a no-show, a closed application, `ON_HOLD` or `CANCELLED` vacancy.

**Hosted scheduler:** Supabase `pg_cron` (D200-1). **Edges:** summer-time change, §2.3.

### STORY-PIPE-05-3: «Позначити як надіслане вручну» (D200-6)

> Replaced by D209.

As a **Recruiter** (owner) without the candidate's email or consent, I want a ready text and a mark with a date.

- Given no email or consent, Then the card shows «Немає email або згоди на обробку даних», the ready text, «Скопіювати» and the button (invitation and changed time only).
- When I mark it with a date from the scheduling day to today, Then history «Надіслано вручну», date and who.
- Given an earlier or future date → 400.
- Given the time changes, Then a new mark is needed. Reminders are not marked by hand. An email added later sends nothing by itself.
- (negative) Team Lead, HR → 403 and no button; Finance → 404.

**Edges:** two users at once → one record.

### STORY-PIPE-05-4: Ready message for the candidate (D209, D211)

As a **Recruiter in Гемблінг** (owner), I want a ready text for the candidate, so that I send it in Telegram.

- Given a screening or TL interview with a Meet link and a future start, When I open the card or save the time, Then «Повідомте кандидата» shows the text for invitation, moved time or new link, with «Скопіювати».
- Given the candidate card has Telegram, Then «Відкрити Telegram» is available.
- Given no link, a past start or a `CANCELLED` vacancy, Then no message. After a cancellation only the cancellation text shows (STORY-PIPE-07-3).
- Given `ON_HOLD`, Then the message is shown with the vacancy warning.
- (negative) Team Lead, HR, Head HR, sourcer-only recruiter do not see it; other vertical and Finance → 404.

**Data:** time, duration, link; no name in the text. **Notifications:** none; nothing is sent. **Events:** none; copying is not recorded. **Statistics:** none. **Edges:** another user changes the time → the card refreshes and the text changes.

### STORY-UI-01-2: Interview tasks (D200-18, D202-8, D208)

As a **Team Lead on a phone** or a **Recruiter**, I see what waits for me.

| Task                                    | For            | Appears                                 | Disappears                    |
| --------------------------------------- | -------------- | --------------------------------------- | ----------------------------- |
| «Призначте співбесіду»                  | owner          | TL accepted, vacancy `OPEN` (D208)      | scheduled, closed, not `OPEN` |
| «Відповідайте на запит про перенесення» | owner          | request pending                         | answered                      |
| «Позначте явку»                         | owner          | start + 2 h                             | result or no-show             |
| «Перепризначте співбесіду»              | owner          | no-show                                 | new appointment or close      |
| «Внесіть результат співбесіди»          | TL             | interview ended                         | result, no-show or close      |
| «Підтвердьте новий час»                 | TL             | counter-proposal                        | answered                      |
| «Перегляньте час співбесіди»            | TL             | recruiter schedules or changes the time | start, or end of Kyiv day 3   |
| «Тімлід повторно переносить співбесіду» | Head Recruiter | second request                          | request answered              |

- «Перегляньте час співбесіди» does not appear when the TL himself confirms a counter slot; screening changes give no task. Example: changed Mon 04.01.2027 for Tue 12.01 → shown until the end of Thu 07.01.
- A result or no-show that closes a request also removes its request tasks (D202-7).
- (negative) No task for an application the user cannot open; HR gets none; Finance → 404.

### STORY-UI-04-1: Calendar and «Додати в календар» (D200-16/17)

As a **Team Lead in Гемблінг**, I want to see my interviews and add one to my phone calendar.

- Given screenings and interviews I may read, Then «Календар» shows them in Kyiv time (week on desktop, day list on mobile) with «Відкрити картку», «Приєднатися», «Додати в календар», «Очікує перенесення»; completed and no-show are muted, cancelled hidden.
- When I press «Додати в календар», Then a file «Співбесіда: {кандидат}, {вакансія}» with Meet downloads, without contacts or salary.
- Given no events → empty state; load error → retry. An event at 23:30 UTC on 11.01 shows on 12.01 01:30.
- (negative) No editing or dragging; foreign events never returned, counts included; a TL cannot download another TL's file (404); Finance → 404.

**Edges:** an old downloaded file does not update.

### STORY-HIST-01-1: History, stepper, live refresh

As a user who can read the card, I want every interview step visible.

- Given any step, Then history shows who, when and what with the D200-19 lines, and the stepper shows «Співбесіда» with date.
- Given another user acts, Then my card, board, tasks and calendar update without reload.
- (negative) History never shows the email address or feedback text; HR sees these rows only after the application reaches «Поліграф».

## 4. Slices (ids of ADR-025 §15; the ADR owns files and order)

Planning record. The letter slices (M1b, W1, U2, E-series letter work) are replaced by D209.

| Story                | Slices                     |
| -------------------- | -------------------------- |
| all                  | D1a, D1b, M1a, B0          |
| PIPE-04-1            | B1b, U1a, U3               |
| PIPE-04-2            | M1b, B2a, W1, U1b          |
| RESCH-05-1           | B2a, U1b                   |
| RESCH-01-1, -02-1    | B2b, U1b                   |
| RESCH-04-1           | B2a, U1b                   |
| PIPE-08-1            | B1c, U1a                   |
| PIPE-07-3, PIPE-02-2 | B1a, E2c, U1c              |
| PIPE-05-1            | M1b, E1a, E1b, E2a, W1, U2 |
| PIPE-05-2            | M1b, E2a, E2b              |
| PIPE-05-3            | E2c, U2                    |
| UI-01-2              | T1, U3                     |
| UI-04-1              | C1a, C1b                   |
| HIST-01-1            | B0, R1                     |
| closing              | Q1                         |

D202 changes the slices must include:

| Decision | Change                                                                   | Slice             |
| -------- | ------------------------------------------------------------------------ | ----------------- |
| D202-1   | no move back on `CANCELLED`, also the shipped move back from «У тімліда» | M1a, B1a          |
| D202-7   | result or no-show closes an open request, history row                    | M1a, B1c, B2a, B0 |
| D202-8   | task «Перегляньте час співбесіди»                                        | T1, U3            |
| D202-9   | link-only letter type                                                    | M1b, E1b, E2a, W1 |

## 5. Traceability

| PRD / decision            | Stories                               | Tests      |
| ------------------------- | ------------------------------------- | ---------- |
| PIPE-04                   | PIPE-04-1, -04-2                      | pending QA |
| PIPE-05, D209, D211       | PIPE-05-4 (-1, -2, -3 replaced)       | pending QA |
| PIPE-06, D181, D200-15    | PIPE-07-3, PIPE-02-2                  | pending QA |
| PIPE-07, D196             | PIPE-07-3, PIPE-08-1                  | pending QA |
| PIPE-08, D178, D200-13/14 | PIPE-08-1                             | pending QA |
| RESCH-01, -03             | RESCH-01-1                            | pending QA |
| RESCH-02                  | RESCH-02-1                            | pending QA |
| RESCH-04                  | RESCH-04-1                            | pending QA |
| RESCH-05                  | PIPE-04-1, RESCH-05-1                 | pending QA |
| PIPE-10, D200-8           | §2.1                                  | pending QA |
| UI-01                     | UI-01-2                               | pending QA |
| D64, D177, UI-04          | UI-04-1                               | pending QA |
| HIST-01..03, VIS-02       | HIST-01-1 and every negative scenario | pending QA |

## 6. Status

- **Built:** part 3.2 (`docs/PROGRESS.md`).
- **Open:** none for 3.2; Q-222…Q-248 are decided in D200, D202 and D203.
- **Needed from the owner later:** domain and Resend account before launch (sign-in link and staff invitation).
