# Phase 3.2 — Team Lead interview, reschedule, result, candidate emails, calendar

Behaviour: PRD D200, RESCH-01..05; ADR-025; `docs/stories/phase-3-2.md`. Patterns: `phase-3-1-pipeline.md` (dialogs, errors, focus, toasts apply unchanged unless said here). Look: `design-system.md`. Calendar wireframes: `wireframes/calendar.md`.

Status: draft. Texts in «» without a mark are approved (D200, glossary) or already in `messages/uk.json`. **[Nn]** = new text, approved in D202, listed in §9.

## 0. Conventions

| Topic         | Rule                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions       | Only from server `actions[]`. No right → no button. State block → `aria-disabled` + `DisabledReason` (visible text on touch)                                                   |
| Dialogs       | Forms = `PipelineFormDialog`. Yes/no = `ConfirmDialog`. Bottom sheet below 768. Loaded by `interview-dialog-host` with `import()`, one chunk each. Failure = `loadFailed` text |
| Date and time | Native `Input type="datetime-local"`, 16 px on phone, Kyiv time (`lib/kyiv-datetime`), hint «За київським часом»                                                               |
| Meet          | `MeetLinkField`                                                                                                                                                                |
| Toasts        | Success toast reuses the history line of §1.6. Where there is none, no toast: the status line changes and is announced                                                         |
| Errors        | 3.1 set `applications.pipeline.error.*` plus the D200 texts of §2.4                                                                                                            |
| Feedback      | `Textarea` with counter, 10–2000                                                                                                                                               |

## 1. Candidate card

### 1.1 Layout

The 3.1 pipeline panel stays the only action block. At «Співбесіда» it gains one interview block, one email line and one warning. No new card, no new tab.

Order inside the panel:

| #   | Part                                           | Component                                                       |
| --- | ---------------------------------------------- | --------------------------------------------------------------- |
| 1   | Vacancy warning (on hold, cancelled)           | `bg-warning-subtle` strip, icon `triangle-alert`, `role="note"` |
| 2   | Status line + one state chip                   | existing `Status`                                               |
| 3   | Interview block: time, duration, Meet          | new `InterviewBlock` (lazy)                                     |
| 4   | Reschedule block, only while a request is open | new `RescheduleBlock` (lazy)                                    |
| 5   | Email line                                     | new `EmailStatusLine` (lazy)                                    |
| 6   | Feedback, after a result                       | same disclosure as `candidate-pipeline-screening`               |
| 7   | Buttons: primary, secondary, «Ще дії»          | `Button`, `DeferredMenu`, `RowActionsSheet`                     |

```
Desktop 1440 — Recruiter owner, before the start
┌──────────────────────────────────────────────────────────────┐
│ Співбесіду призначено на 12.01, 15:00                        │
│ 15:00–15:45 · Василь Петренко        [Приєднатися ↗]         │
│ ✉ Запрошення надіслано · 08.01, 11:20                        │
│ [ Змінити час ]  [Відмова] [Самовідвід]  [⋯ Ще дії]          │
└──────────────────────────────────────────────────────────────┘

Phone 390 — Team Lead, after the start
┌──────────────────────────────┐
│ Співбесіду призначено на     │
│ 12.01, 15:00                 │
│ 15:00–15:45                  │
│ [ Приєднатися ↗ ]  44 px     │
│ [ Додати в календар ]        │
└──────────────────────────────┘
┌ sticky bar ──────────────────┐
│ [ Не пройдено ] [ Пройдено ] │
└──────────────────────────────┘
```

- «Приєднатися» is a link with the stored Meet URL, new tab. It is visible until start + duration, then becomes a quiet link.
- «Додати в календар» is a download link (`.ics`). Desktop: in «Ще дії» for staff, inline for the Team Lead.
- Phone: the mobile card has tabs «Інфо / Історія»; the panel is in «Інфо». The sticky bar stays on both tabs.
- Phone primary actions go to `StickyActionBar`, max two, equal width, 48 px, positive on the right (as «Відхилити / Прийняти»).

### 1.2 State line and chip

| State                       | Line                                           | Chip                                             |
| --------------------------- | ---------------------------------------------- | ------------------------------------------------ |
| Accepted, not scheduled     | existing «Прийнято тімлідом · {date}»          | —                                                |
| Scheduled                   | «Співбесіду призначено на {час}»               | —                                                |
| Started, no result          | same                                           | — (result buttons show the state)                |
| Request waits for recruiter | same (old time is valid)                       | «Очікує перенесення», warning, `clock`           |
| Counter waits for Team Lead | same                                           | «Очікує перенесення»                             |
| No-show                     | «Кандидат не зʼявився» or «Тімлід не зʼявився» | «Потрібно перепризначити», warning, `calendar-x` |
| «Поліграф»                  | «Співбесіду пройдено» · date                   | on behalf: existing «від імені тімліда»          |
| «Відмова» after result      | «Співбесіду не пройдено»                       | 3.1 undo controls                                |

### 1.3 Buttons by role and state

**Bold** = primary (sticky bar on phone). «⋯» = «Ще дії». Head Recruiter and Admin have the Recruiter column plus the items in the last table.

| State                       | Recruiter owner                                                                                  | Team Lead                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| «У тімліда», accepted       | **«Призначити співбесіду»** · Відмова · Самовідвід                                               | status only                                                            |
| Scheduled, before start     | **«Змінити час»** · Відмова · Самовідвід · ⋯ «Додати в календар»                                 | «Запросити інший час» (outline; sticky on phone) · «Додати в календар» |
| Request pending (recruiter) | **«Підтвердити час»** · «Запропонувати інший час» · ⋯ «Змінити час»                              | read own slots; no button                                              |
| Counter pending (Team Lead) | read slots · ⋯ «Змінити час»                                                                     | **«Підтвердити час»** · «Запропонувати інший час»                      |
| Started, no request         | **«Пройдено»** · «Не пройдено» · ⋯ «Кандидат не зʼявився», «Тімлід не зʼявився»                  | **«Пройдено»** · «Не пройдено»                                         |
| Started, request open       | result buttons `aria-disabled` with the D200 result error; ⋯ no-show items; request buttons stay | result buttons `aria-disabled`, same reason                            |
| No-show                     | **«Змінити час»** · Відмова · Самовідвід                                                         | status only                                                            |

Notes:

- The Team Lead result buttons are the same labels on behalf. Recruiter dialogs add the existing on-behalf banner.
- Second candidate no-show: an inline line under the chip with button «Відмова» (dialog opens with «Кандидат не виходить на звʼязок» preselected) [N1].
- While a result is blocked by a request, do not hide the buttons. The user must see why.

| Extra in «Ще дії»                   | Stage        | Who                            |
| ----------------------------------- | ------------ | ------------------------------ |
| Повернути на етап «У тімліда» [N2]  | «Співбесіда» | Head Recruiter, Admin          |
| Повернути на етап «Співбесіда» [N2] | «Поліграф»   | Head Recruiter, Head HR, Admin |

«Поліграф» (no interview actions, feedback visible):

| Role                  | Buttons                                |
| --------------------- | -------------------------------------- |
| Recruiter owner       | «Самовідвід»                           |
| Head Recruiter, Admin | «Відмова» · «Самовідвід» · ⋯ move back |
| Head HR               | «Відмова» · ⋯ move back                |
| HR                    | «Відмова»                              |
| Team Lead, Finance    | none / 404                             |

HR and Head HR had no panel in 3.1. At «Поліграф» they get this panel without the email line and ready text.

Head HR move back removes their access to the card. The dialog must say so [N3]; on success go to «Кандидати».

### 1.4 Vacancy warnings and blocks

| Vacancy   | Warning strip                   | Blocked (visible, `aria-disabled`)                                             | Works                                                                        |
| --------- | ------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| On hold   | existing `error.onHold` + [N4]  | «Призначити співбесіду», «Пройдено»: existing on-hold text                     | change time, reschedule, no-show, «Не пройдено», reject, withdraw, move back |
| Cancelled | existing `error.notOpen` + [N4] | schedule, «Пройдено», change time, reschedule, move back: existing closed text | no-show, «Не пройдено», reject, withdraw                                     |
| Filled    | none                            | schedule, «Пройдено»                                                           | everything else (Q-241 default)                                              |

Strip = text + icon, never colour only. It sits above the status line so the reason is read first.

### 1.5 Ready text after a cancellation

Shown to Admin, Head Recruiter, owner after reject, withdraw or move back that cancelled a scheduled interview, while the cancelled time is in the future. Heading «Повідомте кандидата» (D200 (4)).

```
┌ info strip ─────────────────────────────────────────┐
│ Повідомте кандидата                                 │
│ «Добрий день, {імʼя}! Співбесіду {дата} о {час}     │
│  (за Києвом) скасовано.»  [N5]       [Скопіювати]   │
└─────────────────────────────────────────────────────┘
```

- Text is a selectable block, not an input. «Скопіювати» [N6] is 44 px, result announced by `role="status"` [N7].
- Clipboard failure: message [N7], text stays selectable.
- Text is fetched on demand (`…/cancellation-text`), never for the Team Lead or HR.

### 1.6 History rows

D200: «Співбесіду призначено на {час}», «Час співбесіди змінено», «Запит на перенесення», «Співбесіду пройдено», «Співбесіду не пройдено», «Запрошення надіслано», «Нагадування надіслано», «Надіслано вручну».
Other rows reuse texts: confirmed time = «Час співбесіди змінено»; no-show = «Кандидат не зʼявився» / «Тімлід не зʼявився»; failed letter = «Лист не надіслано»; move back = existing «Змінено етап: {from} → {to}». Only the counter-proposal needs [N8]. Feedback and addresses never appear.

## 2. Dialogs

All have the candidate name as description. Confirm label = the button label that opened the dialog unless said.

| Dialog                                        | Type                                        | Fields                                                                                                                   | Consequence lines                                         | Focus on open     |
| --------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | ----------------- |
| «Призначити співбесіду»                       | form                                        | «Тімлід» (read only), date-time [N9], duration [N10] (default 45, `inputmode="numeric"`, 5–480), «Посилання Google Meet» | [N11]; [N12] when a letter can go                         | date-time         |
| «Змінити час»                                 | form                                        | date-time, duration, Meet; all prefilled. After a no-show date-time is empty                                             | [N12]; with open request also [N13]                       | date-time         |
| «Змінити скринінг-дзвінок»                    | form                                        | «Дата й час скринінгу», Meet (optional); past time allowed, existing past hint                                           | [N12] only if a letter will go                            | date-time         |
| «Запросити інший час»                         | form                                        | slot list (§2.2), «Коментар» (required, 500)                                                                             | [N14]                                                     | first slot        |
| «Підтвердити час» (recruiter)                 | form                                        | TL comment (read), `RadioGroup` of slots, Meet (optional, prefilled)                                                     | [N12]                                                     | first future slot |
| «Запропонувати інший час»                     | form                                        | slot list, «Коментар» (required, 500)                                                                                    | [N14]                                                     | first slot        |
| «Підтвердити час» (Team Lead)                 | form                                        | recruiter comment, `RadioGroup` of slots                                                                                 | [N12]                                                     | first future slot |
| «Пройдено»                                    | form                                        | feedback [N15] 10–2000; hint = existing `submit.visibility`                                                              | [N11]                                                     | feedback          |
| «Не пройдено»                                 | form, destructive                           | reason `NativeSelect` (3 values, default «Співбесіду з тімлідом не пройдено»), feedback                                  | existing `decline.consequence`, `decline.consequenceUndo` | reason            |
| «Кандидат не зʼявився» / «Тімлід не зʼявився» | `ConfirmDialog`, title = button label + «?» | —                                                                                                                        | [N16]                                                     | Cancel            |
| Move back (both)                              | `ConfirmDialog`                             | reason (existing `move-back-dialog`)                                                                                     | [N17]; Head HR also [N3]                                  | reason            |

- A blocked confirm uses `blockedReason`, as in 3.1. An empty link or past time shows under the field. Past time: «Цей час уже минув.»
- The Team Lead result dialog has no on-behalf banner. A recruiter gets the existing `onBehalf.bannerNamed`.
- «Не пройдено» keeps the 3.1 five-second undo toast and the inline «Скасувати».
- `STALE_STATE`: as in 3.1, the card refreshes and the dialog stays open with the `stale` text and one «Закрити». Typed feedback must not be lost: keep it in memory and prefill if the user opens the dialog again for the same application.

### 2.1 Phone layout (Team Lead, one hand)

```
┌──────────── sheet ────────────┐
│ Запросити інший час        ✕  │
│ Андрій Мельник                │
│ Варіант 1 [N18]               │
│ [ 14.01.2027, 11:00        ]  │  48 px, native wheel
│ Варіант 2                 [✕] │
│ [ дд.мм.рррр, --:--        ]  │
│ [ + Додати варіант ]          │
│ Коментар *                    │
│ [                          ]  │
├───────────────────────────────┤
│ [ Скасувати ]                 │
│ [ Запросити інший час ]  48px │  footer stays above keyboard
└───────────────────────────────┘
```

- Body scrolls, footer is fixed (existing `Dialog` layout). Confirm is lowest, in thumb reach.
- No drag, swipe-only or hover-only control. All targets 44 px or more.

### 2.2 Slot list (new: `SlotFields`)

| Topic     | Spec                                                                                        |
| --------- | ------------------------------------------------------------------------------------------- |
| Structure | `fieldset` + `legend` [N18]; each row = `FormField` «Варіант {n}» with one `datetime-local` |
| Start     | one row. «Додати варіант» [N18] until 3, then hidden                                        |
| Remove    | icon button, rows 2–3 only, name «Прибрати варіант {n}» [N18]                               |
| Keyboard  | Tab: field, remove, next field, add. Segments use the native arrows. Enter does not submit  |
| Focus     | add → new field; remove → previous field. The moved focus announces the change              |
| Errors    | per row, `aria-describedby`: «Цей час уже минув.», repeated or empty slot [N19]             |
| Order     | keep the user's order; do not re-sort while typing                                          |

### 2.3 Slot choice

- Existing `RadioGroup`. Each option: weekday, date, time, e.g. «чт, 14.01, 11:00», 48 px row.
- Past slot: disabled with visible «Цей час уже минув.» All slots past: confirm blocked; recruiter still has «Запропонувати інший час», Team Lead too.
- Nothing is preselected.

### 2.4 Errors

| Code                                                                          | Text                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------- |
| `TL_NOT_ACCEPTED`                                                             | «Тімлід ще не прийняв кандидата.»                  |
| `INTERVIEW_NOT_HELD`                                                          | «Результат можна внести після початку співбесіди.» |
| `TIME_IN_PAST`, `SLOT_IN_PAST`                                                | «Цей час уже минув.»                               |
| `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`                                         | existing 3.1 texts                                 |
| `INTERVIEW_ALREADY_STARTED`, `INTERVIEW_NOT_STARTED`, `NO_RESCHEDULE_PENDING` | existing `stale` (reached only by a race)          |

## 3. Candidate email

### 3.1 Email line

One line for the latest invitation or change letter of the open interview (also the screening at «В роботі»). Visible to Admin, Head Recruiter, owner. Hidden for Team Lead, HR, Head HR. A sourcer sees the state without buttons. Reminders appear only in history.

| Delivery state               | Line                                               | Tone, icon            | Actions                                                                               |
| ---------------------------- | -------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------- |
| Pending, retry               | [N20]                                              | muted, `clock`        | —                                                                                     |
| Sent                         | «Запрошення надіслано» · date; change letter [N21] | muted, `mail-check`   | —                                                                                     |
| Failed                       | «Лист не надіслано»                                | error, `mail-warning` | «Надіслати повторно»                                                                  |
| Skipped (on hold, cancelled) | «Лист не надіслано» + reason = the vacancy strip   | warning               | «Надіслати повторно», `aria-disabled` while blocked                                   |
| No email or consent          | «Немає email або згоди на обробку даних»           | warning, `mail-x`     | ready text, «Скопіювати», «Позначити як надіслане вручну»; link to edit the candidate |
| Email switched off           | [N22] (never the «Немає email…» text)              | warning               | same three                                                                            |
| Sent by hand                 | «Надіслано вручну» · date · name                   | muted                 | —                                                                                     |

- Actions only while the start is in the future. Afterwards the line is read only.
- After an email or consent is added, the line offers «Надіслати повторно». Nothing is sent by itself.
- A new time or link creates a new line state; the old manual mark no longer counts.
- Resend: no confirm dialog. Button `aria-busy`, then the line changes and is announced. Quota or rate failure: line stays [N20].

### 3.2 Ready text and manual mark

```
┌ Dialog: Позначити як надіслане вручну ──────────┐
│ Тема: Запрошення на співбесіду · {компанія}     │
│ ┌ selectable text (D200 invitation) ──────────┐ │
│ └─────────────────────────────────────────────┘ │
│ [ Скопіювати ]                                  │
│ Дата надсилання [N23]   [ 08.01.2027 ]          │
│          [Скасувати] [Позначити як надіслане…]  │
└─────────────────────────────────────────────────┘
```

- One dialog holds the text, copy and date, so the card stays small. The card shows only the state line and one button «Позначити як надіслане вручну».
- `type="date"`, default today, `min` = day of scheduling, `max` = today. Out of range: existing `error.invalid`.
- On phone the confirm label wraps to two lines; do not truncate.
- The letter body is D200 (3) or (4). It is loaded when the dialog opens. Loading: 4 skeleton lines. Error: `loadFailed`.

## 4. «Мої задачі»

Same block, row and sorting as 3.1. Tint = stage «Співбесіда». Date and time go on the third line, not in the right column: the 390 screenshot of 3.1 already cuts «candidate · vacancy» because of that column.

| Task                                              | For            | Icon              | Third line                                                                   | Red «Прострочено»        | Click / inline phone buttons |
| ------------------------------------------------- | -------------- | ----------------- | ---------------------------------------------------------------------------- | ------------------------ | ---------------------------- |
| «Призначте співбесіду»                            | owner          | `calendar-plus`   | —                                                                            | no                       | card                         |
| «Відповідайте на запит про перенесення»           | owner          | `calendar-clock`  | current time                                                                 | when current time passed | card                         |
| «Позначте явку»                                   | owner          | `user-check`      | interview time                                                               | yes                      | card                         |
| «Перепризначте співбесіду»                        | owner          | `calendar-x`      | side [state text of §1.2]                                                    | no                       | card                         |
| «Надішліть запрошення вручну»                     | owner          | `mail`            | interview time                                                               | under 24 h               | card                         |
| «Внесіть результат співбесіди»                    | Team Lead      | `clipboard-check` | interview time                                                               | next day                 | «Не пройдено» · «Пройдено»   |
| «Підтвердьте новий час»                           | Team Lead      | `calendar-clock`  | current time                                                                 | no                       | «Підтвердити час»            |
| «Тімлід повторно переносить співбесіду»           | Head Recruiter | `alarm-clock`     | current time                                                                 | when current time passed | card                         |
| «Зафіксовано за вас»                              | Team Lead      | existing          | «Пройдено · {actor}» / «Не пройдено · {actor}» (existing `recorded` pattern) | no                       | card                         |
| «Перегляньте час співбесіди» [N25] (proposed, P4) | Team Lead      | `calendar-clock`  | new time                                                                     | no                       | card                         |

- Inline buttons use the `task-decision` pattern: fetch the card, check the action, open the lazy dialog. 44 px; `aria-describedby` points to the candidate and vacancy line.
- «Прострочено» limits are a design default, not from D200.

## 5. Board

| Drop (desktop, keyboard, «Перемістити до…»)           | Opens                                            |
| ----------------------------------------------------- | ------------------------------------------------ |
| Accepted «У тімліда» → «Співбесіда»                   | «Призначити співбесіду»                          |
| Not accepted → «Співбесіда»                           | refused, chip «Тімлід ще не прийняв кандидата.»  |
| «Співбесіда» → «Поліграф»                             | «Пройдено»; if blocked, chip = D200 result error |
| «Співбесіда» → «У тімліда»; «Поліграф» → «Співбесіда» | move-back dialog                                 |

- On-hold and cancelled use the existing drop reason texts.
- Card line 3, one of: time «12.01, 15:00»; «Очікує перенесення»; «Потрібно перепризначити»; «Лист не надіслано» (only if no other state). Text + icon.
- Team Lead cards: no drag. After start: buttons «Не пройдено» / «Пройдено»; counter pending: «Підтвердити час».
- «Поліграф» column is now filled for recruiters and HR; no drop from it except move back.

## 6. Calendar

Spec: `wireframes/calendar.md` (D64 layout; read only in 3.2).

| Topic      | Rule                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| Views      | desktop: «Тиждень» (hour grid, default), «День», «Список», details panel. Phone: week strip + day list |
| Actions    | «Відкрити картку», «Приєднатися», «Додати в календар» only                                             |
| Events     | screenings and Team Lead interviews; polygraph from 3.4; completed and no-show muted; cancelled hidden |
| Filters    | «Тип події», «Вертикаль», «Учасник»                                                                    |
| Navigation | «Календар» after «Кандидати»; phone bottom bar; Finance: no item, 404                                  |

**Slice note.** A grid is larger than a list. Split C1b into C1b-1 (page, nav, filters, list, phone, panel sheet) and C1b-2 (hour grid, overlaps, grid keyboard, docked panel). Details are in the wireframe. C1a must return the data for filters and panel.

## 7. Screen states, access, budget

| Surface         | Loading                                            | Empty                    | Error                              |
| --------------- | -------------------------------------------------- | ------------------------ | ---------------------------------- |
| Interview block | part of card HTML; fallback box of the same height | not rendered             | `loadFailed` + «Спробувати ще раз» |
| Dialog chunk    | button spinner after 150 ms                        | —                        | `loadFailed`                       |
| Email line      | 20 px placeholder                                  | not rendered (no letter) | `loadFailed`                       |
| Tasks, board    | as 3.1                                             | as 3.1                   | as 3.1                             |

| Topic      | Rule                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| Focus      | 3.1 order. After success: new primary action, else status block                                                          |
| Announce   | status line is `role="status"`; chip text is inside it, so it is read                                                    |
| Contrast   | only existing `*-subtle` / `*-text` pairs; chips have icon + text; check both themes                                     |
| Disabled   | `aria-disabled` + visible reason on touch; never `disabled`                                                              |
| Speed      | dialog opens on click with data already in the card; no extra request except letter text                                 |
| Optimistic | schedule, change time, no-show, manual mark: update line at once, roll back with 3.1 toast. Results wait for the server  |
| Bundle     | card headroom is about 2 kB: every block in §1.1 rows 3–6 and every dialog is lazy. Reserve height to avoid layout shift |

## 8. Screenshots

| Screen            | States                                                                                                       | Roles                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Card «Співбесіда» | accepted, scheduled, pending, counter, started, started with request, no-show, on hold, cancelled, long name | Recruiter, Team Lead                 |
| Card «Поліграф»   | with feedback, move back                                                                                     | Head Recruiter, Head HR, HR          |
| Email line        | every row of §3.1, manual dialog                                                                             | Recruiter                            |
| Dialogs           | all of §2, slot list with 3 rows and errors                                                                  | by role                              |
| Tasks, board      | every task kind; interview drops                                                                             | Recruiter, Team Lead, Head Recruiter |
| Calendar          | week, day, list, panel, filters, overlaps, muted, empty, error, phone strip                                  | Recruiter, Team Lead, HR             |

Desktop 1440×900 and phone 390×844, light and dark. Team Lead phone shots first.

## 9. Нові тексти — погоджено

**Approved by the owner on 2026-12-23 (PRD D202 (10)): N1–N26, wording as below.** The **[Nn]** marks elsewhere in this file point here.

| #   | Place                                                             | Recommended text                                                                                                                                                                      |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | line after 2nd candidate no-show                                  | «Кандидат не зʼявився вдруге. Можна оформити відмову.»                                                                                                                                |
| N2  | move back: menu item; title adds «?»                              | «Повернути на етап «{stage}»»                                                                                                                                                         |
| N3  | Head HR move back dialog                                          | «Після повернення кандидатура стане вам недоступна.»                                                                                                                                  |
| N4  | added to existing on-hold and closed warnings                     | «Листи кандидату не надсилаються.»                                                                                                                                                    |
| N5  | cancellation ready text (Q-246)                                   | «Добрий день, {імʼя}! Співбесіду {дата} о {час} (за Києвом) скасовано.»                                                                                                               |
| N6  | copy button (named in the approved stories, not in D200)          | «Скопіювати»                                                                                                                                                                          |
| N7  | copy result                                                       | «Текст скопійовано» · «Не вдалося скопіювати. Виділіть текст і скопіюйте його вручну.»                                                                                                |
| N8  | history, counter-proposal                                         | «Запропоновано інший час»                                                                                                                                                             |
| N9  | field                                                             | «Дата й час співбесіди»                                                                                                                                                               |
| N10 | field                                                             | «Тривалість, хв»                                                                                                                                                                      |
| N11 | schedule and pass dialogs                                         | «Кандидатура перейде на етап «{stage}».»                                                                                                                                              |
| N12 | dialogs that send a letter                                        | «Кандидат отримає лист на пошту.»                                                                                                                                                     |
| N13 | change time with open request                                     | «Запит тімліда на перенесення буде закрито.»                                                                                                                                          |
| N14 | request and counter dialogs                                       | «До відповіді діє поточний час. Запит не можна відкликати.»                                                                                                                           |
| N15 | field                                                             | «Відгук»                                                                                                                                                                              |
| N16 | no-show confirm                                                   | «Позначку не можна прибрати. Співбесіду треба буде призначити знову.»                                                                                                                 |
| N17 | move back dialog                                                  | «Співбесіду буде скасовано.» · from «Поліграф»: «Результат співбесіди буде очищено, він залишиться в історії.»                                                                        |
| N18 | slots                                                             | «Варіанти часу (до 3)» · «Варіант {n}» · «Додати варіант» · «Прибрати варіант {n}»                                                                                                    |
| N19 | slot errors                                                       | «Вкажіть дату й час.» · «Такий час уже є.»                                                                                                                                            |
| N20 | email queued                                                      | «Лист надсилається»                                                                                                                                                                   |
| N21 | change letter sent                                                | «Лист про зміну надіслано»                                                                                                                                                            |
| N22 | email switched off                                                | «Надсилання листів вимкнено. Надішліть запрошення вручну.»                                                                                                                            |
| N23 | manual mark field                                                 | «Дата надсилання»                                                                                                                                                                     |
| N24 | calendar                                                          | «Попередній період» · «Наступний період» · «Завершено» · «На цей день подій немає» · «Показано перші 500 подій. Оберіть коротший період.»                                             |
| N25 | Team Lead task, new or changed time (P4)                          | «Перегляньте час співбесіди»                                                                                                                                                          |
| N26 | link-only letter (P5)                                             | subject «Нове посилання на співбесіду · {компанія}»; body «Добрий день, {імʼя}! Для співбесіди {дата} о {час} (за Києвом) змінилося посилання, час той самий. Нове посилання: {Meet}» |
| N27 | disabled «Повернути…», closed vacancy (D204)                      | «Вакансію закрито. Повернути кандидата не можна.»                                                                                                                                     |
| N28 | letter with an unknown sending result (D204)                      | «Статус листа невідомий. Уточніть у кандидата перед повторним надсиланням.»                                                                                                           |
| N29 | refused resend, `LETTER_NOT_SENDABLE` (D204)                      | «Цей лист уже не можна надіслати. Оновіть сторінку.»                                                                                                                                  |
| N30 | duration outside the range (D207)                                 | «Вкажіть тривалість від 5 до 480 хвилин.»                                                                                                                                             |
| N31 | state line at «Співбесіда», no planned time and no no-show (D207) | «Час співбесіди не призначено»                                                                                                                                                        |
| N32 | a time that the clock change skips (D207)                         | «Такого часу немає через переведення годинника. Оберіть інший.»                                                                                                                       |

Not new, reused:

| Use                                         | Source                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Comment, its errors                         | `applications.pipeline.decline.comment`, `needComment`, `commentTooLong`                                                       |
| Feedback visibility hint                    | `applications.pipeline.submit.visibility`                                                                                      |
| Not-pass consequences                       | `decline.consequence`, `decline.consequenceUndo`                                                                               |
| On-behalf banner                            | `onBehalf.bannerNamed`                                                                                                         |
| Warnings and blocks                         | `error.onHold`, `error.notOpen`                                                                                                |
| Race and input errors                       | `error.stale`, `error.invalid`                                                                                                 |
| Move back history                           | «Змінено етап: {from} → {to}» (history)                                                                                        |
| Recorded-for-you detail                     | existing `dashboard.tasks` `recorded` pattern                                                                                  |
| Calendar empty, filtered, errors            | D64 wireframe; «Подій за цим фільтром немає.», «Не вдалося завантажити дані», «Не вдалося завантажити файл», «Скинути фільтри» |
| Calendar toolbar, filters, panel            | D64 wireframe (not new)                                                                                                        |
| «Повідомте кандидата», «Надіслати повторно» | D200 (4), (7)                                                                                                                  |

## 10. Where D200 or ADR-025 does not work for the user

| #   | Problem                                                                                                                              | Effect                                                                                   | Recommendation                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Open request + meeting held at the old time (Q-247). Result is refused. A counter-proposal keeps the request open                    | Only ways out are false: a no-show, or a future slot for a meeting that already happened | Result or no-show closes the request (Q-247 a). Do this before build of B1c                                                                                                                                                                                                  |
| P2  | Same guard on a cancelled vacancy: D200 (8) allows «Не пройдено», but the recruiter cannot answer the request there                  | «Не пройдено» is blocked; the request task never ends                                    | As P1                                                                                                                                                                                                                                                                        |
| P3  | After the start a new time needs a no-show (D200 11). Also for a restored past time (Q-245) or a meeting broken by a technical fault | A false no-show enters statistics and can lead to «second no-show»                       | Allow «Змінити час» after start with a reason, or add a neutral «не відбулася»                                                                                                                                                                                               |
| P4  | No staff notifications until Phase 5 (D177). The Team Lead gets no task for a new or changed time                                    | He misses the meeting or a direct change by the recruiter; RESCH-05 says he is notified  | Add task «Перегляньте час співбесіди» [N25]. Shown after a recruiter schedules or changes the time, not after the Team Lead confirms it; until the start, at most to the end of Kyiv day 3 (as «Зафіксовано за вас»). Screening changes excluded. Needs ADR §10 and slice T1 |
| P5  | A link-only change sends subject «Співбесіду перенесено» and «Новий час»                                                             | Candidate thinks the time changed                                                        | Own subject and body [N26], with the calendar file. M1b needs a link-only case; screening uses «скринінг-дзвінок»                                                                                                                                                            |
| P6  | No email configured shows as «Немає email або згоди…» if the approved states are used alone                                          | Recruiter corrects a candidate record that is correct                                    | Approve N22                                                                                                                                                                                                                                                                  |
| P7  | Ready text after cancellation has no «told» mark                                                                                     | Strip stays until the old time passes                                                    | Accept for v1                                                                                                                                                                                                                                                                |
| P8  | ADR-025 §11 gives `GET /calendar` only a period, and §10 lists no panel data                                                         | The approved filters and panel (D64) cannot work                                         | C1a returns vertical, participants and recruiter summary; filter in the client (at most 500 rows)                                                                                                                                                                            |
| P9  | HR rejects by mistake at «Поліграф»: only Head Recruiter or Admin can undo                                                           | HR must ask another role                                                                 | Accept; matches the rights table                                                                                                                                                                                                                                             |
