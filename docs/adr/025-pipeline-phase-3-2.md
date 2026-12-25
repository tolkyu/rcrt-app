# ADR-025 — Pipeline part 3.2: Team Lead interview, reschedule, result, candidate emails

- Status: Accepted (owner approved Q-222…Q-240 and the start of the build on 2026-12-23; recorded as D200; Q-241…Q-247 and the follow-ups approved the same day, D202)
- Date: 2026-12-23
- PRD: PIPE-01/02/04..08, RESCH-01..05, VIS-01..03, HIST-01..03, UI-01/04, PERF-02..05; D7, D177–D179, D182, D186, D187, D193, D196, D200, D202.
- **Replaced by D209 (2026-12-24):** the app sends no letters to candidates. §7 (except the cancellation text and the staff calendar file), the letter rows of §14 and §15 (E1a, E1b, E2a, E2b, E2c, W1, U2) and every other mention of candidate letters or reminders are history. The table `notification_delivery` stays; nothing writes to it.
- Builds on: ADR-002, 003, 004, 007, 024. Stories: `docs/stories/phase-3-2.md`. Copy: D200, D202. UX: `docs/ux/phase-3-2-interview.md`, `docs/ux/wireframes/calendar.md`.
- Docs to align during the build: `pipeline-state-machine.md`, `erd.md`, `authz-matrix.md`, `architecture.md`, ADR-004.

## 1. Context: code state

| Provided by 3.1                                                                                                                                                               | Where                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Pure machine (`plan`, `availableActions`), transition table                                                                                                                   | `server/domain/pipeline/{machine,transitions,undo,working-days}.ts`                                          |
| One write path: idempotency, lock order, version CAS, counters, event, audit, change feed                                                                                     | `server/services/application-transition.ts`                                                                  |
| `interview` table with `TL_INTERVIEW`, Meet, duration, result and status CHECKs, one open row per application                                                                 | `server/db/schema.ts`, migration 0035; `server/repositories/interview.ts` holds screening functions only     |
| Permission codes `application.move.tl_interview`, `.interview.manage`, `.interview.reschedule_request`, `.move.polygraph`, `.interview.reject`, `.reject.hr`, `.move_back.hr` | `server/authz/permissions.ts` (declared, unused)                                                             |
| 5-second undo, hand-over finalizer, `runJob`, cron auth                                                                                                                       | `services/application-{undo,handover}.ts`, `server/jobs/`, `server/security/cron-auth.ts`                    |
| Email transport (Resend, Mailpit), used by login mail only                                                                                                                    | `server/integrations/email/{transport,templates}.ts`                                                         |
| Derived «Мої задачі», board, card pipeline panel, lazy dialog host                                                                                                            | `repositories/tasks.ts`, `services/candidate-card-pipeline.ts`, `components/candidates/candidate-pipeline-*` |

Missing: T08–T10, interview sub-actions, actions at `POLYGRAPH`, `reschedule_request`, delivery outbox, candidate emails, dispatch cron, calendar, `.ics`.

### 1.1 3.1 code that is wrong once 3.2 stages are live (must change)

| File                                                                                    | Problem                                                                                             | Change                                                                                 | Slice    |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| `repositories/tasks.ts` (`latestSummary`), `repositories/candidate-card-application.ts` | Read the latest `interview.completed`; a TL result under that type would hide the screening summary | TL result uses `interview.result_recorded`; `interview.completed` stays screening-only | B1c      |
| `services/application-move-back.ts`                                                     | Always reopens the completed screening; one permission                                              | Branch on source stage (§4); permission by source stage                                | B1a      |
| `services/application-close.ts`                                                         | Cancels only an open screening                                                                      | Cancel any open interview, pending request, unsent emails                              | B1a, W1  |
| `services/application-undo.ts`                                                          | `tlRejectedAt` set ⇒ clears `tl_decided_*`; an interview reject must keep the Accept                | Clear only when `closed_from_stage = SUBMITTED_TO_TL`                                  | B1a      |
| same                                                                                    | Decider grants and `canUndoClose` know only `tl_decision*`                                          | For `closed_from_stage = TL_INTERVIEW` use `application.interview.reject`              | B1a      |
| same                                                                                    | Restores only a cancelled screening                                                                 | Also restore the TL interview                                                          | B1a      |
| `domain/pipeline/transitions.ts`                                                        | One permission per action                                                                           | `permissionFrom` per source stage (§ M1a)                                              | M1a      |
| `domain/pipeline/machine.ts` (`vacancyRefusal`)                                         | Move back from SUBMITTED_TO_TL ignores a CANCELLED vacancy (shipped 3.1 behaviour, D194 (8))        | Refused with `VACANCY_NOT_OPEN` (D202 (1))                                             | M1c      |
| `domain/pipeline/machine.ts` (`stageRefusal`)                                           | An open request blocks Pass and Not pass after the start                                            | The result is allowed; the service closes the request (D202 (7))                       | M1c, B1c |
| `vercel.json`                                                                           | `handover-finalize` every 5 min fails a Vercel Hobby deployment                                     | Move to pg_cron; keep a daily entry as backstop (§7.5)                                 | E2b      |
| `GET /rejection-reasons`                                                                | Audiences `RECRUITER`, `TEAM_LEAD` only                                                             | Add `TL_INTERVIEW` and `HR`                                                            | B1c, B1a |

## 2. Decisions

| #   | Decision                                                                                                                        | Trade-off                                                                                   | Rejected                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | Reschedule updates the same `interview` row; history is in events. A no-show is final for its row; a new time inserts a new row | No-show count is a plain row count; differs from the state-machine text «back to SCHEDULED» | New row per reschedule; reopening a no-show row              |
| 2   | `application.version` is the only staleness token for every interview write                                                     | Unrelated application edits give `STALE_STATE`                                              | `interview.version`                                          |
| 3   | Candidate emails are `notification_delivery` rows written in the business transaction                                           | One table now; Phase 5 reuses it                                                            | Send inside the request; a paid queue                        |
| 4   | Reminders are outbox rows with a future `next_attempt_at`; no `interview-reminders` job                                         | Writers cancel rows; the send-time guard keeps it correct. Deviates from ADR-004            | Window scan                                                  |
| 5   | Interview routes live under `/applications/{id}/…` and reuse `applyTransition`                                                  | Longer path list                                                                            | `/interviews/{id}` writes with a second lock scheme          |
| 6   | 5-minute jobs are triggered by Supabase `pg_cron` + `pg_net`, not `vercel.json`                                                 | A call can be lost silently; the job is state-based and catches up                          | Vercel Pro now (paid); external scheduler stays the fallback |

No stack change.

## 3. Transitions and guards

Order G0–G6 of ADR-021, `expectedVersion`, every success bumps `version`. `stage_entered_at` changes only with the stage.

### 3.1 Stage changes

| Action                      | From → to                            | Permission               | Data                                                                                                               | Guards                                                                                                                                                      |
| --------------------------- | ------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T08 `SCHEDULE_TL_INTERVIEW` | SUBMITTED_TO_TL → TL_INTERVIEW       | `move.tl_interview`      | `scheduledAt`, `meetUrl`, `durationMinutes` (45)                                                                   | `tl_decision = ACCEPTED` (`TL_NOT_ACCEPTED`); vacancy OPEN; TL present; time in future. Interviewer is always the application's Team Lead; no overlap check |
| T09 `TL_INTERVIEW_PASS`     | TL_INTERVIEW → POLYGRAPH             | `move.polygraph`         | `feedback` 10–2000                                                                                                 | interview SCHEDULED or RESCHEDULE_PENDING, and started (`INTERVIEW_NOT_HELD`); vacancy OPEN                                                                 |
| T10 `TL_INTERVIEW_REJECT`   | TL_INTERVIEW → REJECTED              | `interview.reject`       | `reasonCode` ∈ `TL_INTERVIEW_FAILED` (default), `SALARY_MISMATCH`, `OTHER`; `feedback` 10–2000 (it is the comment) | as T09, any vacancy status                                                                                                                                  |
| T23 reject                  | TL_INTERVIEW → REJECTED              | `reject.recruiting`      | as 3.1                                                                                                             | —                                                                                                                                                           |
| T23b reject                 | POLYGRAPH → REJECTED                 | `reject.hr`              | reason, comment                                                                                                    | —                                                                                                                                                           |
| T24 withdraw                | TL_INTERVIEW, POLYGRAPH → WITHDRAWN  | `withdraw`               | as 3.1                                                                                                             | —                                                                                                                                                           |
| T25 move back               | TL_INTERVIEW → SUBMITTED_TO_TL       | `move_back.recruiting`   | comment                                                                                                            | vacancy not CANCELLED                                                                                                                                       |
| T25 move back (3.1 row)     | SUBMITTED_TO_TL → IN_WORK            | `move_back.recruiting`   | comment                                                                                                            | vacancy not CANCELLED (new in 3.2)                                                                                                                          |
| T25b move back              | POLYGRAPH → TL_INTERVIEW             | `move_back.hr`           | comment                                                                                                            | vacancy not CANCELLED                                                                                                                                       |
| T29 undo                    | REJECTED → TL_INTERVIEW or POLYGRAPH | decider or `reject.undo` | as 3.1                                                                                                             | as 3.1                                                                                                                                                      |

- T10 is a Team Lead rejection: `tl_rejected_at`, `handover_due_at = now + 5 s`, same finalizer (ADR-024 §6). Other rejects have no hand-over.
- T09, T10 and `MARK_NO_SHOW` after the start close an open reschedule request in the same transaction (D202 (7)): request `CANCELLED`, `closed_reason` `CLOSED` (result) or `NO_SHOW`, history row `interview.reschedule_answered` with `outcome` `CLOSED_BY_RESULT` or `CLOSED_BY_NO_SHOW`. T10 and the no-show do this on any vacancy status, CANCELLED included; T09 stays refused there.
- T09 moves the stage only. 3.4 creates the `polygraph` table and backfills attempt 1 for applications at `POLYGRAPH`.

### 3.2 In place

| Action                                          | Stage        | Permission                     | Effect                                                                                                                                                                              | Data                                      | Guards                                                                                                                               |
| ----------------------------------------------- | ------------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `CHANGE_SCREENING` («Змінити скринінг-дзвінок») | IN_WORK      | `interview.manage`             | SCHEDULED screening updated                                                                                                                                                         | `scheduledAt?`, `meetUrl?` (at least one) | past time allowed (D196)                                                                                                             |
| `INTERVIEW_UPDATE`                              | TL_INTERVIEW | `interview.manage`             | new time: SCHEDULED, a pending request closes; link or duration only: request and RESCHEDULE_PENDING stay (RESCH-05, D200-10, D200-11); after a no-show inserts a new SCHEDULED row | time, link, duration                      | new time in future; a SCHEDULED or pending row must not have started (`INTERVIEW_ALREADY_STARTED`): after the start only via no-show |
| `REQUEST_RESCHEDULE`                            | TL_INTERVIEW | `interview.reschedule_request` | interview → RESCHEDULE_PENDING; request PENDING_RECRUITER                                                                                                                           | 1–3 distinct future slots, comment 1–500  | interview not started; status SCHEDULED, or request PENDING_TL (old request closes `SUPERSEDED`, a new one is counted)               |
| `CONFIRM_RESCHEDULE`                            | TL_INTERVIEW | `interview.manage`             | → SCHEDULED; CONFIRMED                                                                                                                                                              | `slotIndex`, `meetUrl?`                   | PENDING_RECRUITER; slot in future                                                                                                    |
| `COUNTER_PROPOSE`                               | TL_INTERVIEW | `interview.manage`             | → PENDING_TL                                                                                                                                                                        | 1–3 slots, comment 1–500                  | PENDING_RECRUITER                                                                                                                    |
| `TL_CONFIRM_COUNTER`                            | TL_INTERVIEW | `interview.reschedule_request` | → SCHEDULED; CONFIRMED                                                                                                                                                              | `slotIndex`                               | PENDING_TL; slot in future                                                                                                           |
| `MARK_NO_SHOW`                                  | TL_INTERVIEW | `interview.manage`             | → NO_SHOW_CANDIDATE or NO_SHOW_TL; request closes                                                                                                                                   | `who`                                     | SCHEDULED or pending, started. TL interview only                                                                                     |

- A person who is the Team Lead and also manages the application may answer an own request: the direct time change is already allowed to that person.
- A request cannot be withdrawn. While pending, the old time stays valid; an unanswered request survives that time.
- «Потрібно перепризначити» = latest non-cancelled TL interview is `NO_SHOW_*`. Second candidate no-show proposes rejection with `CANDIDATE_UNRESPONSIVE`; nothing closes by itself.
- The candidate no-show count is per candidate within the vertical of the application, for every caller, Admin included (a transferred candidate keeps the old no-shows out, D146). It can include a colleague's application in the same vertical.
- RESCH-03: TL requests are counted per application; from the second (per application), write `interview.reschedule_escalated` with Head Recruiter addressees.

### 3.3 Vacancy status

| Action                                                 | OPEN | ON_HOLD           | CANCELLED          | FILLED             |
| ------------------------------------------------------ | ---- | ----------------- | ------------------ | ------------------ |
| T08, T09                                               | yes  | `VACANCY_ON_HOLD` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` |
| Screening change, interview update, reschedule actions | yes  | yes               | `VACANCY_NOT_OPEN` | yes                |
| No-show, T10, reject, withdraw                         | yes  | yes               | yes                | yes                |
| T25 from any stage, T25b                               | yes  | yes               | `VACANCY_NOT_OPEN` | yes                |
| New invitation or change letter                        | yes  | no                | no                 | yes                |
| Reminders                                              | yes  | no                | no                 | yes                |

The card shows a warning on ON_HOLD and CANCELLED. The table is one function, `vacancyPolicy` (§14.1), used by the machine. The two letter rows are replaced by D209: it has no letter flags.

## 4. History and undo of interview rows

| Event on the application                 | Interview rows                                                                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Reject or withdraw                       | Open interview → CANCELLED (`cancelled_at = closed_at`), request closes `CLOSED`. No letter; the recruiter sees a ready text |
| Move back TL_INTERVIEW → SUBMITTED_TO_TL | Same cancellation; `tl_decision = ACCEPTED` stays                                                                            |
| Move back SUBMITTED_TO_TL → IN_WORK      | 3.1: screening reopened                                                                                                      |
| Move back POLYGRAPH → TL_INTERVIEW       | Latest completed TL interview → SCHEDULED; `result`, `result_recorded_by`, `result_recorded_for`, `completed_at` cleared     |
| Undo of T10                              | Same reopening                                                                                                               |
| Undo of reject or withdraw               | Restore the row cancelled at `closed_at`; request stays closed                                                               |

After a restore, `schedule_revision + 1`; nothing is sent (D209). A restored time in the past stays past: the recruiter records a result or a no-show; a new time only through a no-show (D202 (5)).

## 5. Schema: migration `0039_tl_interview_and_delivery` (slice D1a)

0038 belongs to S14. `schema.ts` can be written now; generate the migration after S14 is merged so journal timestamps stay ascending.

### 5.1 `interview`

| Change                               | Definition                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Column                               | `schedule_revision integer NOT NULL DEFAULT 1`, CHECK `interview_revision_chk` (`> 0`); +1 only on a change of time or link and on restore |
| CHECK `interview_tl_result_chk`      | `kind <> 'TL_INTERVIEW' OR status <> 'COMPLETED' OR result IS NOT NULL` (count violating rows first)                                       |
| Index `interview_calendar_idx`       | `(scheduled_at, id) WHERE status <> 'CANCELLED'`                                                                                           |
| Grant                                | UPDATE (`schedule_revision`) to `app_rw`                                                                                                   |
| Unique `interview_id_application_uq` | `(id, application_id)`, target of the composite FK of §5.2                                                                                 |

### 5.2 `reschedule_request` (new, one row per Team Lead request)

| Column                     | Type                           | Null | Default               |
| -------------------------- | ------------------------------ | ---- | --------------------- |
| `id`                       | uuid PK                        | no   | `gen_random_uuid()`   |
| `interview_id`             | uuid, composite FK below       | no   |                       |
| `application_id`           | uuid FK `application` RESTRICT | no   |                       |
| `requested_by`             | uuid FK `app_user` RESTRICT    | no   |                       |
| `status`                   | text                           | no   | `'PENDING_RECRUITER'` |
| `slots`                    | jsonb (`[{"startsAt": iso}]`)  | no   |                       |
| `counter_slots`            | jsonb                          | yes  |                       |
| `confirmed_slot_at`        | timestamptz                    | yes  |                       |
| `answered_by`              | uuid FK `app_user` RESTRICT    | yes  |                       |
| `answered_at`              | timestamptz                    | yes  |                       |
| `closed_reason`            | text                           | yes  |                       |
| `created_at`, `updated_at` | timestamptz                    | no   | `now()`               |

| Constraint                                    | Rule                                                                                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `reschedule_request_interview_application_fk` | `(interview_id, application_id)` → `interview (id, application_id)` RESTRICT: a request belongs to the application of its interview |
| `reschedule_status_chk`                       | `PENDING_RECRUITER`, `PENDING_TL`, `CONFIRMED`, `CANCELLED`                                                                         |
| `reschedule_slots_chk`, `_counter_chk`        | `CASE WHEN jsonb_typeof(x) = 'array' THEN jsonb_array_length(x) BETWEEN 1 AND 3 ELSE false END`; counter may be null                |
| `reschedule_pending_tl_chk`                   | `status <> 'PENDING_TL' OR counter_slots IS NOT NULL`                                                                               |
| `reschedule_confirmed_chk`                    | `(status = 'CONFIRMED') = (confirmed_slot_at IS NOT NULL)`                                                                          |
| `reschedule_closed_chk`                       | `(status = 'CANCELLED') = (closed_reason IS NOT NULL)`; reasons `SUPERSEDED`, `TIME_CHANGED`, `NO_SHOW`, `CLOSED`                   |
| `reschedule_pending_uq`                       | unique `(interview_id) WHERE status IN ('PENDING_RECRUITER','PENDING_TL')`                                                          |
| `reschedule_pending_idx`                      | `(application_id) WHERE status IN ('PENDING_RECRUITER','PENDING_TL')`                                                               |
| `reschedule_application_idx`                  | `(application_id, created_at)`                                                                                                      |

`answered_by` and `answered_at` keep the last answer: a Team Lead who accepts a counter-proposal overwrites those of the recruiter.

Comments live in `entity_event_pii`. Grants: SELECT, INSERT, UPDATE on `status, counter_slots, confirmed_slot_at, answered_by, answered_at, closed_reason, updated_at`.

### 5.3 `notification_delivery` (new)

| Column                                   | Type                             | Null | Default             |
| ---------------------------------------- | -------------------------------- | ---- | ------------------- |
| `id`                                     | uuid PK                          | no   | `gen_random_uuid()` |
| `type`                                   | text                             | no   |                     |
| `channel`                                | text (no value CHECK: pluggable) | no   | `'EMAIL'`           |
| `recipient_kind`                         | text `USER`/`CANDIDATE`          | no   |                     |
| `recipient_user_id`                      | uuid FK `app_user`               | yes  |                     |
| `recipient_candidate_id`                 | uuid FK `candidate`              | yes  |                     |
| `entity_type`, `entity_id`               | text, uuid                       | no   |                     |
| `application_id`                         | uuid FK `application`            | no   |                     |
| `revision`                               | integer                          | no   |                     |
| `params`                                 | jsonb (ids and enums only)       | no   | `'{}'`              |
| `status`                                 | text                             | no   | `'PENDING'`         |
| `reason_code`                            | text                             | yes  |                     |
| `attempts`                               | smallint                         | no   | `0`                 |
| `next_attempt_at`                        | timestamptz                      | yes  |                     |
| `provider_message_id`, `last_error_code` | text                             | yes  |                     |
| `dedupe_key`                             | text                             | no   |                     |
| `manual_sent_on`                         | date                             | yes  |                     |
| `manual_by`                              | uuid FK `app_user`               | yes  |                     |
| `sent_at`                                | timestamptz                      | yes  |                     |
| `created_at`, `updated_at`               | timestamptz                      | no   | `now()`             |

| Constraint               | Rule                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `delivery_status_chk`    | `PENDING`, `RETRY`, `SENT`, `DELIVERED`, `BOUNCED`, `FAILED`, `CANCELLED`, `SKIPPED`, `MANUAL_REQUIRED`, `SENT_MANUALLY`                                     |
| `delivery_recipient_chk` | kind matches exactly one id column                                                                                                                           |
| `delivery_due_chk`       | `(status IN ('PENDING','RETRY')) = (next_attempt_at IS NOT NULL)`                                                                                            |
| `delivery_manual_chk`    | `(status = 'SENT_MANUALLY') = (manual_sent_on IS NOT NULL)` and `= (manual_by IS NOT NULL)`                                                                  |
| `delivery_attempts_chk`  | 0–8                                                                                                                                                          |
| Unique                   | `dedupe_key`; `provider_message_id` where not null                                                                                                           |
| Indexes                  | `(next_attempt_at) WHERE status IN ('PENDING','RETRY')`; `(application_id, created_at DESC)`; `(recipient_candidate_id) WHERE status IN ('PENDING','RETRY')` |

Grants: SELECT, INSERT, UPDATE on `status, reason_code, attempts, next_attempt_at, provider_message_id, last_error_code, manual_sent_on, manual_by, sent_at, recipient_candidate_id, updated_at`. No DELETE; RLS enabled on both new tables.

D1a files: `server/db/schema.ts`, `server/db/migrations/0039_*.sql` + meta, `lib/interview-options.ts` (status, reason and kind constants), `tests/integration/tl-interview-schema.test.ts` (each constraint, grants, rollback).

## 6. Authorization

| Action                                                             | Admin                      | Head Recruiter | Recruiter       | Team Lead | Head HR           | HR                | Finance |
| ------------------------------------------------------------------ | -------------------------- | -------------- | --------------- | --------- | ----------------- | ----------------- | ------- |
| Schedule; change screening or interview; confirm, counter; no-show | G                          | V              | owner           | 403       | 403               | 403               | 404     |
| Request reschedule; confirm counter                                | G                          | 403            | 403             | own       | 403               | 403               | 404     |
| Pass, Not pass                                                     | G                          | V              | owner           | own       | 403               | 403               | 404     |
| Reject at TL_INTERVIEW                                             | G                          | V              | owner           | 403       | 403               | 403               | 404     |
| Reject at POLYGRAPH (`reject.hr`)                                  | G                          | V              | 403             | 403       | V                 | V                 | 404     |
| Withdraw at TL_INTERVIEW, POLYGRAPH                                | G                          | V              | owner           | 403       | 403               | 403               | 404     |
| Move back from TL_INTERVIEW                                        | G                          | V              | 403             | 403       | 403               | 403               | 404     |
| Move back from POLYGRAPH (`move_back.hr`)                          | G                          | V              | 403             | 403       | V                 | 403               | 404     |
| Undo reject (7 days)                                               | G                          | V              | 403             | 403       | 403               | 403               | 404     |
| 5-second undo of Not pass                                          | the person who recorded it |                |                 |           |                   |                   |         |
| Manual mark, ready text, resend                                    | G                          | V              | owner           | 403       | 403               | 403               | 404     |
| Calendar, `.ics`                                                   | all                        | V              | own and sourced | own       | reached POLYGRAPH | reached POLYGRAPH | 404     |

Calendar fields (C1a). Rows come only from `applicationReadWhere` (candidate not deleted); every field follows the row:

| Field                                                                                 | Admin, Head Recruiter, Recruiter (own, sourced) | Team Lead (own) | Head HR, HR (reached POLYGRAPH) | Finance |
| ------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------- | ------------------------------- | ------- |
| Candidate name, vacancy title and work format, time, duration, type, state, Meet link | yes                                             | yes             | yes                             | 404     |
| Vertical (id, name)                                                                   | yes                                             | yes             | yes                             | 404     |
| Participants (user id, full name, role, organiser flag; no email)                     | yes                                             | yes             | yes                             | 404     |
| Recruiter summary (`tlSummary`, max 500; screening notes are not returned)            | yes                                             | yes             | yes                             | 404     |
| Candidate contacts, salary, feedback, comments                                        | never                                           | never           | never                           | 404     |

- The summary is selected only when `readsScreening(auth, maxStageReached)` holds and `max_stage_reached ≥ 3`, as on the card. Every readable row of a built-in role passes the first test; the call stays so the rule has one source.
- Participants = the application owner (recruiter), the interviewer of a TL interview (Team Lead) and `created_by` («Організатор»), deduplicated.
- As built (C1a): a row also needs the candidate row read scope and a vacancy that is not deleted; `from` and `to` are inclusive Europe/Kyiv days (years 2000-2100).
- As built (C1a): `role` of a participant is null when the organiser is neither the owner nor the interviewer. The staff `.ics` of an interview without a link has no `LOCATION` and no `URL`.

- «On behalf» = actor ≠ `application.team_lead_id`; stored at record time: `result_recorded_by`, `result_recorded_for` (the Team Lead of that moment) and the event. The T10 `stage_changed` payload also holds `teamLeadId`, never returned by a DTO, so that Team Lead reads the reason.
- Out of scope → 404; sourcer reads and gets 403 on writes; TL floor `max_stage_reached ≥ 3`.
- Feedback: readers of the screening notes (HR from POLYGRAPH), a card field, never in the timeline, never to a next Team Lead (D188).
- Card request (R1): slots go to `interview.manage` and `interview.reschedule_request` holders, the comment only to the side that must answer; other readers get the request status alone.
- Email DTOs never return an address. TL gets neither contacts nor ready text (D20).
- A move back from POLYGRAPH lowers `max_stage_reached` to 4, so HR and Head HR lose read access; the card leaves to the list.

## 7. Candidate emails

> Replaced by D209. The letter code is removed.

**Present behaviour (D209, D211).**

| Topic             | Rule                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ready message     | Built on the client from the open interview (`lib/candidate-message.ts`); only for `application.interview.manage`, only with a Meet link and a future start, hidden on a `CANCELLED` vacancy; «Скопіювати», «Відкрити Telegram» |
| Cancellation text | `GET /applications/{id}/cancellation-text`, while the cancelled time is ahead                                                                                                                                                   |
| Cron              | Only `handover-finalize` runs every 5 minutes (§7.5); `notifications-dispatch` does not exist                                                                                                                                   |
| Calendar file     | Staff download only (§7.6 second row)                                                                                                                                                                                           |

### 7.1 Which email

| `type`                              | Trigger                                                                 | Due                 | `.ics` |
| ----------------------------------- | ----------------------------------------------------------------------- | ------------------- | ------ |
| `SCREENING_INVITE`                  | T04 or screening change: first time there is a link and a future time   | now                 | no     |
| `SCREENING_CHANGED`                 | screening change of the time (with or without the link) after an invite | now                 | no     |
| `SCREENING_LINK_CHANGED`            | screening change of the link only after an invite                       | now                 | no     |
| `TL_INVITE`                         | T08; new row after a no-show                                            | now                 | yes    |
| `TL_CHANGED`                        | change of the time (with or without the link)                           | now                 | yes    |
| `TL_LINK_CHANGED`                   | change of the link only                                                 | now                 | yes    |
| `TL_REMINDER_24H`, `TL_REMINDER_1H` | with every invite or change; not created if already due                 | start − 24 h, − 1 h | no     |

No letter at «Передати тімліду» (unsent screening letters are cancelled there), on cancellation or on rejection. A duration-only change sends nothing. Subjects and bodies are D200 (3), (4) and D202 (2), (9); {імʼя} is the full name on the card. Link-only letters: subject «Нове посилання на співбесіду · {компанія}», body «Добрий день, {імʼя}! Для співбесіди {дата} о {час} (за Києвом) змінилося посилання, час той самий. Нове посилання: {Meet}»; screening is the same with «скринінг-дзвінок».

«Time changed» and «link only» are judged against the last letter the candidate really got (`SENT`, `DELIVERED`, `SENT_MANUALLY`), not against the previous edit: every letter row keeps `params.startsAt`. No such letter means an invite. So an unsent time change followed by a link edit still sends a time-change letter.

### 7.2 Configuration and sender

| Topic                                                                | Rule                                                                                                                                                                                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configured                                                           | `COMPANY_NAME` and `CANDIDATE_EMAIL_FROM` set. Otherwise email is off: rows are `MANUAL_REQUIRED` (`NOT_CONFIGURED`) and the manual path works. Set but no usable transport: rows stay due and are postponed as `MISCONFIGURED` |
| Sender                                                               | «{Компанія} · рекрутинг» `<CANDIDATE_EMAIL_FROM>`                                                                                                                                                                               |
| Reply-to                                                             | Email of the application owner, resolved at send time                                                                                                                                                                           |
| Not sendable at enqueue (`NOT_CONFIGURED`, `NO_EMAIL`, `NO_CONSENT`) | One `MANUAL_REQUIRED` invite row, no reminder rows. Adding an email later sends nothing by itself                                                                                                                               |
| ON_HOLD, CANCELLED                                                   | Invite row `SKIPPED` with the reason; reminder rows are kept and checked when due                                                                                                                                               |
| Limits                                                               | Resend free: 100 per day, 3000 per month, each recipient counts; shared with login mail                                                                                                                                         |
| No verified domain                                                   | Assumed that Resend delivers only to the account owner; verify before enabling                                                                                                                                                  |
| Delivery status                                                      | `SENT` = accepted by the provider. «Доставлено» (webhook) is added before launch                                                                                                                                                |

### 7.3 Flow

| Step                | Rule                                                                                                                                                                                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enqueue             | In the business transaction. `dedupe_key = candidate:{type}:{interviewId}:{revision}`, manual resend adds `:r{n}`                                                                                                                                                                                                                |
| First attempt       | `after()` once committed; the same call also drains other due rows (small batch)                                                                                                                                                                                                                                                 |
| Retry               | Dispatcher claims ≤ 50 due rows `FOR UPDATE SKIP LOCKED`, sets a 2-minute lease in `next_attempt_at`, `attempts + 1`, commits, sends one by one, records. Backoff; `FAILED` after 8. Delays after attempts 1–7: 1, 5, 15, 60, 180, 360, 720 min (22 h 21 min in total, inside the 24 h window of the provider `Idempotency-Key`) |
| Quota or rate error | Postpone without spending an attempt. `MISCONFIGURED` (401, 403): same, the letter keeps its attempts and operators get a warning (E2a)                                                                                                                                                                                          |
| Provider dedupe     | `Idempotency-Key` = delivery id                                                                                                                                                                                                                                                                                                  |
| Failure on the card | «Лист не надіслано» + «Надіслати повторно» (also for `SKIPPED` and, once sendable, `MANUAL_REQUIRED`)                                                                                                                                                                                                                            |
| Manual mark         | Admin, Head Recruiter, owner; invite or change row only, reminders have no manual mark; date from the Kyiv day the row was created to today; a new revision needs a new mark                                                                                                                                                     |
| Record              | `candidate_email.{sent,failed,sent_manually}` in the timeline                                                                                                                                                                                                                                                                    |

### 7.3.1 Notes for E1b and E2a

| For | Rule                                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E2a | The same key with a changed body gives 409 `invalid_idempotent_request` within 24 h (resend.com/docs/api-reference/errors). Keep the payload stable between retries, `.ics` `DTSTAMP` included, or change the key with the content |
| E2a | `params.startsAt` (an instant, not PII) is written on every letter row; W1 reads it for `inviteType`                                                                                                                               |
| E2a | An attempt with an unknown result (timeout, network error, that 409) is not shown as surely unsent                                                                                                                                 |
| E2a | The backoff over all attempts stays inside 24 h                                                                                                                                                                                    |
| E2a | Default rate limit: 10 requests per second per team; the response carries `retry-after`                                                                                                                                            |
| E2a | Reply-to is required: the current responsible recruiter at send time, no fallback to `EMAIL_FROM`                                                                                                                                  |
| E2a | `createEmailSender` may throw; the dispatcher catches it and loses no rows                                                                                                                                                         |
| E2a | `candidateLetter` takes `issuedAt` (the `.ics` `DTSTAMP`): pass the delivery row's `created_at`, so retries are byte-identical                                                                                                     |
| E1b | Attachment names carry no candidate data                                                                                                                                                                                           |
| E1b | Escape the candidate name in HTML and in `.ics`                                                                                                                                                                                    |

### 7.3.2 E2a as built

| Row event                                                                               | `status`                        | `attempts` | `last_error_code`                          | History                  |
| --------------------------------------------------------------------------------------- | ------------------------------- | ---------- | ------------------------------------------ | ------------------------ |
| Claim (one row at a time, lease 2 min)                                                  | unchanged                       | +1         | `IN_FLIGHT`, or the earlier uncertain code | —                        |
| Accepted                                                                                | `SENT`                          | kept       | null                                       | `candidate_email.sent`   |
| `TIMEOUT`, `UNAVAILABLE`                                                                | `RETRY`, after the 8th `FAILED` | kept       | the code (uncertain)                       | none                     |
| `QUOTA` 60 min, `RATE_LIMITED` 1 min, `MISCONFIGURED` 15 min; the run stops             | `RETRY`                         | given back | the code                                   | none                     |
| `REJECTED`                                                                              | `FAILED`                        | kept       | `REJECTED`                                 | `candidate_email.failed` |
| `KEY_REUSED` (409 `invalid_idempotent_request`)                                         | `FAILED`                        | kept       | `KEY_REUSED` (uncertain)                   | none                     |
| Guard refuses: `NOT_CONFIGURED`, `NO_EMAIL`, `NO_CONSENT` on an invitation or change    | `MANUAL_REQUIRED`               | —          | —                                          | none                     |
| Guard refuses: the same on a reminder, or any other reason (incl. `RECRUITER_INACTIVE`) | `SKIPPED`                       | —          | —                                          | none                     |

Uncertain codes are `DELIVERY_UNCERTAIN_CODES`: once set, no later failure or skip replaces them, and no `candidate_email.failed` is written. Cards (R1, E2c) must not call such a letter unsent. The link is not stored: with the same start time, a row `revision` other than the last received letter's means a link change (`sinceLastLetter`, `findLastReceivedLetter`).

Added after the security review:

- The result transaction locks candidate, vacancy, application (`FOR KEY SHARE`) before the delivery row, so it cannot deadlock with a business write that cancels letters.
- `Idempotency-Key` = delivery id plus 12 hex characters of the SHA-256 of the address: a corrected address is a new request. The key is never logged.
- After an unknown result nothing is sent again from 23 h after the first due time (`created_at`; reminders: start minus lead): the row is `FAILED` with the uncertain code.
- `enqueueCandidateLetter` refuses a type that does not match the interview kind.
- Accepted: a time moved A, B, A while unsent gives a «new link» letter.

For W1 and E2c: callers authorize and lock the application before enqueue; resend only for `FAILED`, `SKIPPED` or `MANUAL_REQUIRED`; after a cancel at the same revision the reminders stay `CANCELLED`, so the writer needs a new revision or an explicit revive; merge repoints `recipient_candidate_id`.

For W1: a transaction that has cancelled delivery rows must not afterwards take `FOR UPDATE` on the candidate, vacancy or application. Changing `candidate.photo_file_id` does that, because the column is unique.

### 7.3.3 E2c as built

| Topic                | Rule                                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes               | §11 under `/applications/{applicationId}`; POSTs answer the letter list                                                                                                                  |
| Who                  | §6. Without `application.interview.manage` 403 before the object is looked up (as other writes); unreadable application 404; a sourcer reads the list without actions; Finance 404       |
| Actions              | Only on the latest invitation or change letter of an open interview, current revision, before the start                                                                                  |
| Resend               | `FAILED`, `SKIPPED`, `MANUAL_REQUIRED`; interview `SCHEDULED`; no invitation or change of the revision `PENDING` or `RETRY`; type judged again against the last received letter; `:r{n}` |
| Refusals             | `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `LETTER_NOT_SENDABLE` (`details.reason`), else `STALE_STATE`                                                                                      |
| Manual mark          | `MANUAL_REQUIRED` or `FAILED`; ready text is served for the same rows                                                                                                                    |
| State in the DTO     | `UNCERTAIN` when the last error is uncertain and the letter is not queued or received                                                                                                    |
| Cancellation text    | Latest `TL_INTERVIEW` row `CANCELLED` with the start ahead; screenings have no text                                                                                                      |
| First attempt        | Resend calls the dispatcher in `after()`                                                                                                                                                 |
| Candidate gone       | All five endpoints answer 404 once the candidate is deleted, merged or purged (`candidateRowReadWhere`), replays included                                                                |
| Closed application   | No action on its letters                                                                                                                                                                 |
| Ready invitation     | Refused with `VACANCY_ON_HOLD` or `VACANCY_NOT_OPEN` where no new letter is sent (D200 (8)); `FILLED` works (D202 (1)); the manual mark stays                                            |
| Known limit, backlog | No limit per letter: only the write limit per user restricts repeated resends                                                                                                            |

### 7.4 Send-time guard (otherwise `SKIPPED`, `reason_code`)

Interview `SCHEDULED` (a reminder also goes while `RESCHEDULE_PENDING`: the old time stays valid until a slot is confirmed, D200 (11)); `revision` current; start in the future; 24 h reminder not inside the last hour; application active; vacancy not deleted and `vacancyPolicy(status).sendLetters` (§3.3: OPEN and FILLED); candidate not deleted or purged, with email and consent. Address, name, link and reply-to are read here. A cancel between claim and send can still deliver one letter; accepted.

### 7.5 Scheduler (cron)

| Topic                                             | Rule                                                                                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Facts (checked by the coordinator in vendor docs) | Vercel Hobby: cron once per day at most, a more frequent expression fails the deployment; Pro: once per minute                                  |
| Trigger                                           | `pg_cron` every 5 min → `pg_net` GET `/api/cron/notifications-dispatch` and `/api/cron/handover-finalize`, `Authorization: Bearer CRON_SECRET`  |
| Setup                                             | `scripts/cron-schedule.ts` per environment (URL and secret in Supabase Vault); not a migration, so local and CI need no extension               |
| Lost call                                         | `pg_net` has no retry or alert. The job selects by `next_attempt_at <= now`, so the next call catches up; invitations also go through `after()` |
| Backstop                                          | A daily `vercel.json` entry for both routes (allowed on Hobby)                                                                                  |
| Visibility                                        | Each run writes `job_run`; it logs a warning when a due row is older than 30 min                                                                |
| Not confirmed                                     | `pg_cron`/`pg_net` for this schedule on the Supabase free tier. Fallback: external scheduler (ADR-004), same routes                             |

#### 7.5.1 As built (E2b)

| Topic              | Rule                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Route              | `GET /api/cron/notifications-dispatch`, `maxDuration` 60 s; refusal is 404 as ADR-004                                       |
| Job                | `job_run` key = 5-minute slot, so a double trigger is `SKIPPED`                                                             |
| Run time           | No new row is claimed after 45 s; one send times out at 10 s; 50 rows at most per run                                       |
| `job_run` result   | `FAILED` with `ROW_FAILURES` or `TIME_BUDGET`; the same slot may then run again. A provider pause is not a job failure      |
| Stats and response | Counts only: `sent`, `retried`, `failed`, `skipped`, `errors`                                                               |
| Overdue            | One warning with the oldest delivery id when `next_attempt_at` is more than 30 min past                                     |
| `vercel.json`      | All entries are daily; 5-minute runs exist only after `pnpm cron:schedule` ([deploy checklist](../ops/deploy-checklist.md)) |
| Secrets            | Vault entries `recruit_cron_app_url`, `recruit_cron_secret`; the `cron.job` command holds their names only                  |

PII: no address, name, body, link or provider response in logs, rows or events; only delivery id, type, `reason_code`, `last_error_code`. `candidate-merge` repoints `recipient_candidate_id`; candidate delete cancels due rows.

### 7.6 Calendar file

| File                                       | `SUMMARY`                            | Other                            |
| ------------------------------------------ | ------------------------------------ | -------------------------------- |
| Attachment to TL invite and change letters | «Співбесіда · {компанія}»            | Meet link; no vacancy name       |
| Staff download                             | «Співбесіда: {кандидат}, {вакансія}» | Meet link; no contacts or salary |

`UID` = interview id, `SEQUENCE` = `schedule_revision`, UTC times. No `ATTENDEE`, no cancel message.

## 8. Concurrency

| Case                                      | Result                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lock order                                | Unchanged (users → candidate → vacancy `FOR SHARE` → application `FOR UPDATE`). Interview and request rows are written only under the application lock                                                                                                                 |
| Dispatcher                                | Locks delivery rows only; no lock while sending                                                                                                                                                                                                                        |
| Two writers                               | Second gets 409 `STALE_STATE`                                                                                                                                                                                                                                          |
| Owning Recruiter rejects after a pass     | 403, not 409: the application is at `POLYGRAPH`, where the code is `reject.hr`, and permission is checked before the version                                                                                                                                           |
| Lost response                             | Idempotency replay; operations `application.{schedule_tl_interview,tl_interview_pass,tl_interview_reject,change_screening,interview_update,reschedule_request,reschedule_confirm,reschedule_counter,reschedule_accept_counter,no_show}`, `delivery.{mark_sent,resend}` |
| Vacancy delete/move (S14, ADR-024 §19)    | Rank ≥ 4 blocks delete; T08 and delete serialize on the vacancy lock                                                                                                                                                                                                   |
| Moved back to IN_WORK, then vacancy moved | Cancelled TL rows travel with the application; unsent letters are already cancelled                                                                                                                                                                                    |
| Team Lead change (D189)                   | Blocked from SUBMITTED_TO_TL on                                                                                                                                                                                                                                        |
| Undo vs finalizer                         | ADR-024 §6                                                                                                                                                                                                                                                             |
| Retry after move back from POLYGRAPH      | The replay of the same key answers 404 to Head HR, whose read access ended with the move; accepted                                                                                                                                                                     |

## 9. Events, audit, change feed (registry in slice B0)

| Event                                                    | Payload (`v:1`)                                                                                          | pii                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------- |
| `application.stage_changed`                              | `via` adds `SCHEDULE_TL_INTERVIEW`, `TL_INTERVIEW_PASS`, `TL_INTERVIEW_REJECT`; `onBehalf`, `reasonCode` | comment or feedback |
| `interview.scheduled`                                    | `kind, interviewId`; a `TL_INTERVIEW` also carries `scheduledAt` (the history line shows the time)       | —                   |
| `interview.updated`                                      | `kind, interviewId, previousAt, scheduledAt, linkChanged, durationMinutes`                               | —                   |
| `interview.result_recorded`                              | `interviewId, result, onBehalf`                                                                          | `feedback`          |
| `interview.reschedule_requested`, `.reschedule_answered` | `interviewId, requestId`, `slots` or `outcome` (incl. `CLOSED_BY_RESULT`, `CLOSED_BY_NO_SHOW`)           | `comment`           |
| `interview.reschedule_escalated`                         | `interviewId, requestId`; addressees (D93)                                                               | —                   |
| `interview.no_show`                                      | `interviewId, who`                                                                                       | —                   |
| `candidate_email.sent`, `.failed`, `.sent_manually`      | `type, interviewId`                                                                                      | —                   |

- Every write that sets or moves a TL interview time writes `interview.scheduled` or `interview.updated` with `previousAt ≠ scheduledAt`, confirmations included: the Team Lead task of §10 reads the actor of the latest such event.
- Addressees of `stage_changed`: a rejection, withdrawal or move back from `POLYGRAPH` names the owner and the Team Lead (STORY-PIPE-02-2); at `TL_INTERVIEW` the 3.1 rules apply (rejection: owner; withdrawal: Team Lead; move back and undo: nobody). The actor is never named. Scheduling the interview (`SCHEDULE_TL_INTERVIEW`) names the Team Lead (STORY-PIPE-04-1); `interview.scheduled` of that transition carries no addressees; it names the Team Lead only for the new appointment after a no-show, where there is no stage change. A result (STORY-PIPE-08-1) names the owner, and the Team Lead when it is recorded on their behalf; a pass also names the active Head HR and HR of the vertical. A «Not pass» does not name them: they cannot read an application before polygraph. `interview.result_recorded` carries no addressees.
- All join `lib/candidate-history.ts` and the card union; `interview.reschedule_answered` shows with a closed outcome (D203) or `COUNTERED` (UX §1.6, N8). One stage change = one stage row.
- Audit: stage changes as today; in-place actions get own actions with viewer labels: `application.{interview_updated,interview_details_updated,reschedule_requested,reschedule_answered,no_show,candidate_email_marked_sent,candidate_email_resent}`. Since D209 the app writes no `candidate_email.*` events and no `candidate_email_*` audit actions. A writer uses `interview_updated` only when the time changed, else `interview_details_updated` (D203).
- `emitChange` on every write and delivery status change (`interview_changed`, vertical topic); client invalidates application, board, candidate, timeline, `tasks/me`, `calendar`.

## 10. «Мої задачі», board, calendar

| Task (Q-239, D202 (8))                  | For            | Appears                                                                                                                                                  | Goes                                                                                   |
| --------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| «Призначте співбесіду»                  | owner          | ACCEPTED at SUBMITTED_TO_TL, vacancy may advance (§3.3: OPEN only, D208)                                                                                 | scheduled; hidden while the vacancy is not OPEN                                        |
| «Відповідайте на запит про перенесення» | owner          | PENDING_RECRUITER                                                                                                                                        | answered                                                                               |
| «Позначте явку»                         | owner          | start + 2 h, still SCHEDULED, or a request PENDING_TL                                                                                                    | result or no-show                                                                      |
| «Перепризначте співбесіду»              | owner          | latest TL row NO_SHOW                                                                                                                                    | new time or close                                                                      |
| «Надішліть запрошення вручну»           | —              | dropped by the owner decision of 2026-12-24: the app sends no letters to candidates                                                                      | —                                                                                      |
| «Внесіть результат співбесіди»          | TL             | after start + duration                                                                                                                                   | result or no-show                                                                      |
| «Підтвердьте новий час»                 | TL             | PENDING_TL                                                                                                                                               | answered                                                                               |
| «Перегляньте час співбесіди»            | TL             | a recruiter (actor ≠ TL) schedules or changes the time; not when the TL confirms a counter slot; link-only, duration-only and screening changes excluded | the start, at most the end of Kyiv day 3 after the change; also no-show, result, close |
| «Тімлід повторно переносить співбесіду» | Head Recruiter | second or later request pending; not for the owner of the application, who has the answer task                                                           | answered                                                                               |
| «Зафіксовано за вас» (result)           | TL             | `result_recorded_for = team_lead_id` and `result_recorded_by ≠ result_recorded_for`                                                                      | end of Kyiv day 3                                                                      |

- «Зафіксовано за вас» (result): the stored fact is the column `app.interview.result_recorded_for` (migration 0041), the Team Lead of the moment the result was recorded. The arm reads TL interview rows with a `result`, `result_recorded_for` = the viewer = `application.team_lead_id`, `result_recorded_by ≠ result_recorded_for`, and counts the 3 days from `completed_at`. A reopened interview clears all of these.
- Arms use partial indexes; one `UNION ALL` statement and existing caps.
- «Перегляньте час співбесіди»: SCHEDULED TL interview with a future start; the latest time-setting event of that interview (§9) has `actor ≠ team_lead_id` and is not older than `recordedFrom` (`domain/tasks/task-dates.ts`). A counter-proposal accepted by the Team Lead (`interview.reschedule_answered`, `CONFIRMED`) counts too, also with an unchanged time, so it ends the task. No new column. Third line: the new time. A recruiter confirming a slot the TL proposed counts as a change.
- Board: drop an ACCEPTED card on «Співбесіда» opens schedule; on «Поліграф» opens Pass; back opens move-back. Chip: time, «Очікує перенесення», «Потрібно перепризначити».
- Calendar (D64 layout; `docs/ux/wireframes/calendar.md`): `/calendar`, screenings and TL interviews, range ≤ 42 days, ≤ 500 rows. Views «Тиждень», «День», «Список»; phone: week strip and day list. Filters «Тип події», «Вертикаль», «Учасник» run in the client on the returned rows and never widen the scope. Actions only «Відкрити картку», «Приєднатися», «Додати в календар». Completed and no-show muted, cancelled not returned.

## 11. API (`/api/v1`, Zod `.strict()`, `Idempotency-Key` on writes)

Since D209 the `candidate-emails` routes and `notifications-dispatch` in this table do not exist. `cancellation-text` exists.

| Method and path                                                            | Body after `expectedVersion`                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/applications/{id}/schedule-tl-interview`                            | `scheduledAt, meetUrl, durationMinutes?`                                                                                                                                                                                                                                                                        |
| POST `…/interview-pass`                                                    | `feedback`                                                                                                                                                                                                                                                                                                      |
| POST `…/interview-reject`                                                  | `reasonCode, feedback`                                                                                                                                                                                                                                                                                          |
| POST `…/change-screening`                                                  | `scheduledAt?, meetUrl?`                                                                                                                                                                                                                                                                                        |
| POST `…/interview-update`                                                  | `scheduledAt?, meetUrl?, durationMinutes?`                                                                                                                                                                                                                                                                      |
| POST `…/interview-no-show`                                                 | `who: 'CANDIDATE' \| 'TL'`                                                                                                                                                                                                                                                                                      |
| POST `…/reschedule-request`, `…/reschedule-counter`                        | `slots: {startsAt}[], comment`                                                                                                                                                                                                                                                                                  |
| POST `…/reschedule-confirm`                                                | `slotIndex, meetUrl?`                                                                                                                                                                                                                                                                                           |
| POST `…/reschedule-accept-counter`                                         | `slotIndex`                                                                                                                                                                                                                                                                                                     |
| existing `reject`, `withdraw`, `move-back`, `undo-close`                   | unchanged, wider `from`                                                                                                                                                                                                                                                                                         |
| GET `…/candidate-emails`                                                   | —                                                                                                                                                                                                                                                                                                               |
| GET `…/candidate-emails/{deliveryId}/text`, POST `…/mark-sent`, `…/resend` | `sentOn` for mark-sent                                                                                                                                                                                                                                                                                          |
| GET `…/cancellation-text`                                                  | —                                                                                                                                                                                                                                                                                                               |
| GET `/calendar?from&to`, GET `/interviews/{id}/ics`                        | scoped by `application.read`; rows `interviewId, applicationId, candidateId, candidateName, kind, status, reschedulePending, startsAt, durationMinutes, meetUrl, vacancy {id, title, workFormat}, vertical {id, name}, participants [{userId, name, role, organiser}], recruiterSummary` (§6), plus `truncated` |
| GET `/api/cron/notifications-dispatch`                                     | `CRON_SECRET`, else 404                                                                                                                                                                                                                                                                                         |

## 12. Hot paths and indexes

| Query                                            | Index                                                                            | Expected plan                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Card (TL interview, pending request, deliveries) | `interview_application_idx`, `reschedule_pending_uq`, delivery application index | lateral index scans inside the card statement; no new round-trip                                      |
| Calendar                                         | `interview_calendar_idx`                                                         | range scan → application PK; narrow scopes start from owner or TL index → `interview_application_idx` |
| Dispatch claim                                   | delivery due index                                                               | index scan, LIMIT 50                                                                                  |
| Tasks arms                                       | calendar index, `reschedule_pending_idx`, `interview_result_recorded_for_idx`    | no sequential scan on the perf seed                                                                   |

Writes stay within PERF-02; no network call inside a transaction. EXPLAIN tests on the perf seed before merge.

## 13. Bundle limits

Routes 180000 B, card 185000 B; the card is at about 182.6–182.8 kB.

- `components/interviews/interview-dialog-host.tsx` loaded by `import()` on click; one chunk per dialog. Do not add static imports to `components/applications/pipeline-dialog.tsx` (also imported by `components/home/task-decision.tsx`).
- Interview and email blocks are lazy sub-chunks of `candidate-pipeline-panel`.
- Native date and time inputs; no picker or calendar library.
- Measure in U1a; over budget → split, never raise the limit.

## 14. Start now: M1a, M1b, E1a (with D1a in §5)

### 14.1 M1a: pipeline domain (pure)

```ts
export type InterviewAction =
  | 'CHANGE_SCREENING'
  | 'INTERVIEW_UPDATE'
  | 'REQUEST_RESCHEDULE'
  | 'CONFIRM_RESCHEDULE'
  | 'COUNTER_PROPOSE'
  | 'TL_CONFIRM_COUNTER'
  | 'MARK_NO_SHOW';

export interface PipelineTransition {
  readonly permissionFrom?: Partial<Record<Stage, PipelinePermission>>;
}

export interface InterviewFacts {
  readonly kind: 'SCREENING' | 'TL_INTERVIEW';
  readonly status: InterviewStatus;
  readonly scheduledAt: Date;
  readonly pending: 'PENDING_RECRUITER' | 'PENDING_TL' | null;
}
export interface ApplicationState {
  readonly interview?: InterviewFacts | null;
}
export interface TimedInputs {
  SCHEDULE_TL_INTERVIEW: { scheduledAt: Date };
  INTERVIEW_UPDATE: { scheduledAt: Date | null }; // null = link or duration only
  REQUEST_RESCHEDULE: { slotsAt: readonly Date[] };
  CONFIRM_RESCHEDULE: { slotsAt: readonly Date[] };
  COUNTER_PROPOSE: { slotsAt: readonly Date[] };
  TL_CONFIRM_COUNTER: { slotsAt: readonly Date[] };
}
export type PipelineCall =
  | Exclude<PipelineAction, keyof TimedInputs>
  | {
      [A in keyof TimedInputs]: { action: A; input: TimedInputs[A] };
    }[keyof TimedInputs];

export declare function plan(
  state: ApplicationState,
  call: PipelineCall,
  context: MachineContext,
  expectedVersion?: number,
): TransitionPlan;
export declare function availableActions(
  state: ApplicationState,
  context: MachineContext,
): readonly AvailableAction[];
```

- Fields shown inside `PipelineTransition` and `ApplicationState` are additions; `interview` is optional so M1a merges alone.
- `plan` is the write entry: a timed action needs its input (compile error without it, `INPUT_REQUIRED` at run time), and any past slot refuses. `availableActions` is the listing entry and takes no input. `applyTransition` receives `action` as a `PipelineCall` or as a function of the prepared data that returns one.
- New refusals: `TL_NOT_ACCEPTED`, `INTERVIEW_NOT_HELD`, `INTERVIEW_ALREADY_STARTED`, `INTERVIEW_NOT_STARTED`, `NO_RESCHEDULE_PENDING`, `TIME_IN_PAST` (service maps to 400), `SLOT_IN_PAST` (409), `INPUT_REQUIRED` (a programming error).
- `from` widening and `permissionFrom`: `REJECT` (`POLYGRAPH` → `application.reject.hr`), `WITHDRAW`, `MOVE_BACK` (`POLYGRAPH` → `application.move_back.hr`, target by source). Rules: §3.
- Release boundary: the table holds every new row and `from` value, and `server/services/shared/pipeline-release.ts` keeps them closed in the running app. Services reach the machine only through it (a unit test enforces this).
- A held action or stage answers as in 3.1 (409 `INVALID_TRANSITION` or `STALE_STATE`) and is not offered on the card or board.
- B1a removes `TL_INTERVIEW` and `POLYGRAPH` from `HELD_SOURCES`; existing tests that expect 409 on those stages change there. Each later slice releases its action by adding it to `APPLICATION_ACTIONS`, which also widens the card and board DTOs.
- Vacancy rules (§3.3) live in `server/domain/pipeline/vacancy-policy.ts`, owned by M1a and imported by M1b:

```ts
export declare function vacancyPolicy(status: VacancyStatus): {
  readonly advance: boolean;
  readonly changeInterview: boolean;
  readonly moveBack: boolean;
  readonly sendLetters: boolean;
};
```

- Files: `server/domain/pipeline/{transitions,machine,close-application,undo,vacancy-policy}.ts`, `lib/application-actions.ts`, `lib/schemas/interview.ts` (bodies of §11), `tests/unit/domain/pipeline-interview.test.ts`.

### 14.2 M1b: interview and email rules (pure)

```ts
export declare function reminderTimes(
  startsAt: Date,
  now: Date,
): readonly { type: 'TL_REMINDER_24H' | 'TL_REMINDER_1H'; dueAt: Date }[];
export declare function inviteType(input: {
  kind: 'SCREENING' | 'TL_INTERVIEW';
  invitedBefore: boolean;
  timeChanged: boolean;
  linkChanged: boolean;
  startsAt: Date;
  meetUrl: string | null;
  now: Date;
}): CandidateEmailType | null;
export type NotSendable =
  | 'NOT_CONFIGURED'
  | 'NO_EMAIL'
  | 'NO_CONSENT'
  | 'VACANCY_ON_HOLD'
  | 'VACANCY_NOT_OPEN'
  | 'STALE'
  | 'EXPIRED'
  | 'GONE';
export declare function sendDecision(
  facts: SendFacts,
  now: Date,
):
  | { readonly send: true }
  | { readonly send: false; readonly reason: NotSendable };
export declare function retryAt(attempts: number, now: Date): Date | null;
```

`SendFacts` = the values listed in §7.4. Cases: stories §2.2 including the 28.03.2027 clock change (reminders are exact hours before the instant). Files: `server/domain/notification/candidate-email.ts`, `lib/interview-options.ts` additions (coordinate with D1a), unit tests.

### 14.2.1 M1c: corrections to merged code (start now)

| #   | File                                                                                       | Change                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `server/domain/pipeline/machine.ts`, `vacancyRefusal`                                      | `MOVE_BACK` refuses when `!policy.moveBack`; drop the `state.stage !== 'SUBMITTED_TO_TL'` exception                                                                                                   |
| 2   | same, `stageRefusal`                                                                       | Pass and Not pass: held = `TL_INTERVIEW` kind, status `SCHEDULED` or `RESCHEDULE_PENDING`, started; drop `pending === null`                                                                           |
| 3   | `lib/interview-options.ts`                                                                 | add `SCREENING_LINK_CHANGED`, `TL_LINK_CHANGED` to `CANDIDATE_EMAIL_TYPES`; the column has no CHECK, so no migration                                                                                  |
| 4   | `server/domain/notification/candidate-email.ts`, `inviteType`                              | inputs `timeChanged`, `linkChanged`; not invited → `*_INVITE`; time → `*_CHANGED`; link only → `*_LINK_CHANGED`; neither → null                                                                       |
| 5   | `server/integrations/email/candidate-templates.ts`, `messages/uk.json` (`email.candidate`) | two letters; `TL_LINK_CHANGED` with `.ics`, `SCREENING_LINK_CHANGED` without. Screening forms of D202 (9): «Нове посилання на скринінг-дзвінок · {компанія}», «Для скринінг-дзвінка {дата} о {час} …» |
| 6   | `tests/unit/domain/pipeline-interview.test.ts`                                             | move back from SUBMITTED_TO_TL on CANCELLED → `VACANCY_NOT_OPEN` (today the table expects `OK`); result with an open request → allowed                                                                |
| 7   | `tests/integration/applications-move-back.test.ts`                                         | «moves back while the vacancy is …» keeps `ON_HOLD`, `FILLED`; `CANCELLED` → 409 `VACANCY_NOT_OPEN`, nothing written                                                                                  |
| 8   | unit tests of `inviteType` and the templates                                               | link-only cases; time and link together → `*_CHANGED`                                                                                                                                                 |

About 200 lines. Item 1 changes released behaviour on merge: the card and board stop offering move back there, because actions come from the machine. Items 2 to 8 reach nothing released. The same change updates `pipeline-state-machine.md` and ADR-024 §5.1 for move back. `tolkyu/p3-1-closing` (commit `521b46c5`, not in this branch) also edits the move-back test file: merge it first or expect a textual conflict.

### 14.3 E1a: transport and configuration

```ts
export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly from?: { readonly email: string; readonly name: string };
  readonly replyTo?: string;
  readonly attachments?: readonly {
    readonly filename: string;
    readonly contentType: string;
    readonly content: string; // base64
  }[];
  readonly idempotencyKey?: string;
}
export type SendResult =
  | { readonly ok: true; readonly providerMessageId: string | null }
  | {
      readonly ok: false;
      readonly errorCode:
        | 'QUOTA'
        | 'RATE_LIMITED'
        | 'MISCONFIGURED'
        | 'REJECTED'
        | 'KEY_REUSED'
        | 'TIMEOUT'
        | 'UNAVAILABLE';
      readonly retryable: boolean;
    };
export declare function createEmailSender(
  env?: Record<string, string | undefined>,
): (message: EmailMessage) => Promise<SendResult>;
export declare const sendEmail: (message: EmailMessage) => Promise<boolean>;

export declare function candidateEmailConfig(
  env: Record<string, string | undefined>,
): { readonly companyName: string; readonly from: string } | null;
```

- `sendEmail` stays boolean, so login-mail callers do not change.
- `MISCONFIGURED` (401, 403) is retryable: a configuration fault, not a bad letter. E2a: it does not use up the letter's attempts, and operators get a warning.
- Env (both optional, never a boot failure): `COMPANY_NAME` (trimmed, 1–100), `CANDIDATE_EMAIL_FROM` (`z.email()`). The name refuses invisible and bidi characters (`lib/visible-text.ts`); a non-blank rejected value is logged at boot by variable name only. Add to `lib/env.ts` and `.env.example`.
- Files: `server/integrations/email/transport.ts`, `lib/env.ts`, `.env.example`, the types file, unit tests (both providers, attachments, reply-to, error mapping, no address in logs).

## 15. Slice plan

Sizes are changed lines including tests, without generated files. Id families (D1, M1, E1, E2, B1, B2, U1, C1) match those in `docs/stories/phase-3-2.md` §4.

| #     | Slice                                                                                                                                                                                                                                                | Files                                                                                                                                    | After                       | Lines |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----- |
| D1a   | Migration 0039, schema, constants (§5)                                                                                                                                                                                                               | as §5                                                                                                                                    | S14 merged (migration file) | 400   |
| D1b   | Seed, perf seed, EXPLAIN                                                                                                                                                                                                                             | `server/db/seed/*`, plan tests                                                                                                           | D1a                         | 300   |
| M1a   | Pipeline domain, vacancy policy (§14.1)                                                                                                                                                                                                              | as §14.1                                                                                                                                 | —                           | 450   |
| M1b   | Email and reminder rules (§14.2)                                                                                                                                                                                                                     | as §14.2                                                                                                                                 | —                           | 250   |
| M1c   | Corrections to merged code: move back on CANCELLED, result with an open request, link-only letters (§14.2.1)                                                                                                                                         | as §14.2.1                                                                                                                               | M1a, M1b, E1b (merged)      | 200   |
| E1a   | Transport, config, types (§14.3)                                                                                                                                                                                                                     | as §14.3                                                                                                                                 | —                           | 350   |
| E1b   | Candidate templates, `.ics` builder, copy                                                                                                                                                                                                            | `server/integrations/email/candidate-templates.ts`, `server/integrations/calendar/ics.ts`, `messages/uk.json` (`email.candidate`), tests | E1a, M1b                    | 350   |
| B0    | Write scopes for new codes, event registry, audit labels, history types                                                                                                                                                                              | `server/authz/*`, `server/events/index.ts`, `lib/{audit-actions,candidate-history}.ts`, tests                                            | D1a, M1a                    | 400   |
| B1a   | Close, withdraw, move back, undo at TL_INTERVIEW and POLYGRAPH; `HR` reasons                                                                                                                                                                         | `services/application-{close,move-back,undo}.ts`, `rejection-reasons.ts`, `repositories/interview.ts`, tests                             | B0                          | 450   |
| B1b   | Schedule (T08)                                                                                                                                                                                                                                       | `services/application-interview-schedule.ts`, `repositories/interview.ts`, route                                                         | B1a                         | 350   |
| B1c   | Pass, Not pass, `TL_INTERVIEW` reasons; closes an open request with a history row                                                                                                                                                                    | `services/application-interview-result.ts`, route folders, card summary readers                                                          | B1b, M1c                    | 400   |
| B2a   | «Змінити скринінг-дзвінок», interview update, no-show (closes an open request); the card data gives the candidate no-show count                                                                                                                      | `services/application-interview-change.ts`, routes                                                                                       | B1b, M1c                    | 400   |
| B2b   | Reschedule request, confirm, counter, new proposal, escalation event                                                                                                                                                                                 | `services/application-reschedule.ts`, `repositories/reschedule.ts`, routes                                                               | B2a                         | 450   |
| E2a   | Outbox repository, enqueue, cancel, send-time guard                                                                                                                                                                                                  | `repositories/notification-delivery.ts`, `services/notification/{enqueue,dispatch}.ts`                                                   | D1a, E1b, B0                | 400   |
| E2b   | Cron route and job, `pg_cron` schedule script, `vercel.json`                                                                                                                                                                                         | `server/jobs/notifications-dispatch.ts`, `app/api/cron/*`, `scripts/cron-schedule.ts`                                                    | E2a                         | 250   |
| E2c   | Email list, ready texts (manual and cancellation), mark sent, resend                                                                                                                                                                                 | `services/candidate-email.ts`, `lib/schemas/candidate-email.ts`, routes                                                                  | E2a                         | 400   |
| W1    | Enqueue hooks incl. screening letters, merge and delete repositories; when a confirmation keeps the old time, send the invitation or change letter that was skipped as `STALE` during the request (same revision, so the `dedupe_key` needs `:r{n}`) | interview, screening, close services; `repositories/candidate-{merge,delete}.ts`                                                         | E2a, B2b, B1c, M1c          | 350   |
| R1    | Card DTO, history rows, board sub-state, vacancy warning                                                                                                                                                                                             | `services/candidate-card*.ts`, `repositories/candidate-card*.ts`, `application-board*`, `lib/schemas/candidate-card.ts`                  | B1c, B2b                    | 450   |
| T1    | Tasks (§10) incl. Head Recruiter escalation and «Перегляньте час співбесіди»                                                                                                                                                                         | `repositories/tasks.ts`, `authz/task-scope.ts`, `lib/schemas/tasks.ts`, `messages/uk.json`                                               | B1c, B2b, E2a               | 450   |
| U1a   | Card: schedule and result dialogs                                                                                                                                                                                                                    | `components/interviews/*`, `candidate-pipeline-*`, `messages/uk.json`                                                                    | R1                          | 450   |
| U1b   | Card: screening change, interview update, reschedule, no-show; from the second candidate no-show propose rejection with `CANDIDATE_UNRESPONSIVE` (§3.2; the domain has no function for it)                                                           | same                                                                                                                                     | U1a                         | 450   |
| U1c   | Card: reject, withdraw, move back, undo at «Співбесіда» and «Поліграф» (incl. HR); ready text after a cancellation; ON_HOLD/CANCELLED warnings                                                                                                       | same, `components/applications/move-back-dialog.tsx`, close dialog                                                                       | U1b, E2c                    | 400   |
| U2    | Card: email status, manual mark, resend                                                                                                                                                                                                              | `components/interviews/*`, `messages/uk.json`                                                                                            | U1c, W1                     | 350   |
| U3    | Board drops, home task rows                                                                                                                                                                                                                          | `components/{applications,home}/*`                                                                                                       | U1a, T1                     | 350   |
| C1a   | Calendar and `.ics` API with vertical, participants, recruiter summary and their authz (§6)                                                                                                                                                          | `services/calendar.ts`, `repositories/calendar.ts`, `lib/schemas/calendar.ts`, routes                                                    | D1a, E1b, B0                | 450   |
| C1b-1 | Calendar page, nav, toolbar, filters, «Список», phone week strip and day list, panel as `Sheet`, muted and screen states; desktop opens «Список», the other views are not shown                                                                      | `app/(dashboard)/calendar`, `components/calendar/*`, `lib/nav.ts`, `messages/uk.json`                                                    | C1a                         | 400   |
| C1b-2 | Hour grid «Тиждень» and «День», overlaps, now-line, «Показати вихідні», grid keyboard, docked panel                                                                                                                                                  | `components/calendar/*`                                                                                                                  | C1b-1                       | 400   |
| Q1    | Closing: E2E, Newman, OpenAPI, screenshots, `docs/PROGRESS.md`, doc alignment (header)                                                                                                                                                               | `tests/{e2e,postman}`, `screenshots/`, `docs/*`                                                                                          | U1a–U3, C1b-2, E2b          | 400   |

| Parallel rule                     | Detail                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today                             | M1c (M1a, M1b, E1a, D1a are done or in progress)                                                                                                                                      |
| Chains                            | B0 → B1a → B1b → B1c / B2a → B2b; E2a → E2b / E2c; C1a → C1b-1 → C1b-2                                                                                                                |
| Release                           | M1a and M1b merge first and alone (release boundary, §14.1). D1a merges after S14. B0 starts after M1a and D1a. B1a releases the later stages                                         |
| Shared files, one slice at a time | `messages/uk.json` (E1b → M1c → T1, U1a–U3, C1b-1, C1b-2), `server/events/index.ts` (B0), `repositories/interview.ts` (B1a → B1b → B1c → B2a), `lib/interview-options.ts` (D1a → M1b) |
| Gates                             | Code review all; security: M1c, B0, B1a–B2b, E1a, E2a–E2c, R1, C1a; performance: D1b, T1, U1a, C1a, C1b-1, C1b-2; screenshots U1a–U3, C1b-1, C1b-2                                    |

| Gap                                                                                      | Design     | Slices                     |
| ---------------------------------------------------------------------------------------- | ---------- | -------------------------- |
| G1 screening call change and its letters                                                 | §3.2, §7.1 | M1a, B2a, W1, U1b          |
| G2 new proposal after a counter; request only before start; after start only via no-show | §3.2       | M1a, B2b, U1b              |
| G3 ready text after a cancellation                                                       | §4, §11    | E2c, U1c                   |
| G4 reject, withdraw, move back at POLYGRAPH                                              | §3.1, §6   | M1a, B0, B1a, U1c          |
| G5 `.ics`, company name, sender, reply-to                                                | §7.2, §7.6 | E1a, E1b, E2a              |
| G6 hosted `pg_cron` caller                                                               | §7.5       | E2b                        |
| G7 ON_HOLD and CANCELLED                                                                 | §3.3, §7.4 | M1a, B1a–B2b, E2a, R1, U1c |
| G8 Head Recruiter task for a repeated request                                            | §10        | B2b, T1, U3                |
| G9 closing slice                                                                         | —          | Q1                         |

## 16. Test plan

| Layer       | Cases                                                                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | §3 rows allowed and refused; vacancy matrix §3.3; boundaries at start, start + 2 h, −24 h, −1 h, DST; slots; on behalf; second no-show; undo per `closed_from_stage`; guard §7.4; letter type incl. link only |
| Authz       | §6 per role, allowed and denied; other vertical 404; sourcer 403; TL floor; `can()` = `scopeWhere()`; DTOs without address                                                                                    |
| Integration | counters = recount; replay and hash mismatch; summary survives a TL result; move back from POLYGRAPH and TL_INTERVIEW; undo restores rows; partial uniques                                                    |
| Concurrency | confirm vs no-show; Pass vs a new request (one wins, or the result closes the request); T08 vs vacancy delete; two dispatchers send once; cancel vs claim; finalize vs undo                                   |
| Email       | Mailpit: invite with `.ics` and reply-to, change, reminders with injected clock, unconfigured, no consent, ON_HOLD, CANCELLED, retry, quota, missed cron then catch-up, PII log scan                          |
| API, E2E    | OpenAPI, Newman; schedule → reschedule → result per Recruiter and TL; HR at POLYGRAPH; mobile TL flow; screenshots roles × themes × viewports                                                                 |
| Perf        | EXPLAIN of §12, bundle check, tasks and calendar timing                                                                                                                                                       |

## 17. Risks

| #   | Risk                                                                                | Mitigation                                                    |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| R1  | Company name and domain unknown: letters stay off on hosted environments            | Manual path; set before release                               |
| R2  | `pg_cron`/`pg_net` unavailable or calls lost                                        | §7.5: catch-up, `after()`, daily backstop, external scheduler |
| R3  | 100 letters per day, shared with login mail: a full quota also blocks sign-in links | Warning on quota errors; review volume before launch          |
| R4  | Card bundle headroom about 2.2 kB                                                   | §13; measure in U1a                                           |
| R5  | 3.1 readers assume screening only                                                   | §1.1 with regression tests                                    |
| R6  | After Pass the application waits at POLYGRAPH until 3.4                             | Reject, withdraw, move back exist                             |
| R7  | Seeded rows at TL_INTERVIEW and later lack interview rows                           | D1b seed                                                      |
| R8  | The owner's work address is visible to the candidate (reply-to)                     | Owner decision (D200)                                         |

## 18. Decisions after D200 (D202) and open points

| Question      | Decision                                                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q-241         | No move back on CANCELLED from any stage (replaces D194 (8) on move back). FILLED: reschedule, no-show, letters and reminders as usual; forward moves stay blocked                           |
| Q-242         | Reminder subject «Нагадування про співбесіду · {компанія}»; screening change «Скринінг-дзвінок перенесено · {компанія}»; `.ics` only in TL invitation and change letters; {імʼя} = full name |
| Q-243         | RESCH-03 counts per application                                                                                                                                                              |
| Q-244         | Move back from POLYGRAPH: the same interview SCHEDULED again, result cleared, kept in history                                                                                                |
| Q-245         | Restored past time: result or no-show; a new time only through a no-show                                                                                                                     |
| Q-246         | Cancellation text «Добрий день, {імʼя}! Співбесіду {дата} о {час} (за Києвом) скасовано.»                                                                                                    |
| Q-247         | A result or no-show after the start closes the open request (§3)                                                                                                                             |
| D202 (8)–(10) | Team Lead task «Перегляньте час співбесіди»; link-only letter; UX texts N1–N26                                                                                                               |

No open product question blocks a slice. The texts that were missing or outdated are decided in D203.
