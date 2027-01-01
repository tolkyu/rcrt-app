# ADR-033: Statistics, phase 4.2

- **Status:** Accepted. §2 approved by owner 2026-12-29 (D325).
- **Date:** 2026-12-29
- **PRD:** STAT-01..09, UI-01, VIS-02/03, PERF-01/02/04/05, D308, D310
- **Stories:** [phase-4-2.md](../stories/phase-4-2.md) (definitions of the numbers)
- **Replaces:** the statistics parts of [ADR-008](008-aggregates-dashboard-statistics.md)

## 1. Context

| Fact (code today)                                  | Effect                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| No `stat_*` table, no `stats.record`, no reconcile | ADR-008 §"Daily statistics tables" was never built                   |
| Funnel by cohort (D60), distinct people            | Daily sums cannot give them                                          |
| Credit by event day (Q-296)                        | A reassignment would not move a sum, but filters and names need rows |
| «Current truth»: undo, delete, correction          | Sums need dirty-day recompute                                        |
| Perf seed (PERF-01)                                | 50k candidates, about 65k applications, 200k events, 10 verticals    |

## 2. Decision: data source

| Option                          | Exact | Work                                                                         | Speed at PERF-01                    |
| ------------------------------- | ----- | ---------------------------------------------------------------------------- | ----------------------------------- |
| **A. Live indexed SQL**         | yes   | queries + indexes                                                            | month, quarter: good; year: at risk |
| B. Daily sum tables (ADR-008)   | no    | 4 tables, deltas on about 20 write paths, dirty days, job; funnel still live | good for sums only                  |
| C. One fact row per application | yes   | 1 table, sync on write paths, rebuild job                                    | good                                |

**Choose A.** C is the only fallback. B is dropped.

**Approved by owner 2026-12-29 (D325)** (deviation from the earlier PERF-05 text and CLAUDE.md §2 «Aggregates»). The question asked:

> «Пропоную рахувати статистику прямо з робочих даних, без окремих щоденних підсумкових таблиць: так простіше й цифри завжди точні, а якщо замір на великому тестовому наборі не вкладеться в норму швидкості, додамо підсумкову таблицю — погоджуєте?»

| Gate         | Rule                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Budget       | each statistics endpoint P95 < 150 ms server time on the perf seed: Admin, all verticals, «Квартал». «Рік» all verticals < 400 ms (skeleton shown). The «Рік» value is new and belongs to the question above |
| Evidence     | **nothing is measured yet**; figures in §3 are estimates. Each slice adds `EXPLAIN (ANALYZE, BUFFERS)` of its queries to the hand-back                                                                       |
| Seed         | 4.2a extends the perf seed: sent and accepted offers, reviewed polygraphs, passed probations, reassignments, TL decisions. Without them the measurement is empty                                             |
| Over budget  | 1) covering index; 2) table `statistics_application_fact` (one row per application: first submission, first held TL interview, first offer) by a new ADR. API and DTOs stay                                  |
| Likely first | «Час на етапі» for «Рік» (window over all stage events)                                                                                                                                                      |
| Unchanged    | `vacancy_stage_count` (ADR-008) and `bonus_part` totals (ADR-032 §11)                                                                                                                                        |

No server cache (`unstable_cache`, Redis). Scoped data is computed per request.

## 3. Queries

Common to all:

- One SQL statement per block; current and comparison period in one pass with `count(…) filter (…)`.
- Predicate: `application.deleted_at is null and (candidate.deleted_at is null or candidate.purged_at is not null)`. A candidate delete does not set `application.deleted_at`; a purged candidate keeps `deleted_at` and stays counted.
- Application, vertical, position, Team Lead filters: columns of `application`.

| #   | Block                                            | Shape                                                                                                                                                                   | Index                                                                                 | Rows read: month / year, all verticals     |
| --- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------ |
| Q1  | Card «Додано», options                           | `application` by `created_at`, `source_type <> 'ROUTED'`; `count(distinct candidate_id)`                                                                                | N1                                                                                    | 11k / 65k                                  |
| Q2  | Cards hired, passed                              | `probation` by `start_date`; `status='PASSED'` by `actual_end_date`; PK joins                                                                                           | N7, N8                                                                                | < 1k / < 6k                                |
| Q3  | Funnel                                           | Q1 base → later applications of the candidate (lateral) → `max(max_stage_reached)` per candidate → count per rank                                                       | N1, `application_candidate_idx`                                                       | 6k / 65k + one probe each                  |
| Q4  | Submit, interview, offer (counts and «Час до …») | first stage entry with rank ≥ 3 (`not exists` earlier); first `COMPLETED` TL interview; first `offer.sent_at`                                                           | `entity_event_type_idx`, `entity_event_application_idx`, `interview_calendar_idx`, N5 | 10k / 70k events                           |
| Q5  | «Час на етапі»                                   | stage events of applications that left a stage in the period; `lead()` per application                                                                                  | same as Q4                                                                            | 30k / 200k                                 |
| Q6  | «Середній час найму»                             | `probation` → `application` → `vacancy.opened_at`; `greatest(0, start_date - opened_at Kyiv date)`                                                                      | N7, PKs                                                                               | < 1k / < 6k                                |
| Q7  | Month bars                                       | Q1 and Q2 grouped by Kyiv month, 12 months                                                                                                                              | N1, N7                                                                                | 65k always                                 |
| Q8  | Sources ring                                     | Q2 grouped by `candidate.source_channel`                                                                                                                                | N7                                                                                    | < 1k / < 6k                                |
| Q9  | Recruiter table                                  | `union all` of (metric, credited recruiter, candidate) from Q1, Q2, Q4, Q10–Q12 → `group by recruiter`                                                                  | all of the above                                                                      | 25k / 150k                                 |
| Q10 | Accepted by TL                                   | `application` by `tl_decided_at`                                                                                                                                        | N2                                                                                    | 3k / 20k                                   |
| Q11 | Interviews, no-shows, polygraph, offers accepted | `interview` by `scheduled_at`; `polygraph` `PASSED`/`FAILED` by `reviewed_at`; `offer` `ACCEPTED` by `accepted_at`                                                      | `interview_calendar_idx`, N4, N6                                                      | < 5k / < 30k                               |
| Q12 | Rejection reasons                                | `stage='REJECTED' and not routed` by `closed_at`, `group by closed_reason_code`                                                                                         | N3                                                                                    | 5k / 40k                                   |
| Q13 | «Хто кого привів»                                | keyset `(created_at desc, id desc)`, 51 rows, joins candidate, vacancy, position, users; `probation` by UQ                                                              | N1                                                                                    | 51 (more when the recruiter filter is set) |
| Q14 | Team Leads                                       | Q10 + declines (`closed_from_stage='SUBMITTED_TO_TL' and tl_rejected_at`), Q11 interviews by `interviewer_id`, offers by `exists`, `reschedule_request` by `created_at` | N2, N9, offer UQ                                                                      | 5k / 35k                                   |
| Q15 | «Бонуси»                                         | `bonus_part` `group by recipient, state`                                                                                                                                | indexes of migration 0053                                                             | about 2 per hire                           |

### 3.1 New indexes (one migration, slice 4.2a, next free number after 4.1)

| Id  | Index                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| N0  | `entity_event (application_id, occurred_at, id) where type = 'application.owner_reassigned'`                                                |
| N1  | `application (created_at desc, id desc) include (candidate_id, vertical_id, owner_id) where deleted_at is null and source_type <> 'ROUTED'` |
| N2  | `application (tl_decided_at, team_lead_id) where deleted_at is null and tl_decided_at is not null`                                          |
| N3  | `application (closed_at) where deleted_at is null and stage = 'REJECTED' and not routed`                                                    |
| N4  | `polygraph (reviewed_at) where status in ('PASSED','FAILED')`                                                                               |
| N5  | `offer (sent_at, application_id) where sent_at is not null`                                                                                 |
| N6  | `offer (accepted_at, application_id) where status = 'ACCEPTED'`                                                                             |
| N7  | `probation (start_date, application_id)`                                                                                                    |
| N8  | `probation (actual_end_date, application_id) where status = 'PASSED'`                                                                       |
| N9  | `reschedule_request (created_at)`                                                                                                           |

An index that `EXPLAIN` does not use on the perf seed is removed before merge.

a1 measures only its options query. N0–N9 usage validation and pruning remain pending for their corresponding query slices and must finish before the statistics integration merge. No future-query performance result is implied. N1 `INCLUDE` is handwritten in migration 0054: installed Drizzle tracks its key columns and predicate but has no INCLUDE API; the disposable-database check inspects `pg_indexes` for the covering columns.

## 4. Owner on the event day (Q-296 a)

```
credited(application, instant) =
  from of the first 'application.owner_reassigned' with occurred_at >= end of the Kyiv day of instant
  else application.owner_id
```

- One SQL helper `creditedOwner(instantSql)` in the statistics repository; uses N0. No second implementation in TypeScript.
- A date value (`start_date`, `actual_end_date`) is its own Kyiv day.
- «Хто кого привів»: recruiter = `credited(a, a.created_at)`.

Verified write paths:

| Path                                                    | `application.owner_id`                                                             | Event                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------ |
| Reassign, single and bulk (1..50)                       | changed: `setApplicationOwner`, only caller `services/application-reassign.ts:201` | yes, same transaction (`:209`)       |
| Add, submit to position, reactivate, routing, hand-over | new row with its owner                                                             | `application.created` with `ownerId` |
| Merge                                                   | unchanged (`candidate_id` moves)                                                   | not needed                           |
| Vertical transfer                                       | unchanged (`candidate.owner_id` only)                                              | not needed                           |
| Deactivation, role removal                              | unchanged; refused while open work exists, so staff reassign first                 | yes, through reassign                |

- **No gap in service code.** Nothing in the database enforces it: 4.2a adds an architecture test that only the reassign service imports `setApplicationOwner`.
- Manual SQL on production that changes an owner must write the event (runbook line).

## 5. Permissions

| Role                   | `statistics.funnel.read` | `statistics.bonus.read` | `statistics.export` |
| ---------------------- | ------------------------ | ----------------------- | ------------------- |
| Admin, Finance         | GLOBAL                   | GLOBAL                  | GLOBAL              |
| Head Recruiter         | VERTICAL                 | VERTICAL                | VERTICAL            |
| Recruiter              | OWN                      | OWN                     | OWN                 |
| Team Lead, HR, Head HR | none                     | none                    | none                |

- No new code. **Remove `statistics.hr.read`** (no HR tab; `permissions.ts:127`, `roles.ts`, `authz-matrix.md`). Grants in `roles.ts` already match this table.
- No grant → 404 (`requirePermission`); grant withheld for aal2 → 401 `MFA_REQUIRED`.
- `OWN` is not a column: it is `credited(…) = me and vertical_id in (verticals of that grant)`. So the builder takes the columns:

```ts
export function statisticsWhere(
  auth: AuthContext,
  columns: { readonly verticalId: SQL; readonly recruiterId: SQL },
): SQL;
```

- It is a `ScopeAdapter<'statistics'>` over `scopeWhere`; grants are OR-ed, so mixed roles give the union per vertical. No grant → `false`.
- Exception to credit: «Бонуси» uses the `bonus_part` scope of ADR-032, not this builder.
- Filter ids are checked before the query: not in `GET /statistics/options` for this viewer → 404, never an empty result. A Recruiter-only viewer: any `recruiterId` → 404.
- Options: a recruiter-only viewer gets no recruiter picker entries; mixed roles get recruiter entries only from their GLOBAL/VERTICAL grants. Options use one UNION ALL SQL statement; ids are validated within the chosen vertical. Verticals of the grants; positions and Team Leads of those verticals; recruiters = current owners plus `from` of reassignments in scope, with the «неактивний» mark.

### Leak control

| Channel        | Rule                                                                                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Placements     | Recruiter: `and candidateRowReadWhere(auth)`. Head Recruiter: a candidate the viewer cannot open now (moved to another vertical) → number only, no name, no link. Finance: name and number, **no ids, no links** |
| Team Leads tab | Recruiter: `credited = me` (Q-298); title note «За вашими кандидатами»                                                                                                                                           |
| CSV            | same service, same scope object, same filters as the screen; no own query path                                                                                                                                   |
| Query keys     | hold only period and filter ids. The client cache is per session and cleared on sign-out (test it)                                                                                                               |
| HTTP           | `Cache-Control: private, no-store`; `force-dynamic`; no shared server cache                                                                                                                                      |
| RSC prefetch   | page calls the same services; `requirePermission` → `notFound()`; only successful queries are dehydrated; a Recruiter never prefetches the bonus table                                                           |
| Home           | `getDashboardKpi` computes «Середній час найму» only with `statistics.funnel.read`; otherwise the key is absent from the DTO                                                                                     |
| Logs, audit    | `statistics.exported`: user, tab, period, filter ids, row count. No names. Needs a label in `lib/audit-actions.ts`                                                                                               |

## 6. API (`/api/v1`, GET, Zod, OpenAPI)

Common query: `period` = `CURRENT_MONTH` (default) · `LAST_MONTH` · `QUARTER` · `YEAR` · `CUSTOM`; `from`, `to` (`yyyy-MM-dd`, only with `CUSTOM`); `verticalId?`, `positionId?`, `recruiterId?`, `teamLeadId?`.

| Route                               | Extra input                                                                    | Output                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `/statistics/options`               | none                                                                           | verticals, positions, recruiters, teamLeads                                                      |
| `/statistics/overview/summary`      |                                                                                | `added`, `hired`, `passed`: `Compared<number>`; `timeToHire`                                     |
| `/statistics/overview/funnel`       |                                                                                | `base`, `steps[{stage, value}]`                                                                  |
| `/statistics/overview/times`        |                                                                                | `toSubmit`, `toInterview`, `toOffer`, `stages[{stage, average}]`                                 |
| `/statistics/overview/trend`        |                                                                                | `months[{month, added, hired}]`, `sources[{channel \| null, hired}]`                             |
| `/statistics/recruiters`            |                                                                                | `rows[{recruiter, …10 metrics}]`                                                                 |
| `/statistics/recruiters/rejections` |                                                                                | `reasons[{code, count}]`, `total`                                                                |
| `/statistics/placements`            | `cursor?`                                                                      | `items[50]`, `nextCursor`                                                                        |
| `/statistics/team-leads`            |                                                                                | `totals`, `rows[…]`                                                                              |
| `/statistics/bonuses`               | 4.1 bonus filters, no period                                                   | `totals` per state, `rows[{recipient, state, count, amountMinor}]` (`rows` absent for Recruiter) |
| `/statistics/export`                | `tab` = `overview` · `recruiters` · `rejections` · `placements` · `team-leads` | `text/csv`                                                                                       |

```ts
type Ratio = { readonly numerator: number; readonly denominator: number };
type Average = { readonly totalDays: number; readonly count: number };
type Compared<T> = { readonly value: T; readonly previous: T | null };
type PeriodEcho = {
  readonly from: string;
  readonly to: string;
  readonly previousFrom: string;
  readonly previousTo: string;
};
```

- Every answer with a period carries `PeriodEcho`; the client never computes dates.
- The server sends raw parts; rounding, «—» and chips are one pure module `lib/statistics-format.ts`, used by UI and CSV.
- Overview has one route per block, so one failed block does not hide the others.

| Error                   | Code                                                                      |
| ----------------------- | ------------------------------------------------------------------------- |
| Bad dates               | 400, field `from`/`to`: `after_end`, `in_future`, `too_long`, `required`  |
| No grant, out of scope  | 404                                                                       |
| aal2 missing            | 401 `MFA_REQUIRED`                                                        |
| Export over 10 000 rows | 400 `TOO_MANY_ROWS` (select `limit 10001`)                                |
| Rate limit              | 429; `stats:user` 120/min, `stats-export:user` 5/min (`consumeRateLimit`) |

- CSV: one writer, the one of slice 4.1i, rules of ADR-032 §10 «CSV». It does not exist yet; 4.2h does not add a second one.
- `defineRoute` has `download`, but its `fileName` is static; a dated name needs a function form (4.1i or 4.2h).
- One export is computed by the same service calls as the screen. Overview file blocks run with `Promise.all`.

## 7. Periods (`server/domain/statistics/period.ts`, pure, clock injected)

```ts
export function resolvePeriod(input: PeriodInput, today: KyivDate): PeriodEcho;
```

| Rule         | Content                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dates        | inclusive Kyiv calendar dates; arithmetic on dates, never on milliseconds                                                                               |
| SQL bounds   | half-open: `ts >= (from::timestamp at time zone 'Europe/Kyiv') and ts < ((to + 1)::timestamp at time zone 'Europe/Kyiv')`; DST days (23 h, 25 h) follow |
| Date columns | `between from and to`                                                                                                                                   |
| Previous     | starts at the previous month, quarter or year; length N = current length; `to` = the earlier of start + N − 1 and the day before the current period     |
| `CUSTOM`     | previous = the N days just before; `from <= to <= today`, N ≤ 366, `from >= 2020-01-01`                                                                 |
| Month bars   | 12 Kyiv months ending with the current one; ignore the period                                                                                           |

## 8. UI data flow

| Topic      | Decision                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes     | `/statistics`, `/statistics/recruiters`, `/statistics/team-leads`, `/statistics/bonuses` (code split per tab; tab links keep the search params) |
| Landing    | Finance lands on `/statistics/bonuses` (ADR-032)                                                                                                |
| First load | RSC `Promise.all` prefetch of the tab blocks → `HydrationBoundary`                                                                              |
| Filters    | URL search params; change by `history.pushState` + `useSearchParams`, no server round trip                                                      |
| Cache      | keys `queryKeys.statistics(block, params)`; `staleTime` 60 s, `refetchOnMount: 'always'`; **no Realtime**                                       |
| No jump    | `placeholderData: keepPreviousData`; skeletons of final size after 150 ms; chart boxes have a fixed height                                      |
| Charts     | Tremor Raw (ADR-023), `next/dynamic` `ssr: false`; `recharts` is not installed yet: 4.2d pins it and reports the chunk size                     |
| Bars       | funnel and rejection progress bars are plain CSS, no chart library                                                                              |
| Bundle     | every route ≤ 180 000 bytes gzip: no date or Zod runtime in page chunks, date fields lazy; `perf:size` per slice                                |
| Hot path   | Overview = 4 parallel requests; the slowest is times or funnel                                                                                  |

## 9. Slices

| Slice | Content                                                                                                                     | After          | Wave | Security | Performance |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | -------------- | ---- | -------- | ----------- |
| a1    | period domain, `statisticsWhere`, `creditedOwner`, filters and options API, indexes, perf seed, remove `statistics.hr.read` | —              | 0    | yes      | yes         |
| a2    | shell, tabs, period and filter URL state, summary API, three cards, menu                                                    | a1             | 1    | yes      | yes         |
| b     | funnel                                                                                                                      | a2             | 2    | —        | yes         |
| c     | times and card «Середній час найму»                                                                                         | a2             | 2    | —        | yes         |
| d     | month bars, ring, Recharts                                                                                                  | a2             | 2    | —        | bundle      |
| e     | recruiter table and reasons                                                                                                 | a2             | 2    | yes      | yes         |
| g     | Team Leads                                                                                                                  | a2             | 2    | yes      | yes         |
| f     | «Хто кого привів»                                                                                                           | e              | 3    | yes      | yes         |
| j     | Home tile (reuses the c query)                                                                                              | c              | 3    | yes      | yes         |
| i     | «Бонуси» summary                                                                                                            | a2, 4.1 g1, g2 | 3    | yes      | —           |
| h     | CSV                                                                                                                         | b–g, 4.1 i     | 4    | yes      | yes         |

- Wave 2 builds in parallel: one repository, service, route and component file per slice. Merge one at a time; regenerate OpenAPI and Postman after each; `messages/uk.json` conflicts are resolved at merge.
- Migrations: one (§3.1), in a1. Journal is shared with 4.1: take the number after the last 4.1 migration on `main`.

## 10. Tests

| Level       | Cases                                                                                                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | §7 table of the stories; 25 h and 23 h days; 31.12 22:30 UTC; month-end clamp; `CUSTOM` limits; rounding, chips, «—»                                                                           |
| Integration | each row of stories §3.4; reassign on the day, day before, day after, twice; merge; transfer; deleted, restored, purged; hand-over; move back; force move; reschedule                          |
| Authz       | allowed + denied per role and route; mixed roles of STAT-07; foreign filter id → 404; Recruiter paging never returns a foreign row; Finance DTO has no ids; TL, HR, Head HR → 404, no tile key |
| CSV         | BOM, `;`, injection strings, decimal comma, empty field, 10 001 rows, audit row, rate limit                                                                                                    |
| E2E, Newman | tabs, period, filters after reload, CSV download, Finance menu; screenshots at block end                                                                                                       |
| Perf        | perf seed `EXPLAIN` per query; k6 on the statistics routes with the §2 budget; `perf:size`                                                                                                     |
| Guards      | architecture tests for readers of `entity_event` and `vacancy` (allowlist) and for `setApplicationOwner`                                                                                       |

## 11. If the owner answers differently

| Q     | Other answer                | Change                                                                                                                                                                                                                           |
| ----- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q-296 | b) current owner            | `creditedOwner` returns `owner_id`; drop N0; story example changes                                                                                                                                                               |
| Q-296 | c) first who added          | credit = `application.sourcer_id` (confirm that this means the person, not the first owner of the application); drop N0; `OWN` changes from owner to sourcer                                                                     |
| Q-297 | b) every new person         | «Додано» and funnel base from `candidate.created_at` (new index); pool people are a step «без вакансії»; position and TL filters cannot apply to them; credit for them = `candidate.owner_id`, which has no reassignment history |
| Q-298 | b) no tab for Recruiter     | Team Leads route and CSV require a GLOBAL or VERTICAL grant; no recruiter credit in Q14                                                                                                                                          |
| Q-299 | b) change everywhere        | funnel and «Співбесіда → офер» also compute the comparison period (DTO becomes `Compared`); about double cost of Q3                                                                                                              |
| Q-300 | b) tile for TL, HR, Head HR | needs a rule outside `statistics.*`: a new dashboard scope by own vacancies with its own tests; slice j grows                                                                                                                    |

## 12. Consequences

- (+) No aggregate tables, deltas, dirty days or reconcile; numbers are always the present state.
- (−) Cost grows with history; the §2 gate and k6 watch it.
- (−) CLAUDE.md §2 «Aggregates», PERF-05 and ADR-023 row «Data» must be changed after approval.
- XLSX is not built (D308). Medians, HR statistics and `stat_*` tables are not built.
