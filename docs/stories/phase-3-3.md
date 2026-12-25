# Phase 3.3 — Team Lead priority routing and «Повернути в роботу» · User stories

> **Status: D215–D223 and D224 are taken by recommendation 2026-12-25, to show to the owner.** Design: ADR-026. Screens: `docs/ux/phase-3-3-routing.md`.
> Sources: PRD §7 ROUTE-01..11, §15 «Pipeline»; D5, D6, D47, D53, D94, D127, D157, D180, D182, D188, D194, D196, D209, D215–D224; ADR-024 §9; ADR-026; `docs/pipeline-state-machine.md` T01–T03, T07, T10, T29, §5.
> Texts: §5.

## 1. Scope

| In 3.3                                                                    | Source of the assignment                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------ |
| Routing engine: priorities, ties, skips                                   | ROUTE-01/07/10, D5, D47                                |
| Automatic hand-over after a Team Lead decline or «Не пройдено»            | ROUTE-03/04/05/06, ADR-024 §9                          |
| Suggestion for a direct application; manual pick when auto-routing is off | ROUTE-08/09, D215                                      |
| «Подати на посаду» (T02)                                                  | ROUTE-02, D180                                         |
| «Повернути в роботу» (T03)                                                | ROUTE-11, D188                                         |
| Per-vacancy Team Lead priority                                            | ROUTE-01, D94, D127 (deferred from Phase 2 to routing) |
| Per-vertical switch «Автоматичний розподіл»                               | ROUTE-09, D188                                         |
| Owner's read access to the next vacancy; visibility of the chain          | D53, D157, D188                                        |

| Not in 3.3                                           | Goes to       |
| ---------------------------------------------------- | ------------- |
| Polygraph; offer; probation (PROB-05 is not touched) | 3.4; 3.5; 3.6 |
| Archive screens; bell                                | Phase 5       |
| Routing statistics; bonuses (no money in 3.3)        | Phase 4       |

**Code state** (ADR-026 §12): R0 done in PR 123. The ranking engine and the automatic hand-over are in the code. D53 read access was built earlier, so R5 is not needed.

**Common rules**

- No letter or ready message to the candidate (D209): routing sends nothing.
- No staff emails (D209). The next Team Lead learns through the existing 3.1 decision task. Events keep addressees for the Phase 5 bell.
- Actors: Admin (all verticals), Head Recruiter (own vertical), Recruiter (own applications). Team Lead, HR, Head HR, Finance never route; out of scope → 404.
- One transaction per action. At the hand-over only the target vacancy's counter moves; the source counter already moved at the rejection. Kyiv days.

## 2. Ranking (all stories)

1. Group = vacancies of the same position and vertical.
2. Order: vacancy override, else Team Lead priority in the vertical (0 = first); no priority = after all, marked «Пріоритет не задано»; ties → earliest created.
3. Skipped: deleted; not `OPEN`; no active Team Lead; full (hires ≥ headcount; accepted offers count from 3.5, D182); the source vacancy of a hand-over (`SOURCE_VACANCY`); Team Lead rejected this candidate less than 180 full days ago (per person, all his vacancies in the group).

Example. Василь П0, Тарас П1. Василь rejects on 11.01.2027 → his vacancies are skipped through 09.07.2027 and available from 10.07.2027. A rejection at 23:30 UTC on 11.01.2027 counts as 12.01 (Kyiv). Priorities are read when the hand-over runs, a few seconds after the rejection (after the undo time, at the latest at the next job run; D223). Applications in work do not move when priorities change.

## 3. Stories

### STORY-ROUTE-10-1: One ranking for every routing path

As a **Recruiter** in my vertical, I want every routing path to choose the same way, so that the result is predictable.

- Given V-1 (Василь, П0) and V-2 (Тарас, П1), Then V-1 is first.
- Given equal priority, Then the older vacancy is first.
- Given a Team Lead without priority and one with П5, Then П5 is first.
- Given V-1 `ON_HOLD`, `FILLED` or `CANCELLED`, Then V-2 is chosen.
- Given an override 0 on V-2 and Василь П1, Then V-2 is first.
- Given nothing eligible, Then the result is «none».
- (negative) Nobody can reorder the result from a screen or request; a chosen vacancy outside the eligible list is refused on manual pick.

### STORY-ROUTE-01-1: Priority for one vacancy

As an **Admin**, I want to set the Team Lead priority on one vacancy, so that it can jump the queue.

- Given an `OPEN` or `ON_HOLD` vacancy with a Team Lead, When I set 0–99 in «Пріоритет тімліда для цієї вакансії», Then ranking uses it; empty = use the Team Lead priority. There is no reason field.
- Given the Team Lead is removed or replaced, Then the override is cleared (D218).
- Given the vacancy is closed, Then «Вакансію закрито. Пріоритет не можна змінити.»
- (negative) Head Recruiter, Recruiter, Team Lead, HR, Head HR, Finance → no control, request refused; Admin without 2FA → `MFA_REQUIRED`; `DRAFT`, `FILLED`, `CANCELLED` or no Team Lead → refused; value 100 or −1 → field error.

**Data:** vacancy, value or empty, `expectedVersion`. **Events:** `vacancy.priority_override_changed` from → to; history shows «загальний» for an empty value; audit «Змінено пріоритет тімліда для вакансії». **Notifications:** none. **Statistics:** none. **Edge:** two Admins → version conflict; a vacancy clone does not copy the override; urgency «Термінова» never changes the order (D94).

### STORY-ROUTE-09-1: Turn auto-routing off for a vertical

As an **Admin**, I want to switch «Автоматичний розподіл» per vertical, so that recruiters pick the next Team Lead themselves.

- Given the default, Then the switch is on.
- Given it is off, When a Team Lead declines, Then no successor is created and the owner gets the manual pick (STORY-ROUTE-08-1).
- Given it is changed, Then it applies to later hand-overs only, including ones still inside the 5 seconds.
- (negative) Any non-Admin → 404 or no control; Admin without 2FA → `MFA_REQUIRED`.

**Events:** `vertical.auto_routing_changed`; audit «Змінено автоматичний розподіл».

### STORY-ROUTE-02-1: Submit a candidate to a position

As a **Recruiter** in Гемблінг, I want «Подати на посаду» on a candidate (card and talent pool), so that the system picks the Team Lead by priority.

- Given Василь П0 and Тарас П1 need «Медіабаєр — Facebook», When I choose the position, Then the dialog shows «Буде обрано: {вакансія} · тімлід: {імʼя}» before I confirm, and the application starts at `NEW` with source «position».
- Given the chosen vacancy is not assigned to me, Then I get read access to it as the application owner (D53).
- Given priorities changed between preview and confirm, Then «Порядок тімлідів змінився. Перевірте вибір і підтвердьте ще раз.»
- Given nothing eligible, Then «Немає відкритої вакансії з тімлідом на цю посаду.», nothing created.
- Given a warning of D216 applies, Then I confirm it before the application is created.
- (negative) Active application in the group → `ACTIVE_APPLICATION_IN_GROUP`; candidate of another vertical → refused; Team Lead, HR, Head HR, Finance → no action, 404; a recruiter who cannot read the candidate → 404.

**Data:** candidate, position, expected vacancy, owner (rules as T01), acknowledged warnings. **Events:** `application.created`. **Edge:** two recruiters at once → one application; deleted candidate or inactive position → refused; double click → one.

### STORY-ROUTE-03-1: Automatic hand-over to the next Team Lead

As a **Recruiter**, I want a declined candidate to go to the next Team Lead, so that I do not repeat the screening.

- Given a position-submitted or routed application and auto-routing on, When Василь presses «Відхилити» or the result is «Не пройдено» and 5 seconds pass without «Скасувати», Then the old application stays «Відмова · передано наступному тімліду» and a new one appears on Тарас's vacancy at «Передано тімліду», with the same owner and sourcer and the screening data copied, without a second screening.
- Then Тарас has the decision task; reminders count +2 / +4 working days from the hand-over day.
- Given the rejection was recorded on behalf of the Team Lead, Then routing works the same.
- Given «Не пройдено» with «Невідповідність зарплатних очікувань», Then it routes too (D220).
- Given «Скасувати» within 5 seconds, Then no successor exists.
- Given a successor exists, When undo is tried, Then «Кандидата вже передано наступному тімліду. Скасувати відмову не можна.»
- Given the candidate got another active application in the group inside the 5 seconds, Then no successor is created.
- Given the owner can no longer own it (deactivated or lost the role), Then no successor; the Head Recruiter gets the manual pick and chooses the new owner (D219).
- (negative) A recruiter's own «Відмовити», withdraw, and any rejection at polygraph, offer or probation never route (ROUTE-05).

**Events:** `application.handed_over` (old); `application.created`, `application.routed` with the two Team Lead ids, recipients = owner and next Team Lead, without the actor (new); `application.screening_carried` (new). No vacancy or application id of the other side in a payload. **Notifications:** none sent in 3.3. **Statistics:** only the target stage counter moves; the chain is kept for Phase 4. **Edge:** the hand-over runs once even if the screen and the job fire together; a vacancy change during it waits or is retried; deleted candidate → nothing.

### STORY-ROUTE-03-2: What each role sees after a hand-over

As the **next Team Lead**, I want to know that the candidate was passed on, so that I understand the context without seeing another Lead's opinion.

- Given the new application, Then Тарас sees «Передано далі: Василь → Тарас», never the reason, comment or feedback.
- Given Василь, Then he sees his closed application with his own reason, not the new one.
- Given the owner, Then he reads the new vacancy (not edit) while he owns the application.
- (negative) The sourcer who is not the owner gets no access to the vacancy (D157); ownership moved away → access ends; no API response to the next Team Lead contains the earlier reason.

### STORY-ROUTE-04-1: Nobody next

- Given no eligible vacancy, When the hand-over runs, Then the application stays «Відмова» with the last reason (rejected archive), no successor, no suggestion, and «Скасувати відмову» stays for 7 days.
- Given a vacancy opens later, Then nothing moves by itself; «Повернути в роботу» is the way.
- (negative) No automatic second attempt by the job.

### STORY-ROUTE-08-1: Suggestion or manual pick of the next Team Lead

As a **Recruiter** (owner), I want the system to offer, not force, the next Team Lead for a candidate I submitted directly or in a vertical without auto-routing.

- Given a direct application was declined, Then after the hand-over the card shows «Запропонувати наступному тімліду: {імʼя} · {вакансія}» with «Передати» (D215). The suggested vacancy is the first item of the routing options with `skip === null`.
- Given auto-routing is off, Then «Оберіть наступного тімліда» with the eligible vacancies sorted by priority.
- Given the owner was unavailable (`PICK_HEAD`), Then the Head Recruiter or Admin picks the vacancy; the owner has no control. A new owner is asked for only when there is no eligible default owner (the previous owner, the sourcer or the candidate owner).
- When I confirm, Then the successor is created as in ROUTE-03-1 and undo of the rejection is closed.
- Given the group became occupied or the candidate is deleted, Then the offer disappears. It has no time limit (D217).
- Given the list is empty when opened, Then «Немає відкритої вакансії з тімлідом на цю посаду.»
- Given the offer was used or gone meanwhile, Then «Пропозиція вже неактуальна. Оновіть сторінку.» or «Кандидата вже передано.»
- Given the chosen vacancy stopped being eligible, Then «Цю вакансію вже не можна обрати. Оновіть сторінку.»
- (negative) Another recruiter, sourcer who is not owner, Team Lead, HR, Head HR, Finance → no control, 404; a skipped vacancy sent in a request → refused; second confirm → one successor.

**Task:** «Оберіть наступного тімліда» for the owner; for Head Recruiter and Admin when the owner is unavailable. **Events:** as ROUTE-03-1, mode manual; audit «Передано наступному тімліду».

### STORY-ROUTE-11-1: «Повернути в роботу»

As a **Head Recruiter** (any owner in my vertical) or **Recruiter** (own), I want to return a closed candidate, so that history is kept.

- Given a `REJECTED`, `WITHDRAWN` or `PROBATION_FAILED` application, When I choose «Повернути в роботу» and a vacancy or a position, Then a new application starts at `NEW`, linked to the old one, with «Буде створено нову кандидатуру; попередня історія збережеться.»; the old one is unchanged.
- Given a position, Then ranking with all skips applies.
- Given I pick the vacancy of a Team Lead who rejected less than 180 days ago, Then «Цей тімлід відхилив кандидата {дата}.» and I may confirm.
- Given the candidate is active in another group, Then «Кандидат уже в роботі на іншу посаду.», allowed.
- (negative) Active application in the same group → refused; vacancy not `OPEN` → refused; active application → no button; deleted candidate → no button; Team Lead, HR, Head HR, Finance → 404; another recruiter's application → 404.

**Data:** old application, vacancy or position, owner (rules as T01), acknowledged warnings. **Events:** `application.reactivated` on both; audit «Повернено в роботу». **Edge:** two users at once → one succeeds; a closed application from a deleted vacancy can be returned to another vacancy. After `PROBATION_FAILED` this is a new hire cycle; the old probation dates never change.

### STORY-ROUTE-06-1: Warnings and the group panel

As a **Head Recruiter**, I want to see the order of a group, so that I know who is next.

- Given a vacancy, Then «Група розподілу» lists the group's open vacancies in ranking order with Team Lead, «П0» badge and a skip reason that does not depend on a candidate.
- Given «Додати до вакансії» for a candidate whose chosen Team Lead rejected them within 180 days, or who is active in another group, Then the same warnings as ROUTE-11-1 (D216).
- (negative) Team Lead, HR, Head HR, Finance do not see the panel (D188); a recruiter sees of a vacancy not assigned to them only number, title and Team Lead name; one active application per group is enforced on every path (ROUTE-06).

## 4. Slices (ADR-026 §12)

| ID       | Content                                                     | Story            | State in the code |
| -------- | ----------------------------------------------------------- | ---------------- | ----------------- |
| R0       | Card history lazy, bundle headroom                          | —                | done, PR 123      |
| R1       | Pure ranking engine and tests                               | ROUTE-10-1       | present           |
| R2a, R2b | Migration, repositories; contract, permission, error codes  | all              | present           |
| R3       | Override API, dialog, clear on Team Lead change             | ROUTE-01-1       |                   |
| R4       | Vertical switch API and UI                                  | ROUTE-09-1       |                   |
| R5       | Not needed: D53 is built; R6 adds one routed-successor test | ROUTE-03-2       | —                 |
| R6       | Hand-over routing, locks, screening copy                    | ROUTE-03-1, 04-1 | present           |
| R7       | Card chain, next-Lead visibility tests                      | ROUTE-03-2       |                   |
| R8       | Routing options and pick API                                | ROUTE-08-1       |                   |
| R9       | Offer block, pick dialog, task                              | ROUTE-08-1       |                   |
| R10      | Preview and submit-to-position API, warnings on add         | ROUTE-02-1, 06-1 |                   |
| R11      | «Подати на посаду» UI, warning confirm on add               | ROUTE-02-1, 06-1 |                   |
| R12      | Reactivate API                                              | ROUTE-11-1       |                   |
| R13      | Reactivate UI                                               | ROUTE-11-1       |                   |
| R14      | Group panel                                                 | ROUTE-06-1       |                   |
| R15      | Seed story, E2E, Newman, screenshots, PROGRESS              | all              |                   |

## 5. Texts

| Source             | Texts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing           | «Група розподілу», «Автоматичний розподіл», «Передано далі», «Відмова · передано наступному тімліду», «Повернути в роботу», «Буде створено нову кандидатуру; попередня історія збережеться.», «Пріоритет тімліда для цієї вакансії», «П0», «Пріоритет не задано», «Кандидата вже передано наступному тімліду. Скасувати відмову не можна.», «Відхилити», «Не пройдено», «Скасувати»                                                                                                                                                                                 |
| D221 (taken 25.12) | «Подати на посаду» · «Буде обрано: {вакансія} · тімлід: {імʼя}» · «Немає відкритої вакансії з тімлідом на цю посаду.» · «Порядок тімлідів змінився. Перевірте вибір і підтвердьте ще раз.» · «Передано далі: {від кого} → {кому}» · «Запропонувати наступному тімліду: {імʼя} · {вакансія}», «Передати» · «Оберіть наступного тімліда» · «Цей тімлід відхилив кандидата {дата}.» · «Кандидат уже в роботі на іншу посаду.» · «Кандидата вже передано.»                                                                                                              |
| D224 (taken 25.12) | «Цю вакансію вже не можна обрати. Оновіть сторінку.» · «Пропозиція вже неактуальна. Оновіть сторінку.» · «Вакансію закрито.» · «0 — найвищий. Порожнє поле — діє загальний пріоритет тімліда.» · «Задано для цієї вакансії» · «Загальний пріоритет тімліда у вертикалі» · «Вакансію закрито. Пріоритет не можна змінити.» · «загальний» · «Автоматичний розподіл у цій вертикалі вимкнено. Наступного тімліда обирає рекрутер.» · «Змінено автоматичний розподіл» · «Змінено пріоритет тімліда для вакансії» · «Передано наступному тімліду» · «Повернено в роботу» |

## 6. Decisions (taken by recommendation 2026-12-25, to show to the owner)

| ID   | Decision                                                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------- |
| D215 | A directly added application gets only a suggestion; position-submitted and routed ones route by themselves |
| D216 | The 180-day and «other position» warnings also show on «Додати до вакансії»                                 |
| D217 | The suggestion or manual pick has no time limit                                                             |
| D218 | The vacancy override is cleared when the Team Lead changes                                                  |
| D219 | Unavailable owner: no successor, the Head Recruiter gets the manual pick                                    |
| D220 | A salary mismatch after the interview routes                                                                |
| D221 | New texts                                                                                                   |
| D222 | Tasks «Почніть скринінг» and «Передайте тімліду» only while the vacancy is `OPEN`                           |
| D223 | Priorities are read when the hand-over runs                                                                 |

Nothing in 3.3 needs a paid service, real data deletion, a stack change or the Telegram bot.

## 7. Traceability

| PRD ID       | Stories                      | Tests      |
| ------------ | ---------------------------- | ---------- |
| ROUTE-01     | ROUTE-10-1, 01-1             | pending QA |
| ROUTE-02     | ROUTE-02-1                   | pending QA |
| ROUTE-03, 05 | ROUTE-03-1, 03-2             | pending QA |
| ROUTE-04     | ROUTE-04-1                   | pending QA |
| ROUTE-06     | ROUTE-02-1, 03-1, 06-1, 11-1 | pending QA |
| ROUTE-07, 10 | ROUTE-10-1                   | pending QA |
| ROUTE-08     | ROUTE-08-1                   | pending QA |
| ROUTE-09     | ROUTE-09-1, 08-1             | pending QA |
| ROUTE-11     | ROUTE-11-1                   | pending QA |
