# Security review: C1 candidates schema (C1-SCHEMA-SEC)

- **Date:** 2026-11-30 · **Reviewer:** security-engineer · **Reviewed:** `b96e6ba` (`phase-2-candidates`)
- **PRD:** CAND-01..06, VIS-01, ARCH-03, D20, D138-D148 · **Design:** ADR-021

## STATUS: CHANGES REQUIRED

One blocking item (Low severity; blocks only as an ADR-021 deviation). No blocking defect in migration `0017`.

## Blocking

### B-1 (Low) Perf seed phones leave the ADR-021 fictional block

- **Where:** `server/db/seed/perf.ts:33,301`; `server/db/seed/candidates.ts:61`; ADR-021 L271.
- **Scenario:** `CONTACT_OFFSET + i` (10000..59999) gives `+380670010000`..`+380670059999`. ADR-021 allows `+38067 000 xx xx` only. 067 is a live operator code, so plausible names are stored with numbers that can belong to subscribers.
- **Evidence:** read from the code; `candidates-plans.test.ts:52` searches `380670034567`. The synthetic-contact test (`candidates-seed.test.ts:185`) covers the demo seed only.
- **Fix:** 50k numbers cannot fit the block. Give the perf seed a non-dialable pattern (for example unassigned `+38000NNNNNNN`), update L52 of the plan test, assert the pattern there, and add an ADR-021 erratum. The 5-digit handle and slug suffixes go in the same erratum.

## Checks

| #                       | Result                 | Evidence                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 RLS, grants           | Pass                   | RLS on all four tables. No policy needed: `app_rw` has BYPASSRLS (project convention) and SELECT only. `anon`, `authenticated`: 42501 on schema `app`; `app_purge`: 42501 on the table. No default grants apply to objects owned by `app_migrator`. `service_role` and hosted default privileges reviewed by reading only (role absent in the test DB)                                                           |
| 2 SECURITY DEFINER      | Pass                   | Owner `app_migrator` (not superuser), `search_path = pg_catalog, pg_temp`, qualified names, EXECUTE for the owner only. As `app_rw`: direct call, attaching it to a temp table, and `FOR SHARE` all 42501. With simulated C4 grants: unknown and foreign id give the same `P0001` with no detail; a temp table `candidate` does not shadow. Residual: a lock wait on a foreign row is a weak timing signal (N-5) |
| 3 `search_path`         | Pass                   | `set_config(…, true)` is transaction-local; `migrate.ts` runs all in one transaction, so a failure rolls it back; restored at L296. Failure path by reading only                                                                                                                                                                                                                                                 |
| 4 Triggers, concurrency | Pass at READ COMMITTED | Both race orders refuse the loser. No code sets another isolation level. See N-1..N-4. Append-only and no-truncate hold, owner included                                                                                                                                                                                                                                                                          |
| 5 PII, purge, FKs       | Pass                   | 22 tags equal ERD §3.8 and the DB comments. FKs RESTRICT: purge keeps the stub row, so nothing blocks it. Reasons and comments only in `entity_event_pii` (and `candidate.delete_reason`, purged)                                                                                                                                                                                                                |
| 6 Seeds                 | Pass except B-1        | Both call `parseLocalDatabaseTargets` + `assertDisposableLocalData`. Perf seed refused `NODE_ENV=production`, `APP_ENV=production`/`preview`, hosted migration URL. No credentials. Residual: an empty hosted DB behind a loopback tunnel passes (inherited, N-8)                                                                                                                                                |
| 7 Search columns        | Pass by design         | Contacts are only in `search_contacts`. SELECT is table-wide, so the column gives separation, not enforcement: scope is the repository's duty                                                                                                                                                                                                                                                                    |

## Non-blocking

| ID   | Sev    | Item                                                                                                                                                                                        | Recommendation                                                                                    |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| N-1  | Medium | `candidate_vertical_guard` fails at REPEATABLE READ: transfer after a concurrent insert commits; 1 mismatched active row. Same with a SERIALIZABLE transfer against a READ COMMITTED insert | Transfer and T01 stay at READ COMMITTED, pinned by a test                                         |
| N-2  | Medium | The insert trigger ignores `deleted_at`: an application on a deleted candidate is accepted, also when racing a delete (pre-review test 54)                                                  | C4/C7 lock and recheck the candidate; or the trigger also refuses deleted, purged and merged rows |
| N-3  | Medium | Two concurrent T01 that also update `candidate.last_activity_at` deadlock (40P01): both hold FOR SHARE                                                                                      | C4 takes `FOR NO KEY UPDATE` on the candidate before the insert                                   |
| N-4  | Low    | Reopening a closed application after a transfer is not checked (matches ERD; no such transition exists)                                                                                     | Never add a terminal-to-active update or restore without the vertical check                       |
| N-5  | Low    | The definer trigger locks before it compares, so an unscoped insert can wait on a foreign row                                                                                               | Scoped read first (write order step 2)                                                            |
| N-6  | Low    | DB CHECK does not force `tags`, `portfolio_urls`, `delete_reason` empty on purge (matches ERD); a purged row with all three was accepted                                                    | Phase 5 purge test checks every `candidatePiiColumns` entry                                       |
| N-7  | Low    | `routed_from_application_id` may point at another candidate's application; accepted in the probe                                                                                            | C4 and Phase 3 service check                                                                      |
| N-8  | Low    | Guard cannot see an empty hosted DB behind a tunnel                                                                                                                                         | Runbook: no tunnel while `.env` is local                                                          |
| N-9  | Low    | `application.delete_reason` is free text outside the purge map (ADR: no PII)                                                                                                                | Decide before its first writer: enum, or add to the purge map                                     |
| N-10 | Low    | CHECK and unique errors carry the row or key in `detail`, seen with a phone number; Drizzle messages embed parameters. The hosted Postgres log may hold them                                | Log through `pgErrorInfo` only (SQLSTATE, constraint); validate before the write                  |
| N-11 | Low    | No explicit REVOKE for client roles on the new sequence and functions                                                                                                                       | Add in the next migration; `service_role` in the test setup                                       |

## The fullstack engineer must respect

1. Contacts and `search_contacts` never selected or matched without `candidateContactsWhere`; no `select *` on `candidate`.
2. Write order of ADR-021; scoped read before any insert that fires the trigger.
3. T01, transfer, delete and merge: READ COMMITTED, `FOR NO KEY UPDATE` on the candidate first, then recheck `deleted_at`, `purged_at`, `merged_into_id`, vertical (N-1..N-3).
4. Map `CANDIDATE_VERTICAL_MISMATCH` without saying whether the row exists; unique violations to `HIDDEN` (N-10 of the pre-review).
5. Grants per column: never `public_no`, `created_*`, `purged_*`. C4 adds EXECUTE on `stage_rank`.
6. `search_*` written in the same statement as their sources; `portfolio_urls` `https:` only (Zod is the only check).
7. Copy `team_lead_id` and `position_id` from the vacancy row, never from input: `team_lead_id` drives the TL scope and has no FK to the vacancy.

## Verification

| Command                                                                                  | Result               |
| ---------------------------------------------------------------------------------------- | -------------------- |
| `vitest run --project integration` on `candidates-schema`, `candidates-seed`, `database` | 3 files, 99 passed   |
| `vitest run --project unit` on `candidate-search`, `vacancy-author`                      | 2 files, 77 passed   |
| Ad hoc probe in a throwaway database on the test server (dropped)                        | results quoted above |

Not run: `candidates-plans.test.ts` (perf gate), hosted Supabase, injected mid-migration failure.

## Re-review 2026-12-01 (C1-SEC-REREVIEW, head `5f3c347`)

### STATUS: APPROVED for the schema slice alone (conditions for C4 below)

`app_rw` holds SELECT only on the four tables (`0017:304`), so no application write path exists in this slice. Nothing found blocks the merge. Read only: no tests run.

| Finding                              | State          | Proof (test body read)                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-1 perf phones                      | CLOSED         | `perf.ts:327-332` writes `+38000NNNNNNN`; `candidates-plans.test.ts:151-158` selects every non-purged row that fails the phone, email, handle and LinkedIn regexes and expects none. ADR-021 erratum "Perf contacts". `38000` is undialable because a Ukrainian national number never starts with 0 (trunk prefix).                                               |
| N-1 REPEATABLE READ miss             | PARTIAL        | ADR condition only (ADR errata, "Condition C4, C7"). The pinning test is not written; no code sets another isolation level. Due with C4.                                                                                                                                                                                                                          |
| N-2 application on a gone candidate  | CLOSED         | `0017:209-218` (`available`, after the vertical compare). Tests `candidates-schema.test.ts` "refuses an application on a %s candidate" (deleted, purged, merged; insert and `candidate_id` update; foreign candidate still gets MISMATCH) and the insert/delete race, which expects `CANDIDATE_NOT_AVAILABLE` when the delete commits first and `done` otherwise. |
| N-3 T01 deadlock                     | OPEN (C4)      | ADR condition; deadlock test required at C4.                                                                                                                                                                                                                                                                                                                      |
| N-4 reopen or restore after transfer | OPEN, Low      | Restore exists for candidates and vacancies only (PRD L320); no application restore. Trigger fires on `candidate_id, vertical_id` only.                                                                                                                                                                                                                           |
| N-5, N-7, N-10                       | OPEN (C4)      | Writer rules; no writer yet.                                                                                                                                                                                                                                                                                                                                      |
| N-6 purge CHECK gaps                 | OPEN (Phase 5) | `0017:110` unchanged; the test (`:239`) covers `purged_at` and search columns only.                                                                                                                                                                                                                                                                               |
| N-8 tunnel to hosted DB              | OPEN           | Runbook item.                                                                                                                                                                                                                                                                                                                                                     |
| N-9 `application.delete_reason`      | OPEN           | `application_soft_delete_chk` demands it; no writer; decide before C4/Phase 5.                                                                                                                                                                                                                                                                                    |
| N-11 client-role grants              | CLOSED         | `0017:288-299`; the test (`:166-197`) sets default privileges for `anon`, `authenticated`, `service_role`, migrates, then expects an empty `aclexplode` for four tables, the sequence and three functions.                                                                                                                                                        |

### Focus answers

- **Composite FKs (D144):** `application_vacancy_vertical_fk` and `application_position_vertical_fk` (`0017:160-161`) pin the application vertical to the vacancy and the position. The trigger pins it to the candidate. All three agree, so cross-vertical rows are impossible at the DB.
- **Position and team lead copy (not enforced in DB):** `application.position_id` and `team_lead_id` are not tied to the vacancy row. No path allows a mismatch today (no INSERT grant). The vacancy position is editable in DRAFT only (`vacancy-draft.ts:255`). Impact of a wrong copy stays inside one vertical: a wrong `position_id` evades `application_active_in_group_uq` (two active applications in one routing group), a wrong `team_lead_id` shows the candidate to the wrong TL (the TL arm also filters `vertical_id`, so no cross-vertical leak). Not needed to merge. It is a gate for the C4 migration that grants INSERT: add a BEFORE INSERT/UPDATE trigger that compares `position_id` and `team_lead_id` (IS NOT DISTINCT FROM) with the vacancy row, with a denied test. The current test name "pins the vertical to the vacancy and the position" is misleading: it proves the position vertical only.
- **TL staleness (Low, C4):** `setVacancyTeamLead` (`vacancy-team-lead-set.ts:60-66`) moves null to a lead once. Applications created before that keep `team_lead_id` null. The TL sees too little, not too much. C4 must backfill them in the same transaction.
- **SECURITY DEFINER:** owner `app_migrator`, `search_path = pg_catalog, pg_temp`, qualified names, PUBLIC and client roles revoked (`0017:203,286-301`). `candidate_vertical_guard` is invoker and needs only the SELECT that `app_rw` holds. CLOSED.
- **RLS and Data API:** RLS enabled on all four tables; no client-role grants; `app_rw` bypass is the project convention. Closed.
- **Append-only and purge:** transfer table has update, delete and truncate triggers (`0017:244-250`), tested for all roles. Purge columns tagged, mirrored by a test.
- **Seeds:** headcount bump (`candidates.ts:802-818`) only raises `headcount`, runs after `assertDisposableLocalData` (`:743`), is covered by `candidates-seed.test.ts:136`. CLOSED. It does not bump `vacancy.version`: seed only, acceptable. No logging of PII (`console.info/error` carry fixed text).

### New findings

| #   | Sev | Item                                                                                                                                                                                        |
| --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-1 | Low | Demo seed keeps `+38067 000 xxxx` (`candidates.ts:62`, test `candidates-seed.test.ts:233`). 067 is a live operator code and the sub-range is not proven unassigned. Use `+38000` there too. |
| R-2 | Low | The N-11 test creates `service_role` with `create role`; roles are cluster-wide and survive the dropped database, so the shared test server keeps it. Test hygiene only.                    |

Verdict: APPROVED to merge the schema slice. Gate for C4: position and team-lead trigger, N-1 pin test, N-3 deadlock test, N-5, N-7, N-9, TL backfill.
