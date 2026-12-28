# Phase 3.7 — Clone suggestions («Відхилені, але хороші») · User stories

> Approved by the owner on 2026-12-28 (D296): the recommendations of §7 and the texts of §5.
> Sources: PRD VAC-05, CAND-03, CAND-05, ROUTE-03/06/07/08, ARCH-02, §2.3, D5, D142, D148, D154, D188, D192, D209, D215, D216; `server/services/vacancy-clone.ts`, `server/services/application-create.ts`, `docs/authz-matrix.md`.

## 1. Scope

| In 3.7                                                   | Source        |
| -------------------------------------------------------- | ------------- |
| Block of suggested candidates on the card of a clone     | VAC-05, D154  |
| Only the four rejection reasons of §2.2                  | D192          |
| Add one candidate to the clone by hand, nothing selected | D192, CAND-03 |

| Not in 3.7                                     | Note                                                      |
| ---------------------------------------------- | --------------------------------------------------------- |
| Creating applications at the moment of cloning | The clone is a `DRAFT` (D154); a draft takes no candidate |
| Saved suggestion list, «Прибрати зі списку»    | The list is computed on each read                         |
| Candidates from older clones of the chain      | VAC-05 says «from the old one»: the direct source only    |
| Any message to the candidate                   | D209                                                      |
| Blacklist                                      | No such flag exists in the PRD or in the product          |

**Already in the code:** clone to a `DRAFT` with `clonedFromVacancyId` and the event `vacancy.cloned`; the «Клонувати» button with its errors; add to vacancy (`POST /applications`) with owner choice, Team Lead warnings and idempotency; the talent pool dialog on the vacancy card; the four reason codes.

**Not in the code:** the suggestion read and the block on the card. The cloning flow itself does not change.

## 2. Shared rules

### 2.1 Who may do what

The rule is the one of «Додати до вакансії» (`application.create`) on the clone. No new permission.

| Actor                          | See the block                          | Add                                                     | Direct call by another |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------- | ---------------------- |
| Admin                          | all candidates                         | yes (second factor)                                     | MFA request without it |
| Head Recruiter of the vertical | candidates of the vertical             | yes                                                     | —                      |
| Recruiter of the vertical      | own candidates (sourcer or owner) only | yes, on a vacancy where «Додати до вакансії» is allowed | 403 otherwise          |
| Head HR, HR                    | no block                               | no                                                      | 403                    |
| Team Lead (may clone, VAC)     | no block                               | no                                                      | 403                    |
| Any role of another vertical   | —                                      | —                                                       | 404                    |
| Finance                        | —                                      | —                                                       | 404                    |

Several roles give the union. A clone the user cannot read → 404. The list never shows a count or a name of a candidate the user cannot read. The source vacancy number is a link only if the user can read the source.

### 2.2 Who is in the list

A candidate is listed when **all** conditions are true at the time of the read.

| #   | Condition                                                                                                                                                                                                                                                                                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Has an application on the direct source vacancy at «Відмова» with the reason «Профіль не підійшов тімліду», «Співбесіду з тімлідом не пройдено», «Невідповідність зарплатних очікувань» or «Кандидат відхилив офер» (D192). «Самовідвід» is not a rejection. The user must also be able to read that source application (§2.3); otherwise the candidate is not listed |
| 2   | Is not deleted, purged or merged into another candidate                                                                                                                                                                                                                                                                                                               |
| 3   | The current vertical equals the vertical of the clone (a transferred candidate is not listed)                                                                                                                                                                                                                                                                         |
| 4   | Has no active application anywhere, «Випробування» included                                                                                                                                                                                                                                                                                                           |
| 5   | Has no application with «Випробування пройдено»                                                                                                                                                                                                                                                                                                                       |
| 6   | Has no failed polygraph and no failed probation                                                                                                                                                                                                                                                                                                                       |
| 7   | Has no application on the clone, in any stage                                                                                                                                                                                                                                                                                                                         |
| 8   | Is readable by the user (§2.1)                                                                                                                                                                                                                                                                                                                                        |

- A former employee is listed with the mark «Колишній працівник».
- The age of the rejection does not matter.
- An undone rejection leaves the list because condition 1 is false.
- A soft-deleted source vacancy → no block.
- One row per candidate, the latest rejection that meets condition 1.

### 2.3 Status of the clone

| Clone                 | Block          | Add                |
| --------------------- | -------------- | ------------------ |
| `DRAFT`               | shown, preview | button off, reason |
| `OPEN`                | shown          | yes                |
| `ON_HOLD`             | shown          | button off, reason |
| `FILLED`, `CANCELLED` | hidden         | `VACANCY_NOT_OPEN` |

## 3. Stories

Common to all: no new statistics, no notification, no task, no letter.

### STORY-VAC-05-1: See the suggestions

As a **Recruiter or Head Recruiter in Гемблінг**, I want to see the good rejected candidates of the old vacancy on the clone, so that I do not search for them again.

- Given a clone of V-0007 and 3 candidates who meet §2.2, When I open the clone card, Then the block «Відхилені, але хороші» shows 3 rows: name, current title, reason, rejection date, source vacancy, marks. Newest rejection first; equal dates by name.
- No row is selected or marked for adding.
- A row opens the candidate card.
- Given more than 20 rows, Then «Показати ще» loads the next 20.
- Given no candidate meets §2.2, Then «Немає кандидатів, яких можна запропонувати повторно.» The same text shows when candidates exist but the user cannot read them.
- Given a vacancy that is not a clone, Then there is no block.
- Given the read fails, Then «Не вдалося завантажити пропозиції.» with «Повторити»; the rest of the card works.
- (negative) Team Lead, Head HR, HR → no block; direct call 403. Head Recruiter of Крипто → 404. Finance → 404. Recruiter 2 never gets the candidate of Recruiter 1 in any page.

**Data:** read only; no comments, feedback, salary or contacts in rows. **Events, notifications, statistics:** none.
**Edges:** rejection date is the Europe/Kyiv date (20.12.2026 22:30 UTC shows 21.12.2026). A rejection on a source that is still open appears on the next read. A lost role removes the block on the next read.
**Perf:** cursor pages, one statement, no query per row.

### STORY-VAC-05-2: Only suitable people

As a **Head Recruiter**, I want unsuitable or busy people left out, so that nobody is contacted by mistake.

Source V-0007, clone V-0012, all rejections on V-0007:

| Candidate | Fact                                                         | Listed      |
| --------- | ------------------------------------------------------------ | ----------- |
| A         | «Співбесіду з тімлідом не пройдено», nothing else            | yes         |
| B         | «Невідповідність зарплатних очікувань», then deleted         | no          |
| C         | «Профіль не підійшов тімліду», routed to V-0009 and active   | no          |
| D         | «Кандидат відхилив офер», transferred to Крипто              | no          |
| E         | rejected with «Поліграф не пройдено»                         | no          |
| F         | «Профіль не підійшов тімліду», later «Випробування пройдено» | no          |
| G         | «Профіль не підійшов тімліду», former employee               | yes, marked |
| H         | withdrew by himself                                          | no          |

- Given B is restored, Then B is listed again.
- Given C's active application closes and no other condition fails, Then C is listed again.
- (negative) A candidate who fails §2.2 is not returned by the server, not only hidden on screen.

**Data, events, notifications, statistics:** none.
**Edges:** a merged pair appears once, as the surviving record. A candidate with two rejections on the source appears once.

### STORY-VAC-05-3: Add a suggested candidate

As a **Recruiter**, I want to add one person to the clone from the list, so that the work starts at once.

- Given an `OPEN` clone, When I press «Додати» in a row, Then one application is created on the clone at «Новий», the row leaves the list and the vacancy counter «Новий» grows by 1.
- Owner: the candidate's sourcer if active, else the active candidate owner, else I choose (D148). Sourcer of the application: the candidate's sourcer. Source type: direct, the same as «Додати до вакансії». The old application does not change and is not copied.
- A later Team Lead rejection of this application does not route by itself (ROUTE-08, D215).
- Given the Team Lead of the clone rejected this person less than 180 full days ago, Then the warning of D216 shows and I confirm it. Example: rejected 20.12.2026 → warning until 17.06.2027, none from 18.06.2027.
- Given a `DRAFT` clone, Then «Додати» is off: «Спочатку опублікуйте вакансію.» Given `ON_HOLD`: «Вакансію призупинено. Додати кандидата не можна.»
- Given the person got an active application in the same position meanwhile → 409 `ACTIVE_APPLICATION_IN_GROUP`; given another person deleted or transferred the candidate → 404 or `CANDIDATE_VERTICAL_MISMATCH`. The list reloads: «Список змінився. Ми його оновили.»
- (negative) Head HR, HR, Team Lead → 403. Recruiter adds another recruiter's candidate by a direct call → 404. Крипто → 404. Finance → 404.

**Data:** candidate, clone, owner if asked, acknowledged warnings, idempotency key. **Validation:** as add to vacancy.
**Events:** existing `application.created` and audit; candidate last activity. No new event type. **Notifications:** none. **Statistics:** vacancy stage counter; the application counts as any direct one.
**Edges:** double click or retry → one application. Two recruiters → one wins. Deactivated sourcer → owner fallback. Rate limit as add to vacancy: «Забагато спроб за короткий час. Зачекайте хвилину й повторіть.» Cancel of the clone at the same moment → `VACANCY_NOT_OPEN`, block hidden.

### STORY-VAC-05-4: Phone, 390 px

As a **Recruiter**, I want the block to work on a phone.

- Given 390 px and 320 px, Then rows are cards, «Додати» is at least 44 px high, long names wrap, no horizontal scroll.
- Loading shows a skeleton with no layout jump.
- The reason of a disabled button is available by tap and by keyboard.
- (negative) A role without the block gets no empty space or heading.

## 4. Tests

| Test                                                             | Expect          |
| ---------------------------------------------------------------- | --------------- |
| Allowed: Admin, Head Recruiter list and add                      | 200 / 201       |
| Allowed: Recruiter lists and adds an own candidate               | 200 / 201       |
| Denied: Recruiter, another recruiter's candidate in list and add | absent / 404    |
| Denied: Head HR, HR, Team Lead, list and add                     | 403             |
| Denied: other vertical, Finance, unreadable clone, list and add  | 404             |
| Admin without the second factor, add                             | MFA request     |
| Domain: each row of §2.2 and the table of VAC-05-2               | per table       |
| Status: `DRAFT`, `ON_HOLD`, `FILLED`, `CANCELLED` add            | 409             |
| Concurrency: two adds, same key, add against candidate delete    | one application |
| 180-day warning: day 179 and day 180                             | warning / none  |
| E2E: clone → publish → add → row gone; empty state; 390 px       | pass            |

**Build slices:** (1) domain rule and scoped read with tests; (2) API, OpenAPI, Newman; (3) block, E2E, captures.

## 5. New Ukrainian texts (D296)

| #   | Place                  | Text                                                              |
| --- | ---------------------- | ----------------------------------------------------------------- |
| 1   | Block title            | Відхилені, але хороші                                             |
| 2   | Block description      | Кандидати з вакансії {number}, яких можна запропонувати повторно. |
| 3   | Empty state            | Немає кандидатів, яких можна запропонувати повторно.              |
| 4   | Row, date of rejection | Відмова {date}                                                    |
| 5   | Row button             | Додати                                                            |
| 6   | Success toast          | {name} додано до вакансії                                         |
| 7   | Disabled, draft        | Спочатку опублікуйте вакансію.                                    |
| 8   | Disabled, on hold      | Вакансію призупинено. Додати кандидата не можна.                  |
| 9   | Stale list             | Список змінився. Ми його оновили.                                 |
| 10  | Load error             | Не вдалося завантажити пропозиції.                                |
| 11  | Load more              | Показати ще                                                       |
| 12  | Retry                  | Повторити                                                         |

Reused: the four reason labels, «Колишній працівник», the warnings, owner choice and errors of «Додати до вакансії».

## 6. Traceability

| PRD ID            | Story          | Tests (filled by QA)                                             |
| ----------------- | -------------- | ---------------------------------------------------------------- |
| VAC-05, D154      | VAC-05-1, 05-3 | `vacancy-clone-suggestions.spec.ts`, `clone-suggestions.test.ts` |
| D192              | VAC-05-1, 05-2 | `clone-suggestions.test.ts`                                      |
| ROUTE-06, CAND-03 | VAC-05-2, 05-3 | `clone-suggestions.test.ts`, `vacancy-clone-suggestions.spec.ts` |
| §2.3              | VAC-05-1, 05-3 | `vacancy-clone-suggestions.spec.ts`, `clone-suggestions.test.ts` |
| PERF-04           | VAC-05-1, 05-4 | `perf:size`, `vacancy-clone-suggestions.spec.ts` (390/320 px)    |

## 7. Owner decisions (D296: every recommendation accepted)

| Q     | Question                                                       | Why it matters                                  | Options                                               | Recommendation |
| ----- | -------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------- | -------------- |
| Q-275 | A person is active on another position. Show?                  | D188 allows parallel work on other positions    | a) hide anyone active; b) hide only the same position | a)             |
| Q-276 | Show a former employee?                                        | CAND-05 changes only bonuses                    | a) show with a mark; b) hide                          | a)             |
| Q-277 | A person failed a polygraph or probation on any vacancy. Show? | An older «good» rejection would bring him back  | a) hide; b) show                                      | a)             |
| Q-278 | Age limit for the rejection?                                   | Old data may be stale                           | a) no limit, date visible; b) 180 days; c) 12 months  | a)             |
| Q-279 | Add one by one, or select several?                             | Several need partial-failure and owner handling | a) one by one; b) checkboxes, none preselected        | a)             |
| Q-280 | Show the list while the clone is a draft?                      | The author may want to judge the pool early     | a) preview, «Додати» off; b) only after publication   | a)             |

## 8. Status

Ready for build: all stories.
