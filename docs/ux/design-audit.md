# Design audit: current UI against design v2

Date: 2026-11-30. Code audited: `main` `7d3904b`. Status: **for owner review; no application code changed.**
Plan: [design-migration-plan.md](design-migration-plan.md). Baseline: `screenshots/design-baseline/`.

**Owner ruling (2026-11-30):** v2 governs the look. Current decisions (D-numbers), including the «Hiring» / «H» brand, govern behaviour, data, roles and copy.

## 1. Method and limits

| Evidence               | How                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code, tokens, coverage | Read-only UI, security and performance agent audits; the main claims re-checked by the orchestrator                                               |
| Bundle                 | Fresh production build and `perf:size` on `7d3904b`                                                                                               |
| Screens                | 265 PNGs captured; 320/390/768/1024/1440/1920, light and dark, Admin; limited roles at 390/1440 light; 3 screens at 200% zoom equivalent (720 px) |
| Accessibility          | axe on 103 captures                                                                                                                               |
| Contrast               | 187 computed pairs of the v2 palette                                                                                                              |

Limits:

- Static reading plus Chromium capture. No physical phones, no Safari, no screen reader.
- Dialog, menu, hover, error and loading states are not in this baseline; the existing PNGs in `screenshots/phase-1` and `phase-2` cover part of them.
- Captures use the local demo database, which also holds E2E rows and real-time dates, so they are for visual comparison, not pixel diffs.
- Full-page captures draw `min-h-dvh` and sticky elements at page height; judge position from a viewport capture.
- The capture agent stopped on a usage limit after its last capture. The orchestrator aggregated its metrics.
- Committed PNGs: 390 and 1440, plus the 768/1024 evidence of F9 and the zoom captures (repository size, D125). `metrics.json` covers every capture.
- Occurrence counts are ripgrep matching lines: lower bounds.

## 2. Summary

| #   | Finding                                                                                                                                  | Severity      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| F1  | v2 was edited from the phase-0 specs and omits decisions made since. A literal implementation would undo shipped behaviour (§7)          | Critical      |
| F2  | Inter is named in CSS (`globals.css:99`) but never loaded. The app shows the system font                                                 | High          |
| F3  | v2 redefines `text-sm` (231 lines) and `text-base` (30 lines). Mobile inputs would drop below 16 px and iOS would zoom                   | Critical      |
| F4  | v2 has no equivalent for solid `success/warning/info/error` and several derived tokens. The semantic colour family has about 98 lines    | High          |
| F5  | Dark `primary` becomes light with dark text; white text is hard-coded in `button.tsx`, `confirm-dialog.tsx` and `brand.tsx`              | High          |
| F6  | v2 layers put dropdown (30) under dialog (40). Menus in dialogs would be hidden; the code has dialog 40, popover 45                      | Critical      |
| F7  | `accent` changes from neutral grey to indigo and is used for menu highlight (5 files)                                                    | Medium        |
| F8  | 14 of 187 v2 colour pairs miss their target (§6)                                                                                         | High          |
| F9  | `/settings/verticals` overflows today at 768 (829 px) and 1024 (1154 px); «Перейменувати» is cut                                         | Bug, existing |
| F10 | `/vacancies/positions` fails axe `target-size` at 390 (rename and deactivate buttons)                                                    | Bug, existing |
| F11 | At 1440 the 352 px preview squeezes the vacancy title to about 165 px; a long title takes 7 lines                                        | High          |
| F12 | The vacancy card uses a 768 px column; the rest of a 1440 screen is empty                                                                | Medium        |
| F13 | Candidates, kanban, calendar, statistics, finance, archive and notifications are not built. v2 for them is a build spec, not a migration | Scope         |

## 3. Design tokens

Format is sound: Tailwind 4 `@theme inline`, one `light-dark()` value per token, server-rendered theme class. v2 hex pairs fit without a new mechanism. Do not add v2's pre-paint theme script: the cookie plus server class already prevents a flash, and an inline script needs a CSP nonce.

| Group          | Current                                                                                                  | v2                                    | Action                                             |
| -------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------- |
| Primary        | `#5558ef` in both themes                                                                                 | `#5145CD` / `#A5A0FF`                 | Add dark foreground; remove hard-coded white first |
| Orphans        | `brand`, `brand-fill`, `link`, `primary-active`, `primary-subtle`, `muted-foreground-strong`, `now-line` | none                                  | Keep as aliases; retire one at a time              |
| Surface        | one `surface-muted` (55 lines, 40 files)                                                                 | `muted`, `surface-subtle`, `skeleton` | Triage by role, not by search and replace          |
| Status         | `success/warning/info/error` + `-text` + `-subtle`                                                       | `-text` and `-bg` only                | Keep solids; map subtle to bg                      |
| Stage          | 11 stages, 0 consumers                                                                                   | new hues                              | Replace wholesale                                  |
| Unused         | `cyan`, `magenta`, `yellow`                                                                              | `chart-1..5`                          | Delete after `chart-*` exist                       |
| Radius         | button, input and card lg 12 / xl 16, badge full                                                         | 8 / 12 / 6                            | Change in primitives only                          |
| Shadow         | `shadow-sm` on Card and Button                                                                           | none by default                       | Change in primitives only                          |
| Header         | 64 desktop                                                                                               | 56                                    | With sticky offsets in the same batch              |
| Sidebar        | 240 / 72                                                                                                 | 248 / 64                              | With `lg:pl-*` offsets in the same batch           |
| Breakpoint 2xl | 1536                                                                                                     | 1440                                  | Changes vacancy columns; own test                  |
| Motion         | v1 tokens, reduced motion keeps short opacity                                                            | 120/160/220, zero                     | Keep current (DQ-6)                                |

Hard-coded values are few: 8 hex lines in 4 files, 6 raw palette classes, 59 arbitrary sizes in 33 files. `lib/theme.ts:14` pins browser theme colours.

## 4. Shared components

| Component                                                                | State      | Debt                                                                         |
| ------------------------------------------------------------------------ | ---------- | ---------------------------------------------------------------------------- |
| Button (78 importing files)                                              | Reusable   | No 44 touch size; callers add `h-11`/`h-12`; hard-coded disabled colour      |
| Input, Textarea, Select, Checkbox, Radio                                 | Reusable   | Field class string copied in at least 9 places                               |
| Card, Dialog, AlertDialog, Sheet                                         | Reusable   | Radius and shadow; dialog footer not sticky                                  |
| Badge (3 files)                                                          | Partial    | 4 ad-hoc copies: position status, role chips, users, audit                   |
| Tabs, SegmentedControl, FilterBar, FilterChips                           | Partial    | No underline tabs; SegmentedControl has no production consumer               |
| Combobox, DropdownMenu, Tooltip, DisabledReason, Toast, Skeleton, Avatar | Reusable   | Restyle only                                                                 |
| Separator                                                                | Dead       | 0 consumers                                                                  |
| Table                                                                    | Missing    | Each list has its own markup; build a style layer, do not add TanStack Table |
| Virtual list                                                             | One: users | `estimateSize` 170 / 65 must move with row height                            |

Not needed by any implemented screen: command palette, charts, drag and drop, calendar, hover card, file drop, timeline, funnel, stage chip. Build each with its feature. Command palette, drag and drop, charts and calendar code must be lazy. v2 forbids new runtime dependencies, so each library needs its own ADR and owner approval.

## 5. Screens

| Screen                | v2 look gap                                | Verified problem today                                                                               |
| --------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Shell                 | Sidebar, header, active marker, breadcrumb | Large empty sidebar; theme control in two places                                                     |
| Vacancies list        | Table density, inspector, filters, chips   | F11; three filter rows before the first vacancy; vertical filter shown twice (header and filter bar) |
| Vacancy card          | Two-column layout, section hierarchy       | F12; 12 condition rows of equal weight                                                               |
| Create, edit, request | Sections, rail, sticky actions             | None found in the metrics                                                                            |
| Content editor        | Surface and toolbar                        | None found in the metrics                                                                            |
| Positions             | Row layout                                 | F10; the 20 px checkbox sits in a 44 px label                                                        |
| Users                 | Table, badges                              | 36–40 px mobile actions (53 targets below the 44 px policy)                                          |
| Verticals             | Table                                      | F9                                                                                                   |
| Priorities, Audit     | Table                                      | Audit shows raw `vacancy · #280d7658` in a Ukrainian screen                                          |
| Profile               | Card hierarchy                             | Empty space beside the cards at 1440                                                                 |
| Auth, 404, states     | Restyle                                    | 404 action 40 px, below the 44 px policy                                                             |

Across all shots: horizontal overflow only on Verticals; axe violations only on Positions. The mobile header theme/profile control is 40 px on every app screen. This is below the 44 px policy but above the WCAG 24 px floor.

`/vacancies/request` as Admin returns 404. The audit did not re-test the rule behind it and treats it as existing behaviour to preserve.

## 6. Contrast of the v2 palette

| Pair                                                 |       Ratio |                                        Need |
| ---------------------------------------------------- | ----------: | ------------------------------------------: |
| «Термінова» text `#B91C1C` on dark surface `#161B25` |        2.67 |                                         4.5 |
| Destructive button shape on dark surfaces            |   2.14–2.92 |                                           3 |
| Active nav tint against sidebar, light / dark        | 1.05 / 1.14 | 3, unless a second marker carries the state |
| Stage TL dot, dark                                   | 2.68 / 2.77 |                                           3 |
| Stage Interview dot, dark                            |        2.87 |                                           3 |
| Stage Polygraph dot, light                           | 2.86 / 2.89 |                                           3 |
| Stage Hired accent, light                            |        2.99 |                                           3 |

A dot beside a text label is not the only carrier of meaning, so the stage rows are a quality target rather than a certain WCAG failure. v2 also gives no dark values for urgency and no full values for most status palettes.

## 7. Specification conflicts

### 7a. Resolved by the owner ruling (current decision prevails)

| v2 text                                         | Prevails                                            |
| ----------------------------------------------- | --------------------------------------------------- |
| Product name "Recruiting OS"                    | «Hiring» / «H» (D54)                                |
| «відкрита N днів»                               | Exact date (D85)                                    |
| Bonus group in the vacancy form                 | Separate Admin menu (D114, D119–D121)               |
| Vacancy approval switch and Team Lead approval  | D87, D89                                            |
| Phase 2 dashboard tasks and kanban              | D138, D145; landing pages D84                       |
| Multi-vertical Head Recruiter, multi-role Admin | D105–D108; no switcher for Head Recruiter (D106)    |
| Recruiter deletes own candidates                | D65                                                 |
| Nav without «Довідник посад»                    | D95                                                 |
| Probation field editable by others              | Create form: Admin only; Head HR on the card (D115) |
| Head of HR landing                              | D88, D91                                            |
| Drafts, seniority and employment lists          | D110, D111                                          |
| Red urgency in every status                     | Open statuses only (D97, D99)                       |
| Full screenshot matrix                          | Lean matrix (D125)                                  |

### 7b. v2 contradicts itself or the platform; technical resolution

| Conflict                                                                                        | Resolution                                                     |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Dropdown 30 under dialog 40                                                                     | Keep dialog 40, popover 45, toast 50                           |
| `text-base` 14 against 16 px mobile inputs                                                      | Inputs stay 16 px below `md`                                   |
| Sidebar `surface-subtle` or `surface`                                                           | `surface-subtle` (the token table)                             |
| `muted` and `skeleton` both "skeleton base"                                                     | `skeleton` only                                                |
| Drawer or bottom nav on mobile                                                                  | Bottom nav (the brief)                                         |
| 44 px policy against 40/36/32 controls                                                          | 44 px on touch; compact sizes for fine pointers only           |
| "No new dependencies" against vaul, cmdk and similar                                            | Use Radix and existing Sheet; no new package in this migration |
| WCAG 2.1 or 2.2 AA                                                                              | 2.2 AA (stricter)                                              |
| v1 rules v2 drops (safe area, toast rules, `aria-disabled`, worst-case data, lazy-chunk limits) | Keep `docs/ux/ui-foundation.md` in force                       |

### 7c. Open: needs the owner

Numbered DQ-1 … DQ-9 in the migration plan, §8.

## 8. Preservation audit

Result: **restyling the implemented screens needs no new field, endpoint, permission or calculation.** This is a code-reading conclusion; each batch must prove it with the tests in the plan.

| Area               | Evidence                                                                                                                                             | Rule                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| RBAC               | Nav ids and capability props are computed on the server; the service checks again on write                                                           | `server/**`, route layouts, `lib/nav.ts` logic frozen |
| Vertical isolation | Scoped queries; the vertical cookie is accepted only if still in scope                                                                               | `lib/vertical-filter.ts`, query keys frozen           |
| Hidden data        | Team Lead column omitted by `showTeamLead`; drafts for the author only; `dehydrate` limited by key prefix                                            | Markup may change; the conditions may not             |
| API                | UI and Postman share `/api/v1`                                                                                                                       | `app/api`, `lib/schemas`, `openapi` frozen            |
| Money              | Display formatting in `components/vacancies/money.ts` (BigInt, Intl); parsing in `lib/vacancy-salary.ts`; the audit found no amount arithmetic in UI | Frozen                                                |
| Dates              | `lib/format.ts`, `lib/audit-period.ts`, Kyiv time zone provider                                                                                      | Frozen                                                |
| Optimistic state   | Flip, urgency, draft and claim caches with rollback                                                                                                  | Hooks frozen                                          |
| CSP                | Nonce scripts, `font-src 'self'`, no remote images                                                                                                   | Self-hosted font only; no inline script               |

Test gaps found (no test hit by search): `formatVacancyMoney`; DOM rendering of the hidden Team Lead column; the `shouldDehydrateQuery` key filter; the "this year" rule in `users-view.tsx`.

Future v2 features that need their own security review: global search, breadcrumbs or hover cards with other objects' names, saved filters, candidate inspector and contacts, polygraph files, bonus amounts, Finance navigation, charts.

## 9. Performance

Measured on `7d3904b`, gzip initial JS, limit 180 kB:

| Route                          |                       kB | Headroom |
| ------------------------------ | -----------------------: | -------: |
| `/vacancies/new`               |                   179.34 |     0.66 |
| `/vacancies/[id]/edit` (draft) |                   179.20 |     0.80 |
| `/vacancies`                   |                   172.69 |     7.31 |
| Vacancy card                   |                   167.56 |    12.44 |
| Content editor                 |                   165.73 |    14.27 |
| Positions / Audit / Priorities | 162.77 / 162.76 / 162.70 | about 17 |
| Users                          |                   162.09 |    17.91 |
| Invite                         |                   161.40 |    18.60 |
| Request                        |                   160.78 |    19.22 |
| Profile / Verticals            |          157.13 / 156.04 |    22–24 |
| Login                          |                   141.78 |    38.22 |

- The two forms limit everything shared. D149 (185 kB, these two only) is not in the gate yet; D117 carries it. D117 adds about 1–2 kB there.
- The gate counts JS only: font and CSS growth are invisible. Lighthouse covers `/profile` and settings, not vacancies.
- Inter must be self-hosted with `next/font/local`: no network at build time. Real size is unknown until the file is chosen. `latin` and `cyrillic` are both needed.
- CLS coupling: `row-skeleton.tsx` line heights, `form-skeleton.tsx` button widths measured on the system font, sticky `top-14` (positions) and `top-20` (rail, preview), users estimates 170/65, positions intrinsic size 10rem.

## 10. Test coupling

| Kind                                 | Files (lower bound) |
| ------------------------------------ | ------------------: |
| Geometry (`boundingBox` and similar) |                  52 |
| Computed CSS                         |                  37 |
| Class assertions                     |            about 15 |
| Pinned colours                       |                   6 |

May change with a batch: hex, px and class values. Must not be relaxed: contrast thresholds, touch minimums, CLS limits, focus and keyboard behaviour, virtual window size, safe-area behaviour.

## 11. CI condition at audit time

`main` (run 46430232151) and the docs-only PR #4 (run 46433248644) both fail one E2E, `vacancy-content-edit.spec.ts:288`, after a retry: on mobile in one run, on desktop in the other. In PR #4 the saved document has an **empty first paragraph**: the formatted text was lost after Ctrl+End, then Enter. Likely cause, not proven: the editor's own selection lags the browser selection, so Enter replaces the still-selected text. This can be a real data-loss bug and must be diagnosed before any design batch.
