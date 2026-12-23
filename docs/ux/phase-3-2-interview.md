# Phase 3.2 — Team Lead interview, reschedule, result, candidate emails, calendar

Behaviour: PRD D200, RESCH-01..05; ADR-025; `docs/stories/phase-3-2.md`. Patterns: `phase-3-1-pipeline.md` (dialogs, errors, focus, toasts apply unchanged unless said here). Look: `design-system.md`. Calendar wireframes: `wireframes/calendar.md`.

Status: draft. Texts in «» without a mark are approved (D200, glossary) or already in `messages/uk.json`. **[Nn]** = not approved, see §9.

## 0. Conventions

| Topic | Rule |
| --- | --- |
| Actions | Only from server `actions[]`. No right → no button. State block → `aria-disabled` + `DisabledReason` (visible text on touch) |
| Dialogs | Forms = `PipelineFormDialog`. Yes/no = `ConfirmDialog`. Bottom sheet below 768. Loaded by `interview-dialog-host` with `import()`, one chunk each. Failure = `loadFailed` text |
| Date and time | Native `Input type="datetime-local"`, 16 px on phone, Kyiv time (`lib/kyiv-datetime`), hint «За київським часом» |
| Meet | `MeetLinkField` |
| Toasts | No new toast texts are approved. Success toast reuses the history line of §1.6; [N1] covers the other cases |
| Errors | 3.1 set `applications.pipeline.error.*` plus the D200 texts of §2.8 |
| Feedback | `Textarea` with counter, 10–2000 |

## 1. Candidate card

### 1.1 Layout

The 3.1 pipeline panel stays the only action block. At «Співбесіда» it gains one interview block, one email line and one warning. No new card, no new tab.

Order inside the panel:

| # | Part | Component |
| --- | --- | --- |
| 1 | Vacancy warning (on hold, cancelled) | `bg-warning-subtle` strip, icon `triangle-alert`, `role="note"` |
| 2 | Status line + one state chip | existing `Status` |
| 3 | Interview block: time, duration, Meet | new `InterviewBlock` (lazy) |
| 4 | Reschedule block, only while a request is open | new `RescheduleBlock` (lazy) |
| 5 | Email line | new `EmailStatusLine` (lazy) |
| 6 | Feedback, after a result | same disclosure as `candidate-pipeline-screening` |
| 7 | Buttons: primary, secondary, «Ще дії» | `Button`, `DeferredMenu`, `RowActionsSheet` |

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

| State | Line | Chip |
| --- | --- | --- |
| Accepted, not scheduled | existing «Прийнято тімлідом · {date}» | — |
| Scheduled | «Співбесіду призначено на {час}» | — |
| Started, no result | same | [N2] info |
| Request waits for recruiter | same (old time is valid) | «Очікує перенесення», warning, `clock` |
| Counter waits for Team Lead | same | «Очікує перенесення» |
| No-show | «Кандидат не зʼявився» or «Тімлід не зʼявився» | «Потрібно перепризначити», warning, `calendar-x` |
| «Поліграф» | «Співбесіду пройдено» · date | on behalf: existing «від імені тімліда» |
| «Відмова» after result | «Співбесіду не пройдено» | 3.1 undo controls |

### 1.3 Buttons by role and state

**Bold** = primary (sticky bar on phone). «⋯» = «Ще дії». Head Recruiter and Admin have the Recruiter column plus the items in the last table.

| State | Recruiter owner | Team Lead |
| --- | --- | --- |
| «У тімліда», accepted | **«Призначити співбесіду»** · Відмова · Самовідвід | status only |
| Scheduled, before start | **«Змінити час»** · Відмова · Самовідвід · ⋯ «Додати в календар» | «Запросити інший час» (outline; sticky on phone) · «Додати в календар» |
| Request pending (recruiter) | **«Підтвердити час»** · «Запропонувати інший час» · ⋯ «Змінити час» | read own slots; no button |
| Counter pending (Team Lead) | read slots · ⋯ «Змінити час» | **«Підтвердити час»** · «Запропонувати інший час» |
| Started, no request | **«Пройдено»** · «Не пройдено» · ⋯ «Кандидат не зʼявився», «Тімлід не зʼявився» | **«Пройдено»** · «Не пройдено» |
| Started, request open | result buttons `aria-disabled` with the D200 result error; ⋯ no-show items; request buttons stay | result buttons `aria-disabled`, same reason |
| No-show | **«Змінити час»** · Відмова · Самовідвід | status only |

Notes:
- The Team Lead result buttons are the same labels on behalf. Recruiter dialogs add the existing on-behalf banner.
- Second candidate no-show: an inline line under the chip with button «Відмова» (dialog opens with «Кандидат не виходить на звʼязок» preselected) [N3].
- While a result is blocked by a request, do not hide the buttons. The user must see why.

| Extra in «Ще дії» | Stage | Who |
| --- | --- | --- |
| Повернути на етап «У тімліда» [N4] | «Співбесіда» | Head Recruiter, Admin |
| Повернути на етап «Співбесіда» [N5] | «Поліграф» | Head Recruiter, Head HR, Admin |

«Поліграф» (no interview actions, feedback visible):

| Role | Buttons |
| --- | --- |
| Recruiter owner | «Самовідвід» |
| Head Recruiter, Admin | «Відмова» · «Самовідвід» · ⋯ move back |
| Head HR | «Відмова» · ⋯ move back |
| HR | «Відмова» |
| Team Lead, Finance | none / 404 |

HR and Head HR had no panel in 3.1. At «Поліграф» they get this panel without the email line and ready text.

Head HR move back removes their access to the card. The dialog must say so [N6]; on success go to «Кандидати» with a toast [N6].

### 1.4 Vacancy warnings and blocks

| Vacancy | Warning strip | Blocked (visible, `aria-disabled`) | Works |
| --- | --- | --- | --- |
| On hold | [N7] | «Призначити співбесіду», «Пройдено»: existing on-hold text | change time, reschedule, no-show, «Не пройдено», reject, withdraw, move back |
| Cancelled | [N8] | schedule, «Пройдено», change time, reschedule, move back: existing closed text | no-show, «Не пройдено», reject, withdraw |
| Filled | none | schedule, «Пройдено» | everything else (Q-241 default) |

Strip = text + icon, never colour only. It sits above the status line so the reason is read first.

### 1.5 Ready text after a cancellation

Shown to Admin, Head Recruiter, owner after reject, withdraw or move back that cancelled a scheduled interview, while the cancelled time is in the future [N9].

```
┌ info strip ─────────────────────────────────────────┐
│ Співбесіду скасовано — повідомте кандидата [N9]     │
│ «Добрий день, {імʼя}! Співбесіду {дата} о {час}     │
│  (за Києвом) скасовано.»  [N10]      [Скопіювати]   │
└─────────────────────────────────────────────────────┘
```

- Text is a selectable block, not an input. «Скопіювати» [N11] is 44 px, result announced by `role="status"` [N12].
- Clipboard failure: show the existing copy-failed pattern, text stays selectable.
- Text is fetched on demand (`…/cancellation-text`), never for the Team Lead or HR.

### 1.6 History rows

D200: «Співбесіду призначено на {час}», «Час співбесіди змінено», «Запит на перенесення», «Співбесіду пройдено», «Співбесіду не пройдено», «Запрошення надіслано», «Нагадування надіслано», «Надіслано вручну».
Missing rows: answer to a request, no-show, failed letter, move back [N13]. Feedback and addresses never appear.

## 2. Dialogs

All have the candidate name as description. Confirm label = the button label that opened the dialog unless said.

| Dialog | Type | Fields | Consequence lines | Focus on open |
| --- | --- | --- | --- | --- |
| «Призначити співбесіду» | form | «Тімлід» (read only), date-time [N14], duration [N15] (default 45, `inputmode="numeric"`, 5–480), «Посилання Google Meet» | [N16] | date-time |
| «Змінити час» | form | date-time, duration, Meet; all prefilled. After a no-show date-time is empty | [N17]; with open request also [N18] | date-time |
| «Змінити скринінг-дзвінок» | form | «Дата й час скринінгу», Meet (optional); past time allowed, existing past hint | [N19] only if a letter will go | date-time |
| «Запросити інший час» | form | slot list (§2.2), comment (required, 500) [N20] | [N21] | first slot |
| «Підтвердити час» (recruiter) | form | TL comment (read), `RadioGroup` of slots, Meet (optional, prefilled) | [N17] | first future slot |
| «Запропонувати інший час» | form | slot list, comment (required, 500) | [N21] | first slot |
| «Підтвердити час» (Team Lead) | form | recruiter comment, `RadioGroup` of slots | [N22] | first future slot |
| «Пройдено» | form | feedback 10–2000 [N23] | [N24] | feedback |
| «Не пройдено» | form, destructive | reason `NativeSelect` (3 values, default «Співбесіду з тімлідом не пройдено»), feedback 10–2000 | [N25] | reason |
| «Кандидат не зʼявився» / «Тімлід не зʼявився» | `ConfirmDialog` | — | [N26] | Cancel |
| Move back (both) | `ConfirmDialog` | reason (existing `move-back-dialog`) | [N27] / [N6] | reason |

- A blocked confirm uses `blockedReason`, as in 3.1. An empty link or past time shows under the field. Past time: «Цей час уже минув.»
- The Team Lead result dialog has no on-behalf banner. A recruiter gets the existing banner with his text [N28].
- «Не пройдено» keeps the 3.1 five-second undo toast and the inline «Скасувати».
- `STALE_STATE`: dialog closes, card refreshes, 3.1 `stale` toast. Typed feedback must not be lost: keep it in memory and prefill if the user opens the dialog again for the same application.

### 2.1 Phone layout (Team Lead, one hand)

```
┌──────────── sheet ────────────┐
│ Запросити інший час        ✕  │
│ Андрій Мельник                │
│ Варіант 1 [N29]               │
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

| Topic | Spec |
| --- | --- |
| Structure | `fieldset` + `legend` [N30]; each row = `FormField` «Варіант {n}» with one `datetime-local` |
| Start | one row. «Додати варіант» [N31] until 3, then hidden |
| Remove | icon button, rows 2–3 only, name «Прибрати варіант {n}» [N32] |
| Keyboard | Tab: field, remove, next field, add. Segments use the native arrows. Enter does not submit |
| Focus | add → new field; remove → previous field |
| Announce | `role="status"`: «Додано варіант {n}» / «Варіант прибрано» [N33] |
| Errors | per row, `aria-describedby`: «Цей час уже минув.», repeated slot [N34], empty [N35] |
| Order | keep the user's order; do not re-sort while typing |

### 2.3 Slot choice

- Existing `RadioGroup`. Each option: weekday, date, time, e.g. «чт, 14.01, 11:00», 48 px row.
- Past slot: disabled with visible «Цей час уже минув.» All slots past: confirm blocked; recruiter still has «Запропонувати інший час», Team Lead too.
- Nothing is preselected.

### 2.4 Errors

| Code | Text |
| --- | --- |
| `TL_NOT_ACCEPTED` | «Тімлід ще не прийняв кандидата.» |
| `INTERVIEW_NOT_HELD` | «Результат можна внести після початку співбесіди без відкритого запиту.» |
| `TIME_IN_PAST`, `SLOT_IN_PAST` | «Цей час уже минув.» |
| `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN` | existing 3.1 texts |
| `INTERVIEW_ALREADY_STARTED` | [N36] |
| `INTERVIEW_NOT_STARTED`, `NO_RESCHEDULE_PENDING` | existing `stale` |

## 3. Candidate email

### 3.1 Email line

One line for the latest invitation or change letter of the open interview (also the screening at «В роботі»). Visible to Admin, Head Recruiter, owner. Hidden for Team Lead, HR, Head HR. A sourcer sees the state without buttons. Reminders appear only in history.

| Delivery state | Line | Tone, icon | Actions |
| --- | --- | --- | --- |
| Pending, retry | [N37] | muted, `clock` | — |
| Sent | «Запрошення надіслано» · date; change letter [N38] | muted, `mail-check` | — |
| Failed | «Лист не надіслано» | error, `mail-warning` | «Надіслати повторно» |
| Skipped (on hold, cancelled) | «Лист не надіслано» + reason = the vacancy strip | warning | «Надіслати повторно», `aria-disabled` while blocked |
| No email or consent | «Немає email або згоди на обробку даних» | warning, `mail-x` | ready text, «Скопіювати», «Позначити як надіслане вручну»; link to edit the candidate |
| Email switched off | [N39] (never the «Немає email…» text) | warning | same three |
| Sent by hand | «Надіслано вручну» · date · name | muted | — |

- Actions only while the start is in the future. Afterwards the line is read only.
- After an email or consent is added, the line offers «Надіслати повторно». Nothing is sent by itself.
- A new time or link creates a new line state; the old manual mark no longer counts.
- Resend: no confirm dialog. Button `aria-busy`, then the line changes and is announced. Quota or rate failure: line stays «Надсилається» [N37].

### 3.2 Ready text and manual mark

```
┌ Dialog: Позначити як надіслане вручну ──────────┐
│ Тема: Запрошення на співбесіду · {компанія}     │
│ ┌ selectable text (D200 invitation) ──────────┐ │
│ └─────────────────────────────────────────────┘ │
│ [ Скопіювати ]                                  │
│ Дата надсилання [N40]   [ 08.01.2027 ]          │
│          [Скасувати] [Позначити як надіслане…]  │
└─────────────────────────────────────────────────┘
```

- One dialog holds the text, copy and date, so the card stays small. The card shows only the state line and one button «Позначити як надіслане вручну».
- `type="date"`, default today, `min` = day of scheduling, `max` = today. Error [N41].
- On phone the confirm label wraps to two lines; do not truncate.
- The letter body is D200 (3) or (4). It is loaded when the dialog opens. Loading: 4 skeleton lines. Error: `loadFailed`.

## 4. «Мої задачі»

Same block, row and sorting as 3.1. Tint = stage «Співбесіда». Date and time go on the third line, not in the right column: the 390 screenshot of 3.1 already cuts «candidate · vacancy» because of that column.

| Task | For | Icon | Third line | Red «Прострочено» | Click / inline phone buttons |
| --- | --- | --- | --- | --- | --- |
| «Призначте співбесіду» | owner | `calendar-plus` | — | no | card |
| «Відповідайте на запит про перенесення» | owner | `calendar-clock` | current time | when current time passed | card |
| «Позначте явку» | owner | `user-check` | interview time | yes | card |
| «Перепризначте співбесіду» | owner | `calendar-x` | side [state text of §1.2] | no | card |
| «Надішліть запрошення вручну» | owner | `mail` | interview time | under 24 h | card |
| «Внесіть результат співбесіди» | Team Lead | `clipboard-check` | interview time | next day | «Не пройдено» · «Пройдено» |
| «Підтвердьте новий час» | Team Lead | `calendar-clock` | current time | no | «Підтвердити час» |
| «Тімлід повторно переносить співбесіду» | Head Recruiter | `alarm-clock` | current time | when current time passed | card |
| «Зафіксовано за вас» | Team Lead | existing | detail for a result [N42] | no | card |

- Inline buttons use the `task-decision` pattern: fetch the card, check the action, open the lazy dialog. 44 px, `aria-label` with the candidate name (existing pattern, [N43]).
- «Прострочено» limits are a design default, not from D200.

## 5. Board

| Drop (desktop, keyboard, «Перемістити до…») | Opens |
| --- | --- |
| Accepted «У тімліда» → «Співбесіда» | «Призначити співбесіду» |
| Not accepted → «Співбесіда» | refused, chip «Тімлід ще не прийняв кандидата.» |
| «Співбесіда» → «Поліграф» | «Пройдено»; if blocked, chip = D200 result error |
| «Співбесіда» → «У тімліда»; «Поліграф» → «Співбесіда» | move-back dialog |

- On-hold and cancelled use the existing drop reason texts.
- Card line 3, one of: time «12.01, 15:00»; «Очікує перенесення»; «Потрібно перепризначити»; «Лист не надіслано» (only if no other state). Text + icon.
- Team Lead cards: no drag. After start: buttons «Не пройдено» / «Пройдено»; counter pending: «Підтвердити час».
- «Поліграф» column is now filled for recruiters and HR; no drop from it except move back.

## 6. Calendar

See `wireframes/calendar.md`.

## 7. Screen states, access, budget

| Surface | Loading | Empty | Error |
| --- | --- | --- | --- |
| Interview block | part of card HTML; fallback box of the same height | not rendered | `loadFailed` + «Спробувати ще раз» |
| Dialog chunk | button spinner after 150 ms | — | `loadFailed` |
| Email line | 20 px placeholder | not rendered (no letter) | `loadFailed` |
| Tasks, board | as 3.1 | as 3.1 | as 3.1 |

| Topic | Rule |
| --- | --- |
| Focus | 3.1 order. After success: new primary action, else status block |
| Announce | status line is `role="status"`; chip text is inside it, so it is read |
| Contrast | only existing `*-subtle` / `*-text` pairs; chips have icon + text; check both themes |
| Disabled | `aria-disabled` + visible reason on touch; never `disabled` |
| Speed | dialog opens on click with data already in the card; no extra request except letter text |
| Optimistic | schedule, change time, no-show, manual mark: update line at once, roll back with 3.1 toast. Results wait for the server |
| Bundle | card headroom is about 2 kB: every block in §1.1 rows 3–6 and every dialog is lazy. Reserve height to avoid layout shift |

## 8. Screenshots

| Screen | States | Roles |
| --- | --- | --- |
| Card «Співбесіда» | accepted, scheduled, pending, counter, started, started with request, no-show, on hold, cancelled, long name | Recruiter, Team Lead |
| Card «Поліграф» | with feedback, move back | Head Recruiter, Head HR, HR |
| Email line | every row of §3.1, manual dialog | Recruiter |
| Dialogs | all of §2, slot list with 3 rows and errors | by role |
| Tasks, board | every task kind; interview drops | Recruiter, Team Lead, Head Recruiter |
| Calendar | week, day, list, empty, error | Recruiter, Team Lead, HR |

Desktop 1440×900 and phone 390×844, light and dark. Team Lead phone shots first.

## 9. Нові тексти на погодження

Not approved. Recommended Ukrainian text.

| # | Place | Recommended text |
| --- | --- | --- |
| N1 | toasts after actions without a history line | «Час підтверджено» · «Пропозицію надіслано» · «Неявку зафіксовано» · «Лист поставлено в чергу» |
| N2 | chip after start | «Очікує результату» |
| N3 | line after 2nd candidate no-show | «Кандидат не зʼявився вдруге. Можна оформити відмову.» |
| N4 | menu, dialog title | «Повернути на етап «У тімліда»» |
| N5 | menu, dialog title | «Повернути на етап «Співбесіда»» |
| N6 | Head HR move back: dialog line and toast | «Після повернення кандидатура стане вам недоступна.» · «Кандидатуру повернуто на етап «Співбесіда»» |
| N7 | on-hold strip | «Вакансію призупинено. Запрошення й нагадування кандидату не надсилаються.» |
| N8 | cancelled strip | «Вакансію скасовано. Листи кандидату не надсилаються. Доступні лише неявка, «Не пройдено», відмова та самовідвід.» |
| N9 | ready-text heading | «Співбесіду скасовано — повідомте кандидата» |
| N10 | cancellation ready text (Q-246) | «Добрий день, {імʼя}! Співбесіду {дата} о {час} (за Києвом) скасовано.» |
| N11 | copy button | «Скопіювати» |
| N12 | copy result | «Текст скопійовано» |
| N13 | history rows | «Новий час підтверджено: {час}» · «Запропоновано інший час» · «Кандидат не зʼявився» / «Тімлід не зʼявився» · «Лист не надіслано» · «Повернуто на етап «{stage}»» |
| N14 | field | «Дата й час співбесіди» |
| N15 | field | «Тривалість, хв» |
| N16 | schedule consequence | «Кандидатура перейде на етап «Співбесіда».» · «Кандидат отримає запрошення на пошту.» (second line only when a letter can go) |
| N17 | change consequence | «Новий час діятиме одразу. Кандидат отримає лист.» |
| N18 | change with open request | «Запит тімліда на перенесення буде закрито.» |
| N19 | screening change | «Кандидат отримає лист із новими даними.» |
| N20 | comment field | «Коментар» (exists); hint «Його побачить інша сторона.» |
| N21 | request consequence | «До відповіді діє поточний час.» · «Запит не можна відкликати.» |
| N22 | accept counter | «Співбесіду буде перенесено на обраний час.» |
| N23 | field | «Відгук про співбесіду», hint «Бачать усі, хто має доступ до кандидатури, крім наступного тімліда.» |
| N24 | pass consequence | «Кандидатура перейде на етап «Поліграф».» |
| N25 | not pass consequence | «Кандидатуру буде закрито зі статусом «Відмова».» (exists for decline) · «Рішення можна скасувати протягом 5 секунд.» |
| N26 | no-show confirm | title «Зафіксувати: кандидат не зʼявився?» / «…тімлід не зʼявився?» · «Позначку не можна прибрати. Співбесіду треба буде призначити знову.» |
| N27 | move back consequence | «Співбесіду буде скасовано, незавершені листи не надійдуть.» · for «Поліграф»: «Результат співбесіди буде очищено, він залишиться в історії.» |
| N28 | on-behalf banner for result | «Ви вносите результат за тімліда {name}. В історії буде позначка «від імені тімліда».» |
| N29 | slot label | «Варіант {n}» |
| N30 | slot group | «Варіанти часу (до 3)» |
| N31 | add slot | «Додати варіант» |
| N32 | remove slot | «Прибрати варіант {n}» |
| N33 | slot announcements | «Додано варіант {n}» · «Варіант прибрано» |
| N34 | repeated slot | «Такий час уже є.» |
| N35 | empty slot | «Вкажіть дату й час.» |
| N36 | change after start | «Співбесіда вже почалася. Новий час можна призначити після позначки про неявку.» |
| N37 | letter in queue | «Лист надсилається» |
| N38 | change letter sent | «Лист про новий час надіслано» |
| N39 | email off | «Надсилання листів вимкнено. Надішліть запрошення вручну.» |
| N40 | date field | «Дата надсилання» |
| N41 | date error | «Оберіть дату від дня призначення до сьогодні.» |
| N42 | recorded task detail | «Співбесіду пройдено · {actor}» / «Співбесіду не пройдено · {actor}» |
| N43 | task button names | «Пройдено: {name}» · «Не пройдено: {name}» · «Підтвердити час: {name}» |
| N44 | calendar views and navigation | «Тиждень» · «День» · «Список» · «Сьогодні» · «Попередній період» · «Наступний період» |
| N45 | calendar states | «На цей тиждень подій немає» (from designer brief) · «На цей день подій немає» · «Не вдалося завантажити календар.» · «Показано перші 500 подій. Оберіть коротший період.» |
| N46 | calendar event | «Скринінг» · «Співбесіда» (exist) · «Завершено» · download error «Не вдалося завантажити файл.» |

## 10. Where D200 or ADR-025 does not work for the user

| # | Problem | Effect | Recommendation |
| --- | --- | --- | --- |
| P1 | Open request + meeting held at the old time (Q-247). Result is refused. A counter-proposal keeps the request open | Only ways out are false: a no-show, or a future slot for a meeting that already happened | Result or no-show closes the request (Q-247 a). Do this before build of B1c |
| P2 | Same guard on a cancelled vacancy: D200 (8) allows «Не пройдено», but the recruiter cannot answer the request there | «Не пройдено» is blocked; the request task never ends | As P1 |
| P3 | After the start a new time needs a no-show (D200 11). Also for a restored past time (Q-245) or a meeting broken by a technical fault | A false no-show enters statistics and can lead to «second no-show» | Allow «Змінити час» after start with a reason, or add a neutral «не відбулася» |
| P4 | No staff notifications until Phase 5 (D177). The Team Lead gets no task for a new or changed time | He misses the meeting or a direct change by the recruiter; RESCH-05 says he is notified | Add a Team Lead task «Нова співбесіда / новий час», or accept the risk and say it in the report |
| P5 | A link-only change sends subject «Співбесіду перенесено» and «Новий час» | Candidate thinks the time changed | Own subject for a link change: «Нове посилання на співбесіду · {компанія}» (not approved) |
| P6 | No email configured shows as «Немає email або згоди…» if the approved states are used alone | Recruiter corrects a candidate record that is correct | Approve N39 |
| P7 | Ready text after cancellation has no «told» mark | Strip stays until the old time passes | Accept for v1 |
| P8 | Calendar has no filters in 3.2 (API takes only a period) | Head Recruiter and Admin see all events mixed; the brief lists filters | Add type and «Лише мої» filters in C1b or later |
| P9 | HR rejects by mistake at «Поліграф»: only Head Recruiter or Admin can undo | HR must ask another role | Accept; matches the rights table |
