# VAC-01-2A — operational write and storage evidence

Architecture: [ADR-022](adr/022-vacancy-published-edit.md). Complexity COMPLEX; risk critical (authz, money, privacy, concurrency). Assigned senior-fullstack-engineer, lease `codex-vac-fields-b8a1339f`; no nested agents. Baseline `339c52d`, updated by coordinator to `f4b6d3b`; WIP backup `1fe3c27`. No worker commit/push. Tokens/cost unknown.

## Scope and gates

Implemented separate operational command, strict old/new side data, audit write/read projection and tests. No timeline reader, purge procedure, migration, UI or detail DTO. Shared helper handovers: position assertion extraction; internal audit candidateId SELECT only. New source Postman cases use existing API_USERS; Head HR behavior is in the integration matrix. Newman remains CI-only; replay source cases through the real route factory on disposable CI seeds is a focused integration gate.

Unit tests: request bounds/overposting, every role×field grant, mixed aal1, strict typed history/envelope/matching fields, supported new currency and preserved old values, audit fallback. Integration: 77 role×field writes, own/foreign private draft, hidden/deleted/unknown equality, status/version/semantic/no-op order, position validity, salary merge, shared write limit and HTTP/session/CSRF/no-store, exact event/side/audit atomicity, races and seeded source-case replay. Existing content/draft/position/settings-audit regressions remain required under the orchestrator's lock.

## Mutation matrix

Only actual executions are marked proved. Mutated files are restored immediately; no mutation ships.

| Guard                      | Deliberate mutation                                                                                    | Regression                                  | Actual result                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------- | -------------------------------------------------------------------------- |
| Exact historical text      | Reuse draft normalizer for OLD title/location                                                          | history schema legacy preservation          | Fail proved: unchanged_value at changes 0/2, 1 failed/20 skipped; restored |
| Strict request fields      | Replace strict with passthrough                                                                        | schema overposting                          | Killed, 14 assertion failures                                              |
| Position non-null          | Allow nullable positionId                                                                              | schema null position                        | Killed, 1 assertion failure                                                |
| Currency enum              | Broaden request / NEW history currency independently                                                   | GBP refusal; history legacy/new currency    | Both killed, 1 failure each                                                |
| Role field grants          | Grant every operational field                                                                          | authz role/field matrix                     | Killed, 8 assertion failures                                               |
| Own Team Lead              | Substitute caller for stored Team Lead                                                                 | authz foreign TL                            | Killed, 1 failure; ownership race scheduled                                |
| Probation grant            | Substitute vacancy.update                                                                              | authz role/field matrix                     | Killed, 3 assertion failures                                               |
| Position broad grant       | Admit own-grant position write                                                                         | authz role/field matrix                     | Killed, 2 assertion failures                                               |
| Event boundary             | Broaden subject/type, candidate/application correlation, sensitivity; remove ID equality independently | envelope escape cases                       | Six mutations killed, 1 assertion failure each                             |
| Field/diff correspondence  | Skip payload/side equality                                                                             | mismatched salary envelope                  | Killed, 1 assertion failure                                                |
| Audit projection           | Return raw malformed snapshots                                                                         | history projection                          | Killed, 1 failure; real DTO regression scheduled                           |
| Fresh grants/activity      | Use request auth / skip actor activity                                                                 | queued role/deactivation races              | Scheduled                                                                  |
| Status/version/no-op order | Skip status/version or mutate no-op                                                                    | closed/stale/no-op integration              | Scheduled                                                                  |
| Merged salary              | Skip supported merged currency/min-max/coupling                                                        | storage legacy min-only; salary integration | Scheduled                                                                  |
| Position lock/validation   | Lock position after vacancy / skip active check                                                        | position race; changed/inactive tests       | Scheduled                                                                  |
| Atomic history             | Skip side/audit writer                                                                                 | trigger-failure rollback tests              | Scheduled                                                                  |

## Actual validation

- Focused units: 5 files, 128 PASS, including the unchanged architecture guard. A later exact audit-code assertion adds one test: audit units 8/8 PASS (129 unique focused unit cases total). Parent owns the independent perf-summary follow-up files/tests and evidence.
- All changed TypeScript/JS ESLint and full project pnpm typecheck PASS, including coordinator perf files. Initial typecheck found one test-only tuple inference error (includes inferred never); fixed with some, no cast. Changed files formatted; diff check PASS.
- 16/16 cheap source mutations killed by intended assertions, not syntax/import failures. Every mutated source restored byte-for-byte to its exact in-memory worktree snapshot, verified by SHA256/finally cleanup. Prior passing suite evidence remains applicable. Separate OLD-normalizer proof above also failed for intended unchanged_value.
- Coordinator group 1: 129/130 PASS (35.36 s). Published edit/storage passed. Only failure: candidate fixture insert through runtime role (Postgres 42501). That audit test now uses a separately closed migration-only fixture for setup, retains real audit.read checks, and awaits focused rerun. No runtime permission broadened.
- Integration/browser/build/Newman: not executed by worker; shared lock belongs to coordinator. No local Supabase, migration, seed or rate-limit deletion command run. Disposable seed calls exist only inside scheduled integration test, guarded by testDatabaseUrls.
- Purge/restore and future offers/probations remain OPEN; A proves only the written purgeable-column format.

## Pre-review self-check

- Submit/lazy UI/editor/cache/viewport items: n/a, no UI or client changes. Offer/probation endpoint changes: n/a, no such writes.
- Authorization, whole-request denial, stale/no-op ordering, decimal money and rejected promises: checked in source and focused tests; real concurrency/rollback gates scheduled, not claimed passed.
- Pure parsing/projection table tests: checked. Fixed/injected time, explicit history ID ordering and rollback-scoped fixture cases: checked; committed races use only disposable test DB.
- Routes/bundle/E2E/screenshots: n/a, no route imports added to product pages and no shared screen changed. Production build deliberately deferred.
- Architecture boundary: checked, no new direct guarded-table reader; no architecture allowlist expansion. Existing writer lock order inspected.
- No stubs, new comments, casts/any, copied validators or broad guard bypass: checked. TypeScript skill applied; historical decoder has explicit bounded legacy cases. Apply final lint/format/typecheck and independent critical reviews before completion.
