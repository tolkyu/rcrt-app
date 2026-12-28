# ADR-031: Admin force move between pipeline stages

Status: accepted (2026-12-28, D297, D299). Sources: PRD PIPE-02, PIPE-03, PIPE-06; `pipeline-state-machine.md` T26, §4; D181, D182, D189, D194, D241, D251, D297.

## Context

- PIPE-02: stages are skipped only by an Admin force move, with a comment and a flag in the timeline. It never bypasses the polygraph and its PDF. It is forbidden out of `PROBATION`.
- The code has the permission `application.force_move` (Admin, global, aal2; `server/authz/permissions.ts`) and the actor kind `ADMIN_FORCE`. No action, route or UI exists.

## Options

| Option                                                | Result                                                                                                         |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A. Any active stage to any active stage (literal T26) | Backward force moves repeat all of §4 compensation in a second place; offers and attempts need new rules       |
| **B. Forward skips only (chosen)**                    | One small pure function. Backward stays with «Повернути на етап» (T25), one step at a time                     |
| C. A new row in `PIPELINE_TRANSITIONS`                | Dynamic target; it would widen the `application.stage_changed` pair list of `tolkyu/p37-stage-guard`. Rejected |

## Decision

- Force move goes **forward only**, and only where no single normal action exists. It narrows T26 (question Q-281).
- One exception: `POLYGRAPH → OFFER` on an older confirmed pass (Q-282).

### 1. Matrix

`F` = allowed. `F*` = allowed with the polygraph gate (§1.2). `N` = normal move exists. `B` = move back exists (one step). `IT` = 409 `INVALID_TRANSITION`. `PI` = 409 `PROBATION_IMMUTABLE`. `N`, `B` and `IT` cells all answer 409 `INVALID_TRANSITION` on this route.

| From \ To       | NEW       | IN_WORK      | SUBMITTED_TO_TL | TL_INTERVIEW | POLYGRAPH | OFFER            | PROBATION         | REJECTED, WITHDRAWN, PASSED, FAILED |
| --------------- | --------- | ------------ | --------------- | ------------ | --------- | ---------------- | ----------------- | ----------------------------------- |
| NEW             | IT        | N T04        | F               | F            | F         | F*               | PI                | IT                                  |
| IN_WORK         | IT (D194) | IT           | N T05           | F            | F         | F*               | PI                | IT                                  |
| SUBMITTED_TO_TL | IT        | B            | IT              | N T06 + T08  | F         | F*               | PI                | IT                                  |
| TL_INTERVIEW    | IT        | IT (B twice) | B               | IT           | N T09     | F*               | PI                | IT                                  |
| POLYGRAPH       | IT        | IT (B)       | IT (B)          | B            | IT        | F* (normal: T14) | PI                | IT                                  |
| OFFER           | IT        | IT (B)       | IT (B)          | IT (B)       | B         | IT               | N T20 only, so PI | IT                                  |
| PROBATION       | PI        | PI           | PI              | PI           | PI        | PI               | PI                | PI                                  |
| Terminal        | IT        | IT           | IT              | IT           | IT        | IT               | PI                | IT                                  |

- Terminal stages are never a source or a target: use reject, withdraw, T29, T03 or the probation undo.
- Allowed targets are therefore only `SUBMITTED_TO_TL`, `TL_INTERVIEW`, `POLYGRAPH`, `OFFER`. The route still accepts any stage, so every refused cell answers with its 409 code.

### 1.1 Vacancy

| Vacancy                                       | Result                                     |
| --------------------------------------------- | ------------------------------------------ |
| `OPEN`                                        | allowed                                    |
| `ON_HOLD`                                     | 409 `VACANCY_ON_HOLD` (D182: no advancing) |
| `FILLED`, `CANCELLED`, `DRAFT`, deleted       | 409 `VACANCY_NOT_OPEN`                     |
| No Team Lead and source is `NEW` or `IN_WORK` | 409 `VACANCY_HAS_NO_TEAM_LEAD`             |

### 1.2 Polygraph gate (target `OFFER`)

- Take the newest attempt of **this application** that has a result row. It must be `PASSED` (confirmed by review), and the file of its last result revision must exist and not be deleted. Else 409 `POLYGRAPH_MANDATORY`.
- This refuses: no polygraph; only unconfirmed or returned results; a later `FAILED`, `NOT_CONFIRMED` or cancelled attempt with a result.
- A later open attempt without a result (from T25b, D241) does not block; it is cancelled.
- In practice `OFFER` is reachable only after a move back from `OFFER`.

### 2. Entry data and effects

Common to every allowed pair:

| Item                                                                  | Effect                                                                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Data                                                                  | `targetStage`, `comment`                                                                                                         |
| `version`, `stage_entered_at`, `last_activity_at`, candidate activity | as every transition (`server/repositories/application-transition.ts` `transitionApplicationRow`, `touchCandidateActivity`)       |
| Counters                                                              | `moveStageCount` (`server/repositories/vacancy-stage-count.ts`)                                                                  |
| `max_stage_reached`                                                   | `max(old, rank(target))`, never recomputed. Skipped stages give the reach: Team Lead from `SUBMITTED_TO_TL`, HR from `POLYGRAPH` |
| Team Lead, source `NEW`/`IN_WORK`                                     | `team_lead_id` = vacancy Team Lead (D189), `submitted_at` = now                                                                  |
| Team Lead, later source                                               | unchanged                                                                                                                        |
| Open screening (source `IN_WORK`)                                     | `cancelOpenInterview` (`server/repositories/interview.ts`). It did not happen, so it is not completed                            |
| Pending hand-over                                                     | none possible: it exists only on `REJECTED`                                                                                      |
| Offers                                                                | untouched. No pair leaves `OFFER`                                                                                                |
| Tasks                                                                 | computed from state; old ones disappear and the target ones appear. No task is written                                           |
| Routing, `routed`, owner, sourcer, bonus                              | untouched                                                                                                                        |

Per target:

| Target            | Admin also gives                                     | Columns                                                                                                                        | Records                                                                                                                                                                            |
| ----------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUBMITTED_TO_TL` | nothing                                              | `tl_decision='PENDING'`, `tl_remind_on`, `tl_escalate_on` as in `server/services/application-transition-screening.ts` (submit) | no screening notes or summary; the Meet link is not required                                                                                                                       |
| `TL_INTERVIEW`    | `scheduledAt` (future), `meetUrl`, `durationMinutes` | `tl_decision='ACCEPTED'`; `tl_decided_at/by/for` stay as they are (Q-283)                                                      | `insertInterview` + `recordInterviewWrite` as in `server/services/application-interview-schedule.ts`; interviewer = application Team Lead                                          |
| `POLYGRAPH`       | nothing (HR comes from the queue)                    | `tl_decision='ACCEPTED'`                                                                                                       | `insertUnassignedAttempt`, as T09. No interview and no feedback                                                                                                                    |
| `OFFER`           | nothing                                              | `tl_decision='ACCEPTED'`                                                                                                       | gate §1.2. From `POLYGRAPH`, `cancelOpenAttempt` (`server/services/shared/polygraph-attempts.ts`) already runs in `applyTransition`. The HR of a cancelled attempt is not notified |

Compensation: none beyond the cancellations above, because no pair goes backwards.

Later moves on a force-moved row:

| Case                                                              | Behaviour                                                                                                                           |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Move back `POLYGRAPH → TL_INTERVIEW` with no interview held       | nothing to reopen (`reopenCompletedInterview` returns). The stage has no interview; a second move back and a new schedule repair it |
| Move back `SUBMITTED_TO_TL → IN_WORK` with no completed screening | same: «Передати тімліду» creates the screening row                                                                                  |
| Move back `OFFER → POLYGRAPH`                                     | new attempt as D241                                                                                                                 |
| Reject, then undo                                                 | as T29, D251                                                                                                                        |

### 3. API

`POST /api/v1/applications/{applicationId}/force-move`, `operationId: forceMoveApplication`, `requireGrant: 'application.force_move'`, idempotent (`Idempotency-Key`).

Body (`lib/schemas/application.ts`), strict discriminated union on `targetStage`:

```ts
{ expectedVersion; targetStage: Exclude<Stage, 'TL_INTERVIEW'>; comment }
{ expectedVersion; targetStage: 'TL_INTERVIEW'; comment; scheduledAt; meetUrl; durationMinutes? }
```

- `comment`: `multilineReason(APPLICATION_CLOSE_COMMENT_MAX)`, required.
- `targetStage` that is not a stage: 400.

| Status             | When                                                                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200                | `ApplicationDto`; an idempotent replay returns the stored application                                                                                                                     |
| 400                | body; `scheduledAt` in the past (`time_in_past`)                                                                                                                                          |
| 401 `MFA_REQUIRED` | Admin at aal1                                                                                                                                                                             |
| 403                | no `application.force_move` grant (checked before any read)                                                                                                                               |
| 404                | application or candidate deleted or unknown                                                                                                                                               |
| 409                | `STALE_STATE`, `INVALID_TRANSITION`, `PROBATION_IMMUTABLE`, `POLYGRAPH_MANDATORY` (new code), `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `VACANCY_HAS_NO_TEAM_LEAD`, `IDEMPOTENCY_KEY_REUSED` |
| 429                | candidate write limit                                                                                                                                                                     |

Order and locks are those of `applyTransition` (`server/services/application-transition.ts`): idempotency claim, candidate, vacancy, application `FOR UPDATE`, version, plan, compare-and-set.

Code shape:

```ts
// server/domain/pipeline/force-move.ts (pure)
export const FORCE_TARGETS = [
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
] as const;
export type ForceTarget = (typeof FORCE_TARGETS)[number];
export interface ForceMoveFacts {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
  readonly hasTeamLead: boolean; // application or vacancy, per source stage
  readonly polygraphProven: boolean;
}
export function forceMoveRefusal(
  facts: ForceMoveFacts,
  to: Stage,
): TransitionRefusal | 'POLYGRAPH_MANDATORY' | null;
export function forceTargets(facts: ForceMoveFacts): readonly ForceTarget[];
```

- `applyTransition` gets two optional hooks, not a copy: `judge` (replaces `releasedPlan`) and `event: 'application.force_moved'` (replaces the `stage_changed` event, its addressees and the audit action, and sets `forced`).
- Add `application.force_move` to `ApplicationWritePermission` (`server/authz/candidate-scope.ts`).
- No migration.

### 4. Event, audit, history, live updates

| Item                 | Value                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event                | `application.force_moved`, `forced: true` → `actor_kind='ADMIN_FORCE'`, `GENERAL`, payload `{from, to}` (schema refuses a pair outside the matrix), `pii {comment}` |
| Not written          | `application.stage_changed`                                                                                                                                         |
| Also written         | `interview.scheduled` (target `TL_INTERVIEW`), `polygraph.cancelled` (from `POLYGRAPH`)                                                                             |
| Audit                | `application.force_moved`, `forced: true`, before and after `{stage, version}`; add to `lib/audit-constants.ts` group `applications`                                |
| Candidate history    | add the type to `lib/candidate-history.ts`, `candidate-history-text.ts`, `server/services/candidate-card.ts`; show the comment                                      |
| Stage bar dates      | add the type to `server/domain/pipeline/stage-entries.ts` and the query in `server/repositories/candidate-history.ts`. Skipped stages have no date                  |
| Vacancy history      | add the type to its allowlist, schema and text, like `stage_changed`                                                                                                |
| Change feed          | `entityType 'application'`, kind `stage_changed` (existing invalidation)                                                                                            |
| Notification         | nothing is sent before Phase 5; the event stores `recipientUserIds` now (D300, see below)                                                                           |
| Statistics (Phase 4) | a funnel must not count skipped stages as passed; read `application.force_moved` as an entry into `to` only                                                         |

Addressees of the future notices (D300):

- Stored in `recipientUserIds` of `application.force_moved` through the shared `addressees()` rules: the acting user, inactive users and duplicates are left out, and the key is absent when nobody remains.
- Owner of the application.
- Team Lead: the vacancy Team Lead when the source is `NEW` or `IN_WORK`, else the one on the application. Every target is visible to the Team Lead, so VIS-01 is not widened.
- HR of the polygraph: only when the move cancels an attempt in status `SCHEDULED`.
- No reason text and no other PII; candidate and vacancy history responses do not carry the list.

What `tolkyu/p37-stage-guard` needs to know:

- No force row in `PIPELINE_TRANSITIONS` or `PROBATION_TRANSITIONS`: `isStageMove` stays as it is, and force pairs never pass through `application.stage_changed`.
- The trigger `application_closed_stage_guard` needs no exception: no force source is terminal.
- Nothing else. Whichever branch merges second resolves `server/events/index.ts` by hand.

### 5. UI

| Item                        | Design                                                                                                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Place                       | Candidate card only, application menu «Дії з кандидатурою» (desktop menu and phone sheet, `components/candidates/candidate-pipeline-menu.tsx`), last item. Not on the board, no drag                                                                                |
| Visibility                  | DTO field `forceTargets?: ForceTarget[]` on the card application, sent only to a holder of the permission when the list is not empty. No field, no item. Computed by `forceTargets()` in `server/services/candidate-card-pipeline.ts`; not added to `BOARD_ACTIONS` |
| Menu                        | Must render at `NEW` … `POLYGRAPH` even when the menu has no other item                                                                                                                                                                                             |
| Dialog                      | `components/applications/force-move-dialog.tsx`, lazy (`next/dynamic`; card limit 185 kB, D193). `FormDialog` pattern of `pipeline-form-dialog.tsx`                                                                                                                 |
| Fields                      | 1. new stage (only `forceTargets`, nothing preselected); 2. for `TL_INTERVIEW`: date and time, duration, Meet link, Team Lead name (read only); 3. comment, required                                                                                                |
| Consequences before confirm | Change with the chosen stage: skipped stages; «примусове переміщення» mark; accept of the Team Lead recorded; screening cancelled; attempt created or cancelled                                                                                                     |
| Confirm                     | disabled until stage, comment and required fields are valid                                                                                                                                                                                                         |
| Errors                      | `PipelineError`; 409 `STALE_STATE` refreshes the card; 401 shows the MFA action                                                                                                                                                                                     |
| Success                     | toast, card invalidation as other actions (`use-pipeline-action.ts`, kind `forceMove`)                                                                                                                                                                              |
| Phone                       | the same sheet and dialog; 44 px targets; the confirm button stays visible with the keyboard open                                                                                                                                                                   |

Hot path: the card read gains one `EXISTS` for the polygraph gate, by `application_id`, only for a permission holder. The write is one transaction of the same size as T08. PERF budgets do not change.

### 6. Slices (each at most about 400 changed lines; generated files not counted)

| #   | Content                                                                                | Files                                                                                                                                                                                                         | Tests                                                                                                                           |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Pure plan, gate rule                                                                   | `server/domain/pipeline/force-move.ts`, `tests/unit/force-move.test.ts`                                                                                                                                       | every source × target pair (11 × 11) with its code; every vacancy status; no Team Lead; gate true/false                         |
| S2  | Event, audit, history, stage bar, texts, T26 row and §4 of `pipeline-state-machine.md` | files of §4, `messages/uk.json`                                                                                                                                                                               | event schema refuses bad pairs and missing `forced`; history text; `stageEntries`                                               |
| S3  | Schema, gate query, hooks, service, route, OpenAPI, Postman                            | `lib/schemas/application.ts`, `server/repositories/polygraph.ts`, `application-transition.ts`, new `server/services/application-force-move.ts`, `app/api/v1/applications/[applicationId]/force-move/route.ts` | allowed: one integration case per `F`/`F*` source–target group, with columns, interview, attempt, counters, reach, event, audit |
| S4  | Refusals, authz, concurrency                                                           | `tests/integration/applications-force-move*.test.ts`                                                                                                                                                          | see below                                                                                                                       |
| S5  | Card DTO, menu, dialog                                                                 | `lib/schemas/candidate-card.ts`, card repository and service, UI files of §5                                                                                                                                  | DTO field present for Admin aal2 only; dialog unit tests                                                                        |
| S6  | E2E and captures (desktop and phone, light and dark); run all card E2E specs           | `tests/e2e/`                                                                                                                                                                                                  | Admin moves `NEW → TL_INTERVIEW`; Head Recruiter sees no item                                                                   |

S4 cases:

| Group       | Cases                                                                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Denied      | Head Recruiter, Recruiter, Head HR, HR, Team Lead → 403; Finance → 404 at the route; Admin aal1 → 401; deleted application → 404                                                    |
| Refused     | every `N`, `B`, `IT`, `PI` cell through the service; each vacancy status; no Team Lead; gate: none, pending review, returned, later fail, later cancelled with result, deleted file |
| Body        | empty comment, unknown field, interview data missing or extra, past time                                                                                                            |
| Concurrency | two force moves (one `STALE_STATE`, counters move once); force vs reject; force vs submit; force vs polygraph confirm or result; force vs vacancy hold; replay; key reused          |

## Consequences

| Plus                                                                          | Minus and risk                                                                                                               |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| No second compensation engine; probation and terminal rules cannot be reached | T26 is narrower than documented; a jump back needs several move backs                                                        |
| Existing functions do all writes                                              | Force-moved rows lack screening data, feedback or an interview; every screen at a later stage must accept that (cover in S6) |
| Guard branch is unaffected                                                    | `applyTransition` is shared by every transition: the hooks must default to today's behaviour                                 |
|                                                                               | Every consumer of `application.stage_changed` must be checked for `force_moved` (list in §4)                                 |
|                                                                               | A polygraph write that does not lock the application row could race the gate: S3 verifies the lock                           |

### 7. New UI texts (approved, D299)

| Key (`messages/uk.json`)                        | Text                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| `applications.pipeline.menu.forceMove`          | Примусово перемістити                                                    |
| `applications.pipeline.forceMove.title`         | Примусово перемістити?                                                   |
| `…forceMove.stage`                              | Новий етап                                                               |
| `…forceMove.needStage`                          | Оберіть новий етап                                                       |
| `…forceMove.comment`                            | Причина переміщення                                                      |
| `…forceMove.consequenceSkipped`                 | Кандидатура пропустить етапи: {stages}.                                  |
| `…forceMove.consequenceMark`                    | В історії буде позначка «Примусове переміщення».                         |
| `…forceMove.consequenceAccept`                  | Прийняття тімлідом буде зафіксовано без його рішення.                    |
| `…forceMove.consequenceScreening`               | Відкритий скринінг буде скасовано.                                       |
| `…forceMove.consequenceAttempt`                 | Буде створено спробу поліграфа без призначеного HR.                      |
| `…forceMove.confirm`                            | Перемістити                                                              |
| `…forceMove.done`                               | Кандидатуру переміщено на етап «{stage}»                                 |
| `applications.pipeline.error.polygraphRequired` | Немає підтвердженого поліграфа з PDF. Перевести на етап «Офер» не можна. |
| candidate and vacancy history, `forceMoved`     | Примусове переміщення: {from} → {to}                                     |
| same, `forceMovedBare`                          | Примусове переміщення кандидатури                                        |
| audit journal, `application.force_moved`        | Кандидатуру переміщено примусово                                         |

Reused, under `applications.pipeline` unless noted: `schedule.consequenceStage`, `schedule.scheduledAt`, `schedule.duration`, `schedule.durationInvalid`, `schedule.teamLead`, `submit.meetUrl`, `meet.invalid`, `decline.needComment`, `decline.commentTooLong`, `error.onHold`, `error.notOpen`, `error.noTeamLead`, `error.timeInPast`, `error.stale`, `applications.polygraph.cancelConsequence`, `candidates.stages.*`.

## Owner decisions (D299: every recommendation accepted)

| №     | Question                                                                                                                 | Options                                                                                                           | Recommendation                                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Q-281 | May a force move go backwards, or to «Новий»?                                                                            | a) no, forward only; b) any active stage                                                                          | a) «Повернути на етап» already goes back step by step and cleans up correctly; D194 does not offer a return to «Новий» |
| Q-282 | After a return from «Офер», may Admin move to «Офер» again on the earlier confirmed polygraph, without a new one (D241)? | a) yes, if no newer result exists; b) no, only a new polygraph                                                    | a) it keeps PIPE-02 and T26, and repairs a mistaken return                                                             |
| Q-283 | When the Team Lead stage is skipped, how is his decision recorded?                                                       | a) accepted, with no author and no task for him; b) «Прийнято від імені тімліда» with a task «Зафіксовано за вас» | a) he decided nothing; the history shows the force move                                                                |
| Q-284 | Approve the texts of §7?                                                                                                 | a) approve; b) change                                                                                             | a)                                                                                                                     |

## Errata (implementation)

| №   | ADR says                                       | Code does                                                            | Why                                                                                      |
| --- | ---------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | The open screening is cancelled from `IN_WORK` | The open interview is cancelled from every source                    | A move from `TL_INTERVIEW` would leave a scheduled interview and block a later move back |
| 2   | Force targets live in the domain module        | `FORCE_TARGETS` and the pairs live in `lib/force-move.ts`            | The event schema and the client need them                                                |
| 3   | The usual read scope gives 404                 | A deleted candidate needs an explicit condition in `applyTransition` | Without it the move answered 200                                                         |
| 4   | The dialog is loaded with `next/dynamic`       | `React.lazy` inside the lazy pipeline dialog                         | Same split, one way of lazy loading (engineering self-check)                             |
| 5   | The dialog shows the Team Lead name            | The card sends `teamLeadName` at `NEW` to the Admin                  | The vacancy Team Lead is the interviewer there                                           |
| 6   | List of reused texts                           | Also `slots.needTime`                                                | An empty interview time needs a blocker text                                             |
