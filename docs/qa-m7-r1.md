# M7-R1 QA — D150, VAC-04, UI-04

STATUS: DONE — assigned M7-R1 QA complete; 984-case union accounted for, with 925 PASS / 59 existing conditional skips after focused test repairs. Coordinator owns overall acceptance and publishing.

- Scope: one header vertical filter on desktop and phone; URL/scope semantics, lazy loading/retry and list consumers.
- Verified source: `b0f3216`, M7 implementation `2d2ccfd`, compared with main `3052028`. Existing concurrent documentation changes preserved. MEDIUM complexity, standard UI risk; no nested workers.
- Execution authorized after owner-approved lease recovery. Checkout lease belongs to coordinator `codex-m7-continue-20261203`; heavy phases use worker-owned `codex-m7-qa-20261203`.

## Shared-screen matrix

Run every case in these 28 files, without title-based exclusions:

| Cohort                               | Files under `tests/e2e/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop, then mobile                 | `shell.spec.ts`, `shell-layout.spec.ts`, `shell-hydration.spec.ts`, `shell-navigation.spec.ts`, `ui-foundation.spec.ts`, `vacancies.spec.ts`, `vacancies-screens.spec.ts`, `vacancies-create-basics.spec.ts`, `vacancies-draft-close.spec.ts`, `vacancies-draft-forward.spec.ts`, `vacancies-edit.spec.ts`, `vacancies-edit-access.spec.ts`, `positions.spec.ts`, `positions-screens.spec.ts`, `vacancy-draft-screens.spec.ts`, `vacancy-entry-screens.spec.ts`, `vacancy-form-screens.spec.ts`, `vacancy-toast-screens.spec.ts`, `profile.spec.ts` |
| Request desktop, then request mobile | `vacancies-create-draft-count.spec.ts`, `vacancies-draft-actions.spec.ts`, `vacancies-denial-back.spec.ts`, `vacancy-request.spec.ts`, `vacancy-assignment.spec.ts`, `vacancy-share.spec.ts`, `vacancy-team-screens.spec.ts`, `vacancy-content-preview-layout.spec.ts`, `vacancy-content-edit.spec.ts`                                                                                                                                                                                                                                              |

Each parent-managed heavy-lock phase stays below ten minutes. After validating saved sessions, reuse them with `--no-deps`; refresh expired identities only as authorized. No seeds, resets or rate-limit deletion on persistent port 55322.

## Final results — 2026-12-04

| Cohort          | Collected | PASS after focused corrections | Existing conditional skips | Remaining |
| --------------- | --------: | -----------------------------: | -------------------------: | --------: |
| Desktop         |       360 |                            355 |                          5 |         0 |
| Mobile          |       360 |                            335 |                         25 |         0 |
| Request desktop |       132 |                            124 |                          8 |         0 |
| Request mobile  |       132 |                            111 |                         21 |         0 |
| Total           |       984 |                            925 |                         59 |         0 |

- All 28 files executed in both applicable projects, without functional title exclusions. `.cache/m7-r1-qa/accounting.json` independently matches 56 file/project pairs against the original collection: 984 cases, zero mismatches. Initial results were 921 PASS / 59 skips / 4 failures; four corrected cases passed focused verification. Diagnostic reruns and deliberate PNG capture runs do not inflate unique coverage.
- Skips are existing device/layout guards (touch versus keyboard/hover, desktop preview versus phone, and viewport-specific captures). No new skip or disabled assertion was added. No unresolved failed case remains in this matrix.
- Request batches: desktop 44/2, 44/6, 36/0; mobile 40/6, 38/12, 33/3 (PASS/skip). Mobile C 114/4; mobile D 62/0. Each run used one worker and a 540-second global timeout; the longest completed batch was 4.7 minutes.
- Final `git status --short screenshots tsconfig.json` is empty. Only the separately approved eight header PNG paths were generated earlier and published by the coordinator. No further PNG generation on resume.
- Shared heavy lock released. Per coordinator's explicit follow-up, verified servers were transferred alive for read-only R2 baseline: 3100 PID 17944 and 3101 PID 864; metadata `.cache/m7-r1-qa/server-{3100,3101}.json`. Coordinator/R2 owns their next exclusive use and exact-PID shutdown. Checkout lease remains coordinator-owned.

## Local capture mode

Set `$env:E2E_SCREENSHOT_ASSERTIONS_ONLY='1'` only in the local test process. Then run `corepack pnpm exec playwright test <explicit-files> --project=<cohort> --no-deps --workers=1 --global-timeout=540000`.

`captureScreen` retains focus handling, settling, horizontal-overflow assertions, viewport resizing and restoration. The mode skips only directory creation, PNG writes/copies and attachments. A truthy `CI` rejects the mode; ordinary captures remain unchanged. First screen execution must prove the tracked PNG tree stays clean. Only the new phone header state is eligible for a separate V-block capture.

## Executed validation

- Fresh `corepack pnpm build` and `corepack pnpm perf:size` — PASS. Tool-reported gzip sizes (decimal kB, rounded): vacancies 173.33; positions 163.55; new 181.52 / 185; draft edit 182.10 / 185; request 162.07; content edit 169.79; card 167.64. Other routes remain below their 180 kB budgets. These build budgets do not establish runtime performance.
- Existing collection artifact: 28 files, 984 cases (360 desktop, 360 mobile, 132 request desktop, 132 request mobile). No title exclusions in the functional matrix.
- Existing persistent Supabase containers were stopped; started exactly DB/Auth/Kong/REST/Storage/Inbucket without reset, reseed or rate-limit deletion.
- Copied saved auth states from the hydration checkout. Head Recruiter and recruiter2 reused their sessions successfully. Nine rejected states were refreshed with named setup cases: 9 PASS. No credentials included in evidence.
- First desktop batch: `shell-hydration.spec.ts`, `shell-layout.spec.ts` — 8 PASS, 2 existing touch-only skips. Actual rejected-chunk retry and 320 px unknown-vertical clearing passed. `git status --short screenshots tsconfig.json` produced no changes. Shared lock released and owned servers stopped for the hydration diagnostic slot.
- Desktop A (`positions`, `profile`, `shell-navigation`, `shell`, `ui-foundation`): 61 PASS, 1 viewport skip, 1 initial FAIL. The lazy-menu test matched the bare `verticalFilterTitle` dictionary key in the eager global-error bundle. Coordinator repair attempt 1, commit `3cfefab`, changes only the detector to the actual `("verticalFilterTitle")` menu call; focused rerun passed below. Application source is unchanged, so the existing build remains valid.
- First capture-helper preservation proof: Desktop A includes profile captures in assertion-only mode; after completion `git status --short screenshots tsconfig.json` remained empty. Geometry and overflow assertions executed without PNG writes.
- Desktop B (`positions-screens`, `vacancies`, `vacancies-screens`): 105 PASS, 1 viewport skip, 1 initial FAIL. The keyboard test still expected the removed table vertical selector immediately after the search input; D150 places it in the header. Root corrected the obsolete tab stop; focused rerun passed below. PNG and tsconfig remained clean. Lock released and own servers stopped for a second bounded hydration diagnostic slot.
- Root test-only repairs `3cfefab` and `610aa4d`: focused desktop rerun **2/2 PASS**, menu laziness and keyboard sequence. Initial failures above remain recorded; one correction per distinct failure, no product/build change.
- Correct mobile `vacancies.spec.ts`: 45 PASS, 7 existing viewport skips, 1 initial FAIL. Repaired keyboard scenario passed. The failure waited for the obsolete mobile «Ще» button at line 888; current navigation offers Profile directly. Root repair and focused pass recorded below.
- Runner correction: a scalar single-file selection accidentally launched the 433-case mobile project. It was interrupted after detecting wrong collection; its partial results are excluded. The runner now forces an explicit array, requires a nonempty selection and records per-batch file metadata. Confirmed collection for the corrected mobile run: exactly 53 cases. Future outputs use separate per-batch directories.
- New-state capture runs: exact header-switcher capture scenario, desktop 1 PASS and mobile 1 PASS. Capture mode deliberately enabled only for these runs, producing exactly four `32-admin-vacancies-header-vertical-crypto-{desktop,mobile}-{light,dark}.png` files in `screenshots/phase-2/` and their four `screenshots/latest/` copies. These capture runs are separate from full functional-matrix accounting; root completed scoped UX review and gallery publication.
- Reconciled after the interrupted worker session: desktop C 118 PASS; desktop D 61 PASS / 1 viewport skip; mobile shell 5 PASS / 5 viewport skips; mobile A 59 PASS / 3 viewport skips / 1 FAIL. No completed file was repeated on resume.
- Root navigation repair `053991b`: focused mobile header-to-profile navigation **1/1 PASS**. The original obsolete-«Ще» timeout remains recorded above. Root reviewed all four new images, checked paired hashes, regenerated the gallery successfully and published the eight PNG paths; scoped visual review: `docs/ux/review-m7-r1.md`.
- Mobile A's additional failure: `shell.spec.ts:232` reached the skip link and main, then the user-menu Profile item was absent after a click. Unchanged-code diagnostic rerun **1/1 PASS**, which did not prove a fix. Root's first test correction preserves native skip/main checks and waits for actual UserMenu React handlers before clicking. Focused corrected scenario: **desktop 1/1 PASS, mobile 1/1 PASS**. SSR early-click safety remains a separate investigation; this test establishes only post-readiness behavior, not the safety of early presses or a confirmed application defect.
- Hosted PR checks at `053991b`: 13 / 13 successful per coordinator before the final shell readiness test correction. Coordinator owns verification on its eventual published head. No application source changed after the verified build.
- Private execution logs: ignored `.cache/m7-r1-qa/`; raw browser failure artifacts stay local.
- `corepack pnpm exec eslint tests/e2e/screens.ts --max-warnings=0` — PASS.
- `corepack pnpm exec prettier --check tests/e2e/screens.ts` — PASS.
- `git diff --check` — PASS.

## Limits and handoff

- Newman and dev-ui were intentionally CI-only; no local full CI duplicate, broad screenshot regeneration or full performance benchmark. Build size is not runtime responsiveness evidence.
- Existing early UserMenu click timing concern remains outside M7-R1 acceptance; root records the initial failure and causal uncertainty separately. No remaining M7-R1 matrix case is unexecuted.
- R2/F11, broad V-block/Phase 2 acceptance and hydration performance acceptance are separate work. No merge or deployment by QA.

## Code quality (thermo-nuclear)

- Scope: M7 product diff against `3052028`, the capture-helper mode and root's focused test corrections. No application edits by QA.
- No blocking structural finding. Header URL parsing remains in the existing canonical helpers; the duplicated table selector is removed. The disabled unknown-vertical item does not introduce a second permission rule. Retry recreates lazy instances only on an explicit attempt, within the existing load boundary.
- No new `any` or unvalidated cast in the product slice, giant-module growth, copied submit flow or server-layer leak found. Existing larger vacancy view becomes smaller. No additional decomposition request or non-blocking maintainability finding.
- `deslop`, `no-comments` and `subtract-before-you-add` applied as scoped inspection; no product rewrite or comment-only churn.

## Engineering self-check

Filled against `docs/engineering-self-check.md`; numbers are the ordered checklist items within each named section. Grouped ranges apply to every item in the range.

| Checklist items                                  | Result and evidence / reason                                                                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Submit and mutation paths 5, 15                  | Checked: rejected preload promises are caught; navigation adds only the existing non-PII vertical/filter values.                                                                                                     |
| Submit and mutation paths 1–4, 6–14              | n/a: this slice changes a filter and its layout; no submit, editor, mutation, cache reconciliation or scoped write implementation changes. Existing form regressions run in the shared-screen matrix.                |
| Lazy code 1, 3, 4                                | Checked: blocked actual header chunk, visible local retry and recovery; existing LoadBoundary/Suspense; dependency-free feedback.                                                                                    |
| Lazy code 2, 5                                   | n/a: no validator-loaded mutation or navigation/refresh toast introduced.                                                                                                                                            |
| Tests 2, 3                                       | Checked: unknown/single/all and failed-import paths have focused tests; coordinator's existing focused unit evidence retained rather than repeated.                                                                  |
| Tests 5, 6                                       | Checked: existing per-project fixture cleanup and deterministic capture clocks preserved; no new sleeps or seed assumptions added. Both request projects completed their fixture lifecycle tests.                    |
| Tests 1, 4                                       | n/a: no new audit action or rich-text baseline change.                                                                                                                                                               |
| Budget and structure 1, 3, 4, 6, 8, 11, 22       | Checked: fresh production build/size; existing helpers reused; no growing giant component; header placeholder and role-specific allowed/unknown state; real lazy retry and inert loading slot.                       |
| Budget and structure 10                          | Checked: local capture-only switch explicitly rejects truthy CI; no deployment test switch introduced.                                                                                                               |
| Budget and structure 14                          | Checked: mobile form-screen geometry, including 320/360/390 px footer and summary-link assertions, passed.                                                                                                           |
| Budget and structure 2, 5, 7, 9, 12, 13, 15–21   | n/a: no duplicated submit flow, numbered copy, server eligibility, query key, resolver, mirrored validator, count mutation, schema list or optimistic-update change.                                                 |
| Rules check 2–4, 6–8, 10, 13, 14, 16, 23, 27, 29 | Checked: scoped skills; no unrelated comment churn; only authorized PNGs; default build directory; one heavy run; UX contract updated by coordinator; stable retry boundary; SSR placeholder; build budget measured. |
| Rules check 11                                   | Checked: each root test correction has the original failing log and focused passing rerun. No QA product bug fix; runner repair verified exact collection before more runtime.                                       |
| Rules check 1, 24, 26                            | Checked: complete 984-case shared-screen union, focused repaired cases and final report formatting. Earlier coordinator unit/typecheck/lint evidence retained; no full local CI duplication.                         |
| Rules check 5, 9, 12, 15, 17–22, 25, 28          | n/a: no security finding, validator fragment, cloned wrapper, extracted shared rule, DTO, scoped SQL, delete/date reader, DB ordering or server-load change.                                                         |

- Domain/authz branch coverage: not remeasured; no `server/domain/**` or `server/authz/**` change in M7-R1.
- Baseline: Codex QA worker, MEDIUM / standard, zero nested agents. Token, cache, cost and reliable aggregate tool-count metrics unavailable. No savings claim.
