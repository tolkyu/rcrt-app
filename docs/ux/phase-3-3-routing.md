# Phase 3.3 — routing screens: design (R7, R9, R11, R13, R14)

> Behaviour: `docs/stories/phase-3-3.md`, ADR-026. Texts: PRD D221, D224, `messages/uk.json`; new ones in §8.
> Decisions of §0.2 are taken by recommendation; show them to the owner.

## 0. Common

### 0.1 Rules

| Topic    | Rule                                                                                                                                     |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Actions  | From the server. No right → no control, no request                                                                                       |
| Privacy  | No screen, response or toast gives a Team Lead the reason, comment or feedback of another Team Lead, or the name of the successor (D188) |
| Lazy     | Every new card part and dialog is its own chunk. Eager code gets only the header button and its open state. Limit 185 kB (now 180.35)    |
| Dialogs  | `PipelineFormDialog` (title, description = candidate name, footer, blocked confirm, pending). Bottom sheet below 768                     |
| Mounting | `candidate-card-mutation-dialogs` through `LazyDialog`; chunk failure text = existing `applications.pipeline.error.loadFailed`           |
| Targets  | 44 px or more. No hover-only information                                                                                                 |
| Success  | No toast. The card shows the result and focus moves to it (per part)                                                                     |
| Errors   | In the dialog `error` slot; dialog stays open; data refreshes; typed choices stay                                                        |
| Speed    | Dialog opens on click with a fixed-height skeleton inside. Confirm gets the spinner of `PipelineFormDialog`. No optimistic successor row |

### 0.2 Decisions

| #   | Question                                     | Decision                                                                                                              |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | Present vacancy in «Група розподілу» (Q-250) | Visible label «Ця вакансія» [X1], `aria-current="true"`, `bg-surface-muted`. Colour alone is not enough (WCAG 1.4.1)  |
| 2   | Deactivated Team Lead (Q-250)                | Reason «Тімлід неактивний» [X2]: skip `NO_TEAM_LEAD` and a Team Lead name. Without a name: «Вакансія від рекрутера»   |
| 3   | Empty group (Q-250)                          | Panel stays with its heading and existing «Немає відкритої вакансії з тімлідом на цю посаду.»                         |
| 4   | Entry from the talent pool (Q-250)           | Candidate card only. There is no pool screen; no row action in the candidates list                                    |
| 5   | Owner choice in a routing dialog             | Second step with `OwnerPicker`, as in «Додати до вакансії». Its button takes the dialog's confirm label (`pickLabel`) |
| 6   | Previous Team Lead                           | Sees plain «Відмова», not «передано наступному тімліду»                                                               |

### 0.3 Data the screens need (names are proposals; the API slice fixes them)

| Field or call                                                             | Sent to                              | Used by |
| ------------------------------------------------------------------------- | ------------------------------------ | ------- |
| card application `chain: {fromName, toName}`                              | every reader of the new application  | R7      |
| card application `passedOn: true`                                         | owner, Head Recruiter, Admin         | R7      |
| card application `offer: 'SUGGEST' \| 'PICK' \| 'PICK_HEAD'`              | who may route it                     | R9      |
| `GET /applications/{id}/routing-options`                                  | who may route it                     | R9      |
| card `canSubmitToPosition`                                                | Admin, Head Recruiter, own Recruiter | R11     |
| card application `canReactivate` (false when the group has an active one) | Admin, Head Recruiter, owner         | R13     |
| vacancy detail `canReadRoutingGroup`                                      | ADR-026 §7                           | R14     |

## 1. R7 — chain «Передано далі»

```
Desktop, panel                               Phone, tab «Інфо»
┌──────────────────────────────────────┐    ┌──────────────────────────┐
│ ⇄ Передано далі: Василь Мороз →      │    │ ⇄ Передано далі: Василь  │
│   Тарас Лисенко                      │    │   Мороз → Тарас Лисенко  │
│ <status line>                        │    │ <status line>            │
│ …                                    │    │ …                        │
└──────────────────────────────────────┘    └──────────────────────────┘
```

| Item          | Spec                                                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Where         | First child of the `candidate-pipeline-panel` box, above `Status`. Also in the closed `data-card-panel` branch and the «Поліграф» branch |
| Look          | `ArrowRightLeft` 16 px `aria-hidden`, `text-sm text-muted-foreground`, wraps, never truncates                                            |
| Chunk         | New `candidates/candidate-pipeline-routing.tsx`, `LazyPart`, only if `chain` or `offer`. Fallback `h-10 md:h-5` when `chain` is set      |
| Old app       | `passedOn`: status line «Відмова · передано наступному тімліду»; in `candidate-application-selector` «Передано далі»                     |
| No chain      | Nothing rendered, no reserved space                                                                                                      |
| Screen reader | Plain paragraph before the status; «→» is read as is. No live region                                                                     |

| Viewer             | Chain line                        | Old application                      |
| ------------------ | --------------------------------- | ------------------------------------ |
| Owner, Head, Admin | yes, on new                       | yes, «передано наступному тімліду»   |
| Next Team Lead     | yes                               | not in the response                  |
| Previous Team Lead | no                                | his own, plain «Відмова», own reason |
| HR, Head HR        | yes, on the application they read | per existing scope                   |

Test: the next Team Lead's card, history, tasks and board contain no old reason, comment or feedback. Copied screening data is the recruiter's only.

History (D225): the line «Відмову тімліда передано далі» is not sent to a reader whose only right on the application is that of a Team Lead. The owner, the Head Recruiter and Admin get it.

## 2. R9 — offer block, pick dialog, task

### 2.1 Block

```
SUGGEST                                      PICK (PICK_HEAD: without the sentence)
┌──────────────────────────────────────┐    ┌──────────────────────────────────────┐
│ Запропонувати наступному тімліду:    │    │ Оберіть наступного тімліда           │
│ Тарас Лисенко · V-0012 · Медіабаєр   │    │ Автоматичний розподіл у цій          │
│ [ Передати ]                         │    │ вертикалі вимкнено. …                │
└──────────────────────────────────────┘    │ [ Передати ]                         │
                                            └──────────────────────────────────────┘
```

| Item                     | Spec                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where                    | Under the status line (closed branch: first in the box; that box renders when `offer` is set). Same chunk as the chain line                                                |
| Look                     | `rounded-lg bg-surface-muted p-3 text-sm flex flex-col gap-2`. Heading `font-medium`                                                                                       |
| Button                   | «Передати», `default`, `h-11`; phone `w-full`. Not in `StickyActionBar`. `data-card-action="route-next"`                                                                   |
| SUGGEST                  | The name is the first item of `routing-options` with `skip === null`. «Передати» sends at once (no dialog), `aria-busy`, second press ignored                              |
| PICK*                    | «Передати» opens the dialog; options load only then                                                                                                                        |
| Order with other actions | Offer block, then screening, then the row «Скасувати відмову» · «Повернути в роботу»                                                                                       |
| Built (R9)               | Texts are `applications.pipeline.offer.*`. SUGGEST that needs a new owner opens the dialog. A closed vacancy answers `VACANCY_NOT_ELIGIBLE`, so R9 adds no `vacancyClosed` |

| SUGGEST state   | Content                                                              |
| --------------- | -------------------------------------------------------------------- |
| Loading         | skeleton `h-24` (same height as the block)                           |
| Empty           | «Немає відкритої вакансії з тімлідом на цю посаду.», no button       |
| Load error      | «Не вдалося завантажити дані» + «Спробувати ще раз» (`SectionError`) |
| Command refused | §6 text above the button, `role="alert"`; block and options reload   |

### 2.2 Dialog «Оберіть наступного тімліда»

```
┌ Оберіть наступного тімліда            ✕ ┐
│ Андрій Мельник                          │
│ (•) Тарас Лисенко   [П1]                │
│     V-0012 · Медіабаєр — Facebook       │
│ ( ) Ігор Бондар     Пріоритет не задано │
│     V-0015 · Медіабаєр — Facebook       │
│                  [Скасувати] [Передати] │
└─────────────────────────────────────────┘
```

| Item       | Spec                                                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| List       | `RadioGroup` labelled by the title; row `min-h-14`; line 1 name + `Badge` «П{n}» or «Пріоритет не задано»; line 2 number · title, wraps |
| Default    | Nothing preselected. Confirm `aria-disabled`, `blockedBy` = title id (the title says what to do)                                        |
| Focus      | First radio. Tab: group, «Скасувати», «Передати», close. Arrows move inside the group                                                   |
| Close      | Focus back to «Передати» of the block                                                                                                   |
| Owner step | If the server asks for an owner (always possible for `PICK_HEAD`): `OwnerPicker`, `pickLabel` «Передати»; «Назад» returns, choice kept  |
| Loading    | 3 skeleton rows `h-14`                                                                                                                  |
| Empty      | «Немає відкритої вакансії з тімлідом на цю посаду.»; confirm `aria-disabled`                                                            |
| Load error | `SectionError`                                                                                                                          |
| Phone      | Bottom sheet; list scrolls, footer fixed                                                                                                |

**After success (both ways):** block disappears, the card selects the new application (`onApplicationChange`), focus on `[data-pipeline-status]`.

### 2.3 Task row (`home/my-task-row`)

| Item                        | Value                                                            |
| --------------------------- | ---------------------------------------------------------------- |
| Kind                        | `CHOOSE_NEXT_TL`; icon `ArrowRightLeft`; tint `submitted`        |
| Lines                       | «Оберіть наступного тімліда»; candidate · vacancy. No third line |
| Right column, phone buttons | none; no overdue state (D217)                                    |
| Click                       | `/candidates/{id}?app={applicationId}`                           |

## 3. R11 — «Подати на посаду» and warnings

### 3.1 Entry (header of the card)

| Item  | Spec                                                                                                                                |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Order | «Подати на посаду» · «Додати до вакансії» · «Редагувати» · «Перенести…» · «Видалити» · «Поділитися» · ⋯                             |
| Style | `outline`, `h-11`; in `candidate-card-actions` it is the first inline item, so the existing phone rule moves it to «Ще» when needed |
| Id    | `data-card-action="position"`. Not `submit`: the pipeline already uses it for «Передати тімліду»                                    |
| Menu  | `candidate-card-more-menu` gets the item with icon `Briefcase`                                                                      |
| Width | One row at 1440, 1536, 1920 is expected; the existing wrap is the fallback                                                          |

### 3.2 Dialog

```
┌ Подати на посаду                              ✕ ┐
│ Андрій Мельник                                  │
│ Посада *  [ Медіабаєр — Facebook            ▾ ] │
│ Буде обрано: V-0012 · Медіабаєр — Facebook ·    │
│ тімлід: Василь Мороз                            │
│ ┌ ! Цей тімлід відхилив кандидата 11.01.2027. ┐ │
│ └ Кандидат уже в роботі на іншу посаду.       ┘ │
│              [Скасувати] [Подати на посаду]     │
└─────────────────────────────────────────────────┘
```

| Item    | Spec                                                                                                                    |
| ------- | ----------------------------------------------------------------------------------------------------------------------- |
| Order   | «Посада» (`Combobox`, active positions) → preview → warning strip → footer                                              |
| Preview | New `applications/routing-preview-line.tsx` (shared with R13). `aria-live="polite"`, `min-h-10`; skeleton while loading |
| Focus   | Opens on the position field. Choice keeps focus there. Close → the header button (`focusCardAction`, `position`)        |
| Owner   | Second step, `pickLabel` «Подати на посаду»                                                                             |
| Success | Dialog closes, card selects the new application, focus on its status                                                    |

| State            | Content                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| No position      | no preview; confirm `aria-disabled`, `blockedBy` = field id                                                                 |
| Preview loading  | skeleton line; confirm `aria-disabled`                                                                                      |
| Preview error    | `SectionError` in place of the preview                                                                                      |
| Nothing eligible | «Немає відкритої вакансії з тімлідом на цю посаду.» as preview; confirm `aria-disabled`                                     |
| Choice changed   | §6 text in `error`, preview shows the new vacancy, confirm enabled                                                          |
| Active in group  | existing «Кандидат уже в роботі в цій групі вакансій. Список оновлено.»; confirm `aria-disabled` until the position changes |

### 3.3 Warning strip (new `applications/routing-warnings.tsx`; R11, R13, «Додати до вакансії»)

| Item    | Spec                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------- |
| Look    | As the vacancy warning strip: `bg-warning-subtle text-warning-text rounded-lg p-3`, `TriangleAlert`, one line per warning |
| Texts   | «Цей тімлід відхилив кандидата {dd.MM.yyyy}.» · «Кандидат уже в роботі на іншу посаду.» Both may show                     |
| Flow    | First confirm → 409 → strip appears; second press of the same button sends `acknowledged`                                 |
| A11y    | `role="alert"`; confirm `aria-describedby` = strip; focus stays on confirm; strip `scrollIntoView({block:'nearest'})`     |
| Reset   | Any change of position or vacancy removes the strip and the acknowledgement                                               |
| Not red | A warning never goes into the destructive `error` slot                                                                    |

**«Додати до вакансії»** (`add-to-vacancy-dialog`, D216): the strip sits inside the chosen vacancy row, under its text; the row button keeps «Додати» and gets `aria-describedby`. Choosing another row or changing the search clears it. The same dialog on the «candidate created» step needs no extra work.

**«Запропонувати з резерву»** (`vacancy-pool-dialog`, `use-add-from-pool`) adds through the same `useAddApplication`, so it can get the same 409. It shows the strip the same way inside the chosen candidate's row and sends `acknowledged` on the second press. Without this the add fails there. «Кандидат уже в роботі на іншу посаду.» cannot apply to a pool candidate; the recent rejection can.

## 4. R13 — «Повернути в роботу»

### 4.1 Entry (pipeline panel)

| Item   | Spec                                                                                                                                   |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| When   | `canReactivate` on `REJECTED`, `WITHDRAWN`, `PROBATION_FAILED`                                                                         |
| Where  | Action row, after «Скасувати відмову». Closed branch: the same row inside `data-card-panel`, and the box renders for this button alone |
| Style  | `outline`, `h-11`; phone full width, not sticky. `data-card-action="reactivate"`                                                       |
| Absent | Active application in the group, deleted candidate, no right: not rendered (no disabled button)                                        |

### 4.2 Dialog

```
┌ Повернути в роботу                              ✕ ┐
│ Андрій Мельник                                    │
│ • Буде створено нову кандидатуру; попередня       │
│   історія збережеться.                            │
│ [ Вакансія | Посада ]                             │
│ Вакансія *  [ V-0012 · Медіабаєр — Facebook    ▾ ]│
│ <preview, «Посада» only>                          │
│ <warning strip>                                   │
│              [Скасувати] [Повернути в роботу]     │
└───────────────────────────────────────────────────┘
```

| Item     | Spec                                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lead     | the sentence goes into `consequence`                                                                                                                               |
| Switch   | `SegmentedControl`, `aria-label` «Повернути в роботу», default «Вакансія», full width on phone. A switch of side clears the other side, strip and error            |
| Vacancy  | `Combobox` over `vacancyPickerQuery`; option «V-0012 · назва», description «Тімлід: {name}». The source vacancy and recently rejecting Team Leads stay in the list |
| Position | as §3.2                                                                                                                                                            |
| Focus    | Opens on the switch. Order: switch, field, «Скасувати», confirm. Close → the panel button                                                                          |
| Blocked  | no target, or preview not ready: confirm `aria-disabled`, `blockedBy` = field id                                                                                   |
| Owner    | second step, `pickLabel` «Повернути в роботу»                                                                                                                      |
| Success  | as §3.2                                                                                                                                                            |

| State                  | Content                                          |
| ---------------------- | ------------------------------------------------ |
| Options loading        | combobox loading row                             |
| No open vacancy        | existing «Немає відкритих вакансій» in the list  |
| Vacancy no longer open | «Вакансію закрито.»; field cleared, list reloads |
| Position states        | as §3.2                                          |

Built (R13), differences from the table above: the lead sentence is a plain paragraph; a network failure or a 5xx shows «Не вдалося підтвердити повернення. Натисніть ще раз: дубля не буде.»; when more open vacancies exist than the first page, the field hint says «Показано не всі вакансії. Шукайте за номером або назвою (щонайменше 3 символи).»; the dialog stays open while it shows an error.

## 5. R14 — «Група розподілу»

```
Група розподілу
! Автоматичний розподіл у цій вертикалі вимкнено. …
1  V-0012 · Медіабаєр — Facebook          Ця вакансія
   Василь Мороз  [П0]
   Задано для цієї вакансії
2  V-0015 · Медіабаєр — Facebook
   Тарас Лисенко  [П1]
   Загальний пріоритет тімліда у вертикалі
3  V-0019 · Медіабаєр — Facebook
   Ігор Бондар  Пріоритет не задано
   Тімлід неактивний
```

| Item          | Spec                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where         | Left column of `vacancy-overview`, under «Команда». Not in the preview drawer                                                                                                        |
| When          | `canReadRoutingGroup`, vacancy has a position, status `OPEN` or `ON_HOLD`. Otherwise not rendered, no request                                                                        |
| Chunk         | `vacancies/routing-group-panel.tsx`, in the server HTML with prefetched data (no layout shift), own query (`vacancyRoutingGroup(id)`, under the keys that `vacancy-refresh` reloads) |
| Markup        | `<h2>` + `<ol>`; the same stacked rows on desktop and phone. No table, no drag, no actions                                                                                           |
| Row           | number; title link only if the user can open it (never on the present row); Team Lead; `Badge`; hint; skip reason (`text-warning-text`, `TriangleAlert`)                             |
| Present row   | «Ця вакансія» only while this vacancy is `OPEN`; an `ON_HOLD` card shows the other open vacancies                                                                                    |
| Priority hint | «Задано для цієї вакансії» or «Загальний пріоритет тімліда у вертикалі»; none when «Пріоритет не задано». Visible text on every width                                                |
| Skip reasons  | «Заповнена» · «Вакансія від рекрутера» · «Тімлід неактивний»                                                                                                                         |
| Switch off    | muted note under the heading: «Автоматичний розподіл у цій вертикалі вимкнено. Наступного тімліда обирає рекрутер.»                                                                  |
| Keyboard      | only the links are focusable                                                                                                                                                         |

| State       | Content                                                       |
| ----------- | ------------------------------------------------------------- |
| Loading     | heading + 3 skeleton rows `h-20`                              |
| One vacancy | list with one row                                             |
| Empty       | heading + «Немає відкритої вакансії з тімлідом на цю посаду.» |
| Error       | «Не вдалося завантажити дані» + «Спробувати ще раз»           |

**Priorities screen (image 352, ships with routing):** when the vertical's switch is off, one muted note under the vertical tabs, same sentence as above. No second switch.

## 6. Errors and where the D224 texts go

| Code or place                                      | Text                                                                      | Key (`applications.routing.` unless said) |
| -------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| `ROUTING_NO_VACANCY`                               | «Немає відкритої вакансії з тімлідом на цю посаду.»                       | `noVacancy` (exists)                      |
| `ROUTING_CHOICE_CHANGED`                           | «Порядок тімлідів змінився. Перевірте вибір і підтвердьте ще раз.»        | `choiceChanged` (exists)                  |
| `ALREADY_PASSED_ON`                                | «Кандидата вже передано.»                                                 | `alreadyPassed` (exists)                  |
| `VACANCY_NOT_ELIGIBLE`                             | «Цю вакансію вже не можна обрати. Оновіть сторінку.»                      | `notEligible` (R9)                        |
| `ROUTING_OFFER_UNAVAILABLE`                        | «Пропозиція вже неактуальна. Оновіть сторінку.»                           | `offerUnavailable` (R9)                   |
| `VACANCY_CLOSED`, `VACANCY_NOT_OPEN`               | «Вакансію закрито.»                                                       | `vacancyClosed` (first of R9, R13)        |
| switch off: block, panel, priorities               | «Автоматичний розподіл у цій вертикалі вимкнено. …»                       | `autoRoutingOff` (first of R9, R14)       |
| group panel hints                                  | «Задано для цієї вакансії», «Загальний пріоритет…»                        | `vacancies.priorityOverride.*` (from R3)  |
| override dialog, closed, history                   | hint, «Вакансію закрито. Пріоритет не можна змінити.», «загальний»        | R3 (done there)                           |
| audit actions                                      | «Змінено автоматичний розподіл», «Змінено пріоритет тімліда для вакансії» | R4, R3                                    |
| audit actions                                      | «Передано наступному тімліду», «Повернено в роботу»                       | R9 (manual pick), R13                     |
| `VACANCY_WITHOUT_TEAM_LEAD`, `STALE_STATE`, others | existing pipeline texts                                                   | —                                         |

## 7. Images

Each name = 4 files (desktop 1440 and phone 390, light and dark). 351 = closed vacancy (R3), 352 = priorities note.

| No. | Role           | State                                                            | Slice |
| --- | -------------- | ---------------------------------------------------------------- | ----- |
| 353 | Recruiter      | card, routed application with chain line, long names             | R7    |
| 354 | Recruiter      | card, old application «передано наступному тімліду»              | R7    |
| 355 | Next Team Lead | card, chain line, sticky «Відхилити» · «Прийняти», no old reason | R7    |
| 356 | Recruiter      | SUGGEST block next to «Скасувати відмову»                        | R9    |
| 357 | Recruiter      | PICK block (switch off)                                          | R9    |
| 358 | Head Recruiter | pick dialog, a row with «П0» and one «Пріоритет не задано»       | R9    |
| 359 | Head Recruiter | pick dialog, owner step                                          | R9    |
| 360 | Head Recruiter | pick dialog, empty                                               | R9    |
| 361 | Recruiter      | «Мої задачі» with the pick task                                  | R9    |
| 362 | Recruiter      | card header with «Подати на посаду» (phone: menu open)           | R11   |
| 363 | Recruiter      | submit dialog with preview                                       | R11   |
| 364 | Recruiter      | submit dialog with both warnings                                 | R11   |
| 365 | Recruiter      | submit dialog, nothing eligible                                  | R11   |
| 366 | Recruiter      | submit dialog, choice changed                                    | R11   |
| 367 | Recruiter      | «Додати до вакансії» with a warning in the row                   | R11   |
| 368 | Recruiter      | closed application with «Повернути в роботу»                     | R13   |
| 369 | Recruiter      | return dialog, vacancy side with a warning                       | R13   |
| 370 | Head Recruiter | return dialog, position side with preview                        | R13   |
| 371 | Head Recruiter | group panel: present vacancy, both hints, three skip reasons     | R14   |
| 372 | Recruiter      | group panel, switch off, a row without a link                    | R14   |
| 373 | Recruiter      | «Запропонувати з резерву» with a warning in the row              | R11   |

## 8. New texts (not approved yet)

| #   | Text                | Where                    |
| --- | ------------------- | ------------------------ |
| X1  | «Ця вакансія»       | present row, group panel |
| X2  | «Тімлід неактивний» | skip reason, group panel |

## 9. Parallel work

| Slice | Files it changes (besides `messages/uk.json`, generated API files)                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R7    | `candidate-pipeline-panel`, new `candidate-pipeline-routing`, `candidate-application-selector`, card schema and service                                                                                                                                 |
| R9    | `candidate-pipeline-panel`, `candidate-pipeline-routing`, `candidate-card-view`, `…mutation-dialogs`, `owner-picker`, `routing-errors`, `my-task-row`, task service                                                                                     |
| R11   | `candidate-card-actions`, `…more-menu`, `candidate-card-view`, `…mutation-dialogs`, `owner-picker`, `routing-errors`, `add-to-vacancy-dialog`, `use-add-application`, `vacancy-pool-dialog`, `use-add-from-pool`, new preview and warnings, card schema |
| R13   | `candidate-pipeline-panel`, `candidate-card-view`, `…mutation-dialogs`, reuses preview and warnings of R11                                                                                                                                              |
| R14   | `vacancy-overview`, new `routing-group-panel`, `vacancy-refresh`, `query-keys`, vacancy schema                                                                                                                                                          |

| Order | Slices       | Condition                                                                                 |
| ----- | ------------ | ----------------------------------------------------------------------------------------- |
| 1     | R7, R11, R14 | together; R7 and R11 both add fields to `lib/schemas/candidate-card.ts` (different lines) |
| 2     | R9           | after R7 (chunk, panel) and R11 (card view, dialogs, owner picker)                        |
| 3     | R13          | after R9 and R11                                                                          |
