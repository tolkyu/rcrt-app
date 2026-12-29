# ADR-023 — Charts and KPI visuals: Tremor Raw

- Status: Accepted. Owner approval 2026-12-15 (Ivan).
- Scope: STAT-01..08 (Statistics phase), later the «Головна» KPI row (UI-01, D59). PERF-04, PERF-05.
- Dependencies: [ADR-001](001-stack.md), [ADR-007](007-data-loading-caching.md), [ADR-008](008-aggregates-dashboard-statistics.md), [design system §1, §Statistics](../ux/design-system.md).
- This ADR adds no dependency. Install happens with the first chart slice.

## Context

- No charts exist. Statistics needs funnel, time, source, team-lead and bonus visuals; the KPI row needs small sparkline/delta visuals later.
- Base UI stays shadcn/ui + Radix (owner confirmed 2026-12-15).
- Project facts (package.json): Next 15.5, React 19.3, Tailwind 4.3. Budgets: initial JS ≤ 180 kB gz (PERF-04); statistics from pre-aggregated tables (PERF-05).

## Options

| Option                                           | Fit                                                                                                                                                                                                 | Verdict                                         |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `@tremor/react` npm package                      | Latest on npm: 3.18.7, last publish 2025-01-13; peer `react ^18` only; styled through its own Tailwind 3 plugin/safelist. Conflicts with React 19 peers and Tailwind 4 `@theme` tokens; not copy-in | Rejected                                        |
| **Tremor Raw (copy-paste, Tailwind + Recharts)** | Same model as shadcn: source copied into the repo, we own it. Charts are Recharts wrappers styled by Tailwind classes, so our tokens apply directly. Its repo pins React 18 and `recharts ^2.15`    | Chosen                                          |
| Recharts directly                                | Smaller surface, but we would re-implement legend, tooltip, empty-state and colour handling Tremor Raw already provides                                                                             | Fallback if a Tremor Raw component does not fit |

Not verified at decision time (check in the first chart slice, before merge):

- Tremor Raw component code against Tailwind 4.3 (class syntax, `tailwind-variants` version).
- Recharts major version: Tremor Raw targets 2.x; npm latest is 3.11.3. Use the version Tremor Raw works with and pin it exactly; if only 3.x works with React 19, record the change in this ADR.
- Gzip size of the chart chunk after install.

## Decision

- Use Tremor Raw components copied into `components/charts/` (chart, spark, tracker and KPI-card parts only). Do not install `@tremor/react`.
- Runtime dependencies added by the first chart slice: `recharts` (pinned exact version) and, only if copied components need them, `tailwind-variants`. `clsx` and `tailwind-merge` already come with shadcn. Any other new package needs an ADR amendment.
- Copied files are ours: edit freely, keep them in one folder, no Tremor-branded imports from elsewhere in the app.

## Rules

| Area          | Rule                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loading       | Every chart component is loaded with `next/dynamic` (`ssr: false`). Recharts must never appear in the initial chunk of any route. CI size check (PERF-04) must stay green; the chart chunk is measured and reported in the slice                                                                                                           |
| Data          | Only from the statistics API (live indexed queries, ADR-033, D325) through `/api/v1`, read via TanStack Query with RSC prefetch of the data, not of the chart code. No client-side aggregation of raw rows                                                                                                                                 |
| Scope         | Charts, tooltips and prefetch carry only data the viewer may see (VIS-02, STAT-07). No role gating in CSS. Finance sees aggregates and no candidate links (D21, STAT-08)                                                                                                                                                                   |
| Theming       | Colours come only from semantic tokens: `--chart-1..5` for non-stage series, stage colours for stage series (design-system §1). No hard-coded hex, no Tremor colour names (`blue-500`). Light/dark follow `class="dark"`; contrast verified in both themes                                                                                 |
| Formatting    | `Intl` with `uk-UA` and `Europe/Kyiv`: numbers, percents, durations, dates. Currency as integer minor units + currency code, formatted at the edge. Axis, legend and tooltip text via `messages/uk.json`; long Ukrainian labels truncated with `title`/tooltip                                                                             |
| Accessibility | Each chart has: title, units, date range, a text summary, and a data table alternative (toggle or `<details>`) with the same numbers. Colour is never the only cue (labels, patterns, markers). Keyboard-reachable tooltips where Recharts allows; otherwise the table is the accessible path. `prefers-reduced-motion` disables animation |
| States        | Loading, empty, error and partial-data states keep the card layout and explain what is missing (design-system §Statistics)                                                                                                                                                                                                                 |
| Visual limits | No 3D charts, no gratuitous dual axes, no chart for fewer than 3 data points (use a number)                                                                                                                                                                                                                                                |
| Tests         | Unit tests for data-to-series mappers; Playwright screenshots per role, theme and viewport (SHOT-01); axe check on the chart cards                                                                                                                                                                                                         |

## Not allowed

- Replacing or duplicating shadcn/ui + Radix components (button, dialog, select, table, tabs, date picker, toast, nav) with Tremor ones. Tremor Raw is used only for charts, sparklines, trackers and KPI visuals.
- Installing `@tremor/react`, or Tremor's Tailwind plugin/theme/safelist.
- A second chart library next to Recharts.
- Importing chart code in server components, layouts or shared chunks (ADR-015).
- Charts fed by client-side aggregation of raw rows, or by queries over the budget of PERF-05.

## Consequences

- One chart style with our tokens, minimal JS on first load, code we can fix ourselves.
- We own maintenance of the copied files; upstream fixes are merged by hand.
- Risk: Tailwind 4 / React 19 / Recharts version mismatch. Mitigation: verification list above is a merge gate of the first chart slice; fallback is Recharts directly.
- Amend this ADR when the first slice fixes the Recharts version and chunk size.
