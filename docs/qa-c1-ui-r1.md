# C1-UI-R1 — bounded independent QA

**STATUS: DONE. Scoped QA PASS**, 2026-12-04. Independent of the implementation producer; the existing critical code reviewer performed this separate QA assignment with reused context. No additional general review round or source fix. Approval covers unused client helpers only, not a candidate route, browser UI, authorization, C1 completion or main delivery.

## Scope and method

- Assigned existing `qa-engineer` responsibility at critical PII risk / MEDIUM complexity; baseline `586e985`, branch `tolkyu/c1-ui-recovery`. Root lease `codex-c1-continue-20261204` verified read-only, unchanged.
- Traceability: STORY-CAND-04-1 filter/search/pagination/error boundaries; ADR-021 B-6/D143 and current API errata. Scope is the six R1 source/test files listed in [code review](review-c1-ui-r1.md); schemas, server/API and consumers were unchanged.
- New ignored proof `.cache/c1-r1-qa-http-proof.ts` starts a real ephemeral HTTP server bound to `127.0.0.1:0`. The production query factories, API client, QueryClient, Zod schemas and native fetch run unchanged. A fetch adapter only resolves relative paths against that loopback base, forwarding request options unchanged.
- The server records actual method, request target, headers and raw body bytes, then sends scripted synthetic replies or destroys the socket. No fetch result mock, real application, user/session, private data or database is involved. The server and connections close in `finally`; native fetch and QueryClient are restored/cleared.

## Executed evidence

Command: `corepack pnpm exec tsx .cache/c1-r1-qa-http-proof.ts` — **15/15 scenarios PASS; 16 real HTTP requests**.

| Scenarios                       | Assertions                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1, two requests: GET list pages | Both stages and sources survive as repeated query values; normalized vacancy/vertical/owner UUIDs and `poolOnly=true` match the owning query schema. The second request alone has the exact server cursor; there are no extra query keys. Method GET, body length zero, no content-type/CSRF mutation header. Two pages returned through the real response schema. |
| 1: POST search                  | Fixed `/api/v1/candidates/search` request target with no query string. Body bytes equal the expected UTF-8 JSON for Unicode text, emoji, quotes, contact-shaped synthetic text and filters; the owning strict body schema parses that exact wire body. POST content-type/CSRF header verified.                                                                     |
| 1: GET filter options           | Exact endpoint, GET and zero body; a Unicode option label returns through the actual response schema. All recorded requests carry background activity and JSON accept headers.                                                                                                                                                                                     |
| 7: problem responses            | Scripted 400 `SEARCH_QUERY_TOO_SHORT`, 401 `MFA_REQUIRED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `STALE_STATE`, 429 `RATE_LIMITED`, 500 `INTERNAL`. Actual `ApiError` preserves exact status/code, field errors and details. No success data cached.                                                                                                               |
| 1: non-problem upstream error   | Real 502 HTML response maps to exact `ApiError(502, INTERNAL)` and no cached success.                                                                                                                                                                                                                                                                              |
| 3: malformed success            | Invalid candidate page shape, invalid JSON at HTTP 200 and invalid filter-options shape each reject with `ZodError`; corresponding query data remains absent.                                                                                                                                                                                                      |
| 1: network failure              | The accepted socket is destroyed by the local server. Native fetch rejects with `TypeError`; no candidate page is cached.                                                                                                                                                                                                                                          |

All queues were consumed exactly; an unintended extra request would have received the proof server's unscripted 503 and failed. Query retries were explicitly disabled to isolate the request/error contract; the shared retry policy was not retested.

Producer evidence was inspected: 177/177 focused units across eight files, typecheck, six-file lint/format and whitespace checks PASS. Those suites were not rerun. This QA proof does not repeat the code review's two-page POST/dehydration proof or security's abort-ignoring transport and unknown-field stripping checks.

## Code quality (thermo-nuclear)

**Blocking: none. Non-blocking: none.** Applied the role-required skill to the existing frozen-diff context, without opening a second general code review. Product modules remain small (51-line transport factory, 39-line classifier/hash, 30-line hook); 128 product lines plus 314 tests are above the approximate slice target because of explicit transport/failure coverage, as recorded by the producer. No file approaches the 400-line module limit. Shared API client/schema/parser/key contracts avoid duplicate boundary logic, and no structural simplification with a concrete benefit was identified.

## Filled scoped engineering self-check

- **checked — PII/boundary:** search request target contains no text; exact body bytes/schema and allowlisted GET parameters verified. No new production logging, storage or telemetry. Hash limitations remain as documented by the producer/reviewer.
- **checked — query/data:** owning response schemas reject malformed input before successful caching; shared query keys, opaque cursors and repeated filter values preserved. Failed-query checks start from an empty cache; no claim about purging older cached success on a later denial.
- **checked — errors/tests:** exact problem statuses/codes/field errors/details, non-problem response and real socket failure asserted; deterministic response queues, ephemeral port, no clock assumptions, sleeps, shared seeds or skipped cases. Every expected request is consumed and resources close in `finally`.
- **checked — shared rules/types/maintenance:** producer's shared minimum/maximum implementation and failing-before evidence inspected through the frozen diff and prior review. No duplicated domain/schema rule, unchecked domain assertion, stub or broadened type added. The ignored proof follows TypeScript boundary discipline; JSON input goes through the actual owning schema.
- **checked — tooling/scope:** no source/config/dependency/screenshot edits, commit/push/merge or lease mutation. Only this report and its ignored proof were written for QA. Report Prettier and tracked whitespace checks PASS.
- **n/a — submit/mutation/editor:** no submit lock, write idempotency, editor keymap, audit event, optimistic rollback, reconciliation, toast or CAS path changed; POST is a read.
- **n/a — visible UI:** no screen, copy, form, skeleton, animation, viewport geometry, menu or responsive variant exists in this slice. Browser accessibility, mobile, screenshots and real UI lifecycle remain consumer gates. The producer's fake-clock debounce checks are retained rather than duplicated here.
- **n/a — server/DB:** no authz or domain module changed; branch coverage for `server/authz/**` / `server/domain/**` was not measured. No schema/migration/seed, guarded table reader, viewer DTO field, server boot switch or SQL ordering change.
- **n/a — lazy UI/actor lifecycle:** no UI error boundary or chunk recovery, actor/session reset, previous-cache denial purge, stale result suppression, selection reset, actual Back/reload or RSC adoption is exercised. Existing response-schema loading order remains covered by owning API client evidence.
- **n/a — heavy/release gates:** no build/size, Playwright, integration/Postgres, Newman, screenshots, application server, hosted CI or deployment. No route consumes these helpers and no shared heavy-resource lock was used. Separate security review remains coordinator-owned.

## Exact limits and next action

This proves the production client can exchange the expected bytes over real HTTP and reject the specified synthetic failures. The local server does not implement application authentication, browser cookies, Origin/CSRF checks, rate limiting, scope filtering or database readers; scripted permission errors do not prove enforcement. Node loopback fetch does not establish browser history/storage/telemetry behavior or deployed-network behavior.

Retain the helper checkpoint. The real consumer must gate requests on READY and close actor/session/denial, tags, RSC hydration, UI/rendering and runtime/bundle gates before feature acceptance. No blocker requiring a production repair was found; the two-repair limit was not used by QA. Usage/cost unknown; no performance claim.
