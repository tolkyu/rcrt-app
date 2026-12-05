# M8-A performance review — 2026-12-05

**PASS: scoped source/static gate and bounded runtime diagnostics. Full runtime performance acceptance remains open.**

Scope: MEDIUM / standard visual risk. Initial static review used HEAD `56d482d` plus the three uncommitted M8-A product files. Runtime follow-up used HEAD `c73ecfdba23cd0b63fba4a0905a2052977fe941f` and the same built product artifact below. Independent review; no product implementation, build, DB mutation or repeated suites. Initial root lease: `codex-m8-20261205`; runtime follow-up: `codex-m8-runtime-20261205`.

## Source findings

- No blocking rendering or bundle finding. No added imports, packages, hooks, queries, viewport listeners, motion or duplicated controls. Existing query hydration, cache keys and lazy action/dialog boundaries remain unchanged.
- `components/vacancies/vacancy-detail-view.tsx:54,97`: loaded and pending cards both remove the width cap. Pending remains a stacked skeleton while loaded detail gains two columns; equal width does not establish equal height or zero CLS.
- `components/vacancies/vacancy-overview.tsx:285`: CSS-only xl grid uses `minmax(0,1fr) minmax(0,1.6fr)` and a 24 px gap. Two constant wrappers add no data-dependent rendering work. Preview keeps flex stacking and existing gaps; no hydration-time viewport switch is introduced. Below xl the source order remains urgency, team, conditions, content.
- `components/vacancies/vacancy-content-panel.tsx:85,97`: section remains full width; readable prose receives `max-w-prose`. Content loading/error placeholders retain their existing width behavior. This asymmetry needs runtime layout evidence; no CLS claim follows from the source.
- Long-content cost remains proportional to existing document nodes. `RichTextView` renders React nodes without importing an editor. `lib/schemas/rich-text.ts:4,93,96` retains the 50,000-character serialized document cap and 200 top-level-node limit. Narrower prose may increase wrapping and page height; it does not reduce render cost. Existing token wrapping and zero-minimum tracks reduce overflow risk but do not prove browser geometry.

## Static artifact evidence

Root's build result `.cache/m8-runtime/build-result.json` records exit 0, finished `2026-12-05T08:07:37.0695324Z`; `.next/BUILD_ID` is `roLnFUaaaaUX_gJJcFyMg`.

Root reports one successful `corepack pnpm perf:size` run, exit 0, all route caps passed. Values below preserve its stdout precision; they are not independent remeasurements or exact-byte exports.

| Route                    | Gzip kB | Cap kB |
| ------------------------ | ------: | -----: |
| Vacancy detail           |   167.7 |    180 |
| Vacancy list / inspector |  173.37 |    180 |
| Vacancy request          |  162.07 |    180 |
| Positions                |  163.54 |    180 |
| Vacancy create           |  181.51 |    185 |
| Own-draft edit           |  182.09 |    185 |

Independently inspected `.next/app-build-manifest.json`, `.next/server/app-paths-manifest.json`, `.cache/client-size-limit.json` and `scripts/client-size-config.mjs`. All six routes exist in the manifest/config, use gzip and receive the correct caps. The script unions page plus ancestor layout/template JavaScript, deduplicates chunks, escapes dynamic-route brackets and requires each glob to resolve exactly once. Detail includes 20 paths; list includes 19. Initial bytes exclude lazy interaction readiness, CSS/layout and network/server time.

Benchmark checklist: **one deterministic artifact/run; range and runtime limiter n/a**. This is a static budget comparison, with no baseline delta, speedup, latency, LCP, INP or CLS claim. Build success/artifact were inspected directly; size success is root-observed stdout. Root's later log-save attempt failed with `EINVAL` before command execution; it neither invalidates the earlier success nor supplies another successful run. No remeasurement was needed.

## Runtime follow-up — bounded diagnostic

Initial automatic launch rejection was resolved by the owner manually starting artifact `roLnFUaaaaUX_gJJcFyMg` on localhost:3100, PID 18592. Reviewer reused it without stopping or relaunching it. After root's GO, held the atomic shared integration lock for the perf phase only, then verified owner/phase and released it. Root was notified so QA could resume.

Context: headless Chromium `156.0.8078.4`, fresh Admin storage-state context per visit, 1440×900 or 390×900, DPR 1, reduced motion, uk-UA, Europe/Kyiv, local loopback, no CPU/network throttling, no screenshots, no data writes. Read-only seeded `demoVacancy(1)` has two null documents; actual content GETs returned 200 and passed `vacancyContentReadSchema`, including resource ID/status checks. This is valid empty readable content, not rich-document coverage.

Observer starts before page code and records layout-shift entries excluding recent input. Snapshot drains pending records and computes the largest session window, with gaps under 1 second and duration under 5 seconds. Observation ends after hydration/content readiness, `document.fonts.ready` and double requestAnimationFrame; there is no idle tail, scroll or interaction period. Held-content visits explicitly assert four skeleton nodes before releasing the intercepted GET. HTTP status and page-error checks run alongside readiness/geometry assertions.

| Completed diagnostic                       | Observation end, ms from navigation | Bounded CLS | Result                                                                               |
| ------------------------------------------ | ----------------------------------: | ----------: | ------------------------------------------------------------------------------------ |
| Normal detail 1440                         |                               537.3 |  0.00004815 | 200/schema-valid content, side-by-side detail, no overflow                           |
| Normal detail 390                          |                               528.0 |  0.01977676 | 200/schema-valid content, stacked detail, no overflow                                |
| Held content 1440, then readable           |                               546.9 |  0.00004786 | Skeleton → readable, content top y=932 unchanged                                     |
| Held content 390, then readable            |                               547.9 |  0.01977676 | Skeleton → readable, content top y=1456 unchanged                                    |
| Selected inspector 1440                    |                               594.3 |  0.00004577 | Team/conditions stacked in inspector; no overflow                                    |
| Selected list 390, resize 1440, return 390 |               595.2 / 660.1 / 694.3 |   0 / 0 / 0 | Inspector absent on mobile, stacked on desktop, absent on return; no mobile overflow |

Six completed visits, one sample per scenario; seven navigations attempted. The first script incorrectly assumed the selected list URL on mobile navigates to detail. That seventh attempted visit failed a harness expectation, then closing its context also rejected its outstanding content-response waiter. It was not a product failure: existing mobile list behavior hides the inspector. Preserved initial artifact `.cache/m8-perf-initial-results.json`; repaired only the diagnostic assumption and ran one mobile→desktop→mobile visit, saved in `.cache/m8-perf-runtime-results.json`. No passing detail cases were repeated. Final script: `.cache/m8-perf-runtime.mjs` (ignored); `node --check` passed. All six completed visits had zero observed page errors and zero HTTP responses ≥400.

Held skeleton and empty-readable content heights were 316→156 px at both widths. Their top coordinates and preceding sections stayed fixed, but the content was below the 900 px viewport. Its transition added no recorded shift within this observation; this does not establish stability after scrolling to content or with long documents. Loaded-card pending→ready height parity was not forced or certified. First-contentful-paint entries were present in all six completed visits; their timestamps are diagnostic metadata only, not a first-paint budget or speed claim. Responsive resize results similarly establish only these observed states.

Source SHA-256 values matched at initial-run start, corrected-run start and corrected-run end; BUILD_ID remained unchanged:

| Product file              | SHA-256                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| vacancy-detail-view.tsx   | `0d241b5152bdcd23ca9d7b7ec3215708e1bca9a6a2656d89ee2f227248f4f28b` |
| vacancy-overview.tsx      | `7ec181bf26585ebe953063a60a45c98a2086b8fddaa890dddc73c7808426c353` |
| vacancy-content-panel.tsx | `f381718fd439a1ae34da4a0a1e3468360d959da57400d3bc05f6eec69bf2a87f` |

Benchmark verdict: **bounded observations only; no faster/slower verdict or causal change attribution**. Single samples, fresh browser contexts, warm shared local server, short readiness-driven windows; there is no comparative baseline or profiled runtime limiter. Observation endpoints are window definitions, not latency acceptance. No median/range, field CLS, LCP, INP or overall performance acceptance follows. The separate hydration draft PR #28 failed CLS gate remains unchanged and open.

## Remaining gates and limits

- Long-content/worst-case geometry, 200% reflow, focus, screenshots and UX are covered by separate root/QA work, not certified by this diagnostic. Root reports nine geometry cases and eleven captures passed; those are separate evidence.
- Full affected-screen E2E, delayed content while scrolled into view, actual device behavior, broader layout stability and hosted browser/performance checks remain outside this report. Root owns final shared-screen completion; hosted static checks with skipped browser jobs do not close browser gates.
- No overall M8-A acceptance, hydration repair acceptance or deployment approval is implied.

## Engineering self-check

Checked against `docs/engineering-self-check.md`; applicable outcomes:

- **Checked:** existing build/size evidence reused under D129; route/cap mapping and measurement scope inspected; no performance improvement claim.
- **Checked:** bounded components, shared rules, query keys, unchanged visibility predicates, CSS-only responsive selection, existing consumer census (detail and preview), no accidental product/test/config/screenshot edits by this assignment.
- **Checked:** no new filler, comments, abstraction, eager imports, TypeScript casts or duplicated feature logic. No new review finding to add to the checklist.
- **Checked within stated windows:** normal first paint recorded, held-content readiness and geometry, 1440/390 detail and responsive inspector presence/stacking, no horizontal overflow. **Open:** skeleton wrapped-height parity, other widths/focus/shared-screen E2E; typecheck/lint/98 units are earlier engineer-reported evidence, not rerun here. Prior independent code review ran five mounted overview cases successfully.
- **N/a:** remaining submit/mutation, optimistic/cache reconciliation, server/authz/PII, audit labels, schema/validator, editor/keymap, new lazy-code failure, form/counter and test-fixture checklist items: this slice changes only layout wrappers/classes and this assignment writes only this report. Existing behavior was not re-certified beyond the focused code review.
- **Checked:** browser work serialized under root-authorized shared lock; no build/DB work, nested agents, product/test edits, server relaunch or stop. Initial harness failure and focused correction retained. Report formatting and diff whitespace checked before hand-back.

Next: root completes the remaining QA/UX/shared-screen gates. Scoped PASS does not close those gates.
