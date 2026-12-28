# Phase 3.1 — pipeline UX spec (NEW → IN_WORK → SUBMITTED_TO_TL, Team Lead decision, undo, board, tasks)

Source of behaviour: ADR-024 (§6, 7, 8, 11, 13, 14, 16 S8/S10/S12, 17), PRD D134/D138/D178/D179/D181/D182/D188/D189/D194/D195. Look: `design-system.md` v2, `glossary.md`. Where an older wireframe differs, this file wins (the three wireframes were aligned in the same change).
Status: **approved by the owner, D196 (2026-12-22, «все за реками»)**. Marks: **★** = new Ukrainian copy, approved D196 · **Open Ox** = question whose recommendation was approved D196, see §9. Reused keys are written without ★. Message keys live in `messages/uk.json`; namespaces: `applications.pipeline.*` (dialogs, toasts, errors), `candidates.board.*`, `dashboard.tasks.*`, `vacancies.team.*`, `candidates.history.events.*`.

## 0. Conventions

| Topic          | Rule                                                                                                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actions        | Shown only if `actions[]` from the server allows them (one source with the board and API). No permission → no button. State block (on hold, no Team Lead, window closed) → `aria-disabled` button + `DisabledReason` (tooltip, visible text on touch) |
| Dialogs        | Decisions = `ConfirmDialog` (AlertDialog); forms with fields = `Dialog`; both are bottom sheets below 768 px, confirm button last and full width, 48 px. Errors inline in the dialog (`role="alert"`), never only in a toast                          |
| Required data  | Asked at the moment of the action (Meet link at «Передати тімліду», reason at decline). Drop on the board opens the same dialog                                                                                                                       |
| Writes, errors | `expectedVersion` from the opened card; one `Idempotency-Key` per attempt (as `close-application-dialog.tsx`). One error set `applications.pipeline.error.*` (§2.9); reject/withdraw keep `candidates.close.error.*` (same D195 texts)                |
| Terms          | «Кандидатура» = application; «Відхилити» only for the Team Lead decision; «Відмова» = recruiter reject; «Перемістити до…» (glossary; the ADR's short «Перемістити»). Copy never mentions routing, interviews, emails, comments, archive screens       |

## 1. Candidate card — application action panel

### 1.1 Placement

The pipeline panel belongs to the **selected application** (a card can hold several), so it sits under the stepper, where `CandidateCloseActions` is today. The header keeps candidate-level actions only (Додати до вакансії, Редагувати, Перенести, Видалити, Поділитися, ⋯). The header «Перемістити до… ▾» of the old wireframe is removed; its role moves to the panel menu.

```
Desktop >= 768 (Recruiter owner, IN_WORK)                 Mobile 390 (TL, pending decision)
 (stepper ... В роботі ● ... )                             (stepper compact)
 ┌ status ───────────────────────────────────────────┐     ┌ status ─────────────────────────┐
 │ В роботі · Скринінг 13.11, 11:00 [Немає посилання Meet]│  │ Очікує вашого рішення · з 13.11 │
 │ [ Передати тімліду ]  [Відмова] [Самовідвід]  [⋯ Ще дії]│  │ Підсумок для тімліда (2 рядки…) │
 └───────────────────────────────────────────────────┘     └─────────────────────────────────┘
                                                           ┌ sticky bar 56, above bottom nav ┐
                                                           │ [ Відхилити ]   [ Прийняти ]    │
                                                           └─────────────────────────────────┘
```

- Status block = `role="group"` `aria-labelledby` the status line; it is a live region (`aria-live="polite"`) so a stage change is announced. Primary button first in DOM, then secondary, then `⋯`.
- Mobile: if the panel has a primary action (or the TL pair) it is mirrored in `StickyActionBar` (one button, or two equal; the in-flow copy is hidden below md, so no duplicate focus stops). `⋯` (44 px, label «Ще дії») opens `RowActionsSheet` titled «Дії з кандидатурою ★» with 48 px items, destructive last after a divider. No primary → reject/withdraw stay in flow as today (full-width pair).

### 1.2 Actions by role and state

| Viewer                           | NEW                                       | IN_WORK                                     | SUBMITTED_TO_TL, pending                                                 | SUBMITTED_TO_TL, accepted                         | REJECTED (not passed on)                        |
| -------------------------------- | ----------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- | ----------------------------------------------- |
| Recruiter, owner                 | **Взяти в роботу** · Відмова · Самовідвід | **Передати тімліду** · Відмова · Самовідвід | status «Очікує рішення тімліда» · Відмова · Самовідвід · ⋯ on-behalf (2) | status «Прийнято тімлідом» · Відмова · Самовідвід | status only (no undo after the 5 s)             |
| Recruiter, only sourcer          | read only, status line                    | same                                        | same                                                                     | same                                              | same                                            |
| Head Recruiter (vertical), Admin | as owner                                  | as owner                                    | as owner + ⋯ «Повернути на етап «В роботі»»                              | same as pending                                   | **Скасувати відмову** (≤ 7 days, §2.8)          |
| Team Lead of the vacancy         | not visible (404)                         | not visible                                 | **Прийняти** · Відхилити (equal width on mobile)                         | status «Прийнято тімлідом · {date}», no buttons   | status; 5 s «Скасувати» toast after own decline |
| HR, Head HR                      | no panel                                  | no panel                                    | no panel (read access only after POLYGRAPH)                              | no panel                                          | no panel                                        |
| Finance                          | card is 404                               | —                                           | —                                                                        | —                                                 | —                                               |

`⋯ Ще дії` order (desktop shows it when it has items; Phase 2 buttons Відмова/Самовідвід stay inline on desktop and are the last two items in the mobile sheet):

| #   | Item                              | Who                         | Key                                         |
| --- | --------------------------------- | --------------------------- | ------------------------------------------- |
| 1   | Зафіксувати: тімлід прийняв ★     | Rec owner, HREC, Admin      | `applications.pipeline.menu.onBehalfAccept` |
| 2   | Зафіксувати: тімлід відхилив ★    | same                        | `…menu.onBehalfDecline`                     |
| 3   | Повернути на етап «В роботі» ★    | HREC, Admin                 | `…menu.moveBack`                            |
| —   | divider                           |                             |                                             |
| 4   | Відмова · 5 Самовідвід (existing) | per `canReject/canWithdraw` | `candidates.close.reject`, `.withdraw`      |

State blocks (button stays, `aria-disabled`; reject, withdraw, move back, undo stay enabled, D182):

| Case                                                                                                          | Reason text ★ (key `…pipeline.blocked.*`)                                                                               |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Vacancy `ON_HOLD`                                                                                             | «Вакансію призупинено. Просувати кандидатів можна після її відновлення.»                                                |
| Vacancy `FILLED`/`CANCELLED`                                                                                  | «Вакансію закрито. Просувати кандидатів не можна.»                                                                      |
| No Team Lead (submit only)                                                                                    | «У вакансії немає тімліда. Призначте тімліда у вакансії.» (+ link «До вакансії» for roles with `vacancy.team_lead.set`) |
| Another recruiter's application (D198; a line of text, no button; only if the viewer's role holds the action) | «Кандидатуру веде {owner}. Просувати її може лише відповідальний рекрутер.» (`otherOwner`)                              |

### 1.3 Status line (sub-state), one line, `text-sm`, never repeats the stage chip

| State                            | Text (`applications.pipeline.status.*`) ★                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| NEW                              | «Новий · ще не в роботі»                                                                                                 |
| IN_WORK                          | «В роботі · скринінг {at, date, ::dd.MM, HH:mm}» + chip «Немає посилання Meet» (warning-subtle, icon `link-2-off`)       |
| SUBMITTED, pending               | Rec: «Очікує рішення тімліда: {name}» · TL: «Очікує вашого рішення» (+ red-soft «Прострочено» when reminder date passed) |
| SUBMITTED, accepted              | «Прийнято тімлідом · {date}» / on behalf: «Прийнято від імені тімліда · {date}»                                          |
| REJECTED within 5 s (decider)    | «Відмову зафіксовано» + inline button «Скасувати» (Open O7)                                                              |
| REJECTED within 7 d (HREC/Admin) | «Відмова · можна скасувати до {date}»                                                                                    |

### 1.4 Timeline (Історія) rows — `candidates.history.events.*` ★

| Event (`via`)                     | Text                                                                                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| START_SCREENING                   | «Взято в роботу · скринінг {at}»                                                                                                                                                                                                  |
| SUBMIT_TO_TL                      | «Передано тімліду»                                                                                                                                                                                                                |
| `tl_accepted`                     | «Тімлід прийняв кандидата» (+ «від імені тімліда» chip when `onBehalf`, actor = the recorder); audit viewer label «Рішення тімліда: прийнято» (D196)                                                                              |
| TL_DECLINE                        | «Тімлід відхилив кандидата» + reason label (comment never shown, §7 ADR)                                                                                                                                                          |
| MOVE_BACK                         | «Повернуто на етап «В роботі»»                                                                                                                                                                                                    |
| UNDO_REJECT                       | «Відмову скасовано»                                                                                                                                                                                                               |
| `interview.scheduled/completed`   | «Скринінг-дзвінок {at}» / «Скринінг проведено» (notes and summary never in the feed)                                                                                                                                              |
| `handed_over`, `handover_revoked` | not rendered in 3.1 (Open O9)                                                                                                                                                                                                     |
| `vacancy_changed` (D199)          | «Переведено з вакансії {from} на вакансію {to}»; one readable number: «Переведено з вакансії {from}» or «Переведено на вакансію {to}»; none: «Переведено на іншу вакансію». Audit label «Кандидатуру переведено на іншу вакансію» |

## 2. Dialogs

### 2.1 Overview

| Dialog                  | Type                   | Opener / data-attr             | Fields                                                           | Confirm (tone)                | Success toast                                                   |
| ----------------------- | ---------------------- | ------------------------------ | ---------------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------- |
| Взяти в роботу          | Dialog                 | `data-card-action="start"`     | call time (required), Meet link (optional)                       | «Взяти в роботу» (primary)    | «Кандидата взято в роботу» ★                                    |
| Передати тімліду        | Dialog                 | `data-card-action="submit"`    | Meet link (required), screening notes, summary for TL (required) | «Передати тімліду» (primary)  | «Кандидата передано тімліду» ★ + desc «{name} · очікує рішення» |
| Прийняти                | ConfirmDialog          | `data-card-action="accept"`    | —                                                                | «Прийняти» (primary)          | «Кандидата прийнято» ★                                          |
| Відхилити               | ConfirmDialog          | `data-card-action="decline"`   | reason (3), comment (500)                                        | «Відхилити» (destructive)     | «Кандидата відхилено» + «Скасувати» 5 s ★                       |
| Відмова / Самовідвід    | ConfirmDialog (exists) | `data-close-action`            | as Phase 2                                                       | as Phase 2                    | as Phase 2 (`rejected`, `withdrawn`)                            |
| Повернути на етап       | ConfirmDialog          | `data-card-action="move-back"` | comment (required, 500)                                          | «Повернути» (neutral)         | «Кандидатуру повернуто на етап «В роботі»» ★                    |
| Скасувати відмову (7 d) | ConfirmDialog          | `data-card-action="undo"`      | comment (optional, 500)                                          | «Скасувати відмову» (neutral) | «Відмову скасовано» ★                                           |

All titles carry the candidate name as description (`clampDescription`, 3 lines, `title` attr). All consequence lists are `<ul>` (as `ConfirmDialog`).

### 2.2 Взяти в роботу (T04) — `applications.pipeline.start.*` ★

| Key           | Copy                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `title`       | «Взяти в роботу»                                                                                                           |
| `scheduledAt` | «Дата й час скринінгу» (required; one `datetime-local` Input, 16 px; hint «За київським часом»)                            |
| `meetUrl`     | «Посилання Google Meet» (`MeetLinkInput`, optional; hint «Можна додати пізніше, але без нього не вийде передати тімліду.») |
| `consequence` | «Кандидатура перейде на етап «В роботі».» · «Скринінг зʼявиться в історії.»                                                |
| `needTime`    | «Вкажіть дату й час скринінгу»                                                                                             |
| `confirm`     | «Взяти в роботу»                                                                                                           |

### 2.3 Передати тімліду (T05) — `applications.pipeline.submit.*` ★

```
Передати тімліду                                   [×]
Андрій Мельник
Тімлід  (ВП) Василь Петренко · П0           ← read-only, frozen at submit
Посилання Google Meet *   [https://meet.google.com/abc-defg-hij] [✓ Відкрити ↗]
Нотатки зі скринінгу *    [textarea]                          0/2000
Підсумок для тімліда *    [textarea]                          0/500
 ● Кандидатура перейде на етап «У тімліда».
 ● Нагадаємо тімліду через 2 робочі дні.        ← remind date, PIPE-09
                              [Скасувати] [Передати тімліду]
```

| Key                        | Copy                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `teamLead`                 | «Тімлід»                                                                                                                      |
| `meetUrl`                  | «Посилання Google Meet» · error (MeetLinkInput) «Вставте посилання у форматі https://meet.google.com/abc-defg-hij»            |
| `meetRequired`             | «Додайте посилання Google Meet, щоб передати тімліду.» (409 `MEET_LINK_REQUIRED`, shown under the field)                      |
| `notes`, `summary`         | «Нотатки зі скринінгу», «Підсумок для тімліда»; hint under both: «Бачать усі, хто має доступ до кандидатури, зокрема тімлід.» |
| `consequence`              | «Кандидатура перейде на етап «У тімліда».» · «Нагадаємо тімліду, якщо він не відповість протягом 2 робочих днів.»             |
| `needNotes`, `needSummary` | «Додайте нотатки зі скринінгу», «Додайте підсумок для тімліда»                                                                |
| `confirm`                  | «Передати тімліду»                                                                                                            |

Focus on open: first empty required field (Meet link if empty, else notes). Blocked confirm shows the first blocker via `blockedReason` (existing pattern).

### 2.4 Прийняти / Відхилити (T06/T07) and on-behalf — `applications.pipeline.accept.*`, `.decline.*` ★

| Key                                        | Copy                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accept.title`                             | «Прийняти кандидата?»                                                                                                                                   |
| `accept.consequence`                       | «Кандидатура залишиться на етапі «У тімліда» з позначкою «Прийнято тімлідом».» · «Рекрутер побачить ваше рішення в історії.»                            |
| `decline.title`                            | «Відхилити кандидата?»                                                                                                                                  |
| `decline.reason`                           | «Причина відмови» — options (glossary): «Профіль не підійшов тімліду» (default), «Невідповідність зарплатних очікувань», «Інше (коментар обовʼязковий)» |
| `decline.comment`                          | «Коментар» (500; required only for «Інше»; error «Додайте коментар»)                                                                                    |
| `decline.consequence`                      | «Кандидатуру буде закрито зі статусом «Відмова».» · «Рішення можна скасувати протягом 5 секунд після підтвердження.»                                    |
| `onBehalf.banner` (Alert info)             | «Ви фіксуєте рішення за тімліда ({name}). В історії буде позначка «від імені тімліда».»                                                                 |
| `onBehalf.accept.title` / `.confirm`       | «Зафіксувати: тімлід прийняв?» / «Зафіксувати рішення»                                                                                                  |
| `onBehalf.decline.title` / `.confirm`      | «Зафіксувати: тімлід відхилив?» / «Зафіксувати відмову»                                                                                                 |
| `onBehalf.accepted` / `.declined` (toasts) | «Прийняття зафіксовано» / «Відмову тімліда зафіксовано» (decline keeps the 5 s «Скасувати»)                                                             |

The banner is the first element in the dialog body (read before the fields); reason list for the on-behalf decline is the same three.

### 2.5 5-second undo toast (T07 → T29)

| Step | Behaviour                                                                                                                                                                                                                                                                                                                                      |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Confirm → dialog closes on 200; `toast.success('Кандидата відхилено', { description: 'Скасувати можна протягом 5 секунд.', action: { label: 'Скасувати', … }, duration: 5000, id: 'undo:{applicationId}' })`. Duration is explicit: toasts with an action are persistent by default (`lib/toast.ts`)                                           |
| 2    | Sonner pauses on hover/focus and a hidden tab. No countdown bar (no motion, no extra announcements). Toast keeps the version returned by the decline response                                                                                                                                                                                  |
| 3    | Click → same `id` replaced by info «Скасовуємо…» → success «Відмову скасовано» + desc «Кандидатура знову на етапі «У тімліда»»; card refetches (`['application',id]`, `['applications','board']`, `['tasks','me']`)                                                                                                                            |
| 4    | No click in 5 s → client calls `POST /handover` silently, no UI. Failure is ignored (cron backstop, ADR §6)                                                                                                                                                                                                                                    |
| 5    | Errors replace the toast (error tone, 8 s): `UNDO_WINDOW_EXPIRED` «Час для скасування минув.» · `PASSED_ON_TO_NEXT_TL` «Кандидата вже передано наступному тімліду. Скасувати відмову не можна.» · `ACTIVE_APPLICATION_IN_GROUP` «Кандидат уже має активну кандидатуру на цю посаду. Скасувати відмову не можна.» · D195 network/rate/MFA texts |

Keyboard: while the decline dialog is open the toast is not reachable (focus trap); after it closes focus returns to the status block (§6), the toast action is the next Tab stop in Sonner's region (Alt+T focuses the region). The 5 s limit is short for WCAG 2.2.1, so the inline button in §1.3 is recommended (Open O7).

### 2.6 Відмова / Самовідвід at later stages (T23/T24)

Phase 2 dialog unchanged: same fields and keys (`candidates.close.*`), `stale`/`gone` retire it, consequence «Кандидатуру на вакансію «{vacancy}» буде закрито.» The archive sentence of glossary §8 waits for Phase 5 (Open O11). At `SUBMITTED_TO_TL` add one consequence line ★ (`candidates.close.consequenceDecision`): «Рішення тімліда й нагадування буде скасовано.»

### 2.7 Повернути на етап «В роботі» (T25) — `applications.pipeline.moveBack.*` ★

| Key           | Copy                                                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | «Повернути на етап «В роботі»?»                                                                                                   |
| `consequence` | «Кандидатура повернеться з етапу «У тімліда» на етап «В роботі».» · «Рішення тімліда (якщо воно є) і нагадування буде скасовано.» |
| `comment`     | «Причина повернення» (required, 500, counter) · `needComment` «Вкажіть причину повернення»                                        |
| `confirm`     | «Повернути»                                                                                                                       |

### 2.8 Скасувати відмову, 7 days (T29) — `applications.pipeline.undo.*` ★

| Key                        | Copy                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `title`                    | «Скасувати відмову?»                                                                                               |
| `consequence`              | «Кандидатура повернеться на етап «{stage}» і знову стане активною.» · «Скасувати відмову можна до {date} включно.» |
| `comment`                  | «Коментар» (optional)                                                                                              |
| `confirm`                  | «Скасувати відмову»                                                                                                |
| `expired` (DisabledReason) | «Скасувати відмову можна протягом 7 днів. Цей строк минув {date}.»                                                 |
| `groupBusy` (inline)       | «Кандидат уже має активну кандидатуру на цю посаду. Скасувати відмову не можна.»                                   |

Shown only for REJECTED with `routed = false` (never for WITHDRAWN or system reasons). Date = Kyiv day 7 (rejected 11.01.2027 → «до 18.01.2027 включно»).

### 2.9 Shared errors — `applications.pipeline.error.*` (D195 texts exact)

| Key                                 | Copy                                                                             | Source                           |
| ----------------------------------- | -------------------------------------------------------------------------------- | -------------------------------- |
| `network`                           | «Немає зʼєднання. Спробуйте ще раз.»                                             | D195 #1                          |
| `rateLimited`                       | «Забагато дій. Спробуйте за хвилину.»                                            | D195 #2                          |
| `mfaRequired`                       | «Для цієї дії потрібен код підтвердження. Підтвердьте вхід і повторіть.»         | D195 #3                          |
| `loadFailed`                        | «Не вдалося відкрити вікно. Оновіть сторінку.»                                   | D195 #4 (`LazyDialog` fallback)  |
| `stale`                             | «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»              | = `candidates.close.error.stale` |
| `gone`                              | «Кандидатури вже немає або вона недоступна.»                                     | existing                         |
| `keyConflict`                       | «Запит уже виконувався з іншими даними. Закрийте діалог і відкрийте його знову.» | existing                         |
| `forbidden` ★                       | «У вас немає права виконати цю дію.»                                             | new                              |
| `invalid` ★                         | «Перевірте заповнені поля.»                                                      | new                              |
| `failed` ★                          | «Не вдалося виконати дію. Спробуйте ще раз.»                                     | new                              |
| `onHold`, `notOpen`, `noTeamLead` ★ | the three texts of §1.2 «State blocks»                                           | 409 mapping                      |

`stale|forbidden|gone|mfaRequired` retire the dialog after refreshing the card (as Phase 2); `network|failed|rateLimited` keep it open with the button re-enabled.

## 3. Board `/candidates/board`

### 3.1 Layout

```
Кандидати                                                        [+ Додати кандидата]
[ Таблиця ][ ▦ Канбан ]    ← two links (server), aria-current="page", nav «Вигляд списку»
[Вертикаль: Гемблінг ▾] [Вакансія: Усі ▾] [ ◯ Лише мої ]  [Скинути фільтри]      Оновлено 14:05 [↻]
┌ ◦ Новий 6 ──┐┌ ◦ В роботі 8 ┐┌ ◦ У тімліда 4┐┌ ◦ Співбесіда 0┐ ... Поліграф · Офер · Випробування
│ ┌─────────┐ ││ ┌──────────┐ ││ ┌──────────┐ ││ Немає        │
│ │(АМ) Андрій Мельник  [⋯]│ ││              ││ кандидатів   │      col w 304, gap 12, card gap 8
│ │V-0009 · Медіабаєр — FB │ ││ card min-h 96, radius 12, 12 px padding
│ │Скринінг 13.11, 11:00   │ ││
│ │(ОК) · 3 дн.            │ ││
│ └─────────┘ │ │ [Показати ще]│
```

| Topic         | Spec                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Columns       | `NEW … PROBATION` (7). Role scope as S-03: Rec/HREC/Admin all 7; TL from «У тімліда»; HR/Head HR Поліграф·Офер·Випробування (empty until 3.4). Stages not built yet render read-only, no drop. «Найнято» is not a column in 3.1 (Open O2). Finance: 404                                                                                                                                                          |
| Header        | neutral surface (design-system §8.3), 6 px stage dot + icon + label + count pill. Label `nowrap`, ellipsis + `title`. Count: `{n}` tabular; 0 → «0»; ≥ 1001 returned → «1000+» (`aria-label` «Новий: понад 1000») ★ `board.countOver`                                                                                                                                                                            |
| Vertical      | required, URL `?vertical=`. One allowed → static text «Вашій ролі доступна лише ця вертикаль.» (existing). Several → Select; default = URL, else last used, else first by name (Open O10). Changing it resets vacancy                                                                                                                                                                                            |
| Filters       | Вакансія (combobox, only vacancies of the vertical the viewer can see), «Лише мої» (switch, owner or sourcer; hidden for TL, whose scope is always own). No position filter. Active filters = chips + «Скинути фільтри» (existing keys). URL-synced                                                                                                                                                              |
| Card content  | Avatar 32 + name (2 lines, `anywhere`) · `⋯`; line 2 vacancy `{number} · {title}` (1 line, `title`); line 3 sub-state (§1.3 short form); line 4 owner avatar (tooltip name) + time in stage («3 дн.», «щойно»). No contacts, no source, no salary. Rec/HREC/Admin: + Team Lead name `П0` in line 2 suffix; TL: no TL name (own). TL pending cards add footer `[Відхилити] [Прийняти]` (32 px desktop, 44 coarse) |
| Card = link   | Whole card navigates to `/candidates/{id}?application={applicationId}` (no drawer in 3.1, Open O3)                                                                                                                                                                                                                                                                                                               |
| Paging        | 20 per page, «Показати ще» at column bottom (existing `candidates.list.loadMore`); focus moves to the first new card, `role="status"` announces «Завантажено ще {count}» ★. No virtualization; after 200 cards in a column show hint «Показано {count}. Уточніть фільтри.» ★                                                                                                                                     |
| Stale/refresh | Until the change feed (S11): refetch on window focus and after every mutation; «Оновлено {time}» + «Оновити» button (44 px coarse)                                                                                                                                                                                                                                                                               |

### 3.2 Drag, menu, keyboard, touch

| Topic                           | Spec                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intent loading                  | dnd-kit (`import()`) on first `pointerdown`/`focus` inside a column, never initial. Until loaded the `⋯` menu already works                                                                                                                                                                                                                                                                                                                                                             |
| Allowed targets                 | From `actions[]` only: NEW→IN_WORK (start), IN_WORK→SUBMITTED (submit), SUBMITTED→IN_WORK (move back, HREC/Admin). TL cards are not draggable (decision by buttons). Reject/withdraw are not drop zones (Open O4)                                                                                                                                                                                                                                                                       |
| While dragging                  | Allowed column: 2 px dashed `--brand` outline. Others: 50 % opacity, `not-allowed`; hover shows the reason chip (below). Drag overlay follows the pointer, original stays as 50 % ghost                                                                                                                                                                                                                                                                                                 |
| Drop                            | Opens the dialog of §2 with the card ghosted in the target column. Cancel/Esc → ghost vanishes, card unchanged (instant under reduced motion). Confirm → pending in the dialog (spinner after 150 ms) → 200: dialog closes, card in the target with final data; error: inline in the dialog; 409 `STALE_STATE`: dialog retires, toast «Етап уже змінився. Оновили дошку.», board refetch                                                                                                |
| Reason chips ★ (`board.drop.*`) | not adjacent «Можна перемістити лише на сусідній етап.» · back «Повертати кандидатів назад може лише керівник рекрутингу.» · built-later «На цей етап кандидатів поки не можна переміщувати.» · TL «Рішення — кнопками «Прийняти» і «Відхилити».» · other owner «Кандидата веде інший рекрутер.» · vacancy state = the §1.2 texts                                                                                                                                                       |
| Menu                            | Each card `⋯` (button «Перемістити до…», aria-label «Перемістити до… · {name}», 44 coarse), also key `m` on a focused card. Items = target stage names for allowed moves; disabled targets with `DisabledReason`; TL menu heading «Рішення» with Прийняти/Відхилити. Desktop `DropdownMenu`, phone `RowActionsSheet` (48 px)                                                                                                                                                            |
| Keyboard DnD                    | Space/Enter pick up, ←/→ column, Space drop (opens dialog), Esc cancel. Announcements ★ (`board.dnd.*`): pickup «Підхоплено кандидата {name}. Етап «{stage}». Стрілки — вибір колонки, пропуск — покласти, Esc — скасувати.» · over allowed «Колонка «{stage}»: можна покласти, відкриється вікно «{action}».» · over forbidden «Колонка «{stage}»: {reason}» · drop «Відкрито вікно «{action}» для {name}.» · cancel «Переміщення скасовано. Кандидата повернуто в колонку «{stage}».» |
| Focus                           | Card order = DOM order, column by column; each column is `role="region"` `aria-labelledby` header, cards in `<ul>`. Tab stops per card: link, `⋯` (and TL buttons). Return focus: dialog closed by cancel → the card; success → the card in its new column (id lookup), if gone → the column header                                                                                                                                                                                     |

### 3.3 Mobile 390

```
Кандидати                           [+]
[ Таблиця | Канбан ]  [Вертикаль ▾] [Фільтри (1)]
┌ tabs: Новий 6 · В роботі 8 · У тімліда 4 · Співбесіда 0 ›  (scroll, selected scrolled into view)
│ ┌────────────────────────────┐
│ │(АМ) Андрій Мельник      [⋯]│ 100% width, tap = card, ⋯ = «Перемістити до…» sheet
│ │V-0009 · Медіабаєр — FB     │
│ │Скринінг 13.11, 11:00 · 3 дн.│
│ └────────────────────────────┘
│ [ Показати ще ]
```

Tabs: `role="tablist"` (existing `Tabs`), arrows move, URL `?stage=`; tab label = stage + count, never wraps (`nowrap`, 44 px); active tab text + 2 px underline (not color alone). Vacancy/«Лише мої» live in the «Фільтри» sheet (existing `candidates-filters-sheet` pattern); vertical stays visible. No drag on touch. TL pending cards keep the two 44 px buttons; tapping opens the §2.4 dialog as a bottom sheet.

### 3.4 States

| State                                    | Spec                                                                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading                                  | Server-rendered columns; fallback skeleton = 7 columns × 3 cards (mobile: tabs + 4 cards), same boxes, appears after 150 ms, no shimmer                           |
| Empty board                              | «У вертикалі «{vertical}» ще немає кандидатур» ★ + «Додати кандидата» (only with `candidate.create`)                                                              |
| Empty column                             | «Немає кандидатів» (centered, muted, no dashed zone unless dragging)                                                                                              |
| Filtered empty                           | `candidates.list.filteredEmpty` + «Скинути фільтри»                                                                                                               |
| Board error                              | `candidates.list.loadFailed` + «Спробувати ще раз» (keeps URL filters); 429 `candidates.list.rateLimited`                                                         |
| Column page error                        | inline in the column: «Не вдалося завантажити. Спробувати ще раз.» button; other columns stay                                                                     |
| Stale (refetch failed, old data visible) | Alert warning above the columns: «Не вдалося оновити дошку. Показано дані від {time}.» ★ + «Спробувати ще раз»; cards stay actionable, a 409 handles any conflict |
| Mutation rollback                        | toast error (8 s) with the §2.9 text; card back in the source column                                                                                              |

## 4. «Мої задачі» (home block)

Block on `/home` (server prefetch, key `['tasks','me']`), 5 cols desktop, first block on mobile. Header «Мої задачі ({count})» (`dashboard.tasks.title`; count 0 hides the number; cap 99 → «99+»). Hidden (absent, not empty) for HR, Head HR, Finance. Rows sorted overdue first, then oldest. 5 rows shown + «Показати ще» (+10 in place, no request; arms are LIMIT 50) ★ (Open O12). Row = status icon in a stage-tinted circle (not a checkbox), title `text-sm` 500, «{candidate} · {vacancy}» `text-xs` muted (1 line, ellipsis + `title`), right side date or red «Прострочено» + clock icon. Whole row is a link to the card (`?application=`).

| Role                      | Kind (`dashboard.tasks.kind.*`) ★ | Row text                                                                                | Right side                                                         | Click                                                                            |
| ------------------------- | --------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Team Lead                 | «Рішення по кандидату»            | «Рішення по кандидату» · candidate · vacancy · recruiter summary (2 lines, mobile only) | «Передано {date}»; overdue: «Прострочено» (`tl_remind_on ≤ today`) | card; **mobile** adds `[Відхилити] [Прийняти]` (44 px, open §2.4 dialogs lazily) |
| Team Lead                 | «Зафіксовано за вас»              | «Зафіксовано за вас» · «{Прийнято\|Відхилено} · {actor}» · candidate                    | «{date}» (kept 3 days)                                             | card; no actions                                                                 |
| Recruiter, Head Recruiter | «Почніть скринінг»                | candidate · vacancy (own NEW)                                                           | «З {date}»                                                         | card (opens panel)                                                               |
| Recruiter, Head Recruiter | «Передайте тімліду»               | candidate · vacancy + chip «Немає посилання Meet» when missing                          | «Скринінг {date}»                                                  | card                                                                             |
| Head Recruiter, Admin     | «Тімлід не відповів»              | «Тімлід {name} не відповів» · candidate · vacancy                                       | «З {date}» (red when `tl_escalate_on ≤ today`)                     | card (on-behalf, move back in ⋯)                                                 |

States: loading = 4 rows (circle + 2 lines); empty «Усе зроблено. Нових задач немає.» (check in green-soft circle, existing wireframe copy); error «Не вдалося завантажити задачі.» + «Спробувати ще раз», other blocks unaffected; 99+ → «99+», `aria-label` «Мої задачі: понад 99». A row disappears when its action is done (refetch on mutation); focus then goes to the next row, else the block heading (`tabindex=-1`). The TL mobile buttons carry `aria-label` «Прийняти кандидата {name}» / «Відхилити кандидата {name}». No checkbox, no tabs, no «Додати задачу» (Phase 5).

## 5. Vacancy: change and remove the Team Lead (D189, D134)

The Phase 2 dialog says «Тімліда можна призначити лише один раз…» (`vacancies.team.teamLeadDialog.note`). That sentence is now false: replace it (★ `vacancies.team.teamLeadDialog.noteChange`: «Тімліда не можна змінити, поки є кандидатури на етапах від «У тімліда» до «Офер». Кандидатури на етапах «Новий», «В роботі» і «Випробування» перейдуть до нового тімліда разом із вакансією.»).

```
Команда                                         (vacancy card, permission vacancy.team_lead.set)
Тімлід  (ВП) Василь Петренко · П0   [Змінити] [Прибрати]
Blocked:  [Змінити]   ← aria-disabled
 ⓘ Не можна змінити тімліда: 3 кандидатури вже передано тімліду або далі. Спершу завершіть їх чи відмовте.  [Показати кандидатури]
```

| State / dialog        | Copy ★ (`vacancies.team.*`)                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Buttons               | «Змінити» (`changeTeamLead`), «Прибрати» (`remove`, existing). Visible only with the permission; icon-less text buttons, 44 px coarse; aria-labels «Змінити тімліда вакансії {number}» / «Прибрати тімліда вакансії {number}»                                                                                                                                                                                                  |
| Change dialog         | title «Змінити тімліда» · list «Тімліди вертикалі «{vertical}»» (existing list, `П{priority}`, current one marked «Поточний») · consequence «{count, plural, one {# кандидатуру} few {# кандидатури} many {# кандидатур} other {# кандидатури}} на етапах «Новий», «В роботі» і «Випробування» буде передано новому тімліду.» (hidden when 0) · confirm «Змінити тімліда» · toast «Тімліда змінено» · desc `{number} · {name}` |
| Remove dialog         | title «Прибрати тімліда?» · «Вакансія стане «Вакансією від рекрутера» і не потрапить до розподілу, доки тімліда не призначено.» (= existing `teamLeadHint`) · confirm «Прибрати» (destructive) · toast «Тімліда прибрано»                                                                                                                                                                                                      |
| Blocked (change)      | `DisabledReason`: «Не можна змінити тімліда: {count, plural, one {# кандидатуру передано} few {# кандидатури передано} many {# кандидатур передано} other {# кандидатури передано}} тімліду або далі. Спершу завершіть їх чи відмовте.» + link «Показати кандидатури» → `/candidates/board?vertical=…&vacancy=…`                                                                                                               |
| Blocked (remove)      | «Не можна прибрати тімліда: у вакансії є {count, plural, one {# активна кандидатура} few {# активні кандидатури} many {# активних кандидатур} other {# активної кандидатури}}. Спершу завершіть їх чи відмовте.» (Open O13 for NEW/IN_WORK)                                                                                                                                                                                    |
| Server 409 in dialog  | `TEAM_LEAD_CHANGE_BLOCKED` / `TEAM_LEAD_REMOVE_BLOCKED` → same text inline, card refreshed, dialog retired. Other errors: §2.9 set. «Тімліда немає» for T05 = `noTeamLead` (§1.2)                                                                                                                                                                                                                                              |
| Position guard (D134) | Not specified in the ADR text for the UI: the position select on vacancy edit shows `DisabledReason` when applications exist (Open O14)                                                                                                                                                                                                                                                                                        |

## 6. Cross-cutting: focus, aria, contrast, motion, long data

| Area         | Focus order and return                                                                                                                                                                                               | Aria                                                                                                                                                             | Long names, counts                                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card panel   | stepper → status → primary → secondary → ⋯. Dialog closed: focus the opener (`data-card-action`); after success the opener usually disappears → new primary action, else the status block (`tabindex=-1`), else `h1` | status `aria-live="polite"`; buttons name = visible text; `⋯` «Ще дії»; sticky bar `aria-label` «Дії з кандидатурою»                                             | 200-char vacancy title: status/chips `anywhere`, buttons wrap (`ConfirmDialog` `actionClass`); «Профіль не підійшов тімліду» in 390 Select: ellipsis + list wraps 2 lines |
| Dialogs      | open: first invalid/empty field (forms) or Cancel→confirm per `ConfirmDialog` (`focusConfirm` for accept only); Tab trap; Esc closes unless pending; return as above                                                 | title = dialog name; description = candidate; blocker via `aria-describedby` (existing); banner `role="note"`; counters `form.counterSr`                         | name 3-line clamp + `title`; textareas 16 px on mobile; error text 3 lines never shifts footer                                                                            |
| Board        | filters → column 1 header → its cards → «Показати ще» → column 2…; mobile: filters → tabs → cards                                                                                                                    | columns `region`, count in header label, cards `<li>` with link name «{name}, {vacancy}, {stage}, {sub-state}»; menu trigger as §3.2; live region «Етап змінено» | name 2 lines then ellipsis + `title`; counts 0 / 1 / 6 / 1 284 shown as «1 284» (NBSP) up to 1000, then «1000+»; header never wraps; «Випробування» fits 390 tab          |
| Tasks        | heading → rows (links) → «Показати ще»; after action: next row / heading                                                                                                                                             | heading `h2` with count; list `<ul>`; overdue = icon + text, not color only                                                                                      | «{candidate} · {vacancy}» 1 line ellipsis + `title`; 0 → empty state; 99+ cap                                                                                             |
| Vacancy team | Змінити → dialog (first list option) → return to «Змінити»; blocked reason is `aria-describedby`                                                                                                                     | disabled = `aria-disabled`, reason visible on touch                                                                                                              | TL name + vertical wrap; duplicate names disambiguated by `П{n}` and vertical                                                                                             |

Contrast: only existing tokens (`*-subtle`/`*-text` pairs already audited in both themes); new chips «Немає посилання Meet» (warning), «Прострочено» (error), «від імені тімліда» (info). Focus ring 2 px `--ring` everywhere; drop outline `--brand` ≥ 3:1 on `--surface-muted` in both themes (check in screenshots). Reduced motion: no card fly, no drag-overlay easing beyond pointer follow, ghost appears/vanishes instantly, dialogs fade only, Sonner already drops motion. Touch: all targets 44 px, no hover-only controls, sticky bar clears bottom nav and toasts (`--sticky-bar-bottom`).

## 7. Loading and budgets

| Item                      | Eager (server HTML / initial JS)                                                                                    | Lazy                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card (185000 B)           | action panel server-rendered from `actions[]`; tiny client island for click → `openDialog`, sticky bar; status line | every dialog `lazy()` inside `LazyDialog`; `⋯` menu via `DeferredMenu`; `RowActionsSheet`; toast runtime; `MeetLinkInput` regex shared from the schema (no new dependency) |
| Board (180000 B)          | columns, headers, cards, filters, tab list as server markup; counts; `Tabs` client only on mobile                   | dnd-kit on first pointer/focus intent; dialogs (shared with the card); menu/sheet; filter Sheet; toast; «Показати ще» pages                                                |
| `/candidates` (no growth) | the two-link view switch is server markup in `candidates/layout.tsx`; no client code added                          | —                                                                                                                                                                          |
| Home (180000 B)           | tasks block server-rendered and hydrated; rows are links                                                            | TL decision dialogs on mobile (on first tap); «Показати ще» is local                                                                                                       |
| Vacancy card              | buttons + reasons server-rendered                                                                                   | change/remove dialogs, picker list                                                                                                                                         |

Measure in S1 (shell baseline of `/candidates/board`); if the shell leaves under 8 kB, drop drag and keep the menu only (ADR §13) — the panel, menu, tabs and dialogs in this spec do not depend on drag.

## 8. Screenshots per slice

Fixed clock, seeded Ukrainian data, animations off, PNG name `<NN>-<role>-<screen>-<state>-<viewport>-<theme>.png`. Viewports D = 1440×900, M = 390×844; themes L/D. Roles: ADM Admin, HRC Head Recruiter, REC recruiter1.gambling (owner), SRC recruiter2.gambling (sourcer only), TL vasyl.tl, HR hr, FIN finance.

| Slice       | Screen / state                                                                                                                                                                                         | Roles                                        | Viewports × themes                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | -------------------------------------------------------------- |
| S8 card     | NEW, IN_WORK (with and without Meet), SUBMITTED pending, SUBMITTED accepted (normal and on behalf), REJECTED within 7 d, REJECTED expired                                                              | REC, HRC, ADM (REJECTED: HRC)                | D+M × L+D                                                      |
| S8 card     | SUBMITTED pending as TL (mobile sticky pair), accepted, TL on a NEW application (404)                                                                                                                  | TL                                           | D+M × L+D                                                      |
| S8 card     | read-only status only (SRC), no panel (HR), 404 (FIN)                                                                                                                                                  | SRC, HR, FIN                                 | D × L; M × L                                                   |
| S8 dialogs  | start, submit (empty, filled, Meet error, blocked confirm), accept, accept on behalf, decline (default, «Інше» without comment), decline on behalf, move back, undo 7 d, reject at SUBMITTED, withdraw | REC / HRC / TL as applicable                 | D × L+D; M × L+D (submit, decline, on behalf: both)            |
| S8 states   | undo toast visible (D and M, over sticky bar), undo success, undo expired, 409 stale, 429, MFA, network, window failed, vacancy on hold (disabled + reason), no Team Lead                              | REC, TL                                      | D+M × L; D × D for toast and on hold                           |
| S8 history  | timeline with all new rows incl. on-behalf chip                                                                                                                                                        | HRC, TL                                      | D × L+D; M × L                                                 |
| S10 board   | full board (7 cols, mixed counts incl. 0 and «1000+»), long names, filtered, filtered empty, empty board, loading, error, stale banner                                                                 | REC, HRC, ADM (vertical switch), TL (5 cols) | D × L+D; M (tabs, filter sheet, «Перемістити до…» sheet) × L+D |
| S10 board   | drag in progress (allowed + forbidden column with reason chip), drop opens dialog with ghost, keyboard pick-up with focus ring                                                                         | REC, HRC                                     | D × L+D                                                        |
| S10 board   | HR (empty late columns), SRC (read-only cards, no menu), FIN 404                                                                                                                                       | HR, SRC, FIN                                 | D × L; M × L                                                   |
| S12 tasks   | block with each kind, overdue, «99+», 0 (empty), loading, error, TL mobile with buttons                                                                                                                | TL, REC, HRC, ADM                            | D+M × L+D (kinds: TL, REC, HRC; ADM D only)                    |
| S12 tasks   | block absent                                                                                                                                                                                           | HR, FIN (redirect)                           | D × L                                                          |
| S13 vacancy | Team block: allowed, blocked change (reason, touch text), blocked remove, change dialog, remove dialog, 409 inline                                                                                     | ADM, HRC                                     | D+M × L+D                                                      |

## 9. Decisions (approved D196, 2026-12-22: every recommendation below was approved)

Related D196 items from `OPEN_QUESTIONS.md` (Q-216…Q-221): cancelling a reject or withdraw cancels the screening, undo restores it with the Meet link · undo allowed on `ON_HOLD`/`FILLED` vacancies, refused on `CANCELLED`/deleted · after a Team Lead change an undone application goes to the current Team Lead · reminders after undo recomputed +2/+4 working days from the undo day · «Зафіксовано за вас» shown until the end of Kyiv day 3 · vacancy delete with an `IN_WORK` application offers the same three options as for `NEW`. Audit label for `application.tl_accepted`: «Рішення тімліда: прийнято».

| #   | Question                                                                                                                       | Approved decision (D196)                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| O1  | Does `/home` keep the candidates kanban block of the old dashboard wireframe? ADR places the board on «Кандидати» only         | No home board in 3.1; the home shows tasks (+ KPI later); the block returns only if the owner asks         |
| O2  | «Найнято» (PROBATION_PASSED) column on the board? ADR lists NEW…PROBATION                                                      | Not in 3.1; add with 3.6 (limited to 30 days, link to the table)                                           |
| O3  | Quick-view drawer on the board (old wireframe) vs plain navigation                                                             | Navigation only (budget, no new surface); revisit after S10 bundle numbers                                 |
| O4  | Reject/withdraw in the board `⋯` menu? ADR says «only from the card menu»                                                      | Include «Відмова» / «Самовідвід» as the last two menu items (same lazy dialogs); no drop zones             |
| O5  | Start screening: may the call time be in the past? Default value?                                                              | Allow any time (the call may be done); default next full hour; hint «Час у минулому» when past             |
| O6  | Required and max length of screening notes and summary                                                                         | Both required; notes 2000, summary 500 (`APPLICATION_CLOSE_COMMENT_MAX` is 500 today)                      |
| O7  | 5 s is short for keyboard/AT users (WCAG 2.2.1) and the toast is unreachable while a dialog traps focus                        | Also show the inline «Скасувати» in the status block for the decider until the window ends (same endpoint) |
| O8  | Recruiter's own reject has no 5 s window (`handover_due_at` only for TL declines)                                              | Keep: recruiters use no undo; HRC/Admin 7 days. State it in the owner report                               |
| O9  | `handed_over` / `handover_revoked` in the timeline (3.1 hands nothing over)                                                    | Not rendered until 3.3                                                                                     |
| O10 | Default vertical for a multi-vertical user on the board                                                                        | URL, then last used (cookie), then first by name                                                           |
| O11 | Archive sentence in the reject consequence (glossary §8) before the Archive screens exist (Phase 5)                            | Omit now; add when the screen ships                                                                        |
| O12 | «Показати всі» for tasks: no tasks page in 3.1                                                                                 | Expand in place (+10), arms already capped at 50                                                           |
| O13 | D189 «removing with active applications is not allowed»: do NEW/IN_WORK count? ADR §14 suggests removal is possible before T05 | Literal D189 (any active application blocks removal; copy above); change stays allowed until SUBMITTED     |
| O14 | D134 position-guard UI (which fields lock, when)                                                                               | Needs BA/ADR wording before S13 UI; spec only the `DisabledReason` pattern                                 |
| O15 | After Accept there is no next action for the recruiter until 3.2 (interview)                                                   | Show status only until 3.2; no «скоро» copy                                                                |
| O16 | Decline copy has no routing sentence (3.3)                                                                                     | Add «Кандидата буде передано наступному тімліду…» only when routing ships                                  |
