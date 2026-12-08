# C1-UI-R1 — search transport recovery

**Scoped PASS**, 2026-12-04. MEDIUM complexity / critical PII transport risk. Baseline `586e985`; unused helpers only, no main acceptance or route exposure.

## Implementation

- `lib/queries/candidates.ts`: infinite GET list, POST search and GET filter options through the existing API client and owning response schemas. Search cursor stays in the POST body; GET retains its existing opaque cursor contract. Existing retry policy, abort signal and background activity header are reused.
- `lib/query-keys.ts`: typed list/search/filter-option keys; search contains only filters and an in-memory discriminator. Unsupported tags remain excluded by `CandidateListFilters`.
- `lib/candidate-search-input.ts`: existing server parser supplies D143 minimums; shared maximum and trim-only Unicode counter supply `TOO_LONG`. NUL input remains non-ready.
- `components/candidates/use-candidate-search.ts`: local text, 300 ms trailing debounce, explicit immediate clear and timer cleanup on unmount.
- Two unit files cover body/URL/key separation, both cursor transports, field omission, response validation, exact HTTP problems, network failure, cancellation, schema length parity, debounce and cleanup.

128 product lines plus 314 test lines. R0 sources/tests, server/API/schema, navigation, translations, rendering and database data are unchanged. No production consumer imports the query helpers or hook; the shared key factory's new filter import is type-only and adds no runtime dependency.

## Validation

- Final producer command: `corepack pnpm exec vitest run --project unit tests/unit/candidates/query-transport.test.ts tests/unit/candidates/search-input.test.ts tests/unit/candidates/filters.test.ts tests/unit/candidates/navigation.test.ts tests/unit/candidate-search.test.ts tests/unit/candidate-list-schema.test.ts tests/unit/text-length.test.ts tests/unit/shell/api-client.test.ts` — **177/177 PASS, 8 files**.
- `corepack pnpm typecheck`, focused ESLint/Prettier on the six source/test paths and whitespace checks — PASS.
- Max-length regression: two intended failing-before readiness cases, then one source repair and final PASS. A preliminary test assumption about UTF-16 length was corrected against the real schema before the source repair; no failed production repair or third attempt.
- Root verified the bounded diff, real owning schema/parser and consumer inventory. [Independent critical code review](review-c1-ui-r1.md) APPROVED; [security](security/review-c1-ui-r1.md) and [QA](qa-c1-ui-r1.md) scoped PASS. Code review ran a distinct two-page POST/dehydration proof; security ran two actual-code serialization/cancellation proofs, including a transport that ignores abort.
- Independent QA: **15 scenarios / 16 real HTTP requests PASS** against a temporary loopback server, using real QueryClient/API client/native fetch/schemas. Repeated GET filters and cursor, UTF-8 POST bytes, options, exact HTTP errors, malformed payloads and a dropped socket are covered. The only fetch adapter supplies a loopback base URL; server responses are synthetic. Temporary server and sockets closed; no repair.
- Build/size/shared-screen E2E, real application API/DB and browser checks are not run for this unexposed checkpoint. Producer units substitute fetch; QA's real HTTP checks do not establish application authorization or session handling.

## Limits and next gates

- Raw search stays out of URLs and query keys. Its hash is neither encryption nor anonymization and may collide; raw `q` remains in component state and the query-function closure. No cache persistence is introduced.
- Future consumers must gate on READY, pass validated filters, reset text/selection on the required actor/session boundaries, cancel and remove/isolate cached personal data, and prevent stale responses resurfacing. Distinct search/filter keys are not actor isolation. Debounce alone does not cancel requests.
- Tags/autocomplete, route wiring, RSC hydration, selection/rendering, denial/session handling, runtime/bundle checks and full C1 acceptance remain open. No standalone main merge or third PR for these unused helpers.
- Root holds lease `codex-c1-continue-20261204`; source/test authors and reviewers own disjoint files. No reset/reseed, stored rate-limit deletion, production write or deployment. Usage/cost unknown; no performance or savings claim.
