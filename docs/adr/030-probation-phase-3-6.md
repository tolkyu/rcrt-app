# ADR-030: Phase 3.6 — Probation («Випробування»)

Status: **Accepted** (2026-12-28). Decisions D282 – D289 (PRD §14) answer Q-264 – Q-270 and approve the texts of [stories §5](../stories/phase-3-6.md). Patterns: ADR-029 (write shell, locks, events), ADR-003, ADR-004.

## 1. Context: code on `main`

| Fact                                                                                                                  | Effect                                                 |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| No `probation` table; progress comes from `application.stage_entered_at` and `vacancy.probation_days`                 | New table; four readers change (C1)                    |
| `writeApplicationRecord` gives locks, CAS on `application.version`, keyed idempotency, counters, events, change feed  | All probation writes use it                            |
| The shell locks the vacancy `FOR SHARE`                                                                               | Too weak for «last place»; §5.2                        |
| Counters and routing already count `PROBATION` + `PROBATION_PASSED` (+ accepted offers)                               | D285 needs no routing change                           |
| `UNDO_REJECT` refuses every reason with `offered_in_form = false`                                                     | «Не вийшов на роботу» needs a different rule (§2.4)    |
| `userHasOpenVacancyWork` sees only `OPEN`/`ON_HOLD`; `vacancy.team_lead.set` refuses `FILLED` and `PROBATION` changes | D286 changes both (§6)                                 |
| `probation.*` and `application.move.probation` are granted and unused                                                 | Three Admin codes are added                            |
| Only seed data can be at `PROBATION` today (no action reaches it)                                                     | Backfill is small; the seed must create records itself |

## 2. Data

### 2.1 `probation` (RLS on; no `DELETE` grant; column `UPDATE` grants)

| Column                     | Type                     | Rule                                                              |
| -------------------------- | ------------------------ | ----------------------------------------------------------------- |
| `id`                       | uuid PK                  |                                                                   |
| `application_id`           | uuid NN, UQ, FK restrict | one probation per application                                     |
| `offer_id`                 | uuid null, FK            | the accepted version; null only for backfilled rows without offer |
| `start_date`               | date NN                  | Kyiv; only an Admin correction moves it, only earlier             |
| `probation_days`           | smallint NN              | 30..90; never changes                                             |
| `planned_end_date`         | date NN                  | `start_date + probation_days - 1`                                 |
| `status`                   | text NN                  | `ACTIVE`, `PASSED`, `FAILED`                                      |
| `actual_end_date`          | date null                | set on pass or fail                                               |
| `passed_by_override`       | boolean NN default false | `true` only with `PASSED`                                         |
| `fail_reason_code`         | text null, FK reason     | set only with `FAILED`                                            |
| `closed_at`, `closed_by`   | timestamptz, uuid        | click instant and actor                                           |
| `created_at`, `created_by` | timestamptz, uuid NN     | first day confirmed by                                            |
| `updated_at`               | timestamptz NN           |                                                                   |

| Check                                                                              | Purpose                                    |
| ---------------------------------------------------------------------------------- | ------------------------------------------ |
| `probation_days BETWEEN 30 AND 90`                                                 | D78                                        |
| `planned_end_date = start_date + probation_days - 1`                               | one limit (≤ start + 89), replaces `+ 90`  |
| `(status='ACTIVE') = (actual_end_date IS NULL)`, same for `closed_at`, `closed_by` | state shape                                |
| `actual_end_date BETWEEN start_date AND planned_end_date`                          | a pass or fail is never recorded after end |
| `(status='FAILED') = (fail_reason_code IS NOT NULL)`                               |                                            |
| `NOT passed_by_override OR status='PASSED'`                                        |                                            |

- **No comment column.** Every comment (pass, fail, correction, undo, no-show) is `entity_event_pii.comment` of its event (HIST-03). Purge needs no new step, and the guard needs no exception.
- No version column: `application.version` is the staleness token (ADR-029 decision 2).
- «Early» is derived: `status='PASSED' AND actual_end_date < planned_end_date`.

### 2.2 Guard (PROB-05, D282, D283)

```sql
CREATE FUNCTION app.probation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROBATION_IMMUTABLE';
  END IF;
  IF NEW.start_date > OLD.start_date
     OR NEW.planned_end_date > OLD.planned_end_date
     OR NEW.probation_days <> OLD.probation_days THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROBATION_EXTENSION_FORBIDDEN';
  END IF;
  IF NEW.application_id <> OLD.application_id
     OR NEW.offer_id IS DISTINCT FROM OLD.offer_id
     OR (NEW.start_date <> OLD.start_date AND NOT (OLD.status = 'ACTIVE' AND NEW.status = 'ACTIVE'))
     OR (OLD.status <> 'ACTIVE' AND NEW.status <> 'ACTIVE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROBATION_IMMUTABLE';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER probation_no_extension BEFORE UPDATE OR DELETE ON app.probation
  FOR EACH ROW EXECUTE FUNCTION app.probation_guard();
```

| Write                              | Guard                                                               |
| ---------------------------------- | ------------------------------------------------------------------- |
| Pass, fail (`ACTIVE` → closed)     | allowed, dates unchanged                                            |
| Correction (D282)                  | allowed: `ACTIVE`, start earlier, end earlier by the equality check |
| Undo (D283)                        | allowed: closed → `ACTIVE`, same dates (7 days are a service rule)  |
| Any later start or end, any length | rejected                                                            |
| Delete, edit of a closed row       | rejected                                                            |

`UPDATE` grant for `app_rw`: `start_date, planned_end_date, status, actual_end_date, passed_by_override, fail_reason_code, closed_at, closed_by, updated_at`.

### 2.3 Backfill (same migration)

- One `ACTIVE` row for each application at `PROBATION`: `start_date` = Kyiv date of `stage_entered_at`; days = accepted offer, else vacancy; `offer_id` = accepted offer or null; `created_by` = owner.
- No rows for `PASSED`/`FAILED` applications: the read model shows no dates for them. The seed creates full records for its demo people.
- The migration changes no vacancy status. Deploy check: count `OPEN` vacancies with `taken >= headcount` (expected 0 in production).

### 2.4 Rejection reasons

New column `rejection_reason.offered_in_probation boolean NOT NULL DEFAULT false`.

| Code                             | Label                          | `is_system` | In reject form | In fail list | Comment  |
| -------------------------------- | ------------------------------ | ----------- | -------------- | ------------ | -------- |
| `FIRST_DAY_NO_SHOW`              | Не вийшов на роботу            | yes         | no             | no           | optional |
| `PROBATION_REQUIREMENTS_NOT_MET` | Не відповідає вимогам          | no          | no             | yes          | optional |
| `PROBATION_DISCIPLINE`           | Порушення дисципліни           | no          | no             | yes          | optional |
| `LEFT_VOLUNTARILY`               | Звільнився за власним бажанням | yes         | no             | yes          | optional |
| `OTHER` (exists)                 | Інше                           | yes         | yes            | yes (flag)   | required |

- «Скасувати відмову» must work for `FIRST_DAY_NO_SHOW`. Replace the rule «not offered in form = system rejection» with the explicit list `SYSTEM_CLOSE_REASONS = ['VACANCY_DELETED']` (`repositories/application-undo.ts`, `candidate-card-application.ts`).
- `GET /api/v1/rejection-reasons?audience=PROBATION_FAIL` needs `probation.fail`.
- Errata (S1): migration 0049 moves `OTHER` to `sort_order` 100, so it stays last in the fail list (new codes 10 – 13). The guard function also pins `search_path` and has no `PUBLIC` execute right.

### 2.5 Indexes and existing columns

| Index                                                         | Serves                      |
| ------------------------------------------------------------- | --------------------------- |
| UQ `(application_id)`                                         | card, board, lists, vacancy |
| `(planned_end_date, application_id) WHERE status = 'ACTIVE'`  | ending and overdue tasks    |
| `(closed_at, application_id) WHERE status = 'FAILED'`         | «Відкрити знову?»           |
| existing `offer` partial UQ `ACCEPTED`; `application_board_*` | first-day task              |

No column is removed.

| Column                                         | Stays as                                              |
| ---------------------------------------------- | ----------------------------------------------------- |
| `vacancy.probation_days`                       | default for new offers only (D136)                    |
| `offer.probation_days`, `confirmed_start_date` | source at confirmation; frozen offer history          |
| `application.stage_entered_at`                 | board order only; no longer the probation start       |
| `application.closed_at`                        | set on pass and fail, cleared by undo                 |
| `application.closed_reason_code`               | fail reason or `FIRST_DAY_NO_SHOW`, cleared by undo   |
| `application.closed_from_stage`                | `PROBATION` on fail, `OFFER` on no-show, null on pass |

## 3. Pure domain (`server/domain/probation/`, injected clock)

| Term           | Rule (all Kyiv calendar dates)                                                  |
| -------------- | ------------------------------------------------------------------------------- |
| Day            | `today - start + 1`                                                             |
| End            | `start + days - 1`                                                              |
| Days left      | `end - today`, never below 0                                                    |
| Phase          | `RUNNING` (today < end), `LAST_DAY` (=), `OVERDUE` (>)                          |
| Own pass right | `today - start >= 30` **or** `today > end` (a 30-day term: from the next day)   |
| Override       | every other pass; `probation.pass.override` and a comment                       |
| Pass date      | `min(today, end)`; a late click or a stale dialog keeps the end date            |
| Fail date      | `min(today, end)`; after the end only `probation.fail.after_end` with a comment |
| Undo           | `withinKyivDays(closedAt, now, 7)`, the same helper as «Скасувати відмову»      |

```ts
export type ProbationStatus = 'ACTIVE' | 'PASSED' | 'FAILED';
export type ProbationPhase = 'RUNNING' | 'LAST_DAY' | 'OVERDUE';

export interface ProbationPeriod {
  readonly startDate: KyivDate;
  readonly days: number;
  readonly plannedEndDate: KyivDate;
}
export interface ProbationFacts extends ProbationPeriod {
  readonly status: ProbationStatus;
  readonly actualEndDate: KyivDate | null;
  readonly closedAt: Date | null;
}
export interface ProbationProgress {
  readonly day: number;
  readonly length: number;
  readonly daysLeft: number;
  readonly phase: ProbationPhase;
}

export function plannedEndDate(startDate: KyivDate, days: number): KyivDate;
export function probationProgress(
  period: ProbationPeriod,
  clock: Clock,
): ProbationProgress;
export function ownPassFrom(period: ProbationPeriod): KyivDate;
export function passOutcome(
  period: ProbationPeriod,
  clock: Clock,
): { actualEndDate: KyivDate; early: boolean; needsOverride: boolean };
export function failOutcome(
  period: ProbationPeriod,
  clock: Clock,
): { actualEndDate: KyivDate; afterEnd: boolean; daysWorked: number };

export type ProbationCommand =
  | { type: 'confirmFirstDay'; startDate: KyivDate }
  | { type: 'noShow'; comment: string | null }
  | { type: 'pass'; comment: string | null }
  | { type: 'fail'; reasonCode: string; comment: string | null }
  | { type: 'correct'; startDate: KyivDate; comment: string }
  | { type: 'undo'; comment: string };

export interface ProbationCase {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
  readonly acceptedOffer: {
    readonly id: string;
    readonly versionNo: number;
    readonly days: number;
    readonly answeredOn: KyivDate;
    readonly confirmedStartDate: KyivDate;
  } | null;
  readonly activeInGroup: boolean;
}

export type ProbationRefusal =
  | 'INVALID_TRANSITION'
  | 'OFFER_NOT_ACCEPTED'
  | 'VACANCY_ON_HOLD'
  | 'VACANCY_NOT_OPEN'
  | 'DATE_IN_FUTURE'
  | 'DATE_BEFORE_ACCEPTANCE'
  | 'FIRST_DAY_NOT_REACHED'
  | 'PROBATION_MIN_30_DAYS'
  | 'PROBATION_ENDED'
  | 'PROBATION_EXTENSION_FORBIDDEN'
  | 'UNDO_WINDOW_EXPIRED'
  | 'ACTIVE_APPLICATION_IN_GROUP'
  | 'COMMENT_REQUIRED'
  | 'NOTHING_CHANGED';

export function probationPlan(
  current: ProbationFacts | null,
  command: ProbationCommand,
  facts: ProbationCase,
  grants: ReadonlySet<PermissionCode>,
  clock: Clock,
): { ok: true; write: ProbationWrite } | { ok: false; code: ProbationRefusal };

export function probationActions(
  current: ProbationFacts | null,
  facts: ProbationCase,
  grants: ReadonlySet<PermissionCode>,
  clock: Clock,
): readonly {
  action: ProbationCommand['type'];
  disabledFrom: KyivDate | null;
  commentRequired: boolean;
}[];

export function fillsVacancy(
  vacancy: { status: VacancyStatus; headcount: number },
  taken: number,
): boolean;
```

`ProbationWrite` is a union, one member per command, holding the new column values. `server/domain/probation.ts` moves into this folder.

### 3.1 Actions per role and day

| Action            | Stage / state      | Admin        | Head HR      | HR  | Team Lead (own) | Head Recruiter | Days                        |
| ----------------- | ------------------ | ------------ | ------------ | --- | --------------- | -------------- | --------------------------- |
| Confirm first day | `OFFER`, accepted  | yes          | yes          | yes | —               | —              | start ∈ [acceptance, today] |
| Did not come      | `OFFER`, accepted  | yes          | yes          | yes | —               | yes            | today ≥ planned first day   |
| Pass              | `ACTIVE`           | yes          | yes          | —   | yes             | —              | own pass right (§3)         |
| Override pass     | `ACTIVE`           | yes, comment | yes, comment | —   | —               | —              | before the own pass right   |
| Fail              | `ACTIVE`           | yes          | yes          | —   | yes             | —              | day 1 … end                 |
| Fail after end    | `ACTIVE`           | yes, comment | —            | —   | —               | —              | today > end                 |
| Correct start     | `ACTIVE`           | yes, comment | —            | —   | —               | —              | any; new date earlier       |
| Undo              | `PASSED`, `FAILED` | yes, comment | —            | —   | —               | —              | 7 Kyiv days from the close  |

Recruiter and Finance have no action.

## 4. Write API (`/api/v1`, Zod `.strict()`, `Idempotency-Key`, `expectedVersion`)

| Route (`/applications/{id}/…`) | Body (+ `expectedVersion`) | Permission                                    | Stage change                     |
| ------------------------------ | -------------------------- | --------------------------------------------- | -------------------------------- |
| `POST first-day`               | `startDate`                | `application.move.probation`                  | `OFFER` → `PROBATION`            |
| `POST first-day/no-show`       | `comment?`                 | `application.reject.hr`                       | `OFFER` → `REJECTED`             |
| `POST probation/pass`          | `comment?`                 | `probation.pass` or `probation.pass.override` | `PROBATION` → `PROBATION_PASSED` |
| `POST probation/fail`          | `reasonCode`, `comment?`   | `probation.fail` (+ `.after_end` after end)   | `PROBATION` → `PROBATION_FAILED` |
| `POST probation/correction`    | `startDate`, `comment`     | `probation.correct`                           | none                             |
| `POST probation/undo`          | `comment`                  | `probation.undo`                              | closed → `PROBATION`             |
| `GET probation`                | —                          | `application.read`                            | —                                |

- Comments ≤ 500, `multilineText`. Writes answer `ApplicationDto`.
- **Override has no flag.** The server reads it from the dates. So a page opened on day 30 and sent on day 31 is a normal pass.
- The permission code for `pass` is chosen from the row dates and checked with `can()` on the locked row (self-check: one code's scope never authorizes another).

### 4.1 Order of checks

| №   | Check                                                                                        | Answer                   |
| --- | -------------------------------------------------------------------------------------------- | ------------------------ |
| 1   | no `application.read` grant                                                                  | 404                      |
| 2   | no grant for the action                                                                      | 403                      |
| 3   | id, `Idempotency-Key`, body; rate limit                                                      | 404 / 400 / 429          |
| 4   | claim key; lock users; replay (same hash → stored result, other hash → 409)                  | `IDEMPOTENCY_KEY_REUSED` |
| 5   | read scope; row locks; write scope                                                           | 404 / 403                |
| 6   | `expectedVersion`                                                                            | 409 `STALE_STATE`        |
| 7   | stage and probation state                                                                    | 409 `INVALID_TRANSITION` |
| 8   | vacancy status (first day only, D284)                                                        | 409                      |
| 9   | date, day and data guards of `probationPlan`                                                 | 400 field error or 409   |
| 10  | CAS on the application and on `probation.status`; counters; fill; events; audit; change feed | 409 `STALE_STATE`        |

| Code                                                 | HTTP | Text (D289 or existing)                                                               |
| ---------------------------------------------------- | ---- | ------------------------------------------------------------------------------------- |
| `DATE_IN_FUTURE`                                     | 400  | Дата не може бути в майбутньому.                                                      |
| `DATE_BEFORE_ACCEPTANCE`                             | 400  | Дата раніша за прийняття оферу.                                                       |
| `FIRST_DAY_NOT_REACHED`                              | 409  | button absent; no own text                                                            |
| `OFFER_NOT_ACCEPTED`                                 | 409  | button absent; no own text                                                            |
| `PROBATION_MIN_30_DAYS`                              | 409  | Доступно з {date}.                                                                    |
| `PROBATION_ENDED`                                    | 409  | «Не пройдено» можна внести лише до {date} включно. Зверніться до адміністратора.      |
| `PROBATION_EXTENSION_FORBIDDEN`                      | 409  | correction: Дату можна змінити лише на ранішу.; else Випробування не можна подовжити. |
| `PROBATION_IMMUTABLE`                                | 409  | move back, force move, drag out of `PROBATION` (machine returns it)                   |
| `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`                | 409  | existing                                                                              |
| `UNDO_WINDOW_EXPIRED`, `ACTIVE_APPLICATION_IN_GROUP` | 409  | §11 Q-272                                                                             |
| `COMMENT_REQUIRED`, no reason                        | 400  | Додайте коментар · Оберіть причину.                                                   |

### 4.2 Locks (order of ADR-029 §7)

`users FOR SHARE (sorted) → candidate → vacancy → application FOR UPDATE → offer rows → probation row → vacancy_stage_count`.

- The shell gets a lock option. `first-day` and `undo` lock the vacancy `FOR NO KEY UPDATE` at the vacancy step, because they can fill it. The others keep `FOR SHARE`. No lock is upgraded later.
- Vacancy writers already lock the vacancy before the applications (`vacancy.team_lead.set`, published edit, status), so there is no cycle.

| Race                                                 | Result                                                  |
| ---------------------------------------------------- | ------------------------------------------------------- |
| Two confirmations of one person; double click        | one probation; 409 `STALE_STATE` or replay; UQ backstop |
| Confirm against reject or «Нова версія»              | one wins                                                |
| Pass against fail                                    | one wins                                                |
| Two confirmations for the last places                | serialized on the vacancy; both save; one status change |
| Confirm against headcount edit or reopen             | serialized on the vacancy                               |
| Pass by the old Team Lead against a Team Lead change | 409 or 404                                              |
| Deactivation against a pass by the same user         | one wins (user lock)                                    |

### 4.3 Effects, events, audit

| Action     | Effects                                                                                                                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First day  | insert `probation` (days from the accepted offer); offer unchanged; fill check                                                                                                               |
| No-show    | `closed_reason_code = FIRST_DAY_NO_SHOW`; accepted offer stays `ACCEPTED`; no routing; 7-day undo by the existing T29                                                                        |
| Pass       | row `PASSED`; application closed                                                                                                                                                             |
| Fail       | row `FAILED`; application closed with the reason; place free (counters); vacancy status unchanged; no routing                                                                                |
| Correction | `start_date`, `planned_end_date`                                                                                                                                                             |
| Undo       | row `ACTIVE`; application `PROBATION`, closure columns cleared, `team_lead_id` = current vacancy Team Lead; candidate deleted → 404; other active application in group → refused; fill check |

Events: `GENERAL`; payload holds ids, dates, codes; PII only `{comment}`.

| Event                                | Payload                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `probation.started`                  | `probationId, offerId, offerVersionNo, startDate, days, plannedEndDate, ownerId, sourcerId`                  |
| `probation.passed`                   | `probationId, startDate, actualEndDate, plannedEndDate, early, override, ownerId`                            |
| `probation.failed`                   | `probationId, startDate, actualEndDate, plannedEndDate, reasonCode, daysWorked, ownerId`                     |
| `probation.corrected`                | `probationId, previousStartDate, startDate, previousPlannedEndDate, plannedEndDate`                          |
| `probation.reopened`                 | `probationId, previousStatus, previousActualEndDate`                                                         |
| `application.stage_changed` (exists) | also emitted; `via` = `CONFIRM_FIRST_DAY, FIRST_DAY_NO_SHOW, PROBATION_PASS, PROBATION_FAIL, PROBATION_UNDO` |
| `vacancy.status_changed` (exists)    | on automatic fill; payload gains optional `recipientUserIds`                                                 |

- Recipients (`recipientUserIds`): started, corrected → owner, Team Lead; passed, reopened → owner, Team Lead, Head HR; failed → owner, Team Lead, Head Recruiter; filled → Head Recruiter, assigned recruiters, Team Lead. The actor is excluded.
- **Phase 4 reads events only.** Tranche facts: `started` (BONUS-04, 10), `passed` (BONUS-06), `failed` (BONUS-07..09), `offer.accepted` (BONUS-02). The newest `probation.*` event wins: `reopened` voids the earlier pass or fail; `corrected` moves the start. No money is computed in 3.6.
- History shows one row per action: the `probation.*` row, not also the stage row (the stepper still reads `stage_changed`).
- Dashboard «Вийшли на роботу» counts `stage_changed` with `to='PROBATION'`: add `from='OFFER'`, so an undo is not a new start.
- Audit: `probation.started|passed|failed|corrected|reopened`, entity `application`, `candidate_id` set, `before`/`after` = stage, version, dates, codes. No comment. Automatic fill: `vacancy.status_changed`.

## 5. Vacancy

### 5.1 Places (D285)

- `taken` = `vacancy_stage_count` of `PROBATION` + `PROBATION_PASSED`. A failed person and a no-show hold no place.
- `taken >= headcount` and status `OPEN` or `ON_HOLD` → `FILLED`, `closed_at = now`, version + 1. `CANCELLED` and `DRAFT` never.

| Writer                                              | Fill check                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Confirm first day; undo of a fail                   | yes                                                                                    |
| Headcount edit (`vacancy-published-edit`)           | yes                                                                                    |
| `REOPEN` with `taken >= (new or current headcount)` | refused, 409 `VACANCY_PLACES_TAKEN` (state machine rule, not in code today; §11 Q-271) |
| Pass, fail, no-show, correction, offer actions      | no                                                                                     |

- One helper `fillIfFull(tx, vacancyId)` runs after the counters, under the vacancy lock.
- A fail never reopens. Only `vacancy.reopen` (Head Recruiter, Admin) does. Nobody sets `FILLED` by hand.
- An undo may make `taken > headcount` after a reopen and a new hire. It is allowed: the undo corrects a fact.

### 5.2 Status rules (D284)

| Vacancy     | Confirm first day         | Pass, fail, no-show, correction, undo |
| ----------- | ------------------------- | ------------------------------------- |
| `OPEN`      | yes                       | yes                                   |
| `ON_HOLD`   | `VACANCY_ON_HOLD`         | yes                                   |
| `FILLED`    | yes, warning «Усі місця…» | yes                                   |
| `CANCELLED` | `VACANCY_NOT_OPEN`        | yes                                   |

- Warning flag in `GET probation`: `placesTaken = taken >= headcount`.
- Routing and the offer warning: `committedCountSql` is already right. Confirmation moves one person from «accepted offer» to the `PROBATION` counter, so nobody counts twice. A fail lowers the count, but a `FILLED` vacancy stays skipped until reopened.

## 6. Team Lead takeover (D286)

| Area                       | Change                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Who may change             | `vacancy.team_lead.set` (Admin, Head Recruiter), unchanged                                                                                  |
| Vacancy status             | `OPEN`, `ON_HOLD` as today; **also `FILLED` and `CANCELLED` when the vacancy has people at `PROBATION`** (`canSetTeamLead` needs that fact) |
| Blocking stages            | `SUBMITTED_TO_TL` … `OFFER` still give `TEAM_LEAD_CHANGE_BLOCKED` (D189); `PROBATION` no longer blocks                                      |
| Applications               | `NEW`, `IN_WORK`, `PROBATION` move to the new Team Lead (version + 1, `application.team_lead_changed`); closed ones keep the old one        |
| Removal                    | refused while any application is active, `PROBATION` included                                                                               |
| Deactivation, role removal | `userHasOpenVacancyWork`: also a vacancy of any status where the user is Team Lead and an application is at `PROBATION`                     |
| Owners                     | `PROBATION` is already an active stage: existing reassignment covers it                                                                     |

- The write scope follows `application.team_lead_id`, so the old Team Lead gets 404 at once.
- A vertical without Head HR: Team Lead and Admin close.

## 7. Read model (replaces C1)

| Surface                                   | Source                                     | Content                                                                     |
| ----------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------- |
| Card header, candidate list, vacancy rows | `left join probation` (UQ)                 | `ProbationProgress`; absent without a row                                   |
| Board chip                                | same join, only `stage = 'PROBATION'` rows | «Випробування · {n} дн.» / «· термін минув»                                 |
| Card block (`GET probation`)              | row, accepted offer, latest event comment  | planned first day, dates, progress, reason, comment, actions, `placesTaken` |
| Stage counters, mini-funnel               | `vacancy_stage_count`                      | unchanged                                                                   |
| Dashboard                                 | task rows (§8), existing KPI               | PROB-07                                                                     |

- Readers of reason and comment: everyone with `application.read` on that application, as for a rejection reason today. Admin all; Head Recruiter and Head HR/HR vertical (HR from «Поліграф»); Team Lead own vacancy; Recruiter own candidates; Finance none (404).
- `GET probation` carries comment text, so it answers `Cache-Control: no-store`. It never carries salary.
- The card block and dialogs are lazy chunks; the card route keeps D193 (185 kB). No probation Zod schema in the static card bundle.

## 8. Tasks (computed on read; no job, no bell in 3.6)

`today` = Kyiv date. All arms keep `scopes.read` and `scopes.candidate` (deleted → gone). One arm per kind, so one person with several roles gets one row.

| Kind                   | Text                                                           | Audience (predicate)                                                                                | Condition                                                                                                  | Overdue / date                  |
| ---------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `PROBATION_FIRST_DAY`  | Підтвердіть перший робочий день                                | HR, Head HR: `application.move.probation` `VERTICAL`                                                | `OFFER`, accepted offer, `confirmed_start_date <= today`, vacancy `OPEN` or `FILLED`                       | `today >= planned + 4`; planned |
| `PROBATION_ENDING`     | Випробування закінчується · Залишилось {n} дн. / Останній день | owner; Team Lead: `probation.pass` `SUBMITTED_TO_ME`; Head HR: `probation.pass.override` `VERTICAL` | `ACTIVE`, `end - 14 <= today <= end`                                                                       | no; end                         |
| `PROBATION_OVERDUE`    | Завершіть випробування                                         | same                                                                                                | `ACTIVE`, `today > end`; every day until closed                                                            | yes; end                        |
| `VACANCY_REOPEN`       | Відкрити знову?                                                | owner of the failed one; Head Recruiter (`oversee`)                                                 | `FAILED`, `today < Kyiv(closed_at) + 14`, vacancy `FILLED` with `vacancy.closed_at <= probation.closed_at` | no; fail date                   |
| `VACANCY_FILLED_CHECK` | Вакансію заповнено: перевірте кандидатуру                      | owner; Head Recruiter (`oversee`)                                                                   | stage `NEW` … `OFFER`, vacancy `FILLED`                                                                    | no; `vacancy.closed_at`         |

- Planned 01.03 → overdue from 05.03. End 29.05 → rows from 15.05, numbers 14, 7, 1 in the same row, 29.05 «Останній день», 30.05 overdue.
- `vacancy.closed_at <= probation.closed_at` removes «Відкрити знову?» after a reopen, also when the vacancy fills again.
- Admin, HR (ending) and Finance get no ending row. `ON_HOLD`, `CANCELLED`, `FILLED` keep ending rows.
- `OFFER_ACCEPTED_ELSEWHERE` widens to a sibling at `OFFER` or `PROBATION`.

| Plan to check (`EXPLAIN ANALYZE`, perf seed ≈2,000 probations) | Expected path                                                                                            |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Ending, overdue                                                | partial `ACTIVE` index → application PK; no sequential scan of `application`                             |
| First day                                                      | `application_board_vertical_idx` `OFFER` → offer `ACCEPTED` UQ                                           |
| Reopen                                                         | partial `FAILED` index by `closed_at`                                                                    |
| Filled check                                                   | filled vacancies → `application_vacancy_stage_idx`, or owner index; no scan over all closed applications |
| Board, candidate list, vacancy rows                            | UQ `(application_id)`; no extra round trip                                                               |
| Fill count                                                     | `vacancy_stage_count` PK, two rows                                                                       |

## 9. Authorization

| Code                         | Scopes  | Holders                            | New |
| ---------------------------- | ------- | ---------------------------------- | --- |
| `application.move.probation` | G, V    | Admin, Head HR, HR                 | no  |
| `application.reject.hr`      | G, V    | Admin, Head HR, HR, Head Recruiter | no  |
| `probation.length.set`       | G, V    | Admin, Head HR (offer draft)       | no  |
| `probation.pass`             | G, V, S | Admin, Head HR, Team Lead          | no  |
| `probation.pass.override`    | G, V    | Admin, Head HR                     | no  |
| `probation.fail`             | G, V, S | Admin, Head HR, Team Lead          | no  |
| `probation.fail.after_end`   | G       | Admin                              | yes |
| `probation.correct`          | G       | Admin                              | yes |
| `probation.undo`             | G       | Admin                              | yes |

Reading uses `application.read`; no new read code. `ApplicationWritePermission` gains the probation codes.

| Test per action  | Allowed                              | Denied                                                                       |
| ---------------- | ------------------------------------ | ---------------------------------------------------------------------------- |
| First day        | Admin, Head HR, HR (vertical)        | Team Lead, Head Recruiter, Recruiter 403; other-vertical HR 404; Finance 404 |
| No-show          | those + Head Recruiter               | Team Lead, Recruiter 403; other vertical 404; Finance 404                    |
| Pass             | Admin, Head HR, own Team Lead        | HR, Head Recruiter, Recruiter 403; other Team Lead 404; Finance 404          |
| Override         | Admin, Head HR                       | Team Lead 409 `PROBATION_MIN_30_DAYS`; others as pass                        |
| Fail             | Admin, Head HR, own Team Lead        | as pass; after end Team Lead and Head HR 409 `PROBATION_ENDED`               |
| Correction, undo | Admin with 2FA (MFA request without) | every other role 403; Finance 404                                            |
| `GET probation`  | §7 readers                           | other Team Lead, other recruiter, other vertical, Finance 404                |
| Reopen vacancy   | Admin, Head Recruiter                | Recruiter, Team Lead 403                                                     |

## 10. Contradictions

| №   | Decision                                                                                                  | Correction                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| C1  | The probation record is the only source                                                                   | Code S7: `domain/probation.ts`, `candidate-card.ts`, `candidate.ts`, `vacancy-application.ts`          |
| C2  | Seed the reasons (§2.4)                                                                                   | Migration S1                                                                                           |
| C3  | `confirmedStartDate >=` acceptance day (`answered_on` = the Kyiv day of «Прийнято») and `>= letter_date`  | Code S3: `domain/offer/plan.ts` `accept`; state machine T17; ADR-029 §5 row is superseded by this line |
| C4  | D285                                                                                                      | PRD VAC-02; state machine vacancy table                                                                |
| C5  | Task rows in 3.6, bell in Phase 5 (D177)                                                                  | PRD PROB-06                                                                                            |
| C6  | No email (D209), no job until Phase 5                                                                     | PRD PROB-06; state machine §7; ADR-004 job row; `architecture.md` job row                              |
| C7  | On probation only pass or fail                                                                            | PRD §2.3 Head Recruiter cell, PIPE-08                                                                  |
| C8  | HR only confirms the first day or records a no-show                                                       | PRD §2.3 HR cell; `ux/flows.md` OPEN-F10 closed                                                        |
| C9  | Planned end is fixed; a pass sets `actual_end_date`; only D282 moves the end, earlier; limit `start + 89` | `erd.md` probation and §3.2; state machine §7                                                          |
| C10 | 30–90                                                                                                     | `ux/screens.md` validation                                                                             |
| C11 | D287: Recruiter (owner), Team Lead, Head HR; Head Recruiter gets none                                     | `ux/screens.md` task table                                                                             |
| C12 | D286                                                                                                      | PRD D189 row, VAC-08; state machine team lead row                                                      |
| C13 | Automatic `FILLED` is 3.6                                                                                 | Code S6: remove the note in `domain/vacancy-status/transitions.ts`                                     |
| C14 | «Випробування · {n} дн.» (D289)                                                                           | Code S10: `messages/uk.json`                                                                           |

## 11. Owner questions (answered)

| №     | Question                                                                                          | Recommendation                                                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q-271 | Reopen a vacancy whose places are all held: refuse until the number of places grows? Text is new. | Yes (the state machine already says so). «Усі місця зайняті. Щоб відкрити вакансію, збільште кількість місць.»                                                                                                 |
| Q-272 | Texts outside D289: correction and undo history rows, two undo refusals                           | «Дату початку виправлено» · «Завершення випробування скасовано» · «Минуло більше 7 днів. Скасувати завершення не можна.» · «Кандидат уже має активну кандидатуру на цю посаду. Скасувати завершення не можна.» |
| Q-273 | Labels in «Журнал дій» for the five audit actions                                                 | «Випробування розпочато» · «Випробування пройдено» · «Випробувальний термін не пройдено» · «Дату початку виправлено» · «Завершення випробування скасовано»                                                     |

Answered 2026-12-28: D290 (Q-271), D291 (Q-272), D292 (Q-273).

## 12. Slices (≤ 400 changed lines each, tests included)

| ID  | Content                                                                                         | Files (main)                                                                                                                      | Depends     |
| --- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| S1  | Table, guard, indexes, grants, backfill, reasons, reason rule, seed                             | `db/schema.ts`, `db/migrations/`, `db/seed/`, `repositories/probation.ts`, `application-undo.ts`, `candidate-card-application.ts` | —           |
| S2  | Pure domain, move of `probation.ts`, `PROBATION_IMMUTABLE`                                      | `domain/probation/`, `domain/pipeline/machine.ts`, the importers                                                                  | —           |
| S2a | New: events, `via` values, audit, error codes, permissions, write-permission type, matrix tests | `events/`, `audit/`, `http/`, `authz/`                                                                                            | —           |
| S3  | Confirm first day, shell lock option, C3                                                        | `services/probation-first-day.ts`, `shared/application-record-write.ts`, `domain/offer/plan.ts`, route                            | S1, S2, S2a |
| S4  | Pass, override, fail, reason audience, KPI filter                                               | `services/probation-close.ts`, `rejection-reasons.ts`, `dashboard-kpi.ts`, routes                                                 | S1, S2, S2a |
| S5  | No-show                                                                                         | `services/first-day-no-show.ts`, route                                                                                            | S1, S2, S2a |
| S6  | Fill, headcount edit, reopen guard                                                              | `services/shared/vacancy-fill.ts`, `vacancy-published-edit.ts`, `vacancy-status.ts`, `probation-first-day.ts`                     | S3          |
| S7  | Read model and `GET probation` (split 7a lists, 7b card API if over 400)                        | `repositories/{candidate,application-board,candidate-card-application}.ts`, read services, `lib/schemas/`                         | S1, S2      |
| S8  | Card block, first-day and no-show dialogs                                                       | `components/probation/`, card mount                                                                                               | S3, S5, S7  |
| S9  | Pass and fail dialogs, phone                                                                    | `components/probation/`                                                                                                           | S4, S8      |
| S10 | Board chip and drag, vacancy rows                                                               | board and vacancy components                                                                                                      | S7, S9      |
| S11 | Tasks: first day, ending, overdue                                                               | `repositories/tasks.ts`, `authz/task-scope.ts`, `services/tasks.ts`, task components                                              | S1, S2a     |
| S12 | Tasks: reopen, filled; wider parallel task                                                      | same as S11                                                                                                                       | S6, S11     |
| S13 | History rows                                                                                    | history repository, service, components                                                                                           | S3, S4, S5  |
| S14 | Team Lead takeover and open work                                                                | `vacancy-team-lead-set.ts`, `authz/vacancy-assignment.ts`, `repositories/open-work.ts`                                            | S1          |
| S15 | Correction and undo, service and dialogs                                                        | `services/probation-correct.ts`, `probation-undo.ts`, routes, `components/probation/`                                             | S4, S6, S9  |
| S16 | E2E, screenshots, Newman                                                                        | `tests/`                                                                                                                          | all         |

| Wave | In parallel         | Note                                       |
| ---- | ------------------- | ------------------------------------------ |
| 1    | S1, S2, S2a         | no shared file                             |
| 2    | S3, S4, S5, S7, S14 | new service files; S3 alone owns the shell |
| 3    | S6, S8, S11         |                                            |
| 4    | S9, S12, S13        |                                            |
| 5    | S10, S15            |                                            |
| 6    | S16                 |                                            |

- Shared generated or common files (`openapi/openapi.json`, `tests/postman/collection.json`, `messages/uk.json`, `app/` route mounts): parallel work is allowed, **merges go one at a time** with regeneration.
- `security-engineer`: S1, S2a, S3, S4, S14, S15. `performance-engineer`: S7, S10, S11, S12.

## 13. Risks and required tests

| Risk                                         | Proof                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| An end date moves later                      | DB tests as `app_rw` for each §2.2 row; every path of STORY-PROB-05-1                                   |
| Vacancy not filled, or filled twice          | two concurrent confirmations for the last place; confirm against headcount edit and reopen; no deadlock |
| Day bounds wrong                             | table tests of stories §2.3, both DST nights, Kyiv midnight, 30-day term                                |
| Override through the wrong scope             | a user who is Team Lead here and Head HR in another vertical                                            |
| Undo breaks invariants                       | counters, fill, one-active-in-group, old Team Lead, no new «Вийшли на роботу»                           |
| No-show cannot be undone                     | T29 returns `OFFER` with the accepted offer; `VACANCY_DELETED` still refused                            |
| Orphaned probation after a Team Lead leaves  | deactivation and role removal refused for `FILLED`/`CANCELLED` vacancy with probation                   |
| Scope leak                                   | §9 matrix for every route, lists, counts and task arms                                                  |
| Comment or name leaks                        | event payload, audit, log and task snapshot tests                                                       |
| Task queries slow                            | §8 plans on the perf seed                                                                               |
| Candidate answered days before HR records it | C3 refuses a start date before the recording day; accepted default, watch in use                        |

## 14. Consequences

- One more table and three permission codes; no job, no paid service, no message to anyone.
- `vacancy.status` gains a system writer; every writer that changes places must call `fillIfFull`.
- Phase 4 gets complete events; Phase 5 adds the bell on the same conditions as §8.

## 15. Errata (slice S2a)

| Topic                       | As built                                                                |
| --------------------------- | ----------------------------------------------------------------------- |
| Probation event payloads    | All five take optional `recipientUserIds` (§4.3 recipients).            |
| `NOTHING_CHANGED` (no §4.1) | 400 on `body.startDate`.                                                |
| Missing reason              | Plain `reasonCode` schema error (400 `VALIDATION_FAILED`); no own code. |
| `vacancy.status_changed`    | S6 must not return `recipientUserIds` from the vacancy history service. |

## 16. Errata (slice S7)

| Topic                      | As built                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Event subject              | Every `probation.*` event has `subjectType = 'probation'` and `subjectId` = the probation row id.                          |
| Seeded `probation.started` | No `offerId`, `offerVersionNo`: seeded probations have no offer (`offer_id` null).                                         |
| `GET probation`            | Also answers `applicationVersion` for `expectedVersion`.                                                                   |
| Vacancy rows               | A correlated probe on the unique index, not a join: the join became a sequential scan of `probation`.                      |
| `probation.started` offer  | The schema takes `offerId` and `offerVersionNo` as optional or null (`offer_id` may be null, §2.1). The writer sends both. |
| `GET probation` (slice S8) | Also answers `plannedDays`, the length of the accepted offer: the first-day dialog shows the end date before saving.       |

## 17. Errata (slice S6)

| Topic                | As built                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fill helper          | `fillIfFull(tx, ctx, vacancyId)`: the context gives the actor, clock and mutation id. Returns `true` when it filled.                                 |
| Reopen guard         | Built: Q-271 approved by the owner as D290 (relayed by the coordinator). Text: «Усі місця зайняті. Щоб відкрити вакансію, збільште кількість місць.» |
| Vacancy history read | Returns only `from`, `to`, `reason` of `vacancy.status_changed`.                                                                                     |

## 18. Errata (slice S15a)

| Topic                  | As built                                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Undo refusal           | 409 `VACANCY_HAS_NO_TEAM_LEAD` when the vacancy has no Team Lead, checked after the group rule; `actions` omits `undo` too.                                    |
| `correct` in `actions` | Omitted when the start is on or before the acceptance day: every earlier date is refused.                                                                      |
| Inactive Team Lead     | Undo answers 409 `VACANCY_HAS_NO_TEAM_LEAD` when the Team Lead of the vacancy is deactivated or has no Team Lead role in the vertical; `actions` omits `undo`. |
| Fill after an undo     | Only an undo of a fail (§5.1).                                                                                                                                 |

## 19. Errata (slice S13)

| Topic              | As built                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| One row per action | Both histories filter `stage_changed` by `via` in SQL (`CONFIRM_FIRST_DAY`, `PROBATION_PASS`, `PROBATION_FAIL`, `_UNDO`).  |
| Older stage rows   | Rows without `via` (before 3.6, backfilled people) stay. The demo seed now writes `via`.                                   |
| No-show            | Its `stage_changed` row reads «Не вийшов на роботу», with the comment in the candidate history.                            |
| Vacancy history    | Shows the same probation rows and dates, never the reason or the comment. A change to `FILLED` reads «Вакансію заповнено». |

## 20. Errata (slice S11)

| Topic                 | As built                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Ending, overdue arms  | Also require stage `PROBATION` and a vacancy that is not deleted.                                                   |
| First-day offer probe | Lateral probe of the `ACCEPTED` offer: a plain join gave a sequential scan of `offer`.                              |
| Row texts             | D289 card texts: «Планований перший день: {date}», «Залишилось {n} дн.», «Останній день», «Випробування до {date}». |
| Card link             | `?app=` only. The probation card block (S8) has no scroll anchor yet.                                               |

## 21. Errata (slice S12)

| Topic                       | As built                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Several failed on a vacancy | One «Відкрити знову?» row per failed probation (per application), as STORY-PROB-06-1: one row per probation.   |
| Row date                    | Reopen: `actual_end_date`; filled check: `vacancy.closed_at`. Both rows show the date only and are never late. |
| Row link                    | «Відкрити знову?» opens the vacancy, not the candidate card: the reopen action is there.                       |

## 22. Correction limit without an offer (D295)

| Topic      | Rule                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| With offer | Unchanged: not before the Kyiv acceptance day, 400 `DATE_BEFORE_ACCEPTANCE`.                                                                                              |
| No offer   | Not before the Kyiv day of `application.created_at` (that day is allowed), 400 `DATE_BEFORE_APPLICATION`, text «Дата не може бути раніше за день створення кандидатури.». |
| `actions`  | `correct` is omitted when the start is on or before the limit.                                                                                                            |
| Read model | `ProbationView.createdOn` carries the day for the dialog.                                                                                                                 |
