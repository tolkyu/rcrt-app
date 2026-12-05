# M8-C — request QA preparation

2026-12-05; source `78e99cb`, `tolkyu/m8-request-actions`. SIMPLE preparation / small visual risk. M8 / VAC-04 / UI-04 / SHOT-01..03. Configured Sol Medium; no nested agents. Shared root lease `codex-m8c-request-20261205`. Worker owns only this report and ignored `.cache/m8c-qa-*`; concurrent root checkpoint/progress edits preserved.

**64 unique cases collected; zero C browser cases executed.** No server, browser, auth, database, build or mutation operation by this worker. Root's separate build/size result records artifact `gQKSYprxcBkbRA2LgDyr_` at `78e99cb`, build/config/size exits0; this was read from `.cache/m8c-runtime/result.json`, not rerun. B's server and170-case acceptance remain separate.

Runtime preparation refreshed after root integrated B at `8414b5b`. Root reports the C request component and B product/test files remained byte-identical to their reviewed source. The original64 IDs were copied unchanged from the saved collection; no recollection. The earlier `gQKSYprxcBkbRA2LgDyr_` artifact predates B integration and is not bound to the runtime runner.

## Complete changed-screen inventory

`VacancyRequestForm` has one page consumer: `app/(app)/vacancies/request/page.tsx:35`. Searches for the literal route, `REQUEST_PAGE`, component name and module name in all E2E/foundation specs found exactly two actual request-screen consumers:

| Whole file                             | Owning consumer                                                             | Request desktop | Request mobile |
| -------------------------------------- | --------------------------------------------------------------------------- | --------------: | -------------: |
| `tests/e2e/vacancy-request.spec.ts`    | `REQUEST_PAGE` at28; form, submit/leave/error/denial/scroll flows           |              17 |             17 |
| `tests/e2e/vacancy-content-ui.spec.ts` | Request form at383–390 directly mounts the route and checks footer geometry |              15 |             15 |
| Total                                  | Both whole files, no grep-selected execution waiver                         |              32 |             32 |

Both files belong only to `e2e-request-desktop` / `e2e-request-mobile` through `OPEN_LIST_SPECS` in `playwright.config.ts:16–26,91–102`. Ordinary desktop/mobile projects explicitly exclude them. Other matches for `vacancy-request-db` are fixture-helper imports, not mounted request-screen consumers; they do not expand this two-class patch's matrix. No foundation screenshot spec mounts the route.

Actual collection used the existing Playwright CLI directly, avoiding pnpm dependency reconciliation:

`node .cache/m8c-qa-prep/collect.mjs`

The private config removes `webServer` and all project dependencies and **refuses execution without `--list`**. It selects both whole files and both owning projects. Native exit0;64 unique IDs; no duplicates. UTF-8 `collection.json` plus `ledger.json` retain each exact ID, project, file, title path and `not-run` status. Collection is not a functional pass. No sessions setup or network request was performed.

## Future serial execution boundary

1. Root first verifies the owner-started exact C artifact. The preparation config cannot run tests; use a separately reviewed runtime config with server/dependency startup disabled. Never treat the running B artifact as C evidence.
2. Under one atomic shared lock per bounded phase, measure initial mobile390 actions48px and desktop1440 actions40px. Check normal scroll/forward and reverse Tab reachability of the final fields and both footer actions, no horizontal overflow, and focus visibility above navigation. Keep original pre-fix44px observations in sibling B `.cache/m8c-inspection`.
3. Execute the four ledger batches serially: request-desktop17, content-ui-desktop15, request-mobile17, content-ui-mobile15. One worker, retries0, max-failures1, global timeout510s, watchdog540s; no parallel B/C browser or build. Required existing fixtures must be checked/renewed only by the root's bounded actor procedure, never full setup/reset/reseed/rate-limit deletion.
4. Save immutable numbered runs and atomic per-case snapshots. Continue only unrun IDs; never repeat passes or declared conditional skips. Retry failed IDs only after root-authorized diagnosis with a stable bug ID and at most two repairs across workers/models. Retain originals; escalate after two failed repairs.
5. Capture only changed request desktop/mobile light plus one dark, fixed fixture/clock/fonts and reduced motion, then independent UX review/gallery update. Existing unchanged detail captures are reusable. Physical phone/actual browser zoom remain explicitly separate evidence.

The64 existing cases do not by themselves pin both48px/40px heights; post-fix geometry and sticky-field/focus checks above remain required. No passing full A suite was repeated.

## Runtime runner ready, no GO

Ignored `.cache/m8c-qa-run` now contains the adapted B serial runner, private atomic case reporter, continuation selector, guarded runtime config and unchanged64-ID ledger. Its four batches retain the table's17/15/17/15 counts. `node --check` passes for all four modules; no config evaluation, test recollection or runtime execution was performed during this follow-up.

- `ledger.json` records integrated HEAD `8414b5b` and deliberately has `buildId: null`. Root must bind the fresh combined C artifact; neither the runner nor config accepts an unset Build ID or absent/mismatched `M8C_ROOT_GO`.
- After GO, the runner atomically acquires the named shared lock for owner `codex-m8c-request-20261205` and verifies the exact artifact's public manifest200 before launching Playwright. Config has no server startup or dependency projects; trace/video/automatic screenshots are off. The runner preserves assertion-only screenshots behavior.
- One worker, retries0, max-failures1, global510s, watchdog540s, one whole-file/project batch at a time. Numbered exclusive logs/selection/exit files and atomic per-case snapshots preserve earlier results. Selected exact IDs must reconcile to the requested continuation.
- Initial mode refuses existing evidence; continue selects only unrun IDs. Root-approved repair selects unresolved failures only and caps a stable bug ID at two attempts across all batches. Successful cases and expected conditional skips cannot be selected for repair. Different-artifact history requires root reconciliation.

Root owns artifact binding, live GO, the separate initial geometry checks and auth readiness. This preparation does not authorize any request to the current B server as C evidence.

## Combined artifact binding

Root completed the combined B+C build at `0dc7e22`, exact artifact `DFu8T3DkqpeEbrYjP4Zcd`,19:24UTC, build/config/size exits0. Request162.12kB and positions163.71kB gzip, both180kB caps. The private runner ledger is now bound to this artifact/head; its original64 IDs and unbound ledger are retained. No recollection or case execution. Guards still require exact `M8C_ROOT_GO` plus live manifest200 before browser work. Owner switch requested; manifest404 at last root observation means runtime remains unrun. Original standalone `gQKSYprxcBkbRA2LgDyr_` is historical and must not be used for combined acceptance.

## Post-fix geometry and capture helper prepared

Ignored `request-geometry-capture.mjs` has separate `geometry` / `capture` modes. Both refuse absent or mismatched exact root GO, require live combined manifest200 and a valid existing TL session, use a bounded atomic shared lock, abort all mutating requests and retain page/HTTP errors without filtering. It performs no SSR/query detachment. No mode was executed during preparation.

- Geometry:320x568,390x844,720x900 mobile48px and1440x900 fine-pointer40px; initial footer/native control rectangles, horizontal overflow, ordinary wheel plus actual forward/reverse Tab through comment/exit/submit, center hit-testing, viewport/footer/navigation bounds and painted focus indicators. Reflow is not actual browser zoom.
- Capture: additional `M8C_CAPTURE_GO` and completed64-case reconciliation required. Exactly three approved new phase-2/latest names: `95-team-lead-vacancy-request-form-{desktop-light,desktop-dark,mobile-light}.png`. Original `captureScreen` uses `deviceViewport:true`, fixed clock, reduced motion and font/animation settling. Parent owns gallery metadata/regeneration. No PNG was written during preparation.
- Source syntax check PASS; no install, server, browser, auth, database, request or test execution. The64 existing case IDs and prior successful unit/static gates were not repeated. Original pre-fix44px images and measurement remain in sibling B's private cache.

## Code quality (thermo-nuclear)

Prepared gallery entry is retained privately in `.cache/m8c-qa-run/gallery-entry.patch`; apply only after the three approved request PNGs exist, then regenerate the gallery. The generator intentionally rejects missing files, so no incomplete gallery entry is published while C runtime is pending.

Inspected only the current two-class product diff. Blocking findings:0. Non-blocking findings introduced by the slice:0. No new branch, wrapper, helper, cast, import, duplicated rule, shared-layer edit or file growth. The existing local responsive classes preserve `md:h-10`; root already reviewed the small non-risk diff. No application edits by QA.

## Engineering self-check

- **Checked:** actual HEAD/lease/ownership, direct consumer search, both whole files/projects, unique ID reconciliation and collection-only guard; preserved concurrent root edits and private artifacts.
- **Checked:** config/collector `node --check`, native collection exit0, report Prettier and `git diff --check`. No test execution, install, server start, build or data mutation.
- **Inherited, not rerun:** engineer59 existing unit passes and typecheck/lint; root production build/size exits0. Root-owned actual C runtime/E2E/geometry/captures/UX and integration gates remain pending.
- **N/a for preparation:** submit/idempotency/reconciliation/cache/editor/lazy/authz/PII/database implementation, audit labels, shared predicates, motion, skeleton changes and new domain rules. Existing request failure paths stay in the complete64-case matrix; no waiver.
- **Checked:** no new comments, casts, suppressions or mirrored class-only tests; no source/tsconfig/screenshot changes. Original rendered failure is retained; this worker spends no product repair attempt.
- **Limits:** no whole-C/F10/Phase2 acceptance, runtime speed or savings claim. Token/cost totals unavailable.
