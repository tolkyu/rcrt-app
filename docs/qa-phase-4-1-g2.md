# G2 bonus statistics evidence

STATUS: NEEDS_REVIEW. PRD: BONUS-14, BONUS-20, STAT-06/07/09, UI-04, D28; ADR-032, STORY-BONUS-14-1.

## Scope and baseline

- Checkout: `D:/orca/recruiting-app/p41-codex-g2`; branch `codex/p41-bonus-screens-g2`; baseline `4ef0e8ec`; initially clean.
- Lease: `codex-g2-20261230`. Complexity MEDIUM; risk critical because bonus visibility includes financial data. No agents spawned, commits, pushes, migrations changed, payout/CSV/candidate-card changes.
- Existing services and server authorization are unchanged. UI controls derive own-only visibility from the effective `bonus.read` grants.
- `/statistics` redirects to `/statistics/bonuses`; permitted navigation includes Statistics. Finance lands there and sees only Statistics/Profile.

## Files

- `app/(app)/statistics/page.tsx`, `app/(app)/statistics/bonuses/{page,layout,loading}.tsx`: permission guard, metadata, RSC list/options prefetch and Query hydration.
- `components/bonus/bonus-parts-{view,filters,rows}.tsx`: four totals, URL filters, nearest-date default, recipient sorting for broad grants, responsive table/cards, loading/empty/error/retry/pagination, inactive recipients, conditional application links, stale-data hiding on authorization loss.
- `lib/bonus-part-filters.ts`, `lib/queries/bonus-parts.ts`, `lib/i18n/bonus-parts-messages.ts`, `lib/{nav,query-keys}.ts`, `messages/uk.json`: shared URL parsing, lazy response schemas, query keys, complete scoped messages, navigation.
- `tests/unit/bonus/{part-filters,parts-render}.test.ts`, `tests/unit/shell/nav.test.ts`, `tests/integration/bonus-part-list.test.ts`, `tests/e2e/{bonus-statistics,shell-navigation}.spec.ts`: focused coverage and exact affected navigation expectations.
- This evidence file.

## Validation

The checkout uses a node_modules junction. `corepack pnpm` attempted dependency reconciliation and stopped because it required a TTY; validation used the installed package CLIs directly through Node. No dependency changes were made.

| Check                            | Actual command/result                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filters and navigation           | `node node_modules/vitest/vitest.mjs run tests/unit/bonus/part-filters.test.ts tests/unit/shell/nav.test.ts` — 64 passed                                                                                                        |
| Rendering, messages and failures | `node node_modules/vitest/vitest.mjs run tests/unit/bonus/parts-render.test.ts` — final 6 passed                                                                                                                                |
| Scoped queries and cursor        | `node --env-file=.env.example node_modules/vitest/vitest.mjs run --project integration tests/integration/bonus-part-list.test.ts` — final 83 passed                                                                             |
| Typecheck                        | `node node_modules/typescript/bin/tsc --noEmit` — passed on final source/tests                                                                                                                                                  |
| Lint and formatting              | Direct ESLint with `--max-warnings=0` and Prettier `--check` over all changed TS/TSX/JSON — passed                                                                                                                              |
| Build                            | `node --env-file=D:/orca/recruiting-app/p3-s11-pr/.env.local node_modules/next/dist/bin/next build` — passed; `.cache-g2-build.log`                                                                                             |
| Bundle                           | `node scripts/client-size-config.mjs` then `node node_modules/size-limit/bin.js --config .cache/client-size-limit.json` — passed; bonuses 157.99 kB gzip / 180 kB, statistics redirect 151.26 kB / 180 kB; `.cache-g2-size.log` |
| Desktop screen and shared shell  | Playwright `bonus-statistics.spec.ts shell-navigation.spec.ts --project=e2e-desktop --workers=1` — 16 passed, including 11 session setup tests; `.cache-g2-e2e-qa-desktop.log`                                                  |
| Mobile screen and shared shell   | Same specs, `--project=e2e-mobile --workers=1 --no-deps` — 5 passed; `.cache-g2-e2e-qa-mobile.log`                                                                                                                              |
| Final screen proof               | `bonus-statistics.spec.ts --project=e2e-desktop --project=e2e-mobile --workers=1 --no-deps --output=.cache/g2-screen-proof` — 6 passed; `.cache-g2-e2e-proof.log`                                                               |

Integration adds recipient keyset pagination for Admin, Finance, Head Recruiter and Recruiter; equal-name recipient UUID/date/part-ID ties; scoped option values for every existing actor fixture; exact TL/HR/Head HR/no-role/MFA denials. Existing list tests retain scope, totals and link checks.

Browser checks use real migrated/seeded data and authenticated sessions: Finance totals, recipient sorting, desktop rows/mobile cards, no application links, URL month change, own-only Recruiter controls and reload, TL/HR/Head HR 404. Axe WCAG checks pass for Finance and Recruiter on both viewports; Finance has no page-wide horizontal overflow at 390 px. Desktop/mobile PNGs were inspected visually. No screenshots are committed at this slice gate; shell tests' incidental overwrites of existing screenshots were restored.

## Isolated QA environment

All integration/build/browser work ran serially under `D:/recruiting-wt/.integration.lock`, owner `codex-g2-20261230`.

The initial browser probe against the pre-existing shared dev stack failed because `to_regclass('app.bonus_part')` returned null. That stack was read only and was not migrated. The successful browser runs used the previously owned, stopped `codex-p41-requests-qa` Supabase project at `D:/recruiting-wt/codex-p41-requests-qa`, API 59321 / DB 59322, with no competing running containers. Existing migrations, runtime-role provisioning and demo index/auth/vacancy/candidate seeds ran there, without a reset. A private ignored `.cache/g2-qa.env` holds the derived QA settings. Startup needed APP_URL and EMAIL_FROM added to the generated CI environment; no product workaround was introduced.

Final visual proof:

- `.cache/g2-screen-proof/e2e-bonus-statistics-Finan-fc8fc-ed-navigation-BONUS-14-D21--e2e-desktop/bonus-statistics.png`
- `.cache/g2-screen-proof/e2e-bonus-statistics-Finan-fc8fc-ed-navigation-BONUS-14-D21--e2e-mobile/bonus-statistics.png`

Manual: sign in as `finance@demo` on the isolated QA environment, open Statistics → Bonuses, change recipient sort and payout month. Sign in as `recruiter1.gambling@demo` to verify recipient/vertical/sort controls are absent. Use HR/TL sessions to verify the direct route returns 404.

## Filled engineering self-check

| Checklist area                                                                                                                                   | Result                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Submit, idempotency, mutation rollback, events, cache writes, background finalizers, upload/storage, editor/textarea, cron and write-order items | n/a: this slice is entirely read only and introduces none of those paths                                                                                                                                     |
| Rejected read promises, retry, background failure, stale authorization, scope                                                                    | checked: TanStack read lifecycle; retry UI; tests retain data on network failure and hide rows/totals for authorization loss; server scope unchanged                                                         |
| PII URL and logs                                                                                                                                 | checked: URL contains only typed filter IDs/state/month/sort; no search text or new logging                                                                                                                  |
| Nested messages                                                                                                                                  | checked: shared picker includes bonusParts/common/states; rendering tests throw on intl errors                                                                                                               |
| Lazy code/chunk failure                                                                                                                          | checked: API schemas load inside the existing retryable query path; no new React.lazy UI or write-before-import path                                                                                         |
| Tests, stable time/order, fixtures                                                                                                               | checked: ISO-day formatting, deterministic ties, disposable integration DB, real seeded QA stack; read-only browser specs require no fixture cleanup                                                         |
| API regeneration and audit labels                                                                                                                | n/a: no API schema, endpoint, DTO or event changes                                                                                                                                                           |
| Structure, shared rules, keys, types, no comments/slop                                                                                           | checked: focused components below 400 lines, shared constants/parser/key factory, schema-derived types, no new comments or production mocks; design/subtraction/TypeScript/deslop/no-comments skills applied |
| Bundle, screenshots, responsive layout, accessibility                                                                                            | checked: build and measured route budget pass; desktop/390 px screenshots inspected, axe passes; committed screenshots deferred to V-block per D129                                                          |
| Tooling safety and shared resources                                                                                                              | checked: lease and serialized lock; no dependency/configuration changes, no leftover alternate Next build dirs, no shared DB writes; only assigned source/test/report files remain changed                   |
| Remaining checklist items about absent forms, optimistic writes, candidate mutations, broadcasts, credentials and migrations                     | n/a: none are introduced or modified                                                                                                                                                                         |

## Review boundary

Independent code/security/performance review and final V-block acceptance remain with the coordinator. No runtime API perf benchmark or Newman/full suite was duplicated locally. Token/cost metrics are unknown. Frozen source is a reviewable working diff rather than a commit.
