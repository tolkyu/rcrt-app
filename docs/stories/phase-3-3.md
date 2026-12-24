# Phase 3.3 — Team Lead priority routing and «Повернути в роботу» · User stories

> **Status: draft for planning. Build not approved.** Decisions D215–D221 (§6) are PROPOSED.
> Sources: PRD §7 ROUTE-01..11, §15 «Pipeline»; D5, D6, D47, D53, D94, D127, D157, D180, D182, D188, D194, D196; ADR-024 §9; `docs/pipeline-state-machine.md` T01–T03, T07, T10, T29, §5; `docs/stories/phase-3-2.md` «Not in 3.2».
> Texts: **[E]** = exists (`uk.json`, glossary or an owner decision), **[N]** = new, needs approval (§5).

## 1. Scope

| In 3.3                                                                    | Source of the assignment                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------ |
| Routing engine: priorities, ties, skips                                   | ROUTE-01/07/10, D5, D47                                |
| Automatic hand-over after a Team Lead decline or «Не пройдено»            | ROUTE-03/04/05/06, ADR-024 §9                          |
| Suggestion for a direct application; manual pick when auto-routing is off | ROUTE-08/09                                            |
| «Подати на посаду» (T02)                                                  | ROUTE-02, D180, ADR-024 table                          |
| «Повернути в роботу» (T03)                                                | ROUTE-11, D188, ADR-024 table                          |
| Per-vacancy Team Lead priority                                            | ROUTE-01, D94, D127 (deferred from Phase 2 to routing) |
| Per-vertical switch «Автоматичний розподіл»                               | ROUTE-09, D188                                         |
| Owner's read access to the next vacancy; visibility of the chain          | D53, D157, D188                                        |

| Not in 3.3                                           | Goes to       |
| ---------------------------------------------------- | ------------- |
| Polygraph; offer; probation (PROB-05 is not touched) | 3.4; 3.5; 3.6 |
| Archive screens; staff notifications and bell        | Phase 5       |
| Routing statistics; bonuses (no money in 3.3)        | Phase 4       |

**Already built (checked in code):** priority screen «Пріоритети тімлідів»; `vertical.auto_routing_enabled` (no UI); 180-day setting; 5-second hand-over step and its job (no routing); routed/reactivated fields; refusal text «Кандидата вже передано наступному тімліду…». **Not built:** override storage and UI, the engine, successor creation, T02, T03, D53 access.

**Common rules**

- No letter or ready message to the candidate (D209): routing sends nothing and D211 covers interviews only.
- No staff letters. Until Phase 5 the next Team Lead learns through the existing 3.1 decision task.
- Actors: Admin (all verticals), Head Recruiter (own vertical), Recruiter (own applications). Team Lead, HR, Head HR, Finance never route; out of scope → 404.
- One transaction per action; both vacancies' stage counters move in it. Kyiv days.

## 2. Ranking (all stories)

1. Group = open vacancies of the same position and vertical.
2. Order: vacancy override, else Team Lead priority in the vertical (0 = first); no priority = after all, marked «Пріоритет не задано» [E]; ties → earliest created.
3. Skipped: not `OPEN`; deleted; no active Team Lead; full (hires ≥ headcount; accepted offers count from 3.5, D182); Team Lead rejected this candidate less than 180 full days ago (per person, all his vacancies in the group).

Example. Василь П0, Тарас П1. Василь rejects on 11.01.2027 → his vacancies are skipped through 09.07.2027 and available from 10.07.2027. A rejection at 23:30 UTC on 11.01.2027 counts as 12.01 (Kyiv). Priorities are read at the moment of the rejection; applications in work do not move when they change.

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

- Given an `OPEN` or `ON_HOLD` vacancy with a Team Lead, When I set 0–99 in «Пріоритет тімліда для цієї вакансії» [E], Then ranking uses it; empty = use the Team Lead priority.
- Given the Team Lead is removed or replaced, Then the override is cleared (D218).
- (negative) Head Recruiter, Recruiter, Team Lead, HR, Finance → no control, request refused; Admin without 2FA → `MFA_REQUIRED`; `DRAFT`, `FILLED`, `CANCELLED` or no Team Lead → refused; value 100 or −1 → field error.

**Data:** vacancy, value, version. **Events:** `vacancy.priority_override_changed` old → new, audit. **Edge:** two Admins → version conflict; urgency «Термінова» never changes the order (D94).

### STORY-ROUTE-09-1: Turn auto-routing off for a vertical

As an **Admin**, I want to switch «Автоматичний розподіл» [E] per vertical, so that recruiters pick the next Team Lead themselves.

- Given the default, Then the switch is on.
- Given it is off, When a Team Lead declines, Then no successor is created and the owner gets the manual pick (STORY-ROUTE-08-1).
- Given it is changed, Then it applies to later hand-overs only, including ones still inside the 5 seconds.
- (negative) Any non-Admin → 404 or no control; Admin without 2FA → `MFA_REQUIRED`.

**Events:** vertical change on history and audit.

### STORY-ROUTE-02-1: Submit a candidate to a position

As a **Recruiter** in Гемблінг, I want «Подати на посаду» [N] on a candidate (card and talent pool), so that the system picks the Team Lead by priority.

- Given Василь П0 and Тарас П1 need «Медіабаєр — Facebook», When I choose the position, Then the dialog shows the chosen vacancy and Team Lead before I confirm, and the application starts at `NEW` with source «position».
- Given the chosen vacancy is not assigned to me, Then I get read access to it as the application owner (D53).
- Given priorities changed between preview and confirm, Then I see the new choice and confirm again.
- Given nothing eligible, Then «Немає відкритої вакансії з тімлідом на цю посаду.» [N], nothing created.
- (negative) Active application in the group → `ACTIVE_APPLICATION_IN_GROUP`; candidate of another vertical → refused; Team Lead, HR, Head HR, Finance → no action, 404; a recruiter who cannot read the candidate → 404.

**Data:** candidate, position, expected vacancy; owner rules as T01. **Events:** `application.created` (by priority). **Edge:** two recruiters at once → one application; deleted candidate or inactive position → refused; double click → one.

### STORY-ROUTE-03-1: Automatic hand-over to the next Team Lead

As a **Recruiter**, I want a declined candidate to go to the next Team Lead, so that I do not repeat the screening.

- Given a position-submitted or routed application and auto-routing on, When Василь presses «Відхилити» [E] or the result is «Не пройдено» [E] and 5 seconds pass without «Скасувати», Then the old application stays «Відмова · передано наступному тімліду» [E] and a new one appears on Тарас's vacancy at «Передано тімліду» [E], with the same owner and sourcer and the summary copied, without a second screening.
- Then Тарас has the decision task; reminders count +2 / +4 working days from the hand-over day.
- Given the rejection was recorded on behalf of the Team Lead, Then routing works the same.
- Given «Скасувати» within 5 seconds, Then no successor exists.
- Given a successor exists, When undo is tried, Then «Кандидата вже передано наступному тімліду. Скасувати відмову не можна.» [E].
- Given the candidate got another active application in the group inside the 5 seconds, Then no successor is created.
- Given the owner can no longer own it (deactivated or lost the role), Then no successor; the Head Recruiter gets the manual pick (D219).
- (negative) A recruiter's own «Відмовити», withdraw, and any rejection at polygraph, offer or probation never route (ROUTE-05).

**Events:** `application.handed_over`, `application.routed` (from and to vacancy and Team Lead), `application.created`. **Statistics:** events keep the chain for Phase 4. **Edge:** hand-over runs once even if the screen and the job fire together; next vacancy changes status during it → ranking is re-evaluated; deleted candidate → nothing.

### STORY-ROUTE-03-2: What each role sees after a hand-over

As the **next Team Lead**, I want to know that the candidate was passed on, so that I understand the context without seeing another Lead's opinion.

- Given the new application, Then Тарас sees «Передано далі: Василь → Тарас» [N] and the previous name, never the reason, comment or feedback.
- Given Василь, Then he sees his closed application with his own reason, not the new one.
- Given the owner, Then he reads the new vacancy (not edit) while he owns the application.
- (negative) The sourcer who is not the owner gets no access (D157); ownership moved away → access ends; no API response to the next Team Lead contains the earlier reason.

### STORY-ROUTE-04-1: Nobody next

- Given no eligible vacancy, When the hand-over runs, Then the application stays «Відмова» [E] with the last reason (rejected archive), no successor, and «Скасувати відмову» stays for 7 days.
- Given a vacancy opens later, Then nothing moves by itself; «Повернути в роботу» is the way.
- (negative) No automatic second attempt by the job.

### STORY-ROUTE-08-1: Suggestion or manual pick of the next Team Lead

As a **Recruiter** (owner), I want the system to offer, not force, the next Team Lead for a candidate I submitted directly or in a vertical without auto-routing.

- Given a direct application was declined, Then after the hand-over the card shows «Запропонувати наступному тімліду: {імʼя} · {вакансія}» [N] with [Передати].
- Given auto-routing is off, Then «Оберіть наступного тімліда» [N] with the eligible vacancies sorted by priority.
- When I confirm, Then the successor is created as in ROUTE-03-1 and undo of the rejection is closed.
- Given the group became occupied or the list is empty, Then the offer disappears.
- (negative) Another recruiter, Team Lead, HR, Finance → no control, 404; a skipped vacancy sent in a request → refused; second confirm → «уже передано», one successor.

**Task:** «Оберіть наступного тімліда» for the owner until done (D217). **Events:** as ROUTE-03-1, marked manual.

### STORY-ROUTE-11-1: «Повернути в роботу»

As a **Head Recruiter** (any owner in my vertical) or **Recruiter** (own), I want to return a closed candidate, so that history is kept.

- Given a `REJECTED` or `WITHDRAWN` application, When I choose «Повернути в роботу» [E] and a vacancy or a position, Then a new application starts at `NEW`, linked to the old one, with «Буде створено нову кандидатуру; попередня історія збережеться.» [E]; the old one is unchanged.
- Given a position, Then ranking with all skips applies.
- Given I pick the vacancy of a Team Lead who rejected less than 180 days ago, Then a warning «Цей тімлід відхилив кандидата {дата}.» [N] and I may confirm.
- Given the candidate is active in another group, Then a warning «Кандидат уже в роботі на іншу посаду.» [N], allowed.
- (negative) Active application in the same group → refused; vacancy not `OPEN` → refused; active application → no button; deleted candidate → no button; Team Lead, HR, Head HR, Finance → 404; another recruiter's application → 404.

**Data:** old application, vacancy or position, owner (rules as T01). **Events:** `application.reactivated` on both. **Edge:** two users at once → one succeeds; the closed application from a deleted vacancy can be returned to another vacancy.

### STORY-ROUTE-06-1: Warnings and the group panel

As a **Head Recruiter**, I want to see the order of a group, so that I know who is next.

- Given a vacancy, Then «Група розподілу» [E] lists its open vacancies in ranking order with Team Lead, «П0» badge [E] and the reason of a skip that does not depend on a candidate.
- Given «Додати до вакансії» for a candidate whose chosen Team Lead rejected them within 180 days, or who is active in another group, Then the same warnings as ROUTE-11-1 (D216).
- (negative) Team Lead and HR do not see the panel (D188); a recruiter sees only vacancies and names that D188 allows, no other candidates; one active application per group is enforced on every path (ROUTE-06).

## 4. Slices (each about 400 lines or less)

| ID  | Content                                                                 | Depends on     |
| --- | ----------------------------------------------------------------------- | -------------- |
| R1  | Pure ranking engine, exhaustive tests                                   | —              |
| R2  | Override column, ranked-group query, indexes                            | —              |
| R3  | Override API and dialog                                                 | R2, D218       |
| R4  | Vertical switch API and UI                                              | —              |
| R5  | Owner read access to the routed vacancy, denied tests (security review) | —              |
| R6  | Successor creation in the hand-over step and job                        | R1, R2, R4, R5 |
| R7  | Card chain, history, next-Lead visibility                               | R6             |
| R8  | Suggestion and manual pick: API                                         | R6, D215       |
| R9  | Suggestion and manual pick: UI and task                                 | R8, D217       |
| R10 | «Подати на посаду»: API                                                 | R1, R2, R5     |
| R11 | «Подати на посаду»: UI (card, pool)                                     | R10            |
| R12 | «Повернути в роботу»: API                                               | R1, R2, R5     |
| R13 | «Повернути в роботу» UI; warnings on add                                | R12, D216      |
| R14 | «Група розподілу» panel (performance check)                             | R2             |
| R15 | Closing: seed, E2E, Newman, screenshots, PROGRESS                       | all            |

For the architect: the hand-over now locks a second vacancy; define the lock order. An ADR is needed before R2.

## 5. Texts

| Status     | Texts                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing   | «Група розподілу», «Автоматичний розподіл», «Передано далі», «Відмова · передано наступному тімліду», «Повернути в роботу», «Буде створено нову кандидатуру; попередня історія збережеться.», «Пріоритет тімліда для цієї вакансії», «П0», «Пріоритет не задано», «Кандидата вже передано наступному тімліду. Скасувати відмову не можна.», «Відхилити», «Не пройдено», «Скасувати» |
| New (D221) | see below                                                                                                                                                                                                                                                                                                                                                                           |

1. «Подати на посаду»
2. «Буде обрано: {вакансія} · тімлід: {імʼя}»
3. «Немає відкритої вакансії з тімлідом на цю посаду.»
4. «Порядок тімлідів змінився. Перевірте вибір і підтвердьте ще раз.»
5. «Передано далі: {від кого} → {кому}» (replaces the glossary form «Передано від Василя → Тарасу», which needs name declension)
6. «Запропонувати наступному тімліду: {імʼя} · {вакансія}» and button «Передати»
7. «Оберіть наступного тімліда» (card heading and task)
8. «Цей тімлід відхилив кандидата {дата}.»
9. «Кандидат уже в роботі на іншу посаду.»
10. «Кандидата вже передано.» (second confirm)

Glossary conflict: «Група розподілу» is noted there as «Admin/settings only», while D188 shows the panel to Head Recruiter and Recruiter. D188 wins; update the glossary in R14.

## 6. Proposed decisions

| ID   | Question                                                                                                                   | Options                                                                                       | Recommendation                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| D215 | Today every application is added directly to a vacancy. Does a Team Lead rejection of such an application route by itself? | a) no, only a suggestion; position-submitted and routed ones route; b) every rejection routes | a) — ROUTE-08 «offers, not forces». Effect: no automatic routing for existing applications |
| D216 | Do the 180-day and «other position» warnings also appear on ordinary «Додати до вакансії»?                                 | a) yes; b) only on «Повернути в роботу»                                                       | a) — D188 allows a direct submission only «with a warning»                                 |
| D217 | How long does the suggestion or manual pick stay?                                                                          | a) until done, the group is occupied or the candidate is deleted; b) 7 days                   | a)                                                                                         |
| D218 | What happens to the vacancy override when its Team Lead changes?                                                           | a) cleared; b) kept                                                                           | a) — the number was chosen for that person                                                 |
| D219 | The owner is deactivated or lost the role at the moment of the hand-over                                                   | a) no successor, Head Recruiter gets the manual pick; b) successor with the old owner         | a)                                                                                         |
| D220 | Does «Не пройдено» with «Невідповідність зарплатних очікувань» route?                                                      | a) yes, as every Team Lead rejection; b) no                                                   | a) — ROUTE-03; another vacancy may pay differently                                         |
| D221 | New texts §5                                                                                                               | a) approve; b) edit                                                                           | a)                                                                                         |

**Waits for the owner:** D215–D221 and the start of the build. Nothing in 3.3 needs a paid service, real data deletion, a stack change or the Telegram bot.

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
