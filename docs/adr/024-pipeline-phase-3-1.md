# ADR-024 — Pipeline part 3.1: NEW → IN_WORK → SUBMITTED_TO_TL, Team Lead decision, close/undo, kanban, «Мої задачі»

- Status: Accepted; owner said go for Phase 3 on 2026-12-21
- Date: 2026-12-17, updated 2026-12-20.
- PRD: PIPE-01/02/06/07/08/09/10, ROUTE-03/07 (data only), HIST-01..03, RESCH-04 (no), UI-01/07, PERF-02..05; decisions D134, D138, D142, D152, D177–D182, D186 (partly), D188, D189, D193 (card budget 185000 bytes, not merged yet).
- Builds on: ADR-002, 003, 004, 007, 008, 012 (lock order), 021 (write order, scopes), 022. Docs aligned in the same change: `pipeline-state-machine.md`, `erd.md`, `authz-matrix.md`, `architecture.md`.
- Migration number: **0035** (0034 belongs to attachments). If 0035 is taken at merge time, use the next free number.

## 1. Verified code state (2026-12-20, worktree after merge of PR 83)

| Fact                                                                                                                                                                                                                                                                                                                | Evidence                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Domain table holds only T01, T23 (`NEW`), T24 (`NEW`)                                                                                                                                                                                                                                                               | `server/domain/pipeline/transitions.ts`, `close-application.ts`               |
| One route per action, `defineRoute`, `idempotent: true`, body has `expectedVersion` only (no `expectedStage`)                                                                                                                                                                                                       | `app/api/v1/applications/[applicationId]/reject/route.ts`                     |
| Close writer: idempotency claim → `lockAuthors` (users `FOR SHARE`, sorted) → candidate `NO KEY UPDATE` → application `FOR UPDATE` → CAS → counters → event + audit                                                                                                                                                 | `services/application-close.ts`, `services/shared/application-close-write.ts` |
| Stage counters: decrement then increment, `gt count 0` else `STAGE_COUNT_DRIFT`                                                                                                                                                                                                                                     | `repositories/vacancy-stage-count.ts`                                         |
| `application` already has `team_lead_id`, `tl_decision`, `tl_decided_at`, `submitted_at`, `routed`, `routed_from_application_id`, `closed_*`, `max_stage_reached`                                                                                                                                                   | `server/db/schema.ts`                                                         |
| No `interview`, `comment`, `task` table; no dnd library; no `RealtimeBridge`; `emitChange()` exists but no service calls it; no `realtime.send` trigger in migrations                                                                                                                                               | grep of `schema.ts`, `package.json`, `server/db/migrations`                   |
| Board indexes IDX-01/02/03/51 are **not** built; only `application_vacancy_stage_idx`, `application_owner_idx (owner_id, candidate_id)`, `application_team_lead_idx (team_lead_id, candidate_id)`, `application_sourcer_idx`, `application_vertical_stage_idx (vertical_id, max_stage_reached, candidate_id)` exist | `schema.ts`                                                                   |
| Cron in `vercel.json`: only `files-cleanup` (daily); 5-minute jobs need Pro or an external scheduler (ADR-004)                                                                                                                                                                                                      | `vercel.json`                                                                 |
| Timeline reads a default-deny type allowlist (`HISTORY_EVENT_TYPES`) and an `exists(application readable)` clause; only `GENERAL` sensitivity; `entity_event_pii` is never read by the timeline                                                                                                                     | `lib/candidate-history.ts`, `candidate-scope.ts` `candidateEventReadWhere`    |
| `GET /rejection-reasons` exists, gated by `application.reject.recruiting`                                                                                                                                                                                                                                           | `app/api/v1/rejection-reasons/route.ts`                                       |
| Vacancy Team Lead can only be set from null (`TEAM_LEAD_ALREADY_SET`)                                                                                                                                                                                                                                               | `services/vacancy-team-lead-set.ts`                                           |
| Not verified: real EXPLAIN plans of the board query, the bundle size of a new board route, Vercel plan for 5-minute cron, whether `import()` of a client component under a conditional RSC branch is excluded from the CI «initial JS» count                                                                        | needs measurement in S1/S9/S10                                                |

## 2. Scope

| In 3.1                                                                                                                                                                                               | Out (where it goes)                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| T04 start screening, T05 submit to Team Lead, T06 accept, T07 decline, T23/T24 widened to `NEW…SUBMITTED_TO_TL`, T25 move back `SUBMITTED_TO_TL → IN_WORK`, T29 undo of a rejection (5 s and 7 days) | T08–T10 TL interview, reschedule, no-show, candidate emails, calendar (3.2)                                         |
| «On behalf of the Team Lead» flag (D178), `VACANCY_ON_HOLD` guard (D182)                                                                                                                             | Routing and the hand-over target (3.3); T02, T03 «Повернути в роботу» (3.3)                                         |
| Hand-over step (5-second window, D179) **without routing**                                                                                                                                           | Polygraph, offer, probation (3.4–3.6)                                                                               |
| Card: sub-state, actions, screening data per role, timeline events                                                                                                                                   | Comments, @mentions (CAND-04), private notes (CAND-07): own slice/ADR after 3.1 («3.1b»)                            |
| Kanban on «Кандидати» (D138), `interview` table (screening rows only)                                                                                                                                | Notification delivery, bell, staff emails, reminders delivery (Phase 5, D177); manual personal tasks (Phase 5, D55) |
| «Мої задачі» for TL, Recruiter, Head Recruiter (derived, no table)                                                                                                                                   | Statistics deltas (Phase 4; 3.1 only writes the events and marks nothing)                                           |
| Vacancy side: D189 Team Lead change/remove, D134 position guard, D152 «На іншу вакансію»                                                                                                             | Bonus snapshot (Phase 4)                                                                                            |

## 3. Decisions

| #   | Decision                                                                                                                                                                                                                                                 | Main trade-off                                                                                     | Rejected (one line)                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | **One route per action** (`start-screening`, `submit-to-tl`, `tl-accept`, `tl-decline`, `move-back`, `undo-close`, plus existing `reject`/`withdraw`), all calling one service `applyTransition` and one domain table. `architecture.md` §2.1 is updated | More route files; in exchange typed OpenAPI/Postman per action and no change to the Phase 2 routes | A single `POST /transitions` with a discriminated union: loses per-action OpenAPI docs and the shipped contract |
| 2   | **`expectedVersion` is the only staleness token** (every write bumps `version`; stage cannot change without it)                                                                                                                                          | Slightly less explicit than version + stage                                                        | `expectedStage` as well: redundant, not in shipped routes                                                       |
| 3   | **«On behalf» is derived from data**: `tl_decided_by ≠ application.team_lead_id`; separate permission `application.tl_decision.on_behalf` for Recruiter/Head Recruiter/Admin                                                                             | Two codes instead of one; each rule has its own allowed/denied test                                | A role check inside the handler (hides the rule from `can()`); a client flag (spoofable)                        |
| 4   | **Rejection closes at once; the hand-over is delayed in the data** (`handover_due_at = now + 5 s`, §6)                                                                                                                                                   | The application is `REJECTED` for 5 s before the notification/hand-over; undo is a reopen          | Client-only timer, in-function sleep, `DECLINE_PENDING` sub-state (§6)                                          |
| 5   | **Screening notes and Team Lead summary live in `entity_event_pii`** of the `interview.completed` event (ERD T-D11), read by one repository function                                                                                                     | One indexed lookup per card; purge-safe; no free-text column                                       | A `screening_note` table: a second purge path                                                                   |
| 6   | **Stage counters are updated by one helper `moveStageCount(from, to)` that locks the two rows in `STAGES` order**                                                                                                                                        | Replaces decrement-then-increment (not deadlock-safe once back moves exist)                        | Keep two calls: tx A (IN_WORK→SUBMITTED) and tx B (SUBMITTED→IN_WORK) can deadlock                              |
| 7   | **Lock order: users → candidate → vacancy `FOR SHARE` → application `FOR UPDATE` → counters → inserts**; vacancy writers touching applications lock vacancy then applications by id                                                                      | A transition briefly blocks vacancy edits                                                          | Application before vacancy: deadlocks with D189 and D152                                                        |
| 8   | **Board: one vertical per view, one SQL statement, keyset per column**; counts capped at 1000                                                                                                                                                            | Admin and mixed-role users pick a vertical (D194)                                                  | Cross-vertical board: needs a global ordering index and leaks cross-vertical load                               |
| 9   | **«Мої задачі» is derived from application state** (UNION of index-backed selects), item DTO has `kind` + `source:'SYSTEM'` so Phase 5 personal tasks merge                                                                                              | No task history, no «done» state                                                                   | A `task` table now: duplicates state, drift risk                                                                |
| 10  | **Change feed: write rows in 3.1 services, build the Realtime trigger and bridge in S11**; focus-refetch is the fallback                                                                                                                                 | Boards are stale until S11 ships                                                                   | Polling: wasteful; Postgres Changes: scaling limit (ADR-007)                                                    |

## 4. Data (migration 0035; DB engineer writes the SQL)

### 4.1 `application` columns

| Column                           | Type                     | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tl_decided_by`                  | uuid FK `app_user`, null | Who recorded Accept/Decline; «on behalf» ⇔ differs from `team_lead_id`                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tl_rejected_at`                 | timestamptz null         | TL decline (and 3.2 interview reject); input for the 180-day skip (ROUTE-07). Cleared by undo                                                                                                                                                                                                                                                                                                                                                                                                             |
| `tl_remind_on`, `tl_escalate_on` | date null (Kyiv)         | PIPE-09: submit date + 2 / + 4 working days Mon–Fri; set at T05, cleared on decision/move-back. Tasks read these, no scan                                                                                                                                                                                                                                                                                                                                                                                 |
| `closed_from_stage`              | text null                | Target of undo (D181). CHECK: only active stages; null allowed for legacy closed rows                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `handover_due_at`, `handover_at` | timestamptz null         | `handover_due_at` = end of the 5-second window; `handover_at` = the window closed and the notification event was written. **It does not mean «passed on to a next Team Lead»**: that fact is `routed = true` (a successor application exists, set by 3.3 in the finalizer transaction). In 3.1 and under ROUTE-04 (no next vacancy) `routed` stays false. CHECK `handover_at IS NULL OR handover_due_at IS NOT NULL`; 3.3 adds `NOT routed OR handover_at IS NOT NULL`. Set only for Team Lead rejections |

Backfill: `closed_from_stage` from the last `application.stage_changed.from` event of closed rows (null if none). `handover_*` stay null for legacy rows.

### 4.2 New table `interview` (screening rows only in 3.1)

Columns as ERD §2.3 (`kind`, `status`, `meet_url` **nullable** for `SCREENING`, `scheduled_at`, `duration_minutes` default 45, `interviewer_id`, `result`, `result_recorded_by`, `completed_at`). CHECKs: `meet_url` required for `TL_INTERVIEW` and for `COMPLETED`; PIPE-04 pattern; one open interview per application (partial unique). `reschedule_request` arrives in 3.2.

### 4.3 Other

- `rejection_reason.offered_to_team_lead boolean NOT NULL DEFAULT false`; true for `TL_DECLINED_PROFILE`, `SALARY_MISMATCH`, `OTHER` (D194).
- Indexes (all partial on ACTIVE, planner-matching predicates from ERD §0):
  - IDX-01 `(vertical_id, stage, stage_entered_at DESC, id DESC)` — board.
  - IDX-02 `(owner_id, stage, stage_entered_at DESC, id DESC)` and IDX-51 `(sourcer_id, stage, …)` — Recruiter `own` board and tasks.
  - IDX-03 `(team_lead_id, stage, stage_entered_at DESC, id DESC) WHERE max_stage_reached >= 3` — TL board and tasks.
  - `application(handover_due_at) WHERE handover_at IS NULL AND handover_due_at IS NOT NULL` — finalizer.
  - `interview(application_id, scheduled_at DESC)`.
- Grants/RLS for `interview` like other app tables (`app_rw` DML, RLS enabled).
- Seed (D142): seeded applications at `IN_WORK`/`SUBMITTED_TO_TL` get real `interview` rows, `team_lead_id`, `tl_decision`; perf seed distributes stages so a column holds thousands of rows at 50k.

### 4.4 Migration 0035 as built (S1)

- `vacancy_team_lead_chk` relaxed to `recruiter_initiated OR team_lead_id IS NOT NULL OR status <> 'DRAFT'` (D189: a Team Lead may be removed from a live vacancy; `recruiter_initiated` keeps recording the origin).
- Extra CHECKs: `application_closed_from_chk` (value in `ACTIVE_STAGES` and row in an archive stage), `application_tl_remind_chk` (both dates null or both set, escalate after remind), `application_handover_chk`.
- `interview`: no `version` and no soft delete (ERD §2.3); FKs `RESTRICT`; CHECKs `interview_{kind,status,duration,meet_url,meet_url_required,interviewer,result,completed,cancelled}_chk`; partial unique `interview_open_uq`.
- Grants to `app_rw`: `interview` SELECT, INSERT, UPDATE on `status, meet_url, scheduled_at, duration_minutes, interviewer_id, result, result_recorded_by, completed_at, cancelled_at, updated_at` (no DELETE). `application` UPDATE on the seven new columns plus `team_lead_id, max_stage_reached, tl_decision, tl_decided_at, submitted_at` (3.1 writes them; the Phase 2 grants stay).
- Indexes: `application_board_{vertical,owner,sourcer,team_lead}_idx`, `application_handover_due_idx`, `interview_application_idx`. Phase 2 indexes stay (merge/drop is Phase 7 after `idx_scan` review).
- Backfill: `closed_from_stage` from the last `application.stage_changed` event whose `to` equals the stored archive stage; null otherwise.
- Rollback (manual, before any 3.1 route is deployed; it drops the data of the new columns and of `interview`): `DROP TABLE app.interview;` `DROP INDEX app.application_board_vertical_idx, app.application_board_owner_idx, app.application_board_sourcer_idx, app.application_board_team_lead_idx;` `ALTER TABLE app.application DROP COLUMN tl_decided_by, DROP COLUMN tl_rejected_at, DROP COLUMN tl_remind_on, DROP COLUMN tl_escalate_on, DROP COLUMN closed_from_stage, DROP COLUMN handover_due_at, DROP COLUMN handover_at;` `REVOKE UPDATE (team_lead_id, max_stage_reached, tl_decision, tl_decided_at, submitted_at) ON app.application FROM app_rw;` `ALTER TABLE app.rejection_reason DROP COLUMN offered_to_team_lead;` `ALTER TABLE app.vacancy DROP CONSTRAINT vacancy_team_lead_chk, ADD CONSTRAINT vacancy_team_lead_chk CHECK (recruiter_initiated OR team_lead_id IS NOT NULL);` (fails if a live vacancy already has no Team Lead) `DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797836738350;`. `application-pipeline-schema.test.ts` runs exactly this, re-applies 0035 through the migrator and compares the backfill.

## 5. Domain, service, transaction

### 5.1 Domain (`server/domain/pipeline/`, pure, injected clock)

`transitions.ts` becomes the full 3.1 table (`from[]`, `to`, `permission`, `onBehalfPermission?`, required data). New pure functions (types only):

```ts
export type UndoFacts = {
  readonly closedAt: Date;
  readonly closedBy: string;
  readonly closedFromStage: ActiveStage | null;
  readonly handoverDueAt: Date | null;
  readonly handoverAt: Date | null; // notification written; not «passed on»
  readonly routed: boolean; // a successor application exists (3.3)
};
export type UndoDecision =
  | {
      readonly ok: true;
      readonly window: '5S' | '7D';
      readonly compensateHandover: boolean; // handover_at was set: revoke the notification event
    }
  | {
      readonly ok: false;
      readonly code:
        'PASSED_ON_TO_NEXT_TL' | 'UNDO_WINDOW_EXPIRED' | 'UNDO_NOT_AVAILABLE';
    };
export declare function undoDecision(
  facts: UndoFacts,
  actor: {
    readonly id: string;
    readonly canUndo7d: boolean;
    readonly canClose: boolean;
  },
  now: Date,
  policy: { readonly deciderGraceMs: number; readonly headRecruiterDays: 7 },
): UndoDecision;
export declare function addWorkingDays(from: KyivDate, days: number): KyivDate; // Mon–Fri, no holiday calendar (PIPE-09)
export declare function isOnBehalf(
  state: { readonly teamLeadId: UserId | null },
  actorId: UserId,
): boolean;
export declare function availableActions(
  state: ApplicationState,
  mctx: MachineContext,
): readonly AvailableAction[]; // card buttons, board drop targets, API guards: one source
```

Guards in 3.1: `VACANCY_ON_HOLD` and `VACANCY_NOT_OPEN` for forward actions only (T04–T06); reject, withdraw, move back and undo stay possible (D182). `MEET_LINK_REQUIRED` at T05 only (D179). Server grace for the 5-second window: `deciderGraceMs = 2000` (network latency; the UI shows 5 s).

### 5.2 Write order and locks (every 3.1 write)

1. `requirePermission(application.read)`; `hasAnyGrant(write code)` else 403 (Finance 404).
2. Rate limit (shared candidate-write limiter, 30/user/minute) and Zod `.strict()` body per ADR-021 order (body parsed after the scoped read and `can`).
3. Transaction: idempotency claim → `lockAuthors` (users `FOR SHARE`, sorted ids) → unlocked scoped read of `(candidateId, vacancyId)` → candidate `NO KEY UPDATE` → vacancy `FOR SHARE` → application `FOR UPDATE` with read/write scope → re-check `candidateId` and `vacancyId` unchanged (merge, D152 move) else 409 `STALE_STATE`.
4. Guards (pure `plan()`), version CAS, `moveStageCount`, application/candidate `last_activity_at`, interview row, `max_stage_reached`, event(+pii), audit, `emitChange`.
5. External effects (emails) never inside the transaction (3.2).

Lock-order consequence for D189/D152: vacancy writers take users → vacancy `FOR NO KEY UPDATE` → applications ordered by id, never a candidate lock after an application lock. This serializes with transition/create `FOR SHARE` while remaining compatible with the event foreign key's `FOR KEY SHARE`; changing Team Lead or position does not change a referenced vacancy key.

### 5.3 Idempotency

Reuse `claimIdempotencyKey` (`user + operation + key`, TTL as Phase 2). Operations: `application.start_screening`, `.submit_to_tl`, `.tl_accept`, `.tl_decline`, `.move_back`, `.undo_close`. Replay answers 200 with the current scoped read (existing behaviour); same key with a different body hash → 409 `IDEMPOTENCY_KEY_REUSED`. The hand-over finalizer needs no key (guarded by `handover_at IS NULL`). Version CAS covers double-click; the key covers a retry after a lost response.

### 5.4 Counters

`moveStageCount(tx, vacancyId, from, to)` updates the two `vacancy_stage_count` rows in `STAGES` order, `STAGE_COUNT_DRIFT` kept. Undo and move back use the same helper. Nightly recount (`recountStageCounts`) stays the safety net.

### 5.5 S6 as built (close, move back, reasons audience)

- `reject` and `withdraw` now run through `applyTransition` (same operation names, request hash, status codes, event and audit shape at `NEW`; `via` is absent for them). They write `closed_from_stage`, cancel an open `SCHEDULED` screening (`cancelled_at = now`) in the same transaction and keep `tl_decision`, reminders and `max_stage_reached` so that undo (S5) can restore the sub-state.
- `move-back` (T25): refused on a `CANCELLED` vacancy (`VACANCY_NOT_OPEN`, D202 (1), ADR-025 §14.2.1); clears `tl_decision`, `tl_decided_at/by`, both reminder dates; keeps `submitted_at` and `team_lead_id`; re-opens the latest `COMPLETED` screening as `SCHEDULED`; sets `max_stage_reached` to the target rank (Team Lead scope shrinks). Body `{expectedVersion, comment}`, comment required, only in the purgeable side row.
- Hooks for S5 in `TransitionDefinition`: `via` may be `null`; `details(step)` returns `reasonCode`, `onBehalf`, `window` (payload and audit `after`) and `comment` (side row only); `canUndoClose` feeds the machine; `recomputesMaxStage`. No separate audit action: the audit row keeps `application.stage_changed` with `via` in `after` (the viewer label list stays closed); S5 adds an action override if it needs one.
- `GET /rejection-reasons?audience=RECRUITER|TEAM_LEAD`: `RECRUITER` needs `application.reject.recruiting`, `TEAM_LEAD` needs `application.tl_decision` or `.on_behalf` and lists `offered_to_team_lead` reasons. The route no longer sets `requireGrant`; the service checks the grant, so an invalid `audience` (400) is answered before a missing grant (403).

### 5.6 S5a as built (Team Lead decision, hand-over)

- `tl-accept` keeps the stage: no `stage_changed` event and no counter step; it writes `application.tl_accepted {onBehalf}` and the audit action `application.tl_accepted` (label «Рішення тімліда: прийнято»). `applyTransition` gets `writeWhere`, `grants` and `inPlaceAudit`; `afterWrite` is optional.
- Authorization is per code and per row: write scope is `team_lead_id = me AND tl_decision scope` OR `team_lead_id IS DISTINCT FROM me AND on_behalf scope`; the machine receives only the codes `can()` grants for that row. `tlDecisionPermission` is not used because it returns the first match, which is `tl_decision` for every Admin (global grant) and then refuses an on-behalf call.
- `tl-decline` sets `tl_decided_at/by` (source of the on-behalf flag and of the PIPE-08 task), keeps `tl_decision = PENDING` and both reminder dates; the undo (S5b) must clear `tl_decided_at/by` together with `handover_*`, `tl_rejected_at` and `closed_*`.
- Finalize sets only `handover_at`: no `version` or `updated_at` bump, so an undo with the version the client already holds still works inside the grace window.
- Finalize runs in the lock order candidate `NO KEY UPDATE` → vacancy `FOR SHARE` → application `FOR UPDATE`; the cron takes the application with `SKIP LOCKED`, one transaction per row, keyset batches by `(handover_due_at, id)`.
- Cron answers 404 without a valid secret, as ADR-004 and `files-cleanup`. The finalize route needs `Content-Type: application/json` like every unsafe route, with an empty or `{}` body.

### 5.7 S5b as built (undo of a rejection, D196)

- `POST /applications/{id}/undo-close` runs through `applyTransition` (`application.undo_close`, `{expectedVersion, comment?}`). Two paths as in §6: the decider (5 s + 2 s grace; only Team Lead declines carry `handover_due_at`, so a recruiter reject gets no 5-second path, D196 rule 6) and `application.reject.undo` (Head Recruiter of the vertical, Admin; 7 Kyiv days).
- Grants per row: `tlDecisionGrants` plus `can(reject.undo)`; `canUndoClose` is a function of those grants, so own vs on-behalf comes from the row, never from the first matching grant. The write scope is `tlDecisionWhere OR reject.undo`.
- Restores `closed_from_stage`; clears `closed_*`, `tl_rejected_at`, `handover_*`; clears `tl_decided_at/by` only when the close was a decline (`tl_rejected_at` set), so an accepted decision survives the undo of a recruiter reject. A restored `SUBMITTED_TO_TL` row gets `team_lead_id` of the vacancy now (D196 rule 3) and, while `tl_decision = PENDING`, `tl_remind_on/tl_escalate_on` = undo day +2/+4 working days (rule 4).
- The screening that the reject cancelled (`cancelled_at = closed_at`) returns to `SCHEDULED` with its Meet link (rule 1). `application.handover_revoked` is written when `handover_at` was set.
- Vacancy `CANCELLED` or deleted: 409 `VACANCY_NOT_OPEN`; `OPEN`, `ON_HOLD`, `FILLED` allowed (rule 2). Another active application of the candidate for the position: 409 `ACTIVE_APPLICATION_IN_GROUP` (rule 5). New refusal `VACANCY_HAS_NO_TEAM_LEAD` when a `SUBMITTED_TO_TL` restore finds no Team Lead on the vacancy (the application would have no decider); approved by the owner in D197 (2026-12-22).
- A system reason (`offered_in_form = false`) is `UNDO_NOT_AVAILABLE`. A caller who is neither the decider nor holds `reject.undo` gets 403; the loser of a race with the decider path can see 403 instead of `STALE_STATE` because the application is no longer closed.
- D196 item 8: `tlSummary` max 500 (`APPLICATION_TL_SUMMARY_MAX`), `screeningNotes` stay 2000.
- Copy keys: `applications.pipeline.undoErrors.{inGroup,expired,passedOn,noTeamLead,vacancyClosed,notAvailable}` (last three: D197).

## 6. The 5-second undo (D179, D181)

A serverless function cannot hold a timer. Options:

| Option                                            | Behaviour                                                                                 | Verdict                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| A. Client holds the request for 5 s               | Nothing persisted until then                                                              | Rejected: tab close, offline or crash loses the decision; a recruiter can act on the application meanwhile               |
| B. `after()` with a 5 s sleep                     | Server finishes later                                                                     | Rejected: not durable on crash/deploy, pays for idle time                                                                |
| C. **Close now, delay the hand-over in the data** | `REJECTED` is written at once with `handover_due_at = now + 5 s`; hand-over runs when due | **Chosen**                                                                                                               |
| D. `DECLINE_PENDING` sub-state, close later       | Application stays `SUBMITTED_TO_TL`                                                       | Rejected: a limbo state every reader, task and board must know; the 7-day undo needs reopen logic anyway, which C reuses |
| E. Queue service (QStash, Inngest)                | Exact 5 s                                                                                 | Rejected: paid, new infrastructure (ADR-004)                                                                             |

Option C details:

- **Close**: T07 writes `stage=REJECTED`, `closed_from_stage`, `tl_rejected_at`, `handover_due_at`, `stage_changed {via:'TL_DECLINE', onBehalf, reasonCode}`. The ROUTE-06 slot is freed at once; if someone adds the same candidate to the group inside 5 s, undo fails with `ACTIVE_APPLICATION_IN_GROUP`.
- **Undo (T29)** — one action, two authorizations:
  - Both paths are blocked only by `routed = true` (a successor application exists): 409 `PASSED_ON_TO_NEXT_TL` → use «Повернути в роботу» (3.3). `handover_at` alone never blocks undo.
  - 5-second path: actor is `closed_by`, still holds the code that allowed the close, `routed = false`, `now ≤ handover_due_at + grace` (also when the finalizer already ran inside that grace).
  - 7-day path: `application.reject.undo` (Head Recruiter of the vertical, Admin), `routed = false`, within 7 days (until the end of Kyiv day 7, D194). Valid also long after finalize when no next Team Lead was found (3.1 always; 3.3 under ROUTE-04).
  - Effect: stage back to `closed_from_stage`, `closed_*`, `tl_rejected_at`, `handover_*` cleared, `tl_decision` as before, counters moved, `stage_changed {via:'UNDO_REJECT', window}`. If `handover_at` was set, the same transaction writes `application.handover_revoked` (same addressees as the `handed_over` it cancels, except the actor of the undo) so Phase 5 can retract the notification.
- **Finalize (`POST /applications/{id}/handover`)**: any reader of the application may call it; it only completes already-decided work. Tx: lock application; if `handover_at IS NOT NULL`, stage not `REJECTED`, or due in the future → 200 no-op; else set `handover_at`, write `application.handed_over` (SYSTEM actor, addressees in payload as D93: owner, and from 3.3 the next Team Lead), `emitChange`. In 3.1 no routing runs; 3.3 plugs `routing.nextVacancy` and creation of the new application into this step.
- **Triggers**: (1) the client, when its 5-second toast ends; (2) cron `handover-finalize` every 5 minutes (batches of 500 by the partial index, `job_run` key = 5-minute slot); no lazy side effects on reads.
- **Race**: undo and finalize both lock the row `FOR UPDATE`. Finalize first, then undo: undo succeeds and compensates (`handover_revoked`). Undo first, then finalize: finalize sees stage ≠ `REJECTED` and is a no-op. In 3.3 the finalizer creates the successor and sets `routed` in one transaction, so an undo sees either no successor (allowed) or `routed = true` (409 `PASSED_ON_TO_NEXT_TL`).
- **Repeated decline**: undo clears `handover_*`; the application is back at `SUBMITTED_TO_TL` with `tl_decision = PENDING`, so a new decline opens a new window (`handover_due_at = now + 5 s`) and a new `handed_over` event. Notification dedupe keys include `closed_at`, so a second window never collides with the first.
- **Accepted cost**: if the client never calls finalize, the hand-over and its notification are late by up to 5 minutes. Exact seconds would need a queue (rejected).

## 7. Events, timeline, redaction

| Event                                                                          | Payload (`v:1`)                                                                                                                      | pii                         | Timeline                       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- | ------------------------------ |
| `application.stage_changed` (exists; add optional `via`, `onBehalf`, `window`) | `from, to, reasonCode?, via?: 'START_SCREENING'\|'SUBMIT_TO_TL'\|'TL_DECLINE'\|'MOVE_BACK'\|'UNDO_REJECT', onBehalf?, window?`       | `comment`                   | all readers of the application |
| `interview.scheduled`                                                          | `kind:'SCREENING', interviewId`                                                                                                      | —                           | allowlist add                  |
| `interview.completed`                                                          | `kind:'SCREENING', interviewId`                                                                                                      | `screeningNotes, tlSummary` | row visible; pii never         |
| `application.tl_accepted`                                                      | `onBehalf`                                                                                                                           | —                           | allowlist add                  |
| `application.handed_over`                                                      | `{}` (actor SYSTEM; addressee ids in the row correlation, D93)                                                                       | —                           | allowlist add                  |
| `application.handover_revoked`                                                 | `{}` (written by the undo when `handover_at` was set; same addressees as the `handed_over` it cancels, except the actor of the undo) | —                           | allowlist add                  |

Addressees (`payload.recipientUserIds`, D93, D177) are a fact of the moment of the event: the delivery of Phase 5 must check access and activity again before it sends. `vacancy.team_lead_assigned` addresses the assigned Team Lead and the vacancy's recruiters (STORY-VAC-03-2); «new Team Lead informed» in STORY-VAC-08-1 describes a change of Team Lead and does not narrow this list.

Rules: one stage change = one `stage_changed` row (flags in the payload, no duplicate semantic event); a seed scan test keeps ADR-021 N-6 (no other application or vacancy id in a payload). `lib/candidate-history.ts` allowlist and the card Zod union are extended in S7; a type not in the allowlist never reaches a card.

S13/D189: every null-to-Team-Lead assignment, including assignment after removal, emits the existing `vacancy.team_lead_assigned {teamLeadId, by}` and keeps the history copy «Тімліда призначено». Replacing or removing an existing Team Lead emits one `vacancy.team_lead_changed {from, to, by}`; `to: null` renders «Тімліда знято». Each application actually reassigned emits `application.team_lead_changed {from, to, by}`; S13 does not add it to the candidate timeline allowlist (S7 owns that extension). Vacancy history shows only the single vacancy event for the operation.

Redaction by surface:

| Datum                                                  | Admin          | Head Recruiter | Recruiter (owner/sourcer) | Team Lead (own)             | Head HR / HR                                                   |
| ------------------------------------------------------ | -------------- | -------------- | ------------------------- | --------------------------- | -------------------------------------------------------------- |
| Stage rows, reason code, on-behalf flag                | yes            | yes            | yes                       | yes                         | yes (only applications that reached POLYGRAPH)                 |
| Screening notes, TL summary (card field, not timeline) | yes            | yes            | yes                       | yes (D178)                  | yes, only applications that reached POLYGRAPH (D194)           |
| Reject/decline comment                                 | no in timeline | no             | no                        | no                          | no (Phase 2 rule; stays in `entity_event_pii` and Admin audit) |
| Previous Team Lead's reason/feedback                   | —              | —              | —                         | never to the next TL (D188) | —                                                              |

## 8. Authorization

Codes (added to `permissions.ts`, `authz-matrix.md` §2.3):

| Code                                | Roles and scope                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `application.tl_decision`           | Admin G, Team Lead `sub`                                                                                                                                           |
| `application.tl_decision.on_behalf` | Admin G, Head Recruiter V, Recruiter own (owner only for write)                                                                                                    |
| `application.reject.undo`           | Admin G, Head Recruiter V                                                                                                                                          |
| existing, widened by stage          | `move.in_work`, `move.submitted_to_tl` (Admin, HREC, REC owner); `reject.recruiting`, `withdraw` (HREC any stage, REC owner); `move_back.recruiting` (Admin, HREC) |

Write order is ADR-021's. Every row needs an allowed and a denied test:

| Case                                                                                            | Expected                                                 |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Recruiter owner starts screening / submits own application                                      | 200                                                      |
| Recruiter who is only sourcer                                                                   | 403 (reads, cannot write)                                |
| Recruiter of another vertical, or application out of scope                                      | 404                                                      |
| Head Recruiter of the vertical records TL accept «on behalf»                                    | 200, `onBehalf=true`                                     |
| Head Recruiter of another vertical                                                              | 404                                                      |
| Team Lead of the application accepts/declines                                                   | 200, `onBehalf=false`                                    |
| Team Lead of another vacancy                                                                    | 404                                                      |
| Team Lead tries `start-screening`, `submit-to-tl`, `move-back`                                  | 403                                                      |
| Team Lead accepts an application at `IN_WORK`                                                   | 404 (scope floor `max_stage ≥ 3`)                        |
| HR / Head HR / Finance on any 3.1 action                                                        | 403 (Finance 404)                                        |
| TL declines then undoes within 5 s                                                              | 200; after due + grace → 409 `UNDO_WINDOW_EXPIRED`       |
| TL tries the 7-day undo                                                                         | 403                                                      |
| Head Recruiter undoes after 3 days, finalizer already ran, no next Team Lead (`routed = false`) | 200, `handover_revoked` written                          |
| Same, successor application exists (`routed = true`, 3.3)                                       | 409 `PASSED_ON_TO_NEXT_TL`                               |
| Team Lead declines again after an undo                                                          | 200, new 5-second window                                 |
| Forward action while vacancy `ON_HOLD`                                                          | 409 `VACANCY_ON_HOLD`; reject/withdraw/move-back allowed |
| Stale `expectedVersion`                                                                         | 409 `STALE_STATE`, body only fields of a readable row    |
| Handover endpoint on an invisible application                                                   | 404                                                      |
| Board/tasks: foreign-vertical or non-scoped rows                                                | never returned, counts included (VIS-02)                 |

Admin writes need `aal2` per existing MFA rules; `can()` and `scopeWhere()` must agree on the same fixtures (matrix §6 contract test).

## 9. Routing preparation (D180, no routing built)

| Needed by 3.3                                                           | Prepared in 3.1                                                                                                                                                                                                            |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hand-over hook                                                          | `handover_due_at/handover_at` and the finalize step; 3.3 adds routing + the successor application and sets `routed = true` inside it, in one transaction. «Passed on» = `routed`, not `handover_at`                        |
| Per-person TL rejection history (180 full days, available from day 180) | `tl_rejected_at` + frozen `team_lead_id` from submit; read through the existing `application_candidate_idx`; the `routingRejectionCooldownDays` setting exists                                                             |
| Same owner, no second screening                                         | New application starts at `SUBMITTED_TO_TL` with `tl_decision=PENDING`; summary is copied as an event on the new application (readers never walk the chain). Single repository function `findScreeningData(applicationId)` |
| Routing group                                                           | `application.position_id` and `application_active_in_group_uq` exist                                                                                                                                                       |
| Vertical switch                                                         | `vertical.auto_routing_enabled` exists, default true (D188)                                                                                                                                                                |
| Capacity from accepted offers (D182)                                    | Offers do not exist yet; 3.3/3.5 compute it at routing time (rare path); `architecture.md` §8.1 now carries `committedCount`                                                                                               |
| TL list for the direct-submit/decline form                              | `rejection_reason.offered_to_team_lead`                                                                                                                                                                                    |

The `routed` CHECK (`routed ⇒ REJECTED`) is compatible: 3.3 sets it in the finalizer, after which undo is no longer possible.

## 10. API (all `/api/v1`, Zod `.strict()`, `Idempotency-Key` on writes)

| Method and path                               | operationId            | Permission                         | Notes                                                                                           |
| --------------------------------------------- | ---------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| POST `/applications/{id}/start-screening`     | `startScreening`       | `application.move.in_work`         | `{expectedVersion, scheduledAt, meetUrl?}`                                                      |
| POST `/applications/{id}/submit-to-tl`        | `submitToTeamLead`     | `application.move.submitted_to_tl` | `{expectedVersion, meetUrl?, screeningNotes, tlSummary}`; 409 `MEET_LINK_REQUIRED`              |
| POST `/applications/{id}/tl-accept`           | `acceptByTeamLead`     | `tl_decision` or `.on_behalf`      | `{expectedVersion}`                                                                             |
| POST `/applications/{id}/tl-decline`          | `declineByTeamLead`    | same                               | `{expectedVersion, reasonCode, comment?}`; reasons with `offered_to_team_lead`                  |
| POST `/applications/{id}/move-back`           | `moveApplicationBack`  | `move_back.recruiting`             | `{expectedVersion, comment}`                                                                    |
| POST `/applications/{id}/undo-close`          | `undoApplicationClose` | `reject.undo` or decider           | `{expectedVersion, comment?}`                                                                   |
| POST `/applications/{id}/handover`            | `finalizeHandover`     | `application.read`                 | no body, idempotent no-op                                                                       |
| POST `/applications/{id}/reject`, `/withdraw` | existing               | widened `from`                     |                                                                                                 |
| GET `/applications/{id}`                      | `getApplication`       | `application.read`                 | version, sub-state, `actions[]`, `onBehalf`, `screening` (roles in §7 only)                     |
| GET `/applications/board`                     | `listApplicationBoard` | `application.read`                 | `verticalId` required; `vacancyId?`, `mine?`; first page of every column, counts capped at 1000 |
| GET `/applications/board/{stage}`             | `listBoardColumn`      | `application.read`                 | keyset cursor `(stageEnteredAt, id)`, opaque and signed like `candidate-cursor`                 |
| GET `/me/tasks`                               | `listMyTasks`          | `application.read`                 | `{items[], total (cap 99)}`                                                                     |
| GET `/rejection-reasons?audience=TEAM_LEAD`   | existing, extended     | grant checked per audience         | the current route is gated by `reject.recruiting` only                                          |
| cron `/api/cron/handover-finalize`            | —                      | `CRON_SECRET`                      | every 5 min                                                                                     |
| existing vacancy `team-lead` route            | extended               | `vacancy.team_lead.set`            | change/remove per D189: `TEAM_LEAD_CHANGE_BLOCKED`, `TEAM_LEAD_REMOVE_BLOCKED`                  |

OpenAPI and Postman regenerate through the coordinator-owned commands after merge.

Board filters in a readable vertical: an unknown or out-of-scope `vacancyId` returns 200 with empty columns (zero counts and no cards), rather than revealing whether that vacancy exists. A vertical outside the caller's read scope still returns 404.

## 11. Kanban and «Мої задачі»

**Board read model.** One statement: `unnest(stages)` joined `LATERAL` to an index-ordered `LIMIT 21` page per stage, plus a capped `count(*)` per stage (`LIMIT 1001` inside). Scope predicate comes from the existing application read scope (Recruiter `own` = owner OR sourcer: two index arms). Per-card DTO selects only: ids, `version`, candidate name/initials, vacancy ref, owner ref, `stageEnteredAt`, sub-state, `isOwner`, `actions[]` (drop targets from `availableActions`, one pure call per card, no query). No contacts (TL rule D20). Columns `NEW…PROBATION` all shown; stages not built yet are read-only. Filters in 3.1: vertical (required), vacancy, «мої». A position filter has no index and waits for measurement (D194).

**Drop rules.** Drop on the next column opens the same dialog as the card button (T04: call time; T05: Meet link, notes, summary); back one column opens the move-back dialog; reject/withdraw only from the card menu. The dialog components live in `components/applications/` and are shared by card and board.

**S10 as built (accepted deviations).**

| Item               | As built                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------- |
| Table/board switch | Server component rendered by both pages (not in `candidates/layout.tsx`)                     |
| Keyboard           | Space picks a card up and drops it; Enter opens the card; `m` opens «Перемістити до…»        |
| Filters            | No filter chips                                                                              |
| Team Lead          | Footer buttons «Прийняти» / «Відхилити», no `⋯` menu                                         |
| Card link          | `?app=` (the parameter the candidate card reads; the UX text `?application=` is wrong)       |
| Drag               | Kept: chunk imported on mouse enter, press or focus of the board; skipped on coarse pointers |
| Other recruiter    | No D198 sentence on a board card: a card the user cannot move has no menu                    |
| Withdrawn access   | 401, 403, 404, MFA or a changed actor or grant closes the board and clears its cache         |
| «Лише мої»         | Checkbox, not a switch: the project has no shared switch                                     |
| Single vertical    | The vertical name as the value, without the form hint                                        |

**Tasks (derived).**

| Role                       | Item                                                                                        | Source (index)                                          |
| -------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Team Lead                  | «Рішення по кандидату» (overdue when `tl_remind_on ≤ today`)                                | `application_team_lead` IDX-03, `tl_decision='PENDING'` |
| Team Lead                  | «Зафіксовано за вас» (on-behalf decision; kept 3 days, D194)                                | `tl_decided_by ≠ me`                                    |
| Recruiter / Head Recruiter | «Почніть скринінг» (own `NEW`), «Передайте тімліду» (own `IN_WORK`, chip when no Meet link) | IDX-02                                                  |
| Head Recruiter / Admin     | «Тімлід не відповів» (`tl_escalate_on ≤ today`)                                             | IDX-01                                                  |

Each arm is `LIMIT 50`; arms `UNION ALL`ed in one statement. Staff delivery of reminders is Phase 5 (D177).

## 12. Change feed and cache

- Every 3.1 writer calls `emitChange` (`application` entity, `vertical` topic) in its transaction (rows only).
- S11 adds the `AFTER INSERT` trigger → `realtime.send` (private channels, policy per ADR-007/DG-11), `RealtimeBridge` in the shell and key mapping. Payload stays opaque ids (no stage, no actor).
- Keys: `['applications','board',filters]`, `['application',id]`, `['tasks','me']`, `['candidate',id]`, `['timeline','application',id]`. Optimistic board moves roll back on any 409 and refetch the board. ADR-007 line «Stage moves send expectedStage» is superseded by decision 2.
- Until S11, `refetchOnWindowFocus` and mutation `onSettled` invalidation keep boards acceptable (unverified in real use).

## 13. Performance

| Item               | Budget / design                                                                                                                                                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Board request      | P95 < 150 ms server (PERF-02), checked only in the isolated perf run; CI EXPLAIN checks index use and no seq scan on `application`, without a wall-clock threshold. The former 40 ms EXPLAIN figure is an internal optimisation target, not a product gate (coordinator decision 2026-12-22); seeds: 10k and 50k |
| S9 measured query  | Initial inline lateral query, HREC / Recruiter / TL: 10k = 17.199 / 5.486 / 3.171 ms; 50k = 86.517 / 15.665 / 10.567 ms, no application seq scan. 50k HREC: capped counts about 38 ms, card arm about 48 ms (bitmap scan and sort, repeated candidate probes). Preserve this shape; revisit HREC in Phase 7.     |
| Phase 7 HREC       | Latest 50k query observation: 106.126 ms; the HREC page-arm cost grows with active applications per vertical. Planned optimisation: ids-first lateral LIMIT, then EXISTS filters; preserve the current inline query for S9.                                                                                      |
| Card DTO           | P95 < 100 ms; one extra indexed lookup for screening data                                                                                                                                                                                                                                                        |
| Mutation           | P95 < 120 ms; about 16 statements per write (estimate, not measured) at 1–2 ms each in-region                                                                                                                                                                                                                    |
| Tasks              | one statement, arms `LIMIT 50`, uses IDX-01/02/03                                                                                                                                                                                                                                                                |
| Card route JS      | 177.41 kB today; budget 185000 bytes after D193 merges (180000 until then). Action bar server-rendered from `actions[]`, tiny client island; every dialog is `lazy()`; no new dependency on the card route                                                                                                       |
| `/candidates` list | 179.49 kB of 180: **no growth allowed**; the table/board switch is two links in `candidates/layout.tsx` (server)                                                                                                                                                                                                 |
| Board route        | New route `/candidates/board`, own budget 180000 bytes; columns server-rendered; drag-and-drop (dnd-kit, about 10–13 kB gz, estimate) is imported on first pointer/focus intent, never initial; keyboard and touch use the «Перемістити» menu. No virtualization in 3.1: 20 cards per page, «Показати ще»        |
| Measure first      | S1 records the shell baseline of `/candidates/board`; if the shell alone leaves under 8 kB, drop dnd to menu-only and escalate                                                                                                                                                                                   |

## 14. Failure cases

| Case                                                                           | Behaviour                                                                          |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Lost response, client retries                                                  | same `Idempotency-Key` → 200 replay; different body → 409 `IDEMPOTENCY_KEY_REUSED` |
| Two users act on one card                                                      | loser 409 `STALE_STATE`; board refetches                                           |
| Candidate merged or application moved to another vacancy between read and lock | `candidateId`/`vacancyId` re-check → 409 `STALE_STATE`                             |
| Vacancy put `ON_HOLD` while a dialog is open                                   | 409 `VACANCY_ON_HOLD`                                                              |
| Vacancy Team Lead removed before T05                                           | 409 `VACANCY_HAS_NO_TEAM_LEAD`; after T05 change is blocked (D189)                 |
| Meet link missing or malformed                                                 | 409 `MEET_LINK_REQUIRED` / 400 validation                                          |
| Team Lead undo after the 5-second window; undo when a successor exists         | 409 `UNDO_WINDOW_EXPIRED` / `PASSED_ON_TO_NEXT_TL`                                 |
| Undo while the candidate was added to the group again                          | 409 `ACTIVE_APPLICATION_IN_GROUP`                                                  |
| Client never finalizes; cron down                                              | hand-over late; `job_run` age alert; no data loss                                  |
| Counter drift                                                                  | `STAGE_COUNT_DRIFT` rolls the transaction back; nightly recount repairs            |
| Rate limit                                                                     | 429 `RATE_LIMITED`                                                                 |
| Realtime down                                                                  | focus refetch                                                                      |

## 15. Left out of 3.1

TL interview and everything after (3.2–3.6); routing, `ROUTE-08`, T02, T03 (3.3); candidate emails and «Позначити як надіслане вручну» (3.2); comments, @mentions, private notes (3.1b); notification delivery, bell, reminders delivery (Phase 5); personal tasks and tabs (Phase 5); archive screens (Phase 5); statistics (Phase 4); bonus snapshots (Phase 4); virtualized columns (revisit above 200 cards per column); position filter on the board.

## 16. Slice plan

Rules: about 400 diff lines per slice; two lanes so Claude (C) and Codex (X) can work in parallel on **separate files**; a slice names the files it owns, and generated files (`openapi/openapi.json`, Postman, `messages/uk.json` merges, screenshots index) are merged by the coordinator. At most two migrations in 3.1: S1 and S11.

| #   | Slice                                                                                                                                                         | PRD IDs                     | Depends on                   | Lane | Owns (files)                                                                                                                                                                                                                                       | Tests                                                                                                                                                                                                                                                                     | Security                                 | Perf                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------- |
| S1  | Migration 0035 (columns, `interview`, indexes, reason flag, backfill) + Drizzle schema + shared schema constants                                              | PIPE-07, PIPE-09, HIST-03   | —                            | C    | `server/db/schema.ts`, `server/db/migrations/*`, `server/db/seed/*` (seed of real 3.1 data, D142)                                                                                                                                                  | DB integration (constraints, backfill, reversibility), seed check                                                                                                                                                                                                         | light review (grants/RLS on `interview`) | EXPLAIN stub on new indexes                 |
| S2  | Domain: full 3.1 table, `availableActions`, `undoDecision`, `addWorkingDays`, guards                                                                          | PIPE-01/06/07/09/10         | —                            | X    | `server/domain/pipeline/*`                                                                                                                                                                                                                         | exhaustive unit (every from × action × permission set, ties at midnight Kyiv, Friday example 18→22/24.12.2026, 7-day example 11→18.01.2027; undo facts matrix: finalized and not routed → allowed with `compensateHandover`, routed → `PASSED_ON_TO_NEXT_TL`, grace edge) | —                                        | —                                           |
| S3  | Authz: new codes, grants in roles, write predicates for TL and on-behalf, authz fixtures                                                                      | PIPE-08, VIS-01..03         | —                            | C    | `server/authz/*`, `tests/security` fixtures                                                                                                                                                                                                        | unit allowed+denied per code × role, `can()`/`scopeWhere()` contract                                                                                                                                                                                                      | **required**                             | —                                           |
| S4  | Services + routes: `start-screening`, `submit-to-tl`; `applyTransition` skeleton, `moveStageCount`, event registration, interview rows                        | PIPE-01/04, HIST-01         | S1, S2, S3                   | C    | `server/services/application-transition*.ts`, `server/repositories/application*.ts`, `repositories/interview.ts`, `server/events/index.ts`, `lib/schemas/application.ts`, `app/api/v1/applications/[applicationId]/{start-screening,submit-to-tl}` | integration (happy, 404/403/409, idempotency replay, concurrency race, counter = recount), API/Newman cases                                                                                                                                                               | **required**                             | mutation timing                             |
| S5  | Services + routes: `tl-accept`, `tl-decline`, `undo-close`, `handover`, cron `handover-finalize`, job                                                         | PIPE-07/08/09, D178–D181    | S4                           | X    | `server/services/application-tl-decision.ts`, `application-undo.ts`, `application-handover.ts`, `server/jobs/handover-finalize.ts`, `app/api/cron/handover-finalize`, matching route folders                                                       | integration (on-behalf flag, undo 5 s/7 d, 7-day undo after finalize with compensation event, repeated decline opens a new window, finalize vs undo race both orders, cron re-run safe)                                                                                   | **required**                             | cron batch plan                             |
| S6  | Widen `reject`/`withdraw` to `NEW…SUBMITTED_TO_TL`; `move-back`; reasons endpoint audience                                                                    | PIPE-02/06, D178, D181      | S4                           | C    | `services/application-close.ts`, `services/application-move-back.ts`, `rejection-reasons.ts`, route folders                                                                                                                                        | integration incl. HREC any stage, compensation of `tl_decision`/reminders                                                                                                                                                                                                 | **required**                             | —                                           |
| S7  | Read side: card DTO (`version`, sub-state, `actions`, `screening` per role), `GET /applications/{id}`, history allowlist and Zod union                        | CAND-04, HIST-01/02, VIS-02 | S4                           | X    | `lib/schemas/candidate-card.ts`, `server/services/candidate-card.ts`, `server/repositories/candidate*.ts`, `lib/candidate-history.ts`, `server/authz/candidate-scope.ts` (event read)                                                              | integration per-role DTO snapshots, redaction (HR gets the notes only for applications that reached POLYGRAPH), contract test service ≙ HTTP                                                                                                                              | **required**                             | card query timing                           |
| S8  | Card UI: action bar, lazy dialogs (start, submit, accept, decline + 5 s toast with undo, reject, withdraw, move back), stepper update, timeline rows, uk copy | PIPE-01/07, UI-05/06        | S5, S6, S7                   | C    | `components/candidates/*`, `components/applications/*dialog*`, `messages/uk.json` (card keys)                                                                                                                                                      | component, E2E per role (Recruiter, HREC, TL, HR denied), screenshots all roles × themes × viewports                                                                                                                                                                      | —                                        | **required** (bundle ≤ 185000 B after D193) |
| S9  | Board read model: service, repository, schemas, two GET routes, cursor                                                                                        | D138, UI-01, PERF-02/05     | S1, S3                       | X    | `server/services/application-board.ts`, `server/repositories/application-board.ts`, `lib/schemas/application-board.ts`, `app/api/v1/applications/board*`                                                                                           | integration (scope, VIS-02 counts, cursor tamper), EXPLAIN on 10k and 50k seed, k6                                                                                                                                                                                        | **required**                             | **required**                                |
| S10 | Board UI: `/candidates/board`, columns, filters, drop-to-dialog, lazy dnd, mobile stage tabs                                                                  | D138, UI-01/05/07           | S8 (dialogs), S9             | C    | `app/(app)/candidates/board/*`, `components/applications/board/*`, `candidates/layout.tsx` switch                                                                                                                                                  | E2E (drag allowed/forbidden, 409 rollback, keyboard), screenshots                                                                                                                                                                                                         | —                                        | **required** (bundle, INP)                  |
| S11 | Change feed: migration (trigger, `realtime.messages` policy), `RealtimeBridge`, key mapping; add `emitChange` calls where S4–S6 left none                     | ADR-007, PERF-03            | S4                           | C    | `server/db/migrations/*` (second), `components/shell/realtime-bridge.tsx`, `lib/query-keys.ts`                                                                                                                                                     | integration (private channel only, no client INSERT, payload opaque), E2E two tabs                                                                                                                                                                                        | **required** (DG-11)                     | —                                           |
| S12 | «Мої задачі»: `GET /me/tasks`, home block                                                                                                                     | UI-01, PIPE-09              | S4 (columns), S5 (on-behalf) | X    | `server/services/tasks.ts`, `server/repositories/tasks.ts`, `lib/schemas/tasks.ts`, `app/api/v1/me/tasks`, `components/home/*`, `app/(app)/home/*`                                                                                                 | integration (scope per role, no foreign rows), E2E, screenshots                                                                                                                                                                                                           | **required**                             | EXPLAIN, one statement                      |
| S13 | Vacancy side: D189 Team Lead change/remove with propagation, D134 position guard                                                                              | VAC-08, D134, D189          | S1                           | X    | `server/services/vacancy-team-lead-set.ts`, `server/repositories/vacancy.ts` (TL part), `vacancy-published-edit.ts` (guard), vacancy UI select                                                                                                     | integration (lock order vs transitions, blocked at SUBMITTED, `NEW`/`IN_WORK` move), E2E                                                                                                                                                                                  | **required**                             | —                                           |
| S14 | D152 «На іншу вакансію» in the delete dialog                                                                                                                  | D152, ARCH-03               | S4 (`moveStageCount`), S13   | C    | `server/services/vacancy-delete.ts`, delete dialog component                                                                                                                                                                                       | integration (counters of both vacancies, lock order), E2E                                                                                                                                                                                                                 | **required**                             | —                                           |
| S15 | Hardening: full E2E per role, Newman regeneration, screenshot gallery, `pnpm perf:check`, docs/PROGRESS                                                       | all                         | S5–S14                       | C    | `tests/*`, `screenshots/*`, `docs/PROGRESS.md`                                                                                                                                                                                                     | everything green                                                                                                                                                                                                                                                          | review                                   | **required**                                |

Parallel groups (no shared files):

| Wave | Claude lane | Codex lane                                |
| ---- | ----------- | ----------------------------------------- |
| 1    | S1, S3      | S2                                        |
| 2    | S4          | (wait for S4 types) S9 start after S1, S3 |
| 3    | S6, S8      | S5, S7, S9                                |
| 4    | S10, S11    | S12, S13                                  |
| 5    | S14, S15    | —                                         |

Caveats: S5 and S6 both add route folders and touch `openapi.json` and `messages/uk.json` only through the coordinator merge. S7 owns `lib/candidate-history.ts`; S4–S6 only register payloads in `server/events/index.ts` (owned by S4 for the whole 3.1; later slices append in a separate commit after S4 merges). S8 and S10 share dialogs: S10 starts layout and columns first and imports the dialogs after S8 merges. S13 and S14 both touch vacancy code but different files; S14 waits for S13 because of the lock-order rule.

## 17. Product questions, answered by the owner on 2026-12-20 (D194)

| #   | Question                                                                                                             | Decision                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Q1  | The 7 days of «Скасувати відмову»: 168 hours or until the end of the Kyiv day 7 (example 11.01 → 18.01.2027)?        | End of the Kyiv day 7; the domain takes the rule as a parameter                                                         |
| Q2  | Does undo apply to every `REJECTED` (recruiter, TL, HR reasons) or only Team Lead declines? Is `WITHDRAWN` excluded? | Every `REJECTED` that was not passed on to a next Team Lead (`routed = false`); `WITHDRAWN` and system reasons excluded |
| Q3  | Board: one vertical per view with a switcher; filters vertical, vacancy, «мої» (no position filter yet)?             | Yes; add position after the EXPLAIN check                                                                               |
| Q4  | Which reasons may the Team Lead choose when declining?                                                               | `TL_DECLINED_PROFILE` (default), `SALARY_MISMATCH`, `OTHER` (comment required)                                          |
| Q5  | May Head HR and HR read screening notes and the TL summary once the application reaches POLYGRAPH?                   | **Yes** (against the recommendation): whoever sees the application reads them                                           |
| Q6  | How long does «Зафіксовано за вас» stay in the Team Lead's tasks (PIPE-08)?                                          | 3 days, no «seen» tracking                                                                                              |
| Q7  | Move back `IN_WORK → NEW`: PIPE-06 («within IN_WORK … OFFER») read literally excludes it                             | Not offered in 3.1; only `SUBMITTED_TO_TL → IN_WORK`                                                                    |
| Q8  | Forward actions on a `FILLED` or `CANCELLED` vacancy (D182 names only `ON_HOLD`)                                     | Blocked with `VACANCY_NOT_OPEN`; reject, withdraw, move back allowed                                                    |
| Q9  | Screening invitation email needs the Meet link, which is now required only at T05 (D187 vs D179)                     | Send the invitation when the link is first set (3.2); until then the ready text with «Позначити як надіслане вручну»    |
| Q10 | D152 «На іншу вакансію»: which vacancies are valid targets and which stages may move?                                | Open `OPEN` vacancies of the same position and vertical; only applications at `NEW`/`IN_WORK`                           |
| Q11 | Are comments (CAND-04, D178) part of 3.1?                                                                            | Separate slice 3.1b right after S8; does not block 3.1                                                                  |

## 18. Risks and consequences

| Risk                                                                                      | Mitigation                                                        |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Board query plan unverified on 50k; Recruiter `own` is an OR over two indexes             | S9 EXPLAIN gate; fall back to `UNION ALL` of two ordered arms     |
| `/candidates` has 0.5 kB headroom                                                         | No client code added; switch is server markup; measured in S1/S10 |
| New board route baseline unknown                                                          | measure in S1 before S10                                          |
| Hand-over late when the client never calls finalize                                       | 5-minute cron backstop; accepted; owner informed                  |
| 5-minute cron needs Vercel Pro or external scheduler on dev                               | ADR-004 plan; same endpoints, same `job_run` key                  |
| Reopen path (undo) is new compensation code touching counters, ROUTE-06 and `tl_decision` | exhaustive domain tests (S2) and integration races (S5)           |
| Event payload growth (`via`, `onBehalf`) changes a shipped Zod schema                     | optional fields only; `v:1` kept                                  |
| Realtime trigger and policies are security-sensitive and unbuilt                          | S11 requires security review before any board relies on it        |

(+) One state-machine table drives card, board and API; the delayed hand-over needs no queue. (−) Boards are stale until S11; hand-over timing is best-effort within 5 minutes.

## 19. S14 — «На іншу вакансію» (STORY-ARCH-03-2; D152, D194 Q10, D196 Q-220)

Design of 2026-12-22. It extends the shipped delete (`delete-preview`, `delete`); no new route, permission or table. Items marked **OQ** are decided in §19.8 (D199).

### 19.1 Event

| Item                   | Decision                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, subject          | `application.vacancy_changed`, subject = application, `v:1`, `GENERAL`, no pii                                                                                                                                                                                            |
| Envelope               | `vacancyId` = **target**, `verticalId`, `candidateId`, `applicationId`                                                                                                                                                                                                    |
| Payload                | `{fromVacancyId, toVacancyId}`; actor is the event actor                                                                                                                                                                                                                  |
| Candidate timeline     | All readers of the application (existing `candidateEventReadWhere`); added to `STAGE_TYPES`                                                                                                                                                                               |
| Target vacancy history | Yes, through `APPLICATION_SUBJECT_EVENT_TYPES` (needs a readable application that is still in that vacancy)                                                                                                                                                               |
| Source vacancy history | None: the source is deleted and its history is 404. `vacancy.deleted` is unchanged; audit keeps the trace                                                                                                                                                                 |
| Redaction              | The DTO is `{from: string \| null, to: string \| null}` (formatted `V-NNNN`), never ids, never titles. Each number is resolved in SQL under the **viewer's** `vacancyReadWhere`, **without** the `deletedAt` filter (the source is always deleted). Not readable → `null` |
| N-6 (ADR-021)          | Documented exception: this payload names another vacancy. It never leaves the server                                                                                                                                                                                      |

Older events keep `vacancy_id` = source, so the target history does not show them. Phase 4 statistics must take per-vacancy attribution from the event, not from `application.vacancy_id`.

### 19.2 Valid targets

| Rule                                             | Decision                                                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Target                                           | Not deleted, `OPEN`, same `position_id` and `vertical_id` as the source, not the source                             |
| Caller scope                                     | Same predicate as adding a candidate: `vacancyWorkWhere` + `application.create` on that vacancy (`mayAddToVacancy`) |
| Target without a Team Lead, or full by headcount | Allowed (adding a candidate has neither guard)                                                                      |
| Source without a position                        | No targets                                                                                                          |
| No target exists                                 | `moveTargets: []`; pool and reject still work. Presentation: **OQ-3**                                               |
| Target changes during the operation              | It is locked `FOR SHARE` and re-read. Not `OPEN` or deleted → 409 `VACANCY_NOT_OPEN`, nothing written               |

### 19.3 Who moves, and what changes

The block moves from «past `NEW`» to «past `IN_WORK`»: `max_stage_reached ≥ 3`, or an active stage other than `NEW`/`IN_WORK` (D196). It applies to the preview, the locked delete and the delete control (`hasApplicationPastNew`, `planVacancyDelete`). The Recruiter rule `ownN` (D13, D65: nothing past `NEW`) is **not** widened (**OQ-1**). Applications the caller cannot decide or read go to the pool, as today (D152 #4).

| Field or object                                                                                                                                                                                       | Move                                                                                                                        | Pool or reject of an `IN_WORK` row (new case) |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `vacancy_id`                                                                                                                                                                                          | target                                                                                                                      | unchanged                                     |
| `team_lead_id`                                                                                                                                                                                        | target's Team Lead, may be null (submit then gives `VACANCY_HAS_NO_TEAM_LEAD`)                                              | unchanged                                     |
| `version`, `updated_at`, `last_activity_at` (also the candidate's)                                                                                                                                    | bump                                                                                                                        | bump                                          |
| `stage`, `stage_entered_at`, `max_stage_reached`, `position_id`, `vertical_id`, `owner_id`, `sourcer_id`, `source_type`, `routed`, `routed_from_application_id`, `submitted_at`, `tl_*`, `handover_*` | unchanged                                                                                                                   | close as T23: `closed_from_stage` = `IN_WORK` |
| Screening `interview` and `entity_event_pii`                                                                                                                                                          | travel with the application; a `SCHEDULED` call keeps time and Meet link                                                    | open screening cancelled (D196 #1)            |
| Reminder dates                                                                                                                                                                                        | null at `NEW`/`IN_WORK`, not written                                                                                        | same                                          |
| Events                                                                                                                                                                                                | `application.vacancy_changed`; plus `application.team_lead_changed` when the new Team Lead is not null and differs (as S13) | `application.stage_changed {from: 'IN_WORK'}` |
| Tasks                                                                                                                                                                                                 | derived (S12): they follow `vacancy_id`, no writes                                                                          | disappear                                     |

- `writeApplicationClose` hard-codes `NEW` (row predicate, counter, event, audit). It takes the stored stage instead and sets `closed_from_stage`.
- Closed applications stay on the deleted source. A 5-second window cannot be pending there: only a Team Lead decline opens one, and it needs `max_stage_reached = 3`, which blocks the delete. The 7-day undo of them answers `VACANCY_NOT_OPEN` and the card hides it (D196 #2); this includes the rows closed by this delete.
- Counters: sum the deltas and apply them **once per vacancy, stage rows in `STAGES` order**, vacancies in id order. Source: minus moved and closed, plus closed. Target: plus moved. A per-application increment loop on the target can deadlock with a transition on the target. A missing or short row → `STAGE_COUNT_DRIFT`.

### 19.4 Conflicts

| Case                                                                                                   | Result                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate already has an active application on the target or in its routing group                      | Cannot exist: `application_active_in_group_uq (candidate_id, position_id)` over active stages, and source and target share the position |
| Two active applications of one candidate on the source                                                 | Cannot exist (same index)                                                                                                               |
| Closed applications of the candidate on source or target                                               | Allowed; closed rows never move                                                                                                         |
| Unique violation anyway                                                                                | 409 `ACTIVE_APPLICATION_IN_GROUP`; **the whole operation is refused**                                                                   |
| Active application whose `position_id` differs from the target (data drift; the D134 guard forbids it) | Invariant error, rollback                                                                                                               |
| Any other refusal for any one application                                                              | The whole operation is refused                                                                                                          |

### 19.5 Transaction and locks

One transaction, in this order:

1. Idempotency claim (`vacancy.delete`, hash of vacancy id + body, as today) → `lockAuthors`.
2. Unlocked scoped checks: source visible, may delete, grants, reject reasons.
3. Candidates of **all** source applications `NO KEY UPDATE`, sorted by id.
4. Vacancy rows **in ascending id order**, one statement each: source `NO KEY UPDATE`, every distinct target `SHARE`. Without the id order, «delete A into B» and «delete B into A» deadlock.
5. Source applications `FOR UPDATE` by id. Target applications are never locked.
6. Block rule → candidate-set and baseline check → plan → vacancy version → target checks.
7. Application writes, counters, events, change feed, audit, soft delete.

Consistent with transitions and the finalizer (candidate → vacancy → application) and with S13 (vacancy → applications, no candidate lock). A transition that waited on us sees a new `version`/`vacancy_id` → 409 `STALE_STATE`. An add-to-vacancy on the source waits; one already committed fails the baseline.

- Replay: same key and body → 200 `{id}`, no second write; other body → 409 `IDEMPOTENCY_KEY_REUSED`.
- Bound: at most 500 active applications per delete (OQ-4, D199); a longer `applications` list is refused before the reason checks and locks. Moves are set-based per target (application and candidate rows); closes (pool, reject) are written row by row; events, change feed and audit stay one per application. Measured locally at 500: move 1.2–2.1 s, pool close 2.9–3.8 s, about 4.8 s for both in a loaded parallel run. The delete route sets no `maxDuration`; closes are not batched for now.

### 19.6 API, change feed, audit

| Surface      | Change                                                                                                                                                                                             |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preview      | lists `NEW` **and** `IN_WORK` readable applications; adds `moveTargets: {id, number, title, teamLead: {id, fullName} \| null}[]`, ordered by number, from one query on `vacancy_position_open_idx` |
| Delete body  | third decision `{action: 'MOVE', targetVacancyId}`; the target is per application, the UI choice is **OQ-2**. `baseline`, `readOnlyApplications`, response: unchanged                              |
| change_feed  | one `application` / `vacancy_changed` row per moved application (closed ones as today), vertical topic. No vacancy row: the `application` keys already refresh both vacancies                      |
| Client cache | `applyDeleted` also invalidates `vacancyAll`, `candidateAll`, `applicationsAll`, `tasksMe`                                                                                                         |
| Audit        | `application.vacancy_changed` per moved application, before/after `{vacancyId, teamLeadId, version}`; needs a viewer label (**OQ-5**). `vacancy.deleted` as today                                  |

| Status, code                                                                                   | When                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 400 `VALIDATION_FAILED` `unknown_vacancy` at `body.applications.N.decision.targetVacancyId`    | target does not exist or the caller cannot read it            |
| 400 `VALIDATION_FAILED` `invalid_target`                                                       | readable, but the source itself, another position or vertical |
| 403                                                                                            | caller may not add candidates to the target                   |
| 409 `VACANCY_NOT_OPEN`                                                                         | readable target not `OPEN` or deleted                         |
| 409 `VACANCY_HAS_ACTIVE_APPLICATIONS`                                                          | block rule of §19.3                                           |
| 409 `STALE_STATE`, `ACTIVE_APPLICATION_IN_GROUP`, `IDEMPOTENCY_KEY_REUSED`, `VACANCY_IS_DRAFT` | as above                                                      |
| existing 404, 429                                                                              | unchanged                                                     |

On `VACANCY_NOT_OPEN` and the target 400s the dialog reloads the preview. No error names a vacancy.

### 19.7 Tests and migration

**Migration required: `0038_application_vacancy_move`** — `GRANT UPDATE ("vacancy_id") ON app.application TO app_rw` (no such grant exists). Merge after S12's 0037 so the journal timestamps stay ascending. Rollback: `REVOKE` the same and delete the journal row. No index.

| Layer                      | Cases                                                                                                                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                       | `planVacancyDelete`: `NEW`/`IN_WORK`, mixed move/pool/reject, read-only rows; counter delta aggregation and order; history DTO and text with 0, 1, 2 readable numbers                                                                                                |
| Authz (allowed and denied) | Admin, Head Recruiter of the vertical; other vertical 404; Recruiter on own recruiter-initiated vacancy with `NEW` (allowed) and `IN_WORK` (403); Team Lead 403; target the caller may not add to (403); unreadable target (400)                                     |
| Integration                | both counters; row fields; Team Lead same, other, none; screening kept (move) and cancelled (pool/reject of `IN_WORK`); `SUBMITTED_TO_TL`, closed with rank 3 and each block; every target refusal writes nothing; replay; baseline stale; undo after delete refused |
| Redaction                  | candidate and vacancy history per role: no id, title or unreadable number in the JSON                                                                                                                                                                                |
| Concurrency                | A→B with B→A; delete with a transition on the target; delete with target status change and with S13 on the target; `STAGE_COUNT_DRIFT` rollback                                                                                                                      |
| Plans, perf                | EXPLAIN of the targets query; one timed delete of 500 rows                                                                                                                                                                                                           |
| E2E, Newman                | move all; per-application mix; no target; OpenAPI and Postman regenerated                                                                                                                                                                                            |

### 19.8 Owner decisions (D199, 2026-12-22: every recommendation approved)

| #    | Question                                                                                                                                                    | Recommendation                                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| OQ-1 | May a Recruiter delete his own recruiter-initiated vacancy when it has an `IN_WORK` application (D13/D65 say «not past `NEW`»; D196 speaks about the block) | No, keep D13/D65. This is the fail-closed default until answered                                                         |
| OQ-2 | One target vacancy for all moved applications, or a target per application in «Налаштувати окремо»                                                          | Per application, with the shared choice as default, as for reject reasons                                                |
| OQ-3 | No valid target: hide «На іншу вакансію» or show it disabled with a reason                                                                                  | Disabled with «Немає відкритої вакансії на цю посаду у вертикалі.»                                                       |
| OQ-4 | Maximum number of active applications in one delete                                                                                                         | 500; above it 409 `VACANCY_DELETE_TOO_MANY`, «На вакансії понад 500 активних кандидатур. Спершу закрийте частину з них.» |
| OQ-5 | New Ukrainian copy (table below)                                                                                                                            | Approve as listed                                                                                                        |
| OQ-6 | Should the owner of a moved application be notified (delivery is Phase 5)                                                                                   | Not in 3.1; the history row is enough                                                                                    |

| Place (OQ-5)                                       | Recommended text                                                                                                                                                  |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target field, placeholder, missing-choice hint     | «Вакансія» / «Оберіть вакансію» / «Оберіть вакансію для переведення.»                                                                                             |
| Target option                                      | «{number} · {title} · тімлід {name}»; without one «… · без тімліда»                                                                                               |
| History (candidate and vacancy)                    | «Переведено з вакансії {from} на вакансію {to}»; one number: «Переведено з вакансії {from}» or «Переведено на вакансію {to}»; none: «Переведено на іншу вакансію» |
| Audit label                                        | «Кандидатуру переведено на іншу вакансію»                                                                                                                         |
| `deleteDialog.blocked` (today says «етап «Новий»») | «На вакансії є кандидатури, передані тімліду або далі. Видалити вакансію не можна, доки вони не завершать роботу.»                                                |
| `deleteDialog.error.blocked`                       | «Тим часом кандидатуру передали тімліду. Видалити вакансію зараз не можна.»                                                                                       |
| Target no longer valid                             | «Обрана вакансія вже недоступна для переведення. Нічого не змінено — оберіть іншу.»                                                                               |
| Group conflict                                     | «У кандидата вже є активна кандидатура на цю посаду. Нічого не змінено.»                                                                                          |

## 20. Errata

| Slice | Spec line                                               | Change                                                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S12   | §11 «Source (index)»: IDX-01/02/03 serve every arm      | «Зафіксовано за вас» also reads closed (declined) applications, which the active-stage partial indexes do not hold; new index `application_tl_recorded_idx` (migration 0037)                                                                                        |
| S12   | §10 `GET /me/tasks`: `application.read` only            | Arms are chosen per grant and scope kind (`server/authz/task-scope.ts`): a global grant (Admin) gives only the silent Team Lead arm; an own-scope grant never gives it; HR gets an empty list                                                                       |
| S12   | UX §4: TL mobile buttons                                | Built: a tap reads the candidate card afresh, then opens the S8 dialog for that application and version; no S8 file changed. The dialog messages reach `/home` only for a viewer with the decision arm                                                              |
| S12   | UX §4: recruiter summary (2 lines, mobile only)         | Built: `recruiterSummary` (the `tlSummary` field, max 500 characters) on `TL_DECISION` rows only, read in the same statement and only for rows the Team Lead may decide; screening notes are never returned                                                         |
| S14   | §19.7 Newman «move all; per-application mix; no target» | A successful move needs vacancies, a candidate and an application from three Postman folders, and `Vacancies` runs before them. Newman covers the preview `moveTargets`, the MOVE contract refusal and a stale MOVE; moves are covered by integration and E2E tests |
| S14   | §19.3 names `hasApplicationPastNew`                     | Renamed to `hasApplicationPastInWork`; `writeApplicationClose` no longer moves counters, the delete applies summed deltas (`applyStageDeltas`)                                                                                                                      |
| S14   | §19.5 bound                                             | A body with more than 500 `applications` is refused with `VACANCY_DELETE_TOO_MANY` before any lock; 500 rows took about 1–2 s (move) and 3–4 s (pool) locally, so no `maxDuration` was added                                                                        |
