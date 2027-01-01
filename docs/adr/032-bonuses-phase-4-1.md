# ADR-032: Phase 4.1 — Bonuses

Status: **Accepted** (2026-12-29). Sources: PRD §9 (BONUS-01..21), §2.3, VAC-08, D301 – D312. Patterns: ADR-030 (write shell, guards), ADR-003, ADR-004. Stories: `docs/stories/phase-4-1.md`. Its questions are answered as recommended (D313 – D318), including the 24-hour correction of a vacancy amount (D317).

## 1. Context: code on `main`

| Fact                                                                                                                        | Effect                                         |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| No bonus table or column exists. `bonus.*` codes are granted and unused                                                     | Green field; only permission codes are removed |
| Every new application goes through `insertPipelineApplication`; only `vacancy-delete.ts` `writeMoves` changes `vacancy_id`  | Two places fix the amount                      |
| Stage changes go through `writeApplicationRecord` or `applyTransition`; `writeApplicationClose` closes only `NEW`/`IN_WORK` | Two hooks sync the parts                       |
| Only `application-reassign.ts` changes `application.owner_id`                                                               | One hook keeps «owner on the day»              |
| History readers filter `sensitivity = 'GENERAL'` (`candidate-history.ts`, `candidate-scope.ts`, `vacancy-scope.ts`)         | `BONUS` events are hidden by default           |
| `app_rw` bypasses RLS; `UPDATE` grants are per column                                                                       | RLS on, no policy; new column grants           |
| Own pass right is `today - start >= 30` (`domain/probation/period.ts`, D185)                                                | The 30-day part uses the same boundary         |
| `candidate.number` and `vacancy.number` exist; `application` has no number                                                  | Finance and CSV use the two numbers (Q-293)    |
| No candidate purge service; `candidate.purged_at` only                                                                      | Parts hold no PII; nothing to add now          |

## 2. Options

| Topic            | Options                                                              | Decision                                                                                      |
| ---------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Part rows        | A. derive everything on read; B. a write in each action; C. one sync | **C.** `syncBonusParts(tx, applicationId)`: facts → pure diff → rows. Few hooks, self-healing |
| Fixing amount    | DB trigger; service hook                                             | Service hook (one helper, two call sites). The trigger only forbids later change              |
| Requests/history | request table + history table; one table                             | One `bonus_change`: requests, direct changes, limit source                                    |
| Payout history   | own log table; events                                                | `entity_event` + `audit_log` (append-only already)                                            |

## 3. Data

All money: `bigint` USD minor units; amounts are whole dollars: `amount > 0 AND amount % 100 = 0 AND amount <= 100000000`. No currency column (D301).

### 3.1 Migration 0051: amounts and changes

| Table      | Column               | Rule                                                                                        |
| ---------- | -------------------- | ------------------------------------------------------------------------------------------- |
| `position` | `bonus_amount_minor` | null = no bonus                                                                             |
| `position` | `bonus_scheme`       | `SPLIT_30_70`, `FULL`; required with an amount; may stay when the amount is removed (Q-292) |
| `vacancy`  | `bonus_override`     | boolean NN default false                                                                    |
| `vacancy`  | `bonus_amount_minor` | only with override; override + null = «Без бонусу»                                          |

`bonus_change` (RLS on; no `DELETE`):

| Column                                              | Rule                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| `id`, `vertical_id`                                 |                                                                     |
| `position_id`, `vacancy_id`                         | exactly one (`num_nonnulls = 1`), composite FK with `vertical_id`   |
| `mode`                                              | `SET`, `REMOVE`, `INHERIT` (vacancy only)                           |
| `amount_minor`, `scheme`                            | amount only with `SET`; scheme only for a position                  |
| `base_override`, `base_amount_minor`, `base_scheme` | values when proposed (stale check, history)                         |
| `reason`                                            | NN, 1..500 chars                                                    |
| `corrects_id`                                       | null, or the vacancy change this row corrects (D317)                |
| `status`                                            | `PENDING`, `APPROVED`, `DECLINED`, `WITHDRAWN`, `SUPERSEDED`        |
| `requested_by/at`                                   | NN                                                                  |
| `decided_by/at`, `decline_reason`                   | set exactly when not `PENDING`; decline reason only with `DECLINED` |

| Guard / index                                                                     | Purpose                     |
| --------------------------------------------------------------------------------- | --------------------------- |
| Trigger: `UPDATE` only of a `PENDING` row (status, decision, scheme); no `DELETE` | history is append-only      |
| UQ `(position_id) WHERE status='PENDING'`, same for `vacancy_id`                  | one open request per target |
| `(vacancy_id, decided_at DESC) WHERE status='APPROVED'`                           | 2-month limit, history      |
| `(requested_at DESC, id) WHERE status='PENDING'`                                  | Admin queue                 |

Grants: `SELECT, INSERT` + `UPDATE(status, scheme, decided_by, decided_at, decline_reason)` on `bonus_change`; `UPDATE(bonus_amount_minor, bonus_scheme)` on `position`; `UPDATE(bonus_override, bonus_amount_minor)` on `vacancy`. Revoke from `PUBLIC`, `anon`, `authenticated`, `service_role`, the same list as `bonus_part` (§3.3).

### 3.2 Migration 0052: amount fixed on the application

| Table         | Column               | Rule                                                        |
| ------------- | -------------------- | ----------------------------------------------------------- |
| `application` | `bonus_amount_minor` | null = no bonus                                             |
| `application` | `bonus_scheme`       | null exactly when amount is null                            |
| `application` | `bonus_fixed_at`     | null = added before launch; amount must then be null        |
| `app_setting` | `bonus_launched_at`  | null until the launch action (§9); ensure the singleton row |

- Trigger `application_bonus_guard`, `BEFORE INSERT OR UPDATE`, code `BONUS_TERMS_IMMUTABLE`:
  - when `OLD.bonus_fixed_at IS NOT NULL`, the three columns change only together with `vacancy_id`;
  - terms written with a changed `vacancy_id` equal the effective terms (§4.1) of the target vacancy;
  - on an existing row, `bonus_fixed_at` goes from null to a value only at launch or with such a move;
  - on `INSERT`: all three null before launch; after launch `bonus_fixed_at` is set and the terms equal the effective terms of the vacancy.
- Trigger on `app_setting`: `bonus_launched_at` changes only from null to a value, once.
- Not in `applicationColumns`, so no existing DTO can leak it.
- Grants: `UPDATE` of the three columns on `application`; `app_setting` already has a table-level `UPDATE`.

Built in slice d2:

| Point              | Rule                                                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch transaction | `app_setting.bonus_launch_xid` is written only by the launch trigger. An existing row gets terms without a move only when it equals the current transaction id                                                                                       |
| Move               | a changed `vacancy_id` may keep the old terms (§5, paid parts); changed terms must equal the target's. Slice e may narrow the keep case                                                                                                              |
| Locks              | `app_setting` `FOR KEY SHARE`, then vacancy and position `FOR SHARE`, after the candidate, vacancy and application locks. An amount change waits for running adds, an add waits for a running change. Amount changes lock nothing after the position |
| Slice f            | the launch follows the lock order of §9. Adds wait only for an explicit `FOR UPDATE` on `app_setting`, not for a plain `UPDATE`                                                                                                                      |

### 3.3 Migration 0053: `bonus_part`

| Column                          | Rule                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `id`                            | uuid PK                                                                                                    |
| `application_id`, `vertical_id` | composite FK to `application(id, vertical_id)`, restrict                                                   |
| `kind`                          | `DAY_30`, `PASS`; UQ `(application_id, kind)`                                                              |
| `amount_minor`                  | `> 0` (cents allowed here)                                                                                 |
| `state`                         | `PLANNED`, `EARNED`, `PAID`, `CANCELLED`                                                                   |
| `expected_on`                   | date NN                                                                                                    |
| `earned_on`, `recipient_id`     | `earned_on` only `EARNED`/`PAID`; `CHECK ((state = 'PLANNED') = (recipient_id IS NULL))`                   |
| `recipient_is_admin`            | boolean NN default false; set when the part is cancelled because the owner is an Admin; never recalculated |
| `cancelled_at`                  | only `CANCELLED`                                                                                           |
| `payout_month`, `paid_at/by`    | set exactly when `PAID` (CHECK); month is day 1                                                            |
| `created_at`, `updated_at`      |                                                                                                            |

`CHECK (paid_by IS DISTINCT FROM recipient_id)`.

| Trigger rule              | Allowed                                                                                                                                                                                             |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DELETE`                  | only `PLANNED` (a projection, not history)                                                                                                                                                          |
| `INSERT`                  | `BEFORE INSERT` refuses `PAID`                                                                                                                                                                      |
| Amount                    | `amount_minor` equals the §4.1 split of the application's amount: checked on insert and on every update, except that an `EARNED`/`PAID` row keeps its frozen amount                                 |
| State                     | `PLANNED` → `EARNED`, `CANCELLED`; `CANCELLED` → `PLANNED`, `EARNED`; `EARNED` ↔ `PAID`; `EARNED` → `PLANNED` only for `PASS` and only by a probation undo (the probation is `ACTIVE` again, Q-287) |
| Frozen in `EARNED`/`PAID` | `application_id`, `kind`, `amount_minor`; `recipient_id` and `earned_on` too, except the clear on `EARNED` → `PLANNED`                                                                              |

| Index                                                                                                        | Serves                  |
| ------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `(earned_on DESC, id) WHERE state='EARNED'`                                                                  | payout queue            |
| `(payout_month DESC, id) WHERE state='PAID'`                                                                 | paid report             |
| `(recipient_id, state, id)`; `(vertical_id, state, id)`                                                      | own and vertical scopes |
| `(expected_on, application_id) WHERE state='PLANNED'`                                                        | job, coming payouts     |
| `application(id) WHERE bonus_amount_minor IS NOT NULL AND stage IN ('OFFER','PROBATION','PROBATION_PASSED')` | job self-heal           |

Grants: `SELECT, INSERT, DELETE` + `UPDATE(state, amount_minor, expected_on, earned_on, recipient_id, cancelled_at, payout_month, paid_at, paid_by, updated_at)`. Revoke from `PUBLIC`, `anon`, `authenticated`, `service_role` as in 0049. No new DB role; `app_purge` gets nothing.

Built in slice e:

| Point         | Rule                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Payer CHECK   | `paid_by IS NULL OR paid_by IS DISTINCT FROM recipient_id`: the plain form rejects every unpaid row without a recipient    |
| Grants        | `recipient_is_admin` is in the `UPDATE` list: the sync writes it                                                           |
| Move          | a changed `vacancy_id` keeps old terms only with an `EARNED` or `PAID` part (or before the launch on a row never fixed)    |
| Audit         | automatic part changes write `entity_event` only (§8.1 lists no audit row for them)                                        |
| Demo and perf | the demo seed builds parts through the sync and marks one `DAY_30` part paid; it has no payment event. Perf seed: no parts |

## 4. Pure domain (`server/domain/bonus/`, injected clock)

```ts
export type BonusScheme = 'SPLIT_30_70' | 'FULL';
export type PartKind = 'DAY_30' | 'PASS';
export type PartState = 'PLANNED' | 'EARNED' | 'PAID' | 'CANCELLED';
export interface BonusTerms {
  readonly amountMinor: bigint;
  readonly scheme: BonusScheme;
}

export function resolveVacancyBonus(
  position: { amountMinor: bigint | null; scheme: BonusScheme | null },
  vacancy: { override: boolean; amountMinor: bigint | null },
): BonusTerms | null;
export function splitBonus(
  terms: BonusTerms,
): readonly { kind: PartKind; amountMinor: bigint }[];
export function nextVacancyChangeOn(
  lastApprovedAt: Date | null,
): KyivDate | null;
export function changeRefusal(
  facts: ChangeFacts,
  change: ProposedChange,
  clock: Clock,
): ChangeRefusal | null;
export function isRehireBlocked(
  formerEmployee: boolean,
  leftOn: KyivDate | null,
  addedOn: KyivDate,
): boolean;

export interface BonusFacts {
  readonly stage: Stage;
  readonly terms: BonusTerms | null;
  readonly ownerId: string;
  readonly ownerIsAdmin: boolean;
  readonly addedOn: KyivDate;
  readonly fixedOn: KyivDate;
  readonly acceptedOffer: { startOn: KyivDate; days: number } | null;
  readonly probation: {
    status: ProbationStatus;
    startDate: KyivDate;
    plannedEndDate: KyivDate;
    actualEndDate: KyivDate | null;
    closedAt: Date | null;
  } | null;
  readonly formerEmployee: boolean;
  readonly formerEmployeeLeftOn: KyivDate | null;
}
export function planPartWrites(
  facts: BonusFacts,
  existing: readonly PartRow[],
  clock: Clock,
): readonly PartWrite[];
export function payoutRefusal(
  part: PartRow,
  command: 'markPaid' | 'undoPaid',
  actorId: string,
): PayoutRefusal | null;
```

### 4.1 Rules

| Rule            | Definition (Kyiv calendar dates)                                                                                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Effective terms | override ? vacancy amount : position amount; scheme always the position's; either missing → none                                                                                                                                                                                  |
| Override        | allowed only while the position has a scheme (Q-292); it survives removal of the position amount. No position → none                                                                                                                                                              |
| Split           | `DAY_30 = total * 30 / 100` (floor), `PASS = total - DAY_30`. `FULL` → one `PASS`. Whole-dollar totals never round                                                                                                                                                                |
| Start           | probation start; before it, the accepted offer's confirmed start date                                                                                                                                                                                                             |
| `DAY_30` due    | `start + 30` (day 31). Equals `today - start >= 30` of the own pass right                                                                                                                                                                                                         |
| `PASS` expected | planned end date (before probation: `start + days - 1`)                                                                                                                                                                                                                           |
| `DAY_30` earned | `kyivDate(closedAt ?? now) >= start + 30` for `ACTIVE` and `FAILED`; `PASSED` and today `>= start + 30`                                                                                                                                                                           |
| `PASS` earned   | `PASSED` and today `>= start + 30`. An override pass before day 31 waits; the job earns both on day 31 (Q-286)                                                                                                                                                                    |
| `earned_on`     | `DAY_30`: `start + 30`. `PASS`: `actualEndDate` (BONUS-06, D191); if that is before day 31, `max(kyivDate(closedAt), start + 30)`. Never before `fixedOn` (launch day for filled rows, Q-285). Catch-up never uses the run date                                                   |
| Recipient       | the owner on the Kyiv day the part is earned: `from` of the first `application.owner_reassigned` dated after `earnedOn`, else `ownerId` (BONUS-04, D305). A `CANCELLED` part takes `ownerId`. The Admin check applies to that user (D51). A deactivated owner still earns (Q-288) |
| Expected date   | before first day it follows the offer date; after it only moves earlier (BONUS-10)                                                                                                                                                                                                |
| Rehire          | flagged and (`leftOn` null or `addedOn < leftOn + 12 months`) (Q-289). A later flag cancels unearned parts; clearing it revives them                                                                                                                                              |
| Change limit    | next vacancy change from `kyivDate(lastApproved) + 2 months` (day clamped to month end). Every approved vacancy change counts, including the first. Positions: no limit                                                                                                           |

### 4.2 State machine (branches of `planPartWrites`)

| Case                                        | `PLANNED`                   | Missing                                         | `CANCELLED`              | `EARNED`/`PAID` |
| ------------------------------------------- | --------------------------- | ----------------------------------------------- | ------------------------ | --------------- |
| No terms                                    | delete                      | —                                               | keep                     | keep            |
| Rehire blocked                              | cancel                      | —                                               | keep                     | keep            |
| Before accepted offer (incl. move back)     | delete                      | —                                               | delete not allowed; keep | keep            |
| `OFFER` accepted, `PROBATION`               | refresh date; earn when due | insert                                          | revive (undo)            | keep            |
| `PROBATION_PASSED`                          | earn                        | insert as earned                                | earn                     | keep            |
| `REJECTED`, `WITHDRAWN`, `PROBATION_FAILED` | earn if due, else cancel    | none; `FAILED` with due `DAY_30`: insert earned | keep                     | keep            |

- A `CANCELLED DAY_30` due before a fail becomes `EARNED` when the former-employee mark is cleared (D316). One cancelled on or after its due day under an Admin owner is never revived for a later owner.
- Pass undo (D283): an unpaid `PASS` part returns to `PLANNED` (Q-287, an exception to D307); `PAID` stays; a due `DAY_30` stays earned.
- Fail undo and rejection undo revive cancelled parts; a date already reached is earned at once.

## 5. Write paths

`fixedBonusFor(tx, vacancyId)`: read `app_setting` `FOR KEY SHARE`; not launched → three nulls; else `resolveVacancyBonus` + `bonus_fixed_at = now`.

| Path                                                               | File (`server/services/`)                        | Effect                                                                                                                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create, submit by position, routing, reactivate                    | `shared/insert-pipeline-application.ts` (hook 1) | current terms of the target vacancy                                                                                                                                                      |
| Clone suggestions                                                  | `clone-suggestion.ts`                            | none; adding goes through create                                                                                                                                                         |
| Move to another vacancy (vacancy delete)                           | `vacancy-delete.ts` `writeMoves` (hook 2)        | target vacancy terms and sync; sets `bonus_fixed_at` only if launched. **Terms stay when a part is already `EARNED` or `PAID`**, so a scheme change cannot pay more than one full amount |
| Offer accept and other offer outcomes                              | `shared/application-record-write.ts` (hook 3)    | sync → `PLANNED` appear                                                                                                                                                                  |
| First day, correction, pass, fail, no-show, probation undo         | same (hook 3)                                    | sync: dates, earn, cancel, revive                                                                                                                                                        |
| Move, force move, move back, reject, withdraw, undo of a rejection | `application-transition.ts` (hook 4)             | sync (force move cannot touch `PROBATION`)                                                                                                                                               |
| Early close at `NEW`/`IN_WORK`                                     | `shared/application-close-write.ts`              | none: no parts possible                                                                                                                                                                  |
| Owner reassign                                                     | `application-reassign.ts` (hook 5)               | sync **before** `setApplicationOwner`, so due parts go to the old owner                                                                                                                  |
| Offer expiry, hand-over, Team Lead change                          | —                                                | none                                                                                                                                                                                     |
| Deactivation, role removal                                         | —                                                | none; reassign first (hook 5). Earned parts stay                                                                                                                                         |
| Vertical transfer                                                  | `candidate-transfer.ts`                          | none; old parts keep the application's vertical                                                                                                                                          |
| Merge                                                              | `candidate-merge.ts`                             | none; parts key on the application                                                                                                                                                       |
| Former-employee flag set/clear                                     | `candidate-flag.ts`                              | none; the daily job syncs                                                                                                                                                                |
| Soft delete                                                        | `candidate-delete.ts`, `vacancy-delete.ts`       | none; no active application can be deleted. Parts stay in reports                                                                                                                        |
| Purge                                                              | not built                                        | keep parts and the anonymised stub (ARCH-04)                                                                                                                                             |
| Position change on a published vacancy                             | `vacancy-published-edit.ts`                      | none; new candidates read the new position (VAC-08)                                                                                                                                      |

Parts are synced under the existing row locks, in the same transaction.

## 6. Daily job `bonus-earn`

| Item        | Decision                                                                                                                                                                                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Route, cron | `/api/cron/bonus-earn`, `0 2 * * *` UTC in `vercel.json`; `runJob` + `drainDue`, `job_run`; 404 without the cron secret                                                                                                                                                                                |
| Selection   | due `PLANNED DAY_30`; `PLANNED` of a closed application; terms set and accepted offer or probation but no parts; `PLANNED PASS` of a passed probation with `expected_on <= today`; `PLANNED` of a flagged former employee; `CANCELLED DAY_30` of a cleared mark. Keyset by `application_id`, batch 500 |
| Unit        | one transaction per application                                                                                                                                                                                                                                                                        |
| Lock order  | candidate → vacancy (`FOR SHARE`) → application (`FOR UPDATE SKIP LOCKED`) → offer → probation → parts (same as the write shell)                                                                                                                                                                       |
| Idempotency | facts are re-read under lock; UQ `(application_id, kind)`; a second run writes nothing                                                                                                                                                                                                                 |
| Catch-up    | condition is `<= today`; `earned_on` is the due date                                                                                                                                                                                                                                                   |
| Race        | a user action holds the lock → job skips; the action syncs itself. No `application.version` bump                                                                                                                                                                                                       |

## 7. Amount changes

| Case                                            | Behaviour                                                                                                                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Admin                                           | row written `APPROVED` and applied in one transaction; open request → `SUPERSEDED` («Неактуальний»)                                                                                                                                              |
| Head Recruiter                                  | `PENDING`; amount only (scheme is the Admin's, BONUS-18). Current values apply                                                                                                                                                                   |
| Approve, position without bonus                 | Admin picks the scheme in the approve call                                                                                                                                                                                                       |
| Second open request                             | 409 `BONUS_REQUEST_PENDING`                                                                                                                                                                                                                      |
| Approve a stale request                         | current values ≠ `base_*` → 409 `BONUS_REQUEST_STALE`; Admin declines                                                                                                                                                                            |
| Concurrent direct edits                         | target row locked; body `expected` ≠ current → 409 `STALE_STATE`. No `version` bump                                                                                                                                                              |
| 2-month limit                                   | checked at request and again at approval → 409 `BONUS_CHANGE_TOO_SOON` with the next date                                                                                                                                                        |
| Position of the vacancy changes                 | override stays; scheme comes from the new position                                                                                                                                                                                               |
| `DRAFT`, `FILLED`, `CANCELLED`, deleted vacancy | 409 `VACANCY_NOT_OPEN` for everyone, Admin included; `OPEN`, `ON_HOLD` allow. Filling, cancelling or deleting a vacancy stores `SUPERSEDED` on its open request in the same transaction, decided by the acting user; a reopen does not revive it |
| Change that changes nothing                     | 409 `NOTHING_CHANGED`: same amount and scheme, `REMOVE` when already removed, `INHERIT` without an override                                                                                                                                      |
| Request that carries a scheme                   | 400 `SCHEME_NOT_ALLOWED`                                                                                                                                                                                                                         |
| Withdraw                                        | the author only, while `PENDING` (Q-294)                                                                                                                                                                                                         |
| Vacancy request, position without scheme        | 409 `POSITION_SCHEME_MISSING` (Q-292)                                                                                                                                                                                                            |
| Clone                                           | the vacancy override is not copied                                                                                                                                                                                                               |
| Admin queue                                     | list on «Бонуси» and a computed row in «Мої задачі»                                                                                                                                                                                              |
| Lock order                                      | vacancy (`FOR NO KEY UPDATE`) or position (`FOR NO KEY UPDATE`) → `bonus_change`                                                                                                                                                                 |

## 8. Authorization

### 8.1 Codes

| Code                            | Admin     | Head Recruiter | Recruiter  | Finance | Note                                                       |
| ------------------------------- | --------- | -------------- | ---------- | ------- | ---------------------------------------------------------- |
| `bonus.amount.read` **new**     | G         | V              | `ASSIGNED` | —       | position: Admin, HREC only                                 |
| `bonus.amount.request` **new**  | —         | V              | —          | —       |                                                            |
| `bonus.amount.decide` **new**   | G         | —              | —          | —       | aal2                                                       |
| `settings.bonus_schemes.manage` | G         | —              | —          | —       | direct position change                                     |
| `vacancy.bonus.update`          | G         | —              | —          | —       | direct vacancy change                                      |
| `bonus.read`                    | G         | V              | own        | G       | own = `recipient_id`, or application owner while `PLANNED` |
| `bonus.mark_paid` (and undo)    | G         | —              | —          | G       | aal2; not for own parts                                    |
| `bonus.payout_report.export`    | G         | V              | own        | G       | STAT-07                                                    |
| `candidate.bonus_flags.*`       | unchanged |                |            |         | former employee only                                       |

Remove: `vacancy.bonus_scheme.override`, `application.bonus_split.set`, `bonus.approve`, `bonus.hold`, `bonus.release`, `bonus.clawback.settle`, `bonus.adjust`, `bonus.self_referral.approve`, `bonus.payout_report.read`, `splitRecipientIds`. Resource `bonus_tranche` → `bonus_part`. Head HR, HR and Team Lead get no bonus code. Finance grants already need aal2 (D63).

Launch: `GET` and `POST /bonus/launch` need `settings.bonus_schemes.manage` (Admin, aal2).

Denied status follows `requirePermission`: no grant → 404; grant withheld for lack of aal2 → 401 `MFA_REQUIRED`; with a grant, an object outside the read scope → 404 and a visible object with a refused action → 403.

`audit_log` gets a row for every direct change, request decision, mark paid, undo and launch (launch: with the number of fixed applications).

### 8.2 Leak control

| Channel                                          | Rule                                                                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card, board, list, vacancy and position payloads | **no bonus field**; separate endpoints only                                                                                                                                              |
| Events                                           | every bonus event is `sensitivity = 'BONUS'`; `appendEvent` enforces it                                                                                                                  |
| Candidate history, search, notifications         | keep the `GENERAL` filter                                                                                                                                                                |
| Vacancy history (BONUS-16, BONUS-17)             | adds `vacancy.bonus_changed` of this vacancy for `bonus.amount.read` holders, and `bonus.change_*` of this vacancy only for `bonus.amount.request` or `.decide` holders; filtered in SQL |
| Realtime                                         | existing `application`/`vacancy` change rows, no payload; Finance stays excluded                                                                                                         |
| Finance DTO and CSV                              | name, candidate number; no contacts, salary, card or vacancy link (D21). The `GET /bonus/parts` DTO for Finance carries no candidate, application or vacancy id and no link              |
| `GET /applications/{id}/bonus`                   | Finance 404. `parts[]` filtered with the `bonus_part` scope. `terms` only for Admin, the Head Recruiter of the vertical and the current owner                                            |
| `pendingChange`, `nextChangeFrom`                | only for holders of `bonus.amount.request` or `bonus.amount.decide`                                                                                                                      |
| `GET /bonus/changes`                             | the `ASSIGNED` scope is excluded                                                                                                                                                         |
| Audit viewer, logs                               | Admin only; no amounts in pino                                                                                                                                                           |
| Out of scope                                     | 404; a readable application without bonus rights is also 404 on the bonus route                                                                                                          |

### 8.3 Events

`position.bonus_changed`, `vacancy.bonus_changed`, `bonus.change_requested`, `.change_approved`, `.change_declined`, `.change_withdrawn`, `bonus.parts_created`, `.earned`, `.cancelled`, `.restored`, `.paid`, `.payment_undone`, `.launch_applied` (names as in the stories; all `BONUS`). Payloads carry recipient IDs for Phase 5 notifications; the undo reason is `entity_event_pii`.

## 9. Launch (BONUS-21)

Amounts are unknown at migration time, so this is a one-time Admin action, not a migration.

| Step            | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before launch   | new applications stay unfixed (`bonus_fixed_at` null)                                                                                                                                                                                                                                                                                                                                                      |
| Preview         | counts per position; positions **without** amount highlighted                                                                                                                                                                                                                                                                                                                                              |
| Apply (confirm) | 1. lock the rows in work (candidate, vacancy, application, in this order); 2. `app_setting` `FOR UPDATE`; 3. select the rows to fill again in a new statement; 4. set `bonus_launched_at`; fix every non-deleted `NEW`..`PROBATION` row with its vacancy terms (null stays null, fixed). A one-time deadlock with a concurrent write rolls the whole attempt back and the job retries it; this is accepted |
| After           | 409 `BONUS_ALREADY_LAUNCHED`; finished applications untouched                                                                                                                                                                                                                                                                                                                                              |
| Parts           | the response is followed by the job (same selection) for accepted offers and probations                                                                                                                                                                                                                                                                                                                    |

`GET` and `POST /bonus/launch` are gated as in §8.1. The apply writes an `audit_log` row with the count.

Dev and perf seeds set `bonus_launched_at` and fixed terms.

## 10. API (`/api/v1`, Zod, OpenAPI)

`Money` = integer minor units (string in JSON, as existing money), multiple of 100.

| Route                               | Input                                                                                                                               | Output / errors                                                                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /bonus/positions`              | `verticalId?`                                                                                                                       | positions with `amountMinor`, `scheme`, `pendingChange`; 404 without the grant                                                                   |
| `POST /bonus/changes`               | `target{type,id}`, `mode`, `amountMinor?`, `scheme?`, `reason`, `expected{override,amountMinor,scheme}`; `Idempotency-Key`          | 201 change (`PENDING` or `APPROVED` by caller's right); 400, 403, 404, 409 §7                                                                    |
| `GET /bonus/changes`                | `status?`, `cursor`                                                                                                                 | page; scope: Admin all, HREC vertical; no `ASSIGNED`                                                                                             |
| `POST /bonus/changes/{id}/approve`  | `scheme?`                                                                                                                           | change; 400 `scheme_required`, 409 `BONUS_REQUEST_DECIDED`/`STALE`, `BONUS_CHANGE_TOO_SOON`                                                      |
| `POST /bonus/changes/{id}/decline`  | `reason`                                                                                                                            | change; 409 `BONUS_REQUEST_DECIDED`                                                                                                              |
| `POST /bonus/changes/{id}/withdraw` | —                                                                                                                                   | change; 403 not the author; 409 `BONUS_REQUEST_DECIDED`                                                                                          |
| `GET /vacancies/{id}/bonus`         | —                                                                                                                                   | `terms`, `source` (`POSITION`,`VACANCY`,`REMOVED`,`NONE`), `nextChangeFrom`, `pendingChange`; `nextChangeFrom` and `pendingChange` per §8.2; 404 |
| `GET /applications/{id}/bonus`      | —                                                                                                                                   | `terms`, `parts[]` filtered per §8.2; 404 (Finance included)                                                                                     |
| `GET /bonus/parts`                  | `state?`, `recipientId?`, `verticalId?`, `payoutMonth?`, `cursor`, `limit≤50`                                                       | rows + totals per state; 404 without the grant; Finance DTO per §8.2                                                                             |
| `POST /bonus/parts/mark-paid`       | `partIds[1..200]`, `payoutMonth?` (`YYYY-MM`, default Kyiv month, not before the month of any `earned_on`, at most next month); key | updated rows; all or nothing; 404, 403 `SELF_BENEFIT_FORBIDDEN`, 409 `INVALID_TRANSITION`/`STALE_STATE`                                          |
| `POST /bonus/parts/undo-paid`       | `partIds`, `reason`; key                                                                                                            | same errors                                                                                                                                      |
| `GET /bonus/parts/export`           | list filters                                                                                                                        | CSV; 400 `TOO_MANY_ROWS` above 10 000; audited                                                                                                   |
| `GET`, `POST /bonus/launch`         | `POST` `{confirm: true}`                                                                                                            | counts; 404 without the grant, 409 `BONUS_ALREADY_LAUNCHED`                                                                                      |

### CSV

| Item      | Rule                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encoding  | UTF-8 with BOM, CRLF                                                                                                                                    |
| Separator | `;`, decimal comma, dates `dd.MM.yyyy`, month `MM.yyyy`                                                                                                 |
| Quoting   | every field quoted, `"` doubled                                                                                                                         |
| Formulas  | a text field whose first character, or first one after leading whitespace, is `=`, `+`, `-`, `@`, or that starts with tab, CR or LF, gets a leading `'` |
| Columns   | recruiter, candidate, candidate number, position, vacancy (with number), part, amount USD, earned date, state, payout month (Q-293)                     |
| Purged    | candidate = «Кандидат №N (видалено)»                                                                                                                    |

### Errata, slice b

| Point                                 | As built                                                                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /vacancies/{id}/bonus`           | adds `editing` (stored override and amount for `expected`, position scheme, correction window, next date after a save), only with `nextChangeFrom` |
| `POST /bonus/changes`, target vacancy | `expected.scheme` is null; the service checks the right after the scoped read, so another vertical answers 404 (story BONUS-16-1)                  |
| Superseding an open request           | built in slice c1                                                                                                                                  |

### Errata, slice c1

| Point                                  | As built                                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Superseding                            | the direct change marks the row `SUPERSEDED`; no event type of its own, `supersededChangeId` is in the payload of `*.bonus_changed` |
| Vacancy request and position scheme    | a changed position scheme does not make the request stale; override and own amount do                                               |
| Task row in «Мої задачі»               | built in slice c2: kind `BONUS_REQUEST`, decide holders, open requests only                                                         |
| `GET /bonus/changes`                   | `requestsOnly=true` (slice c2) leaves out direct Admin changes for the «Запити» block                                               |
| Change DTO                             | adds `declineReason`; the list adds vertical, target name, author name, `own`, base values                                          |
| Queue order                            | `requested_at DESC NULLS LAST, id`, as `bonus_change_pending_idx`; no new index, the table stays very small                         |
| Draft vacancy close or delete          | no hook: a draft cannot hold a request                                                                                              |
| `vacancy.bonus_changed` of an approval | no reason: assigned Recruiters read it; the reason stays in `bonus.change_requested` and the audit row                              |
| Direct change                          | `requested_by = decided_by` and `requested_at = decided_at`; only such a row has the 24 h correction                                |

### Errata, slice c2

| Point                    | As built                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| «Запити» block           | Admin: open requests; Head: all requests of the own vertical without direct changes; hidden when empty (no approved text); Head sees open rows first and 5 rows before «Показати ще» |
| Old and new value        | shown as `old → new`, amounts without a scheme                                                                                                                                       |
| Vacancy history rows     | composed from the approved texts: «Запит на зміну бонусу» alone or with «: затверджено», «: відхилено», «: відкликано»                                                               |
| Decisions                | only on «Бонуси»; the vacancy block shows the status and, for the author, the withdrawal                                                                                             |
| Request dialog of a Head | no scheme field and no «next change» line; every choice submits with «Запропонувати суму»                                                                                            |
| Live updates             | vacancy requests refresh through the vacancy change row; position requests emit none and are not live                                                                                |
| `GET /bonus/changes`     | without the request right, a `decide` right withheld for lack of aal2 answers 401 `MFA_REQUIRED`                                                                                     |
| Audit field `changeId`   | no Ukrainian label                                                                                                                                                                   |

### Errata, slice g1

| Point                        | As built                                                                                                                                              |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bonus.read`, scope own      | `EARNED`, `PAID`, `CANCELLED` by `recipient_id` in any vertical; `PLANNED` by the current owner inside the role vertical; `can()` has the same rule   |
| `GET /bonus/parts` filters   | adds `positionId` (STORY-BONUS-14-1); `recipientId` means the recipient, or the owner while `PLANNED`; an own-only viewer asking for another gets 404 |
| Default states               | `PLANNED` and `EARNED`; every state when `payoutMonth` is given                                                                                       |
| Totals                       | every filter except `state`, so the four totals stay while the list shows some states                                                                 |
| Order                        | `earned_on`, else `expected_on`, ascending, then `id`; no new index, about 20 ms per statement at 20 000 parts                                        |
| `link`                       | present only when the viewer can open the application and the candidate is not deleted; `vacancyId` null without `vacancy.read`                       |
| Grouping per recruiter       | not in the API; slice g2 groups or filters by `recipientId`                                                                                           |
| Application bonus, who reads | Admin, Head Recruiter of the vertical, the current owner, or a reader of the application who has a visible part; others 404                           |

## 11. UI and performance

| Screen                  | Decision                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| Amounts menu «Бонуси»   | `/settings/bonuses`: Admin edits and decides; Head Recruiter sees own vertical and requests                |
| Vacancy card            | bonus block + dialog, `next/dynamic`, mounted only with the grant. **Form unchanged** (D114), 1.1 kB stays |
| Candidate card          | `next/dynamic` block, mounted only with `bonus.read`; no schema or date library in the page chunk (185 kB) |
| «Статистика» → «Бонуси» | own bonuses, payouts, export (Q-104); Finance lands here                                                   |

| Query                      | Shape                                                                                     | Budget                  |
| -------------------------- | ----------------------------------------------------------------------------------------- | ----------------------- |
| Parts list                 | one join (part, application, candidate, vacancy, position, user), keyset + 1 totals query | < 150 ms                |
| Application, vacancy bonus | by primary key / UQ                                                                       | < 100 ms                |
| Hooks in transitions       | one facts query; early exit without terms                                                 | mutation stays < 120 ms |
| Mark paid, 200 rows        | set-based `UPDATE`; events need a batch insert                                            | < 120 ms                |

- Query keys under `bonus.*`; mutations invalidate them; no optimistic update for money.
- Totals read `bonus_part` directly (about two rows per hire). Pre-aggregation, if needed, belongs to the statistics ADR (PERF-05).

## 12. Slices (letters follow the stories; each ≤ about 400 changed lines)

| Slice (4.1x) | Content                                                                 | Migration | After  | Parallel group |
| ------------ | ----------------------------------------------------------------------- | --------- | ------ | -------------- |
| a1           | codes, bonus event schemas (`server/events/bonus.ts`), remove old codes | —         | —      | A              |
| a2           | domain: terms, split, limit, rehire                                     | —         | —      | A              |
| d1           | domain: `planPartWrites`, payout rules                                  | —         | a2     | B              |
| a3           | schema, direct Admin position change, list API                          | 0051      | a1, a2 | B              |
| a4           | UI: amounts menu                                                        | —         | a3     | C              |
| b            | vacancy amount: direct change, 2-month limit, history, card block       | —         | a3     | D              |
| d2           | application terms: columns, guard, hooks 1 and 2, seed                  | 0052      | a3     | C              |
| c1           | requests: create, approve, decline, withdraw API; task row              | —         | b      | E              |
| c2           | UI: request and queue                                                   | —         | a4, c1 | F              |
| e            | parts table, repository, `syncBonusParts`, hooks 3 – 5                  | 0053      | d1, d2 | E              |
| f            | job, cron, launch action and its screen                                 | —         | c2, e  | G              |
| g1           | scoped parts list and application bonus API                             | —         | e      | G              |
| g2           | UI: cards, «Статистика» → «Бонуси»                                      | —         | g1     | H              |
| h1           | mark paid and undo API                                                  | —         | g1     | H              |
| h2           | UI: selection, dialogs, Finance menu                                    | —         | g2, h1 | I              |
| i            | CSV export API and button                                               | —         | h2     | J              |

Sequential: migration journal and `schema.ts` (a3 → d2 → e), `messages/uk.json` (UI slices), generated OpenAPI/Postman (regenerate after each API merge). `security-engineer`: a1, a3, b, c1, f, g1, h1, i. `performance-engineer`: e, g1 – i.

## 13. Test plan

| Level       | Cases                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | 100 % branches of `domain/bonus`; split sums; the 17 rows of STORY-BONUS-07-1; 30-day term; DST dates; month-end + 2; each row of §4.2          |
| Integration | each path of §5; guards reject direct SQL; job twice = same rows; missed days; job vs fail and vs reassign; launch once and vs a concurrent add |
| Authz       | allowed + denied per §8.1 row; snapshots: no bonus key for TL, HR, Head HR in card, history, vacancy, board                                     |
| E2E, Newman | amount → add → accept → first day → day 31 → pass → paid → undo → CSV; request approve/decline                                                  |
| CSV         | BOM, `;`, injection strings, Ukrainian letters                                                                                                  |

## 14. Risks

| Risk                                                                   | Mitigation                                 |
| ---------------------------------------------------------------------- | ------------------------------------------ |
| A late «Не пройдено» click counts days the person did not work         | earned is final (D307); tasks remind daily |
| Launch: people past day 30 get «Зароблено» at once, maybe already paid | Finance marks them paid                    |
| Launch before amounts are filled fixes «no bonus» for ever             | preview highlights gaps; confirm step      |
| A new write path skips the sync                                        | job self-heal; integration test per path   |
| Daily job failure                                                      | `job_run`, catch-up, idempotent            |

## 15. Owner answers

Q-285 – Q-295 and the 24-hour correction are approved (D313 – D318).

24-hour correction (slice b): only an Admin, only the latest approved change of the vacancy made by an Admin, within 24 hours of `decided_at`; the row has `corrects_id` pointing to it; the limit keeps counting from the first change of the chain; the window is not extended by a correction.

## 16. Consequences

Superseded, not to be built:

| Dropped                                                                                                   | Where                       |
| --------------------------------------------------------------------------------------------------------- | --------------------------- |
| Tables `bonus_scheme`, `bonus_snapshot`, `bonus_tranche`, `payout_period`, `fx_rate`                      | `docs/erd.md` §1.4          |
| Vertical and global default schemes; vacancy scheme override; `bonus_currency`, `bonus_amount_changed_at` | `docs/erd.md`               |
| `candidate.referrer_user_id`, self-referral, splits, adjustments, approval, hold, clawback                | ERD, `authz-matrix.md` §2.4 |
| `stat_bonus_monthly`                                                                                      | ADR-008                     |
| Snapshot at offer acceptance; fixing at vacancy opening (D121)                                            | PRD history                 |
| Sourcer 180-day takeover; `app_setting.sourcing_ownership_window_days` stays unused                       | D51, Q-45                   |

After acceptance, update `docs/erd.md`, `docs/authz-matrix.md`, `vacancyRewardChangeAllowed` references and ADR-008.

### Owner decisions of 2026-12-29

| Rule             | As built                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own pass         | the current owner cannot pass or override-pass the own application: 403 `SELF_BENEFIT_FORBIDDEN` under the row lock, the card does not offer the action; an Admin may (`isOwnPass`)                                                   |
| Automatic rehire | an earlier application of the candidate (merged ones included) with a `PASSED` or `FAILED` probation whose actual end is on or before the day of adding counts as the former-employee mark with that date; derived in the facts query |
