# Wireframe — Календар [PIPE-04, PIPE-05, POLY-02, RESCH-01..04]

Reference: `reference/06-calendar.webp`. Adoption: A-09, A-16, A-24, A-25, A-26, A-42, A-44. Layout approved in D64.

**Phase 3.2 (D200 (17), ADR-025 §10):** `/calendar` is read only. Events = screenings and Team Lead interviews. Panel actions = «Відкрити картку», «Приєднатися», «Додати в календар» only. Poligraph events arrive in 3.4. Texts in this file are approved (D64, D200) or listed in `../phase-3-2-interview.md` §9 as **[Nn]**.

## Desktop 1440 — Team Lead, week view, light

```
┌ shell ───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Календар                                                                                             │
│ Усі події: скринінги, співбесіди та поліграфи                                                        │
│ [Сьогодні] [‹] [›]  3 – 9 листопада 2026                [Тиждень|День|Список]   [◻ Показати вихідні] │
│ Тип події [Усі типи ▾]   Вертикаль [Усі мої вертикалі ▾]   Учасник [Усі учасники ▾]                    │
│ ┌ week grid (8/12) ───────────────────────────────────────────────┐ ┌ Деталі події (360) ──── [×] ┐│
│ │        Пн 3 лист  Вт 4 лист  Ср 5 лист  Чт 6 лист  Пт 7 лист   │ │ (● Очікує перенесення)       ││
│ │ 09:00 ┌Скринінг┐            ┌Поліграф┐            ┌Скринінг┐    │ │ [🎥] Співбесіда з тімлідом   ││
│ │       │09:00–09:45│         │09:00–10:00│         │…        │    │ │      11:00 – 12:00           ││
│ │       │Андрій М.│           │Тарас Ш. │           └─────────┘    │ │      Середа, 5 листопада 2026││
│ │ 10:00 └─────────┘           └─────────┘                         │ │ 📍 Google Meet               ││
│ │ 11:00 ┌Співбесіда─┐┌Скринінг┐                                    │ │    meet.google.com/abc-defg-hij    ││
│ │       │11:00–12:00││…        │   (selected = 2 px --brand border)│ │                              ││
│ │       │Олександр Б.│                                             │ │ Кандидат                      ││
│ │ 12:00 └───────────┘                                             │ │ (ДЛ) Дмитро Литвин           ││
│ │ 13:00                                                           │ │ Вакансія                      ││
│ │ 14:20 ●━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ │ │ [▣] Медіабаєр — Facebook      ││
│ │ 15:00 ┌Співбесіда┐ ┌Поліграф┐            ┌Скринінг┐             │ │     Гемблінг · Віддалено      ││
│ │ 16:00 …                                                        │ │ Учасники                      ││
│ │ 17:00                                                          │ │ (ОК) Оксана Кравець (Організатор)││
│ │ 18:00                                                          │ │ (ВП) Василь Петренко · Тімлід ││
│ └────────────────────────────────────────────────────────────────┘ │ Підсумок для тімліда          ││
│                                                                    │ «4 роки FB, ROI 140 %…»       ││
│                                                                    │ [Приєднатися ↗]              ││
│                                                                    │ [Додати в календар]          ││
│                                                                    │ [Відкрити картку]            ││
│                                                                    └──────────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Grid:** hours 08:00–20:00 (scrolls to 08:00), slot 60 px/h, Пн–Пт by default; «Показати вихідні» adds Сб–Нд and turns on automatically when the week has a weekend event (A-42). Today column header = `--primary-subtle` + `--link`. Now-line: 2 px `--now-line` + time pill.
- **Event block:** stage colour (Скринінг = В роботі blue, Співбесіда = indigo, Поліграф = amber; A-24), 3 px left accent, time (`text-xs`), type (`text-sm` 600), candidate, vacancy/role. Overlaps split the column width. «Очікує перенесення» = red-soft dot on the block (the text is in the panel and in the block name).
- **Only pipeline events** (A-16): Скринінг, Співбесіда з тімлідом, Поліграф (from 3.4). No manual events, no «Підключити календар» in v1 (✅ A-09: post-launch).
- **Details panel footer in 3.2 (every role that sees the event):** «Приєднатися» (only with a link, until the end) · «Додати в календар» (`.ics`) · «Відкрити картку». No other controls, no `⋯`. TL never sees candidate phone/email.
- **Notes:** the panel shows existing data only (recruiter summary for TL, A-26).
- **Subtitle:** «Усі події: скринінги, співбесіди та поліграфи» is shown from 3.4.

**Later phases (kept from D64, not in 3.2):** panel footer by role: TL «Перенести» (D-06) · «Внести результат» (D-05); Recruiter «Підтвердити час» (D-07) · «Неявка» (D-08); HR «Внести результат» (D-10) for polygraph. Polygraph events show the place instead of Meet. In 3.2 these actions live on the card and in «Мої задачі».

## Filters (3.2)

| Filter      | Options                                                                                                       | Note                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| «Тип події» | «Усі типи», «Скринінг», «Співбесіда»                                                                          | «Поліграф» from 3.4                                                                    |
| «Вертикаль» | «Усі мої вертикалі», each vertical                                                                            | hidden when the user has one                                                           |
| «Учасник»   | «Усі учасники», recruiters, Team Leads, and for «Поліграф» its HR-менеджер and Head HR, present in the period | never widens the server scope; a recruiter or Team Lead choice hides polygraphs (D260) |

- URL-synced with view and date. «Скинути фільтри» (existing) when any is set.
- Filtered empty: «Подій за цим фільтром немає.» (existing `candidates` history text).

## Muted and hidden events

| State     | Block and row                                                               |
| --------- | --------------------------------------------------------------------------- |
| Completed | `--surface-subtle`, `--muted-foreground` (never opacity), «Завершено» [N24] |
| No-show   | same surface, «Кандидат не зʼявився» / «Тімлід не зʼявився»                 |
| Pending   | dot + «Очікує перенесення»                                                  |
| Cancelled | not returned                                                                |

The state text is in the panel, in list rows, in the block when it fits, and always in the block accessible name.

## Overlaps and short events

| Case                    | Rule                                                                            |
| ----------------------- | ------------------------------------------------------------------------------- |
| 2–3 at once             | equal columns inside the day, ordered by start, then name                       |
| 4 or more               | two blocks + a `+{n}` button that opens the «День» view                         |
| 45-minute block (45 px) | line 1 time, line 2 candidate; type by colour and icon. Vacancy only from 72 px |
| Minimum height          | 24 px; 44 px on coarse pointers                                                 |
| Outside 08:00–20:00     | the grid grows to include the event                                             |

## Keyboard and screen reader (grid)

| Topic            | Spec                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Structure        | no `role="grid"`; each day = list named by weekday and date; blocks are buttons in time order; hour lines and now-line `aria-hidden` |
| Tab              | toolbar → filters → one stop in the grid (roving) → panel                                                                            |
| Arrows           | up/down: events of one day; left/right: nearest day with events; Home/End: first/last of the week                                    |
| Open             | Enter/Space selects and moves focus to the panel heading; Esc or `×` closes and returns focus to the block                           |
| Block name       | weekday, date, time, type, candidate, state                                                                                          |
| Panel            | `region` named by its heading; below 1280 it is a `Sheet` (focus trap), from 1280 it is docked                                       |
| Change of period | `role="status"` reads the range; focus stays on the button                                                                           |
| Arrow buttons    | names «Попередній період» / «Наступний період» [N24]                                                                                 |

## How the user finds it

| Surface       | Spec                                                                                                                          |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Sidebar, rail | «Календар», icon `calendar-days`, after «Кандидати» (`lib/nav.ts`: id `calendar`, `anyOf: application.read`, `mobile: 'bar'`) |
| Phone         | bottom bar Головна · Вакансії · Кандидати · Календар; the rest under «Ще» (existing `mobileNav` rule)                         |
| Finance       | no item; URL is 404                                                                                                           |
| Landing       | never the landing page (`landing: false`)                                                                                     |

## C1b is too large for one slice

A grid with overlaps, keyboard model and docked panel is larger than the list that ADR-025 sized (450 lines). Split; estimates are not measured.

| Slice | Content                                                                                                             | Estimate        |
| ----- | ------------------------------------------------------------------------------------------------------------------- | --------------- |
| C1b-1 | page, nav, toolbar, filters, «Список», phone week strip and day list, panel as `Sheet`, muted states, screen states | about 400 lines |
| C1b-2 | hour grid for «Тиждень» and «День», overlaps, now-line, «Показати вихідні», grid keyboard, docked panel             | about 400 lines |

Between the two, desktop opens «Список» and the other two views are not shown. C1a must also return vertical, participants and the recruiter summary for filters and panel.

## Day / List views

- День: same grid, one column, wider blocks with vacancy + participants.
- Список: grouped by day, rows = time · type chip · candidate · vacancy · status; default on mobile.

## Mobile 390 — Team Lead

```
┌──────────────────────────────┐
│ [H] Hiring        🔍  🔔•  (ВП)│
│ Календар                     │
│ [‹] 3 – 9 листопада      [⇄] │  ⇄ = switch to Список/Тиждень
│ Пн  Вт  [Ср]  Чт  Пт         │  week strip, selected day = filled --primary
│ 3   4   5     6   7          │
│ Середа, 5 листопада 2026     │
│ ┌[📋] 09:00–10:00          ⋮┐│
│ │ Поліграф · Тарас Шевченко ││
│ └───────────────────────────┘│
│ ┌[🎥] 11:30–12:30          ⋮┐│
│ │ Співбесіда · Дмитро Литвин││
│ └───────────────────────────┘│
├──────────────────────────────┤
│ bottom nav (Календар active) │
└──────────────────────────────┘
```

- Tap an event → bottom sheet with the details panel content; actions 48 px. No FAB (A-25). The row `⋮` opens `RowActionsSheet` with the same three actions.
- Filters: button «Фільтри» (existing) opens a sheet, as on «Кандидати».
- Week strip: each day is a button (`aria-current="date"` on today, `aria-pressed` on the selected day), 44 px; check 320 px width.

## States

- Loading: toolbar real; grid lines real; 6 skeleton blocks; panel skeleton.
- Empty week: «На цей тиждень подій немає» centred in the grid.
- No event selected: panel shows «Оберіть подію, щоб побачити деталі».
- Error: SectionError over the grid; toolbar stays usable. Text «Не вдалося завантажити дані» (existing) + «Спробувати ще раз».
- Empty day view and empty phone day: «На цей день подій немає» [N24].
- Stale after a failed refetch: old events stay, warning with retry.
- Over 500 events: «Показано перші 500 подій. Оберіть коротший період.» [N24].
- File download error: «Не вдалося завантажити файл» (existing).
