# Phase 2 — Backlog readiness audit (2026-12-06)

> Scope: remaining Phase 2 work = C1 card UI and list, C2–C10, V4 (VAC-04-3, VAC-05-1, ARCH-03-1). Sources: PRD (grep), decision log D1–D151, `phase-2-candidates.md`, `phase-2.md` (V4 table, VAC-01-2), ADR-021, ADR-017, `authz-matrix.md`. Stories expanded in place in `phase-2-candidates.md`. New questions Q-200..Q-208 are in `docs/OPEN_QUESTIONS.md`. D151 (candidate list column widths) is recorded in the PRD.
> State values: **ready** (decided behaviour, build now; a default of an open Q is named) · **needs GWT** · **blocked by Q-x** · **needs owner decision**. «Needs GWT» items below were expanded by this audit and are now ready.

## 1. Story readiness

| #   | Story                                  | Inc | State                                     | Depends on                    | Smallest first slice (≤ 400 lines)                                                               |
| --- | -------------------------------------- | --- | ----------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | CAND-04-1 list UI                      | C1  | ready (D151 added)                        | recovery checkpoint `84d3f53` | Measured virtualized list with the 6 D151 columns, no route exposure                             |
| 2   | CAND-04-2 card UI                      | C1  | ready                                     | row 1, history endpoint       | Header + info strip + read-only stepper + identical 404 page; tabs and history in the next slice |
| 3   | CAND-01-1 create                       | C2  | ready                                     | C1                            | Zod schema + normalizers (email, E.164, Telegram, LinkedIn) + service + `POST`, no UI            |
| 4   | CAND-02-1 exact duplicate              | C2  | ready (S-08: submit only)                 | row 3                         | Unique-index race + HIDDEN/VISIBLE response + 20/day limit                                       |
| 5   | CAND-01-2 edit                         | C2  | ready (Q-122 default)                     | row 3                         | `PATCH` with `expectedVersion`, no-op, immutable keys                                            |
| 6   | CAND-05-1 former employee              | C2  | ready (Q-47 default)                      | row 5                         | Set flag (Recruiter own, Head Recruiter); Admin `aal2` clear in a second slice                   |
| 7   | CAND-01-3 CV and attachments           | C3  | ready (Q-90, Q-124 defaults)              | C2, security review           | Upload intent + `complete` + signed read for PDF CV, no UI                                       |
| 8   | CAND-01-4 photo                        | C3  | ready                                     | row 7                         | `complete` re-encode (EXIF, 1024 px) + bind to candidate                                         |
| 9   | CAND-03-1 add to vacancy               | C4  | ready (D148)                              | C2                            | `application.create` service + `POST`, T01, `vacancy_stage_count` migration + backfill, no UI    |
| 10  | CAND-03-4 close at `NEW`               | C4  | ready (Q-56, Q-69, Q-118 defaults)        | row 9                         | T23/T24 rows in `server/domain/pipeline/` + endpoints                                            |
| 11  | VAC-04-3 vacancy candidates and counts | V4  | ready (edges added)                       | row 9                         | Scoped counts + list endpoint on the vacancy card, no funnel UI                                  |
| 12  | VAC-04-5 application events in history | V4  | was needs GWT → expanded (proposed ID)    | row 9                         | Union feed query with application scope predicate                                                |
| 13  | VIS-03-1 D53 read access               | V4  | needs owner decision Q-208                | row 9                         | `vacancyReadWhere` arm for owned applications (owner-only until answered)                        |
| 14  | ROLE-06-2 open work on deactivation    | C4  | ready                                     | row 9                         | Open-work query for applications + reassign endpoint with reason                                 |
| 15  | CAND-03-2 pool                         | C5  | was needs GWT → expanded                  | rows 9, 10                    | Integration tests of pool semantics (filter already in C1), ≤ 150 lines                          |
| 16  | CAND-03-3 propose from pool            | C5  | was needs GWT → expanded                  | row 9                         | Picker query (20/page, cursor) + action on the vacancy card                                      |
| 17  | CAND-02-2 possible duplicate           | C6  | was needs GWT → expanded                  | row 4                         | Partial-match query (trigram 0.6 + key) + panel                                                  |
| 18  | CAND-02-3 merge                        | C6  | needs owner decision Q-207 (GWT expanded) | rows 9, 17                    | Merge service transaction, no UI                                                                 |
| 19  | BONUS-05-1 180-day takeover            | C6  | blocked by Q-45                           | Phase 4 bonuses               | None; recommend deferring to Phase 4                                                             |
| 20  | CAND-DEL-1 delete                      | C7  | ready (Q-52 default: close first → 409)   | row 9                         | Service + endpoint, no UI                                                                        |
| 21  | CAND-06-1 transfer                     | C7  | ready                                     | row 9                         | Service + `candidate_vertical_transfer` + events, no UI                                          |
| 22  | UI-09-2 share                          | C8  | ready (edges added)                       | row 2                         | Button + clipboard + toast (~80 lines)                                                           |
| 23  | UI-01-1 KPI row                        | C9  | needs owner decision Q-206 (Q-152)        | rows 9, 10                    | Count queries per role, no page                                                                  |
| 24  | UI-03-1 Ctrl+K                         | C10 | was needs GWT → expanded                  | C1 `POST /candidates/search`  | Candidate block in the palette (`mode: PALETTE`)                                                 |
| 25  | VAC-05-1 clone                         | V4  | needs owner decision Q-204, Q-205         | V2 create form                | Clone service + `POST`, copy per Q-204                                                           |
| 26  | ARCH-03-1 delete with applications     | V4  | needs owner decision Q-100, Q-200..Q-203  | rows 9, 10, 15                | Resolution service transaction (lock vacancy → close applications → soft-delete), no UI          |

**Counts (after this audit):** ready 20 · needs owner decision 5 (rows 13, 18, 23, 25, 26) · blocked 1 (row 19). **Before the audit:** ready 15 · needs GWT 5 (rows 12, 15, 16, 17, 24) · needs owner decision 5 · blocked 1.
**Expanded in place** (`phase-2-candidates.md`): CAND-04-1 (D151), CAND-01-1 (after-save), VAC-04-3, VAC-04-5 (new), CAND-03-2, CAND-03-3, CAND-02-2, CAND-02-3, CAND-DEL-1, CAND-06-1, UI-09-2, UI-01-1, UI-03-1; new V4 section with VAC-05-1 and ARCH-03-1.

## 2. Gaps and contradictions

| #   | Gap / contradiction                                                                                                                                                                                                           | Cited                                             | Resolution                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| G1  | ARCH-03 offers pool / another vacancy / reject, but the Phase 2 machine has only T01, T23 and T24 at `NEW`; seeded later-stage applications cannot be resolved; «another vacancy» has no transition                           | PRD ARCH-03, D138, D142, ADR-021 §Pipeline        | Q-200 (scope), 409 for applications past `NEW`                                                                           |
| G2  | «Move to pool» has no closing reason: PRD §6.4 has 8 codes, none fits; `REJECTED` needs a code                                                                                                                                | PRD §6.4, ADR-021 decision 3                      | Q-201                                                                                                                    |
| G3  | VIS-02 hides other recruiters' applications, yet ARCH-03 and D13 let a Recruiter delete a vacancy that may hold them; VAC-04-3 forbids revealing unscoped counts                                                              | PRD VAC-04, ARCH-03, D13; STORY-VAC-04-3          | Q-202                                                                                                                    |
| G4  | Cancel with active applications was deferred to «Phase 4 / ARCH-03», but applications exist from Phase 2; PRD ARCH-02 says closed vacancies keep their pipeline                                                               | ADR-017 §Open points, PRD ARCH-02, STORY-VAC-02-1 | Q-203                                                                                                                    |
| G5  | Clone has no field list, status or position rule; «same fields» only. Reward not copied is an ERD default (Q-112), moot while D114 keeps bonus off the vacancy                                                                | PRD VAC-05, authz-matrix, ERD DG-19, D114         | Q-204                                                                                                                    |
| G6  | Rejected-good suggestions depend on Q-127 codes that appear only in Phase 3; Phase 2 has only `NEW` rejections                                                                                                                | Q-127, D142, `phase-2-candidates.md` V4 table     | Q-205                                                                                                                    |
| G7  | D53 and `vacancy-scope.ts` say «owning recruiter»; STORY-VIS-03-1 says «owner or sourcer»                                                                                                                                     | D53, ADR-021 decision 13                          | Q-208; build owner-only until answered                                                                                   |
| G8  | KPI: Q-152 counts «кандидатури» (applications) but the click-through list counts people; Q-152 still names «Прийнято» (renamed «Вийшли на роботу», D64); no Phase 2 transition into `PROBATION`; no period control in D145    | Q-152, D64, D138, D145                            | Q-206                                                                                                                    |
| G9  | Merge: owner, CV-version order, reason and profile-field precedence are unspecified; applications move to A (ROUTE-06 index)                                                                                                  | PRD CAND-02, STORY-CAND-02-3, D143                | Q-207                                                                                                                    |
| G10 | V4 deliverable «full vacancy history with application events» has no story; application events must follow VIS-02, which the vacancy history story did not state                                                              | `phase-2.md` V4, ADR-021 §Events, HIST-01         | STORY-VAC-04-5 added (proposed ID)                                                                                       |
| G11 | C5 lists the «Лише резерв» filter, but STORY-CAND-04-1 and ADR-021 ship it in C1; pool candidates cannot be blocked by ROUTE-06 (pool = no active application), so «excluding those blocked by ROUTE-06» is only a race guard | `phase-2-candidates.md` delivery table, ADR-021   | Delivery table and STORY-CAND-03-3 corrected                                                                             |
| G12 | C2 after-save offers «Додати до вакансії» before C4 exists (inert control)                                                                                                                                                    | STORY-CAND-01-1, `phase-2.md` shared rules        | AC added: C2 shows only «Залишити в резерві»                                                                             |
| G13 | Dedupe timing: S-08 «blur» vs authz §4 / P2-02 «submit only»; partial-warning flow (panel, «save anyway») and phone-suffix length are not defined                                                                             | conflict 8, D143, STORY-CAND-02-2                 | Submit only; UX names the panel copy; architect sets suffix (default last 7 digits). Not owner questions                 |
| G14 | Vacancy delete: PRD names no reason field, no dialog copy; candidate delete requires a reason                                                                                                                                 | ARCH-03, D65                                      | Default: no reason, irreversibility text in the dialog (STORY-ARCH-03-1 edge); UX confirms                               |
| G15 | Stale text: candidates doc header said no candidate table exists; ADR-021 cites D138–D147 only; `phase-2.md` V4 row and STORY-VIS-03-1 still say «Q-100» only / «owner or sourcer»                                            | ADR-021, `phase-2.md`                             | Header fixed here. `phase-2.md` is outside this task's files: orchestrator updates the V4 row and VIS-03-1 after answers |
| G16 | D151 (6 columns, 64rem) was not in the PRD or story                                                                                                                                                                           | CAND-04                                           | D151 recorded; AC added to STORY-CAND-04-1                                                                               |

## 3. Build order after C1 list and card

| Step | Slice                                               | Reason                                                                                    |
| ---- | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1    | C8 share (row 22)                                   | ≤ 100 lines on the finished card; closes STORY-UI-09-1                                    |
| 2    | C2a create + exact duplicate (rows 3, 4)            | First real writes; every other story needs real candidates                                |
| 3    | C2b edit + former-employee flag (rows 5, 6)         | Same service and version column; small                                                    |
| 4    | C4a add to vacancy + close at `NEW` (rows 9, 10)    | Creates `application` rows; unblocks all of V4 and the pool                               |
| 5    | C4b VAC-04-3, VAC-04-5, ROLE-06-2 (rows 11, 12, 14) | Visible-only funnel and history are the V4 payload; ROLE-06-2 is an open-work safety rule |
| 6    | C5 pool (rows 15, 16)                               | Needs applications; ARCH-03 «to pool» reuses it                                           |
| 7    | C10 search (row 24) — second lane from step 3       | Needs only the C1 search endpoint; independent files                                      |
| 8    | C3 files (rows 7, 8) — second lane from step 3      | Heavy security review; independent of applications; TL needs the CV                       |
| 9    | C9 KPI row (row 23)                                 | Counts need applications; waits for Q-206                                                 |
| 10   | VAC-05-1 clone (row 25)                             | Core clone has no candidate dependency but waits for Q-204, Q-205                         |
| 11   | ARCH-03-1 delete (row 26)                           | Needs C4, C5 and answers Q-100, Q-200..Q-203; riskiest V4 write, last                     |
| 12   | C7 delete + transfer (rows 20, 21)                  | Need applications to test the guards; low urgency, no downstream                          |
| 13   | C6 duplicates + merge (rows 17, 18)                 | Merge touches applications and files; waits for Q-207                                     |
| 14   | VIS-03-1 (row 13)                                   | Placed after step 5 if Q-208 is answered earlier; one scope arm                           |
| —    | BONUS-05-1 (row 19)                                 | Blocked by Q-45; defer to Phase 4                                                         |

Two lanes only (max two workers): lane A = steps 2–6, 9–13; lane B = steps 7, 8 once step 3 is done. Authz, files, PII and money slices (steps 2, 4, 8, 11, 13) need `security-engineer`; lists and counts (steps 5, 9) need `performance-engineer`.

## 4. Owner questions (new, one line each)

Full text with options is in `docs/OPEN_QUESTIONS.md` (Q-200..Q-208).

| #     | Питання                                                                        | Варіанти                                                                                   | Рекомендація                     |
| ----- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | -------------------------------- |
| Q-200 | Які дії доступні при видаленні вакансії із заявками у фазі 2?                  | а) «У резерв» і «Відхилити»; б) усі три дії; в) заборонити до фази 3                       | а) — «На іншу вакансію» у фазі 3 |
| Q-201 | Яку причину закриття отримує заявка, яку перевели «У резерв»?                  | а) нова службова причина «Вакансію видалено»; б) «Інше» з автокоментарем                   | а)                               |
| Q-202 | Що робить рекрутер, коли на його вакансії є чужі заявки, яких він не бачить?   | а) чужі заявки «Новий» йдуть у резерв автоматично; б) видаляє лише вакансію без заявок     | а) — D13 і VIS-02 лишаються      |
| Q-203 | Що стається із заявками при скасуванні вакансії?                               | а) лишаються активними; б) те саме рішення, що при видаленні; в) скасування заборонене     | а) — як у PRD ARCH-02            |
| Q-204 | Який статус і які поля має копія вакансії?                                     | а) чернетка автора без тімліда, рекрутерів, дат, бонусу; б) те саме і тімлід               | а)                               |
| Q-205 | Чи відкласти підказки «відхилені, але хороші» до фази 3?                       | а) так; б) показати зараз з відмов «Новий»                                                 | а) — зараз немає реальних даних  |
| Q-206 | Що рахують плитки «Головної» і який період у «Вийшли на роботу»?               | а) унікальні люди, місяць Києва, без переходу; б) за Q-152; в) сховати плитку              | а)                               |
| Q-207 | Хто лишається відповідальним при злитті, як нумеруємо CV, чи потрібна причина? | а) картка A, нумерація за датою, причина обовʼязкова; б) виконавець обирає відповідального | а)                               |
| Q-208 | Чи відкриває вакансію сорсер без власної заявки (D53)?                         | а) лише власник заявки; б) власник або сорсер                                              | а) — як D53 і код                |

### Existing open questions the build relies on (confirm defaults)

| #   | ID                  | Питання                                       | Рекомендація (вже в `OPEN_QUESTIONS.md`)               |
| --- | ------------------- | --------------------------------------------- | ------------------------------------------------------ |
| 1   | Q-122               | Хто редагує профіль кандидата                 | Адмін, керівник рекрутингу вертикалі, рекрутер — свого |
| 2   | Q-47                | Дата звільнення колишнього працівника         | Дата обовʼязкова при позначці                          |
| 3   | Q-51 / Q-124        | Валюти; типи вкладень                         | UAH, USD, EUR; PDF, DOC/DOCX, PNG, JPG до 10 МБ        |
| 4   | Q-90                | Переглядач PDF                                | Вбудований браузерний                                  |
| 5   | Q-52                | Видалення кандидата із заявками               | Спершу закрити заявки (409)                            |
| 6   | Q-56 / Q-69 / Q-118 | Самовідвід, причини, коментар до відмови      | Як у рекомендаціях; коментар обовʼязковий для «Інше»   |
| 7   | Q-100               | Видалення вакансії: одне рішення чи по кожній | б) одне для всіх + «Налаштувати окремо»                |
| 8   | Q-152               | Плитки KPI                                    | Див. Q-206                                             |
| 9   | Q-45                | Перехоплення кандидата після 180 днів         | Відкласти до фази 4; у фазі 2 не будувати              |
| 10  | Q-127               | Які відмови пропонувати при клонуванні        | Не потрібно у фазі 2, якщо Q-205 = а)                  |
