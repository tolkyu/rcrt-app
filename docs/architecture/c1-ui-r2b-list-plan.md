# C1-R2-B1b — measured candidate list plan

2026-12-06. CAND-04 / PERF-02/03/05; planning only. Independent performance-engineer source review at `3ebe162`, with B1a renderer additions present. No benchmark, runtime or security acceptance.

## Ownership and approach

- New `components/candidates/candidates-list.tsx` and `tests/unit/candidates/list-virtualization.test.ts` only; target ≤350 production lines, hard limit 400. No view, route, API, dependencies or shared renderer edits.
- Reuse the pattern in `components/settings/users-virtual-list.tsx` and installed TanStack Virtual; do not extract or modify the shared users component.
- Keep natural window vertical scrolling. The shell has no separate vertical scrollport. Desktop table has local horizontal overflow; mobile uses a card list. Pager stays outside the list.
- One responsive renderer via `lib/use-mobile.ts`. No selection, links, row clicks, added tab stops or keyboard card controls.
- Up to 100 loaded records use ordinary rendering; above 100 use `useWindowVirtualizer`, stable `item.id` keys and the existing pattern's overscan. The API page size is 50. Validate transition 100→150 without a scroll jump.
- Application arrays and wrapped text make fixed heights unsafe. Measure actual `tr`/`li` with `measureElement` and `data-index`; estimates are initial only. No clipped applications or capped row heights.
- Measure `scrollMargin` at the actual `tbody`/`ul` start; update after layout/resize. Remeasure width and md/xl changes; preserve useful measurements across append.

## Semantics and geometry

- Desktop: native table/caption/thead/tbody, existing column headers, `th scope="row"`, `aria-rowcount` for loaded records plus header and absolute `aria-rowindex`.
- Mobile: labelled `ul` with `aria-posinset`/`aria-setsize`. Spacer rows/items are `aria-hidden`; table spacers span six columns and have no padding/border.
- Before implementation, define stable list-owned column widths/colgroup matching existing header minima and xl-hidden source/tags. Auto-layout based on a changing virtual window would change wrapping and measured heights.
- Browser validation must establish estimates, responsive hydration geometry, width changes and natural scrolling. Source review cannot establish these facts.

## Gates

1. Real TanStack Virtual mounted tests with controlled DOM measurements: bounded DOM above 100, middle/end scrolling, variable heights, resize/breakpoint changes, append, shrink/reorder, semantics and absence of actions. Do not repeat unrelated cell tests.
2. Typecheck, focused lint/format, independent critical code/security/QA and list performance review.
3. Once connected to the real consumer, run both complete candidate E2E specs in applicable desktop/mobile/Admin projects. Cover 320/390/768/1440, xl transition, long data, axe, ordinary scrolling and pager reachability.
4. Adapt original WIP tests: `tests/support/candidate-list.ts` counts spacer `li`; `candidates-list.spec.ts` assumes all rows and duplicated responsive badges. Assert visible records and complete ordering through scrolling instead.
5. Before route exposure: fresh production build/size ≤180000 gzip bytes, real runtime/PERF-03 and identity/denial/return gates under the shared heavy-work lock.

The original WIP remains read-only. This plan does not authorize route exposure, new API behavior, data reset, deployment or Phase 3.
