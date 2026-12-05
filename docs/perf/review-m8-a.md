# M8-A performance review — 2026-12-05

**PASS: scoped source review and single-artifact static size gate. Runtime performance acceptance remains open.**

Scope: MEDIUM / standard visual risk; HEAD `56d482d` plus the three uncommitted M8-A product files. Independent review; no product implementation, build, browser, DB or repeated tests in this performance assignment. Root lease: `codex-m8-20261205`.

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

## Open gates

- Runtime launch was rejected by automatic approval review. This assignment did not retry or bypass that rejection.
- Browser layout, responsive/200% reflow, long-content geometry, loaded/pending and content-read transitions, first paint/CLS, interaction readiness, screenshots and UX review are unrun here. Static review cannot certify them.
- All affected shared-screen E2E and hosted CI remain root-owned completion gates. No overall M8-A acceptance or deployment approval is implied.

## Engineering self-check

Checked against `docs/engineering-self-check.md`; applicable outcomes:

- **Checked:** existing build/size evidence reused under D129; route/cap mapping and measurement scope inspected; no performance improvement claim.
- **Checked:** bounded components, shared rules, query keys, unchanged visibility predicates, CSS-only responsive selection, existing consumer census (detail and preview), no accidental product/test/config/screenshot edits by this assignment.
- **Checked:** no new filler, comments, abstraction, eager imports, TypeScript casts or duplicated feature logic. No new review finding to add to the checklist.
- **Open:** skeleton wrapped-height parity and all browser widths/focus/shared-screen E2E; typecheck/lint/98 units are engineer-reported earlier evidence, not rerun here. Prior independent code review ran five mounted overview cases successfully.
- **N/a:** remaining submit/mutation, optimistic/cache reconciliation, server/authz/PII, audit labels, schema/validator, editor/keymap, new lazy-code failure, form/counter and test-fixture checklist items: this slice changes only layout wrappers/classes and this assignment writes only this report. Existing behavior was not re-certified beyond the focused code review.
- **Checked:** no heavy resource use or nested agents. Report formatting and diff whitespace checked before hand-back.

Next: root completes the runtime/QA/UX gates when execution is authorized. Static PASS does not close those gates.
