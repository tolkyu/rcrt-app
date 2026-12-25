# Phase 3.1 — Pipeline NEW → SUBMITTED_TO_TL · User stories (S4–S14)

> Sources: ADR-024 (esp. §6, §8, §10, §11, §14, §16, §17), PRD PIPE-01/02/06..10, HIST-01..03, VIS-01..03, UI-01/05/07, VAC-08, D134, D138, D152, D177–D182, D186, D188, D189, D194, `docs/authz-matrix.md` §2.3 fn 12–13, `docs/pipeline-state-machine.md` (T04–T07, T23–T25, T29). Shared rules of `phase-2-candidates.md` (scope, errors, PII, writes, perf) apply unchanged. Infrastructure slices S1 (migration), S2 (domain), S3 (authz codes), S11 (change feed) and S15 (hardening) have no story; their effects are tested through the stories below. Labels: `docs/ux/glossary.md`; copy not yet in `messages/uk.json` is marked _(approved D196)_ and follows `docs/ux/phase-3-1-pipeline.md`. Q-216…Q-221 (marked **OQ**) were resolved by owner decision D196 (2026-12-22, recommendations approved); no open questions remain for 3.1.

## Shared rules (all stories)

- **Write order (ADR-021/024 §5.2):** no grant → 403 (Finance 404) · out of scope → 404 · no code on this row → 403 · body invalid → 400 · guard → 409 · version CAS → 409 `STALE_STATE`. Admin at aal1 → 401 `MFA_REQUIRED` (D195 copy).
- **Concurrency:** `expectedVersion` only. The loser sees 409 `STALE_STATE`, the card/board refetches and shows «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.» _(approved D196)_. Same `Idempotency-Key` + same body → 200 replay; other body → 409 `IDEMPOTENCY_KEY_REUSED`. Rate limit 30/min → «Забагато дій. Спробуйте за хвилину.» (D195).
- **Vacancy guard (D182, D194 Q8):** forward actions (T04, T05, T06) → 409 `VACANCY_ON_HOLD` / `VACANCY_NOT_OPEN` (`FILLED`, `CANCELLED`). Reject, withdraw, move back stay possible. Texts _(approved D196)_: «Вакансію призупинено. Просувати кандидатів можна після її відновлення.» / «Вакансію закрито. Просувати кандидатів не можна.»
- **Deleted/deactivated:** soft-deleted application, candidate or vacancy → 404. Deactivated owner: card shows «неактивний»; only Head Recruiter/Admin may act (owner no longer logs in).
- **Time:** stored UTC, shown Europe/Kyiv (`dd.MM.yyyy`, `HH:mm`). Kyiv = UTC+2 in winter (all examples).
- **Events:** one stage change = one `application.stage_changed` (flags in payload, ADR-024 §7). Phase 3.1 writes events with addressees but delivers nothing (D177).
- **Statistics:** 3.1 writes events/counters only; deltas arrive in Phase 4. Vacancy stage counters change in the same transaction; a mismatch rolls back (`STAGE_COUNT_DRIFT`).

### Role table (who may do what, 3.1)

| Action                            | Admin         | Head Recruiter (vertical) | Recruiter owner        | Recruiter sourcer only | Team Lead (own app) | Head HR / HR                    | Finance |
| --------------------------------- | ------------- | ------------------------- | ---------------------- | ---------------------- | ------------------- | ------------------------------- | ------- |
| Start screening, Submit to TL     | yes           | yes                       | yes                    | 403                    | 403                 | 403                             | 404     |
| Accept / Decline (own code)       | yes           | no (403)                  | no (403)               | 403                    | yes                 | 403                             | 404     |
| Accept / Decline «on behalf»      | yes           | yes                       | yes                    | 403                    | no                  | 403                             | 404     |
| Reject / Withdraw NEW…SUBMITTED   | yes           | yes                       | yes                    | 403                    | 403                 | 403                             | 404     |
| Move back SUBMITTED → IN_WORK     | yes           | yes                       | 403                    | 403                    | 403                 | 403                             | 404     |
| Undo 5 s (closer)                 | closer        | closer                    | closer (on behalf)     | 403                    | closer              | 403                             | 404     |
| Undo 7 days (`reject.undo`)       | yes           | yes                       | 403                    | 403                    | 403                 | 403                             | 404     |
| Read screening notes + TL summary | yes           | yes                       | yes                    | yes (read)             | yes                 | yes, only from POLYGRAPH (D194) | 404     |
| Board / tasks                     | all verticals | own vertical              | own (owner or sourcer) | read                   | submitted to him    | no tasks in 3.1                 | 404     |

Head Recruiter or Recruiter of another vertical, Team Lead of another vacancy, Team Lead at an application with `max_stage_reached < 3` → 404.

### Worked date examples (all tests use a fixed clock)

| Rule                                  | Example                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5-second window (D179)                | Team Lead declines Mon 11.01.2027 10:00:00.000 Kyiv → `handover_due_at` 10:00:05.000. Closer may undo until 10:00:07.000 (grace 2 s); at 10:00:07.001 → 409 `UNDO_WINDOW_EXPIRED`. Head Recruiter at 10:00:08 → allowed (7-day path)                                                    |
| 7 Kyiv days (D194 Q1)                 | Rejected Mon 11.01.2027 23:50 → Head Recruiter may undo until Mon 18.01.2027 23:59:59.999 Kyiv (21:59:59 UTC). At Tue 19.01.2027 00:00:00 → 409 `UNDO_WINDOW_EXPIRED`. Reject at 00:10 on 11.01 gives the same last day                                                                 |
| 2 / 4 working days (PIPE-09)          | Submitted Fri 18.12.2026 → `tl_remind_on` Tue 22.12.2026, `tl_escalate_on` Thu 24.12.2026. Submitted Sat 19.12 or 23:30 UTC Fri 18.12 (= 01:30 Kyiv Sat) → same dates. Submitted Thu 24.12.2026 → remind Mon 28.12, escalate Wed 30.12 (Mon–Fri, no holiday calendar: Fri 25.12 counts) |
| 3 days «Зафіксовано за вас» (D194 Q6) | Recorded Mon 21.12.2026 → in the Team Lead's tasks until the end of Thu 24.12.2026 Kyiv (D196, Q-219)                                                                                                                                                                                   |

---

## S4 — Start screening and submit to the Team Lead

### STORY-PIPE-01-1: Start screening («Взяти в роботу»)

As a **Recruiter in Гемблінг** (owner), I want to start screening with a call date and time, so that the candidate moves from «Новий» to «В роботі» and the call is recorded.

**Acceptance criteria**

- Given `recruiter1.gambling@demo` owns an application at `NEW`, When he sets «Скринінг-дзвінок» to a future date/time (Meet link optional) and confirms, Then the stage is `IN_WORK`, a `SCREENING` interview is `SCHEDULED`, `version` +1, counters NEW −1 / IN_WORK +1, the card shows «В роботі».
- Given `scheduledAt` is empty → 400 «Вкажіть дату й час скринінгу» under the date field, nothing saved. A time in the past is **allowed** (the call may already be done); the default is the next full hour (D196).
- Given a Meet link that is not `https://meet.google.com/xxx-xxxx-xxx`, Then 400 on the link field: «Вставте посилання у форматі https://meet.google.com/abc-defg-hij». Field hint: «Можна додати пізніше, але без нього не вийде передати тімліду.»
- Given the vacancy is `ON_HOLD`/`FILLED`/`CANCELLED`, Then 409 (guard texts above); the button is hidden by `actions[]` when the state is already known.
- Given two users press the button at once, Then one wins, the other gets 409 `STALE_STATE`.
- (negative) `taras.tl@demo` → 403; `hr@demo` → 403; `finance@demo` → 404; a Recruiter who is only sourcer → 403; Head Recruiter of Крипто → 404; the application is at `IN_WORK` already → 409 `INVALID_TRANSITION`.

**Data / validation:** `expectedVersion`, `scheduledAt`, `meetUrl?`; duration default 45 min. **Events:** `interview.scheduled {kind:'SCREENING'}`, `application.stage_changed {via:'START_SCREENING'}`. **Notifications:** none (candidate invitation is 3.2). **Statistics:** none in 3.1.
**Edges:** Kyiv midnight (23:30 UTC 19.11 = 01:30 20.11) shows the Kyiv date; a closed or deleted vacancy; owner deactivated.

### STORY-PIPE-01-2: Submit to the Team Lead («Передати тімліду»)

As a **Recruiter** (owner), I want to hand the screened candidate to the Team Lead with notes and a summary, so that the Team Lead can decide.

**Acceptance criteria**

- Given an application at `IN_WORK` on a vacancy that has a Team Lead, When I enter the Meet link (or it is already stored), «Нотатки скринінгу» and «Короткий підсумок для тімліда» and confirm, Then the stage is `SUBMITTED_TO_TL`, `tl_decision = PENDING`, `team_lead_id` = the vacancy's Team Lead, the screening interview is `COMPLETED` and keeps the link, `tl_remind_on`/`tl_escalate_on` are set per the examples above, counters moved.
- Given no Meet link anywhere, Then 409 `MEET_LINK_REQUIRED`: «Додайте посилання Google Meet, щоб передати тімліду.» _(approved D196)_; the dialog shows the field with the error.
- Given notes or summary empty → 400 («Додайте нотатки зі скринінгу» / «Додайте підсумок для тімліда»). Both are required: notes max 2000, summary max 500 characters (D196). Given the vacancy lost its Team Lead meanwhile → 409 `VACANCY_HAS_NO_TEAM_LEAD`.
- Given the candidate was merged or the application moved to another vacancy between read and lock → 409 `STALE_STATE`.
- Given the card has no Meet link, Then «Передайте тімліду» in tasks shows a chip «Немає посилання Meet» _(approved D196)_ (S12).
- (negative) same denied roles as STORY-PIPE-01-1; Team Lead 403.

**Data:** `expectedVersion`, `meetUrl?`, `screeningNotes`, `tlSummary` (free text → `entity_event_pii`, never in logs). **Events:** `interview.completed {kind:'SCREENING'}` (notes/summary only in pii), `stage_changed {via:'SUBMIT_TO_TL'}`. **Notifications:** event `tl.candidate_submitted` with addressee = Team Lead (not delivered, D177). **Statistics:** `submitted_at` stored for Phase 4.
**Edges:** concurrent submit + reject → loser 409; the example dates for Fri/Sat/Thu above are a test table; vacancy `ON_HOLD` blocks.

---

## S5 — Team Lead decision, undo, hand-over

### STORY-PIPE-07-1: Accept or decline as the Team Lead, or «on behalf»

As a **Team Lead (`vasyl.tl@demo`)**, I want to accept or decline a submitted candidate, so that the candidate proceeds or the application is closed. As a **Recruiter or Head Recruiter**, I want to record the Team Lead's answer «від імені тімліда» (PIPE-08), so that the pipeline does not wait.

**Acceptance criteria**

- Given `tl_decision = PENDING`, When Vasyl presses «Прийняти», Then `tl_decision = ACCEPTED`, `tl_decided_by` = Vasyl, `onBehalf = false`, `tl_escalate_on` cleared, the stage stays `SUBMITTED_TO_TL` and the card shows «Прийнято тімлідом»; `tl_accepted` event.
- Given Vasyl presses «Відхилити» and chooses a reason (default «Профіль не підійшов тімліду»; also «Невідповідність зарплатних очікувань», «Інше» with mandatory comment), Then the application is `REJECTED` at once, `closed_from_stage`, `tl_rejected_at`, `handover_due_at = now + 5 s` are set, counters moved, the toast «Кандидата відхилено» + «Скасувати» runs 5 s and the same «Скасувати» shows on the card (D196, _approved_).
- Given `recruiter1.gambling@demo` (owner) or the Head Recruiter records the same, Then `onBehalf = true` (derived: `tl_decided_by ≠ team_lead_id`), the timeline shows «від імені тімліда» _(approved D196)_, and the Team Lead gets «Зафіксовано за вас» in tasks until the end of Kyiv day 3. The dialog opens with the banner «Ви фіксуєте рішення за тімліда {name}. В історії буде позначка «від імені тімліда».» The audit label for `application.tl_accepted` is «Рішення тімліда: прийнято».
- Given a reason that is not offered to the Team Lead (`offered_to_team_lead = false`) → 400. `GET /rejection-reasons?audience=TEAM_LEAD` returns only the three.
- Given the vacancy is `ON_HOLD`: accept → 409 `VACANCY_ON_HOLD`; decline stays possible (D182; see contradiction C3).
- Given `tl_decision` is not `PENDING` (already accepted/declined) → 409 `INVALID_TRANSITION`.
- (negative) Team Lead of another vacancy → 404; Team Lead at `IN_WORK` (never submitted) → 404; Recruiter sourcer-only → 403; Head HR/HR → 403; Finance → 404; Head Recruiter of another vertical → 404; Team Lead uses `on_behalf` path → impossible (code not granted).

**Data:** `expectedVersion`; decline: `reasonCode`, `comment?` (required for «Інше»). Comment goes to `entity_event_pii`; not shown in any timeline (Phase 2 rule). The previous Team Lead's reason never reaches the next Team Lead (D188).
**Events:** `application.tl_accepted {onBehalf}`; `stage_changed {via:'TL_DECLINE', onBehalf, reasonCode}`. **Notifications (events only):** owner informed of the decision (if not actor); on behalf → Team Lead.
**Edges:** both Vasyl and the recruiter press at once → one wins, the other 409; Team Lead deactivated meanwhile → on-behalf path remains; decline when ROUTE-06 slot — slot is freed at once.

### STORY-PIPE-07-2: Undo a rejection («Скасувати відмову») and hand-over finalize

As the **person who declined** (5 seconds) or as a **Head Recruiter / Admin** (7 days), I want to undo a mistaken rejection, so that the candidate returns to the stage he was in.

**Acceptance criteria**

- Given a Team Lead decline at 10:00:00, When the same user presses «Скасувати» at 10:00:04, Then the application is back at `SUBMITTED_TO_TL`, `tl_decision = PENDING`, `closed_*`, `tl_rejected_at`, `handover_*` cleared, counters moved back, `stage_changed {via:'UNDO_REJECT', window:'5S'}`.
- Given 10:00:07.001 → 409 `UNDO_WINDOW_EXPIRED` «Час для скасування минув.» _(approved D196)_; the toast is gone after 5 s. A recruiter's own reject has no 5-second undo (D196).
- Given Head Recruiter (own vertical) or Admin on day 3, finalizer already ran (`handover_at` set) and `routed = false` (always in 3.1), When «Скасувати відмову» + optional comment, Then undo succeeds, `application.handover_revoked` is written (same addressees as `handed_over`, except the person who undoes), window `7D`.
- Given the 7-day examples above (11.01 → 18.01.2027 23:59:59 ok; 19.01 00:00 → 409).
- Given `routed = true` (3.3) → 409 `PASSED_ON_TO_NEXT_TL`: «Кандидата вже передано наступному тімліду. Скасувати відмову не можна.» _(approved D196)_. Given another active application of the candidate in the same routing group → 409 `ACTIVE_APPLICATION_IN_GROUP`: «Кандидат уже має активну кандидатуру на цю посаду. Скасувати відмову не можна.» _(approved D196)_.
- Given the vacancy is `ON_HOLD` or `FILLED` → undo allowed; `CANCELLED` or deleted → 409 `VACANCY_NOT_OPEN` (D196, Q-217). Given the vacancy's Team Lead changed since the decline → the application goes to the current Team Lead; no Team Lead → 409 `VACANCY_HAS_NO_TEAM_LEAD` (D196, Q-218).
- Given an undo of a rejection from `IN_WORK`/`SUBMITTED_TO_TL` → the cancelled screening interview is `SCHEDULED` again with its Meet link; `tl_remind_on`/`tl_escalate_on` are recomputed +2 / +4 working days from the Kyiv day of the undo (D196, Q-216, Q-221). Example: undo Mon 21.12.2026 → remind Wed 23.12.2026, escalate Fri 25.12.2026.
- Given undo applies to every `REJECTED` not passed on (recruiter, TL, HR reasons; D194 Q2); `WITHDRAWN` and system reasons → 409 `UNDO_NOT_AVAILABLE` and no button.
- Given a repeated decline after undo → new 5-second window, new `handed_over` event.
- Given finalize (client after the toast, or cron every 5 min): `handover_at` set once, `application.handed_over` (SYSTEM actor); a second call is a 200 no-op; finalize vs undo race: finalize first → undo ok with `handover_revoked`; undo first → finalize no-op.
- (negative) Team Lead on the 7-day path → 403; Recruiter (not closer) → 403; another user than the closer on the 5-second path (not Head Recruiter/Admin) → 403; Team Lead of another vacancy → 404; Finance 404; HR 403; handover endpoint on an invisible application → 404.

**Data:** `expectedVersion`, `comment?`. **Events:** as above; cron `handover-finalize` writes `job_run` per 5-minute slot, re-run safe, batches of 500. **Notifications (events):** `tl.decision` to the owner is raised at hand-over, not at the click; revoked by undo.
**Edges:** the 5-second window is shown by the UI; the server grace is 2 s; deactivated closer → 7-day path only; vacancy status after the close, screening interview, reminder dates and old Team Lead after undo: decided in D196 (Q-216, Q-217, Q-218, Q-221), see the criteria above.

---

## S6 — Reject, withdraw, move back

### STORY-PIPE-02-1: Reject or withdraw at `NEW` … `SUBMITTED_TO_TL`

As a **Recruiter (owner) or Head Recruiter**, I want to reject a candidate with a reason, or record that he withdrew, at any pre-interview stage, so that the application leaves the pipeline without blocking the routing slot.

**Acceptance criteria**

- Given an application at `NEW`, `IN_WORK` or `SUBMITTED_TO_TL`, When I choose «Відхилити з причиною» (reason from the recruiting list; «Інше» needs a comment) or «Самовідвід» (comment), Then the stage is `REJECTED`/`WITHDRAWN`, `closed_from_stage` is stored, counters move, the application goes to the Rejected archive source data, no routing runs (ROUTE-03 covers Team Lead decisions only).
- Given the application is `SUBMITTED_TO_TL` with `PENDING`, Then `tl_remind_on`/`tl_escalate_on` stop producing tasks and the Team Lead no longer sees a decision item.
- Given an open screening interview → it becomes `CANCELLED`; «Скасувати відмову» restores it (D196, Q-216). At `SUBMITTED_TO_TL` the dialog adds «Рішення тімліда й нагадування буде скасовано.»
- Given the vacancy is `ON_HOLD`/`FILLED`/`CANCELLED` → still allowed.
- Given Head Recruiter at any stage; Recruiter only own (owner).
- (negative) Team Lead → 403; HR/Head HR → 403 (their reject codes start at POLYGRAPH); Recruiter sourcer-only → 403; Recruiter of another vertical → 404; already `REJECTED` → 409 `INVALID_TRANSITION`; reason not in the recruiting list → 400.

**Events:** `stage_changed {from,to,reasonCode}` (comment in pii; not on the timeline). **Notifications (events):** `application.rejected` → owner if not actor; `withdrawn` → Team Lead when ≥ `SUBMITTED_TO_TL`.
**Edges:** rejected and deleted are never mixed (PRD §12): a soft-deleted candidate's applications are not in the rejected list; reject and TL accept at once → loser 409.

### STORY-PIPE-06-1: Move back («Повернути на попередній етап»)

As a **Head Recruiter or Admin**, I want to move a candidate from «У тімліда» back to «В роботі» with a comment, so that the screening can be corrected.

**Acceptance criteria**

- Given an application at `SUBMITTED_TO_TL` (pending or accepted), When I confirm with a comment, Then the stage is `IN_WORK`; `tl_decision`, `tl_decided_at/by`, `tl_remind_on`, `tl_escalate_on` are null; `submitted_at` is kept; the screening interview is `SCHEDULED` again with its Meet link; `max_stage_reached` is recomputed (below 3), so the Team Lead stops seeing the application; the Team Lead's task disappears; counters moved.
- Given a new «Передати тімліду» later → new `PENDING` decision and new reminder dates from the new submit day (a former «Прийнято тімлідом» is not kept).
- Given the comment is empty → 400. Given the vacancy is `ON_HOLD` → allowed.
- Given `IN_WORK` → `NEW` → no button, API 409 `INVALID_TRANSITION` (D194 Q7).
- (negative) Recruiter owner → 403; Team Lead → 403; HR → 403; Head Recruiter of another vertical → 404.

**Events:** `stage_changed {via:'MOVE_BACK'}`; comment in pii. **Edges:** the Team Lead has the card open → next call 404; concurrent accept + move back → one wins.

---

## S7 — Card read side (screening data, history)

### STORY-HIST-01-1: Application state, actions and screening notes on the card

As a **user who may open the application**, I want to see the stage, sub-state, my available actions, the screening notes and the history, so that I know what is next and what was said.

**Acceptance criteria**

- Given an application, Then `GET /applications/{id}` and the card return `version`, sub-state («Прийнято тімлідом» or pending), `actions[]` for **my** role and state (same source as API guards), `onBehalf`, and `screening` only for the roles in the table below.
- Given the history, Then rows show stage changes with actor and date, «від імені тімліда», interview scheduled/completed, hand-over; reject/decline comments and notes are **not** in the timeline.
- Given the application after a decline, Then the Team Lead of that application sees his reason code; the next Team Lead (3.3) never sees it (D188).

| Role                         | Stage rows, reason code          | Screening notes + TL summary                                 |
| ---------------------------- | -------------------------------- | ------------------------------------------------------------ |
| Admin, Head Recruiter        | yes                              | yes                                                          |
| Recruiter owner or sourcer   | yes                              | yes                                                          |
| Team Lead of the application | yes                              | yes (D178)                                                   |
| Head HR / HR                 | only apps that reached POLYGRAPH | only apps that reached POLYGRAPH (D194, owner chose «читає») |
| Finance                      | 404                              | 404                                                          |

- (negative) HR opening an application that has not reached POLYGRAPH → 404 (no notes, no row); Team Lead gets no phone/email in any DTO (D20); an event type outside the allowlist is never rendered.

**Perf:** card < 100 ms, one extra indexed lookup for screening data; route JS ≤ 185000 B (D193). **Edges:** purged candidate → notes gone, stub remains; notes must not reach logs.

---

## S8 — Card actions UI

### STORY-UI-05-1: Action bar and dialogs on the candidate card

As a **Recruiter, Head Recruiter or Team Lead**, I want only the actions I may use as buttons and dialogs, so that I cannot press something the server will refuse.

**Acceptance criteria**

- Given each role and state, Then the bar shows exactly `actions[]`: Recruiter owner at `NEW` → «Взяти в роботу»; at `IN_WORK` → «Передати тімліду»; Team Lead at pending → «Прийняти», «Відхилити»; Head Recruiter also → «Повернути на попередній етап», «Відхилити з причиною»; HR → none.
- Given a dialog, Then it is lazy-loaded, validates inline (date in the future, Meet pattern, notes/summary required, comment for «Інше»), shows the server error under the field or as a form message, and keeps the typed text after a 409/network error («Немає зʼєднання. Спробуйте ще раз.»).
- Given «Відхилити» by the Team Lead, Then a 5-second toast with «Скасувати» appears, countdown visible, the toast survives navigation inside the app; after it ends the client calls the hand-over endpoint; closing the tab does not lose the decision (cron backstop).
- Given a 409 `STALE_STATE`, Then the card refetches and the bar updates; no double submit (button disabled while pending).
- Given mobile 390×844 → Team Lead decision flow reachable with one hand; every dialog usable by keyboard (focus trap, Esc).
- (negative) A role without the code never sees the button and the API still refuses (403); Finance has no card.

**Screenshots:** every role × state × light/dark × desktop/mobile. **Perf:** action bar server-rendered, dialogs lazy.

---

## S9 — Board read model

### STORY-UI-01-2: Board data («Кандидати» as columns)

As a **recruiting participant**, I want one query that returns the columns of my vertical with cards and counts, so that the board is fast and never leaks.

**Acceptance criteria**

- Given `verticalId` (required), Then the first 20 cards per stage `NEW…PROBATION` and a count (capped 1000 → «1000+») are returned in one statement; card = name/initials, vacancy ref, owner, `stageEnteredAt`, sub-state, `isOwner`, `actions[]`, no contacts.
- Given filters vacancy and «Мої» (own: owner or sourcer for a Recruiter), Then rows and counts are the intersection with my scope; no position filter (D194).
- Given `GET /applications/board/{stage}` with a cursor `(stageEnteredAt, id)`, Then no duplicate and no gap on equal timestamps; a tampered or foreign cursor → 400/empty, never other rows.
- Given Team Lead → only applications with `max_stage_reached ≥ 3` on his vacancies; HR → only from POLYGRAPH; Recruiter → own.
- Given Admin or a user with roles in two verticals, Then the vertical is chosen explicitly; other verticals' rows and counts never appear (VIS-02).
- (negative) Finance → 404; Head Recruiter Крипто asking for Гемблінг → empty/404, no counts; sourcer-only Recruiter cannot write (drop targets absent).

**Perf:** P95 < 150 ms server, statement < 40 ms on the 50k seed, no seq scan on `application`; EXPLAIN gate. **Edges:** column with thousands of rows; stages not built yet (`TL_INTERVIEW`…`PROBATION`) are read-only.

---

## S10 — Board UI

### STORY-UI-07-1: Work on the board

As a **Recruiter or Head Recruiter**, I want to see my candidates in columns and move them by dropping, so that stage changes are quick.

**Acceptance criteria**

- Given `/candidates/board`, Then a vertical switcher (D194), filters vacancy and «Мої», column headers with counts, «Показати ще» per column; the table/board switch is two server links.
- Given I drop a card on the next column, Then the same dialog as the card button opens (call time for `NEW → IN_WORK`; Meet link, notes, summary for `IN_WORK → SUBMITTED_TO_TL`); cancel returns the card; on success the card moves optimistically.
- Given a drop that the server refuses (409 any code, 403) → the card snaps back, the board refetches, an error toast explains the reason.
- Given a drop on a forbidden target (skip a stage, backwards for a Recruiter, a not-built column) → no drop target, no request.
- Given keyboard or touch → «Перемістити до…» menu does the same; dnd code loads on first pointer/focus intent, not initially.
- Given mobile → one column at a time with stage tabs.
- (negative) Team Lead sees no drag handles for `IN_WORK`/`NEW`; HR read-only; sourcer-only Recruiter has no drop targets on others' cards.

**Perf:** board route ≤ 180000 B initial JS; INP budget. **Edges:** card changed by another user while dragging → 409 and snap-back; two tabs (S11) update by realtime or focus refetch.

---

## S12 — «Мої задачі»

### STORY-UI-01-3: My tasks (derived)

As a **Team Lead, Recruiter, Head Recruiter or Admin**, I want a list of what waits for me, so that nothing stays unanswered.

**Acceptance criteria**

| Role                       | Item                                                         | Appears when                                              |
| -------------------------- | ------------------------------------------------------------ | --------------------------------------------------------- |
| Team Lead                  | «Рішення по кандидату» (overdue when `tl_remind_on ≤ today`) | own application `SUBMITTED_TO_TL`, `PENDING`              |
| Team Lead                  | «Зафіксовано за вас»                                         | decision recorded on behalf, for 3 days (D194 Q6)         |
| Recruiter / Head Recruiter | «Почніть скринінг»                                           | own `NEW`                                                 |
| Recruiter / Head Recruiter | «Передайте тімліду» (chip without Meet link)                 | own `IN_WORK`                                             |
| Head Recruiter / Admin     | «Тімлід не відповів»                                         | `tl_escalate_on ≤ today`, still `PENDING`, vertical scope |

- Given the vacancy is not `OPEN`, Then «Почніть скринінг» and «Передайте тімліду» are not listed; they return when it is `OPEN` again (D222, taken by recommendation; not built yet).
- Given submit Fri 18.12.2026: Mon 21.12 no task flag; Tue 22.12 Vasyl's item is overdue; Wed 23.12 not yet for the Head Recruiter; Thu 24.12 «Тімлід не відповів» appears.
- Given the decision, move back, reject or withdraw → the item disappears on the next load; on-behalf item for Mon 21.12 is visible until the end of Thu 24.12 Kyiv (end of Kyiv day 3), then gone (D196, Q-219).
- Given up to 50 items per arm, total badge capped at «99+».
- Given a Recruiter → no item for applications he only sourced; Team Lead of another vacancy → none of its items; HR/Finance → empty or 404.
- (negative) A task never carries contacts, notes or a foreign vertical row; counts follow VIS-02. Delivery of reminders (bell/email) is Phase 5 (D177): the story only tests the list.

**Perf:** one statement using IDX-01/02/03, EXPLAIN. **Team Lead change (D189):** when the vacancy's Team Lead is changed, no pending decision task can exist (the change is blocked while any application is at `SUBMITTED_TO_TL` or later, see S13). «Зафіксовано за вас» of a closed application stays with the Team Lead of record (`team_lead_id`, frozen at submit).

---

## S13 — Vacancy side: Team Lead and position

### STORY-VAC-08-1: Change or remove the Team Lead of a vacancy; position guard

As a **Head Recruiter (own vertical) or Admin**, I want to change the Team Lead of a vacancy only when it is safe, so that no candidate is stranded.

**Acceptance criteria**

- Given a vacancy whose applications are only at `NEW`/`IN_WORK`, When I change the Team Lead, Then it is saved, those applications move with the vacancy (new `team_lead_id` at their next submit), a history entry is written.
- Given any application at `SUBMITTED_TO_TL` or later (active) → 409 `TEAM_LEAD_CHANGE_BLOCKED`: «Не можна змінити тімліда: {count} кандидатур(и) передано тімліду або далі. Спершу завершіть їх чи відмовте.» _(approved D196; plural forms per UX spec §5)_.
- Given I remove the Team Lead while any active application exists → 409 `TEAM_LEAD_REMOVE_BLOCKED`; with none → allowed. A recruiter submitting while the vacancy has no Team Lead → 409 `VACANCY_HAS_NO_TEAM_LEAD`.
- Given D134: position of a published vacancy can change only while the vacancy has no active applications; otherwise 409 (code as in Phase 2 guard) and Team Lead/Recruiter 403.
- Given a transition and the change run at once → lock order users → vacancy → applications by id; one wins, no deadlock; after the change the loser sees 409 `STALE_STATE`.
- (negative) Team Lead, Recruiter, HR, Head Recruiter of another vertical → 403/404; Admin without MFA → 401.
- Ended applications and undo after a change (D196, Q-218): only active stages 3–7 block the change; an undone rejection goes to the vacancy's current Team Lead, so the new Team Lead gets the «Рішення по кандидату» task.

**Events:** vacancy history entry old → new Team Lead. **Notifications (events):** new Team Lead informed. **Edges:** old Team Lead deactivated; the new Team Lead is not in the vertical → 400 as in the Phase 2 set rule.

---

## S14 — «На іншу вакансію»

### STORY-ARCH-03-2: Move applications to another vacancy when deleting a vacancy

As a **Head Recruiter or Admin deleting a vacancy**, I want to move its early applications to another open vacancy, so that candidates are not lost.

**Acceptance criteria**

- Given a vacancy with applications at `NEW`/`IN_WORK`, When I choose «На іншу вакансію» and pick an `OPEN` vacancy of the **same position and vertical**, Then the applications move, stage and history are kept, counters of both vacancies change, the history shows old → new vacancy number (event `application.vacancy_changed`, ADR-024 §19.1; copy and limits D199), the vacancy is deleted, all in one transaction.
- Given one choice for all and «Налаштувати окремо» per application (D152); «У кадровий резерв» (reason «Вакансію видалено») and «Відхилити з причиною» stay available.
- Given any application at `SUBMITTED_TO_TL` or later → 409 and the delete is blocked (Phase 2 rule kept).
- Given the target became non-`OPEN` or another position → 409 `VACANCY_NOT_OPEN` / validation error and nothing moved.
- Given a candidate has an active application in the target's routing group → impossible by the group rule (the moving application is that one); otherwise 409 `ACTIVE_APPLICATION_IN_GROUP`.
- Given the owner is a Recruiter who deletes his own recruiter-initiated vacancy: only his readable applications are shown; others' `NEW` applications go to the pool automatically (D152 #4), no hidden count.
- (negative) Recruiter not owner → 403; Team Lead → 403; Head Recruiter of another vertical → 404.
- `IN_WORK` applications get the same three options as `NEW`; only `SUBMITTED_TO_TL` and later block the delete (D196, Q-220).

**Perf/locks:** vacancy `FOR UPDATE` before applications by id (ADR-024 §5.2). **Edges:** two moves at once to a full vacancy; deleted target.

---

## Contradictions found (documents vs documents)

| #   | Documents                                                                                                                                       | Conflict                                                                                                                                                                                  | Story default                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| C1  | `pipeline-state-machine.md` T29 («the person who closed it with the `tl_decision`/**`reject`** grant») vs PRD PIPE-07, authz fn 12, ADR-024 §6  | T29 implies the 5-second path for recruiter rejects. PRD/authz/ADR: the 5-second window exists only after a Team Lead decline (`handover_due_at` set only then; `tl_decision` codes only) | PRD wins: recruiter rejects have only the 7-day path (Head Recruiter/Admin). Fix T29 wording |
| C2  | ADR-024 §5.1 («undo stays possible» at any vacancy status) vs T29 guard («vacancy not CANCELLED/deleted») vs D194 Q8 (silent on undo)           | Different rule for `CANCELLED`, error code missing                                                                                                                                        | Resolved D196 (Q-217): `ON_HOLD`/`FILLED` allowed, `CANCELLED`/deleted refused               |
| C3  | State machine T07 guard («vacancy `OPEN`») vs T07 not in the forward list (line 56) vs ADR §5.1 (forward = T04–T06) vs D182                     | Can the Team Lead decline on a vacancy `ON_HOLD`?                                                                                                                                         | ADR + D182: decline allowed (close, not advance); accept blocked. Fix T07 guard              |
| C4  | ADR-024 §4.1 («clear `tl_remind_on`, `tl_escalate_on` on decision») vs T06 (clears only `tl_escalate_on`)                                       | Task reads `tl_decision = PENDING`, so no user-visible difference                                                                                                                         | Follow ADR; align T06                                                                        |
| C5  | ADR-024 §8 table («Team Lead accepts at `IN_WORK` → 404, floor `max_stage ≥ 3`») vs state machine §4 (move back recomputes `max_stage_reached`) | Consistent only because move back lowers the floor; a never-submitted application is also 404                                                                                             | Both give 404; keep, tested in STORY-PIPE-06-1                                               |
| C6  | D152 («an application past `NEW` blocks the delete») vs D194 Q10 (move `NEW`/`IN_WORK`)                                                         | `IN_WORK` is no longer blocked, but the other two options for `IN_WORK` are not stated                                                                                                    | Resolved D196 (Q-220): same three options for `NEW` and `IN_WORK`                            |
| C7  | PRD PIPE-07 «5-second Скасувати» vs ADR §5.1 server grace 2 s                                                                                   | UI shows 5 s, server accepts 7 s                                                                                                                                                          | Documented in the examples; not a product change                                             |

## Traceability

| PRD                       | Stories                                    | Tests          |
| ------------------------- | ------------------------------------------ | -------------- |
| PIPE-01                   | PIPE-01-1, PIPE-01-2, UI-05-1              | _filled by QA_ |
| PIPE-02, PIPE-06          | PIPE-02-1, PIPE-06-1                       | _filled by QA_ |
| PIPE-07, PIPE-08          | PIPE-07-1, PIPE-07-2                       | _filled by QA_ |
| PIPE-09                   | PIPE-01-2, UI-01-3                         | _filled by QA_ |
| PIPE-10                   | shared vacancy guard, STORY-PIPE-01-1/02-1 | _filled by QA_ |
| HIST-01..03, VIS-01..03   | HIST-01-1, UI-01-2                         | _filled by QA_ |
| UI-01, UI-05, UI-07, D138 | UI-01-2, UI-01-3, UI-05-1, UI-07-1         | _filled by QA_ |
| VAC-08, D134, D189        | VAC-08-1                                   | _filled by QA_ |
| D152                      | ARCH-03-2                                  | _filled by QA_ |

## Status

- **Ready for design:** S4–S10, S12–S14 (all questions resolved by D196, 2026-12-22).
- **Blocked by questions:** none. Still to do outside this file: the architect aligns `pipeline-state-machine.md` T29/T07/T06 (C1, C3, C4).
