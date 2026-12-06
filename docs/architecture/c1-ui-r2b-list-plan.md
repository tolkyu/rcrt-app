# C1-R2-B1b — measured candidate list plan

2026-12-06. CAND-04 / PERF-02/03/05; planning only. Initial performance plan at `3ebe162`; independent Claude review on `84d3f53` requested four blocking repairs. The decisions below incorporate that review and focused Sol High architecture validation. No benchmark, runtime or security acceptance.

## Ownership and approach

- **B1b-0 first:** new `components/candidates/candidates-list.tsx`, `components/candidates/use-candidates-list-layout.ts` and `tests/unit/candidates/list-layout.test.ts`; establish the real responsive bootstrap and geometry before adding virtual spacers. Keep the aggregate production diff ≤400 lines; stop and split before exceeding it.
- **B1b-1 after B1b-0 approval:** integrate the persistent virtualizer in those list-owned files and add `tests/unit/candidates/list-virtualization.test.ts`, again ≤400 production lines per slice. No view, route, API, dependencies, shared hooks or existing renderer edits.
- Reuse installed TanStack Virtual APIs, not the users component's lifecycle verbatim. Do not copy its focused/pending-focus state or keyboard range retention: candidate rows have no tab stops. Do not change the users list.
- Keep natural window vertical scrolling. The shell has no separate vertical scrollport. Desktop table has local horizontal overflow; mobile uses a card list. Pager stays outside the list.
- No selection, links, row clicks, added tab stops or keyboard card controls.
- **B1:** one parent `useWindowVirtualizer` instance for its entire mounted lifetime, with stable `item.id` keys. For ≤100 records its range extractor retains all indexes; above 100 use the default range and bounded overscan. Never change component/key/instance or toggle `enabled` at this threshold. Append preserves keyed size measurements; do not call `measure()` on append. The API page size is 50.
- Application arrays and wrapped text make fixed heights unsafe. Measure actual `tr`/`li` with `measureElement` and `data-index`; estimates are initial only. No clipped applications or capped row heights.

## SSR bootstrap and origin measurement

- **B4 decision:** SSR and the first hydration render contain CSS-gated native desktop table and mobile `ul` with the same allowed first-page data. Only one presentation is CSS-visible. A generic skeleton cannot preserve this data-first screen or reserve unknown variable row heights.
- `useHydrated` permits pruning only the hidden presentation after the visible one is identified. Actual CSS visibility is authoritative, including fractional widths around `md`; do not select the first visible tree from `useMobile`'s false server snapshot. Existing shared hooks remain unchanged.
- After pruning, a candidate-local subscription matching the actual CSS breakpoint must restore/select the newly active presentation on responsive changes and complete its layout reconciliation before paint. Do not leave only a now-hidden tree mounted or rely on the old max-width-767 query at fractional widths. Keep the parent virtualizer instance; presentation changes may invalidate incompatible row heights.
- Preserve the visible presentation and its keyed row DOM nodes across pruning. Measure only visible nodes; hidden zero heights must never enter the shared item-size cache. Duplicate markup must not introduce controls, IDs, live regions or navigation. CSS hiding is not authorization: both trees receive the same already-scoped DTO.
- **B2:** in a layout effect, read the visible `tbody`/`ul` origin (`getBoundingClientRect().top + window.scrollY`), available width and row heights. Retain natural bootstrap rows without estimated spacers until this initialization is complete. An all-index range extractor alone cannot supply SSR rows when the virtualizer's viewport size is zero.
- Track subsequent origin changes even when content above moves without changing document height. The self-contained candidate-local design uses one origin/width sample per animation frame, updates state only on change, pauses while the document is hidden and cancels on unmount. Resize/per-commit observation may supplement it; document ResizeObserver alone is insufficient. This tracker's runtime cost is unmeasured and must pass the existing performance gates before acceptance.
- Origin-only movement updates scroll margin without clearing measured heights. Width/presentation changes invalidate incompatible heights and remeasure the visible rows before using the new geometry. Preserve the first visible keyed row and its viewport offset during this reconciliation.
- Server-provided filter/sort/read-generation changes start a new list lifetime and reset to the list top; shrink/reorder within a lifetime must reconcile keys and invalidate stale measurements. Do not put raw search text into keys, URLs or persisted state. The later access consumer owns generation validity and terminal denial; list resets must never reopen it.

## Semantics and geometry

- Desktop: native table/caption/thead/tbody, existing column headers, `th scope="row"`, `aria-rowcount` for loaded records plus header and absolute `aria-rowindex`.
- Mobile: labelled `ul` with `aria-posinset`/`aria-setsize`. Spacer rows/items are `aria-hidden`, with no padding/border.
- **B3 decision:** desktop uses `table-layout: fixed`, `w-full` and explicit first-header-row widths through list-owned selectors. Candidate/apps/owner/activity start at 16/18/10/8rem; source/tags add 7/10rem at `xl`. Corresponding minima are 52rem below `xl` and 69rem at `xl`, inside local horizontal overflow. Validate the activity label/date/padding fit; increase the width and matching minima together if needed.
- Keep the existing hidden source/tag header and body cells synchronized. Spacer rows use mutually exclusive CSS-gated `td` alternatives: `colSpan=4` below `xl`, `colSpan=6` at `xl`. Do not assume hidden `col` elements collapse or an always-six-column spacer is valid. A colgroup is unnecessary because fixed layout uses the explicitly sized first header row. Native topology still requires browser proof.
- Browser validation must establish estimates, responsive hydration geometry, width changes and natural scrolling. Source review cannot establish these facts.

## Gates

1. Bootstrap proof: SSR→hydrate→hidden-tree pruning preserves allowed data, visible keyed DOM identity and geometry; hidden nodes are never measured. Cover long names/applications/tags, 390px and fractional `md`, plus 767/768 and 1279/1280. Native browser geometry is distinct from mounted/SSR proof; neither is claimed executed here.
2. Real TanStack Virtual mounted tests with controlled DOM measurements: append 100→150 at mid-scroll retains the first visible key and its viewport top within 1px; content-height change above the list without document resize updates the correct range; bounded DOM above 100; middle/end scroll; variable-height and breakpoint changes; filter-generation reset; shrink 150→20 and reorder without stale sizes; semantics and absence of actions. Do not repeat unrelated cell tests.
3. Typecheck, focused lint/format, independent critical code/security/QA and list performance review. Record frame-tracker cost as unmeasured until actual production evidence exists; no performance acceptance from source inspection.
4. Once connected to the real consumer, run both complete candidate E2E specs in applicable desktop/mobile/Admin projects. Cover 320/390/768/1440, xl transition, long data, axe, ordinary scrolling and End-key pager visibility at 320/1440 despite estimated tail sizes. No interception of ordinary page keyboard scrolling.
5. Hydration-specific acceptance: no component-induced layout shift from presentation switching/pruning/initial spacer activation, and no desktop table in hydrated mobile DOM. A mobile overall CLS below 0.1 does not waive this gate. Retain PRD PERF-03 separately: desktop CLS <0.05, mobile <0.1, with the existing readiness/interaction budgets.
6. Adapt original WIP tests: `tests/support/candidate-list.ts` counts spacer `li`; `candidates-list.spec.ts` assumes all rows and duplicated responsive badges. Assert visible records and complete ordering through scrolling instead.
7. Before route exposure: fresh production build/size ≤180000 gzip bytes, real runtime/PERF-03 and identity/denial/return gates under the shared heavy-work lock.

## Review evidence and limits

Claude's review was source-only: four blocking plan risks and three narrower gates, with no test/build/browser/DB execution. The old WIP tests were not read in that review. The inferred zero-margin frame and scroll-jump risks are not observed application failures. Sol High architecture follow-up verified the rendering/API constraints and fixed-table alternative against the current owning sources; runtime geometry and tracker cost remain unproven.

The original WIP remains read-only. This plan does not authorize route exposure, new API behavior, data reset, deployment or Phase 3.
