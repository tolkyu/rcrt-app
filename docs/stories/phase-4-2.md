# Phase 4.2 — Statistics («Статистика») · User stories

> Decisions D319 – D328 (2026-12-29); the texts of §8 are approved.
> Sources: PRD §11 (STAT-01..09), UI-01, BONUS-13/14/20, §2.3, §6.1, RESCH-04, D3, D19, D21, D60, D64, D145, D155, D308, D310–D312, ADR-008, ADR-023, ADR-032.
> Look: `docs/ux/reference/statistics/08-owner-inspiration.png` (number cards with change chips, paired month bars, ring chart, table, progress bars). Existing components only; the full redesign comes later.
> Technical design: `docs/adr/033-statistics-phase-4-2.md` (live queries, D325).

## 1. Slices, in build order

| Slice | Content                                                                                    | Stories   | After               |
| ----- | ------------------------------------------------------------------------------------------ | --------- | ------------------- |
| 4.2a  | Section shell, four tabs, access, periods; three number cards with change chips on «Огляд» | STAT-09-1 | —                   |
| 4.2b  | Funnel (progress bars) and four filters                                                    | STAT-02-1 | 4.2a                |
| 4.2c  | Average times: card «Середній час найму», table of the other times                         | STAT-03-1 | 4.2a                |
| 4.2d  | Paired month bars and ring chart of hires per source                                       | STAT-04-1 | 4.2a                |
| 4.2e  | «Рекрутери»: table per recruiter and rejection reasons                                     | STAT-01-1 | 4.2a                |
| 4.2f  | «Рекрутери»: list «Хто кого привів»                                                        | STAT-01-2 | 4.2e                |
| 4.2g  | «Тімліди»                                                                                  | STAT-05-1 | 4.2a                |
| 4.2h  | CSV of «Огляд», «Рекрутери», «Тімліди»                                                     | STAT-07-1 | 4.2b – 4.2g, 4.1 i  |
| 4.2i  | «Бонуси»: per-recruiter summary and card look (list, payout and CSV come from 4.1)         | STAT-06-1 | 4.2a, 4.1 g1 and g2 |
| 4.2j  | Home tiles «Середній час найму» and «Вийшли на роботу» (UI-01, D145, D323, D328)           | UI-01-1   | 4.2c                |

Out of scope: HR statistics, medians, targets, saved reports, XLSX, scheduled reports, new charts on «Бонуси».

## 2. Who sees what (STAT-07)

| Role           | «Огляд»      | «Рекрутери»  | «Тімліди»                | «Бонуси»     | Names of candidates          | CSV          |
| -------------- | ------------ | ------------ | ------------------------ | ------------ | ---------------------------- | ------------ |
| Admin          | all          | all          | all                      | all          | name, number, link           | all          |
| Finance        | all          | all          | all                      | all          | name and number only (D21)   | all          |
| Head Recruiter | own vertical | own vertical | own vertical             | own vertical | name, number, link           | own vertical |
| Recruiter      | own numbers  | own row      | by own candidates (D321) | own          | only cards the user can open | own          |
| Team Lead      | —            | —            | —                        | —            | —                            | —            |
| HR, Head HR    | —            | —            | —                        | —            | —                            | —            |

- A role without access: no menu item; page and every API of the section → 404. This includes a Team Lead asking for the own TL numbers.
- A filter or direct call outside the scope (other vertical, other recruiter) → 404, never an empty result.
- Mixed roles give the union per vertical. Head Recruiter in Гемблінг + Recruiter in Крипто: all of Гемблінг plus own numbers of Крипто. HR in Гемблінг + Recruiter in Крипто: own numbers of Крипто only, nothing of Гемблінг. Team Lead + Recruiter: only the recruiter numbers; being a Team Lead adds nothing.
- Admin and Finance are single roles (D105, D107).
- A user who lost the role in a vertical no longer sees its numbers.
- Every rule needs an allowed and a denied test (VIS-03).

## 3. Shared rules

### 3.1 Periods (STAT-09)

Today in the examples: 29.12.2026.

| Choice                  | Period                       | Compared with                                           |
| ----------------------- | ---------------------------- | ------------------------------------------------------- |
| Current month (default) | 01.12 – 29.12.2026           | 01.11 – 29.11.2026                                      |
| Last month              | 01.11 – 30.11.2026           | 01.10 – 30.10.2026                                      |
| Quarter (to date)       | 01.10 – 29.12.2026 (90 days) | 01.07 – 28.09.2026                                      |
| Year (to date)          | 01.01 – 29.12.2026           | 01.01 – 29.12.2025                                      |
| Own dates               | 10.12 – 19.12.2026           | the same number of days just before: 30.11 – 09.12.2026 |

- The comparison takes the first N days of the previous month, quarter or year, where N is the length of the chosen period. A shorter previous period is taken whole: 01.03 – 31.03.2027 is compared with 01.02 – 28.02.2027.
- Own dates: both days included; end not in the future; start not after end; at most 366 days. Error texts in §8.
- A day is 00:00 – 24:00 Europe/Kyiv, also the 25-hour day 25.10.2026 and the 23-hour day 28.03.2027. An event at 31.12.2026 22:30 UTC belongs to 01.01.2027. Stored dates (first day, probation end) are used as they are.
- The period, comparison period and filters are in the page address, so a reload keeps them.

### 3.2 Counting rules

| Rule                        | Content                                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Person                      | One candidate counts once per number and period. On «Тімліди» the unit is the application (one candidate at one Team Lead)                                                |
| Added (D320)                | The candidate was put on a vacancy: `application.created_at` of an application not made by automatic hand-over (`source_type` ≠ `ROUTED`). Talent pool only → not counted |
| Recruiter credit (D319)     | The owner of the application on the day of the event (rebuilt from `application.owner_reassigned` events, else current owner). The sourcer gets nothing by itself         |
| Team Lead credit            | The Team Lead stored with the action (`tl_decided_for`, `interview.interviewer_id`), not the current Team Lead of the vacancy                                             |
| Vertical, position, vacancy | From the application. A move to another vacancy moves the history with it. A candidate transfer to another vertical does not move old applications                        |
| Moved to another vertical   | A viewer who can no longer open the candidate sees the number only: no name, no link                                                                                      |
| Deleted                     | Counted only if the application is not deleted and the candidate is not deleted or is purged. Also in past periods; restore brings it back                                |
| Purged (ARCH-04)            | Stays in the counts without a name, although the purged candidate keeps the deleted mark: «Кандидат №N (видалено)»                                                        |
| Merged duplicates           | Counted as the surviving candidate                                                                                                                                        |
| Closed or deleted vacancy   | Closed, filled, cancelled, on hold: counted. Applications of a deleted vacancy that were not deleted: counted                                                             |
| Current truth               | Numbers are computed from the present state. Undo, move back, reopened probation, start date correction and deletion change past periods                                  |
| Deactivated user            | Stays in lists and filters with the existing «неактивний» mark                                                                                                            |

### 3.3 Format and rounding

| Kind                 | Rule                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| Count                | Whole number                                                                                              |
| Percent              | Whole, half up: 2 of 3 → «67 %». Denominator 0 → «—»                                                      |
| Average              | Sum ÷ count, one decimal, decimal comma, in calendar days: 36 hours → «1,5 дн.». Nothing to average → «—» |
| Change chip, count   | (now − before) ÷ before, one decimal: «+12,1 %». Before = 0 → no chip, text «Немає з чим порівняти»       |
| Change chip, percent | Difference in points: «+5 п. п.»                                                                          |
| Change chip, time    | Difference in days: «−2,5 дн.»; shorter is shown as good                                                  |
| Zero change          | Neutral chip «0». Colour is never the only sign: arrow and text too                                       |

### 3.4 Exact definition of each number

Columns are from `server/db/schema.ts`. «In period» = the named date is inside the period.

| Number                            | Source and rule                                                                                                                                                                                                     | Date used                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| «Додано кандидатів»               | Distinct candidates with an added application (3.2)                                                                                                                                                                 | `application.created_at`                                      |
| Funnel step k                     | Base: candidates added in period. Value: those whose highest `max_stage_reached` over that application and later ones of the same candidate (in scope, including hand-overs) is ≥ k. Share = value ÷ base           | base date; stage as of now                                    |
| «Передано тімліду»                | Distinct candidates submitted: first entry in `entity_event` to `SUBMITTED_TO_TL` or any later stage. A move back does not erase the first submission. An automatic hand-over is not a new submission               | event time                                                    |
| «Прийнято тімлідом»               | Distinct candidates with `tl_decision = ACCEPTED`                                                                                                                                                                   | `tl_decided_at`                                               |
| «Співбесіди»                      | `interview` with `kind = TL_INTERVIEW`, `status = COMPLETED`. Counts interviews, not people. No screening calls, cancelled or no-shows                                                                              | `scheduled_at`                                                |
| «Неявки кандидатів»               | `status = NO_SHOW_CANDIDATE`                                                                                                                                                                                        | `scheduled_at`                                                |
| «Поліграф пройдено, %»            | `polygraph.status = PASSED` ÷ (`PASSED` + `FAILED`). Every Head HR decision counts as one attempt. `NOT_CONFIRMED`, cancelled and open attempts are left out                                                        | `reviewed_at`                                                 |
| «Офери»                           | Distinct candidates whose first sent offer is in period (new versions do not count again)                                                                                                                           | earliest `offer.sent_at`                                      |
| «Прийняті офери»                  | Distinct candidates with an offer now `ACCEPTED`                                                                                                                                                                    | `accepted_at`                                                 |
| «Вийшли на роботу»                | Distinct candidates with a `probation` row, whatever happened later (D64)                                                                                                                                           | `probation.start_date`                                        |
| «Пройшли випробувальний»          | `probation.status = PASSED`                                                                                                                                                                                         | `actual_end_date` (the end date, not the click date, PROB-09) |
| Rejection reasons                 | Applications `REJECTED`, by `closed_reason_code`; share of all such rejections. A rejection that was handed over to the next Team Lead (`routed`) is left out. Withdrawals and failed probations are not rejections | `closed_at`                                                   |
| «Час до передачі тімліду»         | From `created_at` to the first submission (as «Передано тімліду»). Hand-over applications left out                                                                                                                  | submission time                                               |
| «Час до співбесіди»               | From `created_at` to the first held Team Lead interview                                                                                                                                                             | interview time                                                |
| «Час до офера»                    | From `created_at` to the first sent offer                                                                                                                                                                           | `sent_at`                                                     |
| «Час на етапі» (per stage)        | Each finished stay: from entering to leaving, from `application.created`, `.stage_changed`, `.force_moved`. Open stays are left out                                                                                 | leaving time                                                  |
| «Середній час найму»              | Days from `vacancy.opened_at` (Kyiv date) to `probation.start_date`; one value per hire. Pauses «На паузі» are not subtracted                                                                                       | `start_date`                                                  |
| Source                            | `candidate.source_channel` of the people in «Вийшли на роботу»; empty → «Не вказано»                                                                                                                                | `start_date`                                                  |
| TL «Подано»                       | Applications that got a decision: accepted + declined                                                                                                                                                               | decision time                                                 |
| TL «Прийнято, %» / «Відхилено, %» | Accepted or declined at `SUBMITTED_TO_TL` ÷ (accepted + declined). Accepted = `tl_decision = ACCEPTED`. Declined = `closed_from_stage = SUBMITTED_TO_TL` with `tl_rejected_at`. Waiting ones are left out           | `tl_decided_at`                                               |
| TL «Співбесіди»                   | As «Співбесіди», by `interviewer_id`                                                                                                                                                                                | `scheduled_at`                                                |
| TL «Співбесіда → офер, %»         | Of applications with a held interview in period, the share with a sent offer (at any time up to now)                                                                                                                | interview date                                                |
| TL «Середній час відповіді»       | From the latest `submitted_at` to `tl_decided_at`, calendar days. Also decisions recorded on behalf of the Team Lead                                                                                                | `tl_decided_at`                                               |
| TL «Перенесення»                  | Rows of `reschedule_request`                                                                                                                                                                                        | `created_at`                                                  |
| TL «Неявки тімліда»               | `status = NO_SHOW_TL` (RESCH-04)                                                                                                                                                                                    | `scheduled_at`                                                |

## 4. Stories

Common for all stories: read only; no notifications; no timeline events; export writes an audit row only. Data = the columns of §3.4.

### STORY-STAT-09-1: Section, periods and main numbers (4.2a)

As a **Head Recruiter in Гемблінг**, I want to choose a period and see the main numbers with their change, so that I know if the month goes better.

- Given today is 29.12.2026, When I open «Статистика», Then «Огляд» shows the current month and the cards «Додано кандидатів», «Вийшли на роботу», «Пройшли випробувальний» with a chip against 01.11 – 29.11.
- Given 12 added now and 10 before, Then «+20 %». Given 0 before, Then no chip.
- Given «Власні дати» with start after end, or a future end, Then the field error and the old numbers stay.
- Given a change of tab, Then the period stays.
- (denied) Team Lead, HR, Head HR: no menu item; page and API → 404. Head Recruiter of Крипто gets no Гемблінг number.

**Validation:** dates as §3.1; own dates not before 01.01.2020 (ADR-033). **Statistics:** STAT-09.
**Edges:** first day of a month → period of 1 day against 1 day. Loading: card skeletons after 150 ms. Error: «Не вдалося завантажити статистику» and «Повторити»; one failed block does not hide the others. Empty: cards show 0 and the block text «За цей період даних немає».

### STORY-STAT-02-1: Funnel with filters (4.2b)

As a **Recruiter in Гемблінг**, I want to see how far the candidates I added went, so that I find where I lose them.

- Given 10 candidates added in December, 6 submitted and 2 at the offer stage, Then the steps show 10 (100 %), …, 6 (60 %), …, 2 (20 %). A later step is never larger than an earlier one.
- Given a candidate added on 20.11 who reached «Офер» on 10.12, Then the candidate is in the November funnel, not in December.
- Given a hand-over from one Team Lead to the next, Then the candidate counts once with the furthest stage.
- Given a move back from «Офер» to «Поліграф», Then the candidate counts up to «Поліграф».
- Filters: «Вертикаль», «Посада», «Рекрутер», «Тімлід»; they apply to all blocks of «Огляд». Lists offer only values inside the scope. A Recruiter has no «Рекрутер» filter.
- No change chips on funnel steps (D322).
- (denied) Recruiter 1 with the filter or parameter of Recruiter 2 → 404. Team Lead → 404.

**Edges:** base 0 → empty state, no 0 % bars. A skipped stage (hand-over, force move) counts as reached. Rejected and withdrawn candidates stay at the furthest stage.

### STORY-STAT-03-1: Average times (4.2c)

As a **Head Recruiter in Гемблінг**, I want average times, so that I see which step is slow.

- Given a vacancy opened on 01.11.2026 and first days on 21.11 and 01.12, Then «Середній час найму» = (20 + 30) ÷ 2 = «25,0 дн.».
- Given an application added 01.12 10:00 and submitted 02.12 22:00, Then time to submit is «1,5 дн.».
- Given no offer sent in the period, Then «Час до офера» is «—», not 0.
- The stage table lists the stages of §6.1 from «Новий» to «Випробувальний»; final stages have no time.
- Each average shows how many cases it has («за 4 випадками»).
- (denied) HR and Head HR → 404, although they see these vacancies elsewhere.

**Edges:** a reopened vacancy counts from the first opening. A vacancy with several hires gives several values. A corrected first day changes the average. A negative value (first day before the opening) counts as 0.

### STORY-STAT-04-1: Months and sources (4.2d)

As an **Admin**, I want month bars and hires per source, so that I see the trend and the channels that work.

- The bars show 12 months ending with the current one: «Додано кандидатів» and «Вийшли на роботу». They follow the filters, not the period. The current month is marked as unfinished.
- The ring shows «Вийшли на роботу» per source for the chosen period, with the total in the centre; sources «LinkedIn», «Djinni», «Telegram», «Рекомендація», «Інше», «Не вказано».
- Given 3 hires from Djinni and 1 from LinkedIn, Then 75 % and 25 %.
- Each chart has a text table with the same numbers (ADR-023); the chart code loads separately.
- (denied) A Recruiter sees only own values in bars and ring; Team Lead → 404.

**Edges:** no hires → no ring, empty text. Months without data show zero bars. With fewer than 3 sources a list with bars replaces the ring (ADR-023).

### STORY-STAT-01-1: Table per recruiter (4.2e)

As a **Head Recruiter in Гемблінг**, I want one row per recruiter, so that I compare the results.

- Columns: recruiter, «Додано», «Передано тімліду», «Прийнято тімлідом», «Співбесіди», «Неявки кандидатів», «Поліграф пройдено, %», «Офери», «Прийняті офери», «Вийшли на роботу», «Пройшли випробувальний».
- Default order: «Вийшли на роботу» from high to low, then «Додано», then name.
- Rows: every person with at least one of these numbers in the period, also deactivated ones and a Head Recruiter with own candidates.
- Rejection reasons: progress bars for the scope, and for one recruiter after a click on the row.
- (worked example) A adds Олена 01.12; reassigned to B 10.12; first day 20.12. A gets «Додано» 1, B gets «Вийшли на роботу» 1 (D319).
- (denied) A Recruiter gets only the own row and no comparison with others; a Head Recruiter gets no row or number of another vertical; Team Lead → 404.

**Edges:** reassignment on the event day → the new owner gets the event. A candidate who is added twice in one period by two recruiters counts for each of them, once in the funnel total, so the column sum can be larger than the card.

### STORY-STAT-01-2: «Хто кого привів» (4.2f)

As a **Фінансист**, I want to see who brought whom to which vacancy, so that I can check the numbers.

- Rows: applications added or handed over in the period. Columns: recruiter, candidate and number, vacancy and number, position, Team Lead, date added, current stage, first day. Newest first, cursor pages of 50, same filters.
- Recruiter column = owner on the day added (D319).
- A candidate moved to another vertical: a Head Recruiter of the old vertical sees the number only, no name, no link.
- Finance sees name and number, no links, no contacts, no salary. Admin and Head Recruiter get a link to the card.
- A Recruiter sees rows only for cards the user can open. An application passed to another recruiter, whose card is closed for the user, is in the numbers but not in the list.
- (denied) Recruiter 1 never gets a row of Recruiter 2 by paging, filter or direct call. Head HR → 404.

**Edges:** purged → «Кандидат №N (видалено)», no link. Deleted → no row. A new record during paging does not repeat rows.

### STORY-STAT-05-1: Team Leads (4.2g)

As a **Head Recruiter in Гемблінг**, I want numbers per Team Lead, so that I see where answers are slow.

- Columns: Team Lead, «Подано», «Прийнято, %», «Відхилено, %», «Співбесіди», «Співбесіда → офер, %», «Середній час відповіді», «Перенесення», «Неявки тімліда». Default order: «Подано», then name. Cards above show the totals with change chips; no chip on «Співбесіда → офер» (D322).
- Given vasyl.tl accepts 3 and declines 1, Then «75 %» and «25 %». Given only waiting candidates, Then «—».
- Given a submission on Friday 18.12 10:00 and a decision on Monday 21.12 10:00, Then response time «3,0 дн.» (weekends count).
- Given the vacancy got another Team Lead later, Then old decisions and interviews stay with the former one.
- Given a Recruiter, Then the numbers come only from own candidates and the tab says «За вашими кандидатами» (D321).
- (denied) A Team Lead cannot open the tab, also for the own row → 404. HR, Head HR → 404. Another vertical → 404.

**Edges:** an undone decline or a move back removes the earlier decision from the numbers; the first submission of «Передано тімліду» stays. A decline with «Скасувати» within 5 seconds is not counted.

### STORY-STAT-07-1: CSV (4.2h)

As a **Фінансист**, I want every tab as a file, so that I can work with it in Excel.

- The button exports what the user sees: same scope, period, filters and order; all rows, not one page.
- Files: `statistics-overview-2026-12-29.csv` (columns «Розділ», «Показник», «Значення», «Попередній період», «Зміна»; all cards, funnel, times, months, sources); `statistics-recruiters-…`; `statistics-rejections-…` (recruiter, reason, count); `statistics-placements-…` («Хто кого привів»); `statistics-team-leads-…`.
- Rules as ADR-032: UTF-8 with BOM, CRLF, `;`, decimal comma, dates `dd.MM.yyyy`, every field quoted and `"` doubled, a text that starts with `=`, `+`, `-`, `@`, tab, CR or LF (also after spaces) gets a leading `'`. Numbers are not prefixed, also negative ones.
- Percent as a number without «%» (column title says it). «—» → empty field.
- No rows → header only. Over 10 000 rows → «Забагато рядків. Уточніть фільтри.»
- Export is rate limited and audited: `statistics.exported` (user, tab, period, filters, row count; no names).
- (denied) A Recruiter gets only own rows whatever the request says; Team Lead, HR, Head HR → 404.

**Edges:** data may change between screen and file; the file is computed at the click. Double click → one download, button busy.

### STORY-STAT-06-1: «Бонуси» additions (4.2i)

As an **Admin**, I want bonus totals per recruiter, so that I see what is coming.

- From 4.1 (unchanged): list, filters, totals, mark paid, undo, CSV of parts.
- Added: the four totals («Очікується», «Зароблено», «Виплачено», «Скасовано») as number cards; a table per recruiter with the count and sum in USD of each state. A click on a row filters the list.
- The period selector is not shown on this tab; «Виплачено» can be narrowed by «Місяць виплати» (4.1). No change chips.
- «Найближчі виплати» = the default list of 4.1 («Зароблено» and «Очікується», nearest date first). No new date is promised.
- Given 300 «Зароблено» and 700 «Очікується» for A, Then row A shows 300 USD and 700 USD.
- (denied) A Recruiter sees cards of own parts and no table; Head Recruiter only the vertical; Team Lead, HR, Head HR → 404.

**Edges:** sums use cents (300,30 + 700,70 = 1 001,00). Deactivated recruiter stays. No parts → «Бонусів поки немає.»

### STORY-UI-01-1: Home tiles of hiring (4.2j)

As a **Recruiter in Гемблінг**, I want the average time to hire on «Головна», so that I see it without opening statistics.

- The tile uses the rule of §3.4 for the current month; no chip (D145); «—» when there are no hires.
- Scope: as «Статистика» (§2). HR and Head HR do not get the tile; their other tiles stay (D323). The Team Lead has no KPI row at all (D311).
- «Вийшли на роботу» changes to the statistics rule: the first working day (`probation.start_date`) in the current month (D328). Given the first day is 30.11 and HR confirms it on 02.12, Then it counts in November, not in December. Its scope per role does not change.
- (denied) No answer of the home page carries the time value for a role without statistics, and no KPI value for a Team Lead.

**Edges:** month change at 00:00 Europe/Kyiv. A Recruiter with a hire of another recruiter on the same vacancy does not count it.

## 5. Screen states

| State   | Rule                                                                    |
| ------- | ----------------------------------------------------------------------- |
| Loading | Skeletons of the card shape after 150 ms                                |
| Empty   | Cards show 0 or «—»; charts and tables show «За цей період даних немає» |
| Error   | Block message and «Повторити»; other blocks stay                        |
| Stale   | Numbers refresh on reopen; no live updates needed                       |
| 390 px  | Cards in one column; tables become cards; filters in a panel            |

## 6. Traceability

| PRD ID            | Story                                          | Tests (filled by QA) |
| ----------------- | ---------------------------------------------- | -------------------- |
| STAT-01           | STAT-01-1, STAT-01-2                           |                      |
| STAT-02           | STAT-02-1                                      |                      |
| STAT-03           | STAT-03-1                                      |                      |
| STAT-04           | STAT-04-1                                      |                      |
| STAT-05, RESCH-04 | STAT-05-1                                      |                      |
| STAT-06           | STAT-06-1 (with BONUS-13-1, 13-2, 14-1 of 4.1) |                      |
| STAT-07, STAT-08  | all, STAT-07-1                                 |                      |
| STAT-09           | STAT-09-1                                      |                      |
| UI-01             | UI-01-1                                        |                      |

## 7. Defaults taken without a question

| #   | Default                                                                  |
| --- | ------------------------------------------------------------------------ |
| 1   | «Квартал» and «Рік» mean the current one to date                         |
| 2   | Own dates: at most 366 days, no future                                   |
| 3   | Times in calendar days, simple average (D310); weekends and pauses count |
| 4   | Time numbers belong to the period in which the step ended                |
| 5   | Deleted records leave the numbers; purged ones stay without a name       |
| 6   | Polygraph share counts attempts confirmed by Head HR                     |
| 7   | Rejection reasons leave out rejections handed over to the next Team Lead |
| 8   | Recruiter table counts people; Team Lead table counts applications       |
| 9   | Month bars: «Додано кандидатів» and «Вийшли на роботу», 12 months        |
| 10  | Numbers are not frozen: a correction changes past periods                |
| 11  | «Бонуси» has no period selector                                          |
| 12  | Funnel stage names and rejection reason names are the existing ones      |

## 8. New Ukrainian texts

| #   | Purpose                | Text                                                                                                                                                                                  |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Tabs                   | Огляд · Рекрутери · Тімліди · Бонуси                                                                                                                                                  |
| 2   | Period choices         | Поточний місяць · Минулий місяць · Квартал · Рік · Власні дати                                                                                                                        |
| 3   | Date fields            | З · По                                                                                                                                                                                |
| 4   | Date errors            | Початок не може бути пізніше за кінець · Дата не може бути в майбутньому · Оберіть не більше 366 днів                                                                                 |
| 5   | Comparison caption     | порівняно з {from} – {to}                                                                                                                                                             |
| 6   | No comparison          | Немає з чим порівняти                                                                                                                                                                 |
| 7   | Filters                | Вертикаль · Посада · Рекрутер · Тімлід                                                                                                                                                |
| 8   | Cards                  | Додано кандидатів · Вийшли на роботу · Пройшли випробувальний · Середній час найму                                                                                                    |
| 9   | Funnel title and hint  | Воронка · Кандидати, додані за період, і етап, якого вони досягли                                                                                                                     |
| 10  | Times block            | Середні терміни · Час до передачі тімліду · Час до співбесіди · Час до офера · Час на етапі                                                                                           |
| 11  | Units                  | {n} дн. · за {count} випадком (1, 21, 31) / за {count} випадками (інші числа: «за 5 випадками», «за 11 випадками») · {n} п. п.                                                        |
| 12  | Charts                 | Динаміка за 12 місяців · Звідки прийшли найняті · Не вказано · місяць триває                                                                                                          |
| 13  | Recruiter columns      | Рекрутер · Додано · Передано тімліду · Прийнято тімлідом · Співбесіди · Неявки кандидатів · Поліграф пройдено, % · Офери · Прийняті офери · Вийшли на роботу · Пройшли випробувальний |
| 14  | Reasons block          | Причини відмов                                                                                                                                                                        |
| 15  | List title and columns | Хто кого привів · Кандидат · Номер кандидата · Вакансія · Посада · Тімлід · Дата додавання · Етап · Перший робочий день                                                               |
| 16  | Team Lead columns      | Тімлід · Подано · Прийнято, % · Відхилено, % · Співбесіди · Співбесіда → офер, % · Середній час відповіді · Перенесення · Неявки тімліда                                              |
| 17  | Recruiter note         | За вашими кандидатами                                                                                                                                                                 |
| 18  | Bonus table            | Бонуси за рекрутерами · Кількість · Сума, USD                                                                                                                                         |
| 19  | Empty and error        | За цей період даних немає. · Не вдалося завантажити статистику.                                                                                                                       |
| 20  | Chart table toggle     | Показати таблицею                                                                                                                                                                     |
| 21  | CSV columns of «Огляд» | Розділ · Показник · Значення · Попередній період · Зміна                                                                                                                              |

Reused: «Статистика», «Бонуси», «Експортувати CSV», «Забагато рядків. Уточніть фільтри.», «Повторити».

## 9. Питання власнику

> Вирішено 2026-12-29 («все за реками»). Повний текст — `docs/OPEN_QUESTIONS.md`.

| Q     | Рішення | Що вирішено                                                 |
| ----- | ------- | ----------------------------------------------------------- |
| Q-296 | D319    | Цифри отримує той, хто відповідав за кандидата в день події |
| Q-297 | D320    | «Доданий кандидат» — поставлений на вакансію                |
| Q-298 | D321    | Рекрутер бачить «Тімліди» лише за власними кандидатами      |
| Q-299 | D322    | Воронка і «Співбесіда → офер» без порівняння                |
| Q-300 | D323    | HR і керівник HR без плитки «Середній час найму»            |
| Q-301 | D324    | Тексти §8 затверджені                                       |
| Q-302 | D325    | Статистика рахується прямо з робочих даних                  |

## 10. Conflicts and limits found

| #   | Finding                                                                                                                                                                                         | Proposal                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | Daily tables of ADR-008 were never built                                                                                                                                                        | Resolved: live queries (D325, ADR-033)                                          |
| 2   | ADR-008 let a Team Lead and Head HR read statistics                                                                                                                                             | Resolved: superseded by ADR-033                                                 |
| 3   | ADR-008 planned XLSX export                                                                                                                                                                     | Resolved: CSV only (D308)                                                       |
| 4   | `statistics.hr.read` exists; there is no HR tab                                                                                                                                                 | Resolved: removed in 4.2a (ADR-033 §5)                                          |
| 5   | §2.1 (D21) says «application ID»; the app has candidate and vacancy numbers only (Q-293)                                                                                                        | Use those                                                                       |
| 6   | UI-01 KPI row against STAT-07                                                                                                                                                                   | Resolved: D311, D323                                                            |
| 7   | VIS-02 (counts only what the viewer can open) against credit by event day: a former owner counts a card that is now closed                                                                      | Numbers only, no name (D319)                                                    |
| 8   | STAT-06 «coming payouts»: no payout date is stored, only the expected earn date and the payout month after payment                                                                              | Show the expected and earned parts                                              |
| 9   | Stored data keeps only the current value of: Team Lead decision (cleared by undo and move back), latest `submitted_at` (used for the response time), source channel, first opening of a vacancy | Numbers follow the current value                                                |
| 10  | Credit by event day needs an `application.owner_reassigned` event for every change of owner                                                                                                     | Resolved: all write paths verified (ADR-033 §4); 4.2a adds an architecture test |
