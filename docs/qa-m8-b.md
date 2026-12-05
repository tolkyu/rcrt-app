# M8-B QA checkpoint

2026-12-05. MEDIUM complexity / standard visual risk. PRD VAC-01, UI-04, SHOT-01..03; M8/F10. QA worker shares root lease `codex-m8-positions-20261205`. No nested agents, build, server restart, commit or push.

## Scope and execution boundary

- Owned: this report, ignored `.cache/m8b-qa-*`; geometry-spec changes require root approval. Preserve other edits. Checkout HEAD `1a86530`; initial dirty scope: `app/globals.css`, positions view/rows, positions geometry spec.
- Server A: sibling `m8-detail`, port3100, root-reported PID18592, unchanged positions artifact. Used only for a temporary DOM/CSS prototype. This is **not actual B implementation acceptance**. M8-A's completed 1182 PASS / 94 SKIP ledger is separate and was not repeated.
- Shared lock atomically acquired/released for `M8-B worst-name before prototype`, owner `codex-m8-runtime-20261205`, 14:17 UTC, ten-minute limit. All contexts/browser closed normally. No session renewal needed; updated Admin storage persisted by the probe. API mutations aborted; no DB writes/reset/reseed or rate-limit deletion.
- Tool: Codex / configured Sol Medium, PowerShell + `corepack pnpm exec tsx`. Token/cost totals unavailable. No speed/cost claim.

## Worst-case prototype: FAIL before repair

Canonical `positionNameSchema` (80 characters) and `verticalNameSchema` (50) validated unbroken Ukrainian names. Read-only GET document/API response masks supplied these names to root's existing temporary layout probe. Only operational harness edit: browser launch moved after successful schema imports, avoiding an orphan if import resolution fails. `M8_B_WORST=1`, `M8_B_WRAP=0`.

| Viewport | Local horizontal overflow | Document overflow | Result |
| -------- | ------------------------: | ----------------: | ------ |
| 320×568  |                     104px |               0px | FAIL   |
| 390×400  |                      34px |               0px | FAIL   |
| 767×320  |                       0px |               0px | PASS   |
| 1024×900 |                       0px |               0px | PASS   |

All four cases: 16 action targets ≥44×44, initial target-size axe violations0, ordinary-scroll hit failures0, forward Tab16/16 with failures0. Mobile reverse Tab16/16 with failures0. The failure is internal horizontal scrolling; checking document width alone misses it. Root was notified before any product/test repair or proposed wrap flag.

Private original evidence in sibling `m8-detail/.cache/m8-runtime/`: `positions-worst-before-results.json`, `positions-worst-before-run.log`, `positions-layout-probe1.mjs`. Initial normal-data seven-size prototype results remain separate and unchanged.

Root then approved repair probe1, `M8_B_WRAP=1`, on the same dataset. **PASS4/4**: local overflow0 at every size, no target/axe/hit-test regression, all16 forward destinations clear and all16 reverse destinations clear on mobile. Original artifacts preserved; after evidence: `positions-worst-wrap-fix1-results.json` and `positions-worst-wrap-fix1-run.log`. Named lock acquired/released at14:19 UTC; no product source edited by QA. Root subsequently applied the heading wrap class. Fresh actual B evidence remains required.

## Prepared B inventory (before execution)

Collection only, **170 cases collected / none executed on B**. Evidence: ignored `.cache/m8b-qa-inventory/{collection,counts}.json`. Geometry repeats the explicitly configured sizes in both inherited projects; count them honestly, do not call duplicates distinct geometries.

| Spec                                 | Projects         |   Cases |
| ------------------------------------ | ---------------- | ------: |
| `positions.spec.ts`                  | desktop + mobile | 17 + 17 |
| `positions-screens.spec.ts`          | desktop + mobile | 30 + 30 |
| `positions-target-geometry.spec.ts`  | desktop + mobile | 36 + 36 |
| `settings-vacancy-open-work.spec.ts` | admin desktop    |       4 |

Route/component and `positionsEntry` searches identify only the three positions specs as direct consumers. The settings spec has no positions route/component/text; retain it as root-requested related open-work regression. Full-screen inventory covers grouping/filter URL history, mutations and focus fallback, pending/stale/MFA/access loss, empty/error/retry, dialogs and captures.

Root-approved additions now present: local `scrollWidth <= clientWidth` in initial geometry; four schema-bounded unbroken-name response-mask cases at320/390/767/1024, including local/document width and ordinary reachability. Masks are asserted visible; mutation requests are aborted and asserted absent. Existing geometry covers seven viewport sizes, initial axe/footer separation, both target dimensions, forward/reverse Tab, ordinary scroll and four bounded-dialog scroll-lock/focus cases. No centered-scroll rescue or relaxed threshold. Typecheck, focused ESLint and Prettier PASS. TypeScript frozen and root notified before its production build.

Actual B browser execution waits for a fresh build and root-owned B server GO. Then run all shared-screen cases serially under the shared lock, preserve failures and focused repairs, inspect required mobile light/dark and desktop evidence. Build/size, independent reviews and actual artifact evidence remain open. Physical-phone acceptance remains a separate hardware gate.

## Code quality (thermo-nuclear)

Schema-valid group heading overflow passed the first temporary wrap repair; root owns the source repair/review. No new structural finding from the bounded inspected diff; no QA approval of the unbuilt implementation. `positions-view.tsx` already exceeds400 lines; slice wraps existing content without a new state/handler abstraction. Full tracked diff after QA additions:330 insertions/98 deletions. Root notified that combined churn slightly exceeds the approximate400-line slice target and geometry file growth needs review. No assertions removed to meet a size target.

## Runner preparation (historical checkpoint)

Current combined source checkpoint `5136687`, production change `8c9cacf`; four source/test files unchanged from `2df1a6f`. Root reports combined build/size exit0 and current build ID `hdkvuI4jsm-fYpZuz0us2`; earlier positions163.71kB and independent code/security/performance source PASS remain root-provided evidence. Combined build is complete; runtime remains unrun. Private ledger keeps the prior fingerprint `2df1a6f` / `WnvZD_uSc2cJEFY_J_DpC` as history. Root copied private actor fixtures from A. Server stop/start belongs to its owner; QA has not launched or stopped either server, and A remains the owner-reported active server while the switch is pending.

Private ignored `.cache/m8b-qa-run/` contains the config, case reporter, exact170-ID ledger, guarded batch runner and actor-check script. Config disables `webServer`, dependencies, retries, trace/video/screenshot output. Existing private reporter sanitizes failures; separate case reporter saves opaque IDs, project/file/status/duration/error count without error payloads. Screens execute with local assertions-only mode. Listing under this config confirms all170 IDs exactly match the earlier inventory; zero browser cases executed. Four configured projects: sessions (renewal only), desktop, mobile, admin-desktop.

| Serial batch      | Project           | Cases |
| ----------------- | ----------------- | ----: |
| desktop-geometry  | e2e-desktop       |    36 |
| desktop-positions | e2e-desktop       |    17 |
| desktop-screens   | e2e-desktop       |    30 |
| mobile-geometry   | e2e-mobile        |    36 |
| mobile-positions  | e2e-mobile        |    17 |
| mobile-screens    | e2e-mobile        |    30 |
| admin-related     | e2e-admin-desktop |     4 |

Each batch uses one worker, max-failures1, global timeout510s and watchdog540s under its own atomic named shared lock owned by `codex-m8-positions-20261205`. Logs and new run evidence use exclusive creation; each result updates atomically after every completed case so a stopped process preserves passes. The runner refuses execution unless root explicitly authorizes the exact build through `M8B_ROOT_GO`, then verifies that build's public manifest returns200 under the lock. Run only one named batch, review its result, then continue. Geometry runs first. Full mobile36 geometry cases remain in scope; no duplicate-case waiver.

Continuation modes: `initial` refuses existing batch evidence; `continue` selects only unexecuted IDs, excluding passed cases, genuine conditional skips and unresolved failures. A max-failures skipped remainder with expected status `passed` stays pending. `repair` selects only failed IDs from an explicit root-approved JSON authorization carrying bug ID and numbered attempt. Maximum two repair runs per bug across all batches; a third attempt is refused. Each run has a new numbered prefix; original failure logs/results remain. Playwright's installed `--test-list` support selects the exact remaining titles; the reporter verifies resulting IDs against the plan. Unexpected build history requires root reconciliation, not automatic pass repetition.

After GO only: read `/api/v1/me` for required fixtures and persist state on200. Required actor set: Admin, Head Recruiter Gambling, Recruiter1 Gambling, Vasyl TL, HR, Head HR, Finance, plus pending-MFA Admin. A401 authorizes only that actor's exact existing `e2e-sessions` setup case, never full setup or rate-limit deletion. Pending-MFA renewal must follow any full Admin TOTP renewal because successful TOTP invalidates other aal1 sessions. All renewal/check operations remain under the shared lock. No live fixture checks were performed during preparation.

Preparation validation: all new `.mjs` files pass `node --check`; initial actual config collection170 and exact-ID comparison PASS. Five synthetic continuation assertions PASS (pending selection, failed-only repair, pass exclusion, third-repair rejection, initial-repeat rejection). A two-ID subset `--list` check confirms exact continuation selection2/2 without browser execution. Combined fingerprint/head updated without recollecting unchanged cases. No source/test changes or repeat static/unit suite. Actual B runtime, lean PNG and runtime performance acceptance remain open; wait for root GO after the owner's server switch.

## Actual B execution complete - 2026-12-05 16:44 UTC

**170/170 unique cases PASS**, zero skips, failures, missing, unexpected or duplicate IDs. All seven batches exited0; no repair or repeated successful case. The prepared/historical sections above retain their earlier evidence boundaries; this section supersedes their unrun status.

- Exact combined artifact `hdkvuI4jsm-fYpZuz0us2` served by owner-started B/PID17328, public manifest200 verified before every batch. Artifact source checkpoint `5136687`; published docs-only HEAD `fd5a817` leaves its four B product/test files unchanged. No build or server operation by QA.
- Seven normal actor `/me` checks returned200 and saved refreshed private state. Only pending-MFA Admin returned401; renewed its exact existing `sessions.setup.ts` case once, exit0 and subsequent `/me`200. Normal Admin aal2 remained valid. No full setup, data reset/reseed, rate-limit deletion or auth bypass.

| Batch                   | Cases | Result |
| ----------------------- | ----: | ------ |
| desktop geometry        |    36 | PASS   |
| desktop positions       |    17 | PASS   |
| desktop screens         |    30 | PASS   |
| mobile geometry         |    36 | PASS   |
| mobile positions        |    17 | PASS   |
| mobile screens          |    30 | PASS   |
| admin related open-work |     4 | PASS   |

Private `.cache/m8b-qa-run/*-run01-{cases,exit}.json` and numbered logs preserve actual results; `reconciliation.json` verifies planned170 = unique executed170 = passed170, with empty missing/unexpected/failure/duplicate arrays. The single named auth-renewal setup case is separate from this170-case matrix. One worker, retries0, max-failures1 and bounded atomic shared lock per batch; browser/server launch disabled in config. Original A/prototype failures remain unchanged; none occurred in actual B.

Both geometry projects passed all seven sizes, initial axe target-size, actual local/document widths, separate footer/single-scroller modes,44x44 actions/separation, ordinary-scroll reachability, real forward/reverse Tab, bounded-dialog scroll lock/unlock/Escape/focus return and canonical80/50-character worst names. Full existing positions/screen files also pass mutation/pending/stale/MFA/session denial, URL/history, grouping, error/retry and role-entry behavior. Passing desktop/mobile projects do not certify physical touch hardware or actual browser zoom.

## Lean changed captures complete

After matrix reconciliation, root approved six changed Admin images only: `33-admin-positions-{list,list-inactive}-{desktop-light,desktop-dark,mobile-light}.png` in phase-2 and latest. Separate capture exit0; six PNG dimensions match1440x900/390x844 and every latest file is byte-identical to its phase-2 counterpart. No other capture or test case rerun.

Original `captureScreen` with `deviceViewport:true`, fixed clock, canonical Ukrainian catalog fixtures and fonts/animation settling was used. Fixture helpers were extracted into ignored code without test registration. Initial document/local scroll positions0 and no document horizontal overflow were checked; mutation requests0. Private `captures.json`, `png-verification.json` and `capture-lean.log` preserve filenames, geometry, hashes and limits. The capture lock was released and browser closed before root's independent runtime-performance stage.

Independent UX/gallery review, scoped runtime-performance result and current full hosted CI remain root-owned gates. Six PNGs are evidence for their review, not a self-issued whole-M8 acceptance. No new code-quality blocker found in the frozen source diff: structural wrappers retain state/handlers and native scrolling without new branches/imports; prior component-size follow-up remains nonblocking under D126.

### Focused inactive-mobile capture follow-up — 19:22 UTC

The initial inactive-mobile viewport did not show an inactive row. Root approved replacing only that PNG and its latest copy with the same390x844 light fixture after two ordinary native-pane wheel steps. The six-file matrix is unchanged; no test case or other capture was repeated. Original initial PNG and metadata remain in ignored `.cache/m8b-qa-run/inactive-mobile-initial`.

The visible inactive Support action measures155.375x44px at y377–421, fully within pane56–716 with a clear center hit; separate footer716–780. Document scroll0/width390; local scroll720. Five published captures retain their initial0 scroll state; this sixth intentionally shows the reachable inactive action. Exit0, Admin200, mutation requests0, exact B manifest200, matching phase-2/latest SHA256 recorded in `inactive-mobile-scrolled.json`; browser closed and named lock released.

The unchanged canonical SSR-detachment fixture emits React418, recorded without filtering in the private report. Its fixture cause is handled by the separate performance investigation; this screenshot does not certify clean real-data hydration. Focused independent UX review of the replacement image remains required. Self-check: original evidence preserved, only the approved PNG pair/metadata changed, source/build/170-case ledger untouched, no installation/server/DB operation or new product repair.

## Engineering self-check

- Checked: ownership/lease boundary, initial HEAD/dirty scope, shared lock, private logs, API mutation aborts, canonical validation, normal browser cleanup, preserved failure evidence and separate A/B ledgers.
- Checked: inventory collected without browser/server startup. Only approved geometry test additions; no accidental screenshots/tsconfig changes or full-suite repetition. Root-reported static/47-unit passes are inherited evidence, not rerun by this worker.
- Checked: additions pass typecheck (explicit exit0), focused ESLint and Prettier. Initial collection decoding corrected for PowerShell UTF-16 redirection; final collection is UTF-8. No application repair attempt spent on this operational issue.
- Checked: root-verified combined build/size artifact reused; actual B170/170 E2E PASS and six approved changed PNGs captured with matching latest copies. Pending: independent UX/gallery, scoped runtime-performance review and full hosted CI; physical-phone/actual-zoom limits remain. Root decides F10 acceptance.
- N/a: submit/idempotency, editor, cache mutation, API authorization, database schema and lazy-code changes; this diagnostic changes none of them. Existing flows remain in the required full positions matrix.
- Checked: deslop/no-comments review: no new comments, `any`, casts, suppressions or duplicate domain rules;0 comments removed,0 HOLD/MUST KILL findings. Prototype provides failing-before/passing-after evidence. Actual React regression170/170 PASS with zero repair attempts; product repair cap remains root-owned.
