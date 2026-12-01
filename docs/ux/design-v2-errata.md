# Design v2 errata (M2 spec reconciliation)

Date: 2026-11-30. Scope: docs only. Inputs: `design-system.md` and `designer-brief.md` (owner files, not edited), `design-audit.md` §6–§7, `design-migration-plan.md` §8 (DQ), `app/globals.css`, `docs/PRD.md`.
This file is the **delta**: where it speaks, it wins over v2 text and over `ui-foundation.md`, `design-adoption.md`, `screens.md`. Otherwise v2 stands.

## 1. Precedence

| Topic                                                              | Governs                                                                                                   |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Look: colour, type, radius, elevation, density, layout, components | v2 + this errata                                                                                          |
| Behaviour, data, roles, copy, routes, brand «Hiring» / «H»         | PRD D-numbers (and glossary)                                                                              |
| Technical conflicts inside v2                                      | §2b of this file                                                                                          |
| Not covered here                                                   | `ui-foundation.md` stays in force (safe area, toast rules, `aria-disabled`, worst-case data, lazy chunks) |

No restyle adds a field, endpoint, permission or calculation. Anything unsettled is in §8 «Open».

## 2. Audit §7a and §7b, one line each

D-numbers were checked against `docs/PRD.md` by grep. Findings are in the last column.

### 2a. Owner ruling: current decision prevails

| #   | v2 text (section)                                                              | Replacement rule                                                                                                                          | Authority              | Citation check                                                                                  |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Product name «Recruiting OS» (design-system title, brief title)                | UI name «Hiring», logo letter «H»; «Recruiting OS» is a document name only                                                                | D54                    | **Audit cites D64: wrong.** D54 is the brand decision (PRD §1 line 12). D64 only adopts mockups |
| 2   | «відкрита N дн.» (brief §5 S-04, S-06)                                         | Exact opening date                                                                                                                        | D85                    | OK                                                                                              |
| 3   | Bonus group in vacancy form (brief §5 S-05)                                    | No bonus fields in the form; separate Admin menu; roles = positions                                                                       | D114, D119, D120, D121 | OK                                                                                              |
| 4   | Approval switch «Погодження вакансій» (brief S-14), TL request approval (S-05) | No approval; Team Lead request creates an `OPEN` vacancy                                                                                  | D87, D89               | OK                                                                                              |
| 5   | Phase 2 dashboard tasks and kanban (brief S-03; design-system §8.3)            | «Головна» = KPI row only; candidates = table only, kanban in Phase 3; role landings stay                                                  | D145, D138 (2), D84    | OK                                                                                              |
| 6   | Multi-vertical Head Recruiter, multi-role Admin (brief §2 l.49)                | Admin and Finance single-role; Head Recruiter exactly one vertical (no vertical switcher for him); other roles may keep several verticals | D105, D106, D107, D108 | OK                                                                                              |
| 7   | Recruiter deletes own candidates (brief S-09; `screens.md` D-18)               | Recruiter rejects; delete = Head Recruiter (own vertical) and Admin                                                                       | D65                    | OK. `screens.md:220` still lists «Rec (own)»: BA fix, see §8                                    |
| 8   | Nav without «Довідник посад» (brief S-shell)                                   | Separate nav item for Head Recruiter and Admin                                                                                            | D95                    | OK                                                                                              |
| 9   | Probation field editable by others (brief S-05)                                | Create form: Admin only; Head HR edits on the card; Recruiter/Head Recruiter read-only                                                    | D115                   | OK. Audit wording «Admin only» is shorter than the rule                                         |
| 10  | Head of HR landing (brief S-03 tasks)                                          | HR / Head HR landing and polygraph queue as decided                                                                                       | D88, D91               | OK                                                                                              |
| 11  | Drafts, seniority, employment lists (brief S-05)                               | Drafts only under chip «Чернетки»; seniority and employment are fixed lists                                                               | D110, D111             | OK                                                                                              |
| 12  | Red urgency in every status (design-system §1.3; brief §3.2)                   | Red only in `DRAFT`, `OPEN`, `ON_HOLD`; in `FILLED`/`CANCELLED` the text «Термінова» stays in a neutral badge; red always with the text   | D97, D99               | OK. Audit «open statuses only» means non-closed (three statuses)                                |
| 13  | Full screenshot matrix (design-system §9)                                      | Lean matrix: new screens and distinct states, light default, one dark per new screen                                                      | D125                   | OK                                                                                              |

### 2b. v2 contradicts itself or the platform

| #   | Conflict                                                | Resolution                                                                                                                       | Reason                                                                                       |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Dropdown 30 under dialog 40 (§3 Z-index)                | Header 20, rail tooltip 30, dialog and sheet 40, popover (menu, select, combobox, date picker) 45, toast 50, command 60 (future) | A menu opened inside a dialog must be visible; matches code and `ui-foundation.md` finding 5 |
| 2   | `text-base` 14 against 16 px mobile inputs (§2)         | Do not redefine Tailwind `text-sm` / `text-base`; add new names (§6). Inputs compute to 16 px below `md` and on coarse pointers  | iOS zoom; audit F3 (231 + 30 lines)                                                          |
| 3   | Sidebar `surface-subtle` or `surface`                   | `surface-subtle`                                                                                                                 | v2 token table is explicit                                                                   |
| 4   | `muted` and `skeleton` both «skeleton base»             | `skeleton` only; `muted` = hover / secondary surface                                                                             | One role per token                                                                           |
| 5   | Drawer or bottom nav on mobile (§4, §8.1 vs brief §3.3) | Bottom nav + «Ще» opens the drawer; Finance has none                                                                             | Brief §3.3; shipped behaviour                                                                |
| 6   | 44 px policy against 40 / 36 / 32 controls              | 44 px on `pointer: coarse`; 40 default and 32 compact only on fine pointers (§6)                                                 | WCAG 2.2 target size plus product policy                                                     |
| 7   | «No new dependencies» against vaul, cmdk                | Radix + existing Sheet and Combobox; no new package in this migration; any library needs ADR + owner approval                    | v2 §0, §9; CLAUDE.md §2                                                                      |
| 8   | WCAG 2.1 or 2.2 AA                                      | 2.2 AA                                                                                                                           | Stricter; v2 §9                                                                              |
| 9   | v1 rules that v2 drops                                  | `docs/ux/ui-foundation.md` stays in force                                                                                        | Audit §7b                                                                                    |

## 3. DQ answers (owner accepted all recommendations)

| DQ  | Answer                                                                                | Effect in this file                                                              |
| --- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | `docs/ux/reference/` mockups are an archive; v2 is the target                         | `design-adoption.md` A-xx values that differ from v2 are superseded (note added) |
| 2   | Candidate screens after M6; server work continues                                     | Screen notes (§7) cover implemented screens only                                 |
| 3   | Adjust the 14 weak v2 colours, smallest shade change, hue kept                        | §4 «Weak pair fixes»                                                             |
| 4   | Designer defines dark urgency and missing status colours; owner sees them before code | §4 tables are that proposal                                                      |
| 5   | One density, 44 px on touch; no compact 36 px preference                              | §6 density                                                                       |
| 6   | Keep current motion rules                                                             | §6 motion                                                                        |
| 7   | Theme control in header and Profile                                                   | §7 shell                                                                         |
| 8   | Keep the back link; breadcrumbs with deeper pages                                     | §7 vacancy card                                                                  |
| 9   | No global search, Ctrl+K, saved filters, bell in this migration (Q-42)                | Shell shows none of them                                                         |

## 4. Final tokens

Format: one `light-dark()` value per token in `:root`, mapped in `@theme inline`; the theme class stays server-rendered; no pre-paint script (CSP). Hex is canonical sRGB. Dark chip backgrounds are `color-mix(in srgb, dot 16%, #161B25)` rounded to the hex shown (a hex keeps the script check exact).

### 4.1 Base and interaction

| Token                                                   | Light                      | Dark                  | Note                                      |
| ------------------------------------------------------- | -------------------------- | --------------------- | ----------------------------------------- |
| `background`                                            | `#F6F7FA`                  | `#0E1118`             | v2                                        |
| `surface` (= card, popover)                             | `#FFFFFF`                  | `#161B25`             | v2                                        |
| `surface-subtle` (= sidebar, table head, kanban column) | `#F2F4F8`                  | `#1C2330`             | v2                                        |
| `foreground`                                            | `#172033`                  | `#EDF0F7`             | v2                                        |
| `muted` (hover row, menu highlight)                     | `#EDF0F5`                  | `#232B39`             | v2                                        |
| `muted-foreground`                                      | `#526078`                  | `#AAB4C7`             | v2                                        |
| `border` (decorative)                                   | `#E1E5ED`                  | `#303A4B`             | v2                                        |
| `input` (control boundary)                              | `#78859A`                  | `#738199`             | v2                                        |
| `skeleton`                                              | `#E9EEF4`                  | `#1C2433`             | v2                                        |
| `primary`                                               | `#5145CD`                  | `#A5A0FF`             | v2                                        |
| `primary-hover`                                         | `#4438B5`                  | `#B8B4FF`             | v2                                        |
| `primary-active`                                        | `#382E9C`                  | `#C9C6FF`             | new; old name kept                        |
| `primary-foreground`                                    | `#FFFFFF`                  | `#151329`             | v2; replaces hard-coded white             |
| `ring`                                                  | `#5145CD`                  | `#B5B1FF`             | v2                                        |
| `accent` (selected row, active nav)                     | `#EEEDFC`                  | `#2B2948`             | v2; no longer the menu highlight          |
| `accent-foreground`                                     | `#4338A8`                  | `#C8C5FF`             | v2                                        |
| `secondary` / `secondary-foreground`                    | = `muted` / = `foreground` | same                  | v2 values; old indigo `secondary` retired |
| `tooltip` / `tooltip-foreground`                        | `#172033` / `#FFFFFF`      | `#EDF0F7` / `#172033` | new; dark inverts so it stays visible     |
| `chart-1` indigo                                        | `#5145CD`                  | `#A5A0FF`             | v2                                        |
| `chart-2` cyan                                          | `#007D9E`                  | `#55D2EF`             | v2                                        |
| `chart-3` magenta                                       | `#AD347C`                  | `#F19BCF`             | v2                                        |
| `chart-4` amber                                         | `#A66B00`                  | `#F4C65B`             | v2                                        |
| `chart-5` teal                                          | `#087F68`                  | `#65D9BD`             | v2                                        |

Sidebar tokens: `sidebar` = `surface-subtle`; `sidebar-foreground` = `foreground`; inactive item = `muted-foreground`; hover = `muted`; active = `accent` + `accent-foreground` **plus a 3 px `primary` marker on the leading edge**; `sidebar-border` = `border`.
Selected row = `accent` + 3 px `primary` marker (light `accent` and `muted` are almost equal in luminance, so tint alone cannot separate selected from hover). Menu highlight = `muted`; a selected menu item = `accent` + check icon.

### 4.2 Semantic status (solid, text, background)

| Token                       | Light     | Dark      | Use                                                                 |
| --------------------------- | --------- | --------- | ------------------------------------------------------------------- |
| `success`                   | `#159B44` | `#4ADE80` | icon, dot, progress fill                                            |
| `success-text`              | `#166534` | `#86EFAC` | v2                                                                  |
| `success-bg`                | `#E9F7EE` | `#18382A` | v2                                                                  |
| `warning`                   | `#CB6B05` | `#FBBF24` | icon, dot                                                           |
| `warning-text`              | `#92400E` | `#FCD34D` | v2                                                                  |
| `warning-bg`                | `#FFF3D9` | `#392C17` | v2                                                                  |
| `info`                      | `#2563EB` | `#60A5FA` | icon, dot                                                           |
| `info-text`                 | `#1D4ED8` | `#93C5FD` | new (v2 has none)                                                   |
| `info-bg`                   | `#EEF2FF` | `#1E2240` | v2                                                                  |
| `error`                     | `#DC2626` | `#F87171` | icon, dot (not a button fill)                                       |
| `destructive` (button fill) | `#B91C1C` | `#E02A2A` | dark changed: v2 `#B91C1C` is 2.14–2.92 on dark surfaces (audit §6) |
| `destructive-hover`         | `#991B1B` | `#D82727` | new                                                                 |
| `destructive-foreground`    | `#FFFFFF` | `#FFFFFF` | v2                                                                  |
| `destructive-text`          | `#B91C1C` | `#FCA5A5` | v2                                                                  |
| `destructive-bg`            | `#FEECEC` | `#42252C` | v2                                                                  |
| `destructive-subtle-hover`  | `#FBDCDC` | `#47292F` | new; hover of red-tinted surfaces                                   |

### 4.3 Urgency (D97, D99)

| Token                                | Light                      | Dark      | Use                                                       |
| ------------------------------------ | -------------------------- | --------- | --------------------------------------------------------- |
| `urgent-text` = `destructive-text`   | `#B91C1C`                  | `#FCA5A5` | «Термінова» text, flame icon                              |
| `urgent-badge-bg` = `destructive-bg` | `#FEECEC`                  | `#42252C` | badge                                                     |
| `urgent-bg`                          | `#FEF2F2`                  | `#3A2129` | row, card, preview header tint (non-closed statuses only) |
| `urgent-marker`                      | `#B91C1C`                  | `#F87171` | 3 px leading bar on the row                               |
| row hover                            | `destructive-subtle-hover` | same      |                                                           |

Dark row is 1.18 against `surface` (hover is 1.21): the bar and the badge text carry the signal, as D97 requires text with colour. Selected + urgent: urgent tint and bar stay; add a 2 px inset `primary` outline. `FILLED` / `CANCELLED`: no tint, no bar, badge text in `muted-foreground` on `muted`.

### 4.4 Vacancy statuses

| Status                  | Palette                                              | Dashed                          |
| ----------------------- | ---------------------------------------------------- | ------------------------------- |
| Чернетка (`DRAFT`)      | = `stage-new`                                        | dashed border in the dot colour |
| Відкрита (`OPEN`)       | = `stage-passed`                                     | no                              |
| Призупинена (`ON_HOLD`) | = `stage-polygraph`                                  | no                              |
| Заповнена (`FILLED`)    | bg `accent`, text `accent-foreground`, dot `primary` | no                              |
| Скасована (`CANCELLED`) | = `stage-withdrawn`                                  | no                              |

### 4.5 Pipeline stages (names as in `globals.css`; accent = dot)

| Stage (css name)         | Light bg  | Light text | Light dot | Dark bg   | Dark text | Dark dot  |
| ------------------------ | --------- | ---------- | --------- | --------- | --------- | --------- |
| `new`                    | `#F1F5F9` | `#334155`  | `#64748B` | `#242B37` | `#CBD5E1` | `#6E7F96` |
| `in-work`                | `#E0F2FE` | `#075985`  | `#0284C7` | `#132C3F` | `#7DD3FC` | `#0284C7` |
| `submitted` (У тімліда)  | `#EDE9FE` | `#5B21B6`  | `#7C3AED` | `#292546` | `#C4B5FD` | `#8B5CF6` |
| `interview`              | `#DBEAFE` | `#1E40AF`  | `#2563EB` | `#1B2946` | `#93C5FD` | `#3374F2` |
| `polygraph`              | `#FEF3C7` | `#92400E`  | `#CB6B05` | `#352A20` | `#FCD34D` | `#D97706` |
| `offer`                  | `#FCE7F3` | `#9D174D`  | `#DB2777` | `#361F33` | `#F9A8D4` | `#E1337F` |
| `probation`              | `#CCFBF1` | `#115E59`  | `#0D9488` | `#152E35` | `#5EEAD4` | `#0D9488` |
| `passed` (Найнято)       | `#DCFCE7` | `#166534`  | `#159B44` | `#16312B` | `#86EFAC` | `#16A34A` |
| `rejected`               | `#FEE2E2` | `#991B1B`  | `#DC2626` | `#371F27` | `#FCA5A5` | `#E63232` |
| `withdrawn`              | `#F4F4F5` | `#3F3F46`  | `#71717A` | `#262B35` | `#D4D4D8` | `#7C7C86` |
| `failed` (Не пройшов ВТ) | `#FFE4E6` | `#9F1239`  | `#E11D48` | `#371D2C` | `#FDA4AF` | `#E5294F` |

Icons per stage stay as v2 §1.2. A dot is never the only cue (text + icon). Bonus statuses: build with the bonus feature; palette rule is v2 §1.3. Bot badge «З бота»: outline in `info`, text `info-text`, icon `bot`.

### 4.6 Aliases (old name kept → target)

| Old token                                                               | Target                                                                                                        | Rule                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `brand`, `brand-fill`, `link`                                           | `primary`                                                                                                     | retire one at a time                   |
| `primary-subtle`                                                        | `accent`                                                                                                      |                                        |
| `muted-foreground-strong`                                               | `muted-foreground`                                                                                            | passes 4.5 on every surface (§5)       |
| `surface-muted`                                                         | by role: hover and tint → `muted`; table head, sidebar, column → `surface-subtle`; loading block → `skeleton` | triage per use (audit §3)              |
| `success-subtle`, `warning-subtle`, `info-subtle`, `destructive-subtle` | `success-bg`, `warning-bg`, `info-bg`, `destructive-bg`                                                       |                                        |
| `error-text`                                                            | `destructive-text`                                                                                            |                                        |
| `now-line`                                                              | `error`                                                                                                       |                                        |
| `cyan`, `magenta`, `yellow`                                             | `chart-2`, `chart-3`, `chart-4`                                                                               | delete once `chart-*` exist            |
| `accent` consumers for menu highlight (5 files)                         | `muted`                                                                                                       | meaning of `accent` changes (audit F7) |
| `secondary-foreground` (was link)                                       | `foreground`                                                                                                  |                                        |
| white literals (`button.tsx`, `confirm-dialog.tsx`, `brand.tsx`)        | `primary-foreground` / `destructive-foreground`                                                               |                                        |
| `lib/theme.ts` browser colours                                          | light `#FFFFFF`, dark `#161B25`                                                                               | follows header surface                 |

### 4.7 Weak pair fixes (DQ-3, DQ-4)

| Audit §6 pair                       | v2 value and ratio                                                                               | Fix                                                   | New ratio L / D |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | --------------- |
| «Термінова» text on dark surface    | `#B91C1C`, 2.67                                                                                  | dark text `#FCA5A5` (v2's own dark error text)        | 9.09            |
| Destructive button shape, dark      | `#B91C1C`, 2.14–2.92                                                                             | dark fill `#E02A2A`, white text kept                  | 3.07–4.08       |
| Active nav tint on sidebar          | 1.05 / 1.14                                                                                      | keep tint, add 3 px `primary` marker                  | 6.18 / 6.81     |
| Team Lead dot, dark                 | `#7C3AED`, 2.68 / 2.77                                                                           | `#8B5CF6`                                             | 3.43 / 3.36     |
| Interview dot, dark                 | `#2563EB`, 2.87                                                                                  | `#3374F2`                                             | 3.39 / 3.34     |
| Polygraph dot, light                | `#D97706`, 2.86 / 2.89                                                                           | `#CB6B05`                                             | 3.34 / 3.25     |
| Hired dot, light                    | `#16A34A`, 2.99                                                                                  | `#159B44`                                             | 3.29 / 3.17     |
| Added for margin (hand computation) | offer `#DB2777`, rejected `#DC2626`, failed `#E11D48`, new `#64748B`, withdrawn `#71717A` (dark) | `#E1337F`, `#E63232`, `#E5294F`, `#6E7F96`, `#7C7C86` | all ≥ 3.2       |

## 5. Contrast

**To be machine-verified by the orchestrator** (computed by hand with the WCAG 2.x formula, 3 decimals of luminance; ratios are rounded to 2 decimals, margins under 0.15 are marked «tight»). Thresholds: 4.5 text, 3 UI shapes, dots, focus. Each pair is checked in both themes. Dots and solids sit on `background`, `surface`, `surface-subtle`, `muted` (worst case) and inside their own chip; never directly on `accent` or a tinted row (the chip carries its own background).

### 5.1 Text

| Pair (text on surface)                                                            | Min | Light                         | Dark                          |
| --------------------------------------------------------------------------------- | --- | ----------------------------- | ----------------------------- |
| `foreground` on `background` / `surface` / `surface-subtle`                       | 4.5 | 15.19 / 16.26 / 14.77         | 16.55 / 15.12 / 13.82         |
| `foreground` on `muted` (hover) / `accent` (selected)                             | 4.5 | 14.24 / 14.06                 | 12.47 / 12.16                 |
| `foreground` on `urgent-bg` / `destructive-subtle-hover`                          | 4.5 | 14.87 / 12.68                 | 12.87 / 11.32                 |
| `foreground` on `success-bg` / `warning-bg` / `info-bg` / `destructive-bg`        | 4.5 | 14.73 / 14.77 / 14.55 / 14.27 | 11.24 / 11.88 / 13.53 / 12.00 |
| `muted-foreground` on `background` / `surface` / `surface-subtle`                 | 4.5 | 5.94 / 6.36 / 5.77            | 9.05 / 8.27 / 7.56            |
| `muted-foreground` on `muted` / `accent`                                          | 4.5 | 5.56 / 5.50                   | 6.82 / 6.65                   |
| `muted-foreground` on `urgent-bg` / `destructive-subtle-hover`                    | 4.5 | 5.81 / 4.96 (tight)           | 7.04 / 6.19                   |
| `primary` (link) on `surface` / `background` / `surface-subtle`                   | 4.5 | 6.80 / 6.36 / 6.18            | 7.45 / 8.16 / 6.81            |
| `primary` on `muted` / `accent`                                                   | 4.5 | 5.96 / 5.88                   | 6.15 / 5.99                   |
| `primary-foreground` on `primary` / `-hover` / `-active`                          | 4.5 | 6.80 / 8.47 / 10.29           | 7.84 / 9.52 / 11.24           |
| `accent-foreground` on `accent` / `surface`                                       | 4.5 | 7.66 / 8.86                   | 8.52 / 10.59                  |
| `destructive-foreground` on `destructive` / `-hover`                              | 4.5 | 6.47 / 8.31                   | 4.63 (tight) / 4.95           |
| `destructive-text` on `surface` / `background` / `muted`                          | 4.5 | 6.47 / 6.04 / 5.66            | 9.09 / 9.95 / 7.50            |
| `destructive-text` on `destructive-bg` / `destructive-subtle-hover` / `urgent-bg` | 4.5 | 5.68 / 5.05 / 5.91            | 7.22 / 6.80 / 7.74            |
| `success-text` on `surface` / `success-bg`                                        | 4.5 | 7.12 / 6.45                   | 12.28 / 9.13                  |
| `warning-text` on `surface` / `warning-bg`                                        | 4.5 | 7.09 / 6.44                   | 11.96 / 9.40                  |
| `info-text` on `surface` / `info-bg`                                              | 4.5 | 6.70 / 5.99                   | 9.57 / 8.57                   |
| `tooltip-foreground` on `tooltip`                                                 | 4.5 | 16.26                         | 14.26                         |

Popover, dialog, card, toast = `surface`; sidebar = `surface-subtle`; both are covered by the rows above.

### 5.2 Stage and status chips (text on chip bg; dot on chip bg; dot on `muted`)

| Stage     | Text / bg, L | Text / bg, D | Dot / chip, L | Dot / chip, D | Dot / `muted`, L | Dot / `muted`, D |
| --------- | ------------ | ------------ | ------------- | ------------- | ---------------- | ---------------- |
| new       | 9.44         | 9.58         | 4.34          | 3.48          | 4.16             | 3.48             |
| in-work   | 6.59         | 8.62         | 3.57          | 3.51          | 3.58             | 3.48             |
| submitted | 7.56         | 7.86         | 4.80          | 3.43          | 4.99             | 3.36             |
| interview | 7.15         | 8.02         | 4.23          | 3.39          | 4.52             | 3.34             |
| polygraph | 6.37         | 9.67         | 3.34          | 4.38          | 3.25             | 4.47             |
| offer     | 6.70         | 8.26         | 3.91          | 3.56          | 4.02             | 3.38             |
| probation | 6.73         | 9.62         | 3.32          | 3.80          | 3.28             | 3.80             |
| passed    | 6.49         | 9.91         | 3.29          | 4.22          | 3.17             | 4.32             |
| rejected  | 6.80         | 7.97         | 3.95          | 3.51          | 4.22             | 3.30             |
| withdrawn | 9.50         | 9.60         | 4.40          | 3.44          | 4.23             | 3.45             |
| failed    | 6.67         | 8.08         | 3.91          | 3.46          | 4.11             | 3.23             |

Vacancy statuses reuse these rows; `FILLED` uses `accent-foreground` on `accent` (7.66 / 8.52) and `primary` on `accent` (5.88 / 5.99).

### 5.3 UI shapes, focus, solids, charts (min 3)

| Pair                                                 | Light (`background` / `surface` / `surface-subtle` / `muted`) | Dark (same order)                  |
| ---------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------- |
| `input` boundary                                     | 3.49 / 3.73 / 3.39 / 3.27                                     | 4.79 / 4.38 / 4.00 / 3.61          |
| `ring` focus                                         | 6.36 / 6.80 / 6.18 / 5.96                                     | 9.62 / 8.79 / 8.03 / 7.25          |
| `destructive` fill                                   | 6.04 / 6.47 / 5.88 / 5.66                                     | 4.08 / 3.72 / 3.40 / 3.07 (tight)  |
| `destructive-hover` fill (not used on `muted`)       | 7.76 / 8.31 / 7.55 / n/a                                      | 3.81 / 3.48 / 3.18 (tight) / n/a   |
| `success`                                            | 3.38 / 3.62 / 3.28 / 3.17                                     | 10.84 / 9.90 / 9.05 / 8.17         |
| `warning`                                            | 3.47 / 3.72 / 3.38 / 3.25                                     | 11.31 / 10.33 / 9.44 / 8.52        |
| `info`                                               | 4.82 / 5.16 / 4.69 / 4.52                                     | 7.43 / 6.79 / 6.20 / 5.60          |
| `error`                                              | 4.51 / 4.83 / 4.38 / 4.22                                     | 6.83 / 6.24 / 5.70 / 5.14          |
| `urgent-marker` on `urgent-bg` / `surface`           | 5.91 / 6.47                                                   | 5.31 / 6.24                        |
| `primary` outline on `urgent-bg` (selected + urgent) | 6.22                                                          | 6.34                               |
| `chart-1..5` on `surface`                            | 6.80 / 4.74 / 5.89 / 4.44 / 4.94                              | 7.45 / 9.74 / 8.49 / 10.74 / 10.03 |
| `chart-1..5` on `surface-subtle`                     | 6.18 / 4.31 / 5.35 / 4.03 / 4.49                              | 6.81 / 8.90 / 7.76 / 9.82 / 9.17   |

Decorative, no threshold: `border` (1.2), `skeleton` (1.1–1.2), hover and selected tints, disabled controls (WCAG-exempt). Selected and hover rows are told apart by the marker, not by tint.

### 5.4 Machine-check data

Evaluate every pair in both themes (index 0 light, 1 dark). Ratio = (L1 + 0.05) / (L2 + 0.05), L from sRGB linearisation.

```json
{
  "tokens": {
    "background": ["#F6F7FA", "#0E1118"],
    "surface": ["#FFFFFF", "#161B25"],
    "surface-subtle": ["#F2F4F8", "#1C2330"],
    "foreground": ["#172033", "#EDF0F7"],
    "muted": ["#EDF0F5", "#232B39"],
    "muted-foreground": ["#526078", "#AAB4C7"],
    "border": ["#E1E5ED", "#303A4B"],
    "input": ["#78859A", "#738199"],
    "skeleton": ["#E9EEF4", "#1C2433"],
    "primary": ["#5145CD", "#A5A0FF"],
    "primary-hover": ["#4438B5", "#B8B4FF"],
    "primary-active": ["#382E9C", "#C9C6FF"],
    "primary-foreground": ["#FFFFFF", "#151329"],
    "ring": ["#5145CD", "#B5B1FF"],
    "accent": ["#EEEDFC", "#2B2948"],
    "accent-foreground": ["#4338A8", "#C8C5FF"],
    "destructive": ["#B91C1C", "#E02A2A"],
    "destructive-hover": ["#991B1B", "#D82727"],
    "destructive-foreground": ["#FFFFFF", "#FFFFFF"],
    "destructive-text": ["#B91C1C", "#FCA5A5"],
    "destructive-bg": ["#FEECEC", "#42252C"],
    "destructive-subtle-hover": ["#FBDCDC", "#47292F"],
    "urgent-bg": ["#FEF2F2", "#3A2129"],
    "urgent-marker": ["#B91C1C", "#F87171"],
    "success": ["#159B44", "#4ADE80"],
    "success-text": ["#166534", "#86EFAC"],
    "success-bg": ["#E9F7EE", "#18382A"],
    "warning": ["#CB6B05", "#FBBF24"],
    "warning-text": ["#92400E", "#FCD34D"],
    "warning-bg": ["#FFF3D9", "#392C17"],
    "info": ["#2563EB", "#60A5FA"],
    "info-text": ["#1D4ED8", "#93C5FD"],
    "info-bg": ["#EEF2FF", "#1E2240"],
    "error": ["#DC2626", "#F87171"],
    "tooltip": ["#172033", "#EDF0F7"],
    "tooltip-foreground": ["#FFFFFF", "#172033"],
    "chart-1": ["#5145CD", "#A5A0FF"],
    "chart-2": ["#007D9E", "#55D2EF"],
    "chart-3": ["#AD347C", "#F19BCF"],
    "chart-4": ["#A66B00", "#F4C65B"],
    "chart-5": ["#087F68", "#65D9BD"],
    "stage-new": ["#64748B", "#6E7F96"],
    "stage-new-bg": ["#F1F5F9", "#242B37"],
    "stage-new-fg": ["#334155", "#CBD5E1"],
    "stage-in-work": ["#0284C7", "#0284C7"],
    "stage-in-work-bg": ["#E0F2FE", "#132C3F"],
    "stage-in-work-fg": ["#075985", "#7DD3FC"],
    "stage-submitted": ["#7C3AED", "#8B5CF6"],
    "stage-submitted-bg": ["#EDE9FE", "#292546"],
    "stage-submitted-fg": ["#5B21B6", "#C4B5FD"],
    "stage-interview": ["#2563EB", "#3374F2"],
    "stage-interview-bg": ["#DBEAFE", "#1B2946"],
    "stage-interview-fg": ["#1E40AF", "#93C5FD"],
    "stage-polygraph": ["#CB6B05", "#D97706"],
    "stage-polygraph-bg": ["#FEF3C7", "#352A20"],
    "stage-polygraph-fg": ["#92400E", "#FCD34D"],
    "stage-offer": ["#DB2777", "#E1337F"],
    "stage-offer-bg": ["#FCE7F3", "#361F33"],
    "stage-offer-fg": ["#9D174D", "#F9A8D4"],
    "stage-probation": ["#0D9488", "#0D9488"],
    "stage-probation-bg": ["#CCFBF1", "#152E35"],
    "stage-probation-fg": ["#115E59", "#5EEAD4"],
    "stage-passed": ["#159B44", "#16A34A"],
    "stage-passed-bg": ["#DCFCE7", "#16312B"],
    "stage-passed-fg": ["#166534", "#86EFAC"],
    "stage-rejected": ["#DC2626", "#E63232"],
    "stage-rejected-bg": ["#FEE2E2", "#371F27"],
    "stage-rejected-fg": ["#991B1B", "#FCA5A5"],
    "stage-withdrawn": ["#71717A", "#7C7C86"],
    "stage-withdrawn-bg": ["#F4F4F5", "#262B35"],
    "stage-withdrawn-fg": ["#3F3F46", "#D4D4D8"],
    "stage-failed": ["#E11D48", "#E5294F"],
    "stage-failed-bg": ["#FFE4E6", "#371D2C"],
    "stage-failed-fg": ["#9F1239", "#FDA4AF"]
  },
  "pairs": [
    ["foreground", "background", 4.5],
    ["foreground", "surface", 4.5],
    ["foreground", "surface-subtle", 4.5],
    ["foreground", "muted", 4.5],
    ["foreground", "accent", 4.5],
    ["foreground", "urgent-bg", 4.5],
    ["foreground", "destructive-subtle-hover", 4.5],
    ["foreground", "success-bg", 4.5],
    ["foreground", "warning-bg", 4.5],
    ["foreground", "info-bg", 4.5],
    ["foreground", "destructive-bg", 4.5],
    ["muted-foreground", "background", 4.5],
    ["muted-foreground", "surface", 4.5],
    ["muted-foreground", "surface-subtle", 4.5],
    ["muted-foreground", "muted", 4.5],
    ["muted-foreground", "accent", 4.5],
    ["muted-foreground", "urgent-bg", 4.5],
    ["muted-foreground", "destructive-subtle-hover", 4.5],
    ["primary", "surface", 4.5],
    ["primary", "background", 4.5],
    ["primary", "surface-subtle", 4.5],
    ["primary", "muted", 4.5],
    ["primary", "accent", 4.5],
    ["primary-foreground", "primary", 4.5],
    ["primary-foreground", "primary-hover", 4.5],
    ["primary-foreground", "primary-active", 4.5],
    ["accent-foreground", "accent", 4.5],
    ["accent-foreground", "surface", 4.5],
    ["destructive-foreground", "destructive", 4.5],
    ["destructive-foreground", "destructive-hover", 4.5],
    ["destructive-text", "surface", 4.5],
    ["destructive-text", "background", 4.5],
    ["destructive-text", "muted", 4.5],
    ["destructive-text", "destructive-bg", 4.5],
    ["destructive-text", "destructive-subtle-hover", 4.5],
    ["destructive-text", "urgent-bg", 4.5],
    ["success-text", "surface", 4.5],
    ["success-text", "success-bg", 4.5],
    ["warning-text", "surface", 4.5],
    ["warning-text", "warning-bg", 4.5],
    ["info-text", "surface", 4.5],
    ["info-text", "info-bg", 4.5],
    ["tooltip-foreground", "tooltip", 4.5],
    ["stage-new-fg", "stage-new-bg", 4.5],
    ["stage-in-work-fg", "stage-in-work-bg", 4.5],
    ["stage-submitted-fg", "stage-submitted-bg", 4.5],
    ["stage-interview-fg", "stage-interview-bg", 4.5],
    ["stage-polygraph-fg", "stage-polygraph-bg", 4.5],
    ["stage-offer-fg", "stage-offer-bg", 4.5],
    ["stage-probation-fg", "stage-probation-bg", 4.5],
    ["stage-passed-fg", "stage-passed-bg", 4.5],
    ["stage-rejected-fg", "stage-rejected-bg", 4.5],
    ["stage-withdrawn-fg", "stage-withdrawn-bg", 4.5],
    ["stage-failed-fg", "stage-failed-bg", 4.5],
    ["stage-new", "stage-new-bg", 3],
    ["stage-in-work", "stage-in-work-bg", 3],
    ["stage-submitted", "stage-submitted-bg", 3],
    ["stage-interview", "stage-interview-bg", 3],
    ["stage-polygraph", "stage-polygraph-bg", 3],
    ["stage-offer", "stage-offer-bg", 3],
    ["stage-probation", "stage-probation-bg", 3],
    ["stage-passed", "stage-passed-bg", 3],
    ["stage-rejected", "stage-rejected-bg", 3],
    ["stage-withdrawn", "stage-withdrawn-bg", 3],
    ["stage-failed", "stage-failed-bg", 3],
    ["stage-new", "muted", 3],
    ["stage-in-work", "muted", 3],
    ["stage-submitted", "muted", 3],
    ["stage-interview", "muted", 3],
    ["stage-polygraph", "muted", 3],
    ["stage-offer", "muted", 3],
    ["stage-probation", "muted", 3],
    ["stage-passed", "muted", 3],
    ["stage-rejected", "muted", 3],
    ["stage-withdrawn", "muted", 3],
    ["stage-failed", "muted", 3],
    ["input", "background", 3],
    ["input", "surface", 3],
    ["input", "surface-subtle", 3],
    ["input", "muted", 3],
    ["ring", "background", 3],
    ["ring", "surface", 3],
    ["ring", "surface-subtle", 3],
    ["ring", "muted", 3],
    ["destructive", "background", 3],
    ["destructive", "surface", 3],
    ["destructive", "surface-subtle", 3],
    ["destructive", "muted", 3],
    ["destructive-hover", "background", 3],
    ["destructive-hover", "surface", 3],
    ["destructive-hover", "surface-subtle", 3],
    ["success", "background", 3],
    ["success", "surface", 3],
    ["success", "surface-subtle", 3],
    ["success", "muted", 3],
    ["warning", "background", 3],
    ["warning", "surface", 3],
    ["warning", "surface-subtle", 3],
    ["warning", "muted", 3],
    ["info", "background", 3],
    ["info", "surface", 3],
    ["info", "surface-subtle", 3],
    ["info", "muted", 3],
    ["error", "background", 3],
    ["error", "surface", 3],
    ["error", "surface-subtle", 3],
    ["error", "muted", 3],
    ["urgent-marker", "urgent-bg", 3],
    ["urgent-marker", "surface", 3],
    ["primary", "urgent-bg", 3],
    ["chart-1", "surface", 3],
    ["chart-2", "surface", 3],
    ["chart-3", "surface", 3],
    ["chart-4", "surface", 3],
    ["chart-5", "surface", 3],
    ["chart-1", "surface-subtle", 3],
    ["chart-2", "surface-subtle", 3],
    ["chart-3", "surface-subtle", 3],
    ["chart-4", "surface-subtle", 3],
    ["chart-5", "surface-subtle", 3]
  ]
}
```

## 6. Type, radius, shadow, layers, motion, density

### 6.1 Type

Inter variable, self-hosted with `next/font/local`, subsets `latin` and `cyrillic`, `display: swap`, licence committed (M4). `font-variant-numeric: tabular-nums` in tables, money, dates, KPIs. Weights 400 / 500 / 600; 650 only if the chosen file is variable, else 600.
Tailwind defaults stay: `text-xs` 12/16, `text-sm` 14/20, `text-base` 16/24. v2 names map onto them.

| v2 name          | Final class                      | Size / line                 | Weight                    | Tracking | Use                                |
| ---------------- | -------------------------------- | --------------------------- | ------------------------- | -------- | ---------------------------------- |
| `text-xs`        | `text-xs`                        | 12 / 16                     | 500                       | 0        | chips, captions, timestamps        |
| `text-sm` (13)   | `text-dense` (new)               | 13 / 18                     | 400                       | 0        | metadata in rows, kanban secondary |
| `text-base` (14) | `text-sm` (existing)             | 14 / 20                     | 400; 500 controls and nav | 0        | body, table identity (600)         |
| `text-md` (16)   | `text-base` (existing)           | 16 / 24                     | 400                       | 0        | inputs on touch / below `md`       |
| `text-lg`        | `text-section` (new)             | 18 / 26                     | 600                       | -0.015em | section titles                     |
| `text-xl`        | `text-heading-lg` (value change) | 20 / 28                     | 600                       | -0.015em | card and vacancy titles            |
| `text-2xl`       | `text-display-xl` (value change) | 28 / 36; 24 / 32 below `md` | 650 or 600                | -0.025em | page title                         |
| `text-3xl`       | `text-kpi` (new)                 | 34 / 40                     | 650 or 600                | -0.025em | KPI numbers (not yet built)        |

`display-2xl` and `display-3xl` stay until their consumers are counted; delete when zero. Ukrainian containers are sized for words 25–35 % longer: `whitespace-nowrap` + ellipsis + `title` for chips, tabs, nav; `overflow-wrap: anywhere` for emails and URLs; titles clamp at 3 lines with the full text in `title`.

**M4 as built.** Inter is two faces (`latin`, `cyrillic`) with their own `unicode-range` in `app/fonts/inter.ts`; the size-adjusted Arial fallback rides on the Cyrillic face and comes after both. Weight 650 is used (variable file). `text-display-xl` is 24/32 below `md` and 28/36 from `md` through one `:root` override. `tabular-nums` is set on `table` and `time`. `text-xs` keeps weight 400: 500 is applied per component (chips, M5a), because a global 500 would also change hints and captions. Fields compute to 16 px below `md` and on coarse pointers in `Input`, `Textarea` and `select-shared`; the other field-like classes (`filter-select`, `select-content`, `combobox-popup`, settings and MFA inputs) still use `md:text-sm` and move in M5a. Form skeleton footer buttons carry the real label as invisible text, so their width follows any font.

### 6.2 Radius, shadow

| Token             | Value  | Use                               |
| ----------------- | ------ | --------------------------------- |
| `radius-sm`       | 6      | badge, chip, filter chip          |
| `radius-md`       | 8      | button, input, select, menu item  |
| `radius-lg`       | 12     | card, popover, inspector          |
| `radius-xl`       | 16     | dialog, sheet top corners         |
| `radius-full`     | 9999   | avatar, dot, switch only          |
| `radius-2xl` (24) | unused | remove after dialogs move to `xl` |

Shadow: none on Card and Button. Popover and dropdown `0 4px 12px 0` light `rgb(15 23 42 / .08)`; dialog and sheet `0 12px 32px 0` light `rgb(15 23 42 / .16)`. Dark: border plus surface step; overlay shadow stays `rgb(0 0 0 / .4)` and `.5`.

### 6.3 Layers, layout, breakpoints

| Item           | Value                                                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layers         | sticky 10 · header 20 · rail tooltip 30 · dialog and sheet 40 · popover 45 · toast 50 · command 60 (future, lazy)                                                 |
| Shell          | sidebar 248 / collapsed 64; header 56 (desktop and mobile); bottom nav 64 + safe area; page padding 24 desktop / 16 mobile; section gap 24–32; card padding 16–20 |
| Sticky offsets | below header: 56 + 16 = `top-[72px]` for rails and inspectors; positions sticky bar `top-14`                                                                      |
| Breakpoints    | sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1440 (was 1536; M7 re-tests the vacancy column set)                                                                     |
| Inspector      | 440 px (v2 440–520) from `2xl`; below `2xl` it opens as a right Sheet, not a split                                                                                |

### 6.4 Motion (DQ-6: keep current)

Press 120 · tooltip 125 · popover 160 in / 120 out · dialog 200 / 150 · drawer 240 / 180; `--ease-out`, `--ease-drawer` unchanged. Reduced motion keeps a 120 ms opacity fade and drops scale and travel. v2 «zero under reduced motion» and 120/160/220 are not adopted.

### 6.5 Density and touch

| Item                           | Fine pointer               | `pointer: coarse`           |
| ------------------------------ | -------------------------- | --------------------------- |
| Button default / compact       | 40 / 32                    | 44 (compact does not exist) |
| Input, select, combobox        | 40                         | 44                          |
| Icon button, row menu `⋯`      | 32                         | 44                          |
| Select and menu option         | 36                         | 44                          |
| Filter chip, tab, nav item     | 32–40                      | 44                          |
| Table row                      | min 44 (one density, DQ-5) | min 44                      |
| Checkbox / radio glyph         | 20                         | label row 44                |
| Sticky mobile action bar       | n/a                        | bar 56, button 48           |
| Badge / chip (not interactive) | 22–24                      | 22–24                       |

**16 px input rule:** `input`, `textarea`, `select`, combobox input compute to `text-base` (16) below `md` **and** on coarse pointers (iPad); from `md` on fine pointers 14. **44 px rule:** applies by `pointer: coarse` (Tailwind `pointer-coarse:`), not by width. Inline text links in a sentence are exempt; every other control, including the 40 px mobile header theme / profile control and the 404 action, is 44.

## 7. Screen notes (implemented screens)

Layout only: no copy change, no new field, endpoint or permission. Hidden-data conditions (`showTeamLead`, drafts for the author, scope) are unchanged.

| Screen                                        | Rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell                                         | Sidebar 248 / 64 on `surface-subtle`, active item tint + 3 px marker; header 56 holds the vertical selector (unchanged conditions), theme control and profile menu; theme control also stays in Profile (DQ-7); no search, bell, breadcrumb (DQ-8, DQ-9). Empty sidebar space stays (no invented items). Tablet 768–1023: the current menu drawer stays. Mobile: bottom nav 64 + «Ще» drawer; Finance has none. Sticky offsets move with the 56 header in the same batch                                                                                                              |
| Vacancies list + inspector (F11)              | One toolbar block: title row (title + primary action), then one filter row (search, status chips, selects, reset); wraps to two rows only below `lg`. Table head `surface-subtle`, sticky. Row min 44; title is the strongest text (14/20, 600, 3-line clamp with `title`); metadata `text-dense` muted; status as chip; urgency per §4.3. With the inspector open at `2xl` the list is 688 px: columns drop by container width in the order vertical → team lead → recruiters, keeping title, status, opening date, row menu. Inspector 440, sticky, own scroll, title 20/28 clamp 3 |
| Vacancy card (F12)                            | Back link kept above the header. Header: title 28/36, then status, urgency and source chips, then actions (primary on the right, one primary only). From `xl`: main column max 760 plus a 360 px sticky rail (`top-[72px]`); below `xl` one column, rail content after the main column. The 12 condition rows become a two-column definition list at `xl`, grouped by visual weight (label 12/16 muted, value 14/20; first group values 600). Max content width 1120, centred                                                                                                         |
| Positions                                     | Rows: name left, state chip, actions right; rename and deactivate buttons 44 on coarse (fixes axe `target-size`, F10); the 20 px checkbox keeps its 44 px label row; sticky bar `top-14`                                                                                                                                                                                                                                                                                                                                                                                              |
| Settings: verticals, users, priorities, audit | Below `xl` verticals become stacked rows (name, then actions wrapped under it); no horizontal overflow at 768 and 1024, «Перейменувати» never clipped (F9). Users: virtual list, `estimateSize` follows the new row height; mobile actions 44. Priorities and audit: table style layer, same head and row rules; long ids `overflow-wrap: anywhere`                                                                                                                                                                                                                                   |
| Forms (create, edit, request, invite)         | Single column up to `lg`; from `xl` section rail left (240) + sections right (max 720). Section title 18/26; fields 40 / 44; sticky footer with 56 bar on mobile; labels always visible; errors linked; dirty guard and counters unchanged                                                                                                                                                                                                                                                                                                                                            |
| Content editor                                | Surface `surface` with `input` border, toolbar on `surface-subtle`, buttons 32 / 44 coarse; same skeleton height as the loaded editor                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Profile, auth, 404                            | Profile cards max 720, left-aligned, theme control with Світла / Темна / Системна; the empty right side at 1440 stays empty. Auth: centred card 400, buttons 44. 404 and empty or error states: centred block, action 44                                                                                                                                                                                                                                                                                                                                                              |

### 7.1 Wireframe: vacancies list with inspector, 1440 × 900 (`2xl`)

```
|<------------------------------------------ 1440 ------------------------------------------>|
+-----------+-----------------------------------------------------------------------------------+
| 248       | HEADER 56   [vertical v]                                      [theme] [avatar v]   |
| [H] Hiring+-------------------------------------------+---------------------------------------+
| |Вакансії | pad 24                                      |                                       |
|  Налашт.  | Вакансії (28/36)            [Primary action]| INSPECTOR 440, sticky top 72          |
|           | [search........] (chips: status... scroll) | [x]  Title 20/28, clamp 3 lines       |
|           | [select][select][select]      [reset]       | [status] [urgency] [source]           |
|           +---------------------------------------------| ------------------------------------- |
|           | Title (flex, min 320)  Status     Opened  ⋯ | [actions: one primary]                |
|           | ------------------------------------------- | Detail list (same fields as today,    |
|           |▌Row 44+  title 14/20 600 [chip]  date    ⋯ | every dropped column is shown here)   |
|           |  meta 13/18 muted                           |  vertical / team lead / recruiters    |
|           |   Row (selected: accent + 3px marker)       |  opening date / conditions            |
|           |   Row (urgent: tint + red bar + badge)      |                                       |
|           |   Row (hover: muted)                        | own scroll                            |
|           | [pager]                                     |                                       |
+-----------+---------------------------------------------+---------------------------------------+
 sidebar 248 | list 688 (1440-248-24-24-440-16) | gap 16 | inspector 440
```

### 7.2 Wireframe: vacancy card, 1440 × 900

```
+-----------+-----------------------------------------------------------------------------------+
| 248       | HEADER 56                                                      [theme] [avatar v]  |
| sidebar   +-----------------------------------------------------------------------------------+
|           | pad 24   < back link                                                               |
|           |   +------------------------------------------------------+ +---------------------+ |
|           |   | Title 28/36 (wraps, no clamp)       [Primary action] | | RAIL 360 sticky 72  | |
|           |   | [status] [urgency] [source]          [secondary ⋯]   | | status / owner      | |
|           |   +------------------------------------------------------+ | team lead (if shown)| |
|           |   | MAIN max 760                                         | | recruiters          | |
|           |   | Group 1 (weight 600 values)   | 2-column definition  | | opening date        | |
|           |   | Group 2                       | list at xl, label    | | existing actions    | |
|           |   | Group 3                       | 12/16 muted          | +---------------------+ |
|           |   | Content block (when F10 ships)                       |                         |
|           |   +------------------------------------------------------+                         |
+-----------+------------------------------------------------------------------------------------+
 content 1144 = main 760 + gap 24 + rail 360; below xl: one column, rail after main
```

## 8. Open

| #   | Item                                                                                                                                                                                      | Needed from      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1   | Vertical filter appears in the header and in the filter bar. Remove one? (behaviour)                                                                                                      | Owner            |
| 2   | Dropping list columns under the inspector assumes `vacancy-preview` already shows vertical, team lead and recruiters. Verify at M7; if not, the columns stay and the list scrolls locally | UX at M7         |
| 3   | Audit screen shows raw `vacancy · #280d7658` in Ukrainian UI: copy fix, not a design change                                                                                               | BA / glossary    |
| 4   | `screens.md:220` (D-18) says Recruiter may delete own candidates; D65 says no. Left untouched (conflict is with the PRD, not v2)                                                          | BA               |
| 5   | Weight 650 or 600: **650** (the Inter file is variable). Closed in M4                                                                                                                     | Done             |
| 6   | `2xl` = 1440 changes the vacancy column set; needs its own test                                                                                                                           | M7 QA            |
| 7   | Dark tooltip inverts (light tooltip on dark UI); mobile page title 24 px below `md`; shown in the M3/M6 gallery                                                                           | Owner at gallery |
| 8   | Citation fixes: brand is D54 not D64; D115 is create-form only (Head HR edits on the card); D99 red scope is `DRAFT`, `OPEN`, `ON_HOLD`                                                   | Audit editor     |
| 9   | Machine check done 2026-11-30: 120 pairs × 2 themes, 0 failures. Lowest margins: white on dark `destructive` 4.63 (4.5), dark `destructive` on `muted` 3.07 (3)                           | Closed           |
| 10  | The «Термінова» chip keeps a 1 px `urgent-marker` outline: its fill merges with the urgent row tint                                                                                       | M7               |
