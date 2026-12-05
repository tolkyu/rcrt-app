# M8-A QA — detail layout

STATUS: NEEDS_REVIEW. Full shared-screen matrix complete: **1182 PASS / 94 declared conditional SKIP, 1276 unique identities across 44 files**; geometry **9/9 PASS**. No missing, duplicate or unresolved failing case. Coordinator owns final M8-A acceptance and hosted gates; remaining evidence limits are explicit below.

- Checkout `D:/orca/recruiting-app/m8-detail`, branch `tolkyu/m8-detail`, base `56d482d`; MEDIUM complexity, standard visual risk. Initial root lease `codex-m8-20261205`, resumed runtime lease `codex-m8-runtime-20261205`; no separate worker lease, nested agents, commit or push.
- QA owns only `tests/e2e/vacancy-detail-geometry.spec.ts`, this report and ignored `.cache/m8-qa-*` evidence. Product files belong to the engineer. Private sessions/environment were copied by the coordinator. Authorized exact named setup renewals and scoped test fixtures were used during resumed runtime; no server was launched/stopped by QA.

## Scope and executed evidence

- New geometry spec: **9 desktop cases**, plus **9 conditional mobile cases** that skip because the explicit six-width matrix runs once. Collection is not execution. Head Recruiter, own Team Lead and HR exercise editable/read-only role variants.
- Real rectangles assert full available card width at 1440/1920, 24 px column gap and 1:1.6 ratio; content below both columns with readable prose width. At 320/390/768/1024 assert stack, Head Recruiter urgency-before-team order, preserved text and no document/body horizontal overflow. Preview stays single-column at 1440/1920.
- Fixture title/location are exactly bounded by canonical `VACANCY_TITLE_MAX=200` / `VACANCY_LOCATION_MAX=200`; Ukrainian text, emoji and an unbroken location/content token stress wrapping. Fixture writes and soft-delete cleanup are scoped by unique UUID and title. No shared user/seed-name mutation.
- Exact salary/date assertions use `textContent()` without whitespace normalization. Ignored `.cache/m8-qa-prep/exact-terms.ts` ran actual `formatVacancyMoney` plus next-intl `createTranslator` with Europe/Kyiv: **PASS** for `1\u00a0234\u00a0567,89\u00a0USD – 9\u00a0876\u00a0543,21\u00a0USD` and `02.11.2026`. `addTeamFixture` pins both opening and creation to `2026-11-02T09:00:00Z`; database column names checked against `server/db/schema.ts`.
- `corepack pnpm typecheck`: PASS after role-array correction. Focused ESLint and Prettier: PASS. Final collection command uses `--list --no-deps --reporter=json`, all four named projects and explicit full files; ignored config disables webServer.
- Coordinator evidence (reported, not rerun by QA): production build **exit 0**; `perf:size` **exit 0**, all caps pass. Rounded gzip: detail **167.7 kB / 180 kB**, list **173.37 / 180**, create **181.51 / 185**, draft edit **182.09 / 185**. Bytes are rounded CLI values, not a runtime performance claim.

## Complete shared-screen matrix

**44 files / 1276 executed or declared conditionally skipped identities**: desktop **403**, mobile **403**, request desktop **235**, request mobile **235**. Final **1182 PASS / 94 declared conditional SKIP; zero missing identities**. Complete files are selected without title filters; screenshot specs retain functional assertions. Evidence: `.cache/m8-qa-prep/matrix-files.json`, `collection-final.json`, `counts-final.json`, `reconciliation.json`, `file-results.json`.

| Project               |     PASS | Conditional SKIP |    Total |
| --------------------- | -------: | ---------------: | -------: |
| `e2e-desktop`         |      398 |                5 |      403 |
| `e2e-mobile`          |      363 |               40 |      403 |
| `e2e-request-desktop` |      209 |               26 |      235 |
| `e2e-request-mobile`  |      212 |               23 |      235 |
| **Total**             | **1182** |           **94** | **1276** |

| Projects                                    | Complete files under `tests/e2e/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e-desktop`, `e2e-mobile`                 | `positions.spec.ts`, `positions-screens.spec.ts`, `shell.spec.ts`, `shell-hydration.spec.ts`, `shell-layout.spec.ts`, `ui-foundation.spec.ts`, `vacancies.spec.ts`, `vacancies-create-basics.spec.ts`, `vacancies-create-conditions.spec.ts`, `vacancies-create-limits-errors.spec.ts`, `vacancies-create-team-lead.spec.ts`, `vacancies-draft-close.spec.ts`, `vacancies-draft-forward.spec.ts`, `vacancies-edit.spec.ts`, `vacancies-edit-access.spec.ts`, `vacancies-screens.spec.ts`, `vacancy-detail-geometry.spec.ts`, `vacancy-draft-screens.spec.ts`, `vacancy-form-screens.spec.ts`, `vacancy-list-geometry.spec.ts`, `vacancy-toast-screens.spec.ts`                                                                                                                                                                   |
| `e2e-request-desktop`, `e2e-request-mobile` | `vacancies-create-draft-count.spec.ts`, `vacancies-denial-back.spec.ts`, `vacancies-draft-actions.spec.ts`, `vacancy-assignment.spec.ts`, `vacancy-content-draft-adoption.spec.ts`, `vacancy-content-draft-boundaries.spec.ts`, `vacancy-content-draft-concurrency.spec.ts`, `vacancy-content-draft-identity.spec.ts`, `vacancy-content-draft-screens.spec.ts`, `vacancy-content-edit.spec.ts`, `vacancy-content-mfa.spec.ts`, `vacancy-content-nav.spec.ts`, `vacancy-content-preview-layout.spec.ts`, `vacancy-content-runtime.spec.ts`, `vacancy-content-screens.spec.ts`, `vacancy-content-session.spec.ts`, `vacancy-content-status.spec.ts`, `vacancy-content-toolbar.spec.ts`, `vacancy-content-ui.spec.ts`, `vacancy-request.spec.ts`, `vacancy-share.spec.ts`, `vacancy-status.spec.ts`, `vacancy-team-screens.spec.ts` |

Inventory followed `VacancyOverview` into direct detail and `VacancyPreview`; `VacancyContentPanel` is direct-detail content. The union includes all content/editor files as required by the M8 plan, even editor-only cases within those complete files. Existing tests cover denial, session/role changes, MFA, stale responses, local content error/retry, private/cancelled drafts, no-team, status/urgency, share failures, focus and Back/navigation. `vacancy-request.spec.ts:112–118` asserts the resulting detail heading and status, so its whole file is included.

The initial 32/37-file inventories were too narrow: a populated xl list automatically consumes the first-row preview. The final route census below records all added complete files and explicit exclusions. No selected spec requires origin3101.

## Failures, repairs and limits

1. Initial new-test ESLint failed: fixture callback named `use` was treated as a React hook. Repair 1 renamed it `run`; focused ESLint passed. No lint suppression or product change.
2. Initial new-test typecheck failed TS2345: role loop widened to `string`. Repair 1 used `USERS satisfies E2EUser[]`; typecheck passed. No cast or relaxed compiler rule.
3. Preparation review found an over-limit synthetic location. Corrected to the canonical 200-character cap before runtime; title uses its canonical cap too. Original collection remains preparation history. No browser/product failure or failing-before reproduction is claimed.
4. An initial inline PowerShell/Node formatter probe lost string quotes and failed syntax parsing; replaced once by the ignored TypeScript proof, which passed. No production mutation or weakened assertion.

Coordinator reported that automatic approval review rejected both hidden server launch and foreground `next start`, with reason **“blocked by policy”**. QA did not try another launch path. Build success does not establish live geometry, accessibility or visual acceptance. The owner later started the frozen production artifact on3100/PID18592; that server is preserved. Geometry and all 1276 shared-screen identities subsequently completed as recorded below. Coordinator supplemental evidence closes the scoped long-name/focus and 13-image visual checks, while actual 200% browser zoom, physical-phone behavior and forced pending-to-loaded whole-card height parity are not certified here. Reflow viewport checks are not actual zoom or physical-phone evidence. No screenshot was written by QA; no persistent fixture was reset/reseeded or rate-limit row deleted. Two-repair maximum remains in force; no same failure required a second repair.

## Code quality (thermo-nuclear)

Reviewed only the three-file M8-A product diff plus the new test. **No blocking structural finding.** The grid adds two layout wrappers and variant classes while preserving handlers, field/salary/date logic and DOM reading order. No new state, viewport hook, dependency, canonical-helper duplication or authorization boundary. Components stay below the project ~400-line threshold; test helpers express observable geometry and preserve exact text. `deslop`, `no-comments` and `subtract-before-you-add` applied: no removable new comment, stub or dead helper; no application refactor proposed for this visual slice. This static review does not approve runtime behavior.

## Engineering self-check

| Checklist group                                                                                                                                     | Filled result                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Submit/mutation lifecycle, idempotency, optimistic rollback, request order, cache/query keys                                                        | n/a: product changes only layout; new fixture SQL is scoped with finally cleanup, not an application mutation flow. Existing whole-file regression cases remain selected.                           |
| Authz/PII/audit labels, grants and branded scopes, server schema/predicate rules                                                                    | checked: no product rule, field visibility, role predicate, event, search URL or server file changed; no private session content in evidence. Domain/authz coverage not measured because unchanged. |
| Lazy chunks, denied/error/retry/session paths, focus recovery                                                                                       | checked: existing branches/handlers preserved; complete shared-screen E2E finished, including matching failure/session/navigation paths. No new lazy import or rejected promise.                    |
| Test fixtures, clock, cleanup and deterministic assertions                                                                                          | checked: unique fixture id/title; fixed creation/opening date; exact salary/date proof; no sleeps or shared seed mutation. Role typing validated.                                                   |
| Budget/build, structure and skeleton                                                                                                                | checked: root build/size evidence above; product components below ~400 lines; loaded/pending card width classes agree statically. Actual skeleton geometry remains unrun.                           |
| TypeScript, comments, style, dead code, lint/typecheck                                                                                              | checked: relevant skills applied; no cast/any/suppression/extra comment; focused final static commands pass.                                                                                        |
| Runtime, screenshot/tsconfig scope, resource ownership, review cap                                                                                  | checked: no QA server launch/stop; all browser cohorts/scoped fixtures used the named serialized root lock. Full matrix complete; no tsconfig or PNG change by QA. Original failures retained.      |
| Other checklist items: forms/resolvers/editor undo/keyboard/composition, new DTO/table/module/SQL ordering, server logs, translations, cloned props | n/a: untouched by this layout/test-only slice.                                                                                                                                                      |

Next: coordinator reviews final evidence and its explicit limits, then completes hosted gates. No repeated passing local suite is needed for this unchanged product artifact. M8-B/C and hydration remain separate work.

## Resumed runtime — 2026-12-05

- Baseline artifact/source `c73ecfd`; owner-launched3100 retained. Each phase acquires `D:/recruiting-wt/.integration.lock` atomically with FileMode.CreateNew and releases on completion, <=10min. No3101 server or capture writes by QA.
- Initial saved-session probe: all3 geometry actors401; no browser test executed. After explicit authorization, existing sessions.setup exact3 cases passed and /me200. Remaining7 normal actors also401; authorized exact7 renewals passed, then mfa-pending Admin401 was renewed last (1PASS). All10 named normal /me probes now200. No reset/reseed/rate-limit deletion.
- Original geometry run: 1FAIL/8unrun; content GET500 three times, local panel error. The schema-level fixture proof fails at content[0].content[0].text with invalid_chars because joined emoji contains forbidden U+200D. Seeded canonical content GET200 and owning repository queryPASS rule out general schema/database drift.
- Authorized fixture repair1 replaces joined emoji with allowed rocket and parses both fixture docs through richTextDocSchema before SQL. Product unchanged. Only failed wide case rerun1PASS; remaining8 then8PASS, yielding9/9 unique geometryPASS. The runner report global error is exactly its max-failures stop sentinel, **no independent fixture-cleanup error**. Original log/trace and sanitized metadata are retained.
- Desktop-core vacancies.spec:52PASS/1conditionalSKIP (53identities),1.1min,exit0. Includes role scope, 404 denials, detail/preview, exact stored data, no-team, private draft, filters/history/Back, focus and share paths. Lock released for coordinator captures/performance before the next cohort.
- Evidence: ignored m8-qa-prep geometry-runtime/geometry-repair1/geometry-remaining logs and output; desktop-core log/cases/result; read-only-diagnosis.json; fixture-schema-proof.ts. Only sanitized endpoint/status/error-code metadata is reported; private traces remain ignored.

## Final route census closure

The first inventory incorrectly treated list-only assertions as not consuming the inspector. `VacanciesView:185,378–383` defaults selection to the first populated row and mounts `VacancyPreview` at xl. All direct populated-list consumers therefore enter the union. Preserve the original 32/37-file collections as preparation history; **44 files / 1276** is the current full census.

| Added whole file               | Route and assertion witness                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `shell-layout.spec.ts`         | 25–57 preserves actual list query/overflow; 197 explicitly opens list on touch tablet.                    |
| `ui-foundation.spec.ts`        | 252–452 explicitly tests populated list statuses, urgency and controls.                                   |
| `positions.spec.ts`            | 542–564 actual list/catalog/back; 591 role-hidden catalog entry on list.                                  |
| `positions-screens.spec.ts`    | 501 and 650 render list and assert catalog entry/absence.                                                 |
| `vacancy-form-screens.spec.ts` | 345–354 renders populated list and intentionally follows its create link with hydration readiness.        |
| `shell.spec.ts`                | 235–263 `/` redirects to list; real skip-link/main focus, menu and overflow are the subject on that list. |
| `shell-hydration.spec.ts`      | 36–70 list route/heading/header filter retry; 95–125 real list held-chunk/filter interaction.             |

Checked exclusions: `vacancy-form-worst-screens.spec.ts:121–145` stays on create validation/409 stub/leave confirmation; `vacancy-entry-screens.spec.ts:38–50` explicitly stubs empty items (no default inspector), other cases are new-route404. `profile.spec.ts:73–77` asserts landing URL then immediately navigates to unrelated profile. `settings-users.spec.ts:82–87` root subject is settings/users. `settings-verticals.spec.ts:210–236` tests settings denial and ends on a root redirect URL only, with no populated-list assertion or interaction; it is not the list subject. `settings-vacancy-open-work.spec.ts` uses settings-user UI/API only. No extra direct detail/preview routes were found in remaining specs/shared helpers. Full local CI is not substituted for this bounded census.

- Desktop-rest: **222 PASS**, 7.9 minutes, exit0; whole files retained, no passing case repeated. Combined original desktop403-project subset completed284 identities:283PASS/1conditionalSKIP. Atomic lock released for root supplemental checks. Reconciliation: no duplicate/unexpected/nonpassing completion,992 remain.

## Resumed remaining matrix — 2026-12-05

- Direct `.ps1` runner invocation was rejected by local PowerShell execution policy (`PSSecurityException`, `UnauthorizedAccess`). No test or lock started. Coordinator approved the same explicit Playwright CLI through inline atomic-lock/try/finally commands; no ScriptBlock evaluation, execution-policy change or server retry. Original wrapper failure is retained separately from browser results.
- Desktop-additional: **115 PASS / 4 declared conditional SKIP**, 119 identities across seven whole files, **5.2 minutes, exit0**. Completed at `2026-12-05T09:19:01Z`. Files: `positions-screens` 30, `positions` 17, `shell-hydration` 2, `shell-layout` 8, `shell` 10, `ui-foundation` 24, `vacancy-form-screens` 28. Screenshots remain assertions-only.
- Reconciliation after this batch: **1276 expected / 403 complete / 873 missing**, zero duplicate or unexpected identities and zero nonpassing attempts in the resumed case ledger. Complete desktop total: **398 PASS / 5 conditional SKIP**. Original repaired geometry failure remains in the failure history above; it is not counted as an accepted pass attempt.
- All ten normal saved actors returned `/me:200` before this cohort ended. Further auth probes/refresh-cookie persistence run only at locked cohort boundaries and write only to the same private named session file. Renew an existing exact setup case only after an actual 401; normal Admin TOTP precedes pending Admin renewal.
- Evidence: `.cache/m8-qa-prep/desktop-additional-{log,cases.json,result.json}`, `auth-all-status.json`, `reconciliation.json`. Product source and owner-started production server remain unchanged.

## Final runtime closure — 2026-12-05

| Cohort                   | PASS | Conditional SKIP | Total | Duration | CLI exit |
| ------------------------ | ---: | ---------------: | ----: | -------- | -------: |
| desktop additional       |  115 |                4 |   119 | 5.2 min  |        0 |
| mobile core              |  122 |               17 |   139 | 3.2 min  |        0 |
| mobile rest              |  130 |               15 |   145 | 5.0 min  |        0 |
| mobile additional        |  111 |                8 |   119 | 4.9 min  |        0 |
| request desktop content  |   97 |               18 |   115 | 4.5 min  |        0 |
| request mobile content   |  112 |                3 |   115 | 4.4 min  |        0 |
| request desktop workflow |  112 |                8 |   120 | 2.9 min  |        0 |
| request mobile workflow  |  100 |               20 |   120 | 2.4 min  |        0 |

- The eight resumed cohorts completed all remaining **992 identities = 899 PASS / 93 declared conditional SKIP**. Earlier geometry/core/rest accounted for **283 PASS / 1 conditional SKIP**; accepted final union is **1182 PASS / 94 conditional SKIP**. Original failed geometry attempt and its repaired retry are retained separately; failures never contribute a passing identity.
- Final reconciliation at '2026-12-05T09:52:32Z': **1276 expected, 1276 completed, zero missing, zero duplicate/unexpected/nonpassing resumed attempts**. The nine geometry accepted identities are tied to the prior repair/remaining logs. Every non-geometry completion is matched by collected project + case ID; no passed identity was rerun. Skips must have both actual and expected status 'skipped'; none was added to bypass a failure. The mobile geometry nine intentionally avoid rerunning the six-width geometry matrix; other skips retain existing project/device conditions.
- All cohorts used one explicit project, whole-file lists, '--no-deps --workers=1 --max-failures=1 --global-timeout=540000' and screenshot assertions-only mode. Actual CLI exits were saved independently of shell-wrapper exit. Each shared lock was acquired atomically and released within its ten-minute bound. Final lock is released; owner-started3100/PID18592 was never stopped or relaunched by QA.
- Boundary-only '/me' probes returned 200 for all ten normal saved actors through the final cohort boundary at approximately09:50UTC. Refreshed storage state was persisted to the same private named session files; no additional sign-in renewal was needed during these eight cohorts. Content/MFA desktop and mobile ran before either share workflow. Root supplemental windows were serialized between cohorts.
- Evidence prefixes under ignored '.cache/m8-qa-prep/': 'desktop-additional', 'mobile-{core,rest,additional}', 'request-{desktop,mobile}-{content,workflow}'; each has a log, case ledger and actual-exit result. 'reconciliation.json' and 'file-results.json' hold final IDs/counts; original failed traces remain private/ignored.
- Coordinator evidence is separate from this execution: **13 static captures reviewed PASS**, including private draft/cancelled states, in [UX review](ux/review-m8-a.md); **40 real-Tab focus checks across 320/390/720 reflow/1024/1440** with canonical-bounded long participant names reported PASS. The initial native sr-only-radio hit-test harness mistake was corrected once to measure the painted label and focus outline; its original evidence was retained. These observations do not establish actual browser zoom or physical-device behavior.
- [Performance review](perf/review-m8-a.md) records six bounded visits and its retained initial mobile-list harness failure. No latency, CLS, LCP, INP, field performance or hydration acceptance is claimed here. Forced pending-to-loaded whole-card height parity and actual200% zoom remain outside this QA proof. M8-B focus/target issues remain separate; no product repair was made by QA.
- Final engineering self-check: applicable groups above reviewed again; product/test/config unchanged in this continuation, only this report and ignored execution helpers/evidence changed. Reused passing typecheck/lint/unit/build/size under D129; did not repeat static/full suites. Report formatting and diff whitespace checked. Domain/authz branch coverage remains unmeasured because those sources are unchanged. No nested agents, commit, push, reset, reseed, rate-limit deletion or server operation by QA; root retains its checkout lease. Usage/cost unknown; no savings claim.
- Report-generation helper initially failed syntax parsing because inline Markdown backticks ended its JavaScript template. Repair1 bounded replacement still left a delimiter; repair2 converted only appendix text-line delimiters, then `node --check`, generation and report formatting passed. No browser case, product file, threshold or result was changed; the two-repair cap was respected.

### Final whole-file results

Each cell is **PASS / conditional SKIP**. Zero unrun/failing identities in every row; file totals derive from the collected identity map and case reporter, not log-line counting. Paths are relative to 'tests/e2e/'.

Normal projects:

| Whole file                               | Desktop PASS / SKIP | Mobile PASS / SKIP |
| ---------------------------------------- | ------------------: | -----------------: |
| `positions-screens.spec.ts`              |              30 / 0 |             30 / 0 |
| `positions.spec.ts`                      |              17 / 0 |             17 / 0 |
| `shell-hydration.spec.ts`                |               2 / 0 |              2 / 0 |
| `shell-layout.spec.ts`                   |               6 / 2 |              3 / 5 |
| `shell.spec.ts`                          |              10 / 0 |              9 / 1 |
| `ui-foundation.spec.ts`                  |              23 / 1 |             22 / 2 |
| `vacancies-create-basics.spec.ts`        |              28 / 0 |             28 / 0 |
| `vacancies-create-conditions.spec.ts`    |              34 / 0 |             34 / 0 |
| `vacancies-create-limits-errors.spec.ts` |               7 / 0 |              6 / 1 |
| `vacancies-create-team-lead.spec.ts`     |               8 / 0 |              8 / 0 |
| `vacancies-draft-close.spec.ts`          |              23 / 0 |             20 / 3 |
| `vacancies-draft-forward.spec.ts`        |               2 / 0 |              2 / 0 |
| `vacancies-edit-access.spec.ts`          |              38 / 0 |             37 / 1 |
| `vacancies-edit.spec.ts`                 |              27 / 0 |             27 / 0 |
| `vacancies-screens.spec.ts`              |              24 / 0 |             18 / 6 |
| `vacancies.spec.ts`                      |              52 / 1 |             46 / 7 |
| `vacancy-detail-geometry.spec.ts`        |               9 / 0 |              0 / 9 |
| `vacancy-draft-screens.spec.ts`          |              23 / 0 |             23 / 0 |
| `vacancy-form-screens.spec.ts`           |              27 / 1 |             28 / 0 |
| `vacancy-list-geometry.spec.ts`          |               5 / 0 |              0 / 5 |
| `vacancy-toast-screens.spec.ts`          |               3 / 0 |              3 / 0 |

Request projects:

| Whole file                                  | Desktop PASS / SKIP | Mobile PASS / SKIP |
| ------------------------------------------- | ------------------: | -----------------: |
| `vacancies-create-draft-count.spec.ts`      |               8 / 0 |              8 / 0 |
| `vacancies-denial-back.spec.ts`             |              15 / 0 |             12 / 3 |
| `vacancies-draft-actions.spec.ts`           |              21 / 2 |             20 / 3 |
| `vacancy-assignment.spec.ts`                |              15 / 0 |             15 / 0 |
| `vacancy-content-draft-adoption.spec.ts`    |               1 / 0 |              1 / 0 |
| `vacancy-content-draft-boundaries.spec.ts`  |              11 / 0 |             11 / 0 |
| `vacancy-content-draft-concurrency.spec.ts` |               1 / 0 |              1 / 0 |
| `vacancy-content-draft-identity.spec.ts`    |               2 / 0 |              2 / 0 |
| `vacancy-content-draft-screens.spec.ts`     |               5 / 0 |              3 / 2 |
| `vacancy-content-edit.spec.ts`              |              18 / 0 |             18 / 0 |
| `vacancy-content-mfa.spec.ts`               |               3 / 0 |              3 / 0 |
| `vacancy-content-nav.spec.ts`               |               3 / 0 |              3 / 0 |
| `vacancy-content-preview-layout.spec.ts`    |               1 / 0 |              0 / 1 |
| `vacancy-content-runtime.spec.ts`           |               3 / 0 |              3 / 0 |
| `vacancy-content-screens.spec.ts`           |              31 / 3 |             34 / 0 |
| `vacancy-content-session.spec.ts`           |               1 / 0 |              1 / 0 |
| `vacancy-content-status.spec.ts`            |               3 / 0 |              3 / 0 |
| `vacancy-content-toolbar.spec.ts`           |              0 / 14 |             14 / 0 |
| `vacancy-content-ui.spec.ts`                |              14 / 1 |             15 / 0 |
| `vacancy-request.spec.ts`                   |              17 / 0 |             17 / 0 |
| `vacancy-share.spec.ts`                     |              17 / 0 |             15 / 2 |
| `vacancy-status.spec.ts`                    |               7 / 0 |              7 / 0 |
| `vacancy-team-screens.spec.ts`              |              12 / 6 |             6 / 12 |
