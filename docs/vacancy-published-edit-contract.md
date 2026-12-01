# VAC-01-2A — operational write and storage evidence

Architecture: [ADR-022](adr/022-vacancy-published-edit.md). Complexity COMPLEX; risk critical (authz, money, privacy, concurrency). Assigned senior-fullstack-engineer, lease `codex-vac-fields-b8a1339f`; no nested agents. Baseline `339c52d`, updated by coordinator to `f4b6d3b`; WIP backup `1fe3c27`. No worker commit/push. Tokens/cost unknown.

## Scope and gates

Implemented separate operational command, strict old/new side data, audit write/read projection and tests. No timeline reader, purge procedure, migration, UI or detail DTO. Shared helper handovers: position assertion extraction; internal audit candidateId SELECT only. New source Postman cases use existing API_USERS; Head HR behavior is in the integration matrix. Newman remains CI-only; replay source cases through the real route factory on disposable CI seeds is a focused integration gate.

Unit tests: request bounds/overposting, every role×field grant, mixed aal1, strict typed history/envelope/matching fields, supported new currency and preserved old values, audit fallback. Integration: 77 role×field writes, own/foreign private draft, hidden/deleted/unknown equality, status/version/semantic/no-op order, position validity, salary merge, shared write limit and HTTP/session/CSRF/no-store, exact event/side/audit atomicity, races and seeded source-case replay. Existing content/draft/position/settings-audit regressions remain required under the orchestrator's lock.

## Mutation matrix

Only actual executions are marked proved. Mutated files are restored immediately; no mutation ships.

| Guard                                 | Deliberate mutation                             | Regression                                          | Actual result                                                                             |
| ------------------------------------- | ----------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Exact historical text                 | Reuse draft normalizer for OLD title/location   | history schema `preserves exact bounded legacy`     | **Fail proved**: `unchanged_value` at changes 0/2, 1 failed/20 skipped; original restored |
| Strict request fields                 | Remove strict unknown-key refusal               | published-edit schema overposting                   | Scheduled                                                                                 |
| Position non-null                     | Allow nullable positionId                       | published-edit schema null position                 | Scheduled                                                                                 |
| Currency enum                         | Admit PLN as NEW salary currency                | history schema legacy/new currency                  | Scheduled                                                                                 |
| Role field grants                     | Grant every operational field                   | authz role×field matrix                             | Scheduled                                                                                 |
| Own Team Lead                         | Ignore locked ownership                         | authz foreign TL; ownership race                    | Scheduled                                                                                 |
| Event subject/correlation/sensitivity | Remove exact boundary checks one at a time      | history envelope escapes                            | Scheduled                                                                                 |
| Field/diff correspondence             | Skip payload/side equality                      | history envelope mismatched salary                  | Scheduled                                                                                 |
| Audit projection                      | Return raw malformed snapshots                  | history projection and settings-audit canaries      | Scheduled                                                                                 |
| Fresh grants/activity                 | Use request auth / skip actor activity          | queued role/deactivation races                      | Scheduled                                                                                 |
| Status/version/no-op order            | Skip status/version or mutate a no-op           | integration closed/stale/no-op                      | Scheduled                                                                                 |
| Merged salary                         | Skip supported merged currency/min-max/coupling | storage legacy min-only; merged salary integration  | Scheduled                                                                                 |
| Position lock order/validation        | Lock position after vacancy / skip active check | deterministic position race; changed/inactive tests | Scheduled                                                                                 |
| Atomic history                        | Ignore a side/audit insert failure              | trigger-failure rollback tests                      | Scheduled                                                                                 |

## Actual validation

- Initial focused units: 4 files, **76 PASS** before later integration additions; includes existing audit units. Parent owns the independent perf-summary follow-up files/tests and their evidence.
- Initial project typecheck found one test-only tuple inference error (`includes` inferred never); changed to `some` without a cast. Final run pending.
- Integration/browser/build/Newman: not executed by worker; shared lock scheduling belongs to coordinator. No local Supabase, migration, seed or rate-limit deletion command was run.
- Purge/restore and future offers/probations remain OPEN; slice A proves only the written purgeable-column format.

## Pre-review self-check

- Submit/lazy UI/editor/cache/viewport items: n/a, no UI or client changes. Offer/probation endpoint changes: n/a, no such writes.
- Authorization, whole-request denial, stale/no-op ordering, decimal money and rejected promises: checked in source and focused tests; real concurrency/rollback gates scheduled, not claimed passed.
- Pure parsing/projection table tests: checked. Fixed/injected time, explicit history ID ordering and rollback-scoped fixture cases: checked; committed races use only disposable test DB.
- Routes/bundle/E2E/screenshots: n/a, no route imports added to product pages and no shared screen changed. Production build deliberately deferred.
- Architecture boundary: checked, no new direct guarded-table reader; no architecture allowlist expansion. Existing writer lock order inspected.
- No stubs, new comments, casts/any, copied validators or broad guard bypass: checked. TypeScript skill applied; historical decoder has explicit bounded legacy cases. Apply final lint/format/typecheck and independent critical reviews before completion.
