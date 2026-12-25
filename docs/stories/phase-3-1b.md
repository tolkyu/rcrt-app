# Phase 3.1b — Comments, @mentions, private notes on the candidate card · User stories

> **Status: decisions D226–D236 (§6) approved by owner 2026-12-25.** Design: ADR-027.
> Sources: PRD CAND-04, CAND-07, PIPE-08, HIST-01..03, VIS-01..03, UI-07, ARCH-04; D48, D52, D56, D146, D157, D177, D178, D188, D192, D194 (11), D209, D225; ADR-024 (§1 table, Q11); ADR-003; `docs/authz-matrix.md` §2.2 (`comment.create`); `docs/erd.md` (`comment`, `comment_mention`); `docs/ux/wireframes/candidate-card.md`; `docs/ux/glossary.md`.
> Texts: §5 (D236).

## 1. Scope

| In 3.1b                                                   | Source                       |
| --------------------------------------------------------- | ---------------------------- |
| Comments on the candidate card: read, write, edit, delete | CAND-04, PIPE-08, D178, D194 |
| @mentions of people who may open the application          | PIPE-08, D178                |
| Event with recipients for a mention                       | D177, NOTIF                  |
| History row for a comment                                 | HIST-01                      |
| Private notes, visible to the author only                 | CAND-07, D56, D192           |

| Not in 3.1b                                      | Goes to                          |
| ------------------------------------------------ | -------------------------------- |
| Bell and delivery of notifications               | Phase 5 (D177)                   |
| Any letter                                       | never (D209)                     |
| Comments on vacancies; replies, reactions, files | not in PRD                       |
| Comment search, export, statistics               | not in PRD (notes: forbidden)    |
| Purge itself                                     | Phase 5 (columns are marked now) |

### What exists in the code

| Exists                                                                                  | Missing                                               |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Permission `comment.create` in `server/authz/permissions.ts` and in role grants; unused | Tables `comment`, `comment_mention`, notes (ERD only) |
| History feed with filters `all, stages, fields, files`; scope by application            | Comment events, filter, row                           |
| `server/services/shared/addressees.ts` (recipients of events)                           | Mention list endpoint; no user directory endpoint     |
| Purgeable side row of events (`entity_event_pii`)                                       | Purge job (Phase 5)                                   |

**Finding for the architect:** `comment.create` is declared on the **candidate** resource. D178 gives the right per **application**. The check must use `application.read` of that application.

## 2. Shared rules

- A comment belongs to one application (D226). Who reads the application reads and writes its comments (D178). Nobody else.
- Out of scope → 404. Finance → 404. Other vertical → 404.
- Private notes belong to the candidate and to one author.
- Plain text. Kyiv time. Soft delete. `expectedVersion` on edit and delete, idempotency and rate limit as other writes.
- A comment or a note does not change the application `version` and does not count as candidate activity (BONUS-05 window).
- No text of a comment or a note in logs, Sentry, event payloads, audit rows or the change feed.
- Statistics: none.

### 2.1 Who sees and does what (comments)

| Action         | Admin | Head Recruiter (vertical) | Recruiter owner or sourcer | Team Lead of the application | Head HR / HR         | Other Recruiter, other TL | Finance |
| -------------- | ----- | ------------------------- | -------------------------- | ---------------------------- | -------------------- | ------------------------- | ------- |
| Read           | yes   | yes                       | yes                        | yes, from «У тімліда»        | yes, from «Поліграф» | 404                       | 404     |
| Write, mention | yes   | yes                       | yes                        | yes, from «У тімліда»        | yes, from «Поліграф» | 404                       | 404     |
| Edit           | own   | own                       | own                        | own                          | own                  | 404                       | 404     |
| Delete         | any   | any                       | own                        | own                          | own                  | 404                       | 404     |

- «From «Поліграф»» means the application reached that stage. After a move back below it, HR and Head HR lose the comments, their own too. The same for a Team Lead below «У тімліда».
- A Team Lead and HR see **all** comments of an application they can read, also those written before they got access (D227).
- A Team Lead of a closed application (refused, withdrawn or probation failed) sees only the comments written up to the close, in the text they had then, and his own; so he does not learn that the candidate was passed on (D225).
- A Team Lead never sees comments of another application of the same candidate (D52, D188). The next Team Lead after a hand-over starts with no comments.
- HR and Head HR see comments of each application that reached «Поліграф», and no other.

### 2.2 Private notes

| Who                                                              | Can                                      |
| ---------------------------------------------------------------- | ---------------------------------------- |
| Every user who can open the card (Admin, HREC, REC, HHR, HR, TL) | create, read, edit, delete **own** notes |
| Everyone else, Admin included, on another person's note          | nothing: not listed, not counted, 404    |
| Finance                                                          | 404 (no card)                            |

## 3. Stories

### STORY-CAND-04-2: Read comments

As a **Team Lead in Гемблінг**, I want to see the discussion about my candidate, so that I decide with the facts.

- Given an application I can read, When I open the card, Then I see its comments, newest last, with author, role, Kyiv time and «змінено» after an edit; 30 at once, «Показати ще» for older ones.
- Given two applications of one candidate, When I switch the application, Then the list changes with it.
- Given a candidate in the talent pool without an application, Then «Коментарі доступні, коли кандидата додано на вакансію.» (D226).
- Given another user adds a comment, Then my list updates without reload.
- (negative) Taras opens Vasyl's application → 404. The next Team Lead sees none of the previous application's comments. HR before «Поліграф» → 404. A recruiter who owns or sourced only the candidate, not this application → 404. Finance → 404.

**Data:** application, cursor. **Events / notifications:** none. **Edges:** deactivated author shows with «неактивний»; closed application and closed vacancy show all comments, except to the Team Lead of a closed application (D235); deleted candidate or application → 404.

### STORY-CAND-04-3: Write a comment

As a **Recruiter in Гемблінг**, I want to leave a comment on the application, so that the team has the context.

- Given an application I can read, When I send 1–2000 characters, Then the comment appears at once, and history shows «Додано коментар» without the text.
- Given the composer, Then it shows «Коментар бачать усі, хто бачить кандидатуру.» and «Не вказуйте контакти та зарплату в коментарях.»
- Given only spaces or more than 2000 characters → refused on the field; the text stays.
- Given a save error, Then the optimistic comment is removed, the text returns to the field and an error shows.
- Given a closed application or a `CANCELLED` vacancy, Then writing is allowed (D235). The Team Lead of a closed application does not see what others write or change after the close.
- (negative) A user without read access → 404 by screen and by request; Finance → 404. Access lost while typing → refused, nothing saved.

**Data:** application, text, mentioned user ids, idempotency key. **Events:** `comment.added` (ids only). **Notifications:** STORY-CAND-04-4. **Edges:** double click → one comment; two users at once → both saved; withdrawal at the same moment → the comment is saved (the application is still readable).

### STORY-CAND-04-4: Mention a colleague with @

As a **Recruiter**, I want to mention a colleague, so that he knows I need his answer.

- Given I type «@» and letters, Then the list shows only **active users who can read this application**, without me: Admin, Head Recruiter of the vertical, owner and sourcer, the Team Lead from «У тімліда», Head HR and HR from «Поліграф» (D231). Each row shows name and role.
- Given no match, Then «Нікого не знайдено».
- When I send the comment, Then `comment.added` stores the mentioned users as recipients. Nothing is delivered until Phase 5; no letter (D209).
- Given a mentioned user lost access between the choice and the send, Then «Цю людину не можна згадати: вона не бачить кандидатуру.», nothing saved, the text stays.
- Given more than 10 mentions → «Можна згадати не більше 10 людей.»
- Given an edit adds a mention, Then only the new person is a recipient; a removed mention is not recalled.
- Given a mentioned user loses access or is deactivated later, Then his name stays in the text; the mention gives him no access.
- (negative) Finance, a user of another vertical, another Team Lead and an inactive user are never offered; their id sent in a request is refused. The list never shows email, phone or Telegram.

**Data:** user ids, not names typed as text. **Edges:** two users with the same name differ by role; the same person twice counts once.

### STORY-CAND-04-5: Edit and delete

As an **author**, I want to correct or remove my comment.

- Given my comment, When I save a changed text, Then it shows «змінено»; the previous text is kept only in the purgeable part and is not shown (D228).
- Given I delete and confirm «Видалити коментар?», Then everyone sees «Коментар видалено» with author and time.
- Given an Admin or the Head Recruiter of the vertical, Then they may delete another user's comment, not edit it.
- Given someone changed or deleted it meanwhile → «Коментар уже змінили. Оновіть сторінку.»
- (negative) Recruiter, Team Lead, HR cannot delete another's comment (403); nobody edits another's comment (403); no access to the application → 404, also for the author.

**Events:** `comment.edited`, `comment.deleted` (ids only; no history row). **Notifications:** none.

### STORY-CAND-04-6: «Вас згадали» in «Мої задачі» (D233)

As a **Team Lead on a phone**, I see that a colleague mentioned me, before the bell exists.

- Given a mention, Then a task «Вас згадали в коментарі» with candidate and vacancy shows until the end of Kyiv day 3. Example: Mon 04.01.2027 → until the end of Thu 07.01.
- Given the comment is deleted or I lose access, Then the task disappears.
- Given several comments on one application, Then one task.
- (negative) The task never shows the comment text; no task for the author or for Finance.

### STORY-CAND-07-1: Private notes

As any **user of the card**, for example the **Team Lead**, I want notes that only I see.

- Given the card, Then the block «Приватні нотатки» shows «Бачите лише ви», my notes newest first and «+ Нотатка».
- When I save 1–2000 characters, Then the note appears only to me.
- When I edit or delete my note, Then only my list changes.
- Given 50 notes of mine on this candidate → «Можна зберегти не більше 50 нотаток про кандидата.»
- Given I lose access to the card, Then my notes are hidden and return when access returns.
- Given the card is merged into another, Then my notes show on the surviving card if I can open it.
- Given my account is deactivated, Then nobody reads the notes; after reactivation I do.
- Given a soft-deleted candidate, Then notes are hidden; restore brings them back; purge removes them (ARCH-04).
- (negative) Admin, Head Recruiter, Head HR: no list, no count, no direct request (404). Notes never appear in history, search, palette, export, statistics, another user's payload or live updates.

**Data:** candidate, text. **Events:** none in any timeline. **Audit:** author, time, action «Додано / Змінено / Видалено приватну нотатку»; never the text (D192). **Notifications:** none. **Edges:** the same note edited in two tabs → the second gets a conflict.

### STORY-HIST-01-2: Comment in the history

- Given a comment was added, Then the history shows who and when, «Додано коментар», to readers of that application; the filter «Коментарі» shows only these rows (D232).
- (negative) No comment text in the feed; no row for a private note; a user without the application sees no row.

### 3.x States and phone (all stories)

| State   | Comments                                                                  | Notes                                                  |
| ------- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| Loading | 3 skeleton rows after 150 ms                                              | 2 skeleton rows                                        |
| Empty   | «Коментарів ще немає.» + composer                                         | «Нотаток ще немає.» + «+ Нотатка»                      |
| Error   | «Не вдалося завантажити коментарі» + «Спробувати ще раз»                  | «Не вдалося завантажити нотатки» + «Спробувати ще раз» |
| Saving  | optimistic; rollback keeps the text (UI-07)                               | button busy                                            |
| Phone   | own tab «Коментарі»; targets 44 px; mention list stays above the keyboard | in tab «Інфо», below the profile                       |
| Desktop | block for the selected application under the pipeline panel               | right column                                           |

The unsent text survives a tab switch on the card. It is not stored after leaving the page.

## 4. Slices (≤ about 400 lines of diff)

| Id  | Content                                                                      | Depends | Shared files                                                                                             | Start while 3.3 changes the card                      |
| --- | ---------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| K1  | Migration (comment, mention, note), PII tags, indexes, seed                  | —       | `server/db/schema.ts`, migrations, seed                                                                  | yes; agree the migration number (next after 0044)     |
| K2  | Comment scope, repository, service, API, events, audit, allowed/denied tests | K1      | `authz/permissions.ts`, `authz/candidate-scope.ts`, `events/index.ts`, `lib/audit-constants.ts`, OpenAPI | yes; small additive edits                             |
| K3  | Mention list, validation, recipients                                         | K2      | OpenAPI                                                                                                  | yes                                                   |
| N1  | Private notes service, API, tests                                            | K1      | `candidate-scope.ts`, `audit-constants.ts`, OpenAPI                                                      | yes                                                   |
| H1  | History row and filter                                                       | K2      | `lib/candidate-history.ts`, history row, `uk.json`                                                       | yes; 3.3 adds no history types (ADR-026)              |
| V1  | Comments block: list and composer (lazy chunk)                               | K2      | `candidate-card-view.tsx` (tab and mount), `uk.json`                                                     | component yes; **mount after R11 and R13 are merged** |
| V2  | Mention picker, edit, delete                                                 | K3, V1  | `uk.json`                                                                                                | yes, after V1                                         |
| V3  | Private notes block                                                          | N1      | `candidate-card-view.tsx`, `uk.json`                                                                     | component yes; mount with V1                          |
| T1  | Task «Вас згадали»                                                           | K3      | `repositories/tasks.ts`, `components/home/*`                                                             | **no: after R9** (same task code)                     |
| Q1  | E2E, Newman, screenshots, bundle and query checks, PROGRESS                  | all     | screenshots                                                                                              | after R11, R13                                        |

Order: K1 → (K2, N1) → (K3, H1) → (V1, V3) → V2 → T1 → Q1. Security review: K2, K3, N1. Performance check: V1 (card bundle headroom is small).

## 5. New texts (D236, approved by owner 2026-12-25)

| #   | Place              | Text                                                                                 |
| --- | ------------------ | ------------------------------------------------------------------------------------ |
| 1   | composer field     | «Напишіть коментар. Згадати колегу — через @.»                                       |
| 2   | composer button    | «Додати»                                                                             |
| 3   | composer hint      | «Коментар бачать усі, хто бачить кандидатуру.»                                       |
| 4   | composer hint      | «Не вказуйте контакти та зарплату в коментарях.»                                     |
| 5   | empty              | «Коментарів ще немає.»                                                               |
| 6   | pool candidate     | «Коментарі доступні, коли кандидата додано на вакансію.»                             |
| 7   | load error         | «Не вдалося завантажити коментарі»                                                   |
| 8   | save error         | «Не вдалося зберегти. Спробуйте ще раз.»                                             |
| 9   | edited mark        | «змінено»                                                                            |
| 10  | deleted comment    | «Коментар видалено»                                                                  |
| 11  | confirm            | «Видалити коментар?»                                                                 |
| 12  | conflict           | «Коментар уже змінили. Оновіть сторінку.»                                            |
| 13  | mention list       | «Нікого не знайдено»                                                                 |
| 14  | mention refused    | «Цю людину не можна згадати: вона не бачить кандидатуру.»                            |
| 15  | mention limit      | «Можна згадати не більше 10 людей.»                                                  |
| 16  | history row, audit | «Додано коментар»                                                                    |
| 17  | audit              | «Змінено коментар» · «Видалено коментар»                                             |
| 18  | task               | «Вас згадали в коментарі»                                                            |
| 19  | notes empty        | «Нотаток ще немає.»                                                                  |
| 20  | notes load error   | «Не вдалося завантажити нотатки»                                                     |
| 21  | notes confirm      | «Видалити нотатку?»                                                                  |
| 22  | notes conflict     | «Нотатку вже змінили. Оновіть сторінку.»                                             |
| 23  | notes limit        | «Можна зберегти не більше 50 нотаток про кандидата.»                                 |
| 24  | audit              | «Додано приватну нотатку» · «Змінено приватну нотатку» · «Видалено приватну нотатку» |

Reused: «Коментарі», «Приватні нотатки», «Бачите лише ви», «+ Нотатка» (wireframe, glossary); «Показати ще», «Спробувати ще раз», «Редагувати», «Видалити», «Зберегти», «Скасувати», «Скоротіть коментар до {max} символів».

## 6. Decisions (approved by owner 2026-12-25)

| ID   | Question                                                           | Options                                                                                                                       | Recommendation, reason                                                                                                                                                                                                                                                               |
| ---- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D226 | What does a comment belong to?                                     | a) one application; pool candidate has only private notes; b) also candidate-level comments for Admin, HREC, owner/sourcer    | a) — D178 gives the right per application; a shared thread would show one Lead's view to another                                                                                                                                                                                     |
| D227 | Do a Team Lead and HR see comments written before they got access? | a) yes, all of the application; b) only from that moment                                                                      | a) — D178 «everyone who sees the application». The composer says who reads                                                                                                                                                                                                           |
| D228 | Edit and delete                                                    | a) author edits and deletes; Admin and Head Recruiter delete; old text kept purgeable, not shown; b) only 15 minutes; c) none | a)                                                                                                                                                                                                                                                                                   |
| D229 | Format                                                             | a) plain text with line breaks; b) rich text (ERD `body_doc`)                                                                 | a) — no editor library on a card with little bundle room                                                                                                                                                                                                                             |
| D230 | Limits                                                             | a) comment 2000, 10 mentions, 30 per page, note 2000, 50 notes per author and candidate; b) other                             | a) — same length as screening notes                                                                                                                                                                                                                                                  |
| D231 | Whom may I mention?                                                | a) only active users who read this application; b) anyone of the vertical, without access                                     | a) — no leak, no dead mention                                                                                                                                                                                                                                                        |
| D232 | Where do comments show?                                            | a) own block; history only «Додано коментар»; b) full texts inside the history feed (wireframe)                               | a) — editable text does not mix with the append-only feed                                                                                                                                                                                                                            |
| D233 | How does a mentioned person learn before Phase 5?                  | a) he does not; bell in Phase 5; b) task «Вас згадали» for 3 Kyiv days                                                        | b) — else a mention has no effect for months. Cost: slice T1                                                                                                                                                                                                                         |
| D234 | Private note after loss of access or merge                         | a) hidden while no access, follows the merged card; b) deleted                                                                | a)                                                                                                                                                                                                                                                                                   |
| D235 | Comments on a closed application                                   | a) allowed for all who read it; b) forbidden; c) allowed, hidden from the Team Lead                                           | **Approved as corrected:** comments stay allowed. A Team Lead of a closed application (refused, withdrawn or probation failed) sees only the comments written up to the close, in the text they had then, and his own; so he does not learn that the candidate was passed on (D225). |
| D236 | New texts §5                                                       | a) approve; b) edit                                                                                                           | a)                                                                                                                                                                                                                                                                                   |

Nothing here needs a paid service, real data deletion, a stack change or the Telegram bot.

## 7. Traceability

| PRD / decision | Stories              | Tests      |
| -------------- | -------------------- | ---------- |
| CAND-04, D52   | CAND-04-2, -3, -5    | pending QA |
| PIPE-08, D178  | CAND-04-3, -4        | pending QA |
| D177, NOTIF    | CAND-04-4, -6        | pending QA |
| CAND-07, D192  | CAND-07-1            | pending QA |
| HIST-01..03    | HIST-01-2, CAND-04-5 | pending QA |
| ARCH-04        | CAND-07-1, K1        | pending QA |

## 8. Status

- **Ready for design:** read, write, mention, private notes.
- **Questions closed:** D226–D236 approved by owner 2026-12-25.
