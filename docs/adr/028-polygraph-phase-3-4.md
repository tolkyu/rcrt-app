# ADR-028: Phase 3.4 — Polygraph

Status: Accepted (2026-12-25). D240–D253 approved by the recommendation; D254 = option b (Head HR returns a result for correction). Stories: `docs/stories/phase-3-4.md`. Attempt diagram: `docs/pipeline-state-machine.md` §9.1. Columns: `docs/erd.md`.

## 1. Context: code state (checked on `tolkyu/p34-polygraph`, 7440bc77)

| Fact                                                                                                                      | Effect                                                         |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `applyTransition` already does in-place actions with version CAS, locks, events, audit, change feed                       | Every polygraph write is a transition through it               |
| `POLYGRAPH_FAILED` is `offered_in_form = true`; the card treats a reason with `false` as a system rejection (blocks undo) | Do not flip the flag; restrict the code in the services (D245) |
| `requestHash` is unkeyed SHA-256 of the body                                                                              | Guessable for an outcome; polygraph uses a keyed hash          |
| `completeUpload` treats every non-photo, non-attachment bucket as `cv`; `file_object` already allows bucket `polygraph`   | Explicit branch; otherwise a PDF would become a CV             |
| `permissions.ts` has no `polygraph.no_show.record` (the matrix has it)                                                    | Add it                                                         |
| `bySourceStage`, pipeline table and UI know `POLYGRAPH` but not `OFFER`                                                   | D241 widens them                                               |
| Migrations end at `0044`; `0045` belongs to 3.1b (ADR-027)                                                                | `0046_polygraph`; merge after `0045` or renumber at merge      |

## 2. Decisions

| #   | Decision                                                                                   | Rejected                                                        |
| --- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| 1   | One attempt row per session; results are rows of `polygraph_result`, the latest is current | Result columns on the attempt: the returned PDF would be lost   |
| 2   | Return is an open status `RESULT_RETURNED` on the same attempt; no new session (D254 b)    | A new attempt: false retake in history and statistics           |
| 3   | The application row lock and `version` serialize all attempt writes; no second lock        | Attempt versions: two staleness tokens                          |
| 4   | The outcome lives only in `polygraph_result.outcome` and the terminal attempt status       | Outcome or decision in events, audit, operation names           |
| 5   | One restricted-reader test for everything sensitive: `polygraph.file.read` (ADM, HHR, HR)  | A second code for outcome before review and comments (same set) |

## 3. Data (`0046_polygraph`; RLS enabled; no DELETE grant)

| Table                | Columns                                                                                                                                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `polygraph`          | `id, application_id, attempt_no, status, hr_user_id, location_id, city, address, directions, scheduled_at, rescheduled_at, no_show_comment, reviewed_by, reviewed_at, review_comment, cancelled_at, created_at, updated_at` |
| `polygraph_result`   | `id, polygraph_id, revision_no, outcome (PASS\|FAIL), comment, file_id, recorded_by, recorded_at, returned_by, returned_at, return_comment`                                                                                 |
| `polygraph_location` | `id, name, city, address, directions, is_active, version, created_at, updated_at`                                                                                                                                           |

| Constraint or index                                                                                         | Purpose                             |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| UQ `(application_id, attempt_no)`                                                                           | history, latest attempt             |
| UQ `(application_id) where status in OPEN`                                                                  | one open attempt                    |
| `(hr_user_id) where status in OPEN`                                                                         | assignee tasks, queue, deactivation |
| `(scheduled_at) where scheduled_at is not null and status <> 'CANCELLED'`                                   | calendar range                      |
| `(status) where status in OPEN`                                                                             | queue                               |
| `polygraph_result` UQ `(polygraph_id, revision_no)`; `(file_id)`                                            | current revision, orphan cleanup    |
| UQ `lower(name)` on places                                                                                  | D250                                |
| CHECK: assigned statuses need `hr_user_id`; scheduled and later statuses need `city, address, scheduled_at` | POLY-02                             |
| CHECK: `returned_at`, `returned_by`, `return_comment` set together                                          | D254                                |
| Trigger: a `PASSED`, `FAILED`, `NOT_CONFIRMED`, `CANCELLED` attempt accepts only nulling of its comments    | immutability, purge                 |

`OPEN` = `UNASSIGNED, ASSIGNED, SCHEDULED, NO_SHOW, PENDING_REVIEW, RESULT_RETURNED`. Directions are copied from the place at scheduling, so editing a place never changes a planned session.

`polygraph_result.file_id` is `NOT NULL`; two revisions may point to one file. Every earlier revision and file stays readable for Admin, Head HR and HR.

**«Як знайти»:** `directions` is copied from the place only when the saved `city` and `address` equal those of the chosen place; else it is null and the message has no such line.

**Backfill, same migration:** one `UNASSIGNED` attempt 1 for every application with `stage = 'POLYGRAPH'` and `deleted_at is null`. No events, no notifications, no version bump. Migrations add no places.

## 4. State machine

| Action (route)       | From                                                                                                                                       | To                              | Application  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ------------ |
| `assign`             | `UNASSIGNED`; reassign from `ASSIGNED`, `SCHEDULED`, `NO_SHOW`, `RESULT_RETURNED`; from `PENDING_REVIEW` only in the deactivation handover | `ASSIGNED`, or status unchanged | stays        |
| `schedule`           | `ASSIGNED`; `SCHEDULED` before start; `NO_SHOW`                                                                                            | `SCHEDULED`                     | stays        |
| `no-show`            | `SCHEDULED`, start passed                                                                                                                  | `NO_SHOW`                       | stays        |
| `result`             | `SCHEDULED` start passed; `RESULT_RETURNED`                                                                                                | `PENDING_REVIEW`, new revision  | stays        |
| `return`             | `PENDING_REVIEW`                                                                                                                           | `RESULT_RETURNED`               | stays        |
| `review` confirm     | `PENDING_REVIEW`                                                                                                                           | `PASSED`                        | → `OFFER`    |
| `review` confirm     | `PENDING_REVIEW`                                                                                                                           | `FAILED`                        | stays (D183) |
| `review` not confirm | `PENDING_REVIEW`                                                                                                                           | `NOT_CONFIRMED`                 | stays        |
| `retake`             | latest `FAILED`, `NOT_CONFIRMED`                                                                                                           | new row `ASSIGNED`              | stays        |
| `reject`             | latest `FAILED`, `NOT_CONFIRMED`                                                                                                           | unchanged                       | → `REJECTED` |

| Entry and exit of «Поліграф»                | Attempt effect                                                                                                                                                                                                                                                        |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T09 «Пройдено»                              | new `UNASSIGNED` attempt; Head HR and HR of the vertical are addressees                                                                                                                                                                                               |
| Reject, withdraw, move back to «Співбесіда» | open attempt → `CANCELLED`, `cancelled_at` = `closed_at` or the transaction `now`; revisions stay                                                                                                                                                                     |
| Move back «Офер» → «Поліграф» (D241)        | new attempt, `ASSIGNED` to the previous HR if eligible, else `UNASSIGNED`                                                                                                                                                                                             |
| Undo of a rejection (D251)                  | attempt cancelled by that close → new attempt, same HR; city, address, time kept if the time is in the future (`SCHEDULED`), else `ASSIGNED`. Ineligible HR → `UNASSIGNED`. No cancelled attempt and no attempt at all → `UNASSIGNED`. A final attempt stays as it is |

Pure module `server/domain/polygraph/`:

```ts
export function polygraphPlan(
  attempt: PolygraphAttemptFacts | null,
  command: PolygraphCommand,
  facts: { vacancyStatus: VacancyStatus; vacancyDeleted: boolean },
  clock: Clock,
):
  | { ok: true; to: PolygraphStatus; stage: Stage | null }
  | { ok: false; code: PolygraphRefusal };
export function attemptAfterEntry(
  latest: PolygraphAttemptFacts | null,
  entry: StageEntry,
  clock: Clock,
): NewAttempt | null;
export function visibleAttempt(
  attempt: PolygraphAttemptRow,
  restricted: boolean,
): PolygraphView;
```

### 4.1 Vacancy status (D240)

| Command                                              | `OPEN` | `ON_HOLD`         | `FILLED`           | `CANCELLED`        |
| ---------------------------------------------------- | ------ | ----------------- | ------------------ | ------------------ |
| First assignment, retake                             | yes    | `VACANCY_ON_HOLD` | yes                | `VACANCY_NOT_OPEN` |
| Reassignment of an assigned attempt                  | yes    | yes               | yes                | yes                |
| First schedule of an attempt                         | yes    | `VACANCY_ON_HOLD` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` |
| New date, also after a no-show                       | yes    | yes               | yes                | `VACANCY_NOT_OPEN` |
| No-show, result, return, not confirmed, confirm fail | yes    | yes               | yes                | yes                |
| Confirm pass                                         | yes    | `VACANCY_ON_HOLD` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` |
| Reject, withdraw                                     | yes    | yes               | yes                | yes                |
| Move back                                            | yes    | yes               | yes                | refused (D202)     |

## 5. Transaction and concurrency

Same order as ADR-024 §5.2, ADR-025 and ADR-026: users `FOR SHARE` sorted (actor, chosen HR) → candidate → vacancy `FOR SHARE` → application `FOR UPDATE` → attempt and result rows → stage counters. Polygraph rejections set no `handover_due_at`, so routing never runs (ROUTE-05). Comments (ADR-027) take the same order.

| Race                                                                 | Result                                                      |
| -------------------------------------------------------------------- | ----------------------------------------------------------- |
| Two «Взяти собі», result against withdraw, confirm against move back | second gets `STALE_STATE`                                   |
| Return against confirm                                               | one wins; no return after a decision                        |
| Assignment against deactivation                                      | user lock; then eligibility check or `USER_HAS_OPEN_WORK`   |
| Two uploads, one save                                                | the unused file is purged by `files-cleanup`                |
| Retry                                                                | `Idempotency-Key`, keyed hash; response is `ApplicationDto` |

## 6. Permissions

| Action                                                          | Code                                   | Allowed                                   | Denied                                                              |
| --------------------------------------------------------------- | -------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------- |
| Places: manage                                                  | `settings.reference_data.manage` (2FA) | Admin                                     | all others 403; Finance 404                                         |
| Places: picker                                                  | `polygraph.schedule`                   | Admin, Head HR, HR                        | others 403                                                          |
| Assign or reassign                                              | `polygraph.assign`                     | Admin, Head HR                            | Head Recruiter, Recruiter, Team Lead 403; HR for another person 403 |
| Take an unassigned attempt                                      | `polygraph.assign.self`                | HR                                        | assigned → `STALE_STATE` (D246)                                     |
| Schedule, new date                                              | `polygraph.schedule`                   | Admin, Head HR, any HR of the vertical    | Head Recruiter, Recruiter, Team Lead 403                            |
| No-show                                                         | `polygraph.no_show.record` (add)       | same                                      | same                                                                |
| Upload and result                                               | `polygraph.result.record`              | same                                      | same                                                                |
| Confirm, not confirmed, **return**, retake, reject after review | `polygraph.review`                     | Admin, Head HR (own result too, D247)     | HR and all others 403                                               |
| Read PDF, comments, outcome before review, attempt list         | `polygraph.file.read`                  | Admin, Head HR, HR                        | others: 404 for the file, field absent elsewhere                    |
| Ready message                                                   | `polygraph.message` (new, [G, V, O])   | Admin, Head Recruiter, owner, Head HR, HR | sourcer, Team Lead: field absent; Finance 404                       |
| Reject, withdraw, move back, undo at «Поліграф» and «Офер»      | existing `application.*` codes         | as `authz-matrix.md` §2.3                 | as there                                                            |

Every write also needs `application.read` (HR and Head HR: from «Поліграф», own vertical): out of scope 404. `POLYGRAPH_FAILED` is refused by the ordinary reject and left out of its reason list; only the after-review reject accepts it (D245). Other reasons work at any attempt status.

## 7. No outcome outside the attempt: exact payloads

All events: `sensitivity GENERAL`, `pii = null`. `R` = `recipientUserIds?`.

| Event                        | Payload                                                | Addressees                                    |
| ---------------------------- | ------------------------------------------------------ | --------------------------------------------- |
| `polygraph.assigned`         | `{polygraphId, attemptNo, hrUserId, R}`                | assignee                                      |
| `polygraph.scheduled`        | `{polygraphId, attemptNo, scheduledAt, R}`             | owner                                         |
| `polygraph.rescheduled`      | `{polygraphId, attemptNo, scheduledAt, previousAt, R}` | owner                                         |
| `polygraph.no_show`          | `{polygraphId, attemptNo, R}`                          | owner, Head HR                                |
| `polygraph.result_recorded`  | `{polygraphId, attemptNo, R}`                          | Head HR                                       |
| `polygraph.result_returned`  | `{polygraphId, attemptNo, R}`                          | assigned HR                                   |
| `polygraph.reviewed`         | `{polygraphId, attemptNo, R}`                          | owner, Team Lead, assignee; Head HR on a pass |
| `polygraph.retake_requested` | `{polygraphId, attemptNo, R}`                          | assignee, owner                               |
| `polygraph.cancelled`        | `{polygraphId, attemptNo}`                             | —                                             |
| `application.stage_changed`  | as now; `via: 'POLYGRAPH_REVIEW'` for pass and reject  | as now                                        |

| Channel           | Content                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audit             | action = event name (`polygraph.file_url_issued` too), entity `polygraph`, `candidateId`, `details {attemptNo, revisionNo?, fields?}`; **no** `before`/`after`, no status |
| Idempotency store | operation = route name only (`polygraph.review` for confirm and not confirm); `request_hash` = HMAC-SHA-256 with the server secret for every polygraph command            |
| Logs, Sentry      | path and code of errors only; never bodies, file names or URLs                                                                                                            |
| Change feed       | entity `application`, kind `polygraph_changed` (or `stage_changed`); ids only                                                                                             |
| Search, export    | nothing indexed, no export exists; Phase 4 statistics count attempts after review only                                                                                    |

**One accepted exception (D243):** the rejection reason `POLYGRAPH_FAILED` is stored on the application, in the `application.stage_changed` payload and in its audit row, like every reason; readers see it in history.

## 8. Files (extends ADR-005)

| Step     | Rule                                                                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intent   | `POST /files/upload-intents` `purpose: 'polygraph', entityType: 'application'`; needs `polygraph.result.record`, read scope, attempt ready for a result; PDF ≤ 15 MB; the client file name is not stored (`result.pdf`)      |
| Object   | bucket `polygraph`, `owner_type = 'polygraph'`, `owner_id` = attempt                                                                                                                                                         |
| Complete | own `PENDING` row; `%PDF-` check; no event, no history row                                                                                                                                                                   |
| Save     | first result: `fileId` required, `READY`, of this attempt, uploaded by the actor. After a return `fileId` is optional: without it the new revision points to the previous file, so HR may change only the outcome or comment |
| URL      | `polygraph.file.read` + application read; 60 s; rate limited; audited; opens in a new tab (`noopener noreferrer`); name `polygraph-{attemptNo}-{revisionNo}.pdf`                                                             |
| Cleanup  | `files-cleanup` also purges `READY` polygraph files older than 24 h that no revision references                                                                                                                              |

## 9. Who reads what

`restricted` = the SQL predicate of `polygraph.file.read` on the row. Non-restricted queries never select the protected columns (`case when restricted then …`).

| Reader                               | Restricted                                                                                          | Other readers of the application                                                                                          | Finance |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------- |
| Card block, `getApplication`         | status, HR, time, place, all attempts, revisions, comments, file refs                               | state code of §9.1, HR name, time, place; `result` only after the Head HR decision                                        | 404     |
| Ready and cancellation message       | by `polygraph.message`                                                                              | by `polygraph.message`                                                                                                    | 404     |
| Board chip, card stepper             | state code of §9.1, time; never a result                                                            | same                                                                                                                      | 404     |
| Candidate list, vacancy applications | stage only                                                                                          | stage only                                                                                                                | 404     |
| Candidate history                    | all polygraph rows, without comments                                                                | first recorded result per attempt; return and later corrections hidden before pagination; rejection reason visible (D258) | 404     |
| Vacancy history                      | stage changes only (`from`, `to`)                                                                   | same                                                                                                                      | 404     |
| Calendar, `.ics`                     | time, place, HR, state `SCHEDULED \| NO_SHOW \| COMPLETED`; title and place only in the file (D253) | same                                                                                                                      | 404     |
| Tasks, queue                         | ids, name, vacancy, time                                                                            | none                                                                                                                      | 404     |
| Statistics, export                   | not in 3.4                                                                                          | not in 3.4                                                                                                                | —       |

A per-role snapshot test of card, board, history, calendar and task responses asserts that no outcome, comment, file id or address field appears where this table forbids it.

### 9.1 Neutral state codes (slice B5)

`PolygraphState`, one mapping function and one SQL `case`, used by board, stepper and card. Board and stepper receive no other polygraph status.

| Code              | From                                                            | Words                             |
| ----------------- | --------------------------------------------------------------- | --------------------------------- |
| `UNASSIGNED`      | `UNASSIGNED`                                                    | «Не призначено»                   |
| `ASSIGNED`        | `ASSIGNED`                                                      | «Не призначено», HR on the card   |
| `SCHEDULED`       | `SCHEDULED`, start in the future                                | «Заплановано на {time}»           |
| `AWAITING_RESULT` | `SCHEDULED` after start; `RESULT_RETURNED` for ordinary readers | «Очікує висновку»                 |
| `NEEDS_NEW_TIME`  | `NO_SHOW`                                                       | «Потрібно перепризначити»         |
| `AWAITING_REVIEW` | `PENDING_REVIEW`                                                | «Очікує перевірки керівником HR»  |
| `RETURNED`        | `RESULT_RETURNED` for restricted readers                        | «Повернуто на виправлення» (D256) |
| `DECIDED`         | `PASSED`, `FAILED`, `NOT_CONFIRMED`                             | no board chip; stepper: time      |
| `CANCELLED`       | `CANCELLED`                                                     | «Поліграф скасовано»              |

Board chip words follow STORY-HIST-02-1: `SCHEDULED` shows only the date and time, `AWAITING_REVIEW` is «Очікує перевірки».

The result is a separate field, `result: 'PASSED' | 'FAILED' | 'NOT_CONFIRMED'`, present only in the card block and `getApplication` after the decision (D243), or before it as `outcome` for restricted readers. Board and stepper DTOs have neither field.

## 10. API (`/api/v1`, Zod `.strict()`, `Idempotency-Key` on writes, all bodies carry `expectedVersion`)

| Method and path                                          | Body                                                                             |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| GET `/applications/{id}/polygraph`                       | view of §9 and `actions[]`                                                       |
| GET `/applications/{id}/polygraph/assignees`             | id and name of eligible HR and Head HR                                           |
| POST `…/polygraph/assign`                                | `{hrUserId}`                                                                     |
| POST `…/polygraph/schedule`                              | `{locationId?, city, address, scheduledAt}`                                      |
| POST `…/polygraph/no-show`                               | `{comment}`                                                                      |
| POST `…/polygraph/result`                                | `{fileId?, outcome, comment}`; `fileId` optional only after a return             |
| POST `…/polygraph/review`                                | `{decision: CONFIRM \| NOT_CONFIRM, comment?}`; comment required for not confirm |
| POST `…/polygraph/return`                                | `{comment}`                                                                      |
| POST `…/polygraph/retake`                                | `{hrUserId, comment}`                                                            |
| POST `…/polygraph/reject`                                | `{reasonCode, comment}`                                                          |
| GET `…/polygraph/results/{resultId}/file-url`            | —                                                                                |
| GET, POST `/settings/polygraph-locations`, PATCH `/{id}` | place fields, `isActive`                                                         |
| GET `/polygraph-locations`                               | active places                                                                    |
| GET `/polygraph/queue`                                   | rows of the HR block                                                             |

| Status | Codes                                                                                                                                                                                                                             |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | field errors; `time_in_past`; `nothing_changed`; `hrUserId` `not_eligible`; `unknown_reason`; `FILE_REQUIRED`; `FILE_CONTENT_MISMATCH`                                                                                            |
| 403    | missing grant; `MFA_REQUIRED`                                                                                                                                                                                                     |
| 404    | out of scope; file without the read right                                                                                                                                                                                         |
| 409    | `INVALID_TRANSITION`, `STALE_STATE`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `POLYGRAPH_NOT_STARTED`, `POLYGRAPH_STARTED`, `POLYGRAPH_NOT_ASSIGNED`, `FILE_NOT_READY`, `FILE_CHANGED`, `LOCATION_NAME_TAKEN`, `USER_HAS_OPEN_WORK` |
| 429    | write and URL limits                                                                                                                                                                                                              |

## 11. Deactivation, purge, performance

| Item                  | Design                                                                                                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ROLE-06               | open attempts, `PENDING_REVIEW` and `RESULT_RETURNED` included, join the open-work check and its reassignment list per vertical; reassignment uses `assign` (Head HR or Admin), allowed on every vacancy status |
| Purge hooks (Phase 5) | null `no_show_comment`, `review_comment`, `polygraph_result.comment`, `return_comment`, `address`, `directions`, `city`; files `PURGED` and removed from storage. `outcome` stays for counts                    |
| Tasks                 | arms in `tasks.ts` start from `application` at `POLYGRAPH` (board index) and join the latest attempt by the unique index; assignee arms use the `hr_user_id` index                                              |
| Queue                 | one query: attempts `where status in OPEN` joined to readable applications; ≤ 100 rows                                                                                                                          |
| Card, board           | one lateral latest attempt per application; no extra round trip; revisions load only with the block (lazy chunk, card budget unchanged)                                                                         |
| Calendar              | second arm over `scheduled_at` range, same row cap                                                                                                                                                              |
| `EXPLAIN`             | queue, both task arms, board, calendar on the perf seed; no sequential scan of `application`                                                                                                                    |

| Task                           | For      | Condition (application at `POLYGRAPH`, latest attempt) |
| ------------------------------ | -------- | ------------------------------------------------------ |
| Assign an HR                   | Head HR  | `UNASSIGNED`, vacancy `OPEN`                           |
| Schedule                       | assignee | `ASSIGNED`, vacancy `OPEN`                             |
| Upload the result              | assignee | `SCHEDULED`, start passed                              |
| Correct the result (text D256) | assignee | `RESULT_RETURNED`                                      |
| New date                       | assignee | `NO_SHOW`, vacancy not `CANCELLED`                     |
| Review                         | Head HR  | `PENDING_REVIEW`                                       |
| Reject or retake               | Head HR  | `FAILED`, `NOT_CONFIRMED`                              |

## 12. Contradictions of stories §6

| №    | Resolution                                                               |
| ---- | ------------------------------------------------------------------------ |
| 1, 2 | §7: ids and attempt number only; audit without values                    |
| 3    | §4.1 (D240)                                                              |
| 4    | D209: no letter; ready message only                                      |
| 5    | D183 and POLY-05 win                                                     |
| 6    | Guard is «attempt open and not `PENDING_REVIEW`»                         |
| 7    | Any open status cancels, `PENDING_REVIEW` and `RESULT_RETURNED` included |
| 8, 9 | Comment on `polygraph_result`; `directions` on places and attempts       |
| 10   | «Місце», «Місто», «Адреса»                                               |
| 11   | §6 (D245)                                                                |
| 12   | Event with addressees only (D177)                                        |
| 13   | D252: HR and Head HR land on «Головна»                                   |

## 13. Slices (≤ 400 changed lines, tests included; ids of stories §4)

| ID  | Content                                                                       | Depends    | Review                |
| --- | ----------------------------------------------------------------------------- | ---------- | --------------------- |
| A0  | Migration 0046, schema, backfill, repositories; «Пройдено» creates an attempt | 0045 order | performance           |
| D0  | Pure `domain/polygraph`: plan, entry rules, state codes of §9.1, tests        | —          | —                     |
| K0  | Contract: events, two permission codes, error codes, keyed hash, matrix test  | —          | security              |
| A1  | Places service and API                                                        | A0, K0     | —                     |
| A2  | Places screen                                                                 | A1         | —                     |
| B1  | Assign, schedule, new date, no-show API                                       | A0, D0, K0 | security              |
| B2  | Upload, result, file URL, cleanup                                             | B1         | security              |
| B3a | Confirm, not confirmed, retake, reject, reason restriction                    | B2         | security              |
| B3b | Return and corrected result                                                   | B3a        | security              |
| B4  | Close, move back, undo with attempts; the same at «Офер»                      | B3b        | —                     |
| B5  | Card, board and history read model with redaction and state codes             | B3b        | security, performance |
| U1  | Card: block, assign, schedule, no-show, message; D255 name                    | B5         | performance           |
| U2  | Card: result, return, review, retake, attempts                                | B5, U1     | —                     |
| U3  | Board chip and drop, close and move-back texts, history rows                  | B4, B5, U1 | —                     |
| C1  | Calendar and `.ics`                                                           | B1         | security              |
| T1  | Tasks, queue, landing                                                         | B3b        | performance           |
| R1  | Deactivation and role removal                                                 | B1         | —                     |
| Q1  | Seed (all states, demo places, blank PDFs), E2E, Newman, screenshots          | all        | —                     |

| Wave | In parallel               | Shared files                                           |
| ---- | ------------------------- | ------------------------------------------------------ |
| 1    | A0, D0, K0                | none                                                   |
| 2    | A1, B1                    | OpenAPI, Postman: one merge at a time                  |
| 3    | A2, B2, C1, R1            | `uk.json`                                              |
| 4    | B3a → B3b → B4 and B5; T1 | `transitions.ts`, `machine.ts`                         |
| 5    | U1 → U2 and U3            | card panel; coordinate with 3.1b card mounts (ADR-027) |
| 6    | Q1                        |                                                        |

## 14. Deviations from the stories

| Stories                                  | This ADR                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D254 recommendation a                    | Return for correction: status, table of revisions, route, task                                                                                                                                                                                                                                                                                             |
| Slices A0–Q1                             | Same ids, plus K0 (contract) and D0 (pure domain) so that three slices can start together                                                                                                                                                                                                                                                                  |
| §2.2 blocks «assign» on a paused vacancy | Reassignment of an assigned attempt stays possible, else deactivation can block                                                                                                                                                                                                                                                                            |
| `polygraph.result_recorded` once         | A corrected result adds a second history row, after the return row                                                                                                                                                                                                                                                                                         |
| Events hold no result                    | Except the rejection reason code (D243)                                                                                                                                                                                                                                                                                                                    |
| §3 CHECK on city and address (A0)        | Open scheduled statuses only, so that purge can null them on a closed attempt                                                                                                                                                                                                                                                                              |
| §3 CHECK on return columns (A0)          | `returned_at` and `returned_by` together; comment only with them, so that purge can null                                                                                                                                                                                                                                                                   |
| §3 trigger (A0)                          | Also lets purge null `city`, `address`, `directions` (§11)                                                                                                                                                                                                                                                                                                 |
| §4 `polygraphPlan` facts (D0)            | `facts.stage` is required: a decided attempt stays after a rejection, so the plan refuses outside «Поліграф» itself                                                                                                                                                                                                                                        |
| §6 ready message scopes [G, V, O] (K0)   | [G, V, O, V≥P] as `authz-matrix.md`; declared as a write code so that `O` means owner only, not sourcer                                                                                                                                                                                                                                                    |
| Stories 05-3 refusal of a late return    | `INVALID_TRANSITION` (§10); `POLYGRAPH_REVIEW_PENDING_REQUIRED` does not exist                                                                                                                                                                                                                                                                             |
| §1 writes through `applyTransition` (B1) | In-place writes use `writePolygraph`: same locks, CAS and replay; keyed hash, `now` after the locks, audit on the attempt                                                                                                                                                                                                                                  |
| §10 assignees route (B1)                 | Ships in B1, for `polygraph.assign` only; an HR takes with their own id                                                                                                                                                                                                                                                                                    |
| §10 field errors (B1)                    | Same person again: `nothing_changed`; unknown or switched-off `locationId`: `not_eligible`; a planned session keeps its place                                                                                                                                                                                                                              |
| Stories §2.5 skipped Kyiv time (B1)      | The API takes an instant with an offset; the client refuses a skipped wall time (`kyivInputToIso`)                                                                                                                                                                                                                                                         |
| §10 file URL (B2)                        | Takes `?disposition=inline\|attachment` as `/files/{fileId}/url`: `inline` opens in a tab, `attachment` (default) carries the ADR file name, which the storage sets only on a download                                                                                                                                                                     |
| §7 audit (B2)                            | Adds `polygraph.file_rejected` `{attemptNo}` for refused content; a completed upload has no audit row                                                                                                                                                                                                                                                      |
| §8 save (B2)                             | A `fileId` that a revision already uses is `FILE_NOT_READY`; B3b reuses the previous file when `fileId` is absent and must pass the latest revision to `polygraphPlan`                                                                                                                                                                                     |
| §8 intent (B2)                           | An attempt not ready answers 409 `INVALID_TRANSITION` or `POLYGRAPH_NOT_STARTED`; bucket `polygraph` is created by `storage:ensure`                                                                                                                                                                                                                        |
| §10 places (A1)                          | One audit action `polygraph_location.changed` for add, edit, off and on (`isActive` is stored as `enabled`); no entity event. Writes are limited to 30 per user per minute                                                                                                                                                                                 |
| UX §11 captures (A2)                     | Places are captures 391–393 (next free numbers), not 416–417                                                                                                                                                                                                                                                                                               |
| §4 stage moves (B3a)                     | Pipeline actions `POLYGRAPH_CONFIRM` (T14) and `POLYGRAPH_REJECT` (T14d), permission `polygraph.review`, guarded by the attempt facts; they are not card actions                                                                                                                                                                                           |
| §7 retake comment (B3a)                  | No column holds it, so it is the purgeable side row (`entity_event_pii`) of `polygraph.retake_requested`, the only polygraph event with `pii`; no reader selects it                                                                                                                                                                                        |
| §7 addressees (B3a)                      | A pass is addressed by `polygraph.reviewed` only; a rejection has no such event, so its `application.stage_changed` names owner, Team Lead and HR of the attempt                                                                                                                                                                                           |
| §10 comments (B3a)                       | Review and retake ≤ 2000, rejection ≤ 500 as other rejections. A missing «Не підтверджено» comment is the schema error on `body.comment`                                                                                                                                                                                                                   |
| §11 retake (B3a)                         | Event and audit subject is the new attempt                                                                                                                                                                                                                                                                                                                 |
| §7 audit label of a return (B3b)         | `polygraph.result_returned` is audited, but it is not in the action catalogue of the audit screen and has no label until D256. The screen shows its unknown-action text                                                                                                                                                                                    |
| §7 audit of a corrected result (B3b)     | `fields` names `file_id` only when the revision has a new file                                                                                                                                                                                                                                                                                             |
| §13 files of B3b                         | `transitions.ts` and `machine.ts` are unchanged: return is an in-place write, as the result is                                                                                                                                                                                                                                                             |
| §10 assign body (R1)                     | `handover?: true` marks the ROLE-06 handover; only with it may an attempt in `PENDING_REVIEW` move. Admin and Head HR only                                                                                                                                                                                                                                 |
| §10, §11 open work (R1)                  | Own route `GET /users/{id}/open-polygraphs` (`polygraph.assign`), so that the applications list and its grants stay unchanged. First 50 by age                                                                                                                                                                                                             |
| §11 ROLE-06 scope (R1)                   | Only attempts of a live application at «Поліграф» block; an attempt left open on a closed application cannot be assigned and does not block (B4 cancels it)                                                                                                                                                                                                |
| §2.4 recreated attempt (B4)              | Emits `polygraph.assigned` (to the HR) and, with a kept time, `polygraph.scheduled` (to the owner); nothing for `UNASSIGNED`                                                                                                                                                                                                                               |
| §2.4 undo, switched-off place (B4)       | The ADR was silent: a future session keeps its place, because the session holds its own copy (D250)                                                                                                                                                                                                                                                        |
| §7 addressees of a close (B4)            | `application.stage_changed` from «Поліграф» or «Офер» names owner, Team Lead and, when an attempt was cancelled, its HR                                                                                                                                                                                                                                    |
| §5 lock order (B4)                       | Move back and undo read the previous attempt HR before the user locks, to lock that user with the actor                                                                                                                                                                                                                                                    |
| §5 `now` after the locks (B4)            | All transitions take `now` after the locks. The 5-second and 7-day undo windows are judged when the request arrives, so a lock wait does not expire an undo                                                                                                                                                                                                |
| §5 loser without read access (B4)        | A command that loses to a write which also removes the caller’s read access answers `STALE_STATE`, as §5 says for confirm against move back; the next request answers 404                                                                                                                                                                                  |
| §9 revision author (U2)                  | A restricted revision also holds `recordedByName` and `recordedByActive`, joined in the same statement, for the file row (STORY-POLY-05-3). Other readers get no revision at all                                                                                                                                                                           |
| §10 calendar file (C1)                   | Own route `GET /polygraphs/{polygraphId}/ics` (`application.read`); the interview route stays for interviews. `SEQUENCE` is the second of `rescheduled_at`, 0 before the first change                                                                                                                                                                      |
| §9 calendar DTO (C1)                     | `CalendarEvent` is a union on `kind`. A session has `polygraphId`, `place` (city and address in one string) the HR (role `HR`) and the active Head HR of the vertical (role `HEAD_HR`, D260) as participants; status is `SCHEDULED`, `NO_SHOW_CANDIDATE` or `COMPLETED`. A tab loaded before C1 rejects a period that holds a session until it is reloaded |
| §9 calendar, earlier attempts (C1)       | A past session of an earlier attempt stays visible in the calendar to every reader of the application (D244)                                                                                                                                                                                                                                               |
| §10, §11 queue (T1)                      | Keyset cursor, 30 rows per page (`nextCursor`), instead of one list of at most 100 rows                                                                                                                                                                                                                                                                    |
| §6 queue and tasks of Admin (T1)         | Only vertical HR and Head HR grants open them; Admin gets no polygraph task and 403 on the queue                                                                                                                                                                                                                                                           |
| UX §11 captures (T1)                     | The home screens of HR and Head HR are captures 416                                                                                                                                                                                                                                                                                                        |

## 15. Differences from `docs/ux/phase-3-4-polygraph.md`

| UX                                      | This ADR                                                                |
| --------------------------------------- | ----------------------------------------------------------------------- |
| Stepper shows the outcome by role       | No result in stepper or board; the card block shows it                  |
| A return has no history text of its own | Own event `polygraph.result_returned`; its history text comes with D256 |

## 16. Risks

### U1 planning read compatibility (POLY-02, D244, D248, D250, D258)

- `GET /applications/{applicationId}/polygraph?includePlanning=true` opts into optional `schedule` and `message`; the default response and the application card projection keep the B5 contract.
- `schedule` contains `locationId`, city, address and scheduled time only when the server exposes `SCHEDULE`, using the existing permission and domain plan. The candidate version remains on the candidate card.
- `message` contains invitation/rescheduled kind, time, city, address and filtered directions only for `polygraph.message` on this application, at «Поліграф», with a future scheduled session and a non-cancelled vacancy. No-show and start-time equality hide it. A saved `rescheduled_at` selects the rescheduled kind.
- Errata (STORY-POLY-02-4): `cancellation.scheduledAt` follows the `message` rule but also covers a cancelled vacancy, where the session can still be cancelled by rejection or withdrawal. The candidate card takes it before the write and shows the approved cancellation text to the actor only; the board reads it when the reject, withdraw or move-back dialog opens, with the Telegram handle from the candidate card read; nothing is stored.
- This read adds no inactive-place picker/write semantics. The existing write allows a switched-off place when its ID matches the attempt's saved `locationId`; other switched-off or missing IDs are refused (D259).

| Risk                                                            | Mitigation                                                                         |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Outcome leaks through one of many readers                       | One `visibleAttempt` and one SQL predicate; snapshot tests                         |
| History reveals a return or correction to ordinary readers      | Apply the scoped exclusion of return and second-file rows before pagination (D258) |
| A PDF opened in a new tab is outside the pdf.js rule of ADR-005 | 60 s URL on the storage origin; security review in B2                              |
| `0046` merged before `0045`                                     | Renumber at merge                                                                  |
| «Офер» is reachable but has no offer screen until 3.5           | Close and move back work (D241)                                                    |
