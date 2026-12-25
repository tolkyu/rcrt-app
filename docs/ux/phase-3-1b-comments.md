# Phase 3.1b — comments, mentions, private notes: design

> Behaviour: `docs/stories/phase-3-1b.md`, ADR-027 (branch `p31b-comments`), D226–D236 approved, D235 with the cut (§0.2).
> Texts: D236 only, as «#n» of stories §5, plus reused ones. Further texts in §10 are D237, approved 2026-12-25.

## 0. Common

### 0.1 Rules

| Topic   | Rule                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------ |
| Actions | Server flags per thread and per comment. No right → no control, no request                       |
| Privacy | Comment or note text never in a toast, task, history, URL or live-region announcement of others  |
| Lazy    | Comments, mention picker, notes are separate chunks. Card limit 185 kB (now 180.47)              |
| Targets | 44 px or more. No hover-only information or actions                                              |
| Drafts  | Kept per application (comments) and per candidate (notes) while on the card; cleared with access |
| Success | No toast. The item appears in place                                                              |
| Times   | Europe/Kyiv, format of the history feed                                                          |

### 0.2 D235 as approved

Comments stay allowed after a close. A Team Lead of a closed application (the «cut viewer») sees other people's comments created up to the close, in the text they had then, plus all his own, also new ones. A deleted comment loses its text for him too. For everyone else nothing changes: edit and delete work as in D228.

| On the cut viewer's screen                           | Rule                                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Composer                                             | Shown, the same as on an open application, with #3 and #4. No Y5                                           |
| His own comments, old and new                        | Current text, «змінено», menu «Редагувати» and «Видалити» as usual                                         |
| Another's comment, added after the close             | Not sent. No gap, placeholder or count                                                                     |
| Another's comment, edited after the close            | Text of the close. «змінено» only if it was edited before the close. Later mentions are not shown          |
| Another's comment, deleted before or after the close | «Коментар видалено», as for everyone: a deletion always removes the text (ADR-027 §4)                      |
| His own, deleted by a moderator at any time          | «Коментар видалено»                                                                                        |
| List, paging                                         | Cut on the server before paging. «Показати ще» counts only what he may see                                 |
| Empty thread                                         | #5, the same as a thread with nothing hidden                                                               |
| History                                              | No «Додано коментар» row of others after the close, also under the filter «Коментарі». His own show        |
| Counts, live updates                                 | No counter anywhere. A refetch brings nothing new from others                                              |
| His mention list                                     | The normal one: people who read this application. No mark that it is closed, no one of another application |
| Mention of him by others                             | Not offered on a closed application; a sent id is refused, #14. So no new task                             |

Closed means `REJECTED`, `WITHDRAWN`, `PROBATION_FAILED`. `PROBATION_PASSED` has no cut. The cut applies only when the Team Lead role is the sole way to read. After an undone rejection or «Повернути в роботу» of the same application he sees all comments.

## 1. Place on the card

```
Desktop 1440, lg
┌ info column ─────────────────────────────┐  ┌ right column ───────────────┐
│ Info cells                               │  │ Profile                     │
│ Application selector                     │  │ ┌ 🔒 Приватні нотатки ────┐ │
│ Stepper                                  │  │ │ Бачите лише ви          │ │
│ Pipeline panel (chain, status,           │  │ └─────────────────────────┘ │
│   screening, actions)                    │  │ CV                          │
│ Коментарі   ← selected application       │  │ Attachments                 │
└──────────────────────────────────────────┘  └─────────────────────────────┘
History: present position, unchanged.

Phone 390
[ Інфо | Коментарі | Історія ]
Інфо:      info, selector, stepper, panel, profile, notes, CV, attachments
Коментарі: selector, comments
```

(The lock is a lucide `Lock` icon, not an emoji.)

| Item           | Spec                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| Tab            | Third value of `CardTab`, `lg:hidden` control as now. No count                                                |
| Selector       | On the phone tab «Коментарі» the application selector is repeated above the thread when there are two or more |
| Who            | Block only when the server allows the thread. Below the needed stage: not rendered, no placeholder            |
| Deep link      | `?app={id}&tab=comments`: opens the tab, focuses the heading, scrolls to the newest comment                   |
| Vacancy drawer | Nothing new                                                                                                   |

## 2. Comments block

```
Коментарі
[ Показати ще ]
(ОМ) Олена Мельник · Керівник рекрутингу                      [⋯]
     12.11, 14:05 · змінено
     @Василь Мороз подивись, будь ласка, портфоліо.
(ВМ) Василь Мороз · Тімлід · неактивний
     12.11, 15:10
     Коментар видалено
┌──────────────────────────────────────────────┐
│ Напишіть коментар. Згадати колегу — через @. │
└──────────────────────────────────────────────┘
[Василь Мороз]                          [ Додати ]
Коментар бачать усі, хто бачить кандидатуру.
Не вказуйте контакти та зарплату в коментарях.
```

| Part      | Spec                                                                                                                 |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| Frame     | `section` with `h2`; `ol`, oldest to newest. No inner scroll                                                         |
| Item      | `Avatar`, name, role, time, «змінено» (#9), deactivated «неактивний». `whitespace-pre-wrap`, wrap anywhere. No links |
| Mention   | «@Ім'я» in `font-medium`; not a link                                                                                 |
| Menu      | `RowActionsMenu` (sheet on phone): «Редагувати», «Видалити», per flags. No flag → no button. Name: «Дії»             |
| Deleted   | Author and time stay; body #10 in `text-muted-foreground`; no menu                                                   |
| Field     | `textarea`, 3 rows, grows to 8. Placeholder #1; accessible name «Коментар»                                           |
| Hints     | #3 and #4 always visible under the field, `aria-describedby`                                                         |
| Send      | Button #2. Ctrl/Cmd+Enter. Enter is a new line                                                                       |
| Long text | No hard cut. Over 2000: «Скоротіть коментар до {max} символів» under the field. Empty: «Додайте коментар»            |
| Phone     | Composer in the flow after the list (no sticky bar over the bottom navigation)                                       |

### 2.1 Long thread

| Item        | Spec                                                                                    |
| ----------- | --------------------------------------------------------------------------------------- |
| Page        | Newest 30. «Показати ще» above the list, only if older ones exist                       |
| After load  | Scroll position holds; focus on the first loaded item                                   |
| Older fails | #7 + «Спробувати ще раз» at the top; loaded comments stay                               |
| Live        | New comments are appended. No focus move, no scroll, no announcement. Open editor stays |

## 3. Mention picker

| Topic          | Spec                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Open           | «@» at the start or after a space. Filter by the letters typed (up to two words), case-insensitive                                  |
| Data           | Server search by `q`, debounce 200 ms, at most 10 rows, no total (ADR-027). Old rows stay while loading; first load 3 skeleton rows |
| Row            | `Avatar`, name, role. No email, phone, Telegram                                                                                     |
| Place          | Directly above the field, max height 4.5 rows, own scroll. Never covered by the phone keyboard                                      |
| Keys           | Up/Down move, Enter or Tab choose, Esc closes the list only and keeps the text                                                      |
| Touch          | Rows 44 px; `onPointerDown` keeps focus in the field so the keyboard stays open                                                     |
| ARIA           | `textarea` with `aria-controls`, `aria-activedescendant`, `aria-autocomplete="list"`; list `role="listbox"`, rows `option`          |
| Screen reader  | Polite live region speaks the active row «Ім'я, роль», or #13                                                                       |
| Insert         | «@Ім'я Прізвище » at the caret; the id is kept separately                                                                           |
| Chips          | `Badge` per mentioned person under the field. If the name in the text is edited, the chip goes: nobody is notified silently         |
| Same person    | Counts once                                                                                                                         |
| 11th person    | Not inserted; #15 under the field                                                                                                   |
| No match       | One row #13, not selectable                                                                                                         |
| Load fails     | «Не вдалося завантажити дані» + «Спробувати ще раз» in the list; typing and sending without a mention still work                    |
| Refused (send) | #14 under the field, text stays, the picker data reloads                                                                            |

## 4. Edit and delete

| Topic         | Spec                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| Edit          | Body becomes a field with the text, picker included. «Зберегти», «Скасувати», Esc = «Скасувати». One editor at a time |
| Focus         | Into the field at the end; after save or cancel back to the item's menu button                                        |
| Save          | Optimistic. Failure: the editor returns with the draft and #8                                                         |
| Unchanged     | «Зберегти» closes the editor, no request                                                                              |
| Conflict      | #12 under the field, list refetched, draft stays, «Зберегти» disabled (the text is the reason), «Скасувати» works     |
| Deleted there | Editor closes, row shows #10, #12 under it                                                                            |
| Delete        | `ConfirmDialog`: title #11, body [Y1], «Видалити» destructive, «Скасувати». Not optimistic                            |
| After delete  | Focus on the deleted row                                                                                              |

## 5. States

| State           | Comments                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Loading         | 3 skeleton rows after 150 ms                                                                                  |
| Empty           | #5 + composer                                                                                                 |
| Load error      | #7 + «Спробувати ще раз» (data or chunk)                                                                      |
| Sending         | The comment shows at once with a small spinner beside the time; field clears                                  |
| Save error      | Optimistic item removed, the text returns before anything typed since, #8. Same idempotency key               |
| Access lost     | Refetch; the block or the card disappears by the present card rules                                           |
| Pool, no app    | #6, no list, no field. Notes work                                                                             |
| Closed app      | As open: composer stays. Cut viewer: list by §0.2. Others: Y5 under #3 if the application reached «У тімліда» |
| Closed vacancy  | As open                                                                                                       |
| Deleted or gone | Card rules                                                                                                    |

## 6. Private notes

```
┌╌ [lock] Приватні нотатки ╌╌╌╌╌╌╌╌╌╌╌╌┐
│ Бачите лише ви            [+ Нотатка] │
│ 12.11, 16:00                      [⋯] │
│ Уточнити очікування по грейду.        │
└╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘
```

| Part     | Spec                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------- |
| Add      | «+ Нотатка» opens a field with «Зберегти», «Скасувати». Closed by default                           |
| List     | Newest first, all (50 at most). No author, no avatar                                                |
| Menu     | «Редагувати», «Видалити»; delete dialog #21, body [Y2]                                              |
| States   | Loading 2 skeleton rows · empty #19 + button · load error #20 + «Спробувати ще раз» · save error #8 |
| Conflict | #22, draft stays, «Зберегти» disabled                                                               |
| Limit 50 | «+ Нотатка» disabled with #23 as visible reason (`DisabledReason`)                                  |
| Too long | [Y3]; empty [Y4]                                                                                    |
| Save     | Button busy; no optimistic item                                                                     |

### 6.1 So that a private thing does not go into a comment

| Signal      | Comments                            | Notes                           |
| ----------- | ----------------------------------- | ------------------------------- |
| Place       | Main column; own phone tab          | Right column; phone tab «Інфо»  |
| Look        | Plain thread with names and avatars | Dashed border, muted fill, lock |
| Who reads   | #3 under the field, always          | «Бачите лише ви» under heading  |
| Entry       | Field always open                   | Opens only from «+ Нотатка»     |
| Button word | «Додати»                            | «Зберегти»                      |
| Mentions    | «@» works                           | «@» is plain text, no list      |
| Move        | No action turns one into the other  |                                 |

## 7. Task «Вас згадали» and history

| Topic      | Spec                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------- |
| Task row   | Present `MyTaskRow`: #18, candidate, vacancy. No comment text, no buttons, no «Прострочено»                      |
| Action     | The row link opens the deep link of §1. Phone first: whole link 44 px                                            |
| Life       | To the end of Kyiv day 3; one per application; gone when the comment is deleted or access is lost                |
| History    | Row «Додано коментар» (#16), who and when, no text, no link. Filter «Коментарі» beside the present filters; wrap |
| Edit, del. | No history row                                                                                                   |

## 8. Components and lazy parts

| Reuse                                                                                        | New                          |
| -------------------------------------------------------------------------------------------- | ---------------------------- |
| `Avatar`, `Badge`, `Button`, `Textarea`, `Skeleton`, `RowActionsMenu`, `RowActionsSheet`     | `candidate-comments.tsx`     |
| `ConfirmDialog` through `LazyDialog`, `DisabledReason`, `LoadBoundary`, `useLoadedComponent` | `candidate-mention-list.tsx` |
| `SegmentedControl`, `MyTaskRow`, history row                                                 | `candidate-notes.tsx`        |

| Chunk        | Loads                                     |
| ------------ | ----------------------------------------- |
| Comments     | Card with a readable thread; editor in it |
| Mention list | First «@»                                 |
| Notes        | Every card                                |
| Confirm      | First «Видалити»                          |

Eager code: tab value, two slots and their skeletons; retry comes from `useLoadedComponent`. Drafts live in the chunks, which stay mounted across tab and application switches.

## 9. Screenshots (desktop and phone, light and dark)

| №   | Screen                                                                    |
| --- | ------------------------------------------------------------------------- |
| 380 | Recruiter: thread with edited, deleted, deactivated author, «Показати ще» |
| 381 | Team Lead phone: tab «Коментарі», mention list open                       |
| 382 | Composer errors: mention refused, text too long                           |
| 383 | Edit conflict                                                             |
| 384 | Delete comment confirm                                                    |
| 385 | Previous Team Lead, closed application: composer, own comment after close |
| 386 | Talent-pool candidate: #6 and empty notes                                 |
| 387 | Notes with the add field open                                             |
| 388 | Load errors of both blocks                                                |
| 389 | History with filter «Коментарі»                                           |
| 390 | Team Lead home: task «Вас згадали»                                        |

## 10. Further texts (D237, approved 2026-12-25)

Y5 needs a server flag on the thread: the client cannot tell whether the viewer is cut.

| #   | Place              | Proposed text                                                                               | Without it                                      |
| --- | ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Y1  | delete comment     | «Замість тексту всі побачать «Коментар видалено».»                                          | Confirm does not explain the consequence        |
| Y2  | delete note        | «Нотатку не можна буде відновити.»                                                          | Same                                            |
| Y3  | note too long      | «Скоротіть нотатку до {max} символів»                                                       | The reused text says «коментар» in a note       |
| Y4  | empty note on save | «Напишіть нотатку»                                                                          | No message for an empty note                    |
| Y5  | composer, closed   | «Тімлід не побачить коментарі, додані після закриття кандидатури.» (not for the cut viewer) | #3 lets the writer think the Team Lead reads it |

Reused: «Коментарі», «Коментар», «Приватні нотатки», «Бачите лише ви», «+ Нотатка», «Показати ще», «Спробувати ще раз», «Редагувати», «Видалити», «Зберегти», «Скасувати», «Дії», «неактивний», «Додайте коментар», «Скоротіть коментар до {max} символів», «Не вдалося завантажити дані».

## 11. Parallel slices

| Together             | Condition                                                                            |
| -------------------- | ------------------------------------------------------------------------------------ |
| K2, N1               | After K1 and K0 (contract slice of ADR-027); small overlap in OpenAPI                |
| K3, H1               | After K2; H1 is the history row and filter (ADR-027 also has K0 before K2 and N1)    |
| V1 and V3 components | New files; `uk.json` overlaps. One engineer mounts both in `candidate-card-view.tsx` |
| V2                   | After K3 and V1                                                                      |
| T1                   | After K3 and after 3.3 R9                                                            |

The cut of §0.2 is in K2 (list, revisions, history condition), K3 (mentions), T1 (task), with a test for a comment, an edit and a delete after a close.
