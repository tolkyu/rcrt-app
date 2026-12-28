# Phase 3.5 — Offer («Офер») · User stories

> **Draft, 2026-12-28. Waits for the owner.** Open questions: Q-252 – Q-262 in `docs/OPEN_QUESTIONS.md`. Where a rule depends on a question, it is marked `[Q-nnn]` and shows the **recommended** default, not a decision. Texts of §5 wait for approval.
> Sources: PRD OFFER-01..05, PIPE-03/06/07/10, HIST-01..03, VIS-01..03, UI-01/04/05, NOTIF, AUD, §2.3, ROUTE-05/11, PROB-01/02/05, ROLE-06, BONUS-02, D11, D25, D136, D158, D177, D181, D182, D188, D190, D191, D209, D211, D241; `docs/pipeline-state-machine.md` (T15–T20, T23b, T24, T25b, T29, §4, §9); `docs/authz-matrix.md` §2.3; ERD (`offer`, `offer_template`); ADR-028 (patterns).

## 1. Scope

| In 3.5                                                                                  | Source                 |
| --------------------------------------------------------------------------------------- | ---------------------- |
| One company offer template with merge fields, edited by Admin                           | OFFER-02, D190         |
| Offer draft: salary, start date, probation length, additional terms                     | OFFER-01, OFFER-05     |
| Offer letter PDF: form, preview, download                                               | OFFER-02               |
| «Надіслано вручну», ready message to copy                                               | D209                   |
| Answer: accepted (with confirmed start date), declined (with reason)                    | OFFER-03               |
| Automatic expiry at 23:59 Europe/Kyiv                                                   | OFFER-03, D11          |
| Versions                                                                                | OFFER-04               |
| Reject, withdraw, move back, undo with offers                                           | D241, state machine §4 |
| Salary visibility and audit of salary views                                             | §2.3, AUD-01           |
| Card, board, history, «Мої задачі» for offers                                           | HIST-02, UI-01         |
| Accepted offers count against vacancy places in routing; task for parallel applications | D182, D188             |
| Offers in the deactivation flow                                                         | ROLE-06 `[Q-262]`      |

| Not in 3.5                                                                                                                 | Goes to          |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| «Перший робочий день відбувся», probation record, «Не вийшов на роботу» button, `FILLED` by hires, probation badge and KPI | 3.6              |
| Bonus snapshot at acceptance, tranches                                                                                     | Phase 4          |
| Offer statistics, time-to-offer                                                                                            | Phase 4          |
| Bell, staff reminders; Telegram bot                                                                                        | Phase 5; 6       |
| Any email to the candidate; sending by the app                                                                             | not built (D209) |
| Electronic signature, stamp; candidate answering in the app                                                                | not built (D190) |
| Settings screen for the validity days                                                                                      | `[Q-254]`        |

**Already on main and reused** (checked in this branch):

| Item                                                                                                                                                           | Use in 3.5        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Stage `OFFER` (chip, board column, filters); confirmed polygraph pass moves there                                                                              | entry point       |
| Reject, withdraw, move back at «Офер» (D241); new polygraph attempt on move back                                                                               | add offer effects |
| Permission codes `offer.read`, `offer.salary.read`, `offer.draft`, `offer.send`, `offer.outcome.record`, `probation.length.set` (declared and granted, unused) | gate all actions  |
| `app_setting.offer_validity_days` (default 5)                                                                                                                  | validity          |
| File bucket `offer` (PDF ≤ 5 MB, server-generated file allowed)                                                                                                | letter            |
| Reasons «Кандидат відхилив офер», «Невідповідність зарплатних очікувань»                                                                                       | decline           |
| Currencies UAH / USD / EUR (D158); job runner; ready message block; tasks; version check, idempotency                                                          | as is             |

**Not in the code:** tables `offer`, `offer_template`; any offer action, route or screen; PDF library (`@react-pdf/renderer` from the stack, free, with a free Cyrillic font); expiry job; routing that counts accepted offers.

**What the probation part (3.6) gets:** one `ACCEPTED` offer per application with `confirmed_start_date` and `probation_days`. The application stays at «Офер» until HR confirms the first day. 3.6 does not change the offer.

## 2. Shared rules

- Write order, `expectedVersion`, idempotency, rate limit, soft delete: as `phase-3-2.md`. Every offer write raises the application `version`, the expiry job too. The loser of a race gets 409 `STALE_STATE`, «Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.»
- Order of refusal: no `application.read` → 404; no grant → 403; application out of read scope → 404. Finance → 404.
- An offer action on an application that is not at «Офер» → 409 `INVALID_TRANSITION`.
- The stage does not change with any offer action. A declined or expired offer never closes the application (D190).
- Stored in UTC, shown in Europe/Kyiv. Money in minor units + currency.
- A sent version never changes. Every version and its PDF stay in history.
- Events hold ids and version number only. Salary and terms are read from the version at read time, filtered by role. No amounts, terms or file names in logs, Sentry, URLs or notifications.
- Deleted candidate, application or vacancy → 404, gone from tasks.

### 2.1 Who may do what

| Action                                                     | Admin | Head Recruiter (vertical) | Recruiter (owner / sourcer) | Team Lead of the application | Head HR (vertical) | HR (vertical) | Finance |
| ---------------------------------------------------------- | ----- | ------------------------- | --------------------------- | ---------------------------- | ------------------ | ------------- | ------- |
| Edit the template                                          | yes   | 403                       | 403                         | 403                          | 403                | 403           | 404     |
| Create or edit a draft                                     | yes   | 403                       | 403                         | 403                          | yes                | yes           | 404     |
| New version while one is sent or accepted `[Q-256, Q-257]` | yes   | 403                       | 403                         | 403                          | yes                | 403           | 404     |
| New version after declined or expired                      | yes   | 403                       | 403                         | 403                          | yes                | yes (draft)   | 404     |
| Change the probation length                                | yes   | 403                       | 403                         | 403                          | yes                | 403           | 404     |
| Form the letter, «Надіслано вручну» `[Q-252]`              | yes   | 403                       | 403                         | 403                          | yes                | 403           | 404     |
| Record accepted / declined                                 | yes   | 403                       | 403                         | 403                          | yes                | yes           | 404     |
| Reject at «Офер»                                           | yes   | yes                       | 403                         | 403                          | yes                | yes           | 404     |
| Withdraw                                                   | yes   | yes                       | owner only                  | 403                          | 403                | 403           | 404     |
| Move back to «Поліграф»                                    | yes   | yes                       | 403                         | 403                          | yes                | 403           | 404     |

Head HR and HR read only applications that reached «Поліграф» in their vertical. Another vertical, another Team Lead, another recruiter's candidate → 404. Several roles give the union.

### 2.2 Who sees salary and offer text `[Q-253]`

| What                                                                                 | Admin, Head HR, HR | Head Recruiter, Recruiter (own), Team Lead (own vacancy) | Finance, others |
| ------------------------------------------------------------------------------------ | ------------------ | -------------------------------------------------------- | --------------- |
| Offer state, version number, dates                                                   | yes                | yes                                                      | 404             |
| Draft: salary, terms                                                                 | yes                | no: «Офер готується»                                     | 404             |
| Sent and later: salary, start date, probation length, additional terms, «дійсний до» | yes                | yes (PRD §2.3)                                           | 404             |
| Letter PDF (every version)                                                           | yes                | no                                                       | 404             |
| Decline comment                                                                      | yes                | no                                                       | 404             |

- Hidden fields are absent, not disabled. Board, lists, calendar, history rows and search never hold salary.
- While a new draft exists, the second group reads the last sent version with the state «Офер готується».
- Each response that returns an offer salary and each PDF link is audited (AUD: views of offer salary). PDF link: 60 s, on click, rate limited.
- The vacancy salary range is a separate fact, visible as before (D80).

### 2.3 Vacancy status `[Q-259]`

| Vacancy     | Draft, edit        | Form letter, «Надіслано вручну» | «Прийнято»         | «Відхилено», expiry | Reject, withdraw | Move back |
| ----------- | ------------------ | ------------------------------- | ------------------ | ------------------- | ---------------- | --------- |
| `OPEN`      | yes                | yes                             | yes                | yes                 | yes              | yes       |
| `ON_HOLD`   | yes                | `VACANCY_ON_HOLD`               | `VACANCY_ON_HOLD`  | yes                 | yes              | yes       |
| `FILLED`    | yes                | `VACANCY_NOT_OPEN`              | `VACANCY_NOT_OPEN` | yes                 | yes              | yes       |
| `CANCELLED` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN`              | `VACANCY_NOT_OPEN` | yes                 | yes              | no (D202) |

- A pause does not stop the validity term.
- Accepted offers plus people on probation or passed ≥ places: a warning in the letter and «Прийнято» dialogs, no block. Routing already treats such a vacancy as full (D182).

### 2.4 Offer states

| State        | Card text                                          | Next                                             |
| ------------ | -------------------------------------------------- | ------------------------------------------------ |
| none         | Офер ще не створено                                | draft                                            |
| `DRAFT`      | Чернетка (hidden group: Офер готується)            | edit, form letter, sent, superseded              |
| `SENT`       | Надіслано. Дійсний до {date}                       | accepted, declined, expired, superseded          |
| `ACCEPTED`   | Прийнято                                           | superseded `[Q-257]`; 3.6 confirms the first day |
| `DECLINED`   | Відхилено                                          | new version, reject                              |
| `EXPIRED`    | Термін дії минув                                   | new version, reject                              |
| `SUPERSEDED` | Замінено новою версією, or Скасовано after a close | —                                                |

- At most one version in `DRAFT` or `SENT`, and at most one `ACCEPTED`, per application.
- A formed letter is a property of the draft. An edit of the draft removes the formed letter; it must be formed again.
- A new version is filled from the previous one. Number = previous + 1.

### 2.5 Validity and worked dates `[Q-254]`

Rule (recommended): the person who forms the letter chooses the sending date (default today, not in the past). The letter prints «дійсна до» = sending date + 5 calendar days (D11). The term ends at 23:59 Kyiv of that day. «Надіслано вручну» takes the date from the letter. If that last day has passed, the mark is refused and the letter is formed again.

| Case                     | Example (fixed clock)                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Winter                   | Letter Mon 08.02.2027 → дійсний до Sat 13.02.2027 23:59 Kyiv = 21:59 UTC                  |
| Marked a day later       | Marked 09.02 → still until 13.02                                                          |
| Last minute              | «Прийнято» at 13.02 23:59 works; at 14.02 00:00 → «Термін дії оферу минув.»               |
| Job late                 | 14.02 00:30, job not run yet → card already shows «Термін дії минув», action refused      |
| Summer time change 28.03 | Letter Thu 25.03.2027 → until Tue 30.03.2027 23:59 Kyiv = 20:59 UTC                       |
| Too late to mark         | Letter dated 08.02, mark on 14.02 → refused, form again                                   |
| Holidays, weekends       | Counted; the term does not move                                                           |
| Handover to 3.6          | Accepted 10.02, start 01.03.2027, 60 days → end 29.04.2027 (D185); no extension (PROB-05) |
| Setting changed          | Days changed from 5 to 7 → already formed and sent versions keep their date               |

## 3. Stories

Common to all stories: data and events are listed per story; statistics are collected from events and shown in Phase 4; notifications are events with addressees plus «Мої задачі» (D177); no email.

### STORY-OFFER-02-1: Offer template

As an **Admin**, I want one company offer template, so that every letter looks the same without a new app version.

- Given no template, When I write the text, insert merge fields and save, Then it is used for every vertical.
- When I edit it, Then letters already formed or sent do not change.
- «Переглянути» shows the letter with field names in place of values; no real candidate data.
- Merge fields: ПІБ кандидата, посада, вертикаль, зарплата, валюта, брутто/нетто, період, дата виходу, випробувальний термін, додаткові умови, дата листа, дійсна до, ПІБ керівника HR, назва компанії. The logo and the signature block are placed by the app.
- Empty text or unknown field → field error. Two Admins save at once → the second gets «Шаблон уже змінили. Оновіть сторінку.»
- Empty state: «Шаблону ще немає». Production starts without a template; migrations add none.
- (negative) Head HR, HR and all other roles → 403. Admin without the second factor → MFA request. Finance → 404.

**Data:** text, version. **Events:** audit of the change, no application event. **Notifications, statistics:** none. **Edges:** template changed between forming and marking → the formed letter stays.

### STORY-OFFER-01-1: Draft the offer

As an **HR or Head HR in Гемблінг**, I want to fill in the offer terms, so that the letter can be prepared.

- Given an application at «Офер» with no version, When I press «Створити офер» and save, Then version 1 is a draft, history shows «Створено чернетку оферу», Head HR gets «Надішліть офер».
- Probation length is filled from the vacancy. Head HR and Admin may set 30–90; for HR the field is read-only (D190).
- Given the salary is outside the vacancy range, Then a warning «Зарплата поза вилкою вакансії.» shows, saving works, history records it (D190). Comparison rule `[Q-260]`.
- Edit of a draft applies at once; history «Чернетку оферу змінено».
- Given an empty or zero amount, no start date, or a start date in the past → field error, nothing saved.
- Given probation 29 or 91 → «Вкажіть від 30 до 90 днів.»
- Given no connection, Then the form keeps the values.
- (negative) Recruiter, Head Recruiter, Team Lead → 403. HR sending a probation length → 403. Head HR of Крипто → 404. Finance → 404.

**Data:** amount, currency (UAH/USD/EUR), gross/net, period, start date, probation days, additional terms (≤ 2000), `expectedVersion`. **Events:** `offer.drafted {version, salaryOutsideRange}`, `offer.updated`. **Notifications:** Head HR (task). **Statistics:** drafts are not counted as offers.
**Edges:** two people create version 1 → one wins. Vacancy length changed later → existing draft keeps its value (D136). Deactivated author → the draft stays; any HR of the vertical edits it.

### STORY-OFFER-02-2: Form and check the letter `[Q-252, Q-254, Q-258]`

As a **Head HR**, I want to see the finished PDF before it goes out, so that the candidate gets correct terms.

- Given a complete draft and a template, When I choose the sending date and press «Сформувати лист», Then a PDF is stored with this version, with «дійсна до» and my printed name.
- «Завантажити PDF» opens it in a new tab. Ukrainian letters and amounts render correctly; money in `uk-UA` format.
- HR sees a preview of the draft with the watermark «Чернетка».
- The letter text is not edited per offer; individual terms go into «Додаткові умови».
- Given an Admin forms the letter, Then he picks the Head HR of the vertical whose name is printed.
- Given no template → «Немає шаблону листа. Зверніться до адміністратора.» Given the PDF fails → «Не вдалося сформувати лист. Спробуйте ще раз.», nothing saved. Given the start date is before the sending date → field error.
- (negative) HR cannot form → 403. Recruiter, Head Recruiter, Team Lead → 403; a PDF link → 404. Finance → 404.

**Data:** sending date, signing Head HR, PDF. **Events:** `offer.letter_prepared {version}`. **Notifications, statistics:** none.
**Edges:** edit of the draft after forming → letter removed, «Сформуйте лист ще раз». Signing Head HR deactivated after forming → the formed letter stays valid.

### STORY-OFFER-01-2: Mark as sent and take the message `[Q-252]`

As a **Head HR**, I want to send the PDF in Telegram and record it, so that everyone knows the offer is out.

- Given a formed letter, Then the card shows «Повідомлення для кандидата» with «Скопіювати», «Відкрити Telegram» (if the card has a handle) and «Завантажити PDF». The app sends nothing (D209).
- When I press «Надіслано вручну» and confirm «Дійсний до {date}. Після цього версію не можна змінити.», Then the version is `SENT`, history shows «Офер надіслано вручну», the task becomes «Внесіть відповідь на офер».
- Given no formed letter → the button is unavailable: «Спершу сформуйте лист.»
- Given the last day has passed → «Дата в листі застаріла. Сформуйте лист ще раз.»
- A sent version cannot be edited or unmarked. A correction is a new version.
- (negative) HR → 403, sees «Надіслати офер може лише керівник HR.» Recruiter and Team Lead see no message and no button. Finance → 404.

**Data:** sent by, sent at, valid until. **Events:** `offer.sent {version, manual}`. **Notifications:** owner, Team Lead. **Statistics:** offers sent; time-to-offer.
**Edges:** mark against reject or move back → one wins. Double click → one mark (idempotency).

### STORY-OFFER-03-1: Record «Прийнято»

As an **HR or Head HR**, I want to record that the candidate accepted, so that the first day can be planned.

- Given a sent, not expired version, When I press «Прийнято», confirm the start date (filled from the offer) and save, Then the version is `ACCEPTED`, the stage stays «Офер», history «Офер прийнято».
- The confirmed start date may differ from the offer date; not earlier than the sending date.
- Then the vacancy counts this place as taken for routing (D182, `STORY-ROUTE-11-1`). No bonus is recorded in Phase 3.
- Given the term has passed → «Термін дії оферу минув.» Only a new version helps `[Q-255]`.
- Given the vacancy is not `OPEN` → refused (§2.3).
- (negative) Recruiter, Head Recruiter, Team Lead → 403. Head HR of Крипто → 404. Finance → 404.

**Data:** confirmed start date. **Events:** `offer.accepted {version}`. **Notifications:** owner, Team Lead, Head HR. **Statistics:** offers accepted.
**Edges:** «Прийнято» against expiry job or «Відхилено» → one wins. Two applications of one candidate (different positions) both accepted → allowed with a warning (D188).

### STORY-OFFER-03-2: Record «Відхилено»

As an **HR or Head HR**, I want to record a refusal with a reason, so that we decide what to offer next.

- Given a sent version, When I press «Відхилено», choose a reason `[Q-261]` and save, Then the version is `DECLINED`, the application stays at «Офер», Head HR gets the task «Нова версія оферу або відмова».
- Reasons: «Кандидат відхилив офер» (default), «Невідповідність зарплатних очікувань», «Інше» (comment required).
- Then the card offers «Нова версія» and «Відмовити» (reason preselected from the answer). Nothing closes by itself; no routing (ROUTE-05).
- No reason → «Оберіть причину.» «Інше» without comment → «Додайте коментар».
- (negative) Recruiter, Head Recruiter, Team Lead → 403. Finance → 404.

**Data:** reason code, comment ≤ 500. **Events:** `offer.declined {version}`. **Notifications:** owner, Team Lead, Head HR. **Statistics:** offers declined, reasons. **Edges:** works on every vacancy status.

### STORY-OFFER-03-3: Automatic expiry

As a **Head HR**, I want an unanswered offer to close by itself, so that no old terms stay open.

- Given a sent version with a past term, When the job runs, Then it is `EXPIRED`, history «Термін дії оферу минув» (actor «Система»), Head HR and owner are addressees, Head HR gets the task.
- The application stays at «Офер».
- The job is safe to run twice. A read and a write treat a past term as expired even before the job runs.
- Given the answer is already recorded, or the application is closed, moved back or deleted → the job does nothing.
- (negative) No user can set or reverse «Термін дії минув» by hand; no user can move the term.

**Data:** expired at. **Events:** `offer.expired {version}`. **Statistics:** offers expired. **Edges:** DST (§2.5); vacancy on pause → still expires.

### STORY-OFFER-04-1: New version

As a **Head HR**, I want to change the terms, so that negotiation keeps the history.

- Given a declined or expired version, When HR or Head HR presses «Нова версія», Then a draft n+1 is filled from the last one; older versions are read-only.
- Given a sent version, When Head HR or Admin presses «Нова версія» and confirms «Надісланий офер перестане діяти.», Then the old one is replaced at once `[Q-256]`.
- Given an accepted version, When Head HR or Admin presses «Нова версія» with a required comment, Then the acceptance is cancelled and the candidate answers again; no new polygraph `[Q-257]`.
- The card lists «Версія 1 · Відхилено», «Версія 2 · Чернетка»; each shows terms and PDF by §2.2.
- (negative) HR over a sent or accepted version → 403. Recruiter, Team Lead → 403. Finance → 404.

**Data:** comment (accepted case). **Events:** `offer.superseded {version}`, `offer.drafted`. **Notifications:** owner, Team Lead when a sent or accepted version is replaced. **Statistics:** versions per hire; an application counts once as an offer.
**Edges:** «Нова версія» against «Прийнято» on the old one → one wins.

### STORY-VIS-01-1: Each role sees only its part

As a **Recruiter, Head Recruiter or Team Lead**, I want to see where the offer is, so that I can plan.

- Given a draft, Then I see «Офер готується» and no amount.
- Given a sent or later version, Then I see salary, start date, probation length, terms and «дійсний до»; no PDF, no decline comment.
- Given I am the sourcer but not the owner, Then I read the same and get no message or actions.
- (negative) Recruiter of another candidate, Team Lead of another vacancy, another vertical, Finance → 404 on card data, versions and PDF. History, board and exports never return an amount.

**Data:** read only. **Audit:** salary view, PDF link. **Events, notifications, statistics:** none. **Edges:** after a move back below «Поліграф» Head HR and HR lose the card; after a candidate transfer old-vertical roles lose it (D144).

### STORY-PIPE-06-2: Close, move back, undo

As a **Head HR or Head Recruiter**, I want to close or return the candidature, so that offer mistakes can be fixed.

- Reject or withdraw at «Офер»: a draft, sent, declined or expired version becomes superseded (card text «Скасовано»); an accepted version stays in history; PDFs stay.
- Given the version was sent, Then the actor is offered the cancellation message to copy.
- Move back to «Поліграф»: all versions including accepted are superseded (PIPE-06); a new polygraph attempt is created (D241). The dialog says «Офер буде скасовано. Буде створено нову спробу поліграфа.»
- «Скасувати відмову» returns «Офер»; superseded versions stay superseded, a new version is needed. A still accepted version counts again.
- A candidate who accepted and then refused: «Відмовити» (or «Самовідвід»). «Не вийшов на роботу» is 3.6.
- (negative) HR cannot move back → 403. Team Lead cannot reject or withdraw → 403. Move back on `CANCELLED` → refused. Finance → 404.

**Data:** reason, comment as in `phase-3-1.md`. **Events:** stage change, `offer.superseded`. **Notifications:** owner, Team Lead. **Statistics:** rejection reasons, counters. **Edges:** close against «Прийнято» → one wins; undo refused when the candidate has another active application in the group (PIPE-07).

### STORY-ROUTE-11-1: Accepted offer and other applications

As the **owner Recruiter**, I want to learn that a place or a candidate is taken, so that I do not move others in vain.

- Given accepted offers plus probation people ≥ places, Then routing and hand-over skip the vacancy (D182).
- Given the candidate has other active applications, When the offer is accepted, Then their owners get the task «Офер прийнято: перевірте іншу кандидатуру». Nothing closes by itself (D188).
- Given the acceptance is cancelled, Then the place is free again and the task goes away.
- (negative) A recruiter sees no vacancy, amount or name of an application he cannot read. Team Lead gets no such task.

**Data:** read only. **Events:** from `offer.accepted`. **Notifications:** owners. **Statistics:** none. **Edges:** two acceptances at once for the last place → both save (warning only, §2.3).

### STORY-UI-01-2: Tasks

As **Head HR or HR**, I want offers that wait for me in «Мої задачі».

| Task                            | For            | Appears                                             | Goes away               |
| ------------------------------- | -------------- | --------------------------------------------------- | ----------------------- |
| «Створіть офер»                 | Head HR        | at «Офер», no live version, vacancy not `CANCELLED` | draft created           |
| «Надішліть офер»                | Head HR        | draft, vacancy `OPEN`                               | sent or closed          |
| «Внесіть відповідь на офер»     | HR and Head HR | sent                                                | answer, expiry or close |
| «Нова версія оферу або відмова» | Head HR        | declined or expired                                 | new version or close    |

- No inline buttons. Each row opens the card. No salary in a row.
- (negative) Recruiter, Head Recruiter, Team Lead, Finance see none of these; a task of another vertical is never returned. Admin gets none (as in 3.4).

**Data:** read only. **Events, notifications, statistics:** none. **Edges:** several Head HR see the same task; the first action removes it for all.

### STORY-HIST-02-2: Card, board and history

As a user with access, I want to see the offer on the card.

- Card block «Офер»: state, version, terms by §2.2, actions by §2.1, earlier versions.
- Stepper «Офер»: date and actor; salary only for readers of §2.2, not for hidden drafts.
- Board chip: «Немає оферу», «Чернетка», «Чекаємо відповідь», «Прийнято», «Відхилено», «Термін минув»; hidden group sees «Готується» for the first two. No amounts.
- Board: «Офер» → «Випробування» is not a drag action in 3.5.
- History rows: §5. No amounts, terms or comments in rows.
- Loading skeleton; error «Не вдалося завантажити офер.» with «Повторити».
- (negative) Another Team Lead or vertical sees nothing (404). Finance → 404.

**Data:** read only. **Events, notifications, statistics:** none. **Edges:** deactivated actor keeps the name with «неактивний».

### STORY-ROLE-06-2: Deactivation with offers in progress `[Q-262]`

As an **Admin**, I want to switch off an HR or Head HR without losing offers.

- Given drafts or sent offers in the vertical, When I deactivate the person or remove the role, Then nothing needs reassignment: tasks and actions belong to the role in the vertical.
- Past versions and printed letters keep the old name.
- (negative) A deactivated person cannot act (sessions revoked). Only Admin deactivates. Finance → 404.

**Data, events, notifications, statistics:** none. **Edges:** no other active Head HR in the vertical → only Admin can send.

### 3.1 Phone (390 px)

- HR and Head HR do all offer actions on a phone: draft, form, download the PDF, copy the message, mark, answer.
- Dialogs are sheets; buttons at least 44 px; numeric keyboard for the amount; native date input; long terms wrap.
- Team Lead and Recruiter: read only.
- Template editing is desktop first and must not break at 390 px.

## 4. Build slices (each ≤ about 400 changed lines, tests included)

| ID  | Slice                                                                                                       | Depends on  | Waits for                             | Main shared files                   |
| --- | ----------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------- | ----------------------------------- |
| A0  | Migration and schema `offer`, `offer_template` (template link empty until a letter is formed), repositories | —           | nothing                               | `schema.ts`, migrations             |
| D0  | Pure `domain/offer`: states, validity date, expiry, salary range, plan; clock injected                      | —           | counting start Q-254, rules Q-255/260 | new folder                          |
| K0  | Contract: events, error codes, visibility matrix tests for `offer.*`                                        | —           | nothing (Q-253 changes one rule)      | events, authz tests                 |
| A1  | Template service and API, Admin only                                                                        | A0, K0      | nothing                               | OpenAPI, Postman                    |
| A2  | Template screen                                                                                             | A1          | texts §5                              | `lib/nav.ts`, `uk.json`             |
| B1  | Draft create and edit API                                                                                   | A0, D0, K0  | Q-260                                 | OpenAPI, Postman                    |
| B2  | PDF renderer, form letter, file link, audit                                                                 | B1, A1      | Q-252, Q-254, Q-258                   | file services, `package.json`       |
| B3  | «Надіслано вручну», ready message                                                                           | B2          | Q-259                                 | message service                     |
| B4a | Accepted and declined                                                                                       | B3          | Q-255, Q-261                          | services                            |
| B4b | New version over sent and accepted                                                                          | B4a         | Q-256, Q-257                          | services                            |
| B5  | Expiry job                                                                                                  | A0, D0      | Q-254                                 | jobs, cron route                    |
| B6  | Close, move back, undo supersede offers                                                                     | A0          | nothing                               | close, move-back, undo services     |
| B7  | Card and board read with redaction, salary view audit                                                       | B1          | Q-253                                 | `candidate-card-pipeline.ts`, board |
| B8  | Routing counts accepted offers; parallel-application task                                                   | A0          | nothing                               | routing, `tasks.ts`                 |
| U1  | Card: block, draft dialog, versions                                                                         | B7          | texts §5                              | card panel, `uk.json`               |
| U2  | Card: letter, message, mark, answer, new version; board chip, history rows                                  | B3, B4b, U1 | texts §5                              | same                                |
| T1  | Offer tasks                                                                                                 | B1          | texts §5                              | `tasks.ts`, `task-scope.ts`         |
| Q1  | Seed (all states, clearly test template), E2E, Newman, screenshots                                          | all         | —                                     | seed, `tests/e2e`                   |

| Wave | In parallel                  | Note                                                 |
| ---- | ---------------------------- | ---------------------------------------------------- |
| 1    | A0, K0, D0 (parts without Q) | can start now                                        |
| 2    | A1, B6, B8                   | can start after A0, no answers needed                |
| 3    | B1, A2, B5                   | after answers or texts                               |
| 4    | B2 → B3 → B4a → B4b; B7, T1  | one merge at a time for `openapi.json` and `uk.json` |
| 5    | U1 → U2                      | card panel                                           |
| 6    | Q1                           | end of block                                         |

Security review: K0, B2, B7, B6. Performance check: B7, T1, B8. Migration number: next free at merge.

## 5. Proposed Ukrainian texts — **all wait for owner approval**

| Where                | Text                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions              | Створити офер · Редагувати офер · Нова версія · Сформувати лист · Сформувати лист ще раз · Завантажити PDF · Надіслано вручну · Прийнято · Відхилено                                                                                                                                                                                                   |
| Reused               | Скопіювати · Відкрити Telegram · Відмовити · Самовідвід · Коментар · Додайте коментар · Повторити                                                                                                                                                                                                                                                      |
| Fields               | Сума · Валюта · До податків (брутто) · На руки (нетто) · За місяць · За рік · Дата виходу · Випробувальний термін, днів · Додаткові умови · Дата надсилання · Підпис: керівник HR · Підтверджена дата виходу · Причина                                                                                                                                 |
| States               | Офер ще не створено · Чернетка · Офер готується · Надіслано · Дійсний до {date} · Прийнято · Відхилено · Термін дії минув · Замінено новою версією · Скасовано · Версія {n}                                                                                                                                                                            |
| Board chip           | Немає оферу · Чернетка · Готується · Чекаємо відповідь · Прийнято · Відхилено · Термін минув                                                                                                                                                                                                                                                           |
| Errors               | Вкажіть суму. · Вкажіть дату виходу. · Дата виходу вже минула. · Вкажіть від 30 до 90 днів. · Спершу сформуйте лист. · Дата в листі застаріла. Сформуйте лист ще раз. · Термін дії оферу минув. · Оберіть причину. · Немає шаблону листа. Зверніться до адміністратора. · Не вдалося сформувати лист. Спробуйте ще раз. · Не вдалося завантажити офер. |
| Warnings, confirms   | Зарплата поза вилкою вакансії. · Усі місця вакансії вже зайняті прийнятими оферами. · Дійсний до {date}. Після цього версію не можна змінити. · Надісланий офер перестане діяти. · Прийняття буде скасовано, кандидат має відповісти ще раз. · Офер буде скасовано. · Надіслати офер може лише керівник HR.                                            |
| History              | Створено чернетку оферу · Чернетку оферу змінено · Лист-офер сформовано · Офер надіслано вручну · Офер прийнято · Офер відхилено · Термін дії оферу минув · Версію оферу замінено · Зарплата оферу поза вилкою вакансії                                                                                                                                |
| Tasks                | Створіть офер · Надішліть офер · Внесіть відповідь на офер · Нова версія оферу або відмова · Офер прийнято: перевірте іншу кандидатуру                                                                                                                                                                                                                 |
| Template screen      | Шаблон листа-офера · Вставити поле · Переглянути · Зберегти · Шаблону ще немає · Шаблон уже змінили. Оновіть сторінку. · Чернетка (watermark)                                                                                                                                                                                                          |
| Audit                | Переглянуто зарплату в офері · Змінено шаблон листа-офера                                                                                                                                                                                                                                                                                              |
| Ready message        | Добрий день! Надсилаю пропозицію про роботу у файлі. Вона дійсна до {дата} включно. Напишіть, будь ласка, ваше рішення.                                                                                                                                                                                                                                |
| Cancellation message | Добрий день! Пропозицію про роботу від {дата} скасовано.                                                                                                                                                                                                                                                                                               |

No amount in any message: it is only in the PDF.

## 6. Traceability and contradictions

| PRD ID                    | Stories                                | Tests |
| ------------------------- | -------------------------------------- | ----- |
| OFFER-01                  | STORY-OFFER-01-1, 01-2                 |       |
| OFFER-02                  | STORY-OFFER-02-1, 02-2, 01-2           |       |
| OFFER-03, D11             | STORY-OFFER-03-1, 03-2, 03-3           |       |
| OFFER-04                  | STORY-OFFER-04-1                       |       |
| OFFER-05, D190            | STORY-OFFER-01-1, 01-2, 03-2           |       |
| §2.3, VIS-01..03, AUD     | STORY-VIS-01-1                         |       |
| PIPE-06, PIPE-07, D241    | STORY-PIPE-06-2                        |       |
| PIPE-10, ROUTE-11, D188   | STORY-ROUTE-11-1                       |       |
| UI-01                     | STORY-UI-01-2                          |       |
| HIST-01..03               | STORY-HIST-02-2                        |       |
| ROLE-06                   | STORY-ROLE-06-2                        |       |
| PROB-01, PROB-02, PROB-05 | STORY-OFFER-01-1, 03-1 (handover only) |       |

| №   | Contradiction                                                                                         | Proposed resolution                                              | To update          |
| --- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------ |
| 1   | PRD §6.1 and OFFER-02: «HR sends the PDF»; OFFER-01, OFFER-05, D190, matrix: only Head HR sends       | Q-252                                                            | PRD §6.1, OFFER-02 |
| 2   | §6.1: letter «editable»; OFFER-02, D190: one Admin template; ERD has no per-offer text                | Q-258                                                            | PRD §6.1           |
| 3   | State machine T16 and §2 describe an email; D209 removed it                                           | T16b only                                                        | state machine      |
| 4   | ERD `offer.email_status` has delivery values                                                          | only not sent / sent by hand                                     | ERD                |
| 5   | `flows.md` F-6, `screens.md` D-12, `designer-brief.md` D-12: recipient email, delivery status, resend | D209 wins                                                        | ux docs            |
| 6   | State machine §9: an accepted version has no way to `SUPERSEDED`; §4 and PIPE-06 need it on move back | add the transition                                               | state machine, ERD |
| 7   | ROLE-06 lists «offers in progress» to reassign; an offer has no responsible person                    | Q-262                                                            | PRD ROLE-06        |
| 8   | ERD `offer.template_id` is mandatory; a draft must work before a template exists                      | empty until the letter is formed                                 | ERD                |
| 9   | D190 merge fields (name, position, salary, start date, validity) do not cover all OFFER-01 fields     | full list in STORY-OFFER-02-1; owner checks with the letter text | —                  |
| 10  | OFFER-03: validity «configurable»; no settings screen is planned                                      | Q-254                                                            | `screens.md`       |
| 11  | D187 and D192 still speak of an offer email and candidate mail domain                                 | D209 wins                                                        | —                  |
| 12  | `flows.md` OPEN-F8 (auto or manual expiry) is still open there                                        | D11: automatic                                                   | `flows.md`         |

## 7. Status

- **Ready for design and build now:** A0, K0, D0 (parts without questions), then A1, B6, B8.
- **Blocked by questions:** B1 (Q-260), B2 and B3 (Q-252, Q-254, Q-258, Q-259), B4a (Q-255, Q-261), B4b (Q-256, Q-257), B7 (Q-253), ROLE-06 (Q-262).
- **Blocked by text approval:** A2, U1, U2, T1.
- **From the owner (needed to finish, not to start):** letter text in Ukrainian, full company name, logo (PNG, transparent background, at least 600 px wide), title of the signature line, any requisites or contacts to print.
