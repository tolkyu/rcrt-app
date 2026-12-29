# Phase 4.1 — Bonuses («Бонуси») · User stories

> Draft. Waits for the answers of §14 and the approval of the texts of §13.
> Sources: PRD §9 (BONUS-01, 02, 04, 06, 07, 10, 11, 13–21), D301–D312, §2.3, STAT-06..09, PROB-03/05/09, D35, D105–D107, D268, D282, D283, D295, D296.
> Code: `server/domain/probation/{plan,period}.ts`, `server/domain/pipeline/`, `server/services/{application-*,probation-*,vacancy-delete,candidate-flag,candidate-transfer}.ts`, `server/db/schema.ts`.
> Older bonus texts (wireframes, `pipeline-state-machine.md` §10, `authz-matrix.md` §2.4) are superseded where they differ.
> «(Q-n)» marks behaviour that follows the recommendation of §14 and is not yet decided.

## 1. Slices, in build order

| Slice | Content                                                            | Stories                |
| ----- | ------------------------------------------------------------------ | ---------------------- |
| 4.1a  | «Бонуси»: amount and scheme per position                           | BONUS-01-1             |
| 4.1b  | Amount per vacancy: own, none, as position; 2-month limit; history | BONUS-16-1             |
| 4.1c  | Head Recruiter request, Admin approves or declines                 | BONUS-17-1             |
| 4.1d  | Amount fixed on the application; pure bonus rules                  | BONUS-02-1             |
| 4.1e  | Parts follow the pipeline: appear, earn on pass, cancel, restore   | BONUS-07-1             |
| 4.1f  | Daily job; owner on the earned day; launch fill                    | BONUS-15-1, BONUS-21-1 |
| 4.1g  | «Статистика» → «Бонуси» list; vacancy and candidate cards          | BONUS-14-1             |
| 4.1h  | Mark paid and undo                                                 | BONUS-13-1             |
| 4.1i  | CSV export                                                         | BONUS-13-2             |

Out of scope: other statistics tabs, sent notifications (Phase 5), «Outstaffed» (D309), approval, dispute, split, adjustment, clawback.

## 2. Shared rules

### 2.1 Who may do what (D302, D308, D309)

| Action                       | Admin | Head Recruiter (own vertical) | Recruiter          | Finance      | Team Lead, HR, Head HR |
| ---------------------------- | ----- | ----------------------------- | ------------------ | ------------ | ---------------------- |
| Menu «Бонуси» (amounts)      | edit  | read, request                 | —                  | —            | —                      |
| Approve or decline a request | yes   | —                             | —                  | —            | —                      |
| See a vacancy amount         | all   | yes                           | assigned vacancies | — (no cards) | —                      |
| See parts                    | all   | vertical                      | own                | all          | —                      |
| Mark paid, undo              | yes   | —                             | —                  | yes          | —                      |
| CSV                          | all   | vertical                      | own                | all          | —                      |

- Admin and Finance actions need the second factor.
- An object outside the scope → 404. A visible object with a forbidden action → 403; a user without any grant for the route gets the answer of `requirePermission` (404).
- A role without access gets no amount anywhere: card, list, history, timeline, API answer, live update.
- Several roles give the union (Admin and Finance are single roles, D105, D107).

### 2.2 Amounts and parts

| Rule           | Content                                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amount         | Whole USD from 1. Stored in minor units. No other currency                                                                                            |
| Scheme         | «30/70» or «100%». Nothing preselected                                                                                                                |
| Parts          | Shown with cents when not whole: 1001 USD 30/70 → 300.30 and 700.70; the sum is always the amount                                                     |
| Part 1 (30/70) | Earned on day 31 = start + 30 days (30 full days worked)                                                                                              |
| Last part      | Earned when probation is passed (70% or 100%)                                                                                                         |
| Day numbers    | Start 02.11.2026: day 20 = 21.11, day 30 = 01.12, day 31 = 02.12, day 40 = 11.12, day 45 = 16.12, end of 90 days = 30.01.2027. All dates Europe/Kyiv  |
| Recipient      | Owner of the application on the earned day. Admin never (D51): that part becomes «Скасовано»                                                          |
| Final          | «Зароблено» and «Виплачено» are not taken back (D307). The only exceptions are the corrections of BONUS-13-1 (paid mark) and Q-287 (wrong «Пройдено») |
| Events         | Stored with addressees (the recipient). Nothing is sent before Phase 5                                                                                |

## 3. Slice 4.1a

### STORY-BONUS-01-1: Amount and scheme of a position

PRD: BONUS-01, BONUS-18, D301–D303.

As an **Admin**, I want to set the bonus of a position in Гемблінг, so that new candidates carry it.

- Given the position «Медіабаєр — Facebook» without a bonus, When I save 1000 and «30/70», Then the list shows «1 000 USD · 30/70».
- Given no scheme is chosen, When I save, Then the field error «Оберіть схему» shows and nothing is saved.
- Given amount 0, −5, 10.5, text or empty, Then «Вкажіть цілу суму від 1 до 1 000 000 USD».
- Given a saved bonus, When I change it to 2000, Then applications already added keep 1000; new ones get 2000. No time limit for positions.
- Given «Прибрати бонус», Then a reason is required; new applications get no bonus; existing ones keep theirs.
- (denied) Head Recruiter direct save → 403; position of another vertical → 404. Recruiter, Team Lead, HR, Head HR, Finance: no menu item; page and API → 404.

**Data:** position, amount, scheme, reason (every change). **Events:** `position.bonus_changed` (old, new, reason, author), audit. **Statistics:** none.
**Edges:** two Admins save at once → the second gets «Дані вже змінилися». A new position has no bonus. The list groups by vertical, search by name, cursor pages.

## 4. Slice 4.1b

### STORY-BONUS-16-1: Amount of one vacancy

PRD: BONUS-16, D16, D302.

As an **Admin**, I want one vacancy to have a higher, lower or no bonus, so that an urgent or special vacancy is paid as agreed.

- Given the position has 1000 USD, When I set 1500 on V-0007 with a reason, Then V-0007 shows 1500 USD and «Сума вакансії»; other vacancies show 1000.
- Given «Без бонусу», Then new applications of V-0007 get no bonus, although the position has one.
- Given «Як у посади», Then V-0007 follows the position again (Q-291).
- Given an approved change on 29.12.2026, When anyone tries again before 28.02.2027, Then 409 «Наступна зміна можлива з 28.02.2027». From 28.02.2027 it is allowed (2 calendar months; a missing day becomes the last day of the month).
- The confirm dialog shows the next possible date before saving.
- Given the position has no scheme, Then a vacancy amount is off: «Спочатку задайте схему для позиції» (Q-292).
- Given an empty reason, Then the field error and no change.
- (denied) Head Recruiter direct change → 403; Крипто vacancy → 404. Recruiter → 403. Team Lead of the vacancy, HR, Head HR see no bonus block and no bonus row in the vacancy history.

**Data:** vacancy, choice, amount, reason. **Events:** `vacancy.bonus_changed` in the vacancy history, audit. **Statistics:** none.
**Edges:** `ON_HOLD` and `OPEN` allow a change; `DRAFT`, `FILLED`, `CANCELLED` and deleted vacancies do not. A clone does not copy the vacancy amount. A change of the position of the vacancy keeps the own amount; applications already added keep theirs. Two changes at once → one wins.

## 5. Slice 4.1c

### STORY-BONUS-17-1: Request and decision

PRD: BONUS-17, D302.

As a **Head Recruiter in Гемблінг**, I want to propose an amount for a position or a vacancy, so that the Admin can approve it.

- Given a position or vacancy of my vertical, When I send the amount (or «Без бонусу», «Як у посади» for a vacancy) with a reason, Then the request is «Очікує рішення Адміністратора» and the current amount still applies.
- Given an `OPEN` request, Then a second one for the same object is refused; I can withdraw mine (Q-294).
- Given the 2-month limit of the vacancy has not passed, Then the request is refused at sending.
- Given I am Admin and press «Затвердити», Then the amount changes from that moment. If the position has no scheme, I must pick it first. I cannot edit the amount in a request: I decline it or change the amount directly.
- Given «Відхилити», Then a comment is required and nothing changes.
- Given a candidate was added between request and approval, Then the candidate keeps the old amount.
- Given an Admin direct change while a request is open, Then the request closes as «Неактуальний».
- The Admin sees open requests at the top of «Бонуси» and as a row in «Мої задачі»; the author sees the result in «Бонуси».
- (denied) Request for Крипто → 404. Recruiter, Team Lead, HR, Head HR, Finance → 403 or 404. Head Recruiter cannot approve, also his own → 403. Head Recruiter cannot choose the scheme.

**Data:** target, amount, reason, author, decision, decider, comment. **Events:** `bonus.change_requested`, `.approved`, `.declined`, `.withdrawn`; audit; vacancy history for a vacancy.
**Edges:** approve against withdraw → one wins, the other sees «Запит уже опрацьовано». The author is deactivated → the request stays and can be decided. The vacancy closes or is deleted → the request closes as «Неактуальний».

## 6. Slice 4.1d

### STORY-BONUS-02-1: The amount is fixed when the candidate is added

PRD: BONUS-02, BONUS-04, D304.

As a **Recruiter**, I want my candidate to keep the amount of the day of adding, so that a later change does not surprise me.

- Given V-0007 has 1000 USD 30/70, When I add Олену on 01.10.2026, Then her application keeps 1000 and 30/70.
- Given the Admin sets 2000 on 15.10.2026, When Ivan is added on 16.10.2026, Then Ivan has 2000 and Олена 1000.
- Given no bonus at adding, Then the application never gets one by a later setting (except BONUS-21-1).
- All ways of creating an application fix the amount of that day and target: add to vacancy, submit to a position, clone suggestion, routing to the next Team Lead, reactivation from the archive.
- Given an application moved to another vacancy (vacancy deletion with move), Then it takes the current amount and scheme of the target; a target without a bonus removes it.
- Given the amount was removed while candidates are in work, Then they keep theirs and are paid as fixed.
- (denied) No request can set or change the fixed amount or scheme by hand, also not the Admin. Roles of §2.1 without access get no bonus fields when they add or read the application.

**Data:** application, amount, scheme, date. **Events:** part of `application.created` / `.vacancy_changed`; no extra history row. **Statistics:** none.
**Edges:** adding at the same moment as a change → the value committed first applies. The owner or recruiter who adds is irrelevant for the amount. A new application after rejection has its own amount; the old one does not count.

## 7. Slice 4.1e

### STORY-BONUS-07-1: Parts follow the process

PRD: BONUS-02, BONUS-06, BONUS-07, BONUS-10, BONUS-11, D303, D307.

As a **Recruiter**, I want the parts to follow the real process, so that the list shows only what can still be paid.

Example application: 1000 USD 30/70, start 02.11.2026, 90 days.

| #   | Given                                                      | When                                                                 | Then                                                                                   |
| --- | ---------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | stage before «Офер», or offer sent                         | —                                                                    | no parts                                                                               |
| 2   | offer accepted, planned start 02.11                        | acceptance saved                                                     | «Очікується» 300 (expected 02.12.2026) and 700 (expected 30.01.2027)                   |
| 3   | parts of row 2                                             | first day confirmed with another date                                | expected dates follow the real start                                                   |
| 4   | accepted offer                                             | move back to «Поліграф», or a new offer version replaces it (D268)   | parts leave the list; a new acceptance brings them back with the same amount (Q-290)   |
| 5   | accepted offer                                             | rejection, self-withdrawal, no-show, vacancy deletion with rejection | both «Скасовано»                                                                       |
| 6   | fail or leaving on day 20 (21.11)                          | saved                                                                | both «Скасовано»                                                                       |
| 7   | fail or leaving on day 45 (16.12)                          | saved                                                                | 300 stays «Зароблено» (02.12), 700 «Скасовано»                                         |
| 8   | fail on day 30 (01.12)                                     | saved                                                                | both «Скасовано»                                                                       |
| 9   | fail on day 31 (02.12), job not yet run                    | saved                                                                | 300 «Зароблено», 700 «Скасовано» (one operation)                                       |
| 10  | pass on day 31 (early, TL)                                 | saved                                                                | 300 and 700 «Зароблено» on 02.12                                                       |
| 11  | pass before day 31 by Head HR or Admin (day 20)            | saved                                                                | both stay «Очікується», expected 02.12; earned that day (Q-286)                        |
| 12  | probation of 30 days, end 01.12                            | pass confirmed from 02.12                                            | both earned on the confirm day. Without confirmation 300 is earned on 02.12, 700 waits |
| 13  | rejection undone (5 s or 7 days)                           | undo saved                                                           | cancelled parts return to «Очікується»; a date already reached is earned at once       |
| 14  | fail undone by Admin (D283)                                | undo saved                                                           | cancelled parts return; earned parts do not change                                     |
| 15  | pass undone by Admin (D283)                                | undo saved                                                           | not paid parts earned by the pass return to «Очікується»; paid stay (Q-287)            |
| 16  | start corrected earlier (D282, D295), for example to 26.10 | saved                                                                | expected dates move earlier; if day 31 is reached, 300 is earned that day              |
| 17  | scheme 100%, 1000 USD                                      | the same cases                                                       | one part of 1000, earned only by the pass                                              |

- Former employee (BONUS-11, Q-289): left on 02.11.2025 or later and added to the vacancy before 02.11.2026 → no parts. Added on 02.11.2026 or later → parts. The mark without a date blocks. The mark set later cancels not earned parts; cleared by Admin, they return.
- Application with owner A, «Випробування пройдено», the person leaves later: nothing changes.
- A Head Recruiter owner gets parts as a recruiter does.
- (denied) No user can create, edit, earn or cancel a part by hand. A role that may close probation (Team Lead, Head HR) gets no amount in the answer of that action.

**Own candidate (D326):**

- Given I hold the Head HR or Team Lead role and also own the application, When I mark «Пройдено» (early or after the end date), Then 403, nothing changes, no part is earned and the button is disabled with the text of §13 row 41.
- Given the same application, When another user with the right or an Admin marks «Пройдено», Then it is saved and the parts follow rows 10 to 12.
- Given the application was reassigned away from me before the click, Then I may mark it, if my role allows. The owner at the moment of saving counts.
- «Не пройдено» of an own candidate is not restricted by this rule.

**Earlier probation in the app (BONUS-11, D327):**

- Given a probation of Олена in the app ended (passed or failed) on 02.11.2025 or later, When Олена is added to a vacancy before 02.11.2026, Then no parts, without any manual mark.
- Given the same end date 02.11.2025, When Олена is added on 02.11.2026 or later, Then parts appear.
- Given no earlier probation but the manual mark, Then the rules of the mark apply as before.
- The date is the end date of the probation (`actual_end_date`). A probation that is still active or was reopened has not ended. A candidate who did not come has no probation and does not count.
- (denied) Nobody can switch the automatic rule off for one person, also not by clearing the manual mark.

**Data:** application, part, share, amount, state, expected date, earned date, recipient. **Events:** `bonus.parts_created`, `bonus.earned`, `bonus.cancelled`, `bonus.restored`, in the same operation as the process action. **Statistics:** STAT-06 totals.
**Edges:**

- The app takes the day of saving a fail as the day of leaving. A fail saved late, after day 31, leaves 300 earned (D307).
- `ON_HOLD` or cancelled vacancy does not change parts.
- Retry or double click → no duplicate parts or events.
- Transfer of a candidate to another vertical is possible only without active applications; old parts keep the old vertical.
- Soft delete of a candidate or vacancy: earned and paid parts stay with the name, no card link. Purge (ARCH-04): the name becomes the anonymous stub, amounts stay.
- Probation never extends (PROB-05), so an expected date never moves later after the first day.

## 8. Slice 4.1f

### STORY-BONUS-15-1: Daily job earns part 1

PRD: BONUS-04, BONUS-15, BONUS-19, D305.

As an **Admin**, I want parts earned on time without a click, so that nobody forgets them.

- Given start 02.11.2026 and «Випробування», When the job runs on 02.12.2026, Then 300 is «Зароблено», date 02.12.2026, for the current owner. A run on 01.12 does nothing.
- Given a second run the same day, Then nothing changes.
- Given the job did not run on 02.12 and runs on 05.12, Then the earned date is still 02.12.
- Given the Head Recruiter reassigns on day 40 (11.12) from A to B, Then 300 stays with A and 700 goes to B.
- Given a reassignment after day 31 but before the job ran, Then the reassignment first settles the due part for A.
- Given the owner is deactivated or lost the recruiter role and nobody reassigned, Then the part is still earned for that owner (Q-288).
- Given the owner is an Admin on the earned day, Then the part is «Скасовано».
- (denied) The job route without the cron secret → 401. No user role can start it. Head Recruiter cannot reassign to himself (D35); Recruiter cannot reassign (BONUS-19).

**Data:** due parts, job run record. **Events:** `bonus.earned`. **Statistics:** STAT-06.
**Edges:** the job and a fail at the same moment → one result per §7 rows 8, 9. A failed run repeats safely. The day changes at 00:00 Europe/Kyiv, also on clock-change days.

### STORY-BONUS-21-1: Fill at launch (once)

PRD: BONUS-21, D304. Behaviour of the trigger: Q-285.

As an **Admin**, I want current candidates to get bonuses once after I enter the amounts, so that the start is fair.

- Given amounts are set, When I press «Додати бонуси чинним кандидатам» and confirm the shown count, Then each application in work or on probation without a fixed bonus gets the amount and scheme of its position.
- Finished applications (rejected, withdrawn, failed, passed) do not change.
- Given an accepted offer, Then parts appear as «Очікується»; given probation past day 31 (for example day 45), Then part 1 is «Зароблено» with today's date for the current owner.
- After success the button disappears for good. A repeated call → 409.
- A position without an amount is skipped and stays without a bonus.
- (denied) Head Recruiter and all other roles → 403 or 404.

**Data:** count of changed applications. **Events:** `bonus.launch_applied`, `bonus.parts_created`, audit.
**Edges:** two clicks at once → one run. A candidate added during the run gets the amount by the normal rule.

## 9. Slice 4.1g

### STORY-BONUS-14-1: See bonuses

PRD: BONUS-14, BONUS-20, STAT-06, STAT-07, STAT-09, UI-04, D28.

As a **Recruiter in Гемблінг**, I want to see my bonuses and their dates, so that I know what will be paid.

- Given my parts, When I open «Статистика» → «Бонуси», Then I see totals «Очікується», «Зароблено», «Виплачено», «Скасовано» and the list: candidate, vacancy, part, amount, state, expected or earned date, payout month, link to the application.
- Default: all «Очікується» and «Зароблено», nearest date first. Filters: state, payout month, position; Head Recruiter, Admin, Finance also recruiter and vertical. Totals follow the filters.
- Head Recruiter sees the vertical grouped per recruiter; Admin and Finance see all.
- Given I earned a part and the application was reassigned, Then the part stays in my list; the link is absent if I cannot open the card.
- The vacancy card shows the current bonus to Admin, Head Recruiter and assigned recruiters. The candidate card shows the fixed bonus and parts of an application to Admin, Head Recruiter and the owner.
- No bonus → no block, no «0», no empty heading.
- Finance: menu «Статистика» and «Профіль» only; a row shows full name and candidate number, vacancy and position as text, no link, no contacts, no salary (D21).
- Empty: «Бонусів поки немає». Loading and error states with «Повторити».
- (denied) Recruiter 2 never sees parts or totals of Recruiter 1, also by a filter or direct call (404). Head Recruiter Крипто sees no Гемблінг row. Team Lead, HR, Head HR: no «Статистика», API → 404, no amount on any card or history.

**Data:** read only. **Events:** none. **Statistics:** this is STAT-06 (lists and totals); charts and periods come with the statistics part.
**Edges:** earned date 02.12 counts in December. A deactivated recruiter stays in the lists with the mark of a deactivated user.
**Perf:** one statement per list, cursor pages, indexed filters, totals in one grouped query; 390 px cards.

## 10. Slice 4.1h

### STORY-BONUS-13-1: Mark paid and undo

PRD: BONUS-13, STAT-08, D308.

As a **Фінансист**, I want to mark many earned parts as paid for a month, so that the records match the payroll.

- Given 3 «Зароблено» parts, When I select them, keep the month «грудень 2026» and confirm, Then all 3 are «Виплачено» with that month, me and the time. The dialog shows count and sum first.
- The default month is the current Kyiv month; another month can be chosen.
- Given one selected part is no longer «Зароблено» (paid by another user), Then nothing is marked and the list reloads: «Список змінився. Ми його оновили.»
- Given a «Виплачено» part, When I press «Скасувати позначку» and give a reason, Then it is «Зароблено» again; both actions stay in its history.
- Given an empty reason, Then refused. «Очікується» and «Скасовано» cannot be selected.
- (denied) Head Recruiter, Recruiter → 403. Team Lead, HR, Head HR → 404. Finance has no other write action.

**Validation:** 1 to 200 parts per action; month `YYYY-MM`, not later than the next month.
**Data:** parts, month, reason, idempotency key. **Events:** `bonus.paid`, `bonus.payment_undone` (addressee: recipient), audit. **Statistics:** STAT-06 earned and paid totals.
**Edges:** double click → one mark. Admin and Finance at once → one wins. Recipient deactivated, candidate deleted or vacancy closed: the part can still be marked. Mark and pass undo at once → the paid mark wins if committed first. Nothing moves money.

## 11. Slice 4.1i

### STORY-BONUS-13-2: CSV export

PRD: BONUS-13, STAT-07, AUD-01, D308.

As a **Фінансист**, I want a file that opens in Excel, so that I can pay from it.

- Given the filtered list, When I press «Експортувати CSV», Then one file holds all rows of the filter (not only the page), in my scope.
- Columns: «Рекрутер», «Кандидат», «Номер кандидата», «Посада», «Вакансія», «Частина», «Сума, USD», «Дата нарахування», «Стан», «Місяць виплати» (Q-293).
- Excel with a Ukrainian locale shows Cyrillic letters and separate columns without an import step. Sum `300,30`; date `02.12.2026`; month `12.2026`.
- A cell that starts with `=`, `+`, `-`, `@` cannot run as a formula.
- No rows → a file with the header only. File name `bonuses-2026-12-29.csv`.
- (denied) Recruiter gets only own rows, Head Recruiter only own vertical, whatever the request says. Team Lead, HR, Head HR → 404.

**Events:** audit `bonus.exported` (actor, filters, row count), no names in logs. **Statistics:** none.
**Edges:** purged candidate → stub name. More than 10 000 rows → refused with a request to narrow the filter.

## 12. Traceability

| PRD ID                    | Story            | Tests (filled by QA) |
| ------------------------- | ---------------- | -------------------- |
| BONUS-01, 18              | BONUS-01-1       |                      |
| BONUS-16                  | BONUS-16-1       |                      |
| BONUS-17                  | BONUS-17-1       |                      |
| BONUS-02                  | BONUS-02-1       |                      |
| BONUS-06, 07, 10, 11      | BONUS-07-1       |                      |
| BONUS-04, 15, 19          | BONUS-15-1       |                      |
| BONUS-21                  | BONUS-21-1       |                      |
| BONUS-14, 20, STAT-06, 07 | BONUS-14-1       |                      |
| BONUS-13, STAT-08         | BONUS-13-1, 13-2 |                      |

## 13. New Ukrainian texts

| #   | Key purpose                                  | Text                                                                                                                                                                                           |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Menu, tab                                    | Бонуси                                                                                                                                                                                         |
| 2   | Menu (statistics section)                    | Статистика                                                                                                                                                                                     |
| 3   | Recruiter tab heading                        | Мої бонуси                                                                                                                                                                                     |
| 4   | Sub-tab of amounts                           | Посади                                                                                                                                                                                         |
| 5   | Field, amount                                | Сума бонусу, USD                                                                                                                                                                               |
| 6   | Field, scheme                                | Схема виплати                                                                                                                                                                                  |
| 7   | Scheme 30/70                                 | 30/70: 30% після 30 днів роботи, 70% після випробування                                                                                                                                        |
| 8   | Scheme 100%                                  | 100% після випробування                                                                                                                                                                        |
| 9   | Row without bonus                            | Без бонусу                                                                                                                                                                                     |
| 10  | Vacancy choice                               | Як у посади                                                                                                                                                                                    |
| 11  | Vacancy mark                                 | Сума вакансії                                                                                                                                                                                  |
| 12  | Card block                                   | Бонус                                                                                                                                                                                          |
| 13  | Buttons                                      | Зберегти суму · Прибрати бонус                                                                                                                                                                 |
| 14  | Field, reason                                | Причина зміни                                                                                                                                                                                  |
| 15  | Hint on save                                 | Нова сума діятиме лише для кандидатів, доданих після зміни.                                                                                                                                    |
| 16  | Limit hint                                   | Наступна зміна можлива з {date}.                                                                                                                                                               |
| 17  | Errors                                       | Вкажіть цілу суму від 1 до 1 000 000 USD · Оберіть схему · Спочатку задайте схему для посади                                                                                                   |
| 18  | Request buttons                              | Запропонувати суму · Затвердити · Відхилити · Відкликати запит                                                                                                                                 |
| 19  | Request states                               | Очікує рішення адміністратора · Затверджено · Відхилено · Відкликано · Неактуальний                                                                                                            |
| 20  | Requests block                               | Запити на зміну бонусу                                                                                                                                                                         |
| 21  | Task row                                     | Розгляньте запит на бонус                                                                                                                                                                      |
| 22  | Errors, request                              | Для цього об’єкта вже є відкритий запит. · Запит уже опрацьовано.                                                                                                                              |
| 23  | Decline field                                | Коментар до рішення                                                                                                                                                                            |
| 24  | Launch button                                | Додати бонуси чинним кандидатам                                                                                                                                                                |
| 25  | Launch confirm                               | Бонус отримають {count} кандидатів у роботі та на випробуванні. Дію можна виконати один раз.                                                                                                   |
| 26  | States                                       | Очікується · Зароблено · Виплачено · Скасовано                                                                                                                                                 |
| 27  | Part label                                   | Частина 30% · Частина 70% · Уся сума 100%                                                                                                                                                      |
| 28  | Columns                                      | Кандидат · Вакансія · Частина · Сума · Стан · Очікувана дата · Дата нарахування · Місяць виплати · Рекрутер · Посада · Номер кандидата                                                         |
| 29  | Filters                                      | Стан · Місяць виплати · Рекрутер · Посада · Вертикаль                                                                                                                                          |
| 30  | Empty state                                  | Бонусів поки немає.                                                                                                                                                                            |
| 31  | Load error                                   | Не вдалося завантажити бонуси.                                                                                                                                                                 |
| 32  | Pay buttons                                  | Позначити виплаченими · Скасувати позначку                                                                                                                                                     |
| 33  | Pay confirm                                  | Позначити {count} на суму {sum} USD як виплачені за {month}?                                                                                                                                   |
| 34  | Undo field                                   | Причина скасування позначки                                                                                                                                                                    |
| 35  | Toasts                                       | Бонус збережено · Запит надіслано · Позначено виплаченими · Позначку скасовано                                                                                                                 |
| 36  | Stale list                                   | Список змінився. Ми його оновили.                                                                                                                                                              |
| 37  | Export                                       | Експортувати CSV                                                                                                                                                                               |
| 38  | Export limit                                 | Забагато рядків. Уточніть фільтри.                                                                                                                                                             |
| 39  | History rows                                 | Змінено бонус посади · Змінено бонус вакансії · Запит на зміну бонусу · Бонус очікується · Бонус зароблено · Бонус скасовано · Бонус відновлено · Бонус виплачено · Позначку виплати скасовано |
| 40  | Audit labels                                 | Бонуси чинним кандидатам додано · Експорт бонусів                                                                                                                                              |
| 41  | Own candidate, pass (D326, not yet approved) | Не можна позначити «Пройдено» власному кандидату. Це робить інша людина або адміністратор.                                                                                                     |

Reused from `uk.json`: «Зберегти», «Скасувати», «Повторити», the stale-data message (on «Бонуси»: «Дані вже змінилися»).

## 14. Питання власнику

> Answered 2026-12-29: all recommendations and the texts of §13 are approved (D313 – D318).

| Q     | Question                                                                                     | Why it matters                                                  | Options                                                                                                                                                                       | Recommendation |
| ----- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Q-285 | At launch no position has an amount yet. When do current candidates get it (BONUS-21)?       | An automatic fill on the release day finds nothing              | a) one-time Admin button after entering amounts; a part 1 that is already due is earned on that day; b) automatically at the first amount of each position                    | a)             |
| Q-286 | Head HR or Admin passes probation before day 31. When is money earned?                       | «Пройдено» earns 70%, but before 30 full days nothing is earned | a) both parts on day 31; b) at once; c) never                                                                                                                                 | a)             |
| Q-287 | Admin undoes a wrong «Пройдено» (D283). What about parts it earned?                          | «Earned is not taken back», but the click was a mistake         | a) not paid parts return to «Очікується», paid stay; b) all stay                                                                                                              | a)             |
| Q-288 | The owner is deactivated or lost the role and nobody reassigned. Is the part earned for him? | A person who left may be owed or not                            | a) yes, he is the owner; reassign before the day to change it; b) «Скасовано»                                                                                                 | a)             |
| Q-289 | Former employee: from which day do the 12 months count, and what if the mark changes later?  | Decides if a bonus exists                                       | a) count to the day of adding to the vacancy; mark without date blocks; a later mark cancels not earned parts, a cleared mark returns them; b) count to the first working day | a)             |
| Q-290 | The accepted offer is cancelled but the person stays in the process. What about the parts?   | The list must hold only people about to start                   | a) they leave the list and return at the next acceptance; b) «Скасовано»                                                                                                      | a)             |
| Q-291 | May a vacancy return to the position amount, and does it count for the 2 months?             | BONUS-16 names only raise, lower, remove                        | a) yes, «Як у посади», every approved change counts, also the first; b) no return                                                                                             | a)             |
| Q-292 | May a vacancy have an amount when its position has none?                                     | The scheme is set only on a position                            | a) only when the position has a scheme; the scheme stays when the position amount is removed; b) Admin picks a scheme per vacancy                                             | a)             |
| Q-293 | BONUS-13 asks for an «application number». The app has none                                  | CSV column and Finance identification                           | a) candidate number plus vacancy number; b) add a new application number                                                                                                      | a)             |
| Q-294 | How many open requests per position or vacancy, and may the author withdraw?                 | Two open requests can contradict                                | a) one, can be withdrawn; b) a new request replaces the old                                                                                                                   | a)             |
| Q-295 | Approve the texts of §13?                                                                    | One approval for all                                            | a) approve; b) change                                                                                                                                                         | a)             |
