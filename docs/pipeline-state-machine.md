# Pipeline state machine (application) + vacancy, sub-object and bonus-tranche machines

Owner decisions 2026-10-31 applied: mandatory Head HR polygraph review with retakes (POLY-05), no vertical deactivation, CAND-06, actor ≠ beneficiary for bonuses. Phase 3 decisions D177–D192 (2026-12-17) applied: Meet link at T05 (D179), «on behalf of the Team Lead» (D178), polygraph in person and confirmed Fail stays at POLYGRAPH (D183, D184), back-move range and undo of a rejection (D181), vacancy ON_HOLD/FILLED (D182), probation day counting (D185, D191), offer rules (D190).
Source: PRD §6 (PIPE-01..10, RESCH-01..05), §7 (ROUTE-xx), §8 (POLY, OFFER, PROB), VAC-02, §9.3–9.5. Module: `server/domain/pipeline/` (pure, clock injected). Permission codes: `docs/authz-matrix.md` §2.3.
**One table drives everything:** `availableActions()` generates UI buttons / allowed kanban drops; `transition()` validates the same table; invalid ⇒ 409.

**Phase 2 subset (D142, ADR-021):** the code table holds only T01 `ADD_TO_VACANCY`, T23 `REJECT` from `NEW` and T24 `WITHDRAW` from `NEW`; every other action or source stage → 409 `INVALID_TRANSITION`, and no Phase 3 button is rendered. Phase 3 widens `from` and adds the remaining rows part by part: **part 3.1 (ADR-024)** builds T04–T07, T23/T24 from `NEW`…`SUBMITTED_TO_TL`, T25 from `SUBMITTED_TO_TL` and T29; 3.2 adds T08–T10 and the interview sub-actions; 3.3 routing; 3.4 T11–T14d; 3.5 T15–T19; 3.6 T20–T22. Seeded applications at later stages (D138) are read-only until their part ships. Reason list and comment rule follow the Phase 2 code (`rejection_reason.requires_comment`); for a Recruiter both T23 and T24 need `a.owner_id = me` (the sourcer only reads, ADR-021 B-5). Check order for these routes: ADR-021 §Write order (no grant 403 → body 400 → scoped read 404 → `can` 403 → guards 409 → scoped CAS).

## 1. Application stages

```mermaid
stateDiagram-v2
    [*] --> NEW: ADD_TO_VACANCY / SUBMIT_TO_POSITION / REACTIVATE
    [*] --> SUBMITTED_TO_TL: ROUTE_NEXT (system)
    NEW --> IN_WORK: START_SCREENING
    IN_WORK --> SUBMITTED_TO_TL: SUBMIT_TO_TL
    SUBMITTED_TO_TL --> SUBMITTED_TO_TL: TL_ACCEPT
    SUBMITTED_TO_TL --> TL_INTERVIEW: SCHEDULE_TL_INTERVIEW
    SUBMITTED_TO_TL --> REJECTED: TL_DECLINE (closes at once, hand-over after 5 s, D179)
    SUBMITTED_TO_TL --> IN_WORK: MOVE_BACK
    REJECTED --> SUBMITTED_TO_TL: UNDO_REJECT (5 s by the decider, 7 days Head Recruiter/Admin)
    TL_INTERVIEW --> POLYGRAPH: TL_INTERVIEW_PASS
    TL_INTERVIEW --> REJECTED: TL_INTERVIEW_REJECT (routing)
    POLYGRAPH --> POLYGRAPH: POLYGRAPH_RESULT (HR) / NO_SHOW / NOT_CONFIRMED / confirmed FAIL / RETAKE
    POLYGRAPH --> OFFER: REVIEW_CONFIRM pass (Head HR)
    POLYGRAPH --> REJECTED: REVIEW_REJECT (Head HR chooses it after a confirmed Fail or NOT_CONFIRMED, D183)
    OFFER --> OFFER: OFFER_DECLINED / EXPIRED (Head HR: new version or reject, D190)
    OFFER --> PROBATION: CONFIRM_FIRST_DAY (HR/Head HR confirms the real first day, D191)
    PROBATION --> PROBATION_PASSED: PROBATION_PASS
    PROBATION --> PROBATION_FAILED: PROBATION_FAIL
    NEW --> REJECTED: REJECT
    IN_WORK --> REJECTED: REJECT
    OFFER --> REJECTED: REJECT
    NEW --> WITHDRAWN: WITHDRAW
    IN_WORK --> WITHDRAWN: WITHDRAW
    SUBMITTED_TO_TL --> WITHDRAWN: WITHDRAW
    TL_INTERVIEW --> WITHDRAWN: WITHDRAW
    POLYGRAPH --> WITHDRAWN: WITHDRAW
    OFFER --> WITHDRAWN: WITHDRAW
    PROBATION_PASSED --> [*]
    PROBATION_FAILED --> [*]
    REJECTED --> [*]
    WITHDRAWN --> [*]
    note right of OFFER
      MOVE_BACK one stage, only between IN_WORK and OFFER, comment required (D181)
      never out of PROBATION or a terminal stage
      FORCE_MOVE (Admin) any non-adjacent active stage,
      never past POLYGRAPH without a confirmed PASS + PDF, never out of PROBATION
    end note
```

(`REJECT` also exists from SUBMITTED_TO_TL, TL_INTERVIEW, POLYGRAPH — omitted from the diagram for readability; see table.)

- Stage ordinal (for `max_stage_reached`, scopes, "up to"): NEW 1 · IN_WORK 2 · SUBMITTED_TO_TL 3 · TL_INTERVIEW 4 · POLYGRAPH 5 · OFFER 6 · PROBATION 7 · PROBATION_PASSED 8. Terminal ✖ stages keep the previous ordinal in `max_stage_reached`.
- Active stages: NEW…PROBATION. Terminal: PROBATION_PASSED, REJECTED, WITHDRAWN, PROBATION_FAILED (go to Rejected archive except PROBATION_PASSED, ARCH-01).
- Sub-state on SUBMITTED_TO_TL: `tl_decision ∈ PENDING | ACCEPTED`; ACCEPTED is shown as «Прийнято тімлідом» and the application stays at SUBMITTED_TO_TL until the recruiter schedules the interview (T08, D179). `ON_HOLD` vacancy: applications stay but forward actions (T04–T06, T08, T09…) answer 409 `VACANCY_ON_HOLD` until the vacancy resumes (polygraph actions follow ADR-028 §4.1, D240); reject, withdraw and move back stay possible (D182).

## 2. Guards applied to every action (in order)

| #   | Guard                                                                                                                                                     | Failure                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| G0  | Actor holds any grant of the action's permission (`hasAnyGrant`; ADR-021 §Write order step 1)                                                             | 403 `FORBIDDEN` (Finance: 404 at the route)                                                                                |
| G1  | Application visible to actor (scoped fetch, `FOR UPDATE`)                                                                                                 | 404 `NOT_FOUND`                                                                                                            |
| G2  | Actor holds the action's permission on this application (`permissionsFor`)                                                                                | 403 `FORBIDDEN`                                                                                                            |
| G3  | `expectedVersion == version` (every stage change bumps the version, so a separate `expectedStage` adds nothing; the Phase 2 code checks the version only) | 409 `STALE_STATE`                                                                                                          |
| G4  | Action defined for current stage (table §3)                                                                                                               | 409 `INVALID_TRANSITION`                                                                                                   |
| G5  | Action-specific guards (table §3)                                                                                                                         | 409 with specific code                                                                                                     |
| G6  | Zod payload                                                                                                                                               | 400 `VALIDATION_FAILED`; runs after G0, before G1 (ADR-021 §Write order: the route parses the body before the scoped read) |

Shared field rules: `meetUrl` matches `^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}$` (PIPE-04); `scheduledAt` ≥ now (Kyiv-aware, clock injected); `meetUrl` is required at T05 and T08, never at T04 (D179); `reasonCode` ∈ active `rejection_reason`; `comment` required when the reason has `requires_comment` (`OTHER`, §6.4; confirmed Q-118, D158); free text goes to `entity_event_pii` (ADR-003).
Every successful action: `application.version + 1`, `stage_entered_at`/`last_activity_at`, `vacancy_stage_count` deltas, `stats.record` deltas, `audit_log`, `change_feed` (ADR-007/008).

## 3. Transition table

Roles in brackets = built-in roles holding the permission (scope per authz matrix). Events listed without the always-present `application.stage_changed {from,to}` when stage changes. Notification codes → §6.

| ID   | Action                                             | From → To                                                                                                                                                                     | Permission [roles]                                                                                                                                                                                                                                                                                                                               | Required data                                                                                                                                                                                                  | Guards (G5)                                                                                                                                                                                                                                                                                                                                        | Side effects                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Events                                                                                                                                  | Notifications                                                                                                                                                             |
| ---- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T01  | `ADD_TO_VACANCY`                                   | ∅ → NEW                                                                                                                                                                       | `application.create` [ADM, HREC, REC]                                                                                                                                                                                                                                                                                                            | candidateId, vacancyId                                                                                                                                                                                         | vacancy `OPEN` (`VACANCY_NOT_OPEN`, D142), not deleted, has position; candidate not deleted; vacancy vertical = `candidate.vertical_id` (CAND-06, `CANDIDATE_VERTICAL_MISMATCH`); ROUTE-06 no active application in the routing group (`ACTIVE_APPLICATION_IN_GROUP`); confirm the warnings `TL_REJECTED_RECENTLY`, `ACTIVE_IN_OTHER_GROUP` (D216) | create application `source_type=DIRECT`, owner = candidate's sourcer if active **and** REC/HREC in the candidate's vertical, else `candidate.owner_id` if eligible, else the recruiter the actor picks (eligible REC/HREC, `OWNER_NOT_ELIGIBLE` otherwise) — D142 + ADR-021 decision 12, D148, sourcer per BONUS-05 (§7)                                                                                                                                                                                                                                                         | `application.created`                                                                                                                   | —                                                                                                                                                                         |
| T02  | `SUBMIT_TO_POSITION`                               | ∅ → NEW                                                                                                                                                                       | `application.create` [ADM, HREC, REC]                                                                                                                                                                                                                                                                                                            | candidateId, positionId                                                                                                                                                                                        | as T01; `routing.nextVacancy` returns a vacancy (`ROUTING_NO_VACANCY`) equal to the one the user confirmed (`ROUTING_CHOICE_CHANGED`)                                                                                                                                                                                                              | create application on routed vacancy, `source_type=POSITION` (routing at creation, D180)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `application.created {routedBy:'PRIORITY'}`                                                                                             | —                                                                                                                                                                         |
| T03  | `REACTIVATE` «Повернути в роботу»                  | terminal (REJECTED/WITHDRAWN/PROBATION_FAILED) → new application NEW                                                                                                          | `application.reactivate` [ADM, HREC, REC own ⚠]                                                                                                                                                                                                                                                                                                  | vacancyId or positionId (routing with skips when a position is chosen)                                                                                                                                         | as T01/T02; **forbidden while the routing group has an active application**; a Team Lead who rejected this candidate less than 180 days ago is allowed only by direct submission to his vacancy, with a warning (D188); parallel applications in other routing groups allowed with a warning                                                       | new application at `NEW` (not at SUBMITTED_TO_TL), `reactivated_from_application_id`; old untouched; button on the card in Phase 3, archive screens in Phase 5                                                                                                                                                                                                                                                                                                                                                                                                                   | `application.reactivated` (both)                                                                                                        | —                                                                                                                                                                         |
| T04  | `START_SCREENING`                                  | NEW → IN_WORK                                                                                                                                                                 | `application.move.in_work` [ADM, HREC, REC own]                                                                                                                                                                                                                                                                                                  | scheduledAt (screening call date/time); meetUrl optional, never required here (D179)                                                                                                                           | vacancy `OPEN` (`VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, D182)                                                                                                                                                                                                                                                                                       | `interview(kind=SCREENING, SCHEDULED)`, `meet_url` may be null                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `interview.scheduled`                                                                                                                   | no letter; the recruiter copies the ready message once a future time and a Meet link exist (D209, D211)                                                                   |
| T05  | `SUBMIT_TO_TL`                                     | IN_WORK → SUBMITTED_TO_TL                                                                                                                                                     | `application.move.submitted_to_tl` [ADM, HREC, REC own]                                                                                                                                                                                                                                                                                          | **meetUrl (mandatory here, D179; PIPE-04 pattern; may already be stored on the screening interview)**, screeningNotes, tlSummary                                                                               | vacancy has TL (`VACANCY_HAS_NO_TEAM_LEAD`); vacancy `OPEN` (`VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`); a Meet link exists after the request (`MEET_LINK_REQUIRED`)                                                                                                                                                                                   | screening interview → COMPLETED and keeps the Meet link; `submitted_at`; `tl_decision=PENDING`; `tl_remind_on` = +2 and `tl_escalate_on` = +4 working days Mon–Fri, Kyiv dates (PIPE-09, `addWorkingDays` pure function); `application.team_lead_id` = vacancy TL                                                                                                                                                                                                                                                                                                                | `interview.completed`                                                                                                                   | `tl.candidate_submitted` → TL                                                                                                                                             |
| T06  | `TL_ACCEPT`                                        | SUBMITTED_TO_TL (stay) — sub-state «Прийнято тімлідом»                                                                                                                        | `application.tl_decision` [ADM, TL sub] **or** `application.tl_decision.on_behalf` [ADM, HREC, REC own] (D178)                                                                                                                                                                                                                                   | —                                                                                                                                                                                                              | `tl_decision=PENDING`; vacancy `OPEN` (`VACANCY_ON_HOLD`, D182)                                                                                                                                                                                                                                                                                    | `tl_decision=ACCEPTED`, `tl_decided_at`, `tl_decided_by` = actor; **on behalf** = actor is not the application's TL (flag derived from data, not from the role); `tl_remind_on`, `tl_escalate_on` cleared; the application stays at SUBMITTED_TO_TL until T08 (D179)                                                                                                                                                                                                                                                                                                             | `application.tl_accepted {onBehalf}`                                                                                                    | `tl.decision` → owner (if not actor); on behalf: `tl.decision_on_behalf` → TL, shown in «Мої задачі» (PIPE-08)                                                            |
| T07  | `TL_DECLINE`                                       | SUBMITTED_TO_TL → REJECTED                                                                                                                                                    | as T06                                                                                                                                                                                                                                                                                                                                           | reasonCode (default `TL_DECLINED_PROFILE`), comment                                                                                                                                                            | `tl_decision=PENDING`; no vacancy-status guard: a decline closes and does not advance, so `ON_HOLD` allows it (D182)                                                                                                                                                                                                                               | close at once; `tl_decided_by`, `tl_rejected_at` (ROUTE-07 cooldown input), `closed_from_stage`; `handover_due_at = now + 5 s` (D179, ADR-024 §Undo); the hand-over (routing §5, notification) runs when due and not undone                                                                                                                                                                                                                                                                                                                                                      | `application.stage_changed {via:'TL_DECLINE', onBehalf, reasonCode}`; later `application.handed_over` (+ `application.routed` from 3.3) | at hand-over: `tl.decision` → owner; `application.routed` → owner + next TL (3.3)                                                                                         |
| T08  | `SCHEDULE_TL_INTERVIEW`                            | SUBMITTED_TO_TL → TL_INTERVIEW                                                                                                                                                | `application.move.tl_interview` [ADM, HREC, REC own]                                                                                                                                                                                                                                                                                             | meetUrl (mandatory), scheduledAt, durationMinutes (default 45, D186), interviewerId (default vacancy TL)                                                                                                       | `tl_decision=ACCEPTED` (`TL_NOT_ACCEPTED`); vacancy `OPEN`                                                                                                                                                                                                                                                                                         | `interview(kind=TL_INTERVIEW, SCHEDULED)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `interview.scheduled`                                                                                                                   | `interview.scheduled` → TL; staff reminders 24 h/1 h → owner, TL in Phase 5 (D177); nothing is sent to the candidate, the recruiter copies the ready message (D209, D211) |
| T09  | `TL_INTERVIEW_PASS`                                | TL_INTERVIEW → POLYGRAPH                                                                                                                                                      | `application.move.polygraph` [ADM, HREC, REC own, TL sub]; REC/HREC/ADM record it **on behalf** of the TL (D178)                                                                                                                                                                                                                                 | feedback (≥ 10 characters, D186)                                                                                                                                                                               | interview `SCHEDULED`, `scheduled_at ≤ now`, no pending reschedule (`INTERVIEW_NOT_HELD`)                                                                                                                                                                                                                                                          | interview → COMPLETED(PASS), `result_recorded_by`; on-behalf flag as T06; new attempt `UNASSIGNED` (ADR-028)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `interview.completed {onBehalf}`                                                                                                        | `polygraph.to_schedule` → HHR + HR in vertical; `stage_changed` → owner; on behalf → TL «Мої задачі»                                                                      |
| T10  | `TL_INTERVIEW_REJECT`                              | TL_INTERVIEW → REJECTED                                                                                                                                                       | `application.interview.reject` [ADM, HREC, REC own, TL sub]; on behalf as T09                                                                                                                                                                                                                                                                    | reasonCode (default `TL_INTERVIEW_FAILED`), feedback (≥ 10 characters, D186)                                                                                                                                   | as T09                                                                                                                                                                                                                                                                                                                                             | interview → COMPLETED(REJECT); close at once; `tl_rejected_at`, `closed_from_stage`, `handover_due_at` as T07; **routing §5** at hand-over                                                                                                                                                                                                                                                                                                                                                                                                                                       | `interview.completed {onBehalf}`, `application.handed_over`                                                                             | as T07                                                                                                                                                                    |
| T11  | `POLYGRAPH_ASSIGN`                                 | POLYGRAPH (stay)                                                                                                                                                              | `polygraph.assign` [ADM, HHR] / `polygraph.assign.self` [HR]                                                                                                                                                                                                                                                                                     | hrUserId (self for HR)                                                                                                                                                                                         | attempt `UNASSIGNED`, `ASSIGNED`, `SCHEDULED`, `NO_SHOW`, `RESULT_RETURNED` (`PENDING_REVIEW` only in the deactivation handover); assignee holds HR/HHR in the vertical; HR takes only an unassigned attempt (D246); vacancy table ADR-028 §4.1                                                                                                    | attempt → ASSIGNED from UNASSIGNED; a reassignment keeps the status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `polygraph.assigned {polygraphId, attemptNo, hrUserId}`                                                                                 | assignee                                                                                                                                                                  |
| T12  | `POLYGRAPH_SCHEDULE`                               | POLYGRAPH (stay)                                                                                                                                                              | `polygraph.schedule` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                              | **city, address, scheduledAt (all mandatory, no online polygraph, D184)**; locationId optional (an Admin-managed place that pre-fills city and address, which stay editable)                                   | attempt `ASSIGNED`, `SCHEDULED` before start, or `NO_SHOW`; time in the future; vacancy table ADR-028 §4.1                                                                                                                                                                                                                                         | attempt → SCHEDULED; scheduling again = **reschedule**; `directions` kept only while city and address equal the chosen place; no letter to the candidate, a ready message only (D184, D209)                                                                                                                                                                                                                                                                                                                                                                                      | `polygraph.scheduled` / `polygraph.rescheduled {… scheduledAt, previousAt}`                                                             | owner                                                                                                                                                                     |
| T12b | `POLYGRAPH_NO_SHOW`                                | POLYGRAPH (stay); attempt SCHEDULED → NO_SHOW                                                                                                                                 | `polygraph.no_show.record` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                        | comment                                                                                                                                                                                                        | attempt SCHEDULED, `scheduled_at ≤ now`                                                                                                                                                                                                                                                                                                            | attempt → NO_SHOW (open, not final); next: T12 (new date) or T23b (reject) (D184)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `polygraph.no_show {polygraphId, attemptNo}`                                                                                            | owner, HHR                                                                                                                                                                |
| T13  | `POLYGRAPH_RESULT`                                 | POLYGRAPH (stay); attempt SCHEDULED or RESULT_RETURNED → PENDING_REVIEW                                                                                                       | `polygraph.result.record` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                         | fileId (READY, PDF; optional after a return: the previous file stays), outcome PASS/FAIL, comment                                                                                                              | attempt `SCHEDULED` and started (`POLYGRAPH_NOT_STARTED`), or `RESULT_RETURNED`; first result needs a file (`FILE_REQUIRED`, POLY-03)                                                                                                                                                                                                              | new `polygraph_result` revision; earlier revisions and files stay; attempt → PENDING_REVIEW (review is mandatory, POLY-05)                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `polygraph.result_recorded {polygraphId, attemptNo}` (no outcome)                                                                       | HHR in vertical                                                                                                                                                           |
| T14  | `POLYGRAPH_REVIEW_CONFIRM` «Підтвердити»           | POLYGRAPH → OFFER (outcome PASS) / **stay at POLYGRAPH (outcome FAIL, D183)**                                                                                                 | `polygraph.review` [ADM, HHR]                                                                                                                                                                                                                                                                                                                    | comment (optional)                                                                                                                                                                                             | attempt `PENDING_REVIEW`; a pass needs an `OPEN` vacancy                                                                                                                                                                                                                                                                                           | PASS: attempt → PASSED; FAIL: attempt → FAILED, **no automatic rejection**; Head HR then picks T14d (reject, **no routing**, ROUTE-05) or T14c (retake)                                                                                                                                                                                                                                                                                                                                                                                                                          | `polygraph.reviewed {polygraphId, attemptNo}` (no decision, no outcome)                                                                 | owner, TL, HR of the attempt; HHR on a pass                                                                                                                               |
| T14b | `POLYGRAPH_REVIEW_NOT_CONFIRMED` «Не підтверджено» | POLYGRAPH (stay); attempt PENDING_REVIEW → NOT_CONFIRMED                                                                                                                      | `polygraph.review` [ADM, HHR]                                                                                                                                                                                                                                                                                                                    | comment (required)                                                                                                                                                                                             | attempt PENDING_REVIEW                                                                                                                                                                                                                                                                                                                             | attempt → NOT_CONFIRMED; then T14c or T14d (D183)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `polygraph.reviewed {polygraphId, attemptNo}`                                                                                           | owner, TL, HR of the attempt                                                                                                                                              |
| T14e | `POLYGRAPH_RETURN` «Повернути на виправлення»      | POLYGRAPH (stay); attempt PENDING_REVIEW → RESULT_RETURNED                                                                                                                    | `polygraph.review` [ADM, HHR]                                                                                                                                                                                                                                                                                                                    | comment (required)                                                                                                                                                                                             | attempt `PENDING_REVIEW`; not after a decision (D254)                                                                                                                                                                                                                                                                                              | same attempt, no new session; HR saves a new revision (T13); revisions and files stay                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `polygraph.result_returned {polygraphId, attemptNo}`                                                                                    | assigned HR                                                                                                                                                               |
| T14c | `POLYGRAPH_RETAKE` «Призначити поліграф ще раз»    | POLYGRAPH (stay); new attempt                                                                                                                                                 | `polygraph.review` [ADM, HHR]                                                                                                                                                                                                                                                                                                                    | hrUserId (default: previous HR), comment                                                                                                                                                                       | **latest attempt NOT_CONFIRMED or FAILED** (D183); retakes unlimited, every attempt and PDF stays (Q-136)                                                                                                                                                                                                                                          | new `polygraph` row `attempt_no + 1`, status ASSIGNED → scheduling again (T12); previous attempts and files kept read-only                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `polygraph.retake_requested {polygraphId, attemptNo}`                                                                                   | assignee, owner                                                                                                                                                           |
| T14d | `POLYGRAPH_REVIEW_REJECT` «Відмовити»              | POLYGRAPH → REJECTED                                                                                                                                                          | `polygraph.review` [ADM, HHR]                                                                                                                                                                                                                                                                                                                    | reasonCode (default `POLYGRAPH_FAILED`, accepted only here, D245), comment                                                                                                                                     | **latest attempt NOT_CONFIRMED or FAILED** (D183)                                                                                                                                                                                                                                                                                                  | close; **no routing** (ROUTE-05)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `application.stage_changed {via:'POLYGRAPH_REVIEW'}`                                                                                    | `application.rejected` → owner, TL; HR of the attempt (D183)                                                                                                              |
| T15  | `OFFER_DRAFT`                                      | OFFER (stay)                                                                                                                                                                  | `offer.draft` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                                     | salary {amountMinor, currency, grossNet, period}, startDate, probationDays (prefilled from the vacancy as a default only, D136; any value 30–90, a change needs `probation.length.set`, D190), additionalTerms | 30 ≤ probationDays ≤ 90; **salary outside the vacancy range = warning + history entry, never a block (D190)**                                                                                                                                                                                                                                      | new offer version DRAFT; from a `SENT` or `ACCEPTED` version only with `offer.send` (D267), over `ACCEPTED` with a comment and an `OPEN` vacancy (D268); previous non-final version → SUPERSEDED (OFFER-04)                                                                                                                                                                                                                                                                                                                                                                      | `offer.drafted {salaryOutsideRange}`                                                                                                    | —                                                                                                                                                                         |
| T16b | `OFFER_MARK_SENT_MANUALLY`                         | OFFER (stay)                                                                                                                                                                  | `offer.send` [ADM, HHR]                                                                                                                                                                                                                                                                                                                          | offerId                                                                                                                                                                                                        | version DRAFT with a formed letter; vacancy `OPEN`; `today <= valid_through` (D265, D270)                                                                                                                                                                                                                                                          | Head HR downloads the PDF and sends it in Telegram (OFFER-02); version → SENT; `valid_until` = 00:00 Kyiv after `valid_through`, fixed when the letter is formed                                                                                                                                                                                                                                                                                                                                                                                                                 | `offer.sent {manual:true}`                                                                                                              | `offer.sent` → owner, TL                                                                                                                                                  |
| T17  | `OFFER_ACCEPTED`                                   | OFFER (stay)                                                                                                                                                                  | `offer.outcome.record` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                            | offerId, confirmedStartDate: not before the acceptance day (the Kyiv day of this action, ADR-030 C3) nor the letter date                                                                                       | version SENT, not expired; vacancy `OPEN` (D270); confirmed start date not before the letter date                                                                                                                                                                                                                                                  | offer → ACCEPTED; **bonus snapshot** `bonus.compute` (BONUS-02) only from Phase 4 — offers accepted in Phase 3 carry no snapshot (test data until launch); from Phase 4 it reads the vacancy row (BONUS-16 amount, scheme) `FOR UPDATE` in this transaction, so a concurrent reward change is either fully before or fully after (DG-19); `bonus_snapshot` is insert-only (`app_rw` may only `UPDATE (voided_at, voided_by)` for T25b/T26 voiding): `bonus_snapshot` + `bonus_tranche` PLANNED (or blocked §10); the vacancy counts as taken for routing from this moment (D182) | `offer.accepted`, `bonus.snapshot_created` (Phase 4)                                                                                    | `offer.accepted` → owner, TL, HHR                                                                                                                                         |
| T18  | `OFFER_DECLINED`                                   | OFFER (stay)                                                                                                                                                                  | `offer.outcome.record` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                            | offerId, reasonCode                                                                                                                                                                                            | version SENT                                                                                                                                                                                                                                                                                                                                       | offer → DECLINED; **the application stays at OFFER**; Head HR chooses «Нова версія» (T15) or «Відмовити» (T23b, reason `OFFER_DECLINED_BY_CANDIDATE`) (D190)                                                                                                                                                                                                                                                                                                                                                                                                                     | `offer.declined`                                                                                                                        | `offer.declined` → owner, TL, HHR                                                                                                                                         |
| T19  | `OFFER_EXPIRE` (system, cron)                      | OFFER (stay)                                                                                                                                                                  | system                                                                                                                                                                                                                                                                                                                                           | —                                                                                                                                                                                                              | version SENT, `valid_until <= now`                                                                                                                                                                                                                                                                                                                 | offer → EXPIRED at 23:59 Kyiv of the last day (OFFER-03, D11); the application stays at OFFER, as after T18 (D190)                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `offer.expired`                                                                                                                         | `offer.expired` → HHR, owner                                                                                                                                              |
| T20  | `CONFIRM_FIRST_DAY`                                | OFFER → PROBATION                                                                                                                                                             | `application.move.probation` [ADM, HHR, HR]                                                                                                                                                                                                                                                                                                      | actualStartDate: not earlier than the offer acceptance day, ≤ today (Kyiv) (D191)                                                                                                                              | latest offer ACCEPTED (`OFFER_NOT_ACCEPTED`); vacancy `OPEN` or `FILLED` (full = warning); `ON_HOLD` → `VACANCY_ON_HOLD`, `CANCELLED` → `VACANCY_NOT_OPEN` (D284)                                                                                                                                                                                  | `probation(ACTIVE)`: `start_date`, `probation_days`, `planned_end_date = start + days − 1` (first day = day 1, D185); people on probation + hired ≥ `headcount` → vacancy FILLED in the same transaction (VAC-02, D285); bonus: `evaluateTriggers` from Phase 4; ROUTE-06 slot stays occupied                                                                                                                                                                                                                                                                                    | `probation.started`, `vacancy.status_changed` (if filled)                                                                               | `probation.started` → owner, TL; `vacancy.filled` → HREC, assigned recruiters, TL                                                                                         |
| T20b | `FIRST_DAY_NO_SHOW`                                | OFFER → REJECTED                                                                                                                                                              | `application.reject.hr` [ADM, HHR, HR, HREC V]                                                                                                                                                                                                                                                                                                   | comment (optional)                                                                                                                                                                                             | latest offer ACCEPTED; today ≥ planned first day; any vacancy status                                                                                                                                                                                                                                                                               | reason «Не вийшов на роботу»; accepted offer stays; no routing; undo by T29                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `application.stage_changed`                                                                                                             | owner, TL                                                                                                                                                                 |
| T21  | `PROBATION_PASS`                                   | PROBATION → PROBATION_PASSED                                                                                                                                                  | `probation.pass` [ADM, HHR, TL] **or** `probation.pass.override` [ADM, HHR]                                                                                                                                                                                                                                                                      | comment (required with override)                                                                                                                                                                               | `probation.pass` alone: elapsed ≥ 30 days = from day 31 (`PROBATION_MIN_30_DAYS`, PROB-03, D185)                                                                                                                                                                                                                                                   | probation → PASSED, `actual_end_date = min(today, planned_end_date)`: after the end date the pass date is the end date, not the click date (D191, PROB-05/BONUS-10); bonus parts synced in the same transaction, each part going to the owner of the Kyiv day it is earned (BONUS-04, D305)                                                                                                                                                                                                                                                                                      | `probation.passed {early:boolean, override:boolean}`                                                                                    | `probation.passed` → owner, TL, HHR                                                                                                                                       |
| T22  | `PROBATION_FAIL`                                   | PROBATION → PROBATION_FAILED                                                                                                                                                  | `probation.fail` [ADM, HHR, TL]; **after `planned_end_date` Admin only, comment required (D191)**                                                                                                                                                                                                                                                | reason from the Admin-managed list («Не відповідає вимогам», «Порушення дисципліни», «Звільнився за власним бажанням», «Інше» with a mandatory comment) + comment                                              | today ≥ start_date (day 1, PROB-04)                                                                                                                                                                                                                                                                                                                | probation → FAILED, `actual_end_date = min(today, planned_end_date)` (never later than planned, PROB-05); `evaluateTriggers(PROBATION_FAILED)` from Phase 4; task «Відкрити знову?» for the vacancy owner and Head Recruiter when the vacancy was FILLED (D182)                                                                                                                                                                                                                                                                                                                  | `probation.failed`                                                                                                                      | `probation.failed` → owner, TL, HREC                                                                                                                                      |
| T22b | `PROBATION_CORRECT`                                | PROBATION (stay)                                                                                                                                                              | `probation.correct` [ADM]                                                                                                                                                                                                                                                                                                                        | earlier start date, comment                                                                                                                                                                                    | not before the offer acceptance day; a later date → `PROBATION_EXTENSION_FORBIDDEN` (D282)                                                                                                                                                                                                                                                         | start and planned end move earlier                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `probation.corrected`                                                                                                                   | owner, TL                                                                                                                                                                 |
| T22c | `PROBATION_UNDO`                                   | PROBATION_PASSED, PROBATION_FAILED → PROBATION                                                                                                                                | `probation.undo` [ADM]                                                                                                                                                                                                                                                                                                                           | comment                                                                                                                                                                                                        | 7 Kyiv days from the close; no other active application in the routing group (D283)                                                                                                                                                                                                                                                                | same dates; Team Lead = current vacancy Team Lead; fill check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `probation.reopened`                                                                                                                    | owner, TL, HHR                                                                                                                                                            |
| T23  | `REJECT`                                           | NEW, IN_WORK, SUBMITTED_TO_TL, TL_INTERVIEW → REJECTED (3.1 builds NEW…SUBMITTED_TO_TL; TL_INTERVIEW arrives with 3.2)                                                        | `application.reject.recruiting` [ADM, HREC V, REC own]                                                                                                                                                                                                                                                                                           | reasonCode, comment                                                                                                                                                                                            | —                                                                                                                                                                                                                                                                                                                                                  | close; `closed_from_stage`; cancel open interview; **no auto-routing** (ROUTE-03 covers TL decisions only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                       | `application.rejected` → owner (if not actor)                                                                                                                             |
| T23b | `REJECT`                                           | POLYGRAPH, OFFER → REJECTED                                                                                                                                                   | `application.reject.hr` [ADM, HHR, HR, HREC V] (Head Recruiter rejects at any stage, D178)                                                                                                                                                                                                                                                       | reasonCode, comment                                                                                                                                                                                            | —                                                                                                                                                                                                                                                                                                                                                  | offer versions `DRAFT`, `SENT`, `DECLINED`, `EXPIRED` → SUPERSEDED; `ACCEPTED` stays                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —                                                                                                                                       | `application.rejected` → owner, TL                                                                                                                                        |
| T24  | `WITHDRAW`                                         | NEW…OFFER → WITHDRAWN (3.1 builds NEW…SUBMITTED_TO_TL)                                                                                                                        | `application.withdraw` [ADM, HREC V, REC own] (Head Recruiter at any stage, D178)                                                                                                                                                                                                                                                                | comment                                                                                                                                                                                                        | —                                                                                                                                                                                                                                                                                                                                                  | from `OFFER`: offer versions as T23b                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —                                                                                                                                       | `application.withdrawn` → TL (if ≥ SUBMITTED_TO_TL), HHR (if ≥ POLYGRAPH)                                                                                                 |
| T25  | `MOVE_BACK`                                        | stage _n_ → _n−1_ between IN_WORK and OFFER only (D181): from SUBMITTED_TO_TL, TL_INTERVIEW; IN_WORK → NEW is not offered (D194); refused on a `CANCELLED` vacancy (D202 (1)) | `application.move_back.recruiting` [ADM, HREC V]                                                                                                                                                                                                                                                                                                 | comment                                                                                                                                                                                                        | allowed while the vacancy is ON_HOLD (moving back is not advancing, D182)                                                                                                                                                                                                                                                                          | compensation §4                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `application.stage_changed {via:'MOVE_BACK'}`                                                                                           | `stage_changed` → owner, TL (if involved)                                                                                                                                 |
| T25b | `MOVE_BACK`                                        | from POLYGRAPH, OFFER (never from PROBATION or a terminal stage, D181); refused on a `CANCELLED` vacancy (D202 (1))                                                           | `application.move_back.hr` [ADM, HHR, HREC V]                                                                                                                                                                                                                                                                                                    | comment                                                                                                                                                                                                        | —                                                                                                                                                                                                                                                                                                                                                  | compensation §4; from an accepted offer the bonus snapshot is voided and planned tranches cancelled (PIPE-06)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `application.stage_changed {via:'MOVE_BACK'}`                                                                                           | as T25                                                                                                                                                                    |
| T26  | `FORCE_MOVE`                                       | forward only, ADR-031 §1 (never to IN_WORK or NEW, never from a terminal stage)                                                                                               | `application.force_move` [ADM]                                                                                                                                                                                                                                                                                                                   | targetStage, comment (required); for TL_INTERVIEW also scheduledAt, meetUrl, durationMinutes                                                                                                                   | vacancy `OPEN`; Team Lead for NEW/IN_WORK sources; target OFFER needs the newest attempt with a result to be a confirmed PASSED with its file (`POLYGRAPH_MANDATORY`); never to or from PROBATION (`PROBATION_IMMUTABLE`, D181); backwards goes by T25 (D297)                                                                                      | ADR-031 §2: entry data of the target; open screening or attempt cancelled; no compensation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `application.force_moved {from,to}` with `actor_kind=ADMIN_FORCE` (flagged in timeline)                                                 | stored: owner, TL, polygraph HR if a scheduled attempt is cancelled (D300); sent from Phase 5                                                                             |
| T27  | `REASSIGN_OWNER`                                   | any active (stay)                                                                                                                                                             | `application.reassign_owner` [ADM, HREC]                                                                                                                                                                                                                                                                                                         | newOwnerId, reason                                                                                                                                                                                             | new owner holds REC/HREC in vertical, active; actor ≠ beneficiary (DG-19, owner-confirmed): reassigning to yourself needs another HREC or Admin                                                                                                                                                                                                    | `owner_id` changes, sourcer never (BONUS-05); PLANNED tranche-2 provisional recipient follows owner                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `application.owner_reassigned`                                                                                                          | `assignment` → new + old owner                                                                                                                                            |
| T28  | `SET_BONUS_SPLIT`                                  | OFFER/PROBATION (stay)                                                                                                                                                        | `application.bonus_split.set` [ADM, HREC]                                                                                                                                                                                                                                                                                                        | recipients [{userId, percent}] (sum 100), reason                                                                                                                                                               | tranches not PAID; recipients must be recruiters of the vertical; recipients may be REC or HREC; actor ≠ beneficiary (DG-19, owner-confirmed): the actor can't be a recipient                                                                                                                                                                      | recipients of non-paid tranches rewritten ⚠ OPEN split semantics                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `application.bonus_split_set`                                                                                                           | `bonus.split_changed` → affected recruiters                                                                                                                               |
| T29  | `UNDO_REJECT` «Скасувати відмову»                  | REJECTED → `closed_from_stage` (WITHDRAWN is not undoable; use T03)                                                                                                           | `application.reject.undo` [ADM, HREC V] within 7 days; **or**, for a Team Lead decline (T07) only, the person who recorded it, still holding the `tl_decision`/`.on_behalf` grant, within the 5-second window (D179, D181, D196); a recruiter reject (T23) has no 5-second path; both paths need `routed = false`, i.e. no successor application | comment (7-day path)                                                                                                                                                                                           | `routed = false` (`PASSED_ON_TO_NEXT_TL` — then use T03 «Повернути в роботу»; `handover_at` alone does not block); window open (`UNDO_WINDOW_EXPIRED`); ROUTE-06 slot free (`ACTIVE_APPLICATION_IN_GROUP`); vacancy not CANCELLED/deleted                                                                                                          | reopen the same application row: stage back, `closed_*`, `tl_rejected_at`, `handover_*` cleared, `tl_decision` as before the close; if the hand-over event was already written `application.handover_revoked` is added; counters moved back; the `application_active_in_group_uq` index re-checks the slot                                                                                                                                                                                                                                                                       | `application.stage_changed {via:'UNDO_REJECT', window:'5S'\|'7D'}`                                                                      | `application.close_undone` → owner, TL (if ≥ SUBMITTED_TO_TL)                                                                                                             |

Interview sub-actions (no stage change), permission `application.interview.manage` unless noted:

| Action                                                                | From → To (interview / reschedule_request)                            | Data                                     | Notes                                                                                                                                                                                                                             |
| --------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INTERVIEW_UPDATE`                                                    | SCHEDULED (stay)                                                      | meetUrl?, scheduledAt?, durationMinutes? | recruiter-initiated change; the recruiter reschedules on his own, the Team Lead is notified and may propose another time (D186); `interview.updated {field, old, new}`                                                            |
| `REQUEST_RESCHEDULE` [`application.interview.reschedule_request`: TL] | interview SCHEDULED → RESCHEDULE_PENDING; request → PENDING_RECRUITER | 1–3 future slots, comment                | RESCH-01; the 2nd request by the Team Lead for the same candidate notifies the Head Recruiter (RESCH-03, D186)                                                                                                                    |
| `CONFIRM_RESCHEDULE`                                                  | RESCHEDULE_PENDING → SCHEDULED; request → CONFIRMED                   | slotIndex, meetUrl?                      | RESCH-02                                                                                                                                                                                                                          |
| `COUNTER_PROPOSE`                                                     | request PENDING_RECRUITER → PENDING_TL                                | 1–3 slots, comment                       | RESCH-02                                                                                                                                                                                                                          |
| `TL_CONFIRM_COUNTER` [TL]                                             | request PENDING_TL → CONFIRMED; interview → SCHEDULED                 | slotIndex                                |                                                                                                                                                                                                                                   |
| `MARK_NO_SHOW`                                                        | SCHEDULED → NO_SHOW_CANDIDATE \| NO_SHOW_TL                           | who                                      | RESCH-04, D186; stats; the application shows «Потрібно перепризначити»; a 2nd candidate no-show proposes a rejection; a task «Позначте явку» appears 2 hours after the start; then `INTERVIEW_UPDATE` back to SCHEDULED or reject |

**Closed stages in the database** (migration `0050`, trigger `application_closed_stage_guard`): a row at `REJECTED`, `WITHDRAWN`, `PROBATION_PASSED` or `PROBATION_FAILED` accepts only two changes of `stage`, both with `closed_at` and `closed_from_stage` cleared: `REJECTED` → its `closed_from_stage` (T29) and `PROBATION_PASSED|FAILED` → `PROBATION` (undo). `closed_from_stage` cannot be rewritten alone. Else `APPLICATION_STAGE_CLOSED`. The 7-day windows, permissions and the system reasons stay in the application. New `application.stage_changed` events accept only `from`/`to` pairs of `server/domain/pipeline/stage-moves.ts`.

## 4. Compensation when leaving a stage backwards (T25; T26 goes forward only, ADR-031)

| Leaving                                   | Compensation                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IN_WORK → NEW not offered (D194)          | screening interview → CANCELLED                                                                                                                                                                                                                                           |
| SUBMITTED_TO_TL → IN_WORK                 | `tl_decision`, `tl_decided_at/by`, `tl_remind_on`, `tl_escalate_on` reset to null; `submitted_at` kept for statistics; the screening interview is re-opened as SCHEDULED so the Meet link is kept                                                                         |
| TL_INTERVIEW → SUBMITTED_TO_TL            | TL interview → CANCELLED; `tl_decision` stays ACCEPTED                                                                                                                                                                                                                    |
| POLYGRAPH → TL_INTERVIEW                  | open attempt → CANCELLED, `PENDING_REVIEW` and `RESULT_RETURNED` included (attempts and files kept)                                                                                                                                                                       |
| OFFER → POLYGRAPH                         | offer versions → SUPERSEDED (from 3.5); if accepted: snapshot voided, tranches PLANNED/ELIGIBLE → CANCELLED (new snapshot on next acceptance); the PASSED attempt stays and a new attempt is created, `ASSIGNED` to the previous HR if eligible, else `UNASSIGNED` (D241) |
| PROBATION ⇄ anything (force or move-back) | blocked: 409 `PROBATION_IMMUTABLE` (DG-18); close with T21/T22 only; only an Admin undo reopens a closed probation (T22c, D283). Reactivation after PROBATION_FAILED (T03) is a new application and a new hire cycle, flagged in the timeline                             |

- `max_stage_reached` is recomputed (may decrease) only on these compensations; visibility for HR therefore can shrink after a move-back below POLYGRAPH. After a move-back below SUBMITTED_TO_TL the Team Lead's `sub` scope shrinks the same way (`max_stage_reached >= 3` no longer holds), so the Team Lead stops seeing the application.
- Undo of a close (T29) is the reverse compensation: it restores `stage = closed_from_stage` and the sub-state the application had when it was closed, and never touches `max_stage_reached` (terminal stages keep it).
- Undo of a rejection at «Поліграф» (D251): an attempt cancelled by that close gives a new attempt for the same HR; city, address and time are kept if the time is in the future (`SCHEDULED`), else `ASSIGNED`; an ineligible HR gives `UNASSIGNED`. A final attempt stays as it is.

## 5. Routing on TL decline / TL interview reject (ROUTE-02..09)

The hand-over step decides; the first matching row wins (ADR-026 §4).

| Condition                                                                         | Result (`handover_offer`) | Behaviour                                                                                                                                                                                    |
| --------------------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not a Team Lead rejection; candidate unavailable; group occupied; no next vacancy | none                      | stays REJECTED with the last reason (ROUTE-04)                                                                                                                                               |
| Owner can no longer own the application (D219)                                    | `PICK_HEAD`               | Head Recruiter or Admin picks the vacancy and the new owner                                                                                                                                  |
| Auto-routing off (ROUTE-09)                                                       | `PICK`                    | owner, Head Recruiter or Admin picks from the ranked list                                                                                                                                    |
| `source_type = DIRECT` (D215)                                                     | `SUGGEST`                 | the next vacancy is offered, not forced (ROUTE-08)                                                                                                                                           |
| `source_type = POSITION` or `ROUTED`                                              | none                      | `routed=true`; new application **at SUBMITTED_TO_TL** (`source_type=ROUTED`, `routed_from_application_id`, same owner and sourcer, screening data copied) (D180); event `application.routed` |

- The close is written first (below); the hand-over writes the new application in its own transaction. The unique index of ROUTE-06 guarantees no parallel active application in the group.
- The manual pick and the accepted suggestion need `application.route`. They have no time limit (D217).
- Only the target vacancy's stage counter moves at the hand-over.
- **Timing (D179):** the close is written at once with `handover_due_at = closed_at + 5 s`; routing, the new application and the notification run in the hand-over step (`HANDOVER`, own transaction, idempotent on `handover_at IS NULL`) when it is due and the close was not undone (T29). Until then the application is `REJECTED` and nobody downstream sees a new application. `handover_at` means «window closed, notification written»; «passed on» means a successor exists (`routed = true`, 3.3). In part 3.1, and under ROUTE-04 when no next vacancy exists, the hand-over only records `handover_at` and the event, so the 7-day undo stays possible.
- **Inputs (D182, D188):** a vacancy is skipped when `ON_HOLD`, `FILLED`, `CANCELLED`, deleted, without an active Team Lead, or **full by accepted offers** (accepted offers + people in `PROBATION`/`PROBATION_PASSED` ≥ `headcount`); a Team Lead who rejected this candidate (`tl_rejected_at`, TL decline or interview reject, per person across the group) is skipped until 180 full Kyiv days pass and is available from day 180; priorities are read when the hand-over runs, a few seconds after the rejection (after the undo time, at the latest at the next job run; D223).
- The next Team Lead sees the fact of the hand-over and the previous Team Lead's name, never the reason or the feedback (D188).
- Polygraph/offer/probation rejections never route (ROUTE-05).

## 6. Notification codes used above

`tl.candidate_submitted`, `tl.decision`, `tl.decision_on_behalf`, `application.close_undone`, `application.handed_over`, `application.routed`, `polygraph.no_show`, `interview.scheduled`, `interview.reminder` (24 h/1 h), `interview.reschedule_requested`, `interview.reschedule_answered`, `interview.reschedule_escalated`, `polygraph.to_schedule`, `polygraph.assigned`, `polygraph.scheduled`, `polygraph.result`, `polygraph.to_review`, `polygraph.not_confirmed`, `polygraph.retake`, `offer.to_create`, `offer.sent`, `offer.accepted`, `offer.declined`, `offer.expired`, `probation.started`, `probation.reminder` (14/7/1), `probation.overdue` (daily), `probation.first_day_unconfirmed`, `probation.passed`, `probation.failed`, `vacancy.filled`, `application.rejected`, `application.withdrawn`, `assignment`, `bonus.eligible`, `bonus.to_approve`, `bonus.approved`, `bonus.paid`, `bonus.split_changed`, `mention`. There are no candidate-facing emails (D209).

## 7. Probation rules (PROB-01..07, BONUS-06/10)

| Rule                   | Definition                                                                                                                                                                                                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dates                  | Kyiv calendar dates. `planned_end_date = start_date + probation_days − 1 (D185)`; `30 ≤ probation_days ≤ 90` (default 90); example: start 01.03.2027, 90 days → end 29.05.2027, early pass from 31.03.2027                                                                                                                       |
| Before start           | `probation_days` set on vacancy and/or offer by ADM/HHR (`vacancy.probation_length.set`, `probation.length.set`), 30..90 (D78)                                                                                                                                                                                                   |
| Elapsed                | `elapsed = today − start_date` (days). "Day N" shown = `elapsed + 1`                                                                                                                                                                                                                                                             |
| Early pass (PROB-03)   | TL: `elapsed ≥ 30`; else button disabled with tooltip (`availableActions` returns `disabledReason: 'PROBATION_MIN_30_DAYS'`). HHR/ADM: any time, comment required when `elapsed < 30`                                                                                                                                            |
| Fail (PROB-04)         | TL/HHR/ADM from day 1 (`today ≥ start_date`), reason required; `actual_end_date = min(today, planned_end_date)`                                                                                                                                                                                                                  |
| No extension (PROB-05) | `planned_end_date` never moves later; only an Admin correction moves it earlier (D282); `actual_end_date ≤ planned_end_date`. API → 409 `PROBATION_EXTENSION_FORBIDDEN`. DB guard and CHECK `planned_end_date = start_date + probation_days − 1` (ADR-030 §2.2); `UNIQUE (application_id)`                                       |
| End date reached       | No auto-pass, no job and no email in 3.6 (D209): «Мої задачі» rows computed on read, overdue every day until closed (PROB-06, ADR-030 §8); the bell is Phase 5. After the end date only «Підтвердити проходження» (TL, Head HR) is possible and «Не пройдено» is Admin only with a comment; the pass date is the end date (D191) |
| Start (PROB-01)        | Only by CONFIRM_FIRST_DAY (D191): the start date is the real first day, not earlier than the offer acceptance, not later than today; task «Підтвердіть перший робочий день», overdue from the fourth day after the planned date; a candidate who did not come → REJECTED with «Не вийшов на роботу»                              |

## 8. Vacancy status machine (VAC-02/03)

```mermaid
stateDiagram-v2
    [*] --> DRAFT: save draft (author only, D89)
    [*] --> OPEN: create
    DRAFT --> OPEN: PUBLISH (author only, no approval step — D92)
    DRAFT --> CANCELLED: CANCEL
    OPEN --> ON_HOLD: HOLD
    ON_HOLD --> OPEN: RESUME
    OPEN --> FILLED: system (hires = headcount)
    ON_HOLD --> FILLED: system (hires = headcount)
    OPEN --> CANCELLED: CANCEL
    ON_HOLD --> CANCELLED: CANCEL
    FILLED --> OPEN: REOPEN
    FILLED --> [*]
    CANCELLED --> [*]
```

| Action                           | From → To                      | Permission [roles]                                                  | Data / guards                                                                                                                                                                                                                                                                                                                                                                            | Side effects                                                                                                                                                                                                                                            | Event / notification                                                                              |
| -------------------------------- | ------------------------------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| CREATE                           | ∅ → OPEN \| DRAFT              | `vacancy.create` [ADM, HREC, REC, TL]                               | VAC-01 fields; TL request → always OPEN (D87); D2 approval superseded by D89, DRAFT = author's draft only, seen and handled by its author alone (D92)                                                                                                                                                                                                                                    | REC-created: `team_lead_id=null`, creator assigned                                                                                                                                                                                                      | `vacancy.created` / `assignment`                                                                  |
| PUBLISH (was APPROVE)            | DRAFT → OPEN                   | author only (D92); `vacancy.approve` unused                         | actor = `created_by` and still holds `vacancy.create` in the vertical; full OPEN validation at publish (active position, Team Lead of the vertical, headcount ≥ 1); opening date = publish moment (Kyiv)                                                                                                                                                                                 | creator auto-assigned if Recruiter (as in CREATE); open-vacancy counters +1; no addressee event (publish is always author-initiated, D89/D93)                                                                                                           | `vacancy.status_changed` / — (no notification in Phase 2, D93)                                    |
| HOLD / RESUME                    | OPEN ⇄ ON_HOLD                 | `vacancy.hold`/`resume` [ADM, HREC, TL own ⚠]                       | comment                                                                                                                                                                                                                                                                                                                                                                                  | routing skips ON_HOLD (ROUTE-07); applications stay but cannot advance until resume (forward actions → 409 `VACANCY_ON_HOLD`, D182)                                                                                                                     | event / assigned recruiters, TL                                                                   |
| auto FILL                        | OPEN/ON_HOLD → FILLED          | system (in T20 tx)                                                  | people on probation + hired ≥ `headcount` (D285); also after an undo of a fail                                                                                                                                                                                                                                                                                                           | routing already treats the vacancy as full from accepted offers (D182); other applications are not closed automatically: a task goes to the owner and the Head Recruiter; after T22 a task «Відкрити знову?» (no automation)                            | event / HREC, recruiters, TL                                                                      |
| REOPEN                           | FILLED → OPEN                  | `vacancy.reopen` [ADM, HREC]                                        | if people on probation + hired ≥ `headcount` the request must raise headcount                                                                                                                                                                                                                                                                                                            | —                                                                                                                                                                                                                                                       | event / recruiters, TL                                                                            |
| CANCEL                           | DRAFT/OPEN/ON_HOLD → CANCELLED | `vacancy.cancel` [ADM, HREC, TL own ⚠; a `DRAFT`: author only, D92] | reason; applications are **not** touched: they stay active and visible and are closed one by one with a banner on the vacancy (D153); a `DRAFT`: reason required, `cancelled_at = closed_at`, the cancelled draft stays private to its author, no audit row                                                                                                                              | —                                                                                                                                                                                                                                                       | event / recruiters, TL                                                                            |
| Headcount edit                   | any non-terminal               | `vacancy.update`                                                    | headcount ≥ 1; if ≤ people on probation + hired → FILLED                                                                                                                                                                                                                                                                                                                                 | —                                                                                                                                                                                                                                                       | `vacancy.updated`                                                                                 |
| CHANGE / REMOVE TEAM LEAD (D189) | OPEN/ON_HOLD (stay)            | `vacancy.team_lead.set` [ADM, HREC]                                 | people at PROBATION never block: they move to the new Team Lead, also on a `FILLED` or `CANCELLED` vacancy (D286); otherwise change allowed only while **no** active application is at SUBMITTED_TO_TL or later (`TEAM_LEAD_CHANGE_BLOCKED`); removal allowed only with **no** active application at all (`TEAM_LEAD_REMOVE_BLOCKED`); new Team Lead active and eligible in the vertical | `vacancy.team_lead_id` and `application.team_lead_id` of every `NEW`/`IN_WORK` application of the vacancy change in one transaction (lock order vacancy → applications by id), each application `version + 1`                                           | `vacancy.updated {fields:['teamLeadId']}` / new and old Team Lead                                 |
| SET_BONUS_AMOUNT (BONUS-16)      | any status (not deleted)       | `vacancy.bonus.update` [ADM]                                        | `{ amountMinor, currency }` (or null to clear ⚠ OPEN), reason (required); service guard `vacancyRewardChangeAllowed` → 409 `VACANCY_BONUS_CHANGE_TOO_SOON` (≤ 1 change per 2 months per vacancy; ⚠ OPEN: first set counts?, calendar months vs 60 days, 24 h typo fix)                                                                                                                   | `vacancy.bonus_amount_*` columns updated under `FOR UPDATE`; existing snapshots untouched (BONUS-02). Clone (VAC-05) must not let anyone bypass the limit (DG-19): either the clone doesn't copy the reward or it inherits the change history — ⚠ OWNER | `vacancy.bonus_amount_changed {old, new}` (`sensitivity=BONUS`, reason in `entity_event_pii`) / — |

- Soft delete (ARCH-03) is orthogonal to status (`deleted_at`), requires resolving active applications (talent pool / other vacancy / reject).

## 9. Sub-object machines

| Object                                                   | States                                                                                                                                                                                                          | Notes                                                                                                                                                                                                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `interview`                                              | SCHEDULED → RESCHEDULE_PENDING → SCHEDULED; SCHEDULED → COMPLETED \| NO_SHOW_CANDIDATE \| NO_SHOW_TL \| CANCELLED                                                                                               | `kind = SCREENING \| TL_INTERVIEW`; result PASS/REJECT on TL_INTERVIEW                                                                                                                                                                                               |
| `reschedule_request`                                     | PENDING_RECRUITER → PENDING_TL → CONFIRMED; any → CANCELLED                                                                                                                                                     | slots jsonb (1–3)                                                                                                                                                                                                                                                    |
| `polygraph` (one row per **attempt**, `attempt_no` 1..n) | UNASSIGNED → ASSIGNED → SCHEDULED → PENDING_REVIEW → PASSED \| FAILED \| NOT_CONFIRMED; SCHEDULED → NO_SHOW → SCHEDULED (new date); PENDING_REVIEW → RESULT_RETURNED → PENDING_REVIEW; open attempt → CANCELLED | result requires a READY PDF; review is mandatory; after NOT_CONFIRMED or a confirmed FAILED the application stays at POLYGRAPH and Head HR retakes (new attempt) or rejects; at most one open attempt per application; all attempts, revisions and files kept (§9.1) |
| `offer` (versioned)                                      | DRAFT → SENT → ACCEPTED \| DECLINED \| EXPIRED; DRAFT/SENT/DECLINED/EXPIRED → SUPERSEDED; ACCEPTED → SUPERSEDED (new version D268, move back PIPE-06)                                                           | one ACCEPTED max per application (partial unique)                                                                                                                                                                                                                    |
| `probation`                                              | ACTIVE → PASSED \| FAILED; → ACTIVE only by Admin undo (D283)                                                                                                                                                   | §7                                                                                                                                                                                                                                                                   |

### 9.1 Polygraph attempt (POLY-01..05, owner 2026-10-31)

```mermaid
stateDiagram-v2
    [*] --> UNASSIGNED: TL_INTERVIEW_PASS (attempt 1)
    [*] --> ASSIGNED: POLYGRAPH_RETAKE (attempt n+1)
    UNASSIGNED --> ASSIGNED: POLYGRAPH_ASSIGN
    ASSIGNED --> SCHEDULED: POLYGRAPH_SCHEDULE
    SCHEDULED --> SCHEDULED: re-schedule
    SCHEDULED --> PENDING_REVIEW: POLYGRAPH_RESULT (HR, PDF + outcome)
    SCHEDULED --> NO_SHOW: POLYGRAPH_NO_SHOW
    NO_SHOW --> SCHEDULED: POLYGRAPH_SCHEDULE (new date)
    NO_SHOW --> CANCELLED: application rejected or withdrawn
    PENDING_REVIEW --> RESULT_RETURNED: POLYGRAPH_RETURN (Head HR)
    RESULT_RETURNED --> PENDING_REVIEW: POLYGRAPH_RESULT (corrected)
    PENDING_REVIEW --> PASSED: REVIEW_CONFIRM (outcome PASS)
    PENDING_REVIEW --> FAILED: REVIEW_CONFIRM (outcome FAIL)
    PENDING_REVIEW --> NOT_CONFIRMED: REVIEW_NOT_CONFIRMED
    UNASSIGNED --> CANCELLED: application leaves POLYGRAPH
    ASSIGNED --> CANCELLED: application leaves POLYGRAPH
    SCHEDULED --> CANCELLED: application leaves POLYGRAPH
    PENDING_REVIEW --> CANCELLED: application leaves POLYGRAPH
    RESULT_RETURNED --> CANCELLED: application leaves POLYGRAPH
    PASSED --> [*]
    FAILED --> [*]
    NOT_CONFIRMED --> [*]
    CANCELLED --> [*]
```

- NOT_CONFIRMED and a confirmed FAILED are final for that attempt; the application stays at POLYGRAPH and Head HR gets a new attempt (T14c) or rejects (T14d) (D183). NO_SHOW is open: a new date (T12) or a rejection (T23b) (D184).
- PDF visibility (POLY-04) is the same for every attempt and revision; HR can't edit an attempt in PENDING_REVIEW until Head HR returns it (D254).
- Data, locks, redaction, routes and error codes: ADR-028.

## 10. Bonus tranche lifecycle (§9.3–9.5)

**Effective bonus at snapshot (T17, BONUS-01 as amended by BONUS-16):**

| What                                                       | Precedence                                                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Amount (base)                                              | vacancy reward amount (BONUS-16, fixed amount + currency) → vacancy scheme override → vertical default scheme → global default scheme |
| Tranche split, triggers, clawback, `min_days_for_tranche1` | always from the scheme resolved as vacancy scheme override → vertical default → global default                                        |

- With a vacancy reward amount, the scheme's `base_type/base_value` are ignored and no FX is needed (amount already in its currency). ⚠ OPEN: does `urgent_multiplier` apply on top of a vacancy reward amount?
- Snapshot freezes the amount source (`VACANCY_AMOUNT` \| `SCHEME`) and values; later BONUS-16 changes never alter existing snapshots (BONUS-02).

```mermaid
stateDiagram-v2
    [*] --> PLANNED: offer accepted (snapshot)
    PLANNED --> ELIGIBLE: trigger reached (system)
    ELIGIBLE --> APPROVED: APPROVE
    APPROVED --> PAID: MARK_PAID (period)
    PLANNED --> CANCELLED: trigger unreachable (system)
    ELIGIBLE --> CANCELLED: BONUS-09 (system)
    APPROVED --> CANCELLED: BONUS-09 (system)
    PLANNED --> ON_HOLD: HOLD
    ELIGIBLE --> ON_HOLD: HOLD
    APPROVED --> ON_HOLD: HOLD
    ON_HOLD --> PLANNED: RELEASE
    ON_HOLD --> ELIGIBLE: RELEASE
    ON_HOLD --> APPROVED: RELEASE
    ON_HOLD --> CANCELLED: system
    PAID --> CLAWBACK_PENDING: clawback policy (system)
    CLAWBACK_PENDING --> CLAWED_BACK: SETTLE
    PAID --> [*]
    CANCELLED --> [*]
    CLAWED_BACK --> [*]
```

| Transition                          | Actor [permission]                            | Condition / data                                                                                                                                                         | Event · notification                                                                     |
| ----------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| ∅ → PLANNED                         | system (T17)                                  | one row per (tranche, recipient); tranche-2 recipient provisional = owner                                                                                                | `bonus.snapshot_created`                                                                 |
| PLANNED → ELIGIBLE                  | system (T20/T21 in tx; `bonus-triggers` cron) | trigger: PROBATION_STARTED, PROBATION_PASSED (early pass ⇒ earlier, BONUS-06), DAYS_AFTER_START(n) when `today ≥ start + n` and probation not failed                     | `bonus.tranche_status_changed` · `bonus.eligible` → recipient, `bonus.to_approve` → HREC |
| ELIGIBLE → APPROVED                 | `bonus.approve` [ADM, HREC]                   | actor ≠ recipient (DG-19, owner-confirmed): another HREC of the vertical or an Admin approves; service + DB CHECK `approved_by <> recipient_id`                          | · `bonus.approved` → recipient                                                           |
| APPROVED → PAID                     | `bonus.mark_paid` [ADM]                       | payoutPeriod `YYYY-MM`; bulk allowed; actor ≠ recipient (DG-19, owner-confirmed; CHECK `paid_by <> recipient_id`) — rows of the actor are skipped in bulk                | · `bonus.paid` → recipient                                                               |
| PLANNED/ELIGIBLE/APPROVED → ON_HOLD | `bonus.hold` [ADM, HREC ⚠]                    | actor ≠ recipient for hold/release (DG-19); reason; `status_before_hold` stored; system triggers while on hold update `status_before_hold`                               |                                                                                          |
| ON_HOLD → previous                  | `bonus.release` [ADM, HREC ⚠]                 | —                                                                                                                                                                        |                                                                                          |
| → CANCELLED                         | system                                        | BONUS-07 (tranche 2 on probation failed); BONUS-09 (tranche 1 unpaid and left within `min_days_for_tranche1`); application closed before trigger; snapshot voided (T25b) | · recipient                                                                              |
| PAID → CLAWBACK_PENDING             | system                                        | BONUS-08: `FULL_IF_LEFT_WITHIN_N_DAYS` (worked < N ⇒ full) or `PRORATED` (`amount × unworked / probation_days`); `NONE` (D9) ⇒ nothing                                   | · ADM                                                                                    |
| CLAWBACK_PENDING → CLAWED_BACK      | `bonus.clawback.settle` [ADM ⚠]               | deducted in payout period                                                                                                                                                |                                                                                          |

- Self-referral (BONUS-05, [DEFAULT] blocked): affected tranche rows created as ON_HOLD with reason `SELF_REFERRAL`; `bonus.self_referral.approve` [ADM] releases.
- Rehire (BONUS-11): snapshot stored with `blocked_reason = REHIRE_WITHIN_12_MONTHS`, no tranches.
- Manual adjustment (BONUS-12): separate `bonus_tranche` row `kind = ADJUSTMENT` (signed amount, reason), created ELIGIBLE by ADM; actor ≠ recipient (DG-19, owner-confirmed). Self-referral approval also actor ≠ recipient.
- ⚠ OPEN: clawback policy effect on an **unpaid** tranche 1 when probation fails after `min_days_for_tranche1`.

## 11. Interfaces (types/signatures only)

Offer actions live in `server/domain/offer/` (ADR-029 §5), not in the pipeline machine; the validity setting is global.

```ts
// server/domain/pipeline/types.ts
import type { Stage, PermissionCode, UserId } from '@/server/authz/types';

export type ActiveStage = Exclude<
  Stage,
  'PROBATION_PASSED' | 'REJECTED' | 'WITHDRAWN' | 'PROBATION_FAILED'
>;
export type TerminalStage = Exclude<Stage, ActiveStage>;

export interface Clock {
  now(): Date;
}
export type KyivDate = string & { readonly __brand: 'KyivDate' }; // YYYY-MM-DD

export type PipelineAction =
  | 'START_SCREENING'
  | 'SUBMIT_TO_TL'
  | 'TL_ACCEPT'
  | 'TL_DECLINE'
  | 'SCHEDULE_TL_INTERVIEW'
  | 'TL_INTERVIEW_PASS'
  | 'TL_INTERVIEW_REJECT'
  | 'POLYGRAPH_ASSIGN'
  | 'POLYGRAPH_SCHEDULE'
  | 'POLYGRAPH_NO_SHOW'
  | 'POLYGRAPH_RESULT'
  | 'POLYGRAPH_REVIEW_CONFIRM'
  | 'POLYGRAPH_REVIEW_NOT_CONFIRMED'
  | 'POLYGRAPH_RETURN'
  | 'POLYGRAPH_RETAKE'
  | 'POLYGRAPH_REVIEW_REJECT'
  | 'CONFIRM_FIRST_DAY'
  | 'PROBATION_PASS'
  | 'PROBATION_FAIL'
  | 'REJECT'
  | 'WITHDRAW'
  | 'MOVE_BACK'
  | 'UNDO_REJECT'
  | 'FORCE_MOVE'
  | 'REASSIGN_OWNER'
  | 'SET_BONUS_SPLIT'
  | 'INTERVIEW_UPDATE'
  | 'REQUEST_RESCHEDULE'
  | 'CONFIRM_RESCHEDULE'
  | 'COUNTER_PROPOSE'
  | 'TL_CONFIRM_COUNTER'
  | 'MARK_NO_SHOW';

export interface Slot {
  readonly startsAt: Date;
}
export interface Money {
  readonly amountMinor: bigint;
  readonly currency: string;
}

export type ActionInput =
  | { action: 'START_SCREENING'; scheduledAt: Date; meetUrl: string | null }
  | {
      action: 'SUBMIT_TO_TL';
      meetUrl: string | null;
      screeningNotes: string;
      tlSummary: string;
    }
  | { action: 'TL_ACCEPT' }
  | { action: 'TL_DECLINE'; reasonCode: string; comment: string }
  | {
      action: 'SCHEDULE_TL_INTERVIEW';
      meetUrl: string;
      scheduledAt: Date;
      durationMinutes: number;
      interviewerId: UserId;
    }
  | { action: 'TL_INTERVIEW_PASS'; feedback: string }
  | { action: 'TL_INTERVIEW_REJECT'; reasonCode: string; feedback: string }
  | { action: 'POLYGRAPH_ASSIGN'; hrUserId: UserId }
  | {
      action: 'POLYGRAPH_SCHEDULE';
      scheduledAt: Date;
      city: string;
      address: string;
      locationId: string | null;
    }
  | { action: 'POLYGRAPH_NO_SHOW'; comment: string }
  | {
      action: 'POLYGRAPH_RESULT';
      fileId: string | null;
      outcome: 'PASS' | 'FAIL';
      comment: string;
    }
  | { action: 'POLYGRAPH_REVIEW_CONFIRM'; comment: string | null }
  | { action: 'POLYGRAPH_REVIEW_NOT_CONFIRMED'; comment: string }
  | { action: 'POLYGRAPH_RETURN'; comment: string }
  | { action: 'POLYGRAPH_RETAKE'; hrUserId: UserId; comment: string }
  | { action: 'POLYGRAPH_REVIEW_REJECT'; reasonCode: string; comment: string }
  | { action: 'CONFIRM_FIRST_DAY'; actualStartDate: KyivDate }
  | { action: 'PROBATION_PASS'; comment: string | null }
  | { action: 'PROBATION_FAIL'; reason: string; comment: string }
  | { action: 'REJECT'; reasonCode: string; comment: string }
  | { action: 'WITHDRAW'; comment: string }
  | { action: 'MOVE_BACK'; comment: string }
  | { action: 'UNDO_REJECT'; comment: string | null }
  | {
      action: 'FORCE_MOVE';
      targetStage: ActiveStage;
      comment: string;
      entryData: ActionInput | null;
    }
  | { action: 'REASSIGN_OWNER'; newOwnerId: UserId; reason: string }
  | {
      action: 'SET_BONUS_SPLIT';
      recipients: readonly { userId: UserId; percent: number }[];
      reason: string;
    }
  | {
      action: 'INTERVIEW_UPDATE';
      meetUrl: string | null;
      scheduledAt: Date | null;
    }
  | { action: 'REQUEST_RESCHEDULE'; slots: readonly Slot[]; comment: string }
  | { action: 'CONFIRM_RESCHEDULE'; slotIndex: number; meetUrl: string | null }
  | { action: 'COUNTER_PROPOSE'; slots: readonly Slot[]; comment: string }
  | { action: 'TL_CONFIRM_COUNTER'; slotIndex: number }
  | { action: 'MARK_NO_SHOW'; who: 'CANDIDATE' | 'TL' };

/** Everything the pure machine needs, loaded by the service in one query (+ FOR UPDATE). */
export interface ApplicationState {
  readonly id: string;
  readonly version: number;
  readonly stage: Stage;
  readonly maxStageReached: Stage;
  readonly sourceType: 'DIRECT' | 'POSITION' | 'ROUTED';
  readonly tlDecision: 'PENDING' | 'ACCEPTED' | null;
  readonly tlDecidedBy: UserId | null;
  readonly teamLeadId: UserId | null; // application.team_lead_id, fixed at submit
  readonly closedFromStage: ActiveStage | null;
  readonly closedAt: Date | null;
  readonly closedBy: UserId | null;
  readonly handover: {
    readonly dueAt: Date;
    readonly doneAt: Date | null;
  } | null;
  readonly ownerId: UserId;
  readonly sourcerId: UserId;
  readonly vacancy: {
    readonly id: string;
    readonly status: 'DRAFT' | 'OPEN' | 'ON_HOLD' | 'FILLED' | 'CANCELLED';
    readonly teamLeadId: UserId | null;
    readonly headcount: number;
    readonly hiresCount: number;
    readonly acceptedOffersCount: number; // routing capacity (D182)
    readonly probationDays: number;
  };
  readonly vertical: { readonly id: string; readonly autoRouting: boolean };
  readonly settings: { readonly offerValidityDays: number }; // global app_setting (D11), not per vertical
  readonly candidateVerticalId: string;
  readonly openInterview: {
    readonly id: string;
    readonly kind: 'SCREENING' | 'TL_INTERVIEW';
    readonly status: 'SCHEDULED' | 'RESCHEDULE_PENDING';
    readonly scheduledAt: Date;
    readonly durationMinutes: number;
    readonly meetUrl: string | null;
    readonly rescheduleRequestsByTl: number;
  } | null;
  readonly polygraph: {
    readonly attemptNo: number; // latest attempt
    readonly status:
      | 'UNASSIGNED'
      | 'ASSIGNED'
      | 'SCHEDULED'
      | 'NO_SHOW'
      | 'PENDING_REVIEW'
      | 'RESULT_RETURNED'
      | 'PASSED'
      | 'FAILED'
      | 'NOT_CONFIRMED'
      | 'CANCELLED';
    readonly hrOutcome: 'PASS' | 'FAIL' | null;
    readonly reviewStatus: 'PENDING' | 'CONFIRMED' | 'NOT_CONFIRMED' | null;
    readonly scheduledAt: Date | null;
    readonly hasPdf: boolean;
  } | null;
  readonly latestOffer: {
    readonly id: string;
    readonly status:
      'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'SUPERSEDED';
    readonly validUntil: Date | null;
    readonly confirmedStartDate: KyivDate | null;
    readonly probationDays: number;
  } | null;
  readonly probation: {
    readonly status: 'ACTIVE' | 'PASSED' | 'FAILED';
    readonly startDate: KyivDate;
    readonly plannedEndDate: KyivDate;
  } | null;
  readonly candidateHasEmail: boolean;
}

export interface MachineContext {
  readonly actorId: UserId | null; // null = system
  readonly permissions: ReadonlySet<PermissionCode>; // from authz.permissionsFor()
  readonly undoWindows: {
    readonly deciderMs: number;
    readonly headRecruiterDays: number;
  }; // 5 s and 7 days (D179, D181)
  readonly now: Date; // from injected Clock
  readonly today: KyivDate; // Europe/Kyiv calendar date of `now`
}

export type Effect =
  | {
      kind: 'CREATE_INTERVIEW';
      interviewKind: 'SCREENING' | 'TL_INTERVIEW';
      meetUrl: string | null;
      scheduledAt: Date;
      durationMinutes: number;
      interviewerId: UserId | null;
    }
  | {
      kind: 'UPDATE_INTERVIEW';
      status: string;
      result: 'PASS' | 'REJECT' | null;
    }
  | {
      kind: 'CREATE_POLYGRAPH_ATTEMPT';
      attemptNo: number;
      hrUserId: UserId | null;
    }
  | { kind: 'UPDATE_POLYGRAPH'; status: string }
  | { kind: 'SNAPSHOT_BONUS'; offerId: string }
  | { kind: 'VOID_BONUS_SNAPSHOT' }
  | { kind: 'START_PROBATION'; startDate: KyivDate; plannedEndDate: KyivDate }
  | {
      kind: 'CLOSE_PROBATION';
      status: 'PASSED' | 'FAILED';
      actualEndDate: KyivDate;
    }
  | { kind: 'INCREMENT_HIRES'; fillVacancy: boolean }
  | {
      kind: 'EVALUATE_BONUS_TRIGGERS';
      trigger: 'PROBATION_STARTED' | 'PROBATION_PASSED' | 'PROBATION_FAILED';
    }
  | { kind: 'SET_HANDOVER_DUE'; dueAt: Date }
  | { kind: 'COMPLETE_HANDOVER' }
  | { kind: 'REOPEN_APPLICATION'; stage: ActiveStage }
  | { kind: 'SET_TL_REMINDERS'; remindAt: Date; escalateAt: Date }
  | { kind: 'ROUTE_NEXT' }
  | { kind: 'SUGGEST_ROUTING' }
  | {
      kind: 'CLOSE_APPLICATION';
      stage: TerminalStage;
      reasonCode: string | null;
      routed: boolean;
    }
  | { kind: 'SET_OWNER'; ownerId: UserId }
  | { kind: 'SET_BONUS_SPLIT' }
  | { kind: 'MARK_STATS_DIRTY' };

export interface EventDraft {
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly pii: Readonly<Record<string, string>> | null;
  readonly sensitivity: 'GENERAL' | 'SALARY' | 'POLYGRAPH' | 'BONUS';
  readonly actorKind: 'USER' | 'SYSTEM' | 'ADMIN_FORCE';
}
export interface NotificationIntent {
  readonly type: string;
  readonly recipients:
    | 'OWNER'
    | 'TEAM_LEAD'
    | 'HEAD_HR_AND_HR'
    | 'HEAD_RECRUITER'
    | 'CANDIDATE'
    | { userId: UserId };
  readonly entityId: string;
}

export interface TransitionPlan {
  readonly from: Stage;
  readonly to: Stage;
  readonly forced: boolean;
  readonly effects: readonly Effect[];
  readonly events: readonly EventDraft[];
  readonly notifications: readonly NotificationIntent[];
}

export type PipelineErrorCode =
  | 'FORBIDDEN'
  | 'INVALID_TRANSITION'
  | 'STALE_STATE'
  | 'CANDIDATE_VERTICAL_MISMATCH'
  | 'POLYGRAPH_NOT_STARTED'
  | 'POLYGRAPH_STARTED'
  | 'POLYGRAPH_NOT_ASSIGNED'
  | 'VACANCY_HAS_NO_TEAM_LEAD'
  | 'VACANCY_NOT_OPEN'
  | 'VACANCY_ON_HOLD'
  | 'MEET_LINK_REQUIRED'
  | 'PASSED_ON_TO_NEXT_TL'
  | 'UNDO_WINDOW_EXPIRED'
  | 'TEAM_LEAD_CHANGE_BLOCKED'
  | 'TEAM_LEAD_REMOVE_BLOCKED'
  | 'TL_NOT_ACCEPTED'
  | 'INTERVIEW_NOT_HELD'
  | 'FILE_REQUIRED'
  | 'FILE_NOT_READY'
  | 'FILE_CHANGED'
  | 'POLYGRAPH_MANDATORY'
  | 'OFFER_NOT_ACCEPTED'
  | 'CANDIDATE_EMAIL_REQUIRED'
  | 'PROBATION_MIN_30_DAYS'
  | 'PROBATION_EXTENSION_FORBIDDEN'
  | 'PROBATION_IMMUTABLE'
  | 'ACTIVE_APPLICATION_IN_GROUP'
  | 'NO_OPEN_VACANCY_IN_GROUP'
  | 'VACANCY_BONUS_CHANGE_TOO_SOON'
  | 'SELF_BENEFIT_FORBIDDEN';
export type PipelineError = {
  readonly code: PipelineErrorCode;
  readonly detail?: Readonly<Record<string, string | number>>;
};

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export interface AvailableAction {
  readonly action: PipelineAction;
  readonly to: Stage | null;
  readonly enabled: boolean;
  readonly disabledReason: PipelineErrorCode | null; // e.g. PROBATION_MIN_30_DAYS tooltip
}

// server/domain/pipeline/machine.ts — pure
export declare function plan(
  state: ApplicationState,
  input: ActionInput,
  mctx: MachineContext,
): Result<TransitionPlan, PipelineError>;
export declare function availableActions(
  state: ApplicationState,
  mctx: MachineContext,
): readonly AvailableAction[];
```

```ts
// server/services/pipeline.ts — side effects, one transaction
import type { RequestContext } from '@/server/http/context';

export interface TransitionCommand {
  readonly applicationId: string;
  readonly expectedVersion: number; // the only staleness token (ADR-024)
  readonly input: ActionInput;
}
export interface TransitionResult {
  readonly application: {
    readonly id: string;
    readonly stage: Stage;
    readonly version: number;
  };
  readonly createdApplicationId: string | null; // routed (ROUTE-03) or reactivated
  readonly routingSuggestion: { readonly vacancyId: string } | null; // ROUTE-08
  readonly eventIds: readonly string[];
}
export interface PipelineService {
  /** 404 not visible · 403 no permission · 409 invalid/stale/guard · 400 validation (before call). */
  transition(
    ctx: RequestContext,
    cmd: TransitionCommand,
  ): Promise<TransitionResult>;
  availableActions(
    ctx: RequestContext,
    applicationId: string,
  ): Promise<readonly AvailableAction[]>;
  createApplication(
    ctx: RequestContext,
    input:
      | { kind: 'ADD_TO_VACANCY'; candidateId: string; vacancyId: string }
      | { kind: 'SUBMIT_TO_POSITION'; candidateId: string; positionId: string }
      | {
          kind: 'REACTIVATE';
          fromApplicationId: string;
          vacancyId: string | null;
          positionId: string | null;
        },
  ): Promise<{ readonly applicationId: string }>;
}
```
