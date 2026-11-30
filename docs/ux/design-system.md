# Design system v2.0 — Recruiting OS / Modern Precision SaaS

> Proposed visual refresh — 2026-11-30. Tailwind + shadcn/ui (Radix) + Lucide remain the foundation. This specification supersedes Phase 0 visual rules, not product requirements. Target WCAG 2.2 AA; contrast and runtime accessibility must be verified before release.

## 0. Design direction and implementation contract

- Calm precision: dense operational workspaces, generous page-level whitespace, restrained indigo, neutral surfaces, deliberate typography. Linear-inspired visual hierarchy, Attio-inspired data interaction, Ashby-inspired recruiting workflows. Do not reproduce their branding.
- Preserve every existing route, enum, stage transition, permission, vertical boundary, API contract, validation rule, audit event, financial calculation and Ukrainian label. Existing product specifications and ADRs govern business behavior. No backend migration or new feature is authorized by this file.
- Use one primary action per local task context. Semantic colors communicate status, never decoration alone. CMYK-inspired cyan/magenta/amber/indigo are secondary data accents, not competing primary buttons.
- No gratuitous glassmorphism, neon gradients, giant hero headers, decorative AI badges, excessive pills, nested cards, or animation that delays work. Reserve bento layouts for analytical summaries, not CRUD screens.
- Semantic tokens are the only source of component colors. Map `surface` to shadcn `card` and `popover`; map their foregrounds to `foreground`. Keep existing aliases compatible. Inspect installed Tailwind/shadcn versions first: v3 uses the existing config mapping; v4 uses `@theme inline`. Hex values below are canonical sRGB references; use the installed project's supported representation (OKLCH acceptable with verified equivalence). Do not upgrade dependencies solely for visual changes.
- Treat this file as normative for visual defaults. Optional enhancements explicitly marked below require confirmation if they add new product behavior or persistence.

## 1. Colour tokens

### 1.1 Base (semantic)

| Token                  | Light     | Dark      | Use                                         |
| ---------------------- | --------- | --------- | ------------------------------------------- |
| `--background`         | `#F6F7FA` | `#0E1118` | page                                        |
| `--surface` (card)     | `#FFFFFF` | `#161B25` | cards, popovers, dialogs                    |
| `--surface-subtle`     | `#F2F4F8` | `#1C2330` | kanban column bg, table header, sidebar     |
| `--foreground`         | `#172033` | `#EDF0F7` | primary text                                |
| `--muted`              | `#EDF0F5` | `#232B39` | hover rows, skeleton base                   |
| `--muted-foreground`   | `#526078` | `#AAB4C7` | secondary text; never lighter for text      |
| `--border`             | `#E1E5ED` | `#303A4B` | dividers, card borders (decorative)         |
| `--input`              | `#78859A` | `#738199` | input/checkbox borders (≥ 3:1 vs bg)        |
| `--primary`            | `#5145CD` | `#A5A0FF` | primary buttons, links, selected nav        |
| `--primary-foreground` | `#FFFFFF` | `#151329` | text on primary                             |
| `--ring`               | `#5145CD` | `#B5B1FF` | focus ring                                  |
| `--destructive`        | `#B91C1C` | `#B91C1C` | destructive buttons (white text)            |
| `--destructive-text`   | `#B91C1C` | `#FCA5A5` | error text, inline validation               |
| `--success-text`       | `#166534` | `#86EFAC` | positive deltas, «Пройдено»                 |
| `--warning-text`       | `#92400E` | `#FCD34D` | warnings, «Очікує перенесення»              |
| `--info-bg`            | `#EEF2FF` | `#1E2240` | info banners                                |
| `--skeleton`           | `#E9EEF4` | `#1C2433` | skeleton blocks (no shimmer in screenshots) |

Additional semantic tokens (canonical values; verify all actual pairings):

| Token                      | Light     | Dark      | Use                             |
| -------------------------- | --------- | --------- | ------------------------------- |
| `--primary-hover`          | `#4438B5` | `#B8B4FF` | primary hover                   |
| `--accent`                 | `#EEEDFC` | `#2B2948` | active navigation, selected row |
| `--accent-foreground`      | `#4338A8` | `#C8C5FF` | text on accent                  |
| `--secondary`              | `#EDF0F5` | `#232B39` | secondary controls              |
| `--secondary-foreground`   | `#172033` | `#EDF0F7` | secondary control text          |
| `--success-bg`             | `#E9F7EE` | `#18382A` | success feedback                |
| `--warning-bg`             | `#FFF3D9` | `#392C17` | warning feedback                |
| `--destructive-bg`         | `#FEECEC` | `#42252C` | error feedback                  |
| `--destructive-foreground` | `#FFFFFF` | `#FFFFFF` | destructive button label        |
| `--chart-1`                | `#5145CD` | `#A5A0FF` | indigo                          |
| `--chart-2`                | `#007D9E` | `#55D2EF` | cyan                            |
| `--chart-3`                | `#AD347C` | `#F19BCF` | magenta                         |
| `--chart-4`                | `#A66B00` | `#F4C65B` | amber                           |
| `--chart-5`                | `#087F68` | `#65D9BD` | teal                            |

Sidebar tokens alias surface, foreground, accent, accent-foreground, border, primary and ring. Use `--input` for boundaries that must be perceptible, `--border` for decorative separators. Never use chart colors for stage charts when the stage already has a semantic color.

Theme: `class="dark"` on `<html>`, chosen in Профіль (Світла / Темна / Системна); default Системна; no flash (theme script before paint).

### 1.2 Stage colours (StageChip, stepper, kanban column accent)

Chip = tinted bg + dark text + 6 px dot + icon. **Colour is never the only cue** (text + icon always present). Dark chip bg = dot colour at 16 % alpha over `--surface`.

| Stage                            | Icon (lucide)    | Light bg  | Light text | Dot / accent | Dark text |
| -------------------------------- | ---------------- | --------- | ---------- | ------------ | --------- |
| `NEW` Новий                      | `circle-dashed`  | `#F1F5F9` | `#334155`  | `#64748B`    | `#CBD5E1` |
| `IN_WORK` В роботі               | `phone`          | `#E0F2FE` | `#075985`  | `#0284C7`    | `#7DD3FC` |
| `SUBMITTED_TO_TL` У тімліда      | `send`           | `#EDE9FE` | `#5B21B6`  | `#7C3AED`    | `#C4B5FD` |
| `TL_INTERVIEW` Співбесіда        | `video`          | `#DBEAFE` | `#1E40AF`  | `#2563EB`    | `#93C5FD` |
| `POLYGRAPH` Поліграф             | `activity`       | `#FEF3C7` | `#92400E`  | `#D97706`    | `#FCD34D` |
| `OFFER` Офер                     | `file-signature` | `#FCE7F3` | `#9D174D`  | `#DB2777`    | `#F9A8D4` |
| `PROBATION` Випробування         | `hourglass`      | `#CCFBF1` | `#115E59`  | `#0D9488`    | `#5EEAD4` |
| `PROBATION_PASSED` Найнято       | `badge-check`    | `#DCFCE7` | `#166534`  | `#16A34A`    | `#86EFAC` |
| `REJECTED` Відмова               | `circle-x`       | `#FEE2E2` | `#991B1B`  | `#DC2626`    | `#FCA5A5` |
| `WITHDRAWN` Самовідвід           | `undo-2`         | `#F4F4F5` | `#3F3F46`  | `#71717A`    | `#D4D4D8` |
| `PROBATION_FAILED` Не пройшов ВТ | `circle-slash`   | `#FFE4E6` | `#9F1239`  | `#E11D48`    | `#FDA4AF` |

Measure each light text/bg pair; dark text on 16 % tint over `#161B25` must stay ≥ 4.5:1 (target 7:1) — verify with axe in the Phase 1 screenshot review.

### 1.3 Other status palettes

| Kind           | Value → palette (same structure as stages)                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vacancy status | Чернетка slate (dashed border) · Відкрита green · Призупинена amber · Заповнена indigo · Скасована zinc                                                                            |
| Bonus status   | Заплановано slate · Нараховано sky · Затверджено indigo · Виплачено green · Скасовано zinc · Призупинено amber · Очікує повернення orange (`#9A3412` / `#FFEDD5`) · Повернено rose |
| Urgency        | Термінова: red text `#B91C1C`, bg `#FEF2F2`, icon `flame`                                                                                                                          |
| Bot source     | «З бота»: sky outline badge, icon `bot`                                                                                                                                            |

## 2. Typography

Font: **Inter** via `next/font` (subsets `latin`, `cyrillic`, `display: swap`, size-adjusted fallback → no CLS). Numbers: `font-variant-numeric: tabular-nums` in tables, KPIs, money, dates.

| Token       | Size / line | Weight | Use                                                 |
| ----------- | ----------- | ------ | --------------------------------------------------- |
| `text-xs`   | 12 / 16     | 500    | chips, captions, timestamps                         |
| `text-sm`   | 13 / 18     | 400    | dense tables, kanban card secondary                 |
| `text-base` | 14 / 20     | 400    | body (desktop)                                      |
| `text-md`   | 16 / 24     | 400    | body + **all inputs on mobile** (prevents iOS zoom) |
| `text-lg`   | 18 / 26     | 600    | section titles                                      |
| `text-xl`   | 20 / 28     | 600    | card titles (candidate/vacancy name)                |
| `text-2xl`  | 28 / 36     | 650    | page titles                                         |
| `text-3xl`  | 34 / 40     | 650    | KPI numbers                                         |

Use letter-spacing -0.025em on page titles/KPIs, -0.015em on section titles, normal tracking in body and tables. Use weight 500 for navigation and controls, 600 for important names. Inter remains the default; optional Zakon display font only after license and Cyrillic rendering verification, never for dense data.

Ukrainian text rules: labels ~25–35 % longer than English — size containers for Ukrainian, not English. Chips/tabs/nav: `whitespace-nowrap` + `max-w` + ellipsis + `title`/tooltip. Long tokens (emails, URLs, Telegram) `overflow-wrap:anywhere`. `lang="uk"` on `<html>`; paragraphs `hyphens:auto`. Screenshot review checks: «Випробувальний термін», «Співбесіда з тімлідом», «Невідповідність зарплатних очікувань» at 390 px.

## 3. Spacing, sizing, radius, elevation, motion

| Token               | Values                                                                                                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spacing (4 px grid) | 0.5=2 · 1=4 · 1.5=6 · 2=8 · 3=12 · 4=16 · 5=20 · 6=24 · 8=32 · 10=40 · 12=48                                                                                                                               |
| Layout              | sidebar 248 (collapsed 64) · topbar 56 · page padding 24 desktop / 16 mobile · section gap 24–32 · card padding 16–20                                                                                      |
| Density             | table row 36 compact / 44 comfort (default) / 52 touch · kanban card min-h 96, w 256–288, gap 8 · column w 304                                                                                             |
| Hit targets         | ≥ 32 desktop (40 default buttons), ≥ 44 touch; mobile sticky action bar buttons 48                                                                                                                         |
| Radius              | `sm` 6 chips · `md` 8 buttons/inputs · `lg` 12 cards · `xl` 16 dialogs/bottom-sheet top · `full` avatars/dots                                                                                              |
| Elevation           | `0` borders only (default) · `1` popover/dropdown `0 4px 12px rgb(15 23 42 / .08)` · `2` dialog `0 12px 32px rgb(15 23 42 / .16)`; dark mode: prefer surface steps + border; subtle overlay shadow allowed |
| Z-index             | sticky 10 · header 20 · dropdown 30 · sheet/dialog 40 · toast 50 · command 60                                                                                                                              |
| Motion              | 120 ms (hover/press) · 160 ms (popover, card move) · 220 ms (sheet); `ease-out`; `prefers-reduced-motion` → 0; disabled in screenshot mode                                                                 |
| Breakpoints         | sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1440                                                                                                                                                             |
| Focus               | `outline: 2px solid var(--ring); outline-offset: 2px` on `:focus-visible` — never removed                                                                                                                  |

### 3.1 Component visual grammar

| Component      | Required treatment                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button         | 40 px default, 32 compact, 44–48 touch; icon 16 px; primary solid, secondary neutral, outline for filters, ghost for contextual actions; disabled explanation preserved |
| Input / Select | 40 px default; clear label and helper; error border + text; leading icons only when meaningful                                                                          |
| Badge          | 22–24 px; radius 6; 12 px medium text; quiet tint; stage icon 12–14 px; avoid redundant dot + icon except where existing StageChip contract requires both               |
| Card           | 12 px radius, thin border, white/dark surface; default no shadow; selected accent outline; interactive hover only on actionable cards                                   |
| Dialog / Sheet | 16 px radius dialog, 480–640 px typical; sticky action footer for long forms; mobile full-height or bottom sheet; do not obscure keyboard focus                         |
| Tabs           | Underline for page sections; segmented surface for mutually exclusive view modes; text labels, no icon-only tabs                                                        |
| Iconography    | Lucide 16 px inline, 18 px navigation, 20 px prominent; consistent 1.75–2 stroke; accessible labels for icon-only controls                                              |
| Toast          | Compact message, icon and optional meaningful action; persistent inline errors for failed critical tasks; do not rely on toast alone                                    |

## 4. shadcn/ui components used

| Component                                                                                               | Used for                                                            |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Button, Badge, Avatar, Separator, Skeleton                                                              | everywhere                                                          |
| Input, Textarea, Label, Form (react-hook-form + Zod), Checkbox, RadioGroup, Switch, Select, ToggleGroup | forms, filters, result toggles                                      |
| Command + Popover (Combobox)                                                                            | searchable selects (vacancy, TL, position), Ctrl K global search    |
| Dialog, AlertDialog                                                                                     | required-data dialogs; **AlertDialog for every destructive action** |
| Drawer (vaul) / Sheet                                                                                   | mobile bottom sheets; side panel quick view                         |
| DropdownMenu, ContextMenu                                                                               | `⋯` menus, «Перемістити до…»                                        |
| Tooltip, HoverCard                                                                                      | disabled-reason tooltips, user hover cards                          |
| Tabs                                                                                                    | card tabs, statistics, archive                                      |
| Table (+ TanStack Table / Virtual)                                                                      | lists, reports                                                      |
| Calendar + Popover (DatePicker), time select                                                            | scheduling (uk locale, week starts Monday)                          |
| Progress                                                                                                | upload progress (ProbationProgress is custom)                       |
| Breadcrumb, ScrollArea, Collapsible, Accordion                                                          | navigation, kanban columns, settings                                |
| Sonner (Toast)                                                                                          | optimistic feedback, rollback errors                                |
| Alert                                                                                                   | banners (read-only vertical, routed, delivery failed)               |

## 5. Custom components

| Component                                 | Props (key)                                                                          | Behaviour / a11y                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **StageChip**                             | `stage`, `size: sm\|md`, `detail?` (e.g. «47 дн.»), `routed?`                        | Tinted chip + icon + label (§1.2). `routed` → label «Передано далі». Tooltip with full stage name when abbreviated. `aria-label="Етап: Співбесіда з тімлідом"`.                                                                                                                                                                                                                                       |
| **ProbationProgress**                     | `startDate`, `endDate`, `today` (server), `earlyCloseFrom`, `variant: compact\|full` | Bar + «День 35 з 90 · залишилось 55 дн.»; tick mark at day 30 labelled «30 дн.»; ≤ 14 days left → warning colour; overdue → destructive «Прострочено на 3 дн.». `role="progressbar"` with `aria-valuenow/max`, `aria-valuetext` in Ukrainian. Days computed server-side (Europe/Kyiv).                                                                                                                |
| **Timeline** (Stepper + EventFeed)        | `steps[]` (state, date, actor, facts), `events` (cursor), `filters`                  | Stepper: `<ol>` with `aria-current="step"`; steps are buttons that filter feed. Horizontal ≥ lg, vertical on mobile (collapsed to current ±1). Feed: grouped by month, virtualized, field changes «старе → нове», actor avatar, «Система» for automatic events, filter chips (Етапи, Поля, Файли, Коментарі, Перенесення, Бонуси) + author filter. Append-only: no edit/delete affordances on events. |
| **FunnelMini**                            | `counts` per stage, `onSegmentClick?`                                                | Compact bar (h 6) or sparkline-like stacked segments in stage colours + total; each segment a button with `aria-label="Поліграф: 2"`; non-interactive for Finance. Text fallback list on hover/focus.                                                                                                                                                                                                 |
| **BonusBadge**                            | `status`, `amount`, `currency`, `expectedDate?`, `snapshotInfo?`                     | Status chip + money (tabular). Tooltip: snapshot date, scheme, rate, multiplier. Expected date moved earlier → old date struck-through.                                                                                                                                                                                                                                                               |
| **MeetLinkInput**                         | `value`, `onChange`, `required`                                                      | `inputmode="url"`, paste-normalises whitespace (query handling ⚠ OPEN-F5); live validation against `^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}$`; error «Вставте посилання у форматі https://meet.google.com/abc-defg-hij»; valid → check icon + «Відкрити ↗» button (test link). Shared Zod schema with API.                                                                              |
| **PriorityBadge**                         | `kind: tl\|urgency`, `value`                                                         | `tl`: neutral outline «П0» with tooltip «Пріоритет тімліда: 0 (найвищий)»; override → «П0*» tooltip «Пріоритет для цієї вакансії». `urgency`: «Термінова» red with `flame` icon; Normal renders nothing.                                                                                                                                                                                              |
| **BotBadge** «З бота»                     | —                                                                                    | Shown when `source = TELEGRAM_BOT` on vacancy (and candidate if applicable); sky outline + `bot` icon; tooltip «Створено через Telegram-бота».                                                                                                                                                                                                                                                        |
| **VacancyStatusChip**                     | `status`, `editable`                                                                 | Static chip or dropdown (only allowed transitions).                                                                                                                                                                                                                                                                                                                                                   |
| **DisabledReason**                        | `reason`, children                                                                   | Wraps a disabled control: tooltip on desktop (trigger on focusable wrapper since disabled buttons don't fire events), visible helper text under control on touch / `pointer: coarse`. `aria-describedby` links reason.                                                                                                                                                                                |
| **MoveToMenu**                            | `allowedTransitions`                                                                 | Keyboard DnD alternative; lists allowed targets + disabled ones with reason; opens required-data dialog. Shortcut `m`.                                                                                                                                                                                                                                                                                |
| **KanbanBoard / Column / Card**           | `columns`, `cards`, `onMove`                                                         | dnd-kit with keyboard sensor + Ukrainian screen-reader announcements; virtualized columns; optimistic placement + rollback animation.                                                                                                                                                                                                                                                                 |
| **RequiredDataDialog**                    | `transition`                                                                         | Generic shell mapping transition → form schema (Meet, polygraph, offer…); Dialog on desktop, Drawer on mobile.                                                                                                                                                                                                                                                                                        |
| **SlotPicker**                            | `min=1`, `max=3`                                                                     | Reschedule slots: date + time rows, add/remove, validates future & distinct.                                                                                                                                                                                                                                                                                                                          |
| **FileDropzone**                          | `accept`, `maxSize`                                                                  | Direct signed-URL upload with progress; errors «Потрібен PDF-файл до 15 МБ».                                                                                                                                                                                                                                                                                                                          |
| **MoneyAmount / DateTime / RelativeTime** | —                                                                                    | uk-UA formatting, Europe/Kyiv; `<time datetime>`.                                                                                                                                                                                                                                                                                                                                                     |
| **EmptyState / SectionError**             | `icon`, `title`, `action?` / `onRetry`                                               | Standard empty and per-section error blocks.                                                                                                                                                                                                                                                                                                                                                          |
| **FilterBar + SavedFilters**              | URL-synced                                                                           | Chips for active filters; «Скинути»; saved filters as pills.                                                                                                                                                                                                                                                                                                                                          |

## 6. States & speed patterns

- Skeletons: same box sizes as final content, no shimmer animation (stable screenshots), delay 150 ms.
- Optimistic: card moves instantly, shows subtle «Зберігаємо…» dot until server ack; on failure card animates back + toast.
- Button press feedback: pressed state on `pointerdown` (< 16 ms); spinner only after 150 ms.
- Prefetch on hover/viewport for cards and nav links.

## 7. Accessibility checklist (component DoD)

Labels on every input (no placeholder-only) · errors linked via `aria-describedby` · focus trap + return focus in dialogs · `Esc` closes · visible focus · AA contrast in both themes · keyboard alternative for DnD · `prefers-reduced-motion` · touch targets ≥ 44 · Ukrainian `aria-label`s from `messages/uk.json`.

## 8. Application shell and page patterns

### 8.1 Shell

- Desktop ≥1024: 248 px sidebar, 64 px collapsed rail, 56 px header, flexible main area with min-width:0. Sidebar grouped by existing role-visible navigation; active item has tinted background, readable label and visual marker. Keep section order consistent; do not invent navigation destinations.
- Tablet 768–1023: collapsed rail or accessible drawer according to available width. Mobile: drawer navigation, one-column content, sticky actions where necessary. Avoid viewport-level horizontal scroll; allow local table/board scroll with accessible alternatives.
- Header: breadcrumb/context, existing vertical selector (where authorized), global search, existing notifications/profile only if implemented. Page header: title, optional concise supporting line, main action, then tabs/filter toolbar. Do not duplicate the same title in header and content.
- Command palette: Ctrl/Cmd+K; only accessible entities/actions, keyboard navigation, grouped results, no sensitive data leakage. Preserve existing shortcut contracts; ignore shortcuts in inputs and dialogs when inappropriate.

### 8.2 Candidates and vacancies

- Table: sticky header, 44 px comfort default; compact 36 px supported through existing density mechanism or component configuration. Primary identity is visually strongest; metadata muted; status chips compact. Right-align numeric columns, use tabular numerals, consistent dates. Row selection distinct from hover; keyboard-accessible row actions, no nested invalid interactive elements.
- Existing filters: toolbar with search, active chips, reset and saved views. Keep URL synchronization. Sorting, pagination, column visibility and bulk actions must preserve existing contracts; new customization/persistence requires approval.
- Candidate quick view: existing Sheet becomes a contextual inspector (440–520 px desktop, full-screen mobile). Identity + current stage + permitted next action first; details/timeline below; do not force modal navigation for simple inspection. Keep full profile route available where it already exists.
- Candidate detail: header with identity, vacancy and stage; permitted actions; overview plus existing tabs; timeline follows original append-only rules. Two-column layout at large widths, stack on smaller screens. Avoid redundant cards for every field.
- Vacancy detail: status, urgency, owner and existing metrics; linked candidates and pipeline prioritized. Never fabricate missing data.

### 8.3 Kanban / recruiting pipeline

- 304 px columns with quiet neutral surfaces, 12 px radius, header containing stage label, existing count and available actions; stage accent limited to a small marker. Cards: identity, vacancy/role, stage-specific relevant metadata, age or next action if available; no duplicated chips that merely repeat the column stage.
- Use stable card geometry, 8 px gap, 12 px card padding; hover/focus, selected, dragging, valid drop, invalid drop, pending save and rollback visually distinct. Drag handles or menus must be keyboard reachable. Maintain original dnd-kit and required-data flow.
- Sticky column headers where practical, local horizontal scrolling, preserve scroll position during data refresh. Mobile prioritizes list or single-column stage navigation where available; retain a keyboard/non-drag move alternative.

### 8.4 Statistics and finance

- Existing sections (where implemented): funnel, time, sources, team leads, recruiters, bonuses, payouts. Use shared date/filter toolbar and consistent chart/card/table primitives. Do not change metric definitions, formulas, currency handling or access rules.
- Dashboard: 12-column desktop grid, 6 tablet, 1 mobile; KPIs 3–4 across when width permits. KPI card: label, value, optional existing comparable delta and period. No fake trends or comparisons; null is not zero.
- Funnel: horizontal bars with stage labels, counts and conversion only when defined. Time: ordered bars/lines with units. Sources: ranked horizontal bars; team performance: sortable tables. Bonus/payout reports: numeric alignment and status semantics, not decorative graphs.
- Chart labels, legends, units, date range and accessible table/text alternative required. Use stage colors for stage series and chart tokens for other series. Never rely on color alone; keep axis/legend text legible and use patterns or labels where necessary. No 3D charts or gratuitous dual axes.
- Chart/card loading, empty, error and partial-data states must retain layout and explain what is missing. Respect Finance non-interactive FunnelMini rule.

### 8.5 Archive, settings and permissions

- Archive: distinguish existing archived and deleted candidate collections with clear tabs and permitted actions. Preserve restore/delete rules and confirmation requirements; never imply soft/hard delete semantics not established in product specs.
- Invite dialog: retain roles × verticals matrix if present; sticky row/column headings in local scroll; label each checkbox with role + vertical; mobile stacked groups; show selected access summary derived only from actual selections. Authorization remains server-side.
- All roles share visual primitives but see only authorized navigation, records and actions. Do not implement role gating solely in CSS or expose unauthorized counts in search, charts, prefetch or tooltips.

## 9. Interaction, accessibility and quality gates

- WCAG 2.2 AA target: text 4.5:1 (large 3:1), essential UI boundaries and focus indicators 3:1 where applicable. 44 px touch target is product policy; WCAG 2.2 AA minimum target-size criterion is 24 CSS px subject to exceptions. Test focus not obscured by sticky headers/footers; provide alternatives to dragging; honor reduced motion. Preserve original section 7 rules.
- All states: default, hover, focus-visible, active, selected, disabled, loading, empty, error, success; plus permission-denied where applicable. Hover cannot be the only way to reveal essential actions.
- Optimistic updates must never bypass validation or authorization. Prefetch only permission-scoped data; avoid eager fetching of entire candidate datasets. Preserve virtualization and stable skeleton geometry.
- Verify light/dark at 390, 768, 1024, 1440 and 1920 px; test 320 px reflow and 200% zoom. Long Ukrainian labels, empty/large data sets, long names, errors, sticky overlays, keyboard DnD, dialogs and role-specific access must be covered.
- Run existing typecheck, lint, unit/integration and end-to-end suites using repository scripts. Add visual regression screenshots and axe checks using installed tooling; if missing, report rather than silently install. Manual keyboard and contrast checks complement axe. Use synthetic candidate data, never real PII in screenshots.
- Performance targets: LCP ≤2.5 s, INP ≤200 ms, CLS ≤0.1 at p75 when field data exists; otherwise document lab measurements separately. No unnecessary animation libraries or new runtime dependencies.

## 10. Codex execution plan

1. Inspect AGENTS.md, ADRs, routes, existing tokens, component variants, package versions, tests and prior handoffs. Record actual paths and conflicts. This document does not assert repo implementation status.
2. Establish baseline screenshots and existing test results. Implement tokens and primitive variants first; preserve legacy aliases. Verify both themes and contrast before screen changes.
3. Migrate shell and navigation, then candidate/vacancy tables, candidate details and Kanban, then statistics/finance, archive and settings. Small reviewable batches; reuse existing components, avoid duplicate primitives or page-local hardcoded colors.
4. Orchestrator owns shared tokens and integration; if agents are available, delegate independent screen audits/implementations with explicit file ownership. No concurrent edits to shared primitives; use lower-cost models only for bounded tasks with orchestrator review. Follow repository-specific handoff conventions.
5. For each batch report changed files, rationale, tests, before/after screenshots, unresolved conflicts and regressions. If a proposed UI requires missing backend data or new persistent preferences, stop that feature and record an optional enhancement; continue safe visual changes.
6. Completion means actual screenshots and passing applicable tests, no permission/business-rule regressions, no unapproved dependencies, and no unverified claims of accessibility compliance. Keep original design spec in git history for rollback.

## 11. Research references and decisions

Reviewed 2026-11-30. These are inspiration and standards, not claims of visual equivalence or a comprehensive market survey.

- Linear design refresh: https://linear.app/now/behind-the-latest-design-refresh — calm dense UI, predictable actions and navigation.
- Attio navigation: https://attio.com/help/reference/attio-101/introduction-to-navigating-attio — command search and contextual navigation.
- Attio table views: https://attio.com/help/reference/managing-your-data/views/create-and-manage-table-views — structured data views.
- Ashby ATS: https://www.ashbyhq.com/platform/recruiting/ats — visual recruiting pipeline.
- shadcn theming: https://ui.shadcn.com/docs/theming — semantic CSS variable mapping.
- WCAG 2.2: https://www.w3.org/TR/WCAG22/ — accessibility target.

Design decisions proposed by reviewer: refined indigo, neutral layered surfaces, restrained CMYK-inspired charts, comfort density default, 248 px sidebar, larger radii, Inter retained. These are proposed defaults, not user-approved implementation changes. Existing OPEN-F5 remains unresolved; no new decision about Meet query handling is made here. Actual repository code and rendered screens were not inspected; runtime compliance and visual outcomes remain unverified.
