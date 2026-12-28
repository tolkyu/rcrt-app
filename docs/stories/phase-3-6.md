# Phase 3.6 — Probation («Випробування») · User stories

> Accepted. Q-264 – Q-270 are answered by D282 – D288 (all recommendations); a mark **[Q-n]** means the decided rule.
> Sources: PRD PROB-01..09, PIPE-01/02/06/10, VAC-02/08, §2.3, §6.1, §6.4, UI-01/02/04/05, HIST-01..03, NOTIF, ROLE-06, BONUS-02/04/06..10, D78, D136, D177, D181, D182, D185, D189, D190, D191, D193, D209, D270; `docs/pipeline-state-machine.md` (T20–T23b, §7, §8); ADR-029; ERD `probation`.

## 1. Scope

| In 3.6                                                                 | Source                |
| ---------------------------------------------------------------------- | --------------------- |
| «Перший робочий день відбувся», probation record, stage «Випробування» | PROB-01, D191         |
| «Не вийшов на роботу»                                                  | PROB-01               |
| Task when the first day is not confirmed                               | PROB-01               |
| Early pass from day 31, override with a comment                        | PROB-03, D185         |
| «Підтвердити проходження», «Не пройдено» with a reason                 | PROB-04, PROB-09      |
| No extension on any write path                                         | PROB-05               |
| Card, board, candidate list, vacancy, «Мої задачі», history            | PROB-02, PROB-07      |
| Reminders as task rows in the app                                      | PROB-06, D209         |
| `FILLED` by hires, «Відкрити знову?»                                   | VAC-02, PIPE-10, D182 |

| Not in 3.6                                    | Goes to                                          |
| --------------------------------------------- | ------------------------------------------------ |
| Bonus snapshot, tranches, clawback            | Phase 4 (events of §2.5)                         |
| Probation statistics, rejection-reason charts | Phase 4                                          |
| Bell, push of reminders; Telegram             | Phase 5 (D177); Phase 6                          |
| Any letter or message to anyone               | not built (D209)                                 |
| Probation in «Календар»                       | not built **[Q-270]**                            |
| Screen to edit the failure reasons            | Admin settings, later (the list is seeded)       |
| Force move                                    | unchanged; never into or out of probation (D181) |

**Already in the code and reused:** stage values and chips `PROBATION`, `PROBATION_PASSED`, `PROBATION_FAILED`; permission codes `application.move.probation`, `probation.length.set`, `probation.pass`, `probation.pass.override`, `probation.fail` (granted, unused); accepted offer with `confirmed_start_date` and `probation_days`; reactivation from `PROBATION_FAILED`; `REOPEN` of a `FILLED` vacancy; routing already counts `PROBATION` + `PASSED` + accepted offers; tasks list.

**Not in the code:** `probation` table and guard; confirm, pass, fail actions; automatic `FILLED`; reasons «Не вийшов на роботу» and failure reasons; probation tasks. The card, list and vacancy progress is computed from the stage entry time and the vacancy length (§6, C1).

## 2. Shared rules

- Write order, `expectedVersion`, idempotency, rate limit, soft delete: as `phase-3-2.md`. The loser of a race gets 409 `STALE_STATE`, «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»
- Order of refusal: no `application.read` → 404; no grant → 403; application out of read scope → 404. Finance → 404. Admin without the second factor → MFA request.
- A probation action on the wrong stage → 409 `INVALID_TRANSITION`.
- All probation dates are Europe/Kyiv calendar dates, not moments. Clock is injected.
- Events hold ids, dates and reason codes. Comments are stored apart (HIST-03). No names or comments in logs, URLs or task payloads.
- A candidate with an active probation cannot be deleted (`CANDIDATE_HAS_ACTIVE_APPLICATIONS`, existing). A deleted closed one → 404 everywhere and no task.
- No restore or merge changes a probation date.

### 2.1 Who may do what

| Action                                     | Admin | Head HR (vertical)        | HR (vertical)   | Team Lead of the application | Head Recruiter | Recruiter (owner, sourcer) | Finance |
| ------------------------------------------ | ----- | ------------------------- | --------------- | ---------------------------- | -------------- | -------------------------- | ------- |
| Confirm the first day                      | yes   | yes                       | yes             | 403                          | 403            | 403                        | 404     |
| «Не вийшов на роботу»                      | yes   | yes                       | yes             | 403                          | yes (D178)     | 403                        | 404     |
| Set length in the offer (before start)     | yes   | yes                       | 403             | 403                          | 403            | 403                        | 404     |
| Pass from day 31                           | yes   | yes                       | 403             | yes                          | 403            | 403                        | 404     |
| Pass before day 31 (comment)               | yes   | yes                       | 403             | 403 (button off)             | 403            | 403                        | 404     |
| «Підтвердити проходження» after the end    | yes   | yes                       | 403             | yes                          | 403            | 403                        | 404     |
| «Не пройдено» up to and on the end date    | yes   | yes                       | 403             | yes                          | 403            | 403                        | 404     |
| «Не пройдено» after the end date (comment) | yes   | 403                       | 403             | 403                          | 403            | 403                        | 404     |
| Read probation block                       | all   | from «Поліграф», vertical | same as Head HR | own vacancy                  | vertical       | own candidates             | 404     |

Another vertical, another Team Lead, another recruiter's candidate → 404. Several roles give the union.

### 2.2 Vacancy status **[Q-266]**

| Vacancy     | Confirm first day        | Pass, fail | «Не вийшов на роботу» |
| ----------- | ------------------------ | ---------- | --------------------- |
| `OPEN`      | yes                      | yes        | yes                   |
| `ON_HOLD`   | `VACANCY_ON_HOLD` (D182) | yes        | yes                   |
| `FILLED`    | yes, with a warning      | yes        | yes                   |
| `CANCELLED` | `VACANCY_NOT_OPEN`       | yes        | yes                   |

### 2.3 Day counting (D185)

Day 1 = start date. End date = start + N − 1. Days left = end − today. Early = today − start < 30. After the end = today > end date.

| Case              | Example                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| 90 days           | Start Mon 01.03.2027 → end 29.05.2027                                                               |
| Day 30            | 30.03.2027: Team Lead button off; Head HR needs a comment                                           |
| Day 31            | 31.03.2027: Team Lead may pass                                                                      |
| Reminder points   | 15.05 (14 days left), 22.05 (7), 28.05 (1), 29.05 (last day), overdue from 30.05                    |
| End date          | 29.05: «Не пройдено» still open to Team Lead and Head HR                                            |
| End + 1           | 30.05: only «Підтвердити проходження»; «Не пройдено» Admin only                                     |
| Late click        | Confirmed 02.06 → pass date 29.05.2027                                                              |
| 30 days           | Start 01.10.2027 → end 30.10.2027. Day 31 = 31.10, so the Team Lead can pass only after the end     |
| Winter time night | Same case: the button turns on at 31.10 00:00 Kyiv = 30.10 21:00 UTC, not 22:00                     |
| Summer time night | 28.03.2027 lies inside the 90 days; the end date does not move; 29.03 starts at 28.03 21:00 UTC     |
| Midnight          | Click at 30.03 23:59 Kyiv = day 30; at 31.03 00:00 = day 31. The server date decides, not the phone |

### 2.4 States

| Application stage | Probation | Card                                |
| ----------------- | --------- | ----------------------------------- |
| «Офер», accepted  | none      | planned first day, button           |
| «Випробування»    | active    | day X of Y, progress bar, days left |
| «Найнято»         | passed    | dates, pass date                    |
| «Не пройшов ВТ»   | failed    | dates, fail date, reason            |

### 2.5 Events that Phase 4 needs (bonuses)

3.6 computes no money. It must leave these events. They are append-only and complete, so Phase 4 does not read today's data to learn the past.

| Event                     | Data                                                                                           | Bonus rule later                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `probation.started`       | application, offer version, start date, days, planned end, owner id, sourcer id at that moment | BONUS-04 tranche 1, BONUS-10                     |
| `probation.passed`        | actual end date, early, override, owner id at that moment                                      | BONUS-04 tranche 2, BONUS-06                     |
| `probation.failed`        | actual end date, reason code, days worked, owner id                                            | BONUS-07..09                                     |
| `offer.accepted` (exists) | version                                                                                        | BONUS-02 snapshot (D181: no snapshot in Phase 3) |

Illustration for Phase 4 (not built now). Standard 30/70, 2 000 USD, start 02.11.2026:

| Case                                             | Result                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Start                                            | 600 USD eligible 02.11.2026                                                                  |
| 90 days, early pass on day 41 (12.12.2026)       | 1 400 USD eligible 12.12.2026 instead of 30.01.2027                                          |
| 60 days set in the offer                         | end 31.12.2026                                                                               |
| 60 days, failed on day 20 (21.11.2026), PRORATED | 1 400 cancelled; clawback 600 × 40 / 60 = 400 USD (Phase 4 confirms how the fail day counts) |

## 3. Stories

Common to all stories: statistics are collected from events and shown in Phase 4, except the existing tile «Вийшли на роботу»; notifications are events with addressees plus «Мої задачі» (D177); no letters.

### STORY-PROB-01-1: Confirm the first day

As an **HR or Head HR in Гемблінг**, I want to record that the person started, so that probation counts from the real day.

- Given «Офер» with an accepted offer, When I press «Перший робочий день відбувся», check the date and confirm, Then the stage is «Випробування», length = the offer value, end = start + N − 1.
- The date is prefilled with the confirmed start date, or today if that date is later than today. The dialog shows «Випробування до {date}» before saving.
- Given a date after today → «Дата не може бути в майбутньому.» Given a date before the day the offer was accepted → «Дата раніша за прийняття оферу.»
- Given no accepted offer → the button is absent; a direct call → `OFFER_NOT_ACCEPTED`.
- The board drag «Офер» → «Випробування» opens the same dialog, for the same roles.
- Then offer and offer tasks become read only; the parallel-application task stays (ADR-029).
- (negative) Recruiter, Head Recruiter, Team Lead → 403. HR of Крипто → 404. Finance → 404.

**Data:** actual start date, `expectedVersion`. **Events:** `probation.started`, stage change, `vacancy.status_changed` if filled. **Notifications:** owner, Team Lead. **Statistics:** «Вийшли на роботу», vacancy counters.
**Edges:** two confirmations → one probation, the second gets 409. Double click → one record. Confirm against «Нова версія» or reject → one wins. Offer accepted and started the same day is allowed. Deactivated owner: allowed, the task goes to the role. Vacancy status: §2.2.

### STORY-PROB-01-2: First day not confirmed

As a **Head HR**, I want a reminder about an unconfirmed first day, so that no one is left at «Офер».

- Given an accepted offer and today ≥ the planned date, Then HR and Head HR of the vertical see «Підтвердіть перший робочий день».
- Given 3 full days passed after the planned date, Then the row is marked «Прострочено». Example: planned 01.03.2027 → overdue from 05.03.2027.
- The task goes away after confirmation, «Не вийшов на роботу», any close, a move back or a new offer version.
- The candidate starts later than planned: HR confirms the real date; nothing else is needed.
- (negative) Recruiter, Team Lead, Head Recruiter, Finance never get this task; no task of another vertical is returned.

**Data:** read only. **Events, notifications, statistics:** none. **Edges:** vacancy `ON_HOLD` or `CANCELLED` → no task.

### STORY-PROB-01-3: The candidate did not come

As an **HR**, I want to close the candidature in one step, so that the place is free again.

- Given an accepted offer and today ≥ the planned date, When I press «Не вийшов на роботу» and confirm (comment optional), Then the stage is «Відмова», reason «Не вийшов на роботу».
- The accepted offer stays in history; the vacancy place is free; no routing (ROUTE-05).
- Mistake: «Скасувати відмову» (7 days, Head Recruiter or Admin) returns «Офер» with the accepted offer.
- Before the planned date a refusal is recorded with the usual «Відмовити» or «Самовідвід».
- (negative) Team Lead, Recruiter → 403. Finance → 404.

**Data:** comment. **Events:** stage change with reason code. **Notifications:** owner, Team Lead. **Statistics:** rejection reasons. **Edges:** against «Перший робочий день відбувся» → one wins.

### STORY-PROB-02-1: Shorter probation

As a **Head HR**, I want to set a shorter probation before the start, so that the agreed term is kept.

- Given a draft offer, When Head HR or Admin sets 30–90 days, Then probation uses this value (built in 3.5).
- Given the vacancy length changes later, Then existing offers and probations do not change (D136).
- Given an accepted offer, a change needs «Нова версія» (D268); the candidate answers again.
- The first-day dialog shows the length and cannot change it.
- Given the probation started, Then nobody changes the length, neither shorter nor longer.
- (negative) HR, Recruiter, Team Lead cannot change the length (403). Admin after the start → 409.

**Data:** none new. **Events, notifications, statistics:** none. **Edges:** 29 or 91 → «Вкажіть від 30 до 90 днів.»

### STORY-PROB-07-1: See the probation

As a **Recruiter or Team Lead**, I want to see status and days left, so that I act in time.

- Card: «День {day} з {length}», progress bar, start and end dates, days left. On the end date «Останній день». After it «Термін минув, чекає підтвердження», bar full.
- Board chip «Випробування · {n} дн.»; after the end «Випробування · термін минув».
- Vacancy card row and candidate list show the same values as the card.
- Offer block stays on the card, read only, salary by the rules of 3.5.
- «Найнято» and «Не пройшов ВТ» show the dates; the reason and comment are read by the same people as a rejection reason today.
- Loading skeleton; «Не вдалося завантажити випробування.» with «Повторити».
- (negative) Another Team Lead, another recruiter, another vertical, Finance → 404 on card; counts and lists do not include the person.

**Data:** read only. **Events, notifications, statistics:** none. **Edges:** day changes at Kyiv midnight; a deactivated actor keeps the name with «неактивний»; deleted objects are not shown.

### STORY-PROB-03-1: Early pass and override

As a **Team Lead**, I want to finish a good probation early, so that the person is hired without waiting.

- Given today − start ≥ 30, When I press «Завершити достроково», add an optional comment and confirm, Then stage «Найнято», pass date = today.
- Given day 30 or earlier, Then my button is disabled: «Доступно з {date}.» A direct call → `PROBATION_MIN_30_DAYS`.
- Given day 30 or earlier, When Head HR or Admin uses «Завершити з винятком» with a comment, Then it passes, history says «Достроково з винятком». No comment → «Додайте коментар».
- The override is possible from day 1.
- The confirmation says «Випробування буде завершено.» **[Q-265]**
- (negative) Recruiter, Head Recruiter, HR → 403. Team Lead of another vacancy → 404. Finance → 404.

**Data:** comment (required for override), `expectedVersion`. **Events:** `probation.passed`. **Notifications:** owner, Team Lead, Head HR. **Statistics:** passed; early passes; counters.
**Edges:** pass against fail → one wins. Two passes → one. Page opened on day 30, clicked on day 31 → the server allows it. Any vacancy status.

### STORY-PROB-09-1: Confirm after the end date

As a **Team Lead or Head HR**, I want to confirm a finished probation, so that the status is correct whenever I click.

- Given today ≥ end date, When I press «Підтвердити проходження», Then «Найнято», pass date = end date (on the end date it is the same day).
- Given today > end date, Then only this action is shown to me.
- Nothing passes by itself; the tasks stay until someone closes (PROB-06).
- A probation 30 days long: the end date is day 30, so the Team Lead confirms from the next day (§2.3).
- (negative) HR, Recruiter, Head Recruiter → 403. Team Lead calling «Не пройдено» after the end → refused. Finance → 404.

**Data:** comment optional. **Events:** `probation.passed`. **Notifications:** owner, Team Lead, Head HR. **Statistics:** passed. **Edges:** dialog opened on the end date and sent after midnight → pass date stays the end date.

### STORY-PROB-04-1: Probation not passed

As a **Team Lead or Head HR**, I want to close with a reason, so that the company knows why.

- Given today from day 1 up to the end date, When I press «Не пройдено», choose a reason and confirm, Then stage «Не пройшов ВТ», fail date = today.
- Reasons: «Не відповідає вимогам», «Порушення дисципліни», «Звільнився за власним бажанням», «Інше» (comment required). No default.
- Given today > end date, Then only Admin may, with a comment; fail date = end date.
- A person who leaves during probation is closed here, not as «Самовідвід».
- The place counts as free for routing at once; the vacancy stays `FILLED` until reopened **[Q-267]**.
- The candidate goes to the «Відхилені» group; «Повернути в роботу» starts a new application, with a new offer and a new probation. History marks it as a new hire cycle.
- No routing (ROUTE-05).
- (negative) HR, Recruiter, Head Recruiter → 403. Other vertical → 404. Finance → 404.

**Data:** reason code, comment ≤ 500, `expectedVersion`. **Events:** `probation.failed`. **Notifications:** owner, Team Lead, Head Recruiter. **Statistics:** failed, reasons.
**Edges:** no reason → «Оберіть причину.» Fail against pass → one wins. Any vacancy status.

### STORY-PROB-05-1: No extension, ever

As the **owner of the business**, I want the end date never to move later, so that nobody is kept on trial longer.

| Write path                                | Result                                          |
| ----------------------------------------- | ----------------------------------------------- |
| Second confirmation of the first day      | 409; one probation per application              |
| Change of start date or days after start  | 409 `PROBATION_EXTENSION_FORBIDDEN` **[Q-264]** |
| Vacancy length edit                       | no effect on offers or probations (D136)        |
| Offer edit or new version after start     | 409 `INVALID_TRANSITION`                        |
| Move back, force move, board drag out     | 409 `PROBATION_IMMUTABLE`                       |
| «Скасувати відмову», reactivation         | cannot reopen a probation                       |
| Pass or fail after the end                | recorded date = end date                        |
| Vacancy hold, resume, cancel, reopen      | dates do not change; days are not paused        |
| Holidays, sickness, deactivated Team Lead | dates do not change                             |
| Candidate merge, restore                  | dates do not change                             |
| Database write that bypasses the app      | rejected by the database guard                  |

- Given any of these, Then nothing changes and no event is written.
- (negative) Admin also cannot move the end later.

**Data, notifications, statistics:** none. **Events:** none on refusal. **Edges:** each row has a test.

### STORY-VAC-02-1: Vacancy places

As a **Head Recruiter**, I want the vacancy to fill by itself, so that no extra people are sent.

- Given people on probation + passed = places, When the first day is confirmed, Then the vacancy is «Заповнена» in the same action, history «Вакансію заповнено».
- Places reduced to that number or less → also «Заповнена».
- Given other active applications, Then the owner and Head Recruiter get «Вакансію заповнено: перевірте кандидатуру»; nothing closes by itself.
- Given a fail on a `FILLED` vacancy, Then Head Recruiter and the owner get «Відкрити знову?». Only Head Recruiter or Admin reopen. No automation.
- A failed person does not count; reopening then needs no more places **[Q-267]**.
- Overhire by accepted offers: confirmation still works, warning «Усі місця вакансії вже зайняті.»
- (negative) Recruiter and Team Lead cannot reopen (403). Nobody sets `FILLED` by hand. Finance → 404.

**Data:** counters. **Events:** `vacancy.status_changed`, `vacancy.filled` addressees. **Notifications:** Head Recruiter, assigned recruiters, Team Lead. **Statistics:** open vacancies; time-to-fill (Phase 4).
**Edges:** two confirmations for the last place → both save, one status change. `CANCELLED` never becomes `FILLED`.

### STORY-PROB-06-1: Tasks and reminders

As the **owner Recruiter, Team Lead or Head HR**, I want the ending in «Мої задачі», so that I do not miss it.

| Task                                               | For                                   | Appears                           | Goes away                                |
| -------------------------------------------------- | ------------------------------------- | --------------------------------- | ---------------------------------------- |
| «Випробування закінчується» · «Залишилось {n} дн.» | owner, Team Lead, Head HR **[Q-269]** | 14 days before the end            | closed                                   |
| «Завершіть випробування»                           | same                                  | after the end date, «Прострочено» | closed                                   |
| «Підтвердіть перший робочий день»                  | HR, Head HR                           | PROB-01-2                         | PROB-01-2                                |
| «Відкрити знову?»                                  | Head Recruiter, owner                 | fail on a `FILLED` vacancy        | vacancy reopened, or 14 days **[Q-267]** |
| «Вакансію заповнено: перевірте кандидатуру»        | owner, Head Recruiter                 | filled with active applications   | application closed                       |

- One row per person and probation. At 14, 7 and 1 day the same row shows the new number; after the end it stays every day until closed. No new rows pile up.
- On the last day the row says «Останній день».
- A row opens the card; no action buttons in the row.
- One person with several roles sees one row.
- (negative) HR, Finance and Admin get no probation-ending row; a Recruiter sees no other recruiter's person; another vertical is never returned.

**Data:** read only, computed from dates. **Events:** none; no job in 3.6. **Notifications:** none beyond the row. **Statistics:** none.
**Edges:** deactivated owner → after reassignment the new owner sees the row. `ON_HOLD`, `CANCELLED`, `FILLED` vacancy → rows stay. Deleted → gone.

### STORY-ROLE-06-3: A person leaves during probation

As an **Admin**, I want to switch off a user without losing probations.

- Owner deactivated: probation applications are listed and reassigned (existing rule). Dates do not change; the new owner gets the rows.
- Team Lead deactivated or replaced: the new Team Lead of the vacancy takes over people on probation, also on a `FILLED` vacancy **[Q-268]**.
- HR or Head HR deactivated: nothing to reassign; tasks belong to the role.
- Vertical without a Head HR: Team Lead and Admin can still close.
- (negative) A deactivated user cannot act (sessions revoked). Only Admin deactivates. Finance → 404.

**Data:** new Team Lead id. **Events:** owner or Team Lead change. **Notifications:** new assignee. **Statistics:** none. **Edges:** deactivation against pass by the same Team Lead → one wins.

### STORY-HIST-02-3: History

As a user with access, I want each probation step in history.

- Rows: first day confirmed with date and end date; passed (normal, early, with override); not passed with reason; did not come; vacancy filled.
- Stepper: «Випробування», then «Пройдено» or «Випробувальний термін не пройдено», with date and actor.
- The override comment and fail comment show under the row for readers of the card.
- History is never edited or removed (HIST-03).
- (negative) Another Team Lead or vertical → 404. Finance → 404.

**Data:** read only. **Events, notifications, statistics:** none. **Edges:** a Team Lead replaced during probation loses or keeps access by the existing scope of the application.

### STORY-PROB-01-4: Fix a mistake — only if Q-264 and Q-265 are approved

As an **Admin**, I want to correct a wrong entry, so that dates and future bonuses are right.

- **[Q-264]** Given an active probation, When Admin sets an earlier start date with a comment, Then the end moves earlier by the same days; history keeps both values. A later date → refused. The date is still not before the offer acceptance.
- **[Q-265]** Given a pass or fail less than 7 days old, When Admin presses «Скасувати завершення» with a comment, Then the same probation is active again with the same dates; history keeps both records. Refused when the candidate has another active application in the group.
- (negative) Head HR, HR, Team Lead, Recruiter → 403. Finance → 404.

**Data:** new date or comment. **Events:** correction event with old and new values. **Notifications:** owner, Team Lead. **Statistics:** counters and hires recomputed. **Edges:** filled and reopened counts are rechecked; Phase 4 reads the latest event.

Without approval this story is not built. PRD today gives no way out of a probation except pass or fail.

### 3.1 Phone (390 px)

- Team Lead: see day X of Y, pass, confirm, fail, all from the card and from the task.
- HR and Head HR: confirm the first day, «Не вийшов на роботу», override.
- Dialogs are sheets; buttons at least 44 px; native date input; reasons as a radio list; long comments wrap.
- The disabled early button shows its reason as visible text, not only a tooltip.
- The progress bar has a text value for screen readers. The card stays within its JavaScript budget (D193).

## 4. Build slices (each ≤ about 400 lines)

> Checked slices, dependencies and waves: [ADR-030 §12](../adr/030-probation-phase-3-6.md). It supersedes the two tables below.

| #   | Slice                                                                                                   | Depends on | Blocked by   |
| --- | ------------------------------------------------------------------------------------------------------- | ---------- | ------------ |
| S1  | Migration: `probation`, guard, failure and system reasons; seed rows for existing «Випробування» people | —          | —            |
| S2  | Pure domain: dates, day bounds, actions per role and day; exhaustive tests                              | —          | —            |
| S3  | Confirm first day: service, API, events, authz tests                                                    | S1, S2     | Q-266        |
| S4  | Pass, override, fail: service, API, tests                                                               | S1, S2     | —            |
| S5  | «Не вийшов на роботу»                                                                                   | S1         | —            |
| S6  | Automatic `FILLED` (confirm and places edit)                                                            | S3         | Q-267        |
| S7  | Read model: card, list, vacancy, board from the probation record (C1)                                   | S1, S2     | —            |
| S8  | Card block and first-day dialog                                                                         | S3, S5, S7 | texts        |
| S9  | Pass and fail dialogs, phone                                                                            | S4, S8     | texts        |
| S10 | Board chip and drag, vacancy rows                                                                       | S7, S8     | texts        |
| S11 | Tasks: first day, ending, overdue                                                                       | S1, S2     | Q-269        |
| S12 | Tasks: «Відкрити знову?», filled; parallel task covers «Випробування»                                   | S6, S11    | Q-267        |
| S13 | History rows and texts                                                                                  | S3, S4     | texts        |
| S14 | Team Lead takeover                                                                                      | S4         | Q-268        |
| S15 | Corrections (STORY-PROB-01-4)                                                                           | S4, S9     | Q-264, Q-265 |
| S16 | E2E, screenshots, Newman                                                                                | all        | —            |

| Wave | In parallel                             | Note               |
| ---- | --------------------------------------- | ------------------ |
| 1    | S1, S2                                  |                    |
| 2    | S4, S5, S7                              | S3 too after Q-266 |
| 3    | S6, S8, S11                             |                    |
| 4    | S9 then S10 (same files), S12, S13, S14 |                    |
| 5    | S15, S16                                |                    |

`security-engineer`: S3, S4, S14, S15. `performance-engineer`: S7, S10, S11.

## 5. New Ukrainian texts — **approved by the owner 2026-12-28 (D289)**

| Where                  | Text                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions                | Перший робочий день відбувся · Не вийшов на роботу · Завершити достроково · Завершити з винятком · Підтвердити проходження · Не пройдено                                                                                                                                                                     |
| Fields                 | Дата першого робочого дня · Початок · Кінець · Причина · Коментар (reused)                                                                                                                                                                                                                                   |
| Card                   | День {day} з {length} (exists) · Залишилось {n} дн. · Останній день · Термін минув, чекає підтвердження · Планований перший день: {date} · Випробування до {date}                                                                                                                                            |
| Board                  | Випробування · {n} дн. · Випробування · термін минув                                                                                                                                                                                                                                                         |
| Reasons                | Не відповідає вимогам · Порушення дисципліни · Звільнився за власним бажанням · Інше · Не вийшов на роботу                                                                                                                                                                                                   |
| Errors                 | Дата не може бути в майбутньому. · Дата раніша за прийняття оферу. · Доступно з {date}. · Випробування не можна подовжити. · «Не пройдено» можна внести лише до {date} включно. Зверніться до адміністратора. · Не вдалося завантажити випробування. · Оберіть причину. (exists) · Додайте коментар (exists) |
| Confirms, warnings     | Випробування буде завершено. · Кандидатуру буде закрито з причиною «Не вийшов на роботу». · Усі місця вакансії вже зайняті.                                                                                                                                                                                  |
| History                | Перший робочий день підтверджено · Випробування пройдено · Випробування пройдено достроково · Достроково з винятком · Випробувальний термін не пройдено · Вакансію заповнено                                                                                                                                 |
| Tasks                  | Підтвердіть перший робочий день · Випробування закінчується · Завершіть випробування · Відкрити знову? · Вакансію заповнено: перевірте кандидатуру                                                                                                                                                           |
| Only with Q-264, Q-265 | Виправити дату початку · Скасувати завершення · Дату можна змінити лише на ранішу.                                                                                                                                                                                                                           |

Added by D295, correction dialog error: «Дата не може бути раніше за день створення кандидатури.»

Added by D290 (Q-271), reopen dialog error: «Усі місця зайняті. Щоб відкрити вакансію, збільште кількість місць.»

## 6. Contradictions

| №   | Contradiction                                                                                             | Where                                                                                                                                                      | Proposed correction                                            |
| --- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| C1  | Progress counts from the stage entry time and the vacancy length; PRD: actual start date and offer length | `server/domain/probation.ts:14`; `server/services/candidate-card.ts:108-111`; `candidate.ts:58-61`; `vacancy-application.ts:80-83`; PRD lines 217-218, 225 | read the probation record (S7)                                 |
| C2  | System reason «Не вийшов на роботу» and «Звільнився за власним бажанням» are not seeded                   | PRD line 175; `migrations/0017_candidates_foundation.sql:252-260`, `0030_*.sql:2-3`                                                                        | add in S1                                                      |
| C3  | «Прийнято» allows a start date from the letter date; first day must not be before the acceptance          | `server/domain/offer/plan.ts:161`; PRD line 217; state machine lines 100, 103                                                                              | «Прийнято» requires start date ≥ acceptance day                |
| C4  | `FILLED` counts everyone who reached probation; routing and D182 free the place after a fail              | PRD line 108; `server/repositories/routing-group.ts:18-26`; PRD line 157                                                                                   | Q-267, then edit VAC-02                                        |
| C5  | Probation reminders are Phase 5; this part needs them now                                                 | PRD D177 line 569, lines 342, 684; PRD line 222                                                                                                            | task rows in 3.6, bell in Phase 5; note in PROB-06             |
| C6  | PROB-06 and state machine speak of email and daily events                                                 | PRD line 222; state machine line 176                                                                                                                       | remove email (D209); no job until Phase 5                      |
| C7  | Head Recruiter «reject/withdraw at any stage»; on probation only pass or fail exist                       | PRD line 73; state machine lines 107-108                                                                                                                   | «at any stage before Probation»                                |
| C8  | §2.3 gives HR «Probation» moves; HR may only confirm the first day                                        | PRD lines 73, 213; `docs/ux/flows.md:176` (OPEN-F10)                                                                                                       | «HR: confirm the first day»; close OPEN-F10                    |
| C9  | ERD: end date equality check, but also «may move earlier»; limit start+89 vs start+90                     | `docs/erd.md:1038, 1363`; state machine line 175                                                                                                           | end date fixed, early pass sets the actual end date; one limit |
| C10 | Screen spec allows probation 1–90                                                                         | `docs/ux/screens.md:113`; PRD line 218                                                                                                                     | 30–90                                                          |
| C11 | Screen spec gives Head Recruiter probation endings; PROB-06 names recruiter and Team Lead                 | `docs/ux/screens.md:94`; PRD line 222                                                                                                                      | Q-269                                                          |
| C12 | Team Lead cannot be changed with people on probation; deactivation requires reassignment                  | PRD D189 line 581, line 110; line 58                                                                                                                       | Q-268                                                          |
| C13 | Code note says automatic `FILLED` is Phase 4; it is 3.6                                                   | `server/domain/vacancy-status/transitions.ts:5`; `phase-3-5.md` §1                                                                                         | build in S6, remove the note                                   |
| C14 | Chip text differs: «Випробування · 47 дн.» and «Випробувальний · {count} дн. залишилось»                  | `docs/ux/glossary.md:68`; `messages/uk.json:2682`                                                                                                          | use the glossary form                                          |

## 7. Traceability

| PRD ID                 | Stories                           | Tests |
| ---------------------- | --------------------------------- | ----- |
| PROB-01, D191          | STORY-PROB-01-1, 01-2, 01-3, 01-4 |       |
| PROB-02, D78, D136     | STORY-PROB-02-1, 07-1             |       |
| PROB-03, D185          | STORY-PROB-03-1                   |       |
| PROB-04                | STORY-PROB-04-1                   |       |
| PROB-05, PIPE-06, D181 | STORY-PROB-05-1                   |       |
| PROB-06                | STORY-PROB-06-1                   |       |
| PROB-07, UI-01/02/05   | STORY-PROB-07-1, 06-1             |       |
| PROB-08                | §2.3, STORY-PROB-03-1, 09-1       |       |
| PROB-09                | STORY-PROB-09-1, 04-1             |       |
| VAC-02, PIPE-10, D182  | STORY-VAC-02-1                    |       |
| ROLE-06, D189          | STORY-ROLE-06-3                   |       |
| HIST-01..03            | STORY-HIST-02-3                   |       |

## 8. Status

- **Ready for design:** S1, S2, S4, S5, S7.
- **Blocked by questions:** S3 (Q-266), S6 and S12 (Q-267), S11 (Q-269), S14 (Q-268), S15 (Q-264, Q-265). Calendar: Q-270.
- **Texts:** §5 is not approved; S8–S10 and S13 wait for it.
