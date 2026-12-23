# ADR-025 — Pipeline part 3.2: Team Lead interview, reschedule, result, candidate emails

- Status: Proposed (planning only; the owner has not approved the build)
- Date: 2026-12-23
- PRD: PIPE-01/02/04/05/06/07/08, RESCH-01..05, VIS-01..03, HIST-01..03, UI-01/04, PERF-02..05; D7, D177–D179, D182, D186, D187, D193, D196.
- Builds on: ADR-002, 003, 004, 007, 024. Docs to align with the build: `pipeline-state-machine.md`, `erd.md`, `authz-matrix.md`, `architecture.md`, ADR-004 (reminders).

## 1. Context: code state

| Provided by 3.1                                                                                                                                | Where                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Pure machine (`plan`, `availableActions`), transition table                                                                                    | `server/domain/pipeline/{machine,transitions,undo,working-days}.ts`                                                   |
| One write path: idempotency, lock order, version CAS, counters, event, audit, change feed                                                      | `server/services/application-transition.ts`                                                                           |
| `interview` table with `TL_INTERVIEW`, Meet, duration, result and status CHECKs, one open row per application                                  | `server/db/schema.ts`, migration 0035; repository holds screening functions only (`server/repositories/interview.ts`) |
| Permission codes `application.move.tl_interview`, `.interview.manage`, `.interview.reschedule_request`, `.move.polygraph`, `.interview.reject` | `server/authz/permissions.ts` (declared, unused)                                                                      |
| 5-second undo, hand-over finalizer and cron, `runJob`                                                                                          | `services/application-{undo,handover}.ts`, `server/jobs/`                                                             |
| Email transport (Resend, Mailpit), used by auth mail only                                                                                      | `server/integrations/email/{transport,templates}.ts`                                                                  |
| Derived «Мої задачі», board, card pipeline panel, lazy dialog host                                                                             | `repositories/tasks.ts`, `services/candidate-card-pipeline.ts`, `components/candidates/candidate-pipeline-*`          |

| Missing                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------- |
| T08–T10, interview sub-actions, `reschedule_request`, delivery outbox, candidate emails and templates, dispatch cron, calendar, `.ics` |

### 1.1 3.1 code that is wrong once `TL_INTERVIEW` exists (must change)

| File                                                                    | Problem                                                                                                 | Change                                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `repositories/tasks.ts` (`latestSummary`) and the card screening reader | Take the latest `interview.completed`; a TL result under the same type would hide the screening summary | New event type `interview.result_recorded`; `interview.completed` stays screening-only |
| `services/application-move-back.ts`                                     | Always reopens the completed screening                                                                  | Branch on the source stage                                                             |
| `services/application-close.ts`                                         | Cancels only an open screening                                                                          | Cancel any open interview and pending reschedule request                               |
| `services/application-undo.ts`                                          | `tlRejectedAt` set ⇒ clears `tl_decided_*`; wrong for an interview reject (the Accept must survive)     | Clear only when `closed_from_stage = SUBMITTED_TO_TL`                                  |
| same                                                                    | Decider grants and `canUndoClose` know only `tl_decision*`                                              | For `closed_from_stage = TL_INTERVIEW` use `application.interview.reject`              |
| same                                                                    | Restores only a cancelled screening                                                                     | Also restore the TL interview (§4)                                                     |

## 2. Decisions

| #   | Decision                                                                                                                              | Trade-off                                                                                                           | Rejected                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | Reschedule updates the same `interview` row; history is in events. A no-show is final for its row; a new time inserts a new row       | No-show count is a plain row count; differs from the state-machine text «back to SCHEDULED»                         | New row per reschedule (noisy); reopening a no-show row (loses the fact)                      |
| 2   | `application.version` is the only staleness token for every interview write                                                           | Unrelated edits of the application give `STALE_STATE`                                                               | `interview.version`                                                                           |
| 3   | Candidate emails are rows in `notification_delivery` (ERD shape, `notification` table not built), written in the business transaction | One new table now; Phase 5 reuses it                                                                                | Send inside the request (lost on failure, breaks ADR-024 §5.2 rule 5); a queue service (paid) |
| 4   | Reminders are outbox rows with a future `next_attempt_at`; no `interview-reminders` job                                               | Writers cancel rows; correctness does not depend on it because of the send-time guard (§7.3). Deviates from ADR-004 | Window scan every 5 minutes                                                                   |
| 5   | Interview routes live under `/applications/{id}/…` and reuse `applyTransition`                                                        | Long path list                                                                                                      | `/interviews/{id}` writes with a second lock and version scheme                               |

No stack change.

## 3. Transitions and guards

Common: ADR-021 order G0–G6, `expectedVersion`, every success bumps `version`. `stage_entered_at` changes only with the stage.

| Action                      | From → to                                        | Permission               | Data                                                                                | Guards                                                                                                                                   |
| --------------------------- | ------------------------------------------------ | ------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| T08 `SCHEDULE_TL_INTERVIEW` | SUBMITTED_TO_TL → TL_INTERVIEW                   | `move.tl_interview`      | `scheduledAt`, `meetUrl`, `durationMinutes` (45), interviewer = application TL (P1) | `tl_decision = ACCEPTED` (`TL_NOT_ACCEPTED`); vacancy OPEN (`VACANCY_ON_HOLD`/`NOT_OPEN`); TL present; `scheduledAt > now`; Meet pattern |
| T09 `TL_INTERVIEW_PASS`     | TL_INTERVIEW → POLYGRAPH                         | `move.polygraph`         | `feedback` ≥ 10                                                                     | interview SCHEDULED, `scheduled_at ≤ now`, no pending request (`INTERVIEW_NOT_HELD`); vacancy not ON_HOLD                                |
| T10 `TL_INTERVIEW_REJECT`   | TL_INTERVIEW → REJECTED                          | `interview.reject`       | `reasonCode` (default `TL_INTERVIEW_FAILED`), `feedback` ≥ 10                       | as T09 except ON_HOLD is allowed                                                                                                         |
| T23 / T24                   | widened to TL_INTERVIEW                          | existing                 | existing                                                                            | —                                                                                                                                        |
| T25 `MOVE_BACK`             | TL_INTERVIEW → SUBMITTED_TO_TL (`ACCEPTED` kept) | `move_back.recruiting`   | comment                                                                             | —                                                                                                                                        |
| T29 `UNDO_REJECT`           | REJECTED → TL_INTERVIEW                          | decider or `reject.undo` | existing                                                                            | existing                                                                                                                                 |

In place (stage stays `TL_INTERVIEW`):

| Action               | Permission                     | Interview / request                                        | Data                               | Guards                                                |
| -------------------- | ------------------------------ | ---------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| `INTERVIEW_UPDATE`   | `interview.manage`             | SCHEDULED stays; after NO_SHOW inserts a new SCHEDULED row | time, link, duration               | future time; a pending request becomes CANCELLED      |
| `REQUEST_RESCHEDULE` | `interview.reschedule_request` | → RESCHEDULE_PENDING; request PENDING_RECRUITER            | 1–3 future distinct slots, comment | SCHEDULED, not started                                |
| `CONFIRM_RESCHEDULE` | `interview.manage`             | → SCHEDULED; CONFIRMED                                     | `slotIndex`, `meetUrl?`            | PENDING_RECRUITER; slot still future                  |
| `COUNTER_PROPOSE`    | `interview.manage`             | → PENDING_TL                                               | 1–3 slots, comment                 | PENDING_RECRUITER                                     |
| `TL_CONFIRM_COUNTER` | `interview.reschedule_request` | → SCHEDULED; CONFIRMED                                     | `slotIndex`                        | PENDING_TL; slot still future                         |
| `MARK_NO_SHOW`       | `interview.manage`             | → NO_SHOW_CANDIDATE or NO_SHOW_TL; request CANCELLED       | `who`                              | SCHEDULED or RESCHEDULE_PENDING, `scheduled_at ≤ now` |

- The interview reject is a Team Lead rejection: `closed_from_stage`, `tl_rejected_at`, `handover_due_at = now + 5 s`, same finalizer (ADR-024 §6).
- T09 moves the stage only. The `polygraph` table and attempt 1 arrive in 3.4, which backfills applications already at `POLYGRAPH` (see risk R1).
- The derived view «Потрібно перепризначити» = latest non-cancelled TL interview is `NO_SHOW_*`. «Propose rejection» = 2 rows `NO_SHOW_CANDIDATE`.

## 4. Reschedule model, history, undo

| Object                                    | Rule                                                                                                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `interview`                               | One current row; `schedule_revision` +1 on every change of time or link and on restore                                                          |
| `reschedule_request`                      | One pending per interview; a counter-proposal updates the same row                                                                              |
| RESCH-03                                  | Count TL requests by `application_id`; on the 2nd write `interview.reschedule_escalated` with Head Recruiter addressees (delivery Phase 5) (P4) |
| History                                   | Events with old and new time; comments and feedback only in `entity_event_pii`                                                                  |
| Close, withdraw, move back                | Open interview → CANCELLED (`cancelled_at = closed_at`), pending request → CANCELLED, unsent emails → CANCELLED                                 |
| Undo of interview reject                  | COMPLETED/REJECT → SCHEDULED, `result`, `result_recorded_by`, `completed_at` cleared                                                            |
| Undo of plain reject or withdraw (7 days) | Restore the row cancelled at `closed_at`; the request stays CANCELLED; reminders are re-enqueued, no new invitation                             |

The past time of a restored interview is valid: the next step is the result, a no-show or a new time.

## 5. Schema: migration `0039_tl_interview_and_delivery`

0038 belongs to S14. Merge after S14 so journal timestamps stay ascending.

| Object                        | Change                                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `interview`                   | `schedule_revision integer NOT NULL DEFAULT 1 CHECK > 0` (+ UPDATE grant); CHECK: completed `TL_INTERVIEW` has a `result` (verify seed data first)                                                                |
| `reschedule_request` (new)    | ERD §2.3 columns; FKs RESTRICT; CHECK status, `slots`/`counter_slots` are arrays of 1–3, counter present when PENDING_TL, `confirmed_slot_at` when CONFIRMED; partial unique `(interview_id)` pending             |
| `notification_delivery` (new) | ERD §2.5 columns without `notification_id`; `recipient_kind = 'CANDIDATE'` only for now; statuses add `SKIPPED`, `MANUAL_REQUIRED`, `SENT_MANUALLY`; plus `manual_sent_on date`, `manual_by uuid`; `channel text` |
| Grants, RLS                   | `app_rw`: SELECT, INSERT, UPDATE on mutable columns; no DELETE; RLS enabled                                                                                                                                       |
| `params`                      | ids, kind, revision only. No address, name, link or text                                                                                                                                                          |

`dedupe_key` = `candidate:{kind}:{interviewId}:{revision}`; a manual resend adds `:r{n}`.

## 6. Authorization

| Action                                         | Admin               | Head Recruiter      | Recruiter       | Team Lead   | HR, Head HR   | Finance |
| ---------------------------------------------- | ------------------- | ------------------- | --------------- | ----------- | ------------- | ------- |
| Schedule, edit, confirm, counter, no-show      | G                   | V                   | owner           | 403         | 403           | 404     |
| Request reschedule, confirm counter            | G                   | 403                 | 403             | own         | 403           | 404     |
| Pass, Reject (result)                          | G                   | V                   | owner           | own         | 403           | 404     |
| Candidate email: ready text, mark sent, resend | G                   | V                   | owner           | 403         | 403           | 404     |
| Calendar read                                  | G                   | V                   | own and sourced | own         | readable only | 404     |
| Undo interview reject                          | 5 s decider; 7 days | 5 s decider; 7 days | 5 s decider     | 5 s decider | 403           | 404     |

- «On behalf» = actor ≠ `application.team_lead_id` (data, not role). Stored in `result_recorded_by` and the event `onBehalf`. No new code: `move.polygraph` and `interview.reject` already carry owner and vertical scopes.
- Out of scope → 404; sourcer reads, gets 403 on writes; TL floor `max_stage_reached ≥ 3`.
- Email DTOs never return the address. TL sees neither contacts nor email text (D20).
- Feedback visibility follows the screening-notes rule of ADR-024 §7; never to a next Team Lead (D188) (P7).

## 7. Candidate emails

### 7.1 Which email, when

| Kind                                | Trigger                                               | `next_attempt_at`         |
| ----------------------------------- | ----------------------------------------------------- | ------------------------- |
| `SCREENING_INVITE`                  | start screening with a Meet link and a future time    | now                       |
| `TL_INVITE`                         | T08; new time or link (P3)                            | now                       |
| `TL_REMINDER_24H`, `TL_REMINDER_1H` | with each invite revision; not created if already due | start − 24 h, start − 1 h |

No rejection email (D187). Polygraph and offer emails: 3.4, 3.5.

### 7.2 Flow

| Step            | Rule                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enqueue         | Same transaction. No email or no consent → `MANUAL_REQUIRED`                                                                                                                                    |
| First attempt   | `after()` once the commit succeeded                                                                                                                                                             |
| Retry           | Cron `notifications-dispatch` every 5 min: claim ≤ 50 rows `FOR UPDATE SKIP LOCKED`, set a 2-minute lease in `next_attempt_at`, `attempts + 1`, commit, send, record. Backoff; `FAILED` after 8 |
| Provider dedupe | `Idempotency-Key` = delivery id                                                                                                                                                                 |
| Record          | `candidate_email.sent` / `.failed` / `.sent_manually` events (`{kind, interviewId}`), shown in the timeline (PIPE-05)                                                                           |

### 7.3 Send-time guard (otherwise `SKIPPED`)

Interview SCHEDULED (invite) or SCHEDULED without a pending request (reminder); `revision` matches; time in the future; 24 h reminder not sent inside the last hour; application active, vacancy not CANCELLED or deleted; candidate not deleted or purged, has email and consent. Address and template are resolved here. A cancel that lands between claim and send can still deliver one email; accepted.

### 7.4 Sender, free tier, no domain

| Topic              | Design                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pluggable          | `NotificationChannel` of `architecture.md` §6; the `EMAIL` adapter wraps the transport. The transport returns `{ok, messageId, errorCode, retryable}` instead of boolean (auth callers adapted). Local and CI: Mailpit |
| Free tier          | Assumed about 100 per day, 3000 per month, low request rate; verify before build. Send sequentially; a quota error delays the row without spending an attempt; an expired reminder ends `SKIPPED`                      |
| No verified domain | Assumed Resend delivers only to the account owner; verify. Proposed: env `CANDIDATE_EMAIL_ENABLED` (false until DNS is verified) makes every row `MANUAL_REQUIRED` (P2)                                                |
| Manual path        | Server renders subject and text on request; «Позначити як надіслане вручну» with a date → `SENT_MANUALLY`. Works for `MANUAL_REQUIRED` and `FAILED`                                                                    |
| Bounce status      | Resend webhook (ADR-006) is not in 3.2; `SENT` means accepted by the provider                                                                                                                                          |
| PII                | No address, name, body, Meet link or provider response body in logs, rows or events; only delivery id, kind, `last_error_code`. Sentry scrubbing as ADR-006                                                            |
| Merge, delete      | `candidate-merge` repoints `recipient_candidate_id`; candidate delete cancels pending rows                                                                                                                             |

## 8. Concurrency

| Case                                      | Result                                                                                                                                                                                                                                                    |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lock order                                | Unchanged (users → candidate → vacancy `FOR SHARE` → application `FOR UPDATE`). Interview and request rows are written only under the application lock                                                                                                    |
| Dispatcher                                | Locks delivery rows only, holds no lock while sending                                                                                                                                                                                                     |
| Two writers                               | Second gets 409 `STALE_STATE`                                                                                                                                                                                                                             |
| Retry after lost response                 | Idempotency key replay; operations `application.{schedule_tl_interview,tl_interview_pass,tl_interview_reject,interview_update,reschedule_request,reschedule_confirm,reschedule_counter,reschedule_accept_counter,no_show}`, `delivery.{mark_sent,resend}` |
| Vacancy delete/move (S14, ADR-024 §19)    | `TL_INTERVIEW` has rank 4, so delete is blocked. Both lock the vacancy, so T08 serializes with delete; the loser gets `STALE_STATE` or a blocked delete                                                                                                   |
| Moved back to IN_WORK, then vacancy moved | Cancelled TL rows travel with the application; unsent emails are already cancelled; screening rows render at send time                                                                                                                                    |
| Vacancy ON_HOLD                           | T08, T09 refused; reject, withdraw, move back, T10, no-show allowed; reschedule actions and reminders: P5                                                                                                                                                 |
| Vacancy CANCELLED                         | Forward actions refused; emails skipped by the guard                                                                                                                                                                                                      |
| Team Lead change (D189)                   | Already blocked from SUBMITTED_TO_TL on                                                                                                                                                                                                                   |
| Undo vs finalizer                         | As ADR-024 §6                                                                                                                                                                                                                                             |

## 9. Events, audit, change feed

| Event                                                                             | Payload (`v:1`)                                                                                          | pii      |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------- |
| `application.stage_changed`                                                       | `via` adds `SCHEDULE_TL_INTERVIEW`, `TL_INTERVIEW_PASS`, `TL_INTERVIEW_REJECT`; `onBehalf`, `reasonCode` | comment  |
| `interview.scheduled`, `.updated`                                                 | `kind, interviewId, scheduledAt, previousAt?`                                                            | —        |
| `interview.result_recorded`                                                       | `interviewId, result, onBehalf`                                                                          | feedback |
| `interview.reschedule_requested`, `.reschedule_answered`, `.reschedule_escalated` | `interviewId, slots/outcome`; addressees (D93)                                                           | comment  |
| `interview.no_show`                                                               | `interviewId, who`                                                                                       | —        |
| `candidate_email.{sent,failed,sent_manually}`                                     | `kind, interviewId`                                                                                      | —        |

- All new types join the allowlist and card Zod union (`lib/candidate-history.ts`); one stage change = one stage row.
- Audit: stage change as today; in-place actions get their own actions (widen `inPlaceAudit`, add viewer labels).
- `emitChange` on every write and delivery status change (`kind: interview_changed`, vertical topic); client invalidates application, board, candidate, timeline, `tasks/me`, `calendar`.

## 10. «Мої задачі», board, calendar

| Task                                | For   | Source                                          |
| ----------------------------------- | ----- | ----------------------------------------------- |
| Result of the interview             | TL    | SCHEDULED, ended                                |
| «Позначте явку» (start + 2 h, D186) | owner | SCHEDULED, `scheduled_at + 2 h ≤ now`           |
| Reschedule request                  | owner | request PENDING_RECRUITER                       |
| Counter-proposal                    | TL    | request PENDING_TL                              |
| «Потрібно перепризначити»           | owner | latest TL row NO_SHOW                           |
| Send the letter manually            | owner | `MANUAL_REQUIRED` or `FAILED`, interview future |
| «Зафіксовано за вас» (result)       | TL    | `result_recorded_by ≠ team_lead_id`, 3 days     |
| Schedule the interview              | owner | SUBMITTED_TO_TL, ACCEPTED (P6)                  |

- Arms join `interview` by partial indexes; existing caps and one `UNION ALL` statement stay.
- Board: drop ACCEPTED card on TL_INTERVIEW opens schedule; drop on POLYGRAPH opens Pass; back opens move-back. Card chip: time, «Перенесення очікує», «Потрібно перепризначити».
- Calendar (ADR-024 assigns it to 3.2; D177, UI-04): `/calendar`, read-only, range ≤ 42 days, ≤ 500 rows, interviews only until 3.4. «Додати в календар» = `.ics` download for staff (P9).

## 11. API (`/api/v1`, Zod `.strict()`, `Idempotency-Key` on writes)

| Method and path                                                                                                          | Note                         |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| POST `/applications/{id}/schedule-tl-interview`                                                                          | T08                          |
| POST `/applications/{id}/interview-pass`, `/interview-reject`                                                            | T09, T10                     |
| POST `/applications/{id}/interview-update`, `/interview-no-show`                                                         |                              |
| POST `/applications/{id}/reschedule-request`, `/reschedule-confirm`, `/reschedule-counter`, `/reschedule-accept-counter` |                              |
| existing `reject`, `withdraw`, `move-back`, `undo-close`                                                                 | widened                      |
| GET `/applications/{id}/candidate-emails`                                                                                | status list, no address      |
| GET `…/candidate-emails/{deliveryId}/text`, POST `…/mark-sent`, `…/resend`                                               | manual path                  |
| GET `/calendar?from&to`, GET `/interviews/{id}/ics`                                                                      | scoped by `application.read` |
| GET `/api/cron/notifications-dispatch`                                                                                   | `CRON_SECRET`, 404 otherwise |

## 12. Hot paths and indexes

| Query                                                         | Index                                                                                                     | Expected plan                                                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Card (current TL interview, pending request, last deliveries) | `interview_application_idx`; pending partial unique; `delivery (entity_type, entity_id, created_at DESC)` | 3 lateral index scans inside the existing card statement; no new round-trip                                 |
| Calendar                                                      | new `interview (scheduled_at, id) WHERE status <> 'CANCELLED'` (replaces IDX-36b)                         | range index scan → application PK; narrow scopes start from owner or TL index → `interview_application_idx` |
| Dispatch claim                                                | `delivery (next_attempt_at) WHERE status IN ('PENDING','RETRY')`                                          | index scan, LIMIT 50                                                                                        |
| Tasks arms                                                    | calendar index; request partial index by status; `reschedule_request (application_id)`                    | no sequential scan at 50k                                                                                   |

- Writes answer within PERF-02; no network send inside a request's transaction or response path.
- Plans are proven by EXPLAIN tests on the perf seed before merge.

## 13. Bundle limits

Routes 180000 B; candidate card 185000 B (`scripts/client-size-config.mjs`), card now about 182.8 kB, so about 2.2 kB headroom.

- New `components/interviews/interview-dialog-host.tsx`, loaded by `import()` on click; each dialog is its own chunk. Do not add the kinds to the static imports of `pipeline-dialog.tsx` (also imported by `components/home/task-decision.tsx`).
- Interview block and email status go inside the already lazy `candidate-pipeline-panel`, as a lazy sub-chunk.
- Card view gains only kind names and the loader. Date and time input: native controls, no picker library.
- Calendar: own route, agenda/week list, no calendar library, ≤ 180000 B.
- Measure after U1 (copy in `uk.json` also counts where it is bundled); over budget → split, do not raise the limit.

## 14. Slice plan

| #   | Slice                                                         | Main files                                                                                                                                                            | After      | Parallel with |
| --- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------- |
| D1  | Migration 0039, schema, seed, EXPLAIN                         | `server/db/{schema.ts,migrations,seed}`                                                                                                                               | S14 merged | M1, E1        |
| M1  | Domain table, guards, slots, reminder times (pure)            | `server/domain/pipeline/*`, `server/domain/notification/*`, `lib/schemas`                                                                                             | —          | D1, E1        |
| E1  | Transport outcome, channel, templates, flag                   | `server/integrations/email/*`, `server/services/notification/{types,catalog}.ts`, `lib/env.ts`, `messages/uk.json` (email)                                            | —          | D1, M1        |
| B1  | T08–T10, widened close, move back, undo, events, authz (§1.1) | `server/services/application-{transition,interview,close,move-back,undo}*.ts`, `repositories/interview.ts`, `server/authz/*`, `server/events`, routes                 | D1, M1     | E2            |
| E2  | Outbox repository, enqueue, dispatcher, cron, manual routes   | `repositories/notification-delivery.ts`, `services/notification/*`, `server/jobs/notifications-dispatch.ts`, `app/api/cron`, `vercel.json`, merge/delete repositories | D1, E1     | B1            |
| B2  | Reschedule and no-show services and routes                    | `services/application-reschedule.ts`, `repositories/reschedule.ts`, routes                                                                                            | B1         | R1            |
| W1  | Enqueue hooks in B1, B2, start-screening                      | interview and screening services                                                                                                                                      | B2, E2     | R1            |
| R1  | Card DTO, history allowlist, board sub-state                  | `candidate-card-pipeline.ts`, `repositories/candidate-card*.ts`, `application-board*`, `lib/candidate-history*.ts`                                                    | B1         | B2            |
| T1  | Tasks arms                                                    | `repositories/tasks.ts`, `authz/task-scope.ts`, `lib/schemas/tasks.ts`                                                                                                | B2, E2     | R1            |
| U1  | Card dialogs and interview panel                              | `components/interviews/*`, `candidate-pipeline-*`, `messages/uk.json`                                                                                                 | R1, B2     | C1            |
| U2  | Email status and manual path on card                          | `components/interviews/*`                                                                                                                                             | U1, W1     | C1            |
| U3  | Board drops, home task rows                                   | `components/{applications,home}/*`                                                                                                                                    | U1, T1     | C1            |
| C1  | Calendar API, page, `.ics`, nav                               | `app/(dashboard)/calendar`, `services/calendar.ts`, `repositories/calendar.ts`, `lib/nav.ts`                                                                          | D1         | U1–U3         |

- One migration owner (D1). `messages/uk.json`, `server/events/index.ts` and `permissions.ts` are shared: merge those slices in order E1 → B1 → B2 → W1.
- Every slice: tests → code review. Security review: B1, B2, E2, R1, C1. Performance: D1, T1, U1, C1. QA screenshots: U1–U3, C1; a shared screen change runs all its E2E specs.

## 15. Test plan

| Layer       | Cases                                                                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | Every row of §3 allowed and refused; time boundaries at start, start + 2 h, −24 h, −1 h, Kyiv DST; slot rules; on-behalf; second no-show; undo matrix per `closed_from_stage`; guard of §7.3 |
| Authz       | §6 per role: allowed and denied, other vertical 404, sourcer 403, TL below floor 404; `can()` = `scopeWhere()` contract; DTOs without address, TL without email text                         |
| Integration | Counters = recount; idempotency replay and hash mismatch; summary survives a TL result; move back and undo from TL_INTERVIEW; partial uniques                                                |
| Concurrency | confirm vs no-show; Pass vs request; T08 vs vacancy delete; two dispatchers (one send); cancel vs claim; finalize vs undo                                                                    |
| Email       | Mailpit: invite, reschedule, reminders with injected clock, skip cases, retry, quota, no consent, flag off; log scan for PII                                                                 |
| API, E2E    | OpenAPI, Postman/Newman; schedule → reschedule → result per Recruiter and TL, HR denied; mobile TL flow; screenshots roles × themes × viewports                                              |
| Perf        | EXPLAIN of §12, bundle check, tasks and calendar timing on perf seed                                                                                                                         |

## 16. Risks

| #   | Risk                                                                                              | Mitigation                                                                                |
| --- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| R1  | After Pass an application sits at POLYGRAPH with no actions until 3.4 (T23b, T24, T25b not built) | Owner choice P10; recommend shipping 3.4 next                                             |
| R2  | No domain: emails do not reach candidates                                                         | Flag and manual path; decide the domain before release                                    |
| R3  | `*/5` cron needs Vercel Pro or an external scheduler (ADR-004); late reminders until then         | Verify the plan; `after()` covers invitations                                             |
| R4  | Card bundle headroom about 2.2 kB                                                                 | §13; measure in U1                                                                        |
| R5  | 3.1 readers assume screening only                                                                 | §1.1 with regression tests in B1                                                          |
| R6  | Free-tier daily cap shared with login emails                                                      | Alert on quota errors; login mail is not queued behind candidate mail, but shares the cap |
| R7  | Seeded `TL_INTERVIEW` and later applications lack interview rows                                  | D1 seed                                                                                   |

## 17. Product questions (not decided; the design assumes the default)

| #   | Question                                                                                       | Default assumed here                       |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| P1  | May the recruiter choose an interviewer other than the vacancy's Team Lead?                    | No                                         |
| P2  | With no verified domain: manual mode for all letters? Sender address, sender name, reply-to?   | Manual mode                                |
| P3  | Send a new invitation after a reschedule, and a notice when an interview is cancelled?         | New invitation yes; no cancellation notice |
| P4  | RESCH-03 «second request for the same candidate»: per application or across applications?      | Per application                            |
| P5  | Vacancy ON_HOLD: may the interview be rescheduled, and do reminders still go?                  | No reschedule; reminders still go          |
| P6  | Add the task «Призначте співбесіду» after Accept?                                              | Yes                                        |
| P7  | Who reads the Team Lead's feedback?                                                            | Same readers as screening notes            |
| P8  | Can a screening be rescheduled, and is an invitation sent if the link is added only at submit? | Out of 3.2; no                             |
| P9  | Calendar and `.ics` inside 3.2? Attach `.ics` to the candidate letter?                         | Calendar in 3.2; no attachment             |
| P10 | Release Pass before the polygraph part exists?                                                 | Release together with or just before 3.4   |
