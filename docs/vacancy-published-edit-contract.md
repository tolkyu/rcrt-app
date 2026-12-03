# VAC-01-2A — operational write and storage evidence

Architecture: [ADR-022](adr/022-vacancy-published-edit.md). Complexity COMPLEX; risk critical (authz, money, privacy, concurrency). Checkpoint 2026-12-02: root coordinator owns integration and lease `codex-vac-fields-b8a1339f`; senior-fullstack-engineer owns implementation. Initial baseline `339c52d` → `f4b6d3b`, WIP backup `1fe3c27`; latest integrated main `e0efb19`, worktree HEAD `7fa7d7`. QA assertion hardening remains a coordinator-owned working-tree change. No nested agents or QA commit/push. Tokens/cost unknown.

## Scope and gates

Implemented separate operational command, strict old/new side data, audit write/read projection and tests. No timeline reader, purge procedure, migration, UI or detail DTO. Shared helper handovers: position assertion extraction; internal audit candidateId SELECT only. New source Postman cases use existing API_USERS; Head HR behavior is in the integration matrix. Source-case replay through the real route factory on disposable CI seeds passed. This is not a Newman run; Newman remains CI-only.

Unit tests cover strict requests, every role×field grant, mixed aal1, typed history, legacy values, money and audit projection. Integration covers 77 role×field writes, private/hidden rows, error ordering, positions, merged salary, rate limits, HTTP/session/CSRF/no-store, exact history, races and source-case replay. Settings-audit and affected content/draft/create/position regressions passed under the shared lock; hosted CI remains required.

## Mutation matrix

Only actual executions are marked proved. Mutated files are restored immediately; no mutation ships.

| Guard                      | Deliberate mutation                                                                                    | Regression                                     | Actual result                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Exact historical text      | Reuse draft normalizer for OLD title/location                                                          | history schema legacy preservation             | Fail proved: unchanged_value at changes 0/2, 1 failed/20 skipped; restored                    |
| Strict request fields      | Replace strict with passthrough                                                                        | schema overposting                             | Killed, 14 assertion failures                                                                 |
| Position non-null          | Allow nullable positionId                                                                              | schema null position                           | Killed, 1 assertion failure                                                                   |
| Currency enum              | Broaden request / NEW history currency independently                                                   | GBP refusal; history legacy/new currency       | Both killed, 1 failure each                                                                   |
| Role field grants          | Grant every operational field                                                                          | authz role/field matrix                        | Killed, 8 assertion failures                                                                  |
| Own Team Lead              | Substitute caller for stored Team Lead                                                                 | authz foreign TL; locked ownership race        | Unit killed, 1 failure; service mutation `locked-ownership` killed (A)                        |
| Probation grant            | Substitute vacancy.update                                                                              | authz role/field matrix                        | Killed, 3 assertion failures                                                                  |
| Position broad grant       | Admit own-grant position write                                                                         | authz role/field matrix                        | Killed, 2 assertion failures                                                                  |
| Event boundary             | Broaden subject/type, candidate/application correlation, sensitivity; remove ID equality independently | envelope escape cases                          | Six mutations killed, 1 assertion failure each                                                |
| Field/diff correspondence  | Skip payload/side equality                                                                             | mismatched salary envelope                     | Killed, 1 assertion failure                                                                   |
| Audit projection           | Return raw malformed snapshots                                                                         | history projection; real audit DTO             | Unit killed, 1 failure; malformed/candidate-correlated/purged DTO cases passed                |
| Fresh grants/activity      | Use request auth / skip actor activity                                                                 | queued role/deactivation races                 | `fresh-grants`, `fresh-activity`: both killed (A)                                             |
| Status/version/no-op order | Skip status/version; force a real change for a canonical no-op                                         | closed/stale/no-op integration                 | `status-before-stale`, `version-before-noop`, `noop-must-not-write`: all killed (A)           |
| Merged salary              | Skip supported merged currency; discard an unsupplied bound                                            | normalized currency error; merged range        | `merged-supported-currency` killed (B addendum); `merged-retains-unsupplied-bound` killed (C) |
| Position lock/validation   | Lock position after vacancy / skip position usability                                                  | explicit lock-order assertion; position errors | `position-lock-order`, `position-validity`: both killed (C)                                   |
| Atomic history             | Skip side/audit writer                                                                                 | trigger-failure rollback tests                 | `atomic-side`, `atomic-audit`: both killed by authored rejects assertions (C)                 |

Service mutation evidence is local, ignored, and not a published artifact:

- **A:** `.cache/vac-a-service-mutations-1796196074428/results.json`: first six mutations killed. Its seventh, bare-Zod currency failure remains `UNPROVEN_FAILURE` and is not counted.
- **B:** `.cache/vac-a-service-mutations-1796196468976/results.json` plus `classification-addendum.json`: currency mutation failed the authored `.resolves` assertion after normal baseline passed. The narrow Vitest 5 classifier correction requires promise-rejected/instead-of-resolving text, `__VITEST_RESOLVES__`, and the authored test path. Original reports were not rewritten; no rerun was used for reclassification.
- **C:** `.cache/vac-a-service-mutations-1796196557349/results.json`: remaining five killed, 10.255 seconds. No first-six or proved currency reruns.
- **12/12 distinct service mutations proved**, separate from the earlier 16 unit mutations. Syntax/import/setup errors and bare exceptions are not kills. Explicit refusal oracles and authored resolves/rejects assertion failures are counted. All three reports record child closure and `restored: true`; independent QA checked current source SHA256 against every recorded fingerprint. Shared `server/services/vacancy.ts` has an empty diff.
- Layered-guard limit: removing only `salaryIssues` can still be rejected by the strict history schema. The service proofs cover normalized supported-currency errors and preservation of the merged tuple; they do not claim isolated mutation coverage of every redundant salary validator.

## Actual validation

- Focused units: 5 files, 128 PASS, including the unchanged architecture guard. A later exact audit-code assertion adds one test: audit units 8/8 PASS (129 unique focused unit cases total). Parent owns the independent perf-summary follow-up files/tests and evidence.
- All changed TypeScript/JS ESLint and full project pnpm typecheck PASS, including coordinator perf files. Initial typecheck found one test-only tuple inference error (includes inferred never); fixed with some, no cast. Changed files formatted; diff check PASS.
- 16/16 cheap source mutations killed by intended assertions, not syntax/import failures. Every mutated source restored byte-for-byte to its exact in-memory worktree snapshot, verified by SHA256/finally cleanup. Prior passing suite evidence remains applicable. Separate OLD-normalizer proof above also failed for intended unchanged_value.
- Coordinator normal integration evidence: **140 unique PASS** = 95 published edit/storage + 35 settings-audit + 10 races/source-case replay/rollback. Group 1 initially had 129 PASS and one candidate fixture setup failure (Postgres 42501); setup moved to an isolated migration-only fixture, without runtime grant changes. Group 2 had 10 PASS and one race synchronization failure; the sole position case then passed with explicit barriers/assertions. Two strengthened normalized-error assertions passed their focused baseline; these repeat existing cases and are not added to the unique total.
- Independent source reviews: security **PASS**; code review **APPROVED**, pinned `6488207`. The code reviewer also reported pure position-wrapper equivalence for five verdicts using real authorization and only a repository-lock stub; no persisted execution log was supplied, so this is not independently verified QA execution or an added test count.
- Execution attribution: coordinator ran the focused normal and service-mutation checks on dedicated disposable PostgreSQL at `127.0.0.1:55332`, under the shared lock. Independent QA inspected source, reports/addendum, authored assertion failures and restored hashes; QA ran no tests, database commands or source mutations. The source-case replay uses disposable CI-compatible seeds. No local Newman, Supabase, browser, dev-ui or production build was run for this QA scope.
- Affected content/draft/create/position regressions: **306/306 PASS** across 11 files, 26.50 s. These are separate from the 140 unique slice/settings-audit cases. No unchanged full local CI suite was repeated. Hosted CI remains a gate; no phase completion is claimed here.
- Purge/restore and future offers/probations remain OPEN; A proves only the written purgeable-column format.

## Focused QA verdict and code quality

**PASS for the reviewed write/storage/audit scope**, with hosted CI still required. Acceptance and negative cases cover the role×field matrix, mixed aal1, private-draft exception, hidden rows, closed/stale/no-op order, merged money, fresh ownership/activity, position serialization, atomic history and sanitized audit DTO. Normal execution and mutation proofs are distinct evidence.

Code quality (thermo-nuclear): no new blocking QA finding. Dedicated command/authz/history modules preserve the existing layers; peer code approval above owns the separate maintainability review. This does not broaden the approval to timeline readers or purge/restore.

## Pre-review self-check

- Submit/lazy UI/editor/cache/viewport items: n/a, no UI or client changes. Offer/probation endpoint changes: n/a, no such writes.
- Authorization, whole-request denial, stale/no-op ordering, decimal money and rejected promises: checked in source and focused normal tests; real concurrency/rollback checks passed. Explicit resolves/rejects assertions distinguish contract failures from uncaught setup/driver errors.
- Pure parsing/projection table tests: checked. Fixed/injected time, explicit history ID ordering and rollback-scoped fixture cases: checked; committed races use only disposable test DB.
- Routes/bundle/E2E/screenshots: n/a, no route imports added to product pages and no shared screen changed. Production build deliberately deferred.
- Architecture boundary: checked, no new direct guarded-table reader; no architecture allowlist expansion. Existing writer lock order inspected.
- No stubs, new casts/any, copied validators or broad guard bypass: checked. TypeScript skill applied; historical decoder has explicit bounded legacy cases. Source lint/typecheck and independent critical reviews passed as attributed above; coordinator owns final changed-test formatting and CI.
