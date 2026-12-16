# Phase 2 — Candidates · User stories

> Companion to `docs/stories/phase-2.md` (vacancies). Scope: candidate part of PRD §15 Phase 2 — CRUD, files (CV), dedupe, talent pool, cards, dashboard v1 KPI, search, plus the application link that V4 needs. The shared rules of `phase-2.md` (visibility parity, persistence, writes, UI, no inert controls) apply unchanged. Code state 2026-12-06: permission codes, the `candidate`/`application` schema, scope builders and seed follow ADR-021; `candidate_file` and `vacancy_stage_count` arrive with their first writer (C3, C4); the C1 list/card UI is in recovery. Backlog readiness, order and owner questions: `phase-2-readiness.md`.
> Pipeline transitions (§6), routing (§7), comments/@mentions (Q-27), private notes (CAND-07), archives/restore/purge UI (§12) and notifications stay in Phases 3/5. Labels from `docs/ux/glossary.md`; new copy is marked _(proposed)_.

## Delivery order

| Inc | Deliverable                                                                                                                                                                                            | Depends on                                            | Unblocks                       | Questions                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------ | --------------------------------- |
| C1  | Schema (`candidate`, `application` read side, `candidate_file`), deterministic seed, scoped candidate list (table) with search/filters, read-only card (profile, applications, history)                | V1 shell; ADR for photo + candidate `version` columns | all others                     | resolved: D138, D139, D143        |
| C2  | Create / edit profile, exact-match dedupe block, former-employee flag                                                                                                                                  | C1                                                    | C3–C7, C10                     | Q-122, Q-47, Q-51; resolved: D140 |
| C3  | Files: CV versions, attachments, photo — signed URLs after authz                                                                                                                                       | C2                                                    | TL card CV, C6 merge of files  | Q-90, Q-124; resolved: D141       |
| C4  | Applications: «Додати до вакансії» (stage `NEW`), applications on the candidate card, candidate list on the vacancy card with visible-only counts, D53 read access, ROLE-06 open work for applications | C2                                                    | **V4** (all items), C5, C7, C9 | resolved: D142                    |
| C5  | Talent pool («Кадровий резерв»): «Запропонувати з резерву» (the «Лише резерв» filter ships in C1, the after-save choice in C2)                                                                         | C4                                                    | ARCH-03 «move to talent pool»  | —                                 |
| C6  | Possible duplicates, merge, 180-day takeover                                                                                                                                                           | C2, C4                                                | —                              | Q-45; resolved: D143              |
| C7  | Soft delete of a candidate; vertical transfer (CAND-06)                                                                                                                                                | C4                                                    | Phase 5 Deleted archive        | Q-52; resolved: D144              |
| C8  | «Поділитися» on the candidate card                                                                                                                                                                     | C1                                                    | STORY-UI-09-1 closure          | —                                 |
| C9  | Dashboard KPI row (counts)                                                                                                                                                                             | C4                                                    | —                              | Q-152; resolved: D145             |
| C10 | Global search Ctrl+K — candidate results                                                                                                                                                               | C1 (C2 for real data)                                 | —                              | resolved: D143                    |

**What V4 needs from this file**

| V4 item (`phase-2.md`)                                       | Needs                                                     | Still blocked by                      |
| ------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------- |
| STORY-VAC-04-3 visible-only funnel/counts, linked candidates | C1 + C4                                                   | —                                     |
| Full vacancy history with application events                 | C4 (`application.created` events)                         | —                                     |
| STORY-VAC-05-1 clone with rejected-good suggestions          | C4 + rejected applications (Phase 3 reject, or seed only) | — (suggestions move to Phase 3, D154) |
| STORY-ARCH-03-1 delete vacancy with active applications      | C4 + C5 (talent pool target) + reject (Phase 3)           | — (D152, D153)                        |
| D53 recruiter read access to a vacancy via own application   | C4 (STORY-VIS-03-1)                                       | —                                     |

## Shared candidate rules

- **Scope (authz §2.2/§3):** Admin `G`; Head Recruiter `V`; Recruiter `own` (`sourcer_id`, candidate `owner_id`, or owner of any of its applications); Head HR / HR `V≥P` (only candidates with an application that reached `POLYGRAPH`, also after it ended — D52); Team Lead `sub` (application on a vacancy with `team_lead_id = me` and `max_stage_reached ≥ SUBMITTED_TO_TL`, also after it ended — D52); Finance — nothing (all candidate routes 404). List, card, search, filter options, counts, pickers and links use the same predicate.
- **Errors:** out-of-scope or soft-deleted object → 404 (never 403 on read); readable but action not granted → 403; Admin at aal1 → 401 `MFA_REQUIRED`; stale `expectedVersion` → 409 `STALE_STATE`; no-op → success without version/audit/event.
- **Contacts (D20, D48):** email, phone, Telegram only with `candidate.contacts.read` (Admin, Head Recruiter, Recruiter own, Head HR/HR from Polygraph). Team Lead gets no structured contact field in any DTO, search match or history entry; LinkedIn/portfolio URLs and CV files are shown to him as is.
- **Applications on the card (D52):** Team Lead and HR/Head HR see only "their" applications; all other applications, their events and counts are absent, not greyed.
- **PII:** no names, emails, phones, Telegram, salaries, filenames or URLs in logs, Sentry or analytics; PII columns tagged `pii` for the Phase 5 purge (ERD §3.8, ARCH-04) — photo, CV, attachments, field-change values in `entity_event_pii`; files only through signed URLs minted after a scoped authz check (60 s, `no-store`, never in list/card DTOs — P2-04).
- **Writes:** Zod `.strict()`; one transaction = row + `entity_event` + `audit_log`; no client-set `sourcerId`/`ownerId`/`verticalId` except where a story says so; write limit 30/min per user (existing pattern).
- **Time/money:** UTC stored, Europe/Kyiv shown (`dd.MM.yyyy`, `HH:mm`); expected salary = integer minor units + currency.
- **Notifications:** none delivered in Phase 2 (D93); events carry ids only.
- **Perf (PERF-02/05):** every list = one query with the scope predicate, cursor pagination `(last_activity_at DESC, id DESC)`, no JS post-filter, P95 list < 150 ms and card < 100 ms on the PERF-01 seed (50k candidates); card data loaded in parallel; tables virtualized.

---

## C1 — Schema, seed, list and read-only card

**Roles in C1**

| Role           | List «Кандидати»               | Card | Contacts                    | Applications shown                   |
| -------------- | ------------------------------ | ---- | --------------------------- | ------------------------------------ |
| Admin          | all                            | all  | yes                         | all                                  |
| Head Recruiter | own vertical                   | same | yes                         | all in vertical                      |
| Recruiter      | own                            | own  | yes                         | all applications of an own candidate |
| Head HR / HR   | reached Polygraph, in vertical | same | yes                         | only those that reached Polygraph    |
| Team Lead      | submitted to his vacancies     | same | no (LinkedIn/portfolio yes) | only on his vacancies                |
| Finance        | no menu item; 404              | 404  | —                           | —                                    |

### STORY-CAND-04-1: Find the candidates I may open («Кандидати»)

As a **recruiting participant in my vertical**, I want a searchable candidate list limited to what I may open, so that I find the person I work with.

**Acceptance criteria**

- Given the seed, When `recruiter1.gambling@demo` opens «Кандидати», Then the first screen already holds data (RSC prefetch) and lists only candidates he sourced or owns, ordered by last activity; `recruiter2.gambling@demo`'s candidates are absent.
- Given `vasyl.tl@demo`, Then only candidates with an application on Vasyl's vacancies at `SUBMITTED_TO_TL` or later (including ended ones) are listed; Андрій Мельник at `IN_WORK` on Vasyl's vacancy is absent.
- Given `hr@demo` (both verticals, D46), Then only candidates with an application that reached `POLYGRAPH` in Гемблінг or Крипто are listed.
- Given a row, Then it shows: photo or initials, ПІБ, current role · company, active applications (stage chip + vacancy number/title, only applications the viewer may open), «Відповідальний», «Джерело», tags, last activity (Kyiv date; for TL, HR, Head HR and a Recruiter who reads only through an application = latest activity of the applications he may open), badge «Резерв» when the candidate has no active application (only for full-scope viewers, see Data; otherwise no status at all), probation marker «Випробувальний · N дн. залишилось» only from an application the viewer may open (D64; ADR-021 B-2).
- Given the desktop table (D151, CAND-04), Then it has 6 columns — «Кандидат», «Кандидатури», «Відповідальний», «Джерело», «Теги», «Остання активність» — with minimum widths 14, 15, 9, 8, 8 and 10 rem (table minimum 64rem); from about 1320 px viewport width with the expanded sidebar all 6 are visible without horizontal scroll; narrower, the table scrolls horizontally inside its own container and the page does not scroll; on mobile the list is cards, not a table.
- Given search text of ≥ 3 characters (phone ≥ 5 digits; D143), When I search, Then name — and contact fields only for roles holding `candidate.contacts.read` — are matched; a Team Lead typing a phone number gets no match by phone.
- Given filters «Етап», «Вакансія», «Вертикаль», «Відповідальний», «Джерело», «Теги», «Лише резерв», When combined, Then the result is the intersection with my scope; filter options list only values from my scope; URL, reload and Back keep the filters; the search text is never put in the URL (sent in a POST body, ADR-021 B-6) and is not restored after reload; any filter change resets the cursor; several tags = any of them (D147).
- Given more than one page, Then cursor paging has no duplicates or gaps on equal `last_activity_at`; a tampered cursor reveals nothing outside scope.
- Given no data → empty state; filtered empty → «Нічого не знайдено за фільтрами» + «Скинути фільтри»; request error → retry, shell usable.
- (negative) Given Finance, When he calls the list, filter-options or search endpoint, Then 404 and no menu item. Given a Recruiter, Then no other recruiter's candidate, count or tag value is returned. Given Head Recruiter Крипто, Then no Гемблінг candidate is returned, also with `?verticalId=<Гемблінг>` (empty list, not an error).

**Data / validation:** query schema-validated; tags and source from closed/known lists; soft-deleted and merged-away candidates excluded. «Резерв» = candidate has no active application and his latest application did not end `PROBATION_PASSED` (glossary, D160); for viewers with partial application scope (TL, HR) the badge is not shown, because it would disclose other applications' state.
**Events / notifications / statistics:** read-only; none.
**Perf:** one query: scope predicate (IDX-14/15/N31 + application EXISTS via IDX-05/06/07/08) + LATERAL for visible active applications; trigram GIN IDX-16 for search; virtualized table; mobile = card list.
**Copy:** `candidates.list.title` «Кандидати», `candidates.list.searchPlaceholder` «Пошук за ПІБ, email, телефоном…» _(proposed; TL variant «Пошук за ПІБ…»)_, `candidates.list.badge.pool` «Резерв», `candidates.list.empty.recruiter` «Ще немає кандидатів», `common.filters.empty` «Нічого не знайдено за фільтрами», `common.filters.reset` «Скинути фільтри».
**Edges:** long values wrap inside their column and never widen it past the D151 minimums; candidate with applications in two vacancies of different TLs (Vasyl sees one chip, Taras the other); deactivated owner shown with «неактивний» (D142); purged stub not listed (Phase 5); Kyiv date boundary on last activity (23:30 UTC 19.11 → 20.11.2026).

### STORY-CAND-04-2: Open a read-only candidate card

As a **user allowed to read a candidate**, I want the card with profile, applications and history, so that I understand who the person is and where they are.

**Acceptance criteria**

- Given a visible row or a direct `/candidates/{id}` URL, When I open it, Then the card shows header (photo/initials, ПІБ, current role · company, status «Активний»/«Резерв» only for full-scope viewers — for TL, HR, Head HR and an application-only Recruiter no status is rendered or sent, contacts row per role; «Колишній працівник» only for Admin, Head Recruiter and the candidate's own Recruiter), info strip (vacancy of the selected application, «Джерело», «Відповідальний», «Зарплатні очікування» — visible to every card reader incl. TL and HR (D139), tags), application switcher if > 1 visible application, read-only stepper (HIST-02) of the selected application, tabs «Історія», «Профіль», «Резюме», «Файли» (files tabs appear with C3).
- Given `?app=<id>` of an application the viewer may not open, Then the card opens on the first visible application; the hidden id is not acknowledged.
- Given `vasyl.tl@demo` opening Ігор Бондаренко (probation day 35 on Vasyl's vacancy), Then he sees that application, the stepper up to «Випробування» with «День 35 з 90», LinkedIn link, no email/phone/Telegram in markup or JSON, and no other application of Ігор.
- Given «Історія», Then events of the candidate and of visible applications only, newest first, cursor «Показати ще», filters «Усі / Етапи / Поля / Файли»; profile-field changes show field names only («Змінено: Телефон»), values only in Admin «Журнал дій» (D139).
- Given the card is read-only in C1, Then no edit, move, comment, notes, bonus, delete or transfer controls are rendered (no inert buttons); «Коментарі», «Бонус» and «Приватні нотатки» blocks are absent until their phases.
- Given mobile 390 px (TL first-class), Then header with LinkedIn icon button, tabs «Інфо · Історія · Резюме», compact stepper; no «Дії з кандидатом» sheet while no action exists.
- Given loading → skeleton of header, strip, stepper, 6 feed rows (no layout shift); card error independent of list; history error retry inside the tab.
- (negative) Given an out-of-scope id (recruiter2 → recruiter1's candidate; HR → candidate at `IN_WORK`; Taras → candidate only on Vasyl's vacancy; Finance; soft-deleted), Then HTTP 404 page identical to an unknown id; no name in title, metadata or error body.

**Data:** single DTO built per role: contact fields omitted (not nulled-with-key) for TL; application list pre-filtered by scope.
**Events / statistics:** reading writes nothing (CV downloads are audited in C3).
**Perf:** card < 100 ms: candidate row, visible applications, first history page via `Promise.all`; history IDX-31 cursor.
**Copy:** `candidates.card.status.active` «Активний», `candidates.card.status.pool` «Резерв», `candidates.card.tabs.history|profile|cv|files` «Історія», «Профіль», «Резюме», «Файли», `candidates.card.pool.empty` «Кандидат у кадровому резерві», `candidates.history.empty` «Подій такого типу немає».
**Edges:** routed chain Vasyl → Taras: Vasyl sees only his ended application (D52), Taras only his; candidate transferred to Крипто (seed): old-vertical roles see only the closed applications in their vacancy lists, the card → 404 (D144); deactivated sourcer/owner marker (D142); long names wrap on 320 px.

### STORY-SEED-3: Deterministic candidate demonstration data

As the **owner reviewing candidates**, I want realistic Ukrainian candidates across the demo users' scopes, so that I can see every role difference.

**Acceptance criteria**

- Given `pnpm db:seed`, Then ~30 candidates exist per CLAUDE.md §8 / ERD §9.1: Гемблінг and Крипто; owners `recruiter1`, `recruiter2`, `recruiter.crypto`, one sourced by `head.recruiter.gambling`; 2+ talent-pool candidates; applications on Vasyl's and Taras's «Медіабаєр — Facebook» vacancies at later stages as stage + history events only, no Phase 3 sub-records (D138), including one at probation day 35 (fixed clock), one rejected, one routed Vasyl → Taras, one at Polygraph (visible to HR), one deleted candidate, one transferred Гемблінг → Крипто whose closed Гемблінг application reached Polygraph (ADR-021 §Seed); synthetic Telegram handles and LinkedIn slugs.
- Given re-seeding, Then UUIDs, `public_no` and events are stable; no duplicates; dedupe keys unique company-wide.
- Given a nonlocal target, Then the seed refuses to write (inherited guard).
- (negative) Seed data never bypasses CHECKs/triggers (vertical consistency, ROUTE-06 index, application closed CHECK).

**Data:** realistic Ukrainian names, `+380` phones, `@demo`-free candidate emails on reserved domains (e.g. `example.com`); CV files are small generated PDFs, no real personal data. **Perf seed** (`db:seed:perf`, PERF-01) adds 50k candidates — delivered with C1 so list budgets are verified.

---

## C2 — Create and edit

**Roles in C2**

| Role                     | Create                       | Edit profile | Set former-employee flag | Clear flag              |
| ------------------------ | ---------------------------- | ------------ | ------------------------ | ----------------------- |
| Admin                    | any vertical                 | any          | yes                      | yes, aal2, reason (D66) |
| Head Recruiter           | own vertical                 | in vertical  | yes                      | no                      |
| Recruiter                | own verticals                | own          | own                      | no                      |
| Head HR / HR / Team Lead | no (403 on route, no button) | no (403)     | no                       | no                      |
| Finance                  | 404                          | 404          | 404                      | 404                     |

Profile-edit holders: Admin, Head Recruiter in vertical, Recruiter own (Q-122 confirmed, D158).

### STORY-CAND-01-1: Create a candidate («Новий кандидат»)

As a **Recruiter, Head Recruiter or Admin**, I want to add a candidate with their profile, so that the person exists once in the company and I am credited as sourcer (CAND-01, D51, D84).

**Acceptance criteria**

- Given `recruiter1.gambling` on 20.11.2026 10:00 Kyiv, When he saves «Олена Шевчук», email `Olena.Shevchuk@Example.com `, phone `067 123 45 67`, source «LinkedIn», Then a candidate in Гемблінг is created with `sourcer_id = recruiter1`, `sourcer_since` = creation time, `owner_id = recruiter1`, `last_activity_at` = creation time, `email_normalized = olena.shevchuk@example.com`, `phone_e164 = +380671234567` (default region Ukraine, D140), status «Резерв»; the after-save step offers «Додати до вакансії» (C4) / «Залишити в резерві» (C5); «Подати на посаду» is absent until routing (Phase 3).
- Given a user with candidate-create in one vertical, Then the vertical is preset and fixed; with several, he chooses one of his verticals (header switcher sets the initial value, D83 pattern); after creation it changes only by transfer (C7).
- Given a Head Recruiter creator, Then he is sourcer (D35). Given an Admin creator, Then he must pick an active Recruiter/Head Recruiter of the vertical as sourcer (D140); without it → 400 field error; the Admin is never sourcer (D51).
- Given required/optional fields: ПІБ required (trimmed, 2–200 chars, no line breaks); at least one contact or LinkedIn is not required by the PRD (leave optional); email RFC-valid; phone parsed to E.164 or field error; Telegram `@handle` or `t.me/handle` → `handle` (5–32 chars, `[a-z0-9_]`); LinkedIn `https://` only, normalized `linkedin.com/in/<slug>`; portfolio URLs `https://` only, ≤ 5; location, current company, current title ≤ 200; expected salary amount > 0 with currency (Q-51 list) or both empty; summary rich text (shared editor, validated JSON); source from the fixed list «LinkedIn, Djinni, Telegram, Рекомендація, Інше», tags free text ≤ 20 × ≤ 30 chars (D140); consent optional, date = Kyiv date when ticked, may be earlier, never future (D140).
- Given a double click or retry, Then one candidate (idempotency key).
- Given C4 is delivered (STORY-CAND-03-1), Then the after-save step offers «Додати до вакансії» next to «Відкрити картку» (D165): a dialog lists the open vacancies of the candidate's vertical that the actor can read, searchable from 3 characters by number or title, and adds through `POST /api/v1/applications`; after a successful add the card opens. «Подати на посаду» stays out until positions are applied for (no inert controls, `phase-2.md` shared rules).
- Given an exact duplicate, Then STORY-CAND-02-1 applies and nothing is created.
- (negative) Given Head HR, HR, Team Lead, When they call create, Then 403; Finance 404; Recruiter of Крипто creating in Гемблінг → 404 on the vertical; client-sent `sourcerId`, `ownerId`, `formerEmployee` by a Recruiter for another user's benefit → 400 (unknown/forbidden key).

**Events:** `candidate.created` (vertical, source channel; no PII in payload); audit row with after-values in the PII-separated store. **Statistics:** «candidates added (sourced)» STAT-01 counts from Phase 4 aggregates — event is their input.
**Copy:** `candidates.create.title` «Новий кандидат», `candidates.form.fullName` «ПІБ», `candidates.form.email` «Email», `candidates.form.phone` «Телефон», `candidates.form.telegram` «Telegram», `candidates.form.linkedin` «LinkedIn», `candidates.form.portfolio` «Портфоліо», `candidates.form.location` «Локація», `candidates.form.currentCompany` «Поточна компанія», `candidates.form.currentTitle` «Поточна посада», `candidates.form.expectedSalary` «Зарплатні очікування», `candidates.form.summary` «Опис», `candidates.form.tags` «Теги», `candidates.form.source` «Джерело», `candidates.form.consent` «Згода на обробку персональних даних», `candidates.form.formerEmployee` «Колишній працівник», `candidates.afterSave.addToVacancy` «Додати до вакансії», `candidates.create.openCard` «Відкрити картку», form exit «Вийти без збереження» (D124).
**Edges:** creation at 23:30 UTC → Kyiv next day; creator deactivated later → candidate stays, «неактивний» marker (D142); mobile form usable but not a TL flow.

### STORY-CAND-01-2: Edit a candidate profile

As an **editor of a candidate**, I want to correct profile data, so that the card stays accurate.

**Acceptance criteria**

- Given `recruiter1` on his candidate with current `expectedVersion`, When he changes phone and tags, Then version +1, `candidate.updated` with changed field codes only, one audit row (before/after in the PII store), dedupe re-run on changed keys (STORY-CAND-02-1).
- Given a value equal to the stored one, Then no-op (no version, event, audit).
- Given two editors from the same version, Then one wins, the other gets 409 `STALE_STATE` and «Оновити».
- Given `vertical`, `sourcer`, `created_by`, `public_no` in the body, Then 400 (immutable here; vertical only via transfer).
- Edit does not change `last_activity_at` (pipeline actions only, DG-19; D8 window).
- (negative) Team Lead, HR, Head HR reading the card → no «Редагувати»; API 403. Recruiter2 on recruiter1's candidate → 404. Head Recruiter Крипто on Гемблінг → 404.

**Events / PII:** history shows changed field names only; values only in Admin «Журнал дій» (D139). **Copy:** `candidates.actions.edit` «Редагувати», `common.conflict.refresh` «Оновити».
**Edges:** candidate table has no `version` column in the ERD — added by migration (see conflicts); edit while the candidate is being merged/transferred → 409.

### STORY-CAND-02-1: Exact duplicate blocks creation (company-wide)

As a **creator**, I want an exact duplicate refused without revealing other people's data, so that each person exists once and sourcing credit stays with the first recruiter (CAND-02, D49, BONUS-05).

**Acceptance criteria**

- Given Олена Шевчук exists (owner `recruiter1`), When `recruiter2` saves a new candidate with phone `+38 (067) 123-45-67`, Then creation is refused with the neutral message «Цей кандидат уже є в системі. Зверніться до керівника рекрутингу.»; no id, name, field name, vertical or owner is returned (`match: HIDDEN`).
- Given `head.recruiter.gambling` (can read Олена) enters the same email, Then creation is refused with «Можливий дублікат» _(label per glossary; text proposed: «Такий кандидат уже існує»)_ and a link to Олена's card (`match: VISIBLE`).
- Given the match is in another vertical (Крипто candidate, Гемблінг creator), Then the same HIDDEN/VISIBLE rule applies — dedupe is company-wide (D32).
- Given the check runs on submit (and on blur only if security accepts it — see conflict with S-08), Then all four keys (email, E.164 phone, Telegram, LinkedIn) are compared after normalization; soft-deleted and purged candidates do not match (unique partial indexes IDX-18..21).
- Given two recruiters save the same new email at the same moment, Then the unique index lets exactly one commit; the other gets the duplicate response, no partial row.
- Given an edit that sets a key already used by another live candidate, Then the edit is refused the same way.
- Given more than 20 hidden matches per user per day (Kyiv day; D140), Then further checks are refused 429 and a security event is audited.
- (negative) No response time/body difference reveals which field matched; the 409/422 body never contains another candidate's data.

**Events:** no candidate event; `audit_log` security event `candidate.duplicate_blocked` (actor, match kind, no key values). **Copy:** `candidates.dedupe.hidden` «Цей кандидат уже є в системі. Зверніться до керівника рекрутингу.», `candidates.dedupe.visible` _(proposed)_ «Такий кандидат уже є: », `candidates.dedupe.open` «Відкрити картку».
**Edges:** same person with two different phones → not exact (C6 partial match); Telegram `@User` vs `user` → match; LinkedIn with/without `www`, trailing slash, query → match.

### STORY-CAND-05-1: Former-employee flag (CAND-05, D66)

As a **Recruiter (own) or Head Recruiter**, I want to mark a candidate as a former employee, so that BONUS-11 can apply later; only an Admin may clear it.

**Acceptance criteria**

- Given `recruiter1` on his candidate, When he sets «Колишній працівник» with the leave date (mandatory, D158), Then the flag is stored, `candidate.flag_set {flag: FORMER_EMPLOYEE}`, audit row.
- Given Admin at aal2, When he clears it with a mandatory multi-line reason (D113), Then cleared, `candidate.flag_cleared`, reason in the PII store, audit.
- (negative) Given Head Recruiter or Recruiter, When they try to clear, Then 403 and nothing changes (D66); Admin at aal1 → 401 `MFA_REQUIRED`; Head HR → 403 (D66 grants no Head HR right; see conflict with ERD/threat model).
- Referrer / self-referral flag (BONUS-05, D38): not in the Phase 2 form; ships with Phase 4 bonuses (D140).

**Copy:** `candidates.flags.formerEmployee` «Колишній працівник», `candidates.flags.leftOn` «Дата звільнення», `candidates.flags.clear` «Зняти позначку» _(proposed)_, `candidates.flags.clearReason` «Причина».

---

## C3 — Files via signed URLs

**Roles in C3**

| Role           | Upload CV/attachment | Read/download CV, attachments    | Photo set/replace | Photo view       |
| -------------- | -------------------- | -------------------------------- | ----------------- | ---------------- |
| Admin          | yes                  | yes                              | yes               | yes              |
| Head Recruiter | in vertical          | in vertical                      | in vertical       | in vertical      |
| Recruiter      | own                  | own                              | own               | own              |
| Head HR / HR   | no                   | from Polygraph                   | no                | from Polygraph   |
| Team Lead      | no                   | submitted to him (D48: CV as is) | no                | submitted to him |
| Finance        | 404                  | 404                              | 404               | 404              |

### STORY-CAND-01-3: Upload and open CV versions and attachments

As a **Recruiter**, I want to upload CVs and other files to the candidate, so that colleagues allowed to see the candidate can read them (CAND-01, D29, SEC files).

**Acceptance criteria**

- Given `recruiter1` on Олена's card, When he drops `Shevchuk_CV.pdf` (2.4 MB), Then: upload intent authorised → signed upload URL (random key `{bucket}/{vertical}/{file_id}`, `upsert:false`) → browser uploads directly → `complete` (only by the same user, `PENDING` only) verifies real size, MIME by magic bytes and extension → `READY`; CV «Версія 1» appears in «Резюме».
- Given a second CV, Then «Версія 2» becomes current; version 1 stays listed and downloadable.
- Given PDF, Then inline preview (browser viewer, D158; scripting off); DOC/DOCX download-only with «Файл не перевірено антивірусом» _(proposed)_; `.docm`, macro DOCX (`vbaProject.bin`), > 10 MB, other types → refused with a field error, object removed.
- Given attachments, Then types/limits PDF, DOC/DOCX, PNG, JPG ≤ 10 MB (D158).
- Given «Завантажити» / preview, Then the server re-checks `candidate.file.read` and etag, mints a 60 s URL with `Content-Disposition` sanitized filename, writes an audit row (CV download, AUD), returns `no-store`; the URL is never in list or card DTOs, logs or Sentry.
- Given `vasyl.tl@demo` on Ігор's card, Then he previews/downloads the CV as is (D48), no contact fields elsewhere.
- Given an upload abandoned, Then `PENDING` rows/objects are cleaned by `files-cleanup`; per-user upload-intent limit (DG-09) → 429.
- (negative) Given Head HR/HR/TL, When they request an upload intent, Then 403. Given recruiter2 asking a URL for recruiter1's candidate file id, Then 404. Given a user JWT calling Storage directly, Then denied (no `storage.objects` policies). Given `complete` by another user, Then 404.

**Events:** `candidate.file_uploaded {kind, version}` (filename in PII store); audit on every download URL. **Copy:** `candidates.cv.upload` «Завантажити резюме», `candidates.cv.version` «Версія {n}», `candidates.cv.download` «Завантажити», `candidates.cv.previewError` «Не вдалося відкрити файл», `candidates.files.tooLarge` _(proposed)_ «Файл більший за 10 МБ», `candidates.files.typeNotAllowed` _(proposed)_ «Цей тип файлу не підтримується».
**Perf:** viewer lazy-loaded (PERF-04); URL minted on click only. **Edges:** CV versions are never removed (only purge); attachments are soft-removed by the uploader, Head Recruiter or Admin with `candidate.file_removed` event + audit; others → 403 (D141); transferred candidate keeps the original storage key (ERD); purge removes objects (Phase 5).

### STORY-CAND-01-4: Candidate photo (D57)

As an **editor of a candidate**, I want to add an optional photo, so that colleagues recognise the person.

**Acceptance criteria**

- Given JPEG/PNG/WebP ≤ 2 MB, When uploaded through the same signed-upload flow, Then it becomes the current photo; replacing keeps no visible history of old photos (old object scheduled for removal); any profile editor may replace or remove it (D141). The photo is linked only when the upload completes, from the stored upload request (no client file id), metadata (EXIF) is removed by re-encoding, cache time 60 s (ADR-021 §Photo, B-7). C3 conditions: input ≤ 40 MP, decode errors refused, orientation applied before metadata is dropped, resized to at most 1024 px; the original upload row becomes `PURGED` after re-encoding; a stale candidate version at `complete` → 409 and both files removed (R-3, R-4).
- Given no photo or a load failure, Then initials avatar.
- Given the card header, Then the photo is shown through a signed URL after `candidate.read` on the candidate's current vertical (never the file's upload vertical); no audit row on success, more than 60 photo URLs per minute → 429 + one denied audit row; lists and drawers show initials only, no per-row signed URL (D141).
- Given GIF, SVG, HEIC, > 2 MB, or a PNG with a JPEG extension mismatch, Then refused.
- (negative) TL/HR can view (if they read the card) but not upload (403); Finance 404; a photo URL reused after 60 s → expired.

**Events:** `candidate.photo_set` / `candidate.photo_removed` (no filename). **Schema:** needs `candidate.photo_file_id` and a `photo` bucket rule (JPEG/PNG/WebP, 2 MiB) — not in the ERD (see conflicts). Purge removes the photo (ARCH-04).
**Copy:** `candidates.photo.add` «Додати фото» _(proposed)_, `candidates.photo.replace` «Замінити фото» _(proposed)_, `candidates.photo.remove` «Видалити фото» _(proposed)_, `candidates.photo.rules` «JPEG, PNG або WebP, до 2 МБ» _(proposed)_.

---

## C4 — Applications (candidate × vacancy)

**Roles in C4**

| Role                     | «Додати до вакансії»                                                         | Sees the application                      |
| ------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------- |
| Admin                    | any candidate → any `OPEN` vacancy (D142) of the same vertical               | all                                       |
| Head Recruiter           | in vertical                                                                  | in vertical                               |
| Recruiter                | own candidate → vacancy he can read (assigned or unassigned `OPEN`, authz ⁴) | own (owner or sourcer)                    |
| Head HR / HR / Team Lead | no                                                                           | per scope (`V≥P` / `sub`) — none at `NEW` |
| Finance                  | 404                                                                          | —                                         |

### STORY-CAND-03-1: Add a candidate to a specific vacancy («Додати до вакансії»)

As a **Recruiter**, I want to link my candidate to a vacancy, so that work on the hire starts (CAND-03, ROUTE-08 direct add, §6.1 `NEW`).

**Acceptance criteria**

- Given Катерина Бойко (Гемблінг, «Резерв», owner `recruiter1`) and V-0001 `OPEN` assigned to `recruiter1`, When he picks V-0001 in «Додати до вакансії» on 20.11.2026, Then an application is created: stage `NEW`, `source_type = DIRECT`, `vertical`/`position`/`team_lead` copied from the vacancy, `sourcer_id` = candidate sourcer, `owner_id` = the candidate's sourcer if active **and** Recruiter/Head Recruiter in the candidate's vertical, otherwise «Відповідальний» (`candidate.owner_id`) if eligible, otherwise the recruiter the actor picks (active REC/HREC of the vertical, accepted invite; others → 400 `OWNER_NOT_ELIGIBLE`) (D142; ADR-021 decision 12, D148), `max_stage_reached = 1`, `stage_entered_at` = now; candidate status becomes «Активний»; candidate `last_activity_at` updated (new application = activity, D8).
- Given a recruiter-initiated vacancy without a Team Lead, Then adding is allowed (D77 only blocks submission/routing).
- Given the candidate already has an active application in the same routing group (position + vertical), Then 409 `ACTIVE_APPLICATION_IN_GROUP` (ROUTE-06); if that vacancy is not visible to the actor, the message does not name it.
- Given a vacancy of another vertical, Then 409 `CANDIDATE_VERTICAL_MISMATCH` (CAND-06); the picker never offers it.
- Given vacancy status other than `OPEN` (`DRAFT`, `ON_HOLD`, `FILLED`, `CANCELLED`; D142), Then 409 `VACANCY_NOT_OPEN` _(proposed code)_; not offered in the picker.
- Given two users add the same candidate to two vacancies of the same group at once, Then the partial unique index lets one commit; the other gets `ACTIVE_APPLICATION_IN_GROUP`.
- Given a double click, Then one application (idempotency key).
- Given the vacancy picker, Then it lists only `OPEN` vacancies of the candidate's vertical the actor can read, searchable by number/title (D81), urgent ones highlighted (D97/D99 shared component).
- (negative) Recruiter on a vacancy assigned only to another recruiter → 404 on the vacancy; on another recruiter's candidate → 404; Team Lead/HR/Head HR → 403; Finance 404; client-set `ownerId`/`stage` → 400.

**Events:** `application.created` (candidate, vacancy, source type) on candidate and vacancy timelines; audit. **Statistics:** vacancy stage counter `NEW` +1 in the same transaction (`vacancy_stage_count`); STAT inputs for Phase 4. **Notifications:** none (D93).
**Copy:** `applications.add.title` «Додати до вакансії», `applications.add.search` «Пошук вакансії за номером або назвою», `applications.errors.activeInGroup` _(proposed)_ «Кандидат уже має активну кандидатуру на цю посаду», `applications.errors.verticalMismatch` _(proposed)_ «Вакансія з іншої вертикалі», `applications.errors.vacancyNotOpen` _(proposed)_ «Вакансія не відкрита».
**Edges:** vacancy cancelled while dialog open → 409; candidate deleted/transferred concurrently → 404/409 (vertical trigger `FOR SHARE` serialises); deactivated sourcer → the actor picks the owner, «неактивний» marker on candidate screens (D142); a mistaken application is closed by STORY-CAND-03-4 (D142).

### STORY-CAND-03-4: Close a mistaken application at `NEW` (D142)

As a **Recruiter (application owner), Head Recruiter of the vertical or Admin**, I want to close an application created by mistake before the pipeline exists, so that it does not block ROUTE-06 or vacancy deletion.

**Acceptance criteria**

- Given Олена's application on V-0001 at `NEW` (owner `recruiter1`), When `recruiter1` chooses «Відмова» with a reason, Then the state machine (`server/domain/pipeline/`) moves `NEW → REJECTED`; `closed_at`, reason stored; vacancy counter `NEW` −1 in the same transaction; `application.stage_changed {from: NEW, to: REJECTED}` on candidate and vacancy timelines; audit; Олена returns to «Резерв» if no other active application.
- Given «Самовідвід», Then `NEW → WITHDRAWN` the same way.
- Given the application is at any stage other than `NEW` (seed, D138), Then no control; API 409 (Phase 3 transitions).
- Given two users close the same application at once, Then one succeeds, the other gets 409 `STALE_STATE`.
- (negative) Recruiter who cannot read the application → 404; a Recruiter who reads it as the sourcer but is not its owner → 403 (read access kept, ADR-021 B-5); Team Lead, HR, Head HR → 403 before the body is read; Finance → 404; a stale version on an out-of-scope application → 404, never 409 (B-3).

**Defaults confirmed (D158):** reason list and comment rule follow the Q-69 / Q-118 recommendations; who records «Самовідвід» follows the Q-56 recommendation.

### STORY-VAC-04-3: Candidates and counts on the vacancy card (visible only)

As a **user who can open a vacancy**, I want its candidates and stage counts, so that I see progress without seeing what I may not open (VAC-04, VIS-02, D19).

**Acceptance criteria**

- Given V-0001 with 6 applications (2 `NEW` by recruiter1, 1 `NEW` by recruiter2, Ігор at `PROBATION`, Марія at `POLYGRAPH`, 1 rejected), When Admin/Head Recruiter opens it, Then mini-funnel shows all active stages from the stage counters and the list shows all 6 (filter «Активні / Завершені»).
- Given `recruiter1` (assigned) opens V-0001, Then counts and rows include only applications he owns or sourced (scoped live counts, ADR-008) — recruiter2's `NEW` is not counted.
- Given `vasyl.tl@demo`, Then only applications ≥ `SUBMITTED_TO_TL` are counted/listed; given `hr@demo`, only ≥ `POLYGRAPH`.
- Given a row, Then ПІБ, stage chip, owner, last activity, probation marker; contact fields never; click opens the candidate card on that application.
- Given the filter «Активні / Завершені», Then «Активні» lists live applications and «Завершені» closed ones (`REJECTED`, `WITHDRAWN`) the viewer may open; the filter is kept in the URL and resets the cursor; paging is `(last_activity_at DESC, id DESC)` with no duplicates or gaps.
- Given no application the viewer may open, Then the empty state «Кандидатур поки немає» _(proposed)_ and a mini-funnel with no stage counts (no placeholder numbers).
- (negative) No total, tooltip, CSV or API field reveals the unscoped count to Recruiter/TL/HR. A tampered cursor or `?app=` id outside scope reveals nothing; a vacancy the viewer cannot open → 404 without counts; Finance 404.

**Events:** none (read). **Perf:** counters for `G`/`V`, one scoped count query otherwise (IDX-04); list one query, cursor.
**Edges:** counts and rows use one predicate (visibility parity); a candidate with a closed application on this vacancy and a new one on another shows only the rows of this vacancy; a deactivated owner shows «неактивний» (D142); candidate transferred to another vertical (D144/D146): his closed rows stay in this vacancy's list and the card link follows card scope (404 for old-vertical roles).

### STORY-VAC-04-5: Application events in the vacancy history (proposed ID; V4 «full vacancy history»)

As a **user who can open a vacancy**, I want its history to include candidate movements I may see, so that I follow the work on the vacancy (HIST-01, VAC-04, VIS-02).

**Acceptance criteria**

- Given V-0001 and `application.created` for Олена by `recruiter1` on 20.11.2026 10:00 Kyiv, When Head Recruiter opens the vacancy history, Then the feed shows «Кандидата додано до вакансії» _(proposed)_ with actor, Kyiv time and a link to the candidate card on that application, merged with the existing `vacancy.*` events, newest first, cursor «Показати ще».
- Given `recruiter2` assigned to V-0001 without an application on it, Then events of applications he may not open are absent (not greyed) and no candidate name appears; `vasyl.tl@demo` sees events of applications ≥ `SUBMITTED_TO_TL` only, `hr@demo` ≥ `POLYGRAPH` only.
- Given `application.stage_changed` (T23/T24 at `NEW`), Then it shows «Етап змінено: Новий → Відхилено/Самовідвід» _(proposed)_ under the same visibility rule.
- (negative) Event payload holds ids and enums only; candidate names are resolved at read time through the candidate scope; a merged-away or soft-deleted candidate shows no name; Finance 404; out-of-scope vacancy 404.

**Events:** none new (reads `application.*` and `vacancy.*`). **Perf:** one cursor query `(occurred_at, id)` with the application scope predicate, no JS filter.

### STORY-VIS-03-1: Recruiter reads a vacancy holding his application (D53)

As a **Recruiter**, I want read-only access to any vacancy where I own an application, so that I can follow my candidate after routing or reassignment.

**Acceptance criteria**

- Given `recruiter1` owns an application on V-0009 (Taras, assigned to recruiter2), Then V-0009 appears in his «Вакансії» list and card read-only: no edit, status, assignment or content controls; candidate list scoped to his own applications.
- Given the application is later closed, Then read access stays while he is its owner (D157; authz application `own` has no stage filter).
- Given `recruiter2` is only the sourcer of an application on V-0009 (owner is another recruiter), Then the application shows on the candidate card but V-0009 stays 404 for him (D157).
- (negative) Write calls on V-0009 by recruiter1 → 403; a vacancy without his application → 404 as before.

### STORY-ROLE-06-2: Applications are open work on deactivation / role removal

As an **Admin**, I want a user's owned active applications listed and reassigned before deactivation, so that no candidate loses their recruiter (ROLE-06, D24/D43).

**Acceptance criteria**

- Given `recruiter2` owns 3 active applications, When Admin opens deactivation, Then group «Кандидатури» lists them with a replacement picker (active REC/HREC of the vertical, accepted invite); completion is blocked until all are reassigned.
- Given reassignment, Then `owner_id` changes, `sourcer_id` never (BONUS-05), event `application.owner_reassigned {from,to}` with mandatory reason, audit; self-reassignment by the actor to himself is refused (§9.3 SoD).
- Given Head Recruiter of the vertical, Then he may reassign in advance (D24).
- (negative) Recruiter/TL/HR cannot reassign (403); a replacement from another vertical → 400.

**Edges:** closed applications are not open work; talent-pool candidates of a deactivated recruiter remain visible to Head Recruiter/Admin only.

---

## C5 — Talent pool («Кадровий резерв»)

### STORY-CAND-03-2: Keep and find candidates in the talent pool

As a **Recruiter or Head Recruiter**, I want candidates without an active application kept and findable, so that I can propose them later (CAND-03).

**Acceptance criteria**

- Given a new candidate saved without a vacancy (the after-save button «Відкрити картку», D165), Then status «Резерв», no application.
- Given filter «Лише резерв», Then only candidates with no active application in my scope (Recruiter own, Head Recruiter vertical, Admin all); HR/TL do not get this filter.
- Given a candidate whose last application ended (rejected/withdrawn/probation failed), Then he is in the pool too (glossary definition; ARCH-01 rejected archive remains the Phase 5 view).
- Given a candidate whose latest application ended `PROBATION_PASSED` (hired, probation passed), Then he is not in the pool: no «Резерв» status and not listed under «Лише резерв» (D160). A newer application that ended (rejected/withdrawn/probation failed) returns him to the pool; a soft-deleted application does not count.
- Given the C1 filter «Лише резерв» already ships (STORY-CAND-04-1), Then this story adds no new filter; it proves the pool rule once C4 exists: adding the candidate to a vacancy removes him from the result, closing his last active application (STORY-CAND-03-4) returns him.
- Given Admin, Then pool candidates of all verticals; Head Recruiter, only his vertical; Recruiter, only candidates where he is sourcer or owner (ADR-021 decision 10).
- Given Head HR, HR or Team Lead, Then the filter is not offered and `poolOnly=true` → 400 (ADR-021 §C1 filters).
- Given a candidate whose owner is deactivated, Then Head Recruiter and Admin still list him with «неактивний» (D142).
- (negative) A Recruiter never sees another recruiter's pool candidates; Finance 404.

**Copy:** `candidates.filters.poolOnly` «Лише резерв».
**Edges:** a candidate with only ended applications (rejected, withdrawn, probation failed) is in the pool; a candidate whose latest application passed probation is not (D160); a candidate with one active application in another routing group is not; a filtered-empty result uses «Нічого не знайдено за фільтрами».

### STORY-CAND-03-3: Propose from the pool on the vacancy card («Запропонувати з резерву»)

As a **Recruiter assigned to a vacancy**, I want to pick pool candidates from the vacancy card, so that I fill it faster.

**Acceptance criteria**

- Given V-0001, When `recruiter1` opens «Запропонувати з резерву», Then a searchable picker lists pool candidates of the vacancy vertical within his scope, excluding those blocked by ROUTE-06; choosing one runs STORY-CAND-03-1.
- Given Head Recruiter, Then all pool candidates of the vertical.
- Given V-0001 `OPEN` assigned to `recruiter1` and pool candidate Катерина Бойко (owner `recruiter1`), When he picks her, Then STORY-CAND-03-1 runs with the same owner rule (D142, D148) and the vacancy card list and counts refresh.
- Given the picker, Then it lists only pool candidates of the vacancy vertical in the actor's scope; search is server-side, ≥ 3 characters (D143), 20 per page, cursor; contact fields are matched only for roles holding `candidate.contacts.read`.
- Given a pool candidate gets an application in the same routing group between opening the picker and choosing, Then 409 `ACTIVE_APPLICATION_IN_GROUP` and the picker refreshes. (A pool candidate has no active application at all, so ROUTE-06 cannot exclude one at list time; the check is a race guard.)
- Given the vacancy is not `OPEN` (`ON_HOLD`, `FILLED`, `CANCELLED`, `DRAFT`), Then the action is not rendered; API 409 `VACANCY_NOT_OPEN` _(proposed code)_.
- Given no pool candidate in scope, Then the empty state «У резерві немає підходящих кандидатів» _(proposed)_.
- (negative) TL/HR/Head HR do not get the action; Recruiter on a vacancy he only reads via D53 does not get it (read-only); a candidate of another vertical is never listed; Finance 404; double click → one application (idempotency key).

**Copy:** `vacancies.actions.proposeFromPool` «Запропонувати з резерву». **Perf:** picker = one scoped query, server search, 20 per page.

---

## C6 — Possible duplicates and merge

### STORY-CAND-02-2: Possible duplicate warning

As a **creator**, I want to see possible (partial) duplicates, so that I avoid creating the same person twice. Partial match = name trigram similarity ≥ 0.6 plus any partial key: phone digit suffix, email local part, similar LinkedIn slug (D143).

**Acceptance criteria**

- Given a partial match visible to me, Then panel «Можливий дублікат» with card link; save stays allowed (only exact blocks — D49).
- Given a partial match I cannot see, Then nothing is shown (a hidden partial match would leak existence).
- Given the check runs on submit only (authz §4, P2-02; the S-08 «on blur» wording is superseded unless security accepts it), When a visible partial match exists, Then the panel lists the matches (ПІБ, role · company, card link) above the form actions and I choose between opening a card and saving anyway _(button copy proposed; ux-ui-designer names it)_; saving anyway creates one candidate (idempotency key).
- Given name similarity ≥ 0.6 and no partial key, or a partial key and name similarity < 0.6, Then no panel (D143 needs both).
- Given an exact match exists, Then STORY-CAND-02-1 blocks first; no partial panel.
- Given a match in another vertical, Then the same visible/hidden rule applies (dedupe is company-wide, D32).
- (negative) No partial-match endpoint returns data outside `candidate.read`; response shape and timing do not differ between «no match» and «hidden match»; Team Lead, HR, Head HR, Finance have no create route.
  **Edges:** phone digit-suffix length and the LinkedIn-slug similarity measure are technical parameters set by the architect/DB engineer (default: last 7 digits; trigram ≥ 0.6 on the slug); soft-deleted and merged-away candidates never match.

### STORY-CAND-02-3: Merge duplicates (Admin, Head Recruiter)

As a **Head Recruiter or Admin**, I want to merge two records of the same person, so that history is in one place and the first sourcer keeps credit (CAND-02).

**Acceptance criteria**

- Given candidates A (created 01.10.2026, sourcer recruiter1) and B (created 15.11.2026, sourcer recruiter2) in Гемблінг, When Head Recruiter merges B into A, Then A keeps sourcer recruiter1; B gets `merged_into_id = A` + soft delete (keys freed); A's timeline shows B's events (redaction kept); B's files and applications appear on A; `candidate.merged` event on both; audit.
- Given both have active applications in the same routing group, Then merge is refused 409 `MERGE_ACTIVE_SAME_GROUP` _(proposed code)_.
- Given the actor cannot read both, Then 404 (P2-08). Given different verticals, Then refused (transfer first — D143).
- Given A and B hold active applications in different routing groups, Then merge is allowed and both applications move to A; given the same group → `MERGE_ACTIVE_SAME_GROUP` as above.
- Given a stale `expectedVersion` on A or B, Then 409 `STALE_STATE`, nothing changes (ADR-021 §Write order, both rows locked).
- Given A = B, B already merged or soft-deleted, Then 400 / 404; given B is transferred or deleted concurrently, Then 409.
- Given the merge succeeds, Then A's profile fields stay (B's values are not copied), B's dedupe keys are freed, B's card → 404 for everyone; B's applications keep their own events and `sourcer_id`.
- Given owner, CV-version order and reason rules, Then (D156) A keeps sourcer, owner and profile fields; CV versions of both are numbered by upload date; the reason is mandatory and multi-line (D113).
- Given B has the former-employee flag and A does not, Then the merge sets the flag on A with the leave date of B in the same transaction: `candidate.flag_set` on A and an audit row of the same shape as the flag endpoint, the audit details carry `cause: MERGE` (D161); given A already has the flag, Then A keeps its date.
- Given a closed application of B keeps the vertical of an earlier transfer (D143), Then it moves to A with its own vertical; active applications of another vertical cannot exist (a transfer needs none).
- Given the same request is repeated with the same `Idempotency-Key` within 24 hours, Then nothing is merged again, no event or audit row is added, the current rights are checked again and the current card of A comes back; given A is merged away or deleted by then, Then 404; given the caller lost the merge right, Then 403 (D162).
- (negative) Recruiter/HR/TL → 403; Finance 404; Head Recruiter cannot merge a candidate he cannot read (404, P2-08); Admin at `aal1` → 401 `MFA_REQUIRED`.

### STORY-BONUS-05-1: 180-day takeover — deferred to Phase 4 (D158)

Takeover of a candidate inactive 180+ days (D8) needs the Q-45 mechanism; not built in Phase 2 (owner 2026-12-06).

---

## C7 — Delete and transfer

### STORY-CAND-DEL-1: Soft-delete a candidate (D65)

As a **Head Recruiter or Admin**, I want to delete a wrong or unwanted candidate record, so that it disappears from work; recruiters reject instead.

**Acceptance criteria**

- Given Head Recruiter Гемблінг and a candidate without active applications, When he deletes with a mandatory reason, Then `deleted_at/by/reason` set, 404 for everyone outside the Deleted archive (Phase 5), dedupe keys freed, `candidate.deleted` event, audit.
- Given active applications, Then behaviour per Q-52 (confirmed, D158: close them first → 409 `CANDIDATE_HAS_ACTIVE_APPLICATIONS`, the same code as transfer).
- Given a stale `expectedVersion`, Then 409 `STALE_STATE`; given the candidate is merged or transferred concurrently, Then 404/409; given a repeated delete, Then 404.
- Given the delete succeeded, Then a new candidate with the same email is accepted (keys freed); the shared link opens 404; the reason (multi-line, D113) is stored in the PII part and never in lists or history values.
- (negative) Recruiter → no action, API 403 (D65; wireframe «Видалити» for Recruiter is void); Head HR/HR/TL 403; other-vertical Head Recruiter 404.

**Copy:** `candidates.actions.delete` «Видалити», `candidates.delete.reason` «Причина видалення».

### STORY-CAND-06-1: Transfer a candidate to another vertical (CAND-06, D50)

As an **Admin, Head Recruiter or Head HR**, I want to move a candidate to another vertical, so that they can be hired there.

**Acceptance criteria**

- Given Head Recruiter Гемблінг, candidate without active applications, When he picks Крипто, a new owner (active REC/HREC of Крипто) and a reason, Then vertical changes, sourcer unchanged, `candidate_vertical_transfer` row + `candidate.vertical_transferred {from,to}` (reason in PII store) + audit, one transaction.
- Given an active application, Then 409 `CANDIDATE_HAS_ACTIVE_APPLICATIONS`.
- (negative) Recruiter/HR/TL → 403; Head Recruiter of the target vertical only → 404; Head HR may transfer only a candidate who reached Polygraph in his vertical — a talent-pool candidate that never reached Polygraph → 404 (D144, authz `V≥P`).
- Given the transfer is done, Then old-vertical roles see the candidate's closed applications only in their vacancy lists; the candidate card → 404 for them (D144).
- Given a stale `expectedVersion`, Then 409 `STALE_STATE`; given the target equals the current vertical, Then 400; given a new owner who is not an active REC/HREC of the target vertical, Then 400 `OWNER_NOT_ELIGIBLE`; Admin at `aal1` → 401 `MFA_REQUIRED`.
- Given the transfer, Then files keep their storage key, `search_*` columns and tags are unchanged, and the next application follows D148.

---

## C8 — Share

### STORY-UI-09-2: «Поділитися» on the candidate card

Same pattern as STORY-UI-09-1 (built for vacancies).

- Given any viewer of the card, When «Поділитися», Then clipboard = `<origin>/candidates/<id>` (no `?app`, filters, tokens or PII); toast «Посилання скопійовано. Доступ перевіряється для кожного окремо.»; clipboard failure → selectable field + «Закрити».
- Given a recipient without scope (other recruiter, TL of another vacancy, HR before Polygraph, Finance), Then 404 identical to unknown id; signed-out → sign-in then card or 404.
- No server write, audit or event. Mobile: in the header actions.
- Given a double press, Then one toast; given a merged-away or soft-deleted candidate, Then the copied link opens 404; given the card was opened with `?app=`, Then the copied link carries no `?app`.

---

## C9 — Dashboard KPI row

### STORY-UI-01-1: KPI counts scoped to the viewer (D59)

As a **recruiting participant**, I want key counts on «Головна», so that I see my workload at a glance.

**Acceptance criteria**

- Given the D155 definitions («Кандидати» = distinct people with a visible active application, «Відкриті вакансії» = visible `OPEN`, «На співбесідах» = visible `TL_INTERVIEW`, «Вийшли на роботу» = visible applications that entered `PROBATION` in the current Kyiv calendar month), Then 4 tiles show counts within the viewer's scope; «Середній час найму» absent until Phase 4 (no placeholder).
- Given `recruiter1`, Then counts cover only his applications; given Vasyl, only his vacancies; given HR, only from Polygraph.
- Given a tile click, Then the matching filtered list opens; a tile whose count has no equal list filter (e.g. a period count) is not a link (no inert controls).
- Given zero, Then the tile shows 0 (no dash, no placeholder); given loading, a skeleton of 4 tiles without layout shift; given an error, a retry inside the row only.
- Given the unit of count, period of «Вийшли на роботу» and its link, Then (D155) «Кандидати» counts distinct people, so the click-through list matches; the period is the current Kyiv calendar month with no selector; «Вийшли на роботу» is shown (counts come from the seed until Phase 3).
- (negative) Finance has no «Головна»; no tile reveals unscoped totals.

- Given Phase 2, Then the host is a new «Головна» page with the KPI row only; role landing pages stay as D84; no deltas («+12 за тиждень») (D145).

**Perf:** one round-trip, counters/aggregates, < 150 ms.

---

## C10 — Global search

### STORY-UI-03-1: Ctrl+K finds candidates I may open

- Given Ctrl+K with ≥ 3 characters (phone ≥ 5 digits; D143), Then up to 10 candidates and 10 vacancies from my scope, no total; contact-field matching only with `candidate.contacts.read`.
- Given fewer than 3 characters (phone-like input: fewer than 5 digits), Then no request and the hint «Введіть щонайменше 3 символи» _(proposed)_; a direct API call → 400 `SEARCH_QUERY_TOO_SHORT`.
- Given a match, Then candidates (`mode: PALETTE`, ordered by name similarity, no total) show ПІБ and role · company, a click opens `/candidates/<id>` without `?app` or the query; vacancies match by `V-NNNN` or title (D81) and keep their own rows.
- Given a user without `candidate.contacts.read` types a phone number, Then an empty 200 result (not an error) and the same «Нічого не знайдено» as any miss.
- Given keyboard use, Then Up/Down/Enter/Esc work and focus returns to the opener on close; given 429 (120/min) or a network error, Then an inline retry message and the palette stays usable.
- Given the text typed, Then it travels only in a POST body — never in a URL, log line, Sentry breadcrumb or persisted query key (ADR-021 decision 14).
- (negative) Finance has no search (D41); TL searching a candidate's phone gets nothing; deleted/merged candidates never appear; a stale result clicked after the scope changed opens 404 identical to an unknown id.

---

## V4 — vacancy stories that need candidates (expanded here; `phase-2.md` V4 table points to this section)

**Decided by the owner 2026-12-06:** D152 (ARCH-03), D153 (cancel), D154 (clone), D157 (D53). All answers below are final; no pending question blocks V4.

### STORY-VAC-05-1: Clone a vacancy (VAC-05)

As a **Head Recruiter, Admin or Recruiter who may create vacancies**, I want to copy a vacancy, so that I reopen the same search without retyping.

**Acceptance criteria**

- Given V-0003 `FILLED` in «Закриті» (ARCH-02) and Head Recruiter of its vertical, When he chooses «Клонувати» _(proposed)_, Then a new vacancy with the next `V-NNNN` is created in the same vertical and `cloned_from_vacancy_id` points to V-0003; the original keeps version, status, events, audit and numbers unchanged (D92: nothing is written on it).
- Given D154, Then the copy is a `DRAFT` of the actor (D92, author-only) with position, title, headcount, level, work format, employment, location, salary range, description and requirements copied; probation days are copied only when the actor holds `vacancy.probation_length.set` in the vertical (D77/D115), otherwise 90 (deviation from D154); urgency is «звичайна»; Team Lead, recruiters, dates and status history are not copied; no bonus or reward is copied (D114, ERD DG-19).
- Given the source position is inactive, Then the form asks for an active position of the vertical (D154).
- Given a double click, Then one clone (idempotency key); given 30 writes/min exceeded, Then 429.
- Given D154, Then no «rejected-good» suggestions are offered in Phase 2; they ship in Phase 3 after Q-127.
- Given the clone, Then `vacancy.cloned` (ADR-003; payload `sourceVacancyId` only) and `vacancy.created` are written on the copy only, with no vertical (D92); no event and no audit row on the original, none on the draft; the source id is also stored in `vacancy.cloned_from_vacancy_id`; one transaction.
- (negative) Clone = `vacancy.read` on the source and `vacancy.create` in the vertical (authz matrix, no separate code): Team Lead, HR, Head HR → 403; Finance 404; a source the actor cannot read, or someone else's `DRAFT` → 404; Head Recruiter of another vertical → 404; Admin at `aal1` → 401 `MFA_REQUIRED`.

**Implemented (API, VAC-05-1):** `POST /api/v1/vacancies/{vacancyId}/clone` (Idempotency-Key, 30 writes/min and the daily creation cap, draft cap 409). Copied: title, position (an inactive one too, replaced in the form before publishing), headcount, level, work format, employment type, location, salary range and currency, description and requirements; probation days only for a caller with `vacancy.probation_length.set` in the vertical (D77/D115), else 90. Not copied: status, urgency (normal), Team Lead, recruiters (a Recruiter is auto-assigned like on creation), dates, applications, counters, history. Draft rules of D92 win over «one audit row»: no audit row, `vacancy.created` and `vacancy.cloned {sourceVacancyId}` on the draft only (no vertical), nothing is written on the original so the private draft stays invisible. The source id is stored in `vacancy.cloned_from_vacancy_id` (nullable self-FK, ON DELETE SET NULL, migration `0026`) and in the `vacancy.cloned` payload. The draft cap is enforced under a per-author advisory lock shared with vacancy creation, so two parallel requests at cap-1 give one draft and one 409.

**Copy (proposed):** `vacancies.clone.action` «Клонувати». **Edges:** source soft-deleted → 404; numbers never reused; clone of a `CANCELLED` vacancy is allowed (ARCH-02 lists closed vacancies as cloneable).

### STORY-ARCH-03-1: Delete a vacancy with active applications (ARCH-03, D13)

As a **Head Recruiter, Admin or a Recruiter deleting his own recruiter-initiated vacancy (D13)**, I want every active application resolved before the vacancy disappears, so that no candidate is abandoned.

**Acceptance criteria**

- Given a vacancy without applications, When an allowed user confirms «Видалити», Then it is soft-deleted (`deleted_at/by`), 404 for everyone outside the Phase 5 Deleted archive, `vacancy.deleted` event (ADR-003), one audit row; the number is not reused.
- Given a vacancy whose applications are all at `NEW`, Then the dialog requires one choice for all (D152: plus «Налаштувати окремо» per application): «У кадровий резерв» or «Відхилити з причиною» (D152); «На іншу вакансію» is absent until Phase 3.
- Given «У кадровий резерв», Then each application closes with the system reason «Вакансію видалено» (D152), the candidate returns to «Резерв» if no other active application exists.
- Given «Відхилити з причиною», Then reason from the active `rejection_reason` list and the comment rule of Q-118 (D158) (mandatory for «Інше»); same transition as T23.
- Given the choice, Then in one transaction (locks in this order: candidates sorted by id, then the vacancy, then the applications): every application closes, `vacancy_stage_count` NEW decrements, `application.stage_changed` per application, the vacancy is soft-deleted; any failure leaves everything unchanged.
- Given any application of the vacancy, also one the actor cannot read, appears, changes or disappears between opening the dialog and submit, Then 409 `STALE_STATE`, nothing is written, the answer names nothing, and the dialog reloads (D164).
- Given applications the actor reads but does not own (a Recruiter), Then they are listed read-only with the note that they go to the pool.
- Given any retained application (`deleted_at IS NULL`) that reached a stage past `NEW`, including closed/completed history or a current `NEW` row with `max_stage_reached > 1`, Then deletion is blocked and closed history is unchanged (D163).
- Given that retained historical/current guard, Then no list/card delete control; Admin and Head Recruiter preview/submit return generic 409 `VACANCY_HAS_ACTIVE_APPLICATIONS` without hidden application ids/counts; Recruiter D13 admission remains 403 and unreadable parent remains 404. A terminal `REJECTED`/`WITHDRAWN` row closed at `NEW` with `max_stage_reached = 1` does not block; previously soft-deleted application rows are excluded from retained history.
- Given a Recruiter deleting his own recruiter-initiated vacancy with no application past `NEW` (D13) and applications he cannot read, Then (D152) the dialog shows only his readable applications; the others go to the pool with the Q-201 reason; no hidden count is shown.
- (negative) Team Lead, HR, Head HR → 403; Finance 404; Recruiter on a vacancy he did not initiate → 403 (read) or 404 (no read); Head Recruiter of another vertical → 404; someone else's `DRAFT` → 404 (D92); Admin at `aal1` → 401 `MFA_REQUIRED`; a decision key outside the contract → 400.

**Copy (proposed):** `vacancies.delete.title` «Видалити вакансію», `vacancies.delete.toPool` «У кадровий резерв», `vacancies.delete.reject` «Відхилити з причиною». **Edges:** `ON_HOLD`/`FILLED`/`CANCELLED` vacancies follow the same rule; cancel with active applications leaves them active (D153: banner on the vacancy card, closed one by one) and is not this story; restore stays Phase 5; no deletion reason is collected (PRD is silent; the confirmation dialog states that the action is irreversible outside the Deleted archive).

---

## Traceability

| PRD / decision                                | Stories                                                | Test evidence        |
| --------------------------------------------- | ------------------------------------------------------ | -------------------- |
| CAND-04, VIS-01/02, D20, D48, D52, PERF-02/05 | STORY-CAND-04-1, STORY-CAND-04-2                       | QA fills after build |
| CLAUDE §8, PERF-01, SHOT-01..03               | STORY-SEED-3                                           | QA fills             |
| CAND-01, D51, D35, D84                        | STORY-CAND-01-1, STORY-CAND-01-2                       | QA fills             |
| CAND-02, D49, D32                             | STORY-CAND-02-1, -02-2, -02-3                          | QA fills             |
| CAND-05, D66                                  | STORY-CAND-05-1                                        | QA fills             |
| CAND-01, D29, D57, SEC files, AUD             | STORY-CAND-01-3, STORY-CAND-01-4                       | QA fills             |
| CAND-03, ROUTE-06/08, CAND-06, D142           | STORY-CAND-03-1                                        | QA fills             |
| CAND-03, §6 state machine, D142               | STORY-CAND-03-4                                        | QA fills             |
| D138                                          | STORY-SEED-3, STORY-CAND-04-1                          | QA fills             |
| D139                                          | STORY-CAND-04-2, STORY-CAND-01-2                       | QA fills             |
| D140                                          | STORY-CAND-01-1, STORY-CAND-02-1, STORY-CAND-05-1      | QA fills             |
| D141                                          | STORY-CAND-01-3, STORY-CAND-01-4                       | QA fills             |
| D143                                          | STORY-CAND-02-2, -02-3, STORY-CAND-04-1, STORY-UI-03-1 | QA fills             |
| D144                                          | STORY-CAND-DEL-1, STORY-CAND-06-1, STORY-CAND-04-2     | QA fills             |
| D145                                          | STORY-UI-01-1                                          | QA fills             |
| VAC-04, VIS-02, D19                           | STORY-VAC-04-3                                         | QA fills             |
| D53                                           | STORY-VIS-03-1                                         | QA fills             |
| ROLE-06, D24/D43, BONUS-05                    | STORY-ROLE-06-2                                        | QA fills             |
| CAND-03, glossary «Кадровий резерв»           | STORY-CAND-03-2, -03-3                                 | QA fills             |
| BONUS-05, D8, Q-45                            | STORY-BONUS-05-1 (blocked)                             | —                    |
| §2.3 delete, D65, Q-52                        | STORY-CAND-DEL-1                                       | QA fills             |
| CAND-06, D50                                  | STORY-CAND-06-1                                        | QA fills             |
| UI-09, D58                                    | STORY-UI-09-2                                          | QA fills             |
| UI-01, D59, Q-152                             | STORY-UI-01-1                                          | QA fills             |
| UI-03, D41                                    | STORY-UI-03-1                                          | QA fills             |
| CAND-04, D151                                 | STORY-CAND-04-1 (column widths)                        | QA fills             |
| HIST-01, VAC-04, VIS-02                       | STORY-VAC-04-5                                         | QA fills             |
| VAC-05, ARCH-02                               | STORY-VAC-05-1                                         | QA fills             |
| ARCH-03, D13, Q-100, Q-200..Q-203             | STORY-ARCH-03-1                                        | QA fills             |

## Conflicts found (for the architect / owner)

1. **ERD vs D57:** no `candidate.photo_file_id`; `file_object_bucket_chk` has no photo bucket; `attachment` allows PNG/JPEG but not WebP; 2 MB photo limit absent. **Resolved: ADR-021** (`photo_file_id`, bucket `photo`).
2. **ERD:** `candidate` has no `version` column → optimistic lock for edit/merge/transfer impossible. **Resolved: ADR-021** (`candidate.version`).
3. **ERD §10:** `application` "arrives with the pipeline" (Phase 3), but V4 and C4 need it in Phase 2. **Resolved: ADR-021** (full table in C1; Phase 2 machine = T01 + `NEW → REJECTED/WITHDRAWN`).
4. **ERD + threat model P2-11 vs D66:** former-employee/referrer editable "only by HREC/HHR/Admin"; D66 = Recruiter (own) + Head Recruiter set, Admin-only clear, Head HR none. `permissions.ts` follows D66. **Resolved: ADR-021** (D66 applied to ERD, authz, threat model; referrer column in Phase 4).
5. **authz §2.2 footnote 8 vs D48:** says LinkedIn/portfolio hidden from TL by default; D48 says visible. Footnote 9 still "⚠ OWNER pending" though D50 confirmed. **Resolved: ADR-021** (footnotes rewritten).
6. **authz `candidate.transfer_vertical` HHR = `V≥P`** vs §2.3 "Head HR — from their vertical": Head HR cannot transfer a talent-pool candidate that never reached Polygraph. **Settled by D144:** keep `V≥P`; PRD CAND-06 updated; authz footnote 9 aligned (ADR-021).
7. **Wireframe candidate-card:** Recruiter «Видалити» at `NEW` and tooltip «Рекрутер може видалити кандидата лише до співбесіди…» contradict D65. Header badge «З бота» on a candidate has no PRD basis (source badge is vacancy-only, VAC-01).
8. **screens.md S-08:** dedupe "debounced check on blur" vs authz §4 / threat P2-02 "on submit only"; OPEN-S11 is already settled by D49 (exact match blocks).
9. **Dashboard wireframe / screens.md:** KPI row "Phase 4"; D59 says counts ship in Phase 2.
10. **ERD `search_text`** includes email/phone/Telegram for all roles → a TL could confirm a phone by search despite D20; search must use contact terms only with `candidate.contacts.read`. **Resolved: ADR-021** (`search_name` + `search_contacts`, contact arm under the contacts scope).
11. **STORY-SEED-2 rule** "no invented applications merely to fill a future UI block" vs CLAUDE.md §8 "~30 candidates across all stages incl. probation day 35". **Settled by D138:** stage + events only, no sub-records; STORY-SEED-2 note updated.

## Questions for the owner

**All resolved 2026-11-24 — owner accepted every recommendation («згоден зі всім»): QC-1, QC-2 → D138; QC-3, QC-4 → D139; QC-5..QC-8 → D140; QC-9, QC-10 → D141; QC-11, QC-12 → D142; QC-13, QC-14 → D143; QC-15 → D144; QC-16 → D145.** Table kept for traceability.

| ID    | Question                                                                                                                                                                                                                    | Options                                                                                                                                                                                                                          | Recommendation                                                    |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| QC-1  | Seed: Phase 3 builds interviews/polygraph/offer/probation. May the Phase 2 seed hold applications at later stages (stage + history events only, no sub-records), as CLAUDE.md §8 asks?                                      | a) yes, stage + events only; b) only `NEW` + talent pool now, later stages in Phase 3; c) full sub-records now                                                                                                                   | a) — needed to show and test HR/TL visibility now                 |
| QC-2  | «Кандидати» view in Phase 2: table only, or also a read-only kanban (drag & drop comes with the pipeline)?                                                                                                                  | a) table only, kanban in Phase 3; b) read-only kanban now                                                                                                                                                                        | a) — no rework, no inert board                                    |
| QC-3  | History of profile edits: show old → new values of personal fields (phone, email, Telegram, salary, name) on the card, or only «Змінено: Телефон» like D72?                                                                 | a) field names only, values in «Журнал дій» (Admin); b) values to readers with contact access, hidden from TL                                                                                                                    | a) — fewer PII copies, consistent with D72                        |
| QC-4  | Who sees «Зарплатні очікування» on the card? §2.3 does not say.                                                                                                                                                             | a) everyone who opens the card; b) like contacts (not TL)                                                                                                                                                                        | a) — TL needs it to decide; not a contact                         |
| QC-5  | Admin creates a candidate: who is sourcer? Admin gets no bonuses (D51).                                                                                                                                                     | a) Admin must pick a Recruiter/Head Recruiter of the vertical as sourcer; b) Admin is sourcer, tranche 1 never accrues                                                                                                           | a) — keeps bonus attribution correct                              |
| QC-6  | (a) Source channel list: fixed «LinkedIn, Djinni, Telegram, Рекомендація, Інше» or Admin-managed? Tags: free text? (b) Referrer / self-referral flag: Phase 2 form or Phase 4 bonuses?                                      | (a) fixed 5 + free tags (≤ 20 tags, ≤ 30 chars) / Admin list; (b) Phase 2 / Phase 4                                                                                                                                              | (a) fixed 5 + free tags; (b) Phase 4                              |
| QC-7  | Consent to data processing: required to save? Date source?                                                                                                                                                                  | a) optional; date = Kyiv date when ticked, may be set earlier, not future; b) required                                                                                                                                           | a) — PIPE-05 already sends emails only with consent               |
| QC-8  | Phone without country code: default country? Daily limit of "hidden duplicate" answers per user (security default 20)?                                                                                                      | a) Ukraine (+380), 20/day; b) number must start with +, 20/day                                                                                                                                                                   | a)                                                                |
| QC-9  | Removing files: CV versions, attachments, photo — who may remove, or never?                                                                                                                                                 | a) CV versions never (only purge); attachments soft-removed by uploader/Head Recruiter/Admin; photo replace/remove by editors; b) nothing removable                                                                              | a)                                                                |
| QC-10 | Candidate photo in lists and drawers: each needs its own signed URL.                                                                                                                                                        | a) photo only on the card, initials in lists; b) one batch of short-lived URLs per list page                                                                                                                                     | a) — simpler, no extra calls, safer                               |
| QC-11 | Phase 2 has no pipeline. How is a mistaken application closed before Phase 3?                                                                                                                                               | a) not possible until Phase 3 (state machine); b) build only `NEW → REJECTED` / `WITHDRAWN` via the state machine now                                                                                                            | b) — otherwise mistakes block ROUTE-06 and vacancy delete         |
| QC-12 | «Додати до вакансії»: (1) when Head Recruiter/Admin adds, who is the application owner? (2) allowed vacancy statuses? (3) show «неактивний» next to a deactivated sourcer/owner on candidate screens (D79 is vacancy-only)? | (1) a) actor (Admin: picks a recruiter) / b) candidate owner/sourcer; (2) a) `OPEN` only / b) `OPEN` + `ON_HOLD`; (3) a) yes / b) no                                                                                             | (1) b) candidate's sourcer if active, else picker; (2) a); (3) a) |
| QC-13 | Partial duplicate: what counts (same name + one of: phone digits suffix, email local part, similar LinkedIn slug)? Merge across verticals allowed?                                                                          | a) name similarity ≥ 0.6 trigram + any partial key; transfer before merge; b) only same full name                                                                                                                                | a)                                                                |
| QC-14 | Candidate text search minimum (vacancies use 3, D81); phone search by digits?                                                                                                                                               | a) 3 characters; phone ≥ 5 digits; b) 2 characters                                                                                                                                                                               | a)                                                                |
| QC-15 | Delete and transfer in Phase 2? Head HR transfer scope (only candidates that reached Polygraph per authz)? After transfer, who in the old vertical sees the closed applications (ERD §8 #1)?                                | (1) a) both in Phase 2 / b) Phase 5 with archive; (2) a) keep `V≥P` / b) all candidates of his vertical; (3) a) old-vertical roles see only those closed applications in vacancy lists, not the card / b) see the card read-only | (1) a); (2) a); (3) a)                                            |
| QC-16 | KPI row host and form in Phase 2: «Головна» is not built (D84 landings). Deltas («+12 за тиждень») are in the mockup, not in the PRD.                                                                                       | a) new «Головна» with KPI row only, landing unchanged, no deltas; b) wait for full dashboard v1; c) KPI on «Вакансії» page                                                                                                       | a)                                                                |

## Ready for design

- C1 (after ADR adds photo/version columns and confirms Phase 2 `application`; seed per D138), C2 (D140, D158), C3 (D141), C4 incl. STORY-CAND-03-4 (D142), C5, C7 (D144), C8, C9 (D145, D155), C10 (D143).
- C6 possible duplicates and merge (STORY-CAND-02-2, -02-3; D143).

## Blocked by questions

- STORY-BONUS-05-1 180-day takeover — deferred to Phase 4 (Q-45, D158).
- Nothing else is blocked: Q-200..Q-208 and the listed defaults were decided on 2026-12-06 (D152–D158).
- Architect/database/UX conflicts in «Conflicts found» items 1–5, 7–10 (not owner questions).
