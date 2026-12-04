# M7-R2 — recovery evidence

Status: independent code/security/performance reviews passed; shared-screen acceptance in progress.

Current checkpoint, 2026-12-04: source `1ef5729` integrated with accepted main `0344495` as `fd90416`, without application-source changes. Desktop union is complete: **341 cases, 336 PASS / 5 conditional SKIP**. Remaining mobile/request union: **605 cases**, not passes. Five geometry cases and the actual first-row comparison pass. Fresh production artifact and route size caps are verified with the build-exit limitation below. UX captures and final hosted CI remain open.

- Base: `053991b`, branch `tolkyu/m7-r2`, checkout `m7-verify`.
- Complexity MEDIUM; standard UI risk. Root lease `codex-m7-r2-20261203`; worker does not manage it.
- Scope: M7/F11, VAC-04/UI-04, D97/D99. Stopped `D:/recruiting-wt/m7` was read only; no PNG recovered.

## Changes and preserved contracts

| Before                                 | After                                                                 | Purpose                              |
| -------------------------------------- | --------------------------------------------------------------------- | ------------------------------------ |
| Desktop title can wrap without a bound | Three visible lines; full DOM/accessibility name and native title     | F11                                  |
| Multi-row shared toolbar layout        | Vacancy-local wrapped flex toolbar, same translated region/slot/reset | Raise first row; measurement pending |
| Roomier table padding                  | Compact loaded/loading padding and subtle head surface                | Matching table geometry              |
| Selected urgent row has primary tint   | Urgent tint/edge plus primary selection outline                       | Distinct urgency in both themes      |

Original role/viewport columns, title minimums, horizontal scrolling, sticky actions, 22rem inspector, draft/status grants, URL handlers, prefetch and Back paths remain intact. No shared FilterBar edit, phone filter, COLUMN_DROP, packages, motion, server/data change or publishing.

## Executed checks

- Frozen install passed; lockfile unchanged.
- `vitest run --project unit tests/unit/vacancies/{vacancies-ui,vacancy-ui-polish}.test.ts`: **55/55 PASS**.
- `vitest run --project unit tests/unit/vacancies/{urgency-filter,vacancies-filters,vacancy-ui-final}.test.ts`: **20/20 PASS**.
- Latest `corepack pnpm typecheck`: **PASS**, includes new geometry spec.
- Focused ESLint on six components, two units and geometry spec: **PASS**.
- Ignored static-skeleton render check: **PASS** with automatic JSX. Initial tsx invocation used classic JSX and failed `React is not defined`; matching Playwright automatic JSX resolves that check.
- Initial new role test failed because its fixture had a null team lead; explicit synthetic team lead fixed it. No production change was needed. No failing-before product reproduction is claimed: F11 needs actual browser layout; unit coverage preserves nearby contracts.

## Required runtime gates

At the implementation checkpoint no build/server/Playwright/integration had run; subsequent authorized runtime results are recorded below.

- CI-independent `vacancy-list-geometry.spec.ts`: admin/TL visible columns at 768/1024/1440/1920; actual skeleton/loaded header heights and labels; longest visible seed title at 1440 with inspector; full title/focus; selected urgent token surface and marker in light/dark. Desktop-only cases skip phone projects, covered by existing card specs.
- First-row comparison: ignored `.cache/m7-r2-geometry.mjs`, explicit phase/origin/saved-session arguments; captures baseline then fixed JSON and asserts fixed Y is smaller plus identical visible columns/viewport. Not executed. Baseline must be R1 build `053991b` on3100; fixed must use R2 build and same data/session.
- Root: independent code/security/UX review, build/size caps, all shared-screen E2E, actual geometry comparison and lean screenshots before acceptance. No acceptance, contrast or performance claim yet.

## Runtime QA preparation — 2026-12-04

STATUS: NEEDS_REVIEW — five unique desktop geometry cases and measured first-row comparison pass after one test-only repair; broad matrix is in progress.

- Baseline remains `053991b`; dirty source/tests belong to the coordinator. QA owns this report and ignored `.cache/m7-r2-qa-*` evidence/configuration; coordinator subsequently authorized private ignored `.env` and `.playwright-auth` copies. No lease change or fresh sign-in. Collection preparation executed no heavy work.
- The selected matrix has **25 files / 946 collected cases**: desktop 341, mobile 341, request desktop 132, request mobile 132. Collection is not a passing runtime result. Existing conditional skips remain unchanged; no title exclusions.
- Evidence: `.cache/m7-r2-qa-prep/matrix-files.json`, `list-surface-collection.json`, `list-surface-counts.json`. Collection used `playwright test --list --no-deps --reporter=json` with explicit files and an ignored configuration that disables automatic servers.

| Projects                                         | Complete files under `tests/e2e/`                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e-desktop`, then `e2e-mobile`                 | `shell-layout.spec.ts`, `ui-foundation.spec.ts`, `vacancies.spec.ts`, `vacancies-screens.spec.ts`, `vacancies-create-basics.spec.ts`, `vacancies-draft-close.spec.ts`, `vacancies-draft-forward.spec.ts`, `vacancies-edit.spec.ts`, `vacancies-edit-access.spec.ts`, `positions.spec.ts`, `positions-screens.spec.ts`, `vacancy-draft-screens.spec.ts`, `vacancy-entry-screens.spec.ts`, `vacancy-form-screens.spec.ts`, `vacancy-toast-screens.spec.ts`, `vacancy-list-geometry.spec.ts` |
| `e2e-request-desktop`, then `e2e-request-mobile` | `vacancies-create-draft-count.spec.ts`, `vacancies-draft-actions.spec.ts`, `vacancies-denial-back.spec.ts`, `vacancy-request.spec.ts`, `vacancy-assignment.spec.ts`, `vacancy-share.spec.ts`, `vacancy-team-screens.spec.ts`, `vacancy-content-preview-layout.spec.ts`, `vacancy-content-edit.spec.ts`                                                                                                                                                                                    |

The list/preview specs cover rows, cards, role columns, filters, urgency, selection and preview controls. `shell-layout.spec.ts:22?57` asserts list overflow at 320 px, absence of the old list filter, and preserved query parameters when clearing the filter. `positions.spec.ts:535?564` asserts the actual list entry control and Back to remembered `status=OPEN`; `:591?599` asserts role-hidden entry on the list. `positions-screens.spec.ts:495?510,644?660` renders the list, checks entry visibility/absence and captures it with retained overflow assertions. These complete files remain selected for actual list/control/Back coverage, not for catalog setup alone. Form/draft/request/team/share files include list/preview flows; the entire file stays selected. Content preview layout directly asserts rows and inspector at 1440; content edit includes list exit and Back privacy behavior (`vacancy-content-edit.spec.ts:505–516`).

### Exclusions checked against actual consumers

- `shell-navigation.spec.ts` exercises settings/profile shell navigation. `shell.spec.ts:235?263` lands on the list to check the unchanged shell skip link/user menu; `profile.spec.ts:73?77` checks the landing URL before navigating to profile; `shell-hydration.spec.ts:17?128` checks only unchanged header lazy-chunk retry/readiness. R2 changes none of those shell surfaces. These whole files are excluded from R2, not removed from R1 evidence. The original broader collection is preserved as preparation history; its 992 cases are not the execution scope.
- `vacancies-create-conditions.spec.ts:74`, `vacancies-create-limits-errors.spec.ts:150`, `vacancies-create-team-lead.spec.ts:63,229` assert only the destination list URL after save; remaining assertions concern form payload/API storage. `settings-verticals.spec.ts:235–236` asserts only the root redirect URL. They add no list-render/toolbar assertion. Separate collection: conditions 34 desktop + 34 mobile; limits/errors 7 + 7; team lead 8 + 8; verticals 7 admin desktop; **105 navigation-only cases excluded from execution scope**.
- Other `vacancy-content-*` files exercise content/draft editors or detail cards. The `vacancy-badges.tsx` diff changes only `urgentRow`, whose consumer is `vacancies-list.tsx`; `VacancyStatus`, `VacancyFlags`, detail/preview overview rendering and content editors are unchanged. `vacancy-form-worst-screens.spec.ts` remains on the unchanged create form. Settings vacancy-open-work tests server refusal from settings. None introduces an additional list/preview interaction beyond the selected files.
- Unrelated auth/settings/foundation screens are outside the changed screen. Newman and dev-ui execution are CI-only for this slice.

### Serial execution plan after GO

1. Coordinate exclusive saved-session use with R1 QA. While the verified R1 production build `053991b` still runs on port 3100, record actual 1440×900 baseline DOM geometry using the existing ignored `.cache/m7-r2-geometry.mjs` logic and the same Admin session/data intended for R2. Preserve visible headers and first-row/toolbar rectangles. Do not substitute screenshot coordinates or constants. Save only numeric/layout metadata in QA-owned ignored artifacts; no session contents in reports.
2. After R1 relinquishes heavy execution and its owned servers, run the R2 production build and `perf:size`, preserving logs and route-byte results. Each heavy phase has a nine-minute timeout, with the shared lock held for at most ten minutes. Do not overlap build, servers/Playwright or integration with another owner.
3. Start only the R2-owned production servers, retaining PID/root/port metadata. Reuse coordinated sessions without concurrent refresh. Run the exact five desktop cases in `vacancy-list-geometry.spec.ts` with `--no-deps --workers=1 --global-timeout=540000`. This includes controlled single-line loaded/skeleton row-height parity for Admin at 1920. Preserve failures; the coordinator owns any repair, with two attempts maximum for the same failure.
4. Record fixed first-row geometry with identical viewport, visible headers, data and session; require fixed Y below the measured baseline. This comparison and the five cases precede the remaining shared-screen matrix.
5. Run the remaining matrix serially in bounded project/file batches, retaining successful case identities so completed cases are not repeated. Use local `E2E_SCREENSHOT_ASSERTIONS_ONLY=1`, retain all geometry/overflow assertions and verify the tracked PNG tree stays unchanged. Real UX review and lean new-state screenshots follow as distinct coordinator gates.

Persistent DB port 55322 is preserved: no reset, reseed or rate-limit deletion. No commit, push or PR from QA. Remaining runtime/UX gates do not have acceptance.

## Initial runtime results — 2026-12-04

- Coordinator transferred R1 servers after its completed matrix. Under the named shared lock, metadata and command roots verified port 3100/PID 17944 and port 3101/PID 864. Baseline browser measurement succeeded before stopping exactly those processes. Lock released between phases.
- **Measured R1 baseline:** viewport 1440×900; first-row Y **426 px**, height 110.5 px; toolbar Y 180 px, height 188 px; five visible headers (title, team lead, recruiters, status, preview). Evidence: `.cache/m7-r2-qa-baseline-geometry.json`, runtime `baseline.log`. Actual DOM coordinates, not screenshot estimates. Reused valid Admin session, saving refreshed private state into the authorized local copy.
- Fresh R2 build completed compile, lint/types, static page generation and final route summary; build ID `JaVv_QHNHWH9mlCv-AkSr`. Build process and immediate children were absent after completion. **Build exit code unavailable:** ignored PowerShell runner received null `Start-Process.ExitCode` and falsely threw after the successful final summary. Original logs retained; compilation was not repeated merely to recapture metadata. Running production server and four passing browser cases further verify the artifact is executable.
- `corepack pnpm perf:size`: **exit 0, all route caps PASS**. CLI reports rounded gzip sizes: list **173.33 kB / 180 kB**, create **181.52 kB / 185 kB**, draft edit **182.1 kB / 185 kB**. Exact byte counts were not captured. Evidence: runtime `size.log`, `build-size-result.json`. An initial size invocation stopped on normal native stderr under PowerShell `ErrorActionPreference=Stop`; corrected runner captures native exit status. This was a harness issue, not a bundle failure.
- Production R2 server: port 3100, PID **10200**, exact root/build metadata in runtime `server-3100.json`. Admin and Vasyl TL saved-session checks both returned 200 on `/api/v1/me`; no new sign-ins.
- New geometry spec, desktop only: **4 PASS / 1 FAIL**, 8.1 seconds. Admin/TL columns and loading-header parity at 768/1024/1440/1920 pass, including controlled single-line loaded/skeleton row-height parity at Admin 1920. Both role F11 full-title/three-line/focus cases pass.
- Selected-urgency case failed at `tests/e2e/vacancy-list-geometry.spec.ts:177` with a **strict-mode locator matching two elements** for `toHaveAttribute('aria-pressed', 'true')`. The private reporter suppresses the credential-bearing diagnostic; local trace inspection returned only sanitized assertion/location facts. Color/token assertions were not reached. This does not establish a product styling defect. Coordinator owns any fix; QA made no source/test repair.
- Failure artifacts retained: runtime `geometry.log`, `geometry-result.json`, `geometry-output/` (local trace and context). The fixed first-row comparison and broad matrix were stopped at this initial failure. No screenshot/tsconfig changes.

### Focused repair verification

- Coordinator test-only repair attempt 1 scopes selected/normal rows by existing `data-vacancy-link` UUID. Two seeded vacancies legitimately share a title, so the original name filter matched two controls. Color, marker and selected-state assertions remain unchanged. No application change or rebuild.
- Reran only the failed selected-urgency desktop case: **1/1 PASS**, 3.3 seconds, both themes. Retaining the four previous passes gives **5/5 unique desktop geometry cases PASS**. Evidence: runtime `urgency-recheck.log`, `urgency-recheck-output/`. No successful case was rerun.
- Actual fixed first-row comparison: **PASS**, baseline Y **426 px** → fixed Y **294 px**, **132 px higher**. Same Admin session/data, 1440×900 viewport and identical visible headers were asserted. Numeric DOM evidence: `.cache/m7-r2-qa-baseline-geometry.json`, `.cache/m7-r2-qa-fixed-geometry.json`; runtime `fixed-geometry.log`, `urgency-comparison-result.json`.
- Shared lock released after this phase. R2-owned server port 3100/PID 10200 remains available. The broad **946-case collected matrix** subsequently received coordinator GO; its five completed desktop geometry cases are excluded from later execution by completed-case identity. Runtime UX/screenshots remain open.

## Shared-screen execution — in progress

- Coordinator source checkpoint: `053991b..1ef5729`. Root verified all six product-file hashes unchanged across the checkpoint; the completed production artifact was reused. The geometry locator repair is test-only.
- Broad GO received for the accepted 25-file/946-case union. The five completed desktop geometry cases remain in the final union and are excluded from execution. The mobile geometry file retains its five declared desktop-only skips. Full files otherwise run without title exclusions, except already completed cases during recovery.
- Serial manifest: runtime `batches.json`; exact project/file selections, timing/exit records, logs and failed artifacts are retained per batch. One worker; 540-second global timeout; `--max-failures=1`; local assertions-only PNG mode. Separate named shared lock per batch. Server 3101/PID 18476 uses the same artifact with Google UI enabled, alongside server 3100/PID 10200.
- Initial desktop-a stopped at the first failure: 5 PASS, 1 FAIL, 43 not run. `positions.spec.ts:411` expected the MFA page after swapping the stored pending Admin cookies, but reached sign-in. Isolated validation confirmed only `mfa-pending_admin_demo.json` was stale: `/api/v1/me` 401, route `/login`. Normal Admin aal2 had passed earlier tests.
- Coordinator authorized exactly one existing setup case, `sign in admin@demo without the TOTP step`: 1 PASS. No full setup, seed/reset/rate-limit deletion or working-session replacement. Focused failed-case recheck: 1 PASS. Remaining desktop-a 43 cases: 40 PASS, 3 conditional SKIP. Thus that cohort reconciles to 46 PASS / 3 SKIP; the initial failure remains preserved, not counted as accepted coverage. Fixture renewal is separate from the geometry test repair.
- Desktop-b: 54/54 PASS. Desktop-c: 52 PASS / 1 conditional SKIP. Desktop-d: 118 PASS. Desktop-e: 61 PASS / 1 conditional SKIP. With five completed geometry cases, desktop reconciles to 336 PASS / 5 SKIP over 341 unique cases. Mobile/request cases are running; this is not the full gate.
- Runtime `reconciliation.json` maps expected collected cases to final status per file/project, preserving failed attempts separately. The private reporter masks three parameterized theme-color test titles; reconciliation records their shared source location/prefix and serial declaration order. No tests or privacy gates were changed to recover those identities.

## Code quality (thermo-nuclear)

The required review skill was read. The coordinator reports independent source/test-design approval and scoped security PASS in `docs/security/review-m7-r2.md`; this preparation does not replace either review. No source repair or new abstraction was introduced by QA. Runtime failure paths and geometry still require execution.

## Engineering self-check

- Checked: bounded diff, unchanged grant/role predicates, translation-only labels, query/navigation/prefetch handlers retained, same columns/overflow/inspector; loaded/skeleton compact spacing; no new motion/comments/casts/dependencies; focused unit/lint/typecheck results above; diff and formatting checks.
- N/A: submit/idempotency/mutations/cache invalidation/audit/schema/PII/new lazy code/editor/cron/DB rules — no changes to those paths.
- Checked at runtime: role/viewport/header geometry, controlled row parity, long-title/focus/theme assertions, actual first-row comparison, executable production artifact and size caps; build exit-code capture remains unavailable as documented. Pending: full shared-screen regressions, screenshot/UX review and hosted CI. No temporary output is tracked. No lease release, commit, push or PR by worker.
