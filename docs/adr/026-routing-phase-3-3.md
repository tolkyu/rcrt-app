# ADR-026: Phase 3.3 — Team Lead priority routing and «Повернути в роботу»

Status: Accepted by recommendation 2026-12-25. D215–D224 are taken by recommendation, to show to the owner (PRD decisions log). Extends ADR-024 §9.

## 1. Context: code state (checked on `tolkyu/p33-stories`, 61f9d798)

| Exists                                                                                                                                                                                                | Missing                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `team_lead_priority`, `vertical.auto_routing_enabled`, `app_setting.routing_rejection_cooldown_days`, `application.{routed, routed_from_application_id, reactivated_from_application_id, handover_*}` | `server/domain/routing/`; vacancy override column; `findScreeningData` (named in ADR-024 §9, never built) |
| Hand-over step without routing (`application-handover.ts`, job `handover-finalize`)                                                                                                                   | Lock on users and on a second vacancy; check of `candidateId` after the lock                              |
| **D53 read access**: `vacancyReadScope.ASSIGNED` opens a vacancy to the owner of a readable application; tests in `tests/integration/vacancies-scope.test.ts`                                         | Nothing. Story slice R5 is already built                                                                  |
| Permissions `vacancy.priority.override`, `settings.vertical_flags.manage`, `application.reactivate`                                                                                                   | A permission for the manual pick                                                                          |
| Undo refuses when `routed` (`domain/pipeline/undo.ts`)                                                                                                                                                | —                                                                                                         |

`origin/tolkyu/p32-u3-board-home` changes the card panel, task code and `candidate-scope.ts`. **Card and task slices of 3.3 start only after it is on main.**

## 2. Decisions

| #   | Decision                                                                                                                      | Rejected                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1   | Routing runs **inside the existing hand-over transaction**, as a system action, for both the screen call and the job          | A new job or queue: a second window where the state is half done              |
| 2   | All vacancies of the group are locked `FOR SHARE` in id order **before** ranking; ranking runs once on locked rows            | Rank, lock the winner, rank again: retry loop, unordered locks                |
| 3   | The hand-over stores its result for the manual cases in `application.handover_offer`; «nobody next» stores nothing            | Deriving at read time: ROUTE-04 would turn into an offer when a vacancy opens |
| 4   | Hand-over does **not** bump `version` of the old application                                                                  | A bump: undo would answer `STALE_STATE` instead of «вже передано»             |
| 5   | Screening data is copied as a new event type `application.screening_carried`                                                  | A second `interview.completed`: false history and double statistics           |
| 6   | One new permission `application.route` (manual pick and suggestion)                                                           | Reusing `application.create`: it is vertical-wide for Recruiters              |
| 7   | No new history event types on the card; the chain shows through the application list, `application.created` and one card line | New rows in the eager history chunk (bundle)                                  |

## 3. Data: migration `0044_routing`

| Change                                                                                                                                                                      | Why                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `vacancy.tl_priority_override smallint null`; CHECK `between 0 and 99`; CHECK `tl_priority_override is null or team_lead_id is not null`                                    | ROUTE-01, D218                                                                     |
| `application.handover_offer text null` in (`SUGGEST`, `PICK`, `PICK_HEAD`); CHECK `handover_offer is null or (stage='REJECTED' and handover_at is not null and not routed)` | D215, D219, D188                                                                   |
| CHECK `not routed or handover_at is not null`                                                                                                                               | ADR-024 §9. DB engineer updates demo and perf seeds first                          |
| UNIQUE `application_routed_from_uq (routed_from_application_id) where routed_from_application_id is not null`                                                               | One successor, backstop                                                            |
| `application_tl_rejection_idx (candidate_id, position_id) include (team_lead_id, tl_rejected_at) where tl_rejected_at is not null`                                          | 180-day skip. No `deleted_at` filter: a deleted vacancy does not erase a rejection |
| `application_handover_offer_idx (owner_id, closed_at) where handover_offer is not null and deleted_at is null`                                                              | «Оберіть наступного тімліда» task                                                  |

Group vacancies use the existing `vacancy_position_idx`. Writers that must clear `handover_offer`: undo, manual route, reactivation of that application. Writers that must clear the override: `vacancy.team_lead.set` (same `updateVacancy`). Vacancy clone does not copy it. A draft edit that sets the Team Lead to null (`server/services/vacancy-draft.ts`, `diff`) must clear the override too (slice R3). Undo must clear `handover_offer` in the slice that first writes it (R6).

## 4. Domain: `server/domain/routing/` (pure, clock injected)

```ts
export interface RoutingVacancy {
  readonly id: string;
  readonly status: VacancyStatus;
  readonly deleted: boolean;
  readonly teamLeadId: string | null;
  readonly teamLeadEligible: boolean;
  readonly override: number | null;
  readonly leadPriority: number | null;
  readonly headcount: number;
  readonly committedCount: number;
  readonly createdAt: Date;
}
export interface TlRejection {
  readonly teamLeadId: string;
  readonly rejectedAt: Date;
}
export type SkipReason =
  | 'DELETED'
  | 'NOT_OPEN'
  | 'NO_TEAM_LEAD'
  | 'FULL'
  | 'SOURCE_VACANCY'
  | 'REJECTED_RECENTLY';
export interface RankedVacancy {
  readonly id: string;
  readonly priority: number | null;
  readonly skip: SkipReason | null;
}
export interface RoutingInput {
  readonly vacancies: readonly RoutingVacancy[];
  readonly rejections: readonly TlRejection[];
  readonly cooldownDays: number;
  readonly sourceVacancyId: string | null;
}
export function rankGroup(
  input: RoutingInput,
  clock: Clock,
): readonly RankedVacancy[];
export function nextVacancy(
  input: RoutingInput,
  clock: Clock,
): RankedVacancy | null;

export type HandoverStep = 'ROUTE' | 'SUGGEST' | 'PICK' | 'PICK_HEAD' | 'NONE';
export function handoverStep(facts: {
  readonly teamLeadRejected: boolean;
  readonly candidateAvailable: boolean;
  readonly activeInGroup: boolean;
  readonly hasNext: boolean;
  readonly ownerEligible: boolean;
  readonly autoRouting: boolean;
  readonly sourceType: ApplicationSourceType;
}): HandoverStep;
```

| Rule     | Value                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------------------------- |
| Group    | same `position_id` and vertical as the application; no position → `NONE`                                              |
| Order    | `override ?? leadPriority`, `null` last; then `createdAt`, then `id`                                                  |
| `FULL`   | `committedCount >= headcount`; in 3.3 = `PROBATION` + `PROBATION_PASSED` counters; 3.5 adds accepted offers (D182)    |
| Cooldown | eligible when `kyivDate(now) >= addDays(kyivDate(rejectedAt), cooldownDays)`; per Team Lead, rejections of this group |
| Source   | the source vacancy is always skipped (the setting allows cooldown 0)                                                  |
| Urgency  | never read (D94)                                                                                                      |

`handoverStep`, first match wins:

| Condition                                                                                                                     | Result      |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------- |
| not a Team Lead rejection; candidate deleted, merged or in another vertical; active application in the group; no next vacancy | `NONE`      |
| owner not an eligible sourcer in the vertical (D219)                                                                          | `PICK_HEAD` |
| auto-routing off (D188)                                                                                                       | `PICK`      |
| `source_type = DIRECT` (D215)                                                                                                 | `SUGGEST`   |
| otherwise (`POSITION`, `ROUTED`)                                                                                              | `ROUTE`     |

Every Team Lead rejection counts (`tl_rejected_at`, T07 and T10, D220). Recruiter, HR, withdraw and later stages never set it (ROUTE-05). Priorities, switch and capacity are read when the hand-over runs, not at the click (seconds later; up to one job period if the screen was closed).

## 5. Hand-over transaction

One order for every routing command, an extension of the ADR-024 §5.2 order:

| Step | Lock or action                                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Unlocked peek: candidate, source vacancy, position, owner, group Team Lead ids                                                                                                                    |
| 2    | `users` `FOR SHARE`, sorted: actor (if any), owner, group Team Leads                                                                                                                              |
| 3    | `candidate` `FOR NO KEY UPDATE`                                                                                                                                                                   |
| 4    | `vacancy` `FOR SHARE ... ORDER BY id`: source and all non-deleted group vacancies, one statement                                                                                                  |
| 5    | source `application` `FOR UPDATE` (`SKIP LOCKED` in the job); re-check `candidate_id`, `vacancy_id`, and that every group Team Lead is in the set of step 2, else `STALE_STATE` (the job retries) |
| 6    | `handover_at is null` guard; read ranking inputs; `handoverStep`                                                                                                                                  |
| 7    | `ROUTE`: insert successor, set `routed`; else set `handover_offer` (null for `NONE`)                                                                                                              |
| 8    | counter, candidate activity, events, audit, change feed                                                                                                                                           |

**Deadlock safety**

| Other command                                                                             | Why no cycle                                                                                 |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Transitions, add to vacancy, undo                                                         | Same order users → candidate → vacancy `SHARE` → application; serialized per candidate       |
| Team Lead change, status, assignment (one vacancy, `NO KEY UPDATE` then its applications) | They hold one exclusive vacancy and take no second one; we lock no application of the target |
| S14 delete and move (ADR-024 §19)                                                         | Candidates first, then vacancies ascending: same direction as ours                           |
| Priority save, role edit, deactivation                                                    | They lock users first, as we do                                                              |
| Two hand-overs into one vacancy                                                           | Vacancy locks are shared; each increments one counter row                                    |

**Successor row:** `SUBMITTED_TO_TL`, `tl_decision = PENDING`, `max_stage_reached = 3`, `team_lead_id` = target's, same `owner_id` and `sourcer_id`, `source_type = ROUTED`, `routed_from_application_id`, `submitted_at = now`, reminders `+2 / +4` working days, `created_by` null (actor on manual). No interview row.

**Writes**

| Item     | Value                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Counters | Only `(target, SUBMITTED_TO_TL) + 1`. The source counter already moved at the rejection                                                                                                                                                                                                                                                                                                               |
| Events   | `application.handed_over` (old, always); `application.created` and `application.routed {fromTeamLeadId, toTeamLeadId, mode: AUTO \| MANUAL}` (new; `application.routed` also carries `recipientUserIds`: the owner and the next Team Lead, without the actor, delivery in Phase 5); `application.screening_carried` (new, `pii` = latest `interview.completed` or `screening_carried` of the old one) |
| N-6      | No vacancy or application id of the other side in any payload; statistics follow `routed_from_application_id`                                                                                                                                                                                                                                                                                         |
| Feed     | `application` `handed_over` (old), `created` (new)                                                                                                                                                                                                                                                                                                                                                    |

Readers of screening data (card query, `latestSummary` in `tasks.ts`, the next copy) accept both event types through one shared constant.

**Idempotency and concurrency**

| Case                               | Result                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| Screen call and job together       | Row lock; second sees `handover_at` set or skips                               |
| Undo and hand-over together        | Same locks; undo first → nothing to hand over; second → `PASSED_ON_TO_NEXT_TL` |
| Recruiter adds to the group in 5 s | Candidate lock; `NONE`. Unique `application_active_in_group_uq` backstop       |
| Two manual confirms                | Second sees `routed` → `ALREADY_PASSED_ON`; same key replays                   |
| Error in one job row               | Rollback, `handover_at` stays null, retried next run                           |

## 6. Manual pick, «Подати на посаду», «Повернути в роботу»

All three use steps 2–4 of §5, the same ranking, and one shared `insertPipelineApplication` helper (insert, counter, `application.created`, feed, audit) extracted from `createApplication`.

| Action          | Notes                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Manual pick     | Requires `handover_offer` not null, no later application in the group (this makes a lost offer stay lost, D217). Target must be unskipped. `ownerId` follows `chooseApplicationOwner` (needed for `PICK_HEAD`). Sets `routed`, clears offer                  |
| Submit position | `expectedVacancyId` must equal the fresh `nextVacancy`, else `ROUTING_CHOICE_CHANGED` with the new choice. Starts `NEW`, `source_type = POSITION`                                                                                                            |
| Return to work  | Source `REJECTED`, `WITHDRAWN` or `PROBATION_FAILED` (T03), not deleted. Target: a vacancy (`DIRECT`, needs the T01 `mayAddToVacancy` rule) or a position (`POSITION`, ranking). `reactivated_from_application_id`; old row unchanged except a cleared offer |
| Warnings        | `TL_REJECTED_RECENTLY {rejectedOn}`, `ACTIVE_IN_OTHER_GROUP`: 409 unless the code is in `acknowledged[]`. Same check in `createApplication` (D216), evaluated under the candidate lock                                                                       |

## 7. Authorization

| Action                         | Permission and extra rule                                                        | Allowed                                          | Denied                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Set vacancy override           | `vacancy.priority.override`, 2FA; `OPEN`/`ON_HOLD` with a Team Lead              | Admin                                            | Head Recruiter, Recruiter, TL, HR, Head HR, Finance: 403/404; no 2FA `MFA_REQUIRED` |
| Vertical switch                | `settings.vertical_flags.manage`, 2FA                                            | Admin                                            | all others                                                                          |
| Preview and submit to position | `application.create` in the candidate's vertical + candidate read and pool scope | Admin, Head Recruiter, Recruiter (own candidate) | TL, HR, Head HR, Finance; other vertical; unreadable candidate → 404                |
| Routing options and pick       | new `application.route` [G, V, O] (`OWN` = owner only)                           | Admin, Head Recruiter, owner                     | sourcer who is not owner, other Recruiter, TL, HR, Head HR, Finance → 404           |
| Return to work                 | `application.reactivate` [G, V, O]                                               | Admin, Head Recruiter, owner                     | same as above                                                                       |
| Group panel                    | vacancy readable and `application.create` in its vertical                        | Admin, Head Recruiter, Recruiter                 | TL, HR, Head HR, Finance → 404 (D188)                                               |
| Hand-over route                | `application.read` (as now); routing itself is system                            | any reader of the old application                | response is the old application only                                                |

The preview and panel show a Recruiter the number, title and Team Lead name of group vacancies that are not assigned to them. The panel also shows the effective priority, its source and the skip reason. Nothing else from those vacancies.

## 8. API (`/api/v1`, Zod `.strict()`, `Idempotency-Key` on POST)

| Method and path                             | operationId                  | Body or query                                                                                                  |
| ------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| PUT `/vacancies/{id}/team-lead-priority`    | `setVacancyTeamLeadPriority` | `{priority \| null, expectedVersion}`                                                                          |
| PUT `/settings/verticals/{id}/auto-routing` | `setVerticalAutoRouting`     | `{enabled, expectedVersion}`                                                                                   |
| GET `/applications/routing-preview`         | `previewRouting`             | `candidateId, positionId`                                                                                      |
| POST `/applications/submit-to-position`     | `submitToPosition`           | `{candidateId, positionId, expectedVacancyId, ownerId?, acknowledged?}`                                        |
| GET `/applications/{id}/routing-options`    | `listRoutingOptions`         | ranked unskipped vacancies                                                                                     |
| POST `/applications/{id}/route-next`        | `routeToNextTeamLead`        | `{expectedVersion, vacancyId, ownerId?}`                                                                       |
| POST `/applications/{id}/reactivate`        | `reactivateApplication`      | `{expectedVersion, vacancyId} \| {expectedVersion, positionId, expectedVacancyId}` + `ownerId?, acknowledged?` |
| GET `/vacancies/{id}/routing-group`         | `getRoutingGroup`            | order, priority, skip reason independent of a candidate                                                        |

| Status | Codes                                                                                                                                                                                                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | priority outside 0–99; owner `not_eligible`                                                                                                                                                                                                                                                                          |
| 403    | missing grant on a visible object; `MFA_REQUIRED`                                                                                                                                                                                                                                                                    |
| 404    | out of scope                                                                                                                                                                                                                                                                                                         |
| 409    | `ROUTING_NO_VACANCY`, `ROUTING_CHOICE_CHANGED`, `VACANCY_NOT_ELIGIBLE`, `ROUTING_OFFER_UNAVAILABLE`, `ALREADY_PASSED_ON`, `TL_REJECTED_RECENTLY`, `ACTIVE_IN_OTHER_GROUP`, `ACTIVE_APPLICATION_IN_GROUP`, `VACANCY_NOT_OPEN`, `VACANCY_CLOSED`, `VACANCY_WITHOUT_TEAM_LEAD`, `STALE_STATE`, `IDEMPOTENCY_KEY_REUSED` |

Other new events: `vacancy.priority_override_changed {from, to}`, `vertical.auto_routing_changed {enabled}`, `application.reactivated {side: FROM \| TO}` on both.

## 9. Card: chain and who sees it

| Viewer              | Sees                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner, Head, Admin  | Both applications; old one «Відмова · передано наступному тімліду»; new one «Передано далі: A → B»; offer block                                         |
| Next Team Lead      | New application only; «Передано далі: A → B» (names only, one scalar subquery through `routed_from_application_id`). No reason, comment, feedback, link |
| Previous Team Lead  | His closed application with his reason. Not the successor                                                                                               |
| Sourcer (not owner) | Applications per existing scope; no vacancy access (D157)                                                                                               |

A test asserts that no card, history, task or board response of the next Team Lead contains the old reason, comment or feedback.

## 10. Interviews, tasks, D208/D209

| Item                                | Effect                                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open interviews                     | None move. T07/T10 already close them on the old application                                                                                                                                                                                                                                               |
| Next Team Lead                      | Existing `TL_DECISION` task from stage and `PENDING`; nothing new                                                                                                                                                                                                                                          |
| New task `CHOOSE_NEXT_TL` (D217)    | Owner for `SUGGEST`/`PICK` while an eligible Recruiter or Head Recruiter of the vertical, else Head Recruiter and Admin; Head Recruiter and Admin for `PICK_HEAD`. Hidden when the group has a later application or the candidate is deleted; «list empty» is checked when opened (the card block says so) |
| D208 «Призначте співбесіду»         | Unchanged: successor starts before the interview and only on an `OPEN` vacancy                                                                                                                                                                                                                             |
| D209                                | No delivery rows, no message to the candidate                                                                                                                                                                                                                                                              |
| D189 Team Lead change on the target | Blocked by the existing rule while the successor is `SUBMITTED_TO_TL`                                                                                                                                                                                                                                      |
| Old result tasks                    | Unchanged (3 days)                                                                                                                                                                                                                                                                                         |

## 11. Performance

| Hot path                 | Query                                                                       | Check                                                       |
| ------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Group ranking            | One statement: vacancies ⋈ priority ⋈ eligibility ⋈ two counter rows        | `EXPLAIN`: `vacancy_position_idx`, no seq scan on perf seed |
| Rejection history        | `application_tl_rejection_idx` by `(candidate_id, position_id)`             | index scan                                                  |
| Card SSR                 | +1 column, +1 primary-key subquery per application; no ranking on card load | query count unchanged, p95 budget                           |
| Routing options, preview | On demand when the dialog or offer block opens                              | p95 < 300 ms                                                |
| Task arm                 | `application_handover_offer_idx`, `limit` as other arms                     | `EXPLAIN` with Head Recruiter scope                         |
| Job                      | ≤ 15 statements per row; existing 45 s budget and cursor                    | 500 due rows on perf seed                                   |

**Bundle** (card route: 0.43 kB left of 185 000 B)

| Rule                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First, slice R0: `CandidateHistoryFeed` becomes `lazy()` with a preload like the pipeline panel and a fixed-size skeleton (no layout shift). Measure; target ≥ 1.5 kB free; if short, `CandidateCvSection` next |
| Chain line and offer block: new chunk `candidate-pipeline-routing`, loaded by the lazy panel only for routed or offered applications                                                                            |
| «Подати на посаду», «Повернути в роботу», pick dialogs: own `lazy()` files mounted through `candidate-card-mutation-dialogs`. **Not** in `pipeline-dialog.tsx` (static imports, shared with home)               |
| No routing Zod schemas or ranking code in eager client imports; budgets are not raised                                                                                                                          |

## 12. Slices (≤ ~400 lines each)

| ID  | Content                                                                                                                   | Depends     | Review beyond code    |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------- |
| R0  | Card history lazy, bundle headroom                                                                                        | u3 on main  | performance           |
| R1  | `domain/routing` + tests (ROUTE-10)                                                                                       | —           | —                     |
| R2a | Migration 0044, seeds, group and rejection repositories                                                                   | —           | performance           |
| R2b | Contract: event payloads, `application.route` + matrix, error codes, `insertPipelineApplication` extraction               | R2a         | security              |
| R3  | Override API, dialog, clear on Team Lead change                                                                           | R2b         | —                     |
| R4  | Vertical switch API and UI                                                                                                | R2b         | —                     |
| R5  | Removed: D53 is built and tested; R6 adds one routed-successor test                                                       | —           | —                     |
| R6  | Hand-over routing, locks, screening copy and its readers, concurrency and lock-order tests (may split: service / readers) | R1, R2b     | security, performance |
| R7  | Card chain, next-Lead visibility tests                                                                                    | R6, R0      | security              |
| R8  | Routing options and pick API                                                                                              | R6          | security              |
| R9  | Offer block, pick dialog, task                                                                                            | R8, R7      | performance           |
| R10 | Preview and submit-to-position API, warnings in `createApplication` (D216, moved from R13)                                | R1, R2b     | security              |
| R11 | «Подати на посаду» UI (card, pool), warning confirm on add                                                                | R10, R0     | performance           |
| R12 | Reactivate API                                                                                                            | R10         | security              |
| R13 | Reactivate UI                                                                                                             | R12, R0     | —                     |
| R14 | Group panel, glossary update                                                                                              | R1, R2b, R3 | performance           |
| R15 | Seed story, E2E, Newman, screenshots, PROGRESS                                                                            | all         | —                     |

| Wave | Parallel                     | Sequential because of shared files   |
| ---- | ---------------------------- | ------------------------------------ |
| 1    | R1, R2a, R0 (after u3 merge) | R2b after R2a                        |
| 2    | R6, R10, R4, R3              | R3 then R14 (vacancy page)           |
| 3    | R8, R12, R14, R7             | R7 → R9 → R11 → R13 share card files |

`messages/uk.json` and generated OpenAPI/Postman are touched by several slices: each adds its own keys, generation runs at integration.

## 13. Points where the first draft of the stories differed

The stories now follow this ADR. The PRD agrees: D223 sets when priorities are read.

| First draft of the stories             | This ADR and the current stories                                   |
| -------------------------------------- | ------------------------------------------------------------------ |
| R5 builds D53 access                   | Already built                                                      |
| «Both vacancies' counters move»        | Only the target's at hand-over                                     |
| `application.routed` has vacancy ids   | Team Lead ids only (N-6); vacancies derive from the rows           |
| Priorities read «at the rejection»     | Read when the hand-over runs (D223)                                |
| Return from `REJECTED`/`WITHDRAWN`     | Also `PROBATION_FAILED`, per state machine T03                     |
| Manual pick keeps the owner            | With an ineligible owner the Head Recruiter chooses the new owner  |
| 180-day rejections                     | Counted inside the routing group only (ROUTE-07 wording)           |
| `listRoutingOptions` returns unskipped | Returns every published group vacancy with its skip reason (R8)    |
| Manual pick keeps the owner            | Also `PICK_HEAD` with an eligible default owner: no `ownerId` (R8) |

## 14. Risks

| Risk                                                                                    | Mitigation                                                            |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Hand-over becomes the longest write; a bug leaves cases unrouted                        | Atomic, retried by job, `job_run` failure stats; lock-order tests     |
| Screening PII is copied                                                                 | Candidate purge and merge must cover the new event type (test in R6)  |
| «Recently rejected» warning tells a date from an application the Recruiter may not read | Date only; security review                                            |
| Existing applications are all `DIRECT`: nothing routes by itself (D215)                 | Demo seed gets a position-submitted case                              |
| Card bundle gain of R0 is unmeasured                                                    | R0 first; no card UI slice before it                                  |
| All group vacancies are share-locked                                                    | Groups are small; blocks only vacancy edits for one short transaction |
