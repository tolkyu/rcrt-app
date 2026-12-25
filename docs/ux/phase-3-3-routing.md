# Phase 3.3 — routing screens (brief for design)

> Behaviour: `docs/stories/phase-3-3.md`, ADR-026. Texts: PRD D221, D224 and `messages/uk.json`. No new text is added here; missing ones are in §7 (Q-250).
> Status: brief by BA, waits for UX designer review.

## 0. Common

| Topic   | Rule                                                                                                                                                 |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actions | From the server. No right → no control                                                                                                               |
| Dialogs | Look and behaviour of `pipeline-form-dialog`; own lazy files mounted through `candidate-card-mutation-dialogs` (ADR-026 §11). Bottom sheet below 768 |
| Card    | Chain line and offer block in one lazy chunk, loaded only for routed or offered applications                                                         |
| Errors  | Under §6. The dialog stays open; data refreshes                                                                                                      |
| Phone   | Targets 44 px or more; dialog footer stays above the keyboard; no hover-only information                                                             |
| Success | No toast; the card shows the new application or chain line (no approved toast texts)                                                                 |

## 1. R7 — chain «Передано далі»

| Viewer                         | Sees                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| Owner, Head Recruiter, Admin   | both applications; old chip «Відмова · передано наступному тімліду»; new one with chain line  |
| Next Team Lead                 | new application only, chain line. No reason, comment, feedback or link to the old application |
| Previous Team Lead             | own closed application with own reason; no successor                                          |
| HR, Head HR (after «Поліграф») | per existing card scope; chain line on the application they can read                          |
| Finance, other vertical        | 404                                                                                           |

| State              | Content                                             |
| ------------------ | --------------------------------------------------- |
| Routed application | «Передано далі: {від кого} → {кому}», names in full |
| Not routed         | nothing rendered                                    |
| Loading            | reserved line height, no layout shift               |

- Desktop: one line in the pipeline panel above the status line. Phone: the same, wraps to two lines, tab «Інфо».
- Pattern: vacancy warning strip position in `candidate-pipeline-panel`; neutral tone, icon and text.
- The old wireframe banner with a reason (`wireframes/candidate-card.md`) is not valid: D188 forbids the reason for the next Team Lead.

## 2. R9 — suggestion, manual pick, task

| Offer       | Who sees the block and task  | Block                                                                                                                                   |
| ----------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SUGGEST`   | owner, Head Recruiter, Admin | «Запропонувати наступному тімліду: {імʼя} · {вакансія}» + «Передати»                                                                    |
| `PICK`      | owner, Head Recruiter, Admin | heading «Оберіть наступного тімліда»; «Автоматичний розподіл у цій вертикалі вимкнено. Наступного тімліда обирає рекрутер.»; «Передати» |
| `PICK_HEAD` | Head Recruiter, Admin        | heading «Оберіть наступного тімліда»; «Передати»                                                                                        |

The task goes to the owner for `SUGGEST` and `PICK`, to Head Recruiter and Admin for `PICK_HEAD`. Team Lead, HR, Head HR, sourcer and other recruiters see nothing.

**Pick dialog**

| Part    | Content                                                                                                  |
| ------- | -------------------------------------------------------------------------------------------------------- |
| Title   | «Оберіть наступного тімліда»                                                                             |
| Choice  | radio list in ranking order: Team Lead, «П0» or «Пріоритет не задано», vacancy number and title          |
| Owner   | only for `PICK_HEAD`: `owner-picker` with «Кого призначити відповідальним?» and its existing description |
| Buttons | «Скасувати» · «Передати»                                                                                 |
| Default | `SUGGEST`: «Передати» in the block confirms the named vacancy. `PICK`: nothing preselected               |

| State      | Content                                             |
| ---------- | --------------------------------------------------- |
| Loading    | list skeleton                                       |
| Empty      | «Немає відкритої вакансії з тімлідом на цю посаду.» |
| Load error | «Не вдалося завантажити дані» + «Спробувати ще раз» |
| Stale      | §6                                                  |
| Done       | block disappears; new application with chain line   |

- Task row: title «Оберіть наступного тімліда», candidate and vacancy line, click opens the card. No inline button, no overdue state (D217). Pattern: `my-task-row`.
- Desktop: block under the status line; dialog. Phone: «Передати» full width; dialog as bottom sheet.
- Pattern: block as the reschedule block; list as `RadioGroup` of the slot choice.

## 3. R11 — «Подати на посаду»

Who: Admin, Head Recruiter, Recruiter (own candidate). Others: no control.

Entry: candidate card actions, next to «Додати до вакансії». Talent pool: the row action of the pool list; this checkout has no separate pool screen (§7).

| Part    | Content                                                                     |
| ------- | --------------------------------------------------------------------------- |
| Title   | «Подати на посаду»                                                          |
| Field   | «Посада»: searchable select of active positions of the candidate's vertical |
| Preview | «Буде обрано: {вакансія} · тімлід: {імʼя}»                                  |
| Owner   | `owner-picker` only when T01 rules need it                                  |
| Warning | strip, see below                                                            |
| Buttons | «Скасувати» · «Подати на посаду»                                            |

| State                | Content                                                                          |
| -------------------- | -------------------------------------------------------------------------------- |
| No position chosen   | no preview; confirm `aria-disabled`                                              |
| Preview loading      | skeleton line, fixed height                                                      |
| Nothing eligible     | «Немає відкритої вакансії з тімлідом на цю посаду.»; confirm `aria-disabled`     |
| Choice changed       | «Порядок тімлідів змінився. Перевірте вибір і підтвердьте ще раз.» + new preview |
| Active in this group | existing «Кандидат уже в роботі в цій групі вакансій. Список оновлено.»          |

**Warnings (also in «Додати до вакансії», D216)**

| Warning          | Text                                    |
| ---------------- | --------------------------------------- |
| Recent rejection | «Цей тімлід відхилив кандидата {дата}.» |
| Other position   | «Кандидат уже в роботі на іншу посаду.» |

- Both may show together. The first confirm shows the strip; the second confirm with the same button sends the confirmation.
- A change of position or vacancy clears the confirmation.
- Desktop: dialog. Phone: bottom sheet; preview stays visible above the footer.
- Pattern: `add-to-vacancy-dialog`.

## 4. R13 — «Повернути в роботу»

Who: Admin, Head Recruiter, owner. On a `REJECTED`, `WITHDRAWN` or `PROBATION_FAILED` application, when the group has no active application. Deleted candidate: no button.

| Part    | Content                                                          |
| ------- | ---------------------------------------------------------------- |
| Button  | «Повернути в роботу» in the pipeline panel                       |
| Title   | «Повернути в роботу»                                             |
| Lead    | «Буде створено нову кандидатуру; попередня історія збережеться.» |
| Target  | two-option switch «Вакансія» / «Посада»; then one select         |
| Preview | for «Посада»: «Буде обрано: {вакансія} · тімлід: {імʼя}»         |
| Owner   | as §3                                                            |
| Warning | as §3                                                            |
| Buttons | «Скасувати» · «Повернути в роботу»                               |

- Vacancy list: `OPEN` vacancies the user may add to. A vacancy of a recently rejecting Team Lead stays in the list; the warning shows after the choice.
- States as §3, plus vacancy no longer open: «Вакансію закрито.»
- Desktop: dialog. Phone: bottom sheet; the switch is full width.
- Pattern: `add-to-vacancy-dialog` (vacancy target), §3 (position target).

## 5. R14 — «Група розподілу» on the vacancy

Who: Admin, Head Recruiter, Recruiter who reads the vacancy and may add candidates in the vertical. Team Lead, HR, Head HR, Finance: not rendered, API 404.

| Column or part | Content                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| Heading        | «Група розподілу»                                                                                              |
| Row            | order number, vacancy number and title, Team Lead name, priority badge                                         |
| Priority       | «П0»…, or «Пріоритет не задано». Hint: «Задано для цієї вакансії» or «Загальний пріоритет тімліда у вертикалі» |
| Link           | only for a vacancy the user can open; otherwise plain text                                                     |
| Skip reason    | only candidate-independent: full → «Заповнена»; no Team Lead → «Вакансія від рекрутера»                        |
| Switch off     | «Автоматичний розподіл у цій вертикалі вимкнено. Наступного тімліда обирає рекрутер.»                          |

| State       | Content                                             |
| ----------- | --------------------------------------------------- |
| Loading     | 3 skeleton rows                                     |
| One vacancy | the list with one row                               |
| Empty       | panel not rendered (no text, §7)                    |
| Error       | «Не вдалося завантажити дані» + «Спробувати ще раз» |

- Desktop: panel in the side column, under the team panel. Phone: full-width cards, one per vacancy; the hint is visible text under the badge.
- Pattern: `team-panel`. Lazy, own query; performance check (ADR-026 §12).

## 6. Error texts

| Code                                 | Text                                                               |
| ------------------------------------ | ------------------------------------------------------------------ |
| `ROUTING_NO_VACANCY`                 | «Немає відкритої вакансії з тімлідом на цю посаду.»                |
| `ROUTING_CHOICE_CHANGED`             | «Порядок тімлідів змінився. Перевірте вибір і підтвердьте ще раз.» |
| `VACANCY_NOT_ELIGIBLE`               | «Цю вакансію вже не можна обрати. Оновіть сторінку.»               |
| `ROUTING_OFFER_UNAVAILABLE`          | «Пропозиція вже неактуальна. Оновіть сторінку.»                    |
| `ALREADY_PASSED_ON`                  | «Кандидата вже передано.»                                          |
| `VACANCY_CLOSED`, `VACANCY_NOT_OPEN` | «Вакансію закрито.»                                                |
| `VACANCY_WITHOUT_TEAM_LEAD`          | existing «У вакансії немає тімліда. Призначте тімліда у вакансії.» |
| `STALE_STATE` and others             | existing pipeline texts                                            |

## 7. Without a source (Q-250)

| Where | Missing                                            | Default until decided               |
| ----- | -------------------------------------------------- | ----------------------------------- |
| R14   | marker for the vacancy the user is on              | visual highlight and `aria-current` |
| R14   | skip reason: Team Lead assigned but deactivated    | no reason shown                     |
| R14   | empty group text                                   | panel not rendered                  |
| R11   | talent pool entry: no pool screen in this checkout | candidate card only                 |

Screens of R3 (override dialog) and R4 (vertical switch) are not in this brief; their texts are in D224.
