# C1-UI-R1 — independent critical code review

**STATUS: DONE. Verdict: APPROVED for the unexposed helper checkpoint.** Reviewed 2026-12-04 after the coordinator confirmed the six source/test files frozen. No blocking, should-fix or nit finding. This is not C1 feature, UI integration or main-merge acceptance.

## Scope and contract

- Existing `code-reviewer` responsibility; MEDIUM complexity / critical PII risk. Checkout `tolkyu/c1-ui-recovery`, baseline `586e985071ae8937bd8d25f9e90374b712fd456f`. Shared root lease `codex-c1-continue-20261204` verified read-only; no lease mutation.
- Reviewed only `lib/query-keys.ts`, `lib/queries/candidates.ts`, `lib/candidate-search-input.ts`, `components/candidates/use-candidate-search.ts`, `tests/unit/candidates/query-transport.test.ts` and `tests/unit/candidates/search-input.test.ts`.
- Owning references: STORY-CAND-04-1 search/paging criteria; ADR-021 B-6/D143 and current read-API errata; candidate GET/POST schemas, parser, routes and service; R0 code/security reports. Existing `apiRequest` and retry/client configuration were checked where the new helpers depend on them.
- No application page or screen imports the new factories/hook. The production import census contains only the query helper importing its hash and the hook importing its classifier. Existing R0 files and all other work were preserved.

## Findings and cleared checks

| Area                          | Evidence / conclusion                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transport and keys            | `lib/queries/candidates.ts:13` selects fixed POST search versus GET list; q and next cursor enter the POST body only. `lib/query-keys.ts:31` stores filters and qHash, without raw q or cursor. GET keeps repeated filters and its server cursor. No storage, navigation or logging is added.                                                      |
| Payload boundary and failures | `lib/queries/candidates.ts:26`, `:45` use the owning lazy response schemas through `apiRequest`, which resolves validation before fetch. Role-omitted fields remain omitted, malformed pages/options reject, problem codes and network failures propagate. The existing shared retry policy is reused.                                             |
| Cancellation and paging       | `lib/queries/candidates.ts:18`, `:20`, `:28` preserve a JSON-safe nullable first page, server next cursor and TanStack AbortSignal. Tests exercise actual QueryClient cancellation and no cached success after cancellation. The nullable seed assertion widens the known null literal only; it does not assert an unchecked payload/domain value. |
| Search classification         | `lib/candidate-search-input.ts:17` uses shared trim-only Unicode length and maximum; `:18` calls the server parser for D143 text/phone/Telegram minimums. Empty, NUL and overlong input are non-ready. The producer retained failing-before evidence for the maximum repair.                                                                       |
| Local lifecycle               | `components/candidates/use-candidate-search.ts:21` debounces for 300 ms and cleans each timer; `:25` explicitly clears draft and settled text. Fake-clock tests check replacement, immediate clear, unmount cleanup and fresh mount. No request cancellation or session handling is claimed by the debounce itself.                                |
| Maintainability/types         | Schema-derived `CandidateListFilters` and shared key factory are preserved. No `any`, suppression, unvalidated domain cast, duplicated server rule, stub, broad abstraction or new dependency. Discriminated readiness states and small modules keep the contract explicit.                                                                        |

## Blast radius

**Safety fact, proven by running real code:** the real query factory, API client, response schema and TanStack QueryClient send two search pages to the fixed endpoint while raw q is absent from serialized TanStack dehydration and the page cursor is absent from the query key.

- Independent command: `corepack pnpm exec tsx .cache/c1-r1-review-proof.ts` — **PASS**. The ignored proof captured both real client requests, parsed their bodies with `candidateSearchBodySchema`, asserted the AbortSignal and fixed POST method/URL, and called actual `dehydrate(client)`. Only the external fetch response was substituted with synthetic data.
- This establishes the client transport/cache serialization boundary, not a browser, server authorization or telemetry end-to-end guarantee. Runtime closure memory still holds q; the noncryptographic hash is neither encryption nor a collision guarantee.
- Consumer census clears current route/bundle impact: there is no route consumer. Existing vacancy/session denial callbacks are not extended to candidates in this checkpoint. Tags, request gating on READY, actor/session/denial cache clearing, late-response handling, selection reset, RSC hydration and actual Back/reload behavior remain explicit consumer-integration gates.

## Validation and engineering self-check

- Producer evidence inspected in `.cache/c1-r1-implementation.md`: **177/177 units across eight relevant files**, `corepack pnpm typecheck`, six-file ESLint and Prettier, tracked and untracked whitespace checks **PASS**. These passing suites were not duplicated by the reviewer.
- Maximum-rule repair evidence: two intended failing-before cases returned READY instead of TOO_LONG, then passed with the shared helper; the earlier test-draft Unicode counting error is separately recorded. No failing production repair was hidden.
- Reviewer executed the independent actual-code proof above, consumer/transport/type census, lease status and `git diff --check` — **PASS**. Only this document and the ignored proof were written.
- Engineering self-check: **checked** PII transport, shared parser/length/key rules, lazy validator ordering, error/cancel paths, pure table tests, deterministic timers, maintainability/types, comments and disjoint scope. Producer's filled scoped checklist was checked against the diff; no new mistake class requires an entry in `docs/engineering-self-check.md`.
- Engineering self-check: **n/a** submit/editor/idempotency/mutation/optimistic/audit rules (read helpers only); visible UI/copy/animation/mobile/geometry rules (no screen); server/schema/DB/boot/ordering rules (unchanged); shared-screen E2E, browser chunk recovery and build/size/screenshots (no production consumer). Integration, DB, browser, heavy build and hosted CI were not run during this review, per assignment; those gates remain for consumer delivery.
- Independent security and QA results are separate gates owned by the coordinator. No commit, push, merge, deployment or original-worktree change.

**Next:** retain this approved helper checkpoint on the recovery branch; close the separate security/QA gates and review the real consumer integration before feature or main-delivery acceptance.
