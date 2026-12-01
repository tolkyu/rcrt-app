# C1-API review fixes (2026-12-01)

Scope: `GET /candidates`, `POST /candidates/search`, `GET /candidates/filter-options` (ADR-021).

| Finding                                        | Status | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Cursor shows the real `last_activity_at`    | Closed | `server/security/candidate-cursor.ts`: AES-256-GCM, random nonce, key = HMAC of `AUTH_RATE_LIMIT_SECRET` with label `hiring:candidate-cursor:v1`, 70 characters; the service opens it, any failure is 400 at `query.cursor` / `body.cursor`. Schema checks shape and length only. Tests: `candidate-list-schema.test.ts` (opaque, tamper, other secret), `candidates-routes.test.ts` (400 on both routes, no echo), paging tests in `candidates-list.test.ts` |
| B. `stage` and `vacancyId` on two applications | Closed | One `EXISTS` in `server/repositories/candidate.ts`; vacancy-scope check kept. Test: V at NEW and W at OFFER does not match `vacancyId=V&stage=OFFER` (list and search)                                                                                                                                                                                                                                                                                        |
| C. Unbounded filter options                    | Closed | `limit 500` in both statements (`CANDIDATE_OPTIONS_MAX`), no extra query; owners by name then id, vacancies newest first; response schema `maxItems: 500`. Test with 501 owners and 501 vacancies                                                                                                                                                                                                                                                             |
| E. Timestamp PostgreSQL rejects gives 500      | Closed | The only timestamp input was the cursor. It is now sealed, and opening also refuses a time outside 0001..9999. Tests: authentic cursors with years 0000, -1, 10000 give null (unit) and 400 (route)                                                                                                                                                                                                                                                           |
| F. Route-level tests                           | Closed | `candidates-routes.test.ts`: CSRF/Origin, 401, Finance 404 equals unknown-object 404, `Cache-Control: private, no-store` on 200 and 404, unknown body key, 101 characters, NUL, cursor, no echo, no search text in log entries, `q` ignored on GET, 121st search 429 with `Retry-After`, no `total`                                                                                                                                                           |
| G. Missing read cases                          | Closed | `candidates-list.test.ts`: soft-deleted by phone and name, owners in options, inactive owner, Team Lead Крипто + Recruiter Гемблінг (own phone, no widening), transferred candidate by list, name, phone and vertical filter                                                                                                                                                                                                                                  |

## Mutation check

Each rule was broken once; the named test failed. "Caught" = at least one failure.

| Broken rule                                         | Result                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Fixed nonce                                         | Caught (opaque)                                                                                   |
| Key independent of secret                           | Caught (other secret)                                                                             |
| Service accepts an unopened cursor                  | Caught (route)                                                                                    |
| No PostgreSQL time range                            | Caught (unit, route)                                                                              |
| Stage and vacancy as two `EXISTS`                   | Caught (list, search)                                                                             |
| Owners / vacancies uncapped; vacancies oldest first | Caught (3 runs)                                                                                   |
| CSRF not checked                                    | Caught                                                                                            |
| No 401 without identity                             | Caught                                                                                            |
| Finance gets 403                                    | Caught                                                                                            |
| `no-cache` instead of `private, no-store`           | Caught                                                                                            |
| Search body not strict                              | Caught                                                                                            |
| Query limit 200                                     | Caught                                                                                            |
| NUL allowed by schema                               | Caught after the test asserted the path `body.q` (the database error mapping alone had hidden it) |
| Cursor echoed in the error                          | Caught                                                                                            |
| Search text in the log                              | Caught after the test used a 2-character query (a too-short query is the one path that throws)    |
| `q` makes the GET list strict                       | Caught                                                                                            |
| 1000 searches per minute                            | Caught                                                                                            |
| `total` in the page                                 | Caught                                                                                            |
| Deleted candidates readable                         | Caught (11 tests)                                                                                 |
| Contacts scope widened to read scope                | Caught                                                                                            |
| Own contacts never match                            | Caught                                                                                            |
| Inactive owners dropped                             | Caught                                                                                            |
| Owner arm ignores the candidate vertical            | Caught                                                                                            |
| Options owners not scoped                           | Caught                                                                                            |

## Still open

| Item                                                       | Owner                                     |
| ---------------------------------------------------------- | ----------------------------------------- |
| Rotating `AUTH_RATE_LIMIT_SECRET` makes open cursors a 400 | Accepted: a page reload restarts the list |
| Probation `daysLeft` and `poolOnly` 400                    | Owner decision (ADR-021 errata)           |
