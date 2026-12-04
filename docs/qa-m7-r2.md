# M7-R2 — recovery evidence

Status: independent code/security/performance reviews passed; functional matrix and authorized captures complete. Coordinator visual review/gallery and hosted CI remain gates.

Current checkpoint, 2026-12-04: source `1ef5729` integrated with accepted main `0344495` as `fd90416`, without application-source changes. The exact 25-file union is complete: **946 unique cases = 883 PASS / 63 conditional SKIP**, zero missing/unexpected cases and no unresolved failure. Five geometry cases and the actual first-row comparison pass. Eight authorized list/state images and paired latest copies are generated. Fresh production artifact and route size caps are verified with the build-exit limitation below. Coordinator visual review/gallery and hosted CI remain open; this report does not grant overall M7 acceptance.

- Base: `053991b`, branch `tolkyu/m7-r2`, checkout `m7-verify`.
- Complexity MEDIUM; standard UI risk. Root lease `codex-m7-r2-20261203`; worker does not manage it.
- Scope: M7/F11, VAC-04/UI-04, D97/D99. Stopped `D:/recruiting-wt/m7` was read only; no PNG recovered.

## Changes and preserved contracts

| Before                                 | After                                                                 | Purpose                           |
| -------------------------------------- | --------------------------------------------------------------------- | --------------------------------- |
| Desktop title can wrap without a bound | Three visible lines; full DOM/accessibility name and native title     | F11                               |
| Multi-row shared toolbar layout        | Vacancy-local wrapped flex toolbar, same translated region/slot/reset | First row 132 px higher, measured |
| Roomier table padding                  | Compact loaded/loading padding and subtle head surface                | Matching table geometry           |
| Selected urgent row has primary tint   | Urgent tint/edge plus primary selection outline                       | Distinct urgency in both themes   |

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
- First-row comparison: ignored `.cache/m7-r2-geometry.mjs`, explicit phase/origin/saved-session arguments; captures baseline then fixed JSON and asserts fixed Y is smaller plus identical visible columns/viewport. Subsequent execution of the QA-owned copy is recorded below. Baseline is R1 build `053991b` on3100; fixed uses the R2 build and same data/session.
- Root: independent code/security/UX review, build/size caps, all shared-screen E2E, actual geometry comparison and lean screenshots before acceptance. No acceptance, contrast or performance claim yet.

## Runtime QA preparation — 2026-12-04

STATUS: NEEDS_REVIEW — full functional union and authorized captures complete; coordinator visual review/gallery and hosted CI remain open.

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
- Shared lock released after this phase. The broad **946-case collected matrix** subsequently received coordinator GO; its five completed desktop geometry cases were excluded from later execution by completed-case identity. Completed union/captures are recorded below.

## Shared-screen execution — complete

- Coordinator source checkpoint: `053991b..1ef5729`. Root verified all six product-file hashes unchanged across the checkpoint; the completed production artifact was reused. The geometry locator repair is test-only.
- Broad GO received for the accepted 25-file/946-case union. The five completed desktop geometry cases remain in the final union and are excluded from execution. The mobile geometry file retains its five declared desktop-only skips. Full files otherwise run without title exclusions, except already completed cases during recovery.
- Serial manifest: runtime `batches.json`; exact project/file selections, timing/exit records, logs and failed artifacts are retained per batch. One worker; 540-second global timeout; `--max-failures=1`; local assertions-only PNG mode. Separate named shared lock per batch. Server 3101/PID 18476 uses the same artifact with Google UI enabled, alongside server 3100/PID 10200.
- Initial desktop-a stopped at the first failure: 5 PASS, 1 FAIL, 43 not run. `positions.spec.ts:411` expected the MFA page after swapping the stored pending Admin cookies, but reached sign-in. Isolated validation confirmed only `mfa-pending_admin_demo.json` was stale: `/api/v1/me` 401, route `/login`. Normal Admin aal2 had passed earlier tests.
- Coordinator authorized exactly one existing setup case, `sign in admin@demo without the TOTP step`: 1 PASS. No full setup, seed/reset/rate-limit deletion or working-session replacement. Focused failed-case recheck: 1 PASS. Remaining desktop-a 43 cases: 40 PASS, 3 conditional SKIP. Thus that cohort reconciles to 46 PASS / 3 SKIP; the initial failure remains preserved, not counted as accepted coverage. Fixture renewal is separate from the geometry test repair.
- Desktop-b: 54/54 PASS. Desktop-c: 52 PASS / 1 conditional SKIP. Desktop-d: 118 PASS. Desktop-e: 61 PASS / 1 conditional SKIP. With five retained geometry cases, desktop reconciles to **336 PASS / 5 SKIP over 341 unique cases**.
- Mobile-a: 42 PASS / 7 SKIP. Mobile-b: 48 PASS / 6 SKIP. Mobile-c: 46 PASS / 7 SKIP. Mobile-d: 114 PASS / 4 SKIP. Mobile-e: 62 PASS / 5 declared desktop-only geometry SKIP. Mobile reconciles to **312 PASS / 29 conditional SKIP over 341 cases**. Root published the earlier desktop snapshot as `6bed0ec`/PR29; the existing artifact and passing cases were reused.
- Request desktop batches: a 44 PASS / 2 SKIP; b 44 PASS / 6 SKIP; c 36 PASS. Cohort total **124 PASS / 8 conditional SKIP over 132 cases**. Request mobile: a 40 PASS / 6 SKIP; b 38 PASS / 12 SKIP; c 33 PASS / 3 SKIP. Cohort total **111 PASS / 21 conditional SKIP over 132 cases**. No further source repair or fixture renewal.
- Final `reconcile.mjs --final`: **exit 0**, 946/946 unique cases seen, **883 PASS / 63 conditional SKIP**, zero missing/unexpected/final-failed cases. Initial two failed attempts remain preserved separately. Declared platform/layout skips are not passes. Longest browser batch was 269.66 seconds, below the nine-minute bound. No duplicate successful functional runs; the subsequent capture runs have a distinct artifact purpose and are outside the 946-case count.
- Runtime `reconciliation.json` maps expected collected cases to final status per file/project, preserving failed attempts separately. The private reporter masks three parameterized theme-color titles in each main project; six mappings record their shared source location/prefix and serial declaration order. No tests or privacy gates were changed to recover those identities.

### Per-file reconciliation

P/S means final unique PASS / declared conditional SKIP; `-` means this project does not select that file. Failed attempts and capture reruns are excluded from these totals.

| File under `tests/e2e/`                  | Desktop P/S | Mobile P/S | Request desktop P/S | Request mobile P/S |
| ---------------------------------------- | ----------: | ---------: | ------------------: | -----------------: |
| `positions-screens.spec.ts`              |        30/0 |       30/0 |                   - |                  - |
| `positions.spec.ts`                      |        17/0 |       17/0 |                   - |                  - |
| `shell-layout.spec.ts`                   |         6/2 |        3/5 |                   - |                  - |
| `ui-foundation.spec.ts`                  |        23/1 |       22/2 |                   - |                  - |
| `vacancies-create-basics.spec.ts`        |        28/0 |       28/0 |                   - |                  - |
| `vacancies-create-draft-count.spec.ts`   |           - |          - |                 8/0 |                8/0 |
| `vacancies-denial-back.spec.ts`          |           - |          - |                15/0 |               12/3 |
| `vacancies-draft-actions.spec.ts`        |           - |          - |                21/2 |               20/3 |
| `vacancies-draft-close.spec.ts`          |        23/0 |       20/3 |                   - |                  - |
| `vacancies-draft-forward.spec.ts`        |         2/0 |        2/0 |                   - |                  - |
| `vacancies-edit-access.spec.ts`          |        38/0 |       37/1 |                   - |                  - |
| `vacancies-edit.spec.ts`                 |        27/0 |       27/0 |                   - |                  - |
| `vacancies-screens.spec.ts`              |        24/0 |       18/6 |                   - |                  - |
| `vacancies.spec.ts`                      |        52/1 |       46/7 |                   - |                  - |
| `vacancy-assignment.spec.ts`             |           - |          - |                15/0 |               15/0 |
| `vacancy-content-edit.spec.ts`           |           - |          - |                18/0 |               18/0 |
| `vacancy-content-preview-layout.spec.ts` |           - |          - |                 1/0 |                0/1 |
| `vacancy-draft-screens.spec.ts`          |        23/0 |       23/0 |                   - |                  - |
| `vacancy-entry-screens.spec.ts`          |         8/0 |        8/0 |                   - |                  - |
| `vacancy-form-screens.spec.ts`           |        27/1 |       28/0 |                   - |                  - |
| `vacancy-list-geometry.spec.ts`          |         5/0 |        0/5 |                   - |                  - |
| `vacancy-request.spec.ts`                |           - |          - |                17/0 |               17/0 |
| `vacancy-share.spec.ts`                  |           - |          - |                17/0 |               15/2 |
| `vacancy-team-screens.spec.ts`           |           - |          - |                12/6 |               6/12 |
| `vacancy-toast-screens.spec.ts`          |         3/0 |        3/0 |                   - |                  - |

## Authorized capture evidence

- After the full functional gate passed, coordinator authorized only the existing base-list titles in `vacancies-screens.spec.ts:56`: Admin desktop/mobile and TL desktop. Desktop selection ran 2/2 PASS (7.7 seconds); mobile selection ran 1/1 PASS (4.9 seconds). Each title writes both themes: six images, twelve phase/latest paths.
- Capture manifests/logs are `capture-desktop-base-*` and `capture-mobile-base-*` under the ignored runtime directory. Before-capture screenshot tree was clean. `capture-after-proof.json` verifies exactly the twelve allowed paths changed, all six phase/latest SHA-256 pairs match and widths are 1440 desktop / 390 mobile. No other PNG or gallery/source file was written by QA.
- Full hashes and dimensions below identify phase-2 images; each paired latest copy has the same hash. Root owns visual inspection of all six and existing-gallery regeneration. The long-title case remains assertion-only (`png:false`) under D125.

| Phase-2 PNG                                     | Dimensions | SHA-256                                                            |
| ----------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| `30-admin-vacancies-list-desktop-light.png`     | 1440x1382  | `2ef3409388f0146a976f9de85037f91d691d23f756bd2abc10ca68ba50fc4f90` |
| `30-admin-vacancies-list-desktop-dark.png`      | 1440x1382  | `dc1e4a85d290ea4b6d4a610a278cf589fe8706913bd865feaee4060ea6ddf6c1` |
| `30-admin-vacancies-list-mobile-light.png`      | 390x2693   | `c950ae87fa671ae621d8223972f5442b5be6846bbd8b9eb0989acbd5f29121ea` |
| `30-admin-vacancies-list-mobile-dark.png`       | 390x2693   | `9b15507c7f05d0b1e030572348e6b371181dcf24a868ebfa8a31c41c8c05f17d` |
| `30-team-lead-vacancies-list-desktop-light.png` | 1440x1100  | `c1254d891589ba082e95be31d1193cc8d61d4c624f20337c19ecc156a29cd4a0` |
| `30-team-lead-vacancies-list-desktop-dark.png`  | 1440x1100  | `f5d1f884abcb83cae1d6f823d4d75145674689fe29f177a3542638a8630a0df5` |

### Selected urgent distinct state

- Coordinator inspected the six base images and authorized the genuinely changed selected-urgent state under D125. Ran only existing desktop case `captures the preview of an urgent-open vacancy [SHOT-01..03, STORY-VAC-04-4]` at `vacancies-screens.spec.ts:492`, target seed 1: **1/1 PASS**, 5.8 seconds. This repeat is solely for capture; the functional union stays **946 = 883 PASS / 63 conditional SKIP**.
- Only `32-admin-vacancies-preview-urgent-open-desktop-{light,dark}.png` and their paired latest copies were additionally written. `capture-urgent-{before,after}-proof.json` verifies the expanded total **8 images / 16 paths**, matching phase/latest hashes, no outside PNG paths, and unchanged hashes for all twelve previously reviewed base-image paths. Source/test/generator/gallery files were not changed. Current server command roots and all six product files against `1ef5729` were verified unchanged before this run; no rebuild.
- Evidence: ignored runtime `capture-desktop-urgent-open-{selection,result}.json`, `capture-desktop-urgent-open.log`, `capture-urgent-after-proof.json`. Named shared lock released. Root owns inspection of these two additional images and gallery regeneration.

| First additional PNG (superseded; ignored history)         | Dimensions | SHA-256                                                            |
| ---------------------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| `32-admin-vacancies-preview-urgent-open-desktop-light.png` | 1440x1382  | `78bb4e70009a4a54e7356e15abdf28e05da54807224b2dde01f8b2b71b91ae7c` |
| `32-admin-vacancies-preview-urgent-open-desktop-dark.png`  | 1440x1382  | `20019cd62339453960bde62d3509d2a4621ce28522d1749716ef0c36bf26af26` |

### Capture framing correction

- Root visual review found the first selected-urgent captures unsuitable: clicking bottom seed 1 retained page scroll above the sticky header, and the shared helper's single viewport expansion did not account for the expanded sticky preview. This was capture framing, not a production change or new functional failure. Original two images and their hash proof are preserved under ignored runtime `urgent-first-capture/`; their superseded hashes are listed above.
- Re-captured only the same four urgent-open phase/latest paths using ignored `capture-urgent-corrected.spec.ts` and configuration. It starts Admin/seed 1/theme/fixed clock at **1440x900**, opens the real `VACANCY_SELECTED_PARAM` URL directly, checks actual selected urgent row/preview, accessibility, fonts and overflow, then scrolls to zero and measures the real document/sticky preview. No UI mocking, content deletion, DOM alteration or tracked source/helper edit.
- Both themes stabilize within three measurements: viewport height **900 -> 1501 -> 1533**. Final viewport/document dimensions are **1440x1533**, **scrollY=0**; preview top/bottom **256/1501**, content bottom **1500**, preview scroll/client height **1243/1243**. The heading and search field are fully in viewport; list footer is at Y **1330**, height **20**. Full page and preview fit with no internal vertical clipping or horizontal overflow. Capture helper then uses the stable viewport at scroll zero.
- Corrected local wrapper: **1/1 PASS**, 6.7 seconds, both themes. Initial wrapper collection needed the existing JSON import attribute; its bootstrap error is preserved in `capture-urgent-corrected-bootstrap.log` and no actual assertion failed. No fresh sign-in or build. Functional union remains **946 = 883 PASS / 63 conditional SKIP**; this repeat only corrects capture artifacts.
- Evidence: ignored runtime `capture-urgent-corrected-geometry.json`, `capture-urgent-corrected-{before,after}-proof.json`, `.log`, `-result.json`. Expanded proof remains **8 images / 16 paths**, all phase/latest pairs match and all twelve previously reviewed base paths retain their hashes. Shared lock released; root owns final two-image visual review and gallery regeneration.

| Corrected phase-2 PNG                                      | Dimensions | SHA-256                                                            |
| ---------------------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| `32-admin-vacancies-preview-urgent-open-desktop-light.png` | 1440x1533  | `6692453e9c15c7cf454228c5d9e6ade99f8e2865076eaf91c21e54657f569d18` |
| `32-admin-vacancies-preview-urgent-open-desktop-dark.png`  | 1440x1533  | `d0d1bd7af9164ad2d45e02840247e68552df0d97f73550063e71aade5e84ecbc` |

## Code quality (thermo-nuclear)

The required review skill was read. The coordinator reports independent source/test-design approval and scoped security PASS in `docs/security/review-m7-r2.md`; this QA assignment does not replace either review. No source repair or new abstraction was introduced by QA. Runtime gates above are executed; coordinator visual acceptance and hosted CI remain separate.

## Engineering self-check

- Checked: bounded diff, unchanged grant/role predicates, translation-only labels, query/navigation/prefetch handlers retained, same columns/overflow/inspector; loaded/skeleton compact spacing; no new motion/comments/casts/dependencies; focused unit/lint/typecheck results above; diff and formatting checks.
- N/A: submit/idempotency/mutations/cache invalidation/audit/schema/PII/new lazy code/editor/cron/DB rules — no changes to those paths.
- Checked at runtime: role/viewport/header geometry, controlled row parity, long-title/focus/theme assertions, measured first-row comparison, executable production artifact, size caps and the entire accepted shared-screen union. Authorized eight-image capture runs passed, paired copies/hash/path proof verified. Build exit-code capture remains unavailable as documented.
- Coordinator continuation: all eight final images visually inspected; no blocking clipping or overlap in the changed list/selected-urgency states. Gallery regeneration, focused document formatting and diff checks PASS. All eight phase/latest pairs are checked again before publication. Final-head hosted CI remains required. No temporary/auth output is tracked. No database reset/reseed/rate-limit deletion or source/test edit during publication; shared heavy lock is released.
