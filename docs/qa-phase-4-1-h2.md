# H2 payout screen evidence

STATUS: NEEDS_REVIEW. BONUS-13 / STAT-08 / D308, ADR-032 and STORY-BONUS-13-1.

## Baseline and files

- Clean verified H1 `39c81fcea9ae20288edfcb4ac480e675590d0ef9`; created local `codex/p41-bonus-payout-h2` in `D:/orca/recruiting-app/p41-codex-g2`. H1 branch/push remains intact. Lease `codex-h2-20261230`.
- Critical financial marking UI. No backend/schema/migration/CSV changes, agents, commits, pushes, PRs or merges.

| Exact files                                                                                   | Responsibility                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/(app)/statistics/bonuses/page.tsx`                                                       | Effective `bonus.mark_paid` capability, actor ID, and current Kyiv month passed from RSC; no role-name authorization.                                                                                            |
| `components/bonus/bonus-parts-view.tsx`                                                       | Capability-gated lazy payout panel; filter-keyed remount clears selection; read-only viewers retain existing rows.                                                                                               |
| `components/bonus/bonus-parts-rows.tsx`                                                       | Desktop checkbox/action column, mobile card controls, non-self eligible earned selection and paid undo action; 44 px checkbox label target. Finance still receives no candidate links from the existing service. |
| New `components/bonus/bonus-payout-panel.tsx`                                                 | Loaded selection capped at 200; exact count/sum, clear, stale-state notice, selection intersection with eligible loaded rows, dialog selection snapshot and focus restoration.                                   |
| New `components/bonus/bonus-payout-dialog.tsx`                                                | Shared ConfirmDialog; bounded current/default month and undo reason 1–500, synchronous pending lock, manual idempotent retry, MFA prompt without auto retry, refresh/clear after stale/denied write.             |
| New `lib/bonus-payout-selection.ts`                                                           | Pure eligibility, BigInt totals, most-recent earned month and next-month bound using the existing calendar-month helper.                                                                                         |
| New `lib/queries/bonus-payout.ts`                                                             | Dynamic H1 schema validation before the request, approved endpoints/result schema, caller's Idempotency-Key.                                                                                                     |
| `lib/i18n/bonus-parts-messages.ts`, `messages/uk.json`                                        | Ukrainian payout copy and complete shared dialog/MFA/form namespaces.                                                                                                                                            |
| `vitest.config.ts`                                                                            | Coordinator-approved single focused DOM-test registry entry.                                                                                                                                                     |
| New `tests/unit/bonus/{payout-view,payout-request}.test.ts`, `tests/e2e/bonus-payout.spec.ts` | Focused behavior, schema, mutation safety and real browser coverage.                                                                                                                                             |
| This report                                                                                   | Validation, decisions and boundaries.                                                                                                                                                                            |

## Behavior

- Only a viewer with the effective payout grant gets controls; actual H1 authorization stays authoritative. Selection only includes non-self `EARNED` parts, 1–200. Loaded selection never means all server pages. `PAID` undo is per row and requires a reason. Deactivated recipients remain selectable.
- Month defaults to the RSC Kyiv month, clamped upward if a selected earned month is later. Minimum is the most recent selected earned month; maximum is next Kyiv month. Backend revalidates all bounds.
- A synchronous lock is set before imports/network work. The same unchanged retry uses the same key; a changed command body gets a fresh key. No offline queue or automatic mutation retry.
- Success invalidates bonus lists/options/totals and candidate reads, awaits the refresh barrier, then clears/closes. 403/404/409 refresh and clear selection with the changed-list notice. MFA stays in the dialog with the existing step-up link and blocks resubmission.
- Focus returns to the connected enabled opener, otherwise the loaded-selection button, otherwise the persistent state filter when the last list row disappears. Filter changes remount and clear selection.
- Lazy dialog failures retain selection and create a fresh lazy component for a subsequent open. No request can run before schemas are available.

## Actual validation

Direct installed Node package CLIs were used because this checkout shares node_modules; no dependency/configuration install was performed.

| Check                        | Command/result                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI and existing render       | `node node_modules/vitest/vitest.mjs run tests/unit/bonus/payout-view.test.ts tests/unit/bonus/parts-render.test.ts` — final 17 passed: 10 payout UI and 7 existing render cases.                                                                                                                                                            |
| Request/schema boundary      | Same CLI, `tests/unit/bonus/payout-request.test.ts` — final 5 passed. Total 22 unique focused unit cases. Pins UI 200 limit to H1's actual schema; empty IDs and invalid undo reasons cannot send a request.                                                                                                                                 |
| Static checks                | `node node_modules/typescript/bin/tsc --noEmit`, direct ESLint `--max-warnings=0`, Prettier `--check` on changed files, `git diff --check` — passed. Final build also checks final TypeScript/lint.                                                                                                                                          |
| Final build                  | `node --env-file=.cache/g2-qa.env node_modules/next/dist/bin/next build` — passed; `.cache-h2-build.log`.                                                                                                                                                                                                                                    |
| Final size                   | `node scripts/client-size-config.mjs`, `node node_modules/size-limit/bin.js --config .cache/client-size-limit.json` — all pass; statistics bonuses **158.41 kB gzip / 180 kB**; `.cache-h2-size.log`.                                                                                                                                        |
| Final screen E2E             | `node --env-file=.cache/g2-qa.env node_modules/@playwright/test/cli.js test tests/e2e/bonus-payout.spec.ts tests/e2e/bonus-statistics.spec.ts --project=e2e-desktop --project=e2e-mobile --workers=1 --no-deps --output=.cache/h2-final` — 12 passed; `.cache-h2-final.log`. Earlier desktop setup also passed all 11 real sign-in sessions. |
| Added filter reset assertion | Same H2 spec, both projects, `--grep 'marks one earned part' --output=.cache/h2-filter-proof` — 2 passed after strengthening the same real flow to prove selection clears across URL month-filter changes; `.cache-h2-filter-proof.log`.                                                                                                     |

UI tests cover non-self eligibility, loaded cap, count/exact cents/large BigInt, month boundaries/year rollover, duplicate press, unchanged retry key, conflict reset, MFA without retry, required undo reason, and focus after success. Real E2E marks a seeded earned part as Finance, verifies the paid API row, undoes with a reason, verifies earned state, and restores the seed if a partially completed flow fails. It also checks Recruiter/Head Recruiter have no controls, chunk failure/retry with zero writes, and existing Statistics role/navigation/filter behavior. Axe passes on both mark and undo dialogs at desktop/mobile. No numeric runtime-performance claim is made.

## Failure evidence and correction

- Initial reason UI exposed `MISSING_MESSAGE: Could not resolve form`; the scoped message picker now includes the existing form namespace and the throwing-intl-error component test passes.
- The browser test `a failed payout dialog chunk retries without any write` first blocked the real chunk containing `payout-month`, restored network access and failed on second open: `getByRole('alertdialog')`, `Expected: visible`, `element(s) not found`. The cached rejected React.lazy component was replaced with a fresh factory result after failure. The exact browser test now passes on both viewports and observes zero POST writes.

## QA ownership and screenshots

- All build/size/browser windows were serialized under `D:/recruiting-wt/.integration.lock`, owner `codex-h2-20261230`.
- Only owned isolated `codex-p41-requests-qa`, API 59321 / DB 59322, was started from its existing migrated/seeded backup. No shared dev DB writes, resets, migrations or new provisioning were performed. Payout/undo tests use the real H1 endpoints; the fixture ends earned again. Audit history from these local checks is append-only.
- Capture **505** was explicitly reserved by the coordinator. Fixed browser clock/reduced motion; desktop/mobile PNGs visually inspected, no unrelated gallery changes.
- Files under `.cache/h2-final/e2e-bonus-payout-Finance-m-58f1d--it-with-a-reason-BONUS-13--e2e-{desktop,mobile}/`: `505-finance-bonus-payout-desktop-light.png`, `505-finance-bonus-payout-desktop-dark.png`, `505-finance-bonus-payout-mobile-light.png`. Native month picker wording follows the browser locale; application copy is Ukrainian.

| Before                                | After                                                                     | Why                         |
| ------------------------------------- | ------------------------------------------------------------------------- | --------------------------- |
| Read-only bonus rows                  | Grant-gated desktop/mobile payout controls and exact selected total       | BONUS-13 / STAT-08          |
| No payout confirmation                | Shared accessible confirmation with bounded month or required undo reason | Approved H1 contract, D308  |
| Rejected dialog chunk remained cached | Fresh lazy component on retry, selection preserved, no write              | Recoverable network failure |

## Filled self-check and review boundary

| Checklist area                                                                               | Result                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Double press, Enter, pending lock, retry identity                                            | checked: synchronous lock, dialog stays locked through refresh, unchanged key reused; unit tests pass                                                                                                         |
| Failure, MFA, 409, unmount/cache behavior                                                    | checked: explicit handled promise path; refresh runs before local close; late response still invalidates caches; no auto retry; conflict clears selection                                                     |
| Reason validation, month, no dropped patch fields                                            | checked: existing ConfirmDialog visible/length/refused-character validation; H1 schemas loaded/parsed before fetch; complete command body; schema-boundary tests                                              |
| Authz/isolation and PII                                                                      | checked: effective grant gates RSC props, non-self row predicate; server H1 remains authoritative; Finance has no candidate links; no names/reasons in URLs/logs                                              |
| Messages/lazy chunks/accessibility/focus                                                     | checked: scoped picker tested with throwing intl handler; actual blocked-chunk regression passes; axe for both dialogs; keyboard confirmation/focus test; 44 px checkbox labels                               |
| Pure helpers/money/time/keys                                                                 | checked: BigInt totals; injected RSC Kyiv month; existing calendar helper; shared query-key factory and H1 validators                                                                                         |
| Tests, budget, source style, shared resources                                                | checked: focused matrix and final build/size; no new comments, production fixtures or any; bounded components; design/subtraction/TypeScript/TDD/deslop/no-comments rules; isolated stack and serialized lock |
| API generation, SQL/migrations, file/storage/editor, cron/CAS and event/audit implementation | n/a: H1 already owns these unchanged paths; UI writes only through its approved endpoints                                                                                                                     |
| Optimistic rollback and other absent shared-form/broadcast/credential paths                  | n/a: no optimistic write or such path introduced                                                                                                                                                              |

Manual: Finance → Statistics → Bonuses → Earned; choose a non-self part, inspect count/total and month, confirm; filter Paid, undo with a reason. Recruiter/Head Recruiter remain read-only. This changes bookkeeping marks only.

Source was frozen as a reviewable diff. Independent code/security/performance review and the full V-block suite remain with the coordinator. Backend H1 tests were not duplicated because no backend changed. No commits/pushes were made at the initial review handoff. Token/cost totals unknown.

## Authorized gallery delivery — 2026-12-31

- Reviewed 505 desktop light/dark and mobile light PNGs were copied unchanged into `screenshots/phase-4/` and `screenshots/latest/`.
- Reserved 506 captures the distinct undo-payment dialog, including its required reason: `506-finance-bonus-undo-desktop-light.png`, `506-finance-bonus-undo-desktop-dark.png`, `506-finance-bonus-undo-mobile-light.png` in both gallery directories. The mobile result was visually inspected.
- `tests/e2e/bonus-payout.spec.ts` now captures 506 through the established `captureScreen` helper during the existing Finance flow. Desktop returns from dark to light before its second capture. No application behavior changed.
- Localized 505/506 headings and explicit three-variant registration were added to `scripts/screenshot-gallery.mjs`; only phase-4/latest generated indexes changed.
- Dedicated QA project `codex-p41-requests-qa`, API 59321 / DB 59322, was restarted under lease/shared lock `codex-h2-delivery-20261231`. Only the affected screenshot flow ran: both viewports with `--grep 'marks one earned part' --output=.cache/h2-gallery` — **13 passed**, comprising 11 sign-in setup cases and 2 real mark/undo/capture flows. `.cache-h2-gallery.log`. Both flows restored the part to earned state.
- `node scripts/screenshot-gallery.mjs`, `node --check scripts/screenshot-gallery.mjs`, focused ESLint, Prettier checks and `git diff --check` passed. Previous application validation was reused. User explicitly authorized committing and a non-force push after this gallery addition; no PR/merge is included.
