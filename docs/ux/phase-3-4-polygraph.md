# Phase 3.4 — polygraph: design

> Behaviour: `docs/stories/phase-3-4.md`, D240–D255 approved, D254 = b (Head HR returns a result to HR); D258 approved.
> Texts: stories §7 and `messages/uk.json`. The owner approved the texts in §12 (D256).

## 0. Common

| Topic    | Rule                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------- |
| Actions  | From the server. No right → no control, no request                                                       |
| Privacy  | Result, comments, PDF and file name: hidden, not disabled. Never in toast, URL, board, calendar          |
| Lazy     | Every new card part, dialog, queue and settings screen is its own chunk. Card 180.7 of 185 kB            |
| Dialogs  | `applications/pipeline-form-dialog.tsx`: description = candidate name; bottom sheet below 768            |
| Targets  | 44 px or more. No hover-only information                                                                 |
| Pending  | Button spinner at once. No optimistic update for polygraph writes                                        |
| Success  | No toast, except «Відмову зафіксовано» of the reused close dialog (D261). Focus goes to the block status |
| Conflict | «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»; dialog closes, data reloads         |
| Errors   | Dialog `error` slot; fields and uploaded file stay                                                       |
| Look     | Tokens only, so dark theme follows. Stage accent = polygraph stage token; state is always also words     |
| Times    | Europe/Kyiv                                                                                              |

## 1. Card block

New `candidates/candidate-pipeline-polygraph.tsx`, lazy, mounted in `candidate-pipeline-panel.tsx` below the status, where the interview block sits.

```
┌ Поліграф                                   Спроба 2 ┐
│ Очікує перевірки керівником HR                      │
│ 14.01.2027, 11:00 · Київ, вул. …                    │
│ HR-менеджер: Ірина Коваль                           │
│ Результат: Не пройдено          ← HR roles only     │
│ Коментар HR: …                  ← HR roles only     │
│ [Відкрити висновок] · 14.01, 12:10 · Ірина Коваль   │
│ [Підтвердити] [Повернути на виправлення]            │
│ [Не підтверджено]                                   │
│ ▸ Спроба 1 · Не пройдено        ← HR roles only     │
└─────────────────────────────────────────────────────┘
```

| State             | Status line                      | HR roles (HR, Head HR, Admin)                                                        | Recruiter, Head Recruiter, Team Lead |
| ----------------- | -------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------ |
| Unassigned        | «Не призначено»                  | HR: «Взяти собі». Head HR: «Призначити HR-менеджера»                                 | status only                          |
| Assigned, no time | «Не призначено» + «HR-менеджер:» | «Призначити поліграф»; reassign in menu                                              | status                               |
| Scheduled, future | «Заплановано на {time}»          | «Змінити час»; ready message; reassign in menu                                       | status, place; message per D244      |
| Started           | «Очікує висновку»                | «Внести результат», «Кандидат не зʼявився»; reassign in menu                         | status                               |
| No-show           | «Потрібно перепризначити»        | «Призначити поліграф»; comment (HR roles); reassign in menu                          | status                               |
| Waiting           | «Очікує перевірки керівником HR» | Head HR: «Підтвердити», «Повернути на виправлення», «Не підтверджено». HR: read only | «Очікує перевірки…», no outcome      |
| Returned          | «Повернуто на виправлення»       | Head HR comment; HR: «Внести результат»; reassign in menu                            | «Очікує висновку»                    |
| Passed (checked)  | «Пройдено»                       | files                                                                                | «Пройдено»                           |
| Failed (checked)  | «Не пройдено»                    | Head HR: «Призначити поліграф ще раз», «Відмовити»                                   | «Не пройдено»                        |
| Not confirmed     | «Результат не підтверджено»      | same as failed                                                                       | same line                            |
| Cancelled         | «Поліграф скасовано»             | earlier attempts and files                                                           | line only                            |

| Item             | Spec                                                                                                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comment labels   | Result comment «Коментар HR:»; review and return comments «Коментар Head HR:» (D261)                                                                                                                                                                                                                                        |
| Outcome hidden   | No «Результат» row, comment, file row or placeholder for other roles                                                                                                                                                                                                                                                        |
| Later stages     | At «Офер», later and «Відмова» the block stays: status of the last attempt, files and history for HR roles                                                                                                                                                                                                                  |
| Earlier attempts | `details` per attempt, closed by default: outcome, time, HR, comments, files                                                                                                                                                                                                                                                |
| Several files    | Each file row: «Відкрити висновок» · upload time · who. Accessible name includes the time                                                                                                                                                                                                                                   |
| Open PDF         | `candidates/use-file-download.ts` pattern: signed URL on click, new tab; failure «Не вдалося завантажити файл»                                                                                                                                                                                                              |
| Vacancy block    | Refused by status → server sends no action; present vacancy warning explains                                                                                                                                                                                                                                                |
| Phone            | One primary in `ui/sticky-action-bar.tsx`: «Взяти собі», «Призначити поліграф», «Внести результат» or «Підтвердити»                                                                                                                                                                                                         |
| Order            | Primary · «Повернути на виправлення» · «Не підтверджено» · «Відмовити». Rejection and withdrawal stay in `candidate-pipeline-menu`                                                                                                                                                                                          |
| Take             | «Взяти собі» writes at once, no dialog                                                                                                                                                                                                                                                                                      |
| Reassign         | Head HR, Admin (D246): item «Призначити HR-менеджера» in `candidate-pipeline-menu` («Дії з кандидатурою»; sheet on phone), never a main button. The menu is unavailable while waiting for review or after completion. During review, Admin uses user settings for handover. Head HR retains the scoped API (ROLE-06, D246). |
| Loading          | Skeleton `h-32`. Error (data or chunk): «Не вдалося завантажити дані» + «Спробувати ще раз»                                                                                                                                                                                                                                 |
| A11y             | `section` + `h3` «Поліграф»; status is `role="status"`; after a dialog focus returns to its button, or the status if it is gone                                                                                                                                                                                             |

## 2. Assign HR

| Item  | Spec                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------ |
| Who   | Head HR, Admin. New `polygraph/assign-hr-dialog.tsx`                                                   |
| Body  | `ui/radio-group.tsx`, legend «HR-менеджер», active HR and Head HR of the vertical; current one checked |
| Foot  | «Скасувати» · «Призначити HR-менеджера»; blocked until a choice (`blockedBy` = group)                  |
| Focus | Checked or first radio. Close → the button, or the menu button when opened from the menu               |
| State | 3 skeleton rows; load error with retry; refused person → server text in `error`, list reloads          |

## 3. Schedule and new time

```
┌ Призначити поліграф                              ✕ ┐
│ Андрій Мельник                                     │
│ Місце зі списку      [ Демо-місце 1            ▾ ] │
│ Як знайти: …                                       │
│ Місто *              [ Демо-місто                ] │
│ Адреса *             [ вул. Демонстраційна, 1    ] │
│ Дата й час поліграфа *  [ дата ] [ час ]           │
│                 [Скасувати] [Призначити поліграф]  │
└────────────────────────────────────────────────────┘
```

| Item       | Spec                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| File       | New `polygraph/schedule-polygraph-dialog.tsx`; date and time from `interviews/slot-fields.tsx` (native inputs)                   |
| Place      | `ui/combobox.tsx`, optional. Choice fills city and address, both editable. «Як знайти» shows while they equal the place          |
| Empty list | No combobox; «Список місць порожній. Введіть місто й адресу вручну.»                                                             |
| Change     | Title and confirm «Змінити час»; fields prefilled                                                                                |
| Errors     | On the field: «Вкажіть місто.», «Вкажіть адресу.», «Цей час уже минув.», «Такого часу немає…»; date and time as in `slot-fields` |
| No change  | «Змініть дату, час, місто або адресу.» in `error`                                                                                |
| Focus      | Place, else city. On submit error: first bad field                                                                               |
| Phone      | One column; the sheet scrolls, footer stays; long address wraps                                                                  |

**No-show:** `PipelineFormDialog`, title and confirm «Кандидат не зʼявився», «Коментар» required («Додайте коментар»). Opened from an outline button in the block (not the phone sticky action) and from «Дії з кандидатурою».

## 4. Result with PDF

New `polygraph/result-dialog.tsx` and `polygraph/pdf-field.tsx`. Order: file, «Результат» (two radios, none checked), «Коментар» (required), footer «Скасувати» · «Зберегти результат».

| Upload state | Content                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------ |
| Empty        | «Завантажити PDF»: button and drop zone; phone opens the file picker                       |
| Uploading    | file name, progress bar (`role="progressbar"`), «Скасувати»                                |
| Done         | «Висновок завантажено», file name, size, «Замінити файл»                                   |
| Wrong file   | «Потрібен PDF-файл до 15 МБ», the field is empty                                           |
| Failed       | present upload error text of the CV upload + «Спробувати ще раз»; outcome and comment stay |

| Item           | Spec                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| No file        | Confirm `aria-disabled`, visible reason «Спершу завантажте висновок (PDF).»                                      |
| Validation     | «Оберіть результат.», «Додайте коментар»                                                                         |
| Close          | Allowed while uploading; the upload stops                                                                        |
| Refused        | «Результат можна внести після початку поліграфа.» in `error`                                                     |
| After a return | Prefilled outcome, comment and last file («Висновок завантажено»); «Замінити файл» is optional. Old file is kept |
| Focus          | The upload button. After upload, first radio. Upload result is announced                                         |

## 5. Check (Head HR, Admin)

| Action                     | Dialog                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| «Підтвердити»              | «Результат: {Пройдено або Не пройдено}» + pass «Кандидатура перейде на етап «Офер».» or fail «Кандидатура залишиться…». Optional comment. Neutral tone |
| «Не підтверджено»          | «Кандидатура залишиться на етапі «Поліграф». Далі: відмова або новий поліграф.» Comment required. Destructive tone                                     |
| «Повернути на виправлення» | Title and confirm are the same words, comment required. Neutral tone, no extra sentence                                                                |
| «…ще раз»                  | «Попередні спроби залишаться в історії.», HR radios (previous checked), comment required                                                               |
| «Відмовити»                | Present close dialog; reason «Поліграф не пройдено» preselected, offered only here                                                                     |

File: `polygraph/review-dialogs.tsx`. Refused pass on a non-open vacancy shows the server text; the attempt stays waiting. The PDF button is in the block, so Head HR reads it before the dialog; on a phone the new tab keeps the card.

## 6. Ready message, close, move back

| Item         | Spec                                                                                                                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Message      | `candidates/candidate-screening-message.tsx` with a new kind `POLYGRAPH` (invitation, new time, «Як знайти» line)                                                                                                                                           |
| Visibility   | D244; not after the start, after a no-show or on a cancelled vacancy                                                                                                                                                                                        |
| Cancellation | `candidates/candidate-cancellation-notice.tsx`, «Повідомте кандидата»; before the card closes if access is lost: a dialog that replaces the stage toast and stays until the candidate list opens; on the board a dialog after reject, withdraw or move back |
| Move back    | `applications/move-back-dialog.tsx`: «Незавершений поліграф буде скасовано.»; from «Офер» «Буде створено нову спробу поліграфа.»                                                                                                                            |

## 7. «Головна», tasks

New `home/polygraph-queue.tsx`, imported statically (a lazy chunk moves the rows below on a phone), only for HR and Head HR, under «Мої задачі».

```
Поліграф
Олена Гнатюк · V-0012 · Медіабаєр        Очікує перевірки
14.01.2027, 11:00 · Ірина Коваль
```

| Item   | Spec                                                                                                                                                                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rows   | Whole row links to the card (44 px+): name, vacancy, state words, time, HR or «Не призначено». No result                                                                                                                                                                     |
| Order  | Server order (stories UI-01-1). 30, then «Показати ще»                                                                                                                                                                                                                       |
| Phone  | Three stacked lines, name first                                                                                                                                                                                                                                              |
| States | 3 skeleton rows · «Немає кандидатів на етапі поліграфа» · Head HR with candidates at the stage but nothing to check: «Немає результатів на перевірку» · HR with candidates at the stage, none assigned to him: «Немає поліграфів, призначених вам» (D262) · error with retry |
| Tasks  | Present `home/my-task-row.tsx` with the six titles of the stories; no inline buttons, no «Прострочено»                                                                                                                                                                       |

## 8. Board, stepper, history, calendar

| Place   | Spec                                                                                                                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Board   | State words on the card; drag to «Офер» refused with «На «Офер» кандидат переходить після підтвердження результату.»; «Перемістити в…» shows the same reason                                            |
| Stepper | «Поліграф»: time, place, outcome by role                                                                                                                                                                |
| History | Texts of §7 stories. A return: «Результат поліграфа повернуто на виправлення», for HR, Head HR, Admin only. Recruiter, Head Recruiter and Team Lead see neither that row nor the second-file row (D258) |
| Audit   | File link: existing «Видано посилання на файл кандидата»; other polygraph actions reuse history texts                                                                                                   |

`calendar/calendar-event-panel.tsx` and `calendar-row.tsx`, `calendar-grid.tsx`: event «Поліграф», 60 min, stage accent; type filter «Поліграф»; subtitle «Усі події: скринінги, співбесіди та поліграфи». Panel: time, «Місце» (city, address, wraps), «Учасники» (HR-менеджер and the Head HR of the vertical, each with the role, D260), «Відкрити картку», «Додати в календар». No-show and finished: muted with `calendar-state-badge`; cancelled hidden. No result.

## 9. Admin: places

New `app/(app)/settings/polygraph-places/page.tsx`, `settings/polygraph-places-view.tsx`; item in `settings/settings-nav.tsx`, Admin only.

| Item   | Spec                                                                                                                                                                          |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Head   | «Місця для поліграфа», «Додати місце»                                                                                                                                         |
| List   | Desktop table «Назва», «Місто», «Адреса», «Як знайти»; phone cards. Buttons «Редагувати», «Вимкнути» or «Увімкнути»                                                           |
| Off    | Muted row; «Увімкнути» says the state in words. No delete, no confirm (reversible)                                                                                            |
| Dialog | Name*, city*, address*, «Як знайти» (textarea, 500). Errors «Введіть назву.», «Вкажіть місто.», «Вкажіть адресу.», «Не більше {max} символів.», «Місце з такою назвою вже є.» |
| Focus  | First field; close → the opener; after add → the new row                                                                                                                      |
| States | Skeleton rows · «Ще немає місць» + «Додати місце» · error with retry · MFA gate as other settings                                                                             |

Deactivation and role removal (`settings/user-activation-dialog.tsx`, `edit-roles-dialog.tsx`, `open-applications-section.tsx`): list under «Поліграф», one «HR-менеджер» select per attempt; confirm blocked until all are chosen.

## 10. Card size

| Chunk                                  | Loads                 |
| -------------------------------------- | --------------------- |
| Polygraph block                        | Stage with an attempt |
| Each dialog (assign, schedule, review) | On open               |
| Result dialog with upload              | On open               |
| Ready message, cancellation notice     | Present chunks        |

Eager: one `LazyPart` mount and the action ids. Stepper captions are eager: measure in the first card slice; if 185 kB is at risk, move them into the block.

## 11. Screenshots (desktop and phone, light and dark)

| №             | Screen                                                                   |
| ------------- | ------------------------------------------------------------------------ |
| 314           | Card moves at «Поліграф»: entry, rejection, return to and from the stage |
| 391, 392, 393 | Admin: places list, place dialog with field errors, empty list           |
| 394, 395      | Admin: deactivation and role removal with open polygraphs                |
| 403           | HR: unassigned with «Взяти собі»; assigned                               |
| 404           | Recruiter: unassigned, no HR actions                                     |
| 405           | Head HR: assign and reassign dialogs                                     |
| 406           | HR: schedule and reschedule dialogs with a place                         |
| 407           | HR: no-show dialog                                                       |
| 408           | HR: ready message for the candidate                                      |
| 409           | Calendar: month list, week, day, panel                                   |
| 410           | Board: state chips, move-back and «Офер» refusal                         |
| 411           | History of the polygraph                                                 |
| 412           | Cancellation text                                                        |
| 413           | HR: result dialog, no file                                               |
| 414           | Head HR: confirm dialog                                                  |
| 415           | Head HR: second attempt and earlier attempts                             |
| 416           | HR and Head HR home: queue and tasks                                     |
| 417           | Board: cancellation text                                                 |
| 418           | HR: schedule dialog, empty place list                                    |
| 419           | HR: schedule dialog, field errors                                        |
| 420           | HR: result dialog, uploading                                             |
| 421           | HR: result dialog, uploaded                                              |
| 422           | HR: result dialog, wrong file                                            |
| 423           | Recruiter: «Очікує висновку»                                             |
| 424           | Head HR: card with the three decisions                                   |
| 425           | Head HR: return dialog                                                   |
| 426           | HR: returned result                                                      |
| 427           | Head HR: retake dialog                                                   |

## 12. Further texts (D256)

All are D256.

| Place                                          | Text                                           |
| ---------------------------------------------- | ---------------------------------------------- |
| return button and dialog                       | «Повернути на виправлення»                     |
| state after a return (HR, Head HR, Admin)      | «Повернуто на виправлення»                     |
| history and audit line of a return             | «Результат поліграфа повернуто на виправлення» |
| audit of the places list                       | «Змінено місця для поліграфа»                  |
| Head HR queue, candidates but nothing to check | «Немає результатів на перевірку»               |

## 13. Open points

| #   | Point                                                                                         | Taken here                                                      |
| --- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | May HR keep the same PDF after a return (only the outcome or comment was wrong)?              | yes                                                             |
| 2   | «Не призначено» means both no HR and no time                                                  | second line shows the HR                                        |
| 3   | Head HR queue can be empty while sessions are scheduled                                       | own empty text (D256)                                           |
| 4   | A return has no history text of its own                                                       | own line (D256)                                                 |
| 5   | «Як знайти» after city or address are edited: does the server drop the place?                 | show and send only while equal (D258)                           |
| 6   | The board and stepper must get state words without any result                                 | B5                                                              |
| 7   | After a correction others see «Висновок поліграфа завантажено» twice, which hints at a return | only authorized HR, Head HR and Admin see the second row (D258) |
