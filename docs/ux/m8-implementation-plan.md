# M8 — vacancy detail, request and positions

Planning checkpoint: `tolkyu/m7-r2` / `1ef5729`; MEDIUM complexity, standard visual risk. No implementation acceptance.
Scope: migration M8 / F12 / F10, VAC-04; UI-04 navigation remains unchanged. Do not add unbuilt funnel, candidates or timeline features.
Dependencies: M6 established primitives; finish M7-R2 review, shared-screen QA and integration before editing shared vacancy files. M9 follows M8.
Planning ownership: only this file, under root lease `codex-m7-r2-20261203`; concurrent QA/performance documents are untouched.

## Evidence and limits

- Verified source: `vacancy-detail-view.tsx:54,97` caps loaded and pending cards at `max-w-3xl` (768 px); overview is one flex column.
- `vacancy-overview.tsx:142–162` owns salary strings; `:279–359` orders urgency, team, conditions, content. It also owns claim/status/urgency focus recovery.
- F10 is a historical axe finding (`design-audit.md:41`), not reproduced here: `position-rows.tsx:37–39` already gives mobile card actions `min-h-11`; `positions.spec.ts:482` checks rename height, not both action dimensions or axe.
- `lib/use-list-layout.ts:7–22` switches one DOM layout at 768 px; initial server hint must remain intact. Table actions are 32 px high; coarse-pointer desktop/table targets need checking too.
- `positions-view.tsx` retains 44 px inactive-toggle label, sticky mobile create, focus keys and MFA/session purge. `position-rows.tsx:245` uses content visibility; do not remove its rendering optimization.
- `vacancy-request-form.tsx:109–157,215–227` already uses shared FormPageLayout, guarded footer and two-column field groups. This is a visual alignment pass, not a new form.
- Narrow branch/worktree inventory found no named M8 branch/worktree; this does not exclude uncommitted work in stopped M7. Root must inspect that diff before implementation; preserve it and recover matching work before rebuilding.
- No browser, screenshot inspection, runtime or physical-device checks were performed. Audit screenshots describe an older baseline; geometry and F10 closure require fresh runtime evidence.

## Before / after

| Before                                                           | After                                                                                                                                          | Why                                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Detail capped at 768 px on a wide page                           | Full available-width detail card; at xl (1280 viewport) a 24 px gap grid, `minmax(0,1fr) minmax(0,1.6fr)`                                      | Use desktop space without stretching every label/value row   |
| Urgency, team, conditions all stacked                            | Header/banners/cancel/share failure full width; urgency + team left, conditions right; content below across the grid with readable prose width | Group existing tasks and data; preserve mobile reading order |
| Detail and inspector share overview                              | Apply grid only when `preview === false`; inspector stays one column at every viewport                                                         | Preserve M7 geometry and compact inspector behavior          |
| Historical mobile target-size failure; current height fix exists | Verify rename and deactivate/reactivate rectangles ≥44×44 CSS px, non-overlapping; adjust local classes only where failure remains             | Close F10 with evidence and avoid duplicate fixes            |
| Mixed card radii/elevation in positions                          | Use established 12 px cards, semantic surfaces/borders, no decorative shadow                                                                   | Match M3–M6 components without changing catalog behavior     |

## Bounded implementation slices and ownership

1. **M8-A detail FE:** own `components/vacancies/vacancy-detail-view.tsx`, `vacancy-overview.tsx`, `vacancy-content-panel.tsx`; ≤400-line diff. Loaded/pending detail widths agree; below xl and at 200% reflow stack urgency → team → conditions → content. No CSS order, duplicate controls, sticky side column or viewport detection hook. Keep 12 condition fields and dt/dd semantics; do not split or rewrite salary/date output.
2. **M8-B positions FE:** own `components/positions/position-rows.tsx`, `positions-view.tsx`, `position-status-chip.tsx`, `position-name-dialog.tsx`, `deactivate-position-dialog.tsx`; verify F10 first. Keep handlers, pending locks, grouping, filters/URL, counts, focus-key fallback, lazy dialogs, confirmation and stale-version/MFA flows. Local target classes may use coarse-pointer variants; do not change global Button defaults.
3. **M8-C request/action polish FE:** own `vacancy-request-form.tsx`, `team-*.tsx`, `urgency-{control,section,toggle}.tsx`, `status-{actions,banner,header-actions}.tsx`, `step-up-action.tsx`, `draft-{actions,header-actions,menu}.tsx`, `lost-claim-card-notice.tsx` and vacancy `*-dialog.tsx`, only where visual inspection finds a mismatch. Separate ≤400-line diffs; skip already conforming files. Request keeps shared form width and footer; do not edit FormPageLayout, form rail or M9 forms.
4. **QA owner:** matching `tests/unit/positions-*.test.ts`, `tests/unit/vacancies/*` and affected `tests/e2e/*`; focused geometry/target assertions plus lean captures/gallery. FE and QA edits must be disjoint; serialize A/C if shared-file scope expands. No parallel M7/M9 vacancy edits.

## Acceptance contract

- At 1440/1920 px detail occupies available main width; left/right sections are visible side by side at xl, within the viewport. At 320/390/768/1024 and 200% zoom it reflows without page horizontal scroll; long Ukrainian titles, names, tokens and content remain readable.
- Preserve exact actions, action order, effects, disabled reasons, salary strings, dates, labels and routes; no API/authz/query/cache/state-machine or translation changes. Preserve D97/D99 urgency and inactive-person markers. Preview receives no detail grid.
- Private/cancelled drafts, read-only viewers, unavailable content and no-team states retain their current visibility; no empty permission-only section or newly exposed control. Content error/retry remains local; whole-card denial/session transitions remove stale metadata/actions as before.
- Focus remains visible and unobscured; same tab sequence and post-mutation/close destination; Escape, focus trap/return and scroll lock unchanged. DisabledReason retains desktop focus tooltip and touch helper/aria-describedby. Touch targets ≥44×44, sticky footer buttons 48 where already specified; inputs ≥16 px on coarse pointers, zoom enabled.
- No new motion. Retain established reduced-motion and keyboard behavior; use semantic tokens, 16–20 px card padding and 24 px section gaps. Touch hover/keyboard/safe-area behavior requires a real phone check; emulation cannot certify it.

## Validation and lean evidence

- Per slice: typecheck, lint/format/diff check; relevant existing unit/integration tests (including salary, status, team, positions); independent focused code review, security review of action/field visibility and performance review for positions/detail rendering.
- D129: run **all E2E specs of each changed shared screen**, including assertions in `*-screens.spec.ts`. QA inventories actual routes/import consumers before running: detail/preview covers vacancies, assignment/team, status, urgency, share, draft, denial/back and all content flows; positions covers both positions specs plus settings-vacancy-open-work; request covers vacancy-request. Do not substitute a grep-selected smoke set for this matrix.
- Add focused runtime checks for detail grid/stack and unchanged preview; assert both dimensions of rename and deactivate/reactivate targets; axe `target-size` at 390 plus both layout breakpoints/coarse-pointer table. Assert strings byte-for-byte against fixed baseline fixtures, not normalized currency/date text.
- Capture changed screens only: detail OPEN desktop1440 light+one dark and mobile390 light; positions active/inactive actions desktop1440 light+one dark and mobile390 light; request desktop/mobile light+one dark only if changed. Capture changed distinct dialog/error/read-only states and role variants only when layout differs. Fixed clock, seeded Ukrainian data, animations off; update phase-2 gallery/latest. Reuse unchanged captures.
- 320 px, 200%, 768/1024/1920, worst-case data, keyboard focus, delayed/error/retry/denial and role differences are runtime assertions, not extra PNG permutations. Keep private fixture/session artifacts out of reports.
- Measure fresh production route bundles with `pnpm perf:size`: detail/request/positions ≤180000 gzip bytes; retain existing create/draft ≤185000 and other route caps. Review any growth and shared-consumer changes; no new package/heavy eager import. Runtime perf review covers first paint/layout stability, responsive switch and long catalog rendering; phase/V-block uses `pnpm perf:check`, API/E2E gates and hosted CI, not duplicated local full CI.
- Implementation uses root-owned integration lock for build/Playwright/DB; reuse sessions and preserve persistent fixtures. Planning ran none of those gates. Merge requires green hosted CI and root verification.

Owner questions: none for this visual scope. Any discovered need to change labels, permissions, data or effects is a separate product decision; do not silently broaden M8.
