# PROGRESS

## 2027-01-01 — Local statistics a1 foundation [STAT-09, VIS-02/03, D319–D325]

- **Unaccepted local slice**, no commit/push/PR. Worktree `D:/orca/recruiting-app/p42-codex-a1`, branch `codex/p42-statistics-a1`; `origin/main` `48e8c4d4` plus pushed CSV `9be2e113` are merged without committing. Both competing checkpoint texts are preserved. a2, summaries and UI are untouched.
- Added `server/domain/statistics/period.ts`, `server/authz/statistics-scope.ts`, `lib/schemas/statistics.ts`, `server/repositories/statistics.ts`, `server/services/statistics.ts`, `app/api/v1/statistics/options/route.ts`. Kyiv date arithmetic, half-open timestamp bounds, deterministic end-of-day owner credit, grant-local OWN/VERTICAL unions, scoped filter validation, one-statement options and 120/min/user limits. Removed obsolete `statistics.hr.read` from permissions/roles and corresponding matrices/tests; bonus-part scope remains separate.
- Migration `0054_statistics_foundation.sql`, schema, journal and snapshot add ADR-033 N0–N9. N1 covering columns are handwritten SQL because installed Drizzle has no INCLUDE API; actual `pg_indexes` inspection passed on a fresh disposable database. N0–N9 validation/pruning against their real queries is still required before statistics integration merge.
- Perf fixtures: `server/db/seed/perf-statistics.ts` and `perf.ts`; 50,000 candidates, 65,000 applications, 206,705 events; 3,741 sent offers, 3,414 accepted offers, 1,318 passed probations, 9,013 reviewed polygraphs, 5,904 reassignments and 16,142 credited TL decisions. Offer file metadata is purged fixture metadata; no storage upload. Both full perf databases were dropped in `finally`.
- Admin options repository query: 30 warm samples, P95 **79.159 ms**, EXPLAIN execution **82.513 ms**. Initial P95 184.502 ms; optimization first unions distinct current/former owner ids, then joins users once instead of per application. Full plans/counts: `.cache/p42-a1/perf.json`, initial `.cache/p42-a1/perf-initial.json`; runner `.cache/a1-perf.ts`, logs `.cache/a1-perf*.log`. Quarter/year endpoints and HTTP latency are not measured in a1.

| Validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Actual result                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `node node_modules/next/dist/bin/next typegen`; `node node_modules/typescript/bin/tsc --noEmit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Passed; `.cache/a1-typecheck.log`                                                                          |
| `node node_modules/eslint/bin/eslint.js lib/schemas/statistics.ts server/domain/statistics/period.ts server/authz/statistics-scope.ts server/repositories/statistics.ts server/services/statistics.ts server/db/seed/perf-statistics.ts server/db/seed/perf.ts server/authz/permissions.ts server/authz/roles.ts server/db/schema.ts app/api/v1/statistics/options/route.ts tests/unit/statistics/period.test.ts tests/unit/statistics/scope.test.ts tests/integration/statistics-foundation.test.ts tests/integration/statistics-rate-limit.test.ts tests/unit/authz/rules.test.ts tests/unit/authz/matrix-table.ts tests/unit/authz/vacancy-author.test.ts tests/unit/shell/nav.test.ts --max-warnings=0` | Passed; `.cache/a1-eslint.log`                                                                             |
| `node node_modules/vitest/vitest.mjs run tests/unit/statistics/period.test.ts tests/unit/statistics/scope.test.ts tests/unit/authz/rules.test.ts tests/unit/authz/matrix.test.ts tests/unit/authz/vacancy-author.test.ts tests/unit/shell/nav.test.ts --project unit`                                                                                                                                                                                                                                                                                                                                                                                                                                       | 6 files, 1,627 passed; final architecture expansion: focused scope 10 passed (`.cache/a1-scope-final.log`) |
| `node scripts/check-migrations.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Passed; fresh migrations and N1 INCLUDE also passed in integration                                         |
| `node node_modules/vitest/vitest.mjs run tests/integration/statistics-foundation.test.ts --project integration`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Last full run: 21 passed / 1 failed; fixture failure below                                                 |
| `node node_modules/vitest/vitest.mjs run tests/integration/statistics-foundation.test.ts tests/integration/statistics-rate-limit.test.ts --project integration --testNamePattern '^(?!.*drops deleted records).*'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 22 passed / 1 explicitly skipped; unaffected checks only, not full integration acceptance                  |
| `node node_modules/tsx/dist/cli.mjs --conditions=react-server scripts/openapi.ts`; `node node_modules/tsx/dist/cli.mjs scripts/postman.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Passed, 176 routes; generated OpenAPI and Postman include `/statistics/options`                            |

**Capped fixture failure:** `tests/integration/statistics-foundation.test.ts`, test `drops deleted records, restores them, keeps purged records and surviving merged ids`. Initial full run: `update app.candidate set full_name = NULL, purged_at = …, purged_by = …, deleted_at = …, deleted_by = …, delete_reason = … where id = …` through `app_rw` failed `42501 permission denied for table candidate`. Repair attempt 1: an exact Python replacement assertion failed before saving the fixture edit; a rerun still reached the same candidate statement and failed. Repair attempt 2: moved that candidate fixture mutation to `database.admin`; it passed and exposed the next protected fixture statement, `update app.application set deleted_at = …, deleted_by = …, delete_reason = … where id = …` through `app_rw`, now failing `42501 permission denied for table application`. No third automatic repair or rerun of that test. Product read checks before that final assertion pass. Coordinator must assess the cap and fix/verify the fixture before acceptance.

**Self-check:** layering, permission-first reads, positive/negative/mixed scopes, deterministic date/credit helpers, no candidate PII in options, rate-limit separation, generated contract, architecture allowlists and no added narrative code comments checked. Mutations/forms/chunks/cache invalidation/shared-screen E2E/screenshots/client build are n/a: a1 adds no UI or page imports. Independent critical review/security/QA remain pending; no acceptance or merge is claimed. N0–N9 pruning and later query budgets stay open. The two former-owner SQL qualification issues and the options performance issue each passed their first code repair; unit SQL-render assertion passed its first test repair. `pnpm exec` attempted dependency verification against the shared junction and refused an install; direct installed Node CLIs avoided dependency/global-setting changes. API generation needed `--conditions=react-server` after the tsx CLI.

**Final static/resource check:** `node node_modules/prettier/bin/prettier.cjs --check (Get-Content .cache/a1-prettier-files.txt)` passed for 28 files; `git diff --check` and `git diff --cached --check` passed. No unresolved merge paths. Owned disposable DBs and container `recruiting-p42-a1-20270101` were removed; shared lock released. Existing Supabase containers were left untouched, Docker backend left running. Edit lease is released after this checkpoint; the working tree remains intentionally uncommitted and frozen.

**Baseline:** assigned senior-fullstack role, complex/critical scope; clean new worktree at `48e8c4d4` before the uncommitted CSV merge; zero nested agents. Node 24.18.0, Vitest 5.0.5; active model/effort, token/cost totals and aggregate tool-call count not independently exposed. Work began at lease acquisition 15:29 UTC; elapsed approximately 22 minutes. Outcome remains NEEDS_REVIEW with the fixture blocker above.

## Коротко: стан проєкту

Оновлено 29.12.2026. Зведення відрізняє частини в `main` від роботи у відкритих PR і локальних гілках. Нижче йде детальний журнал англійською.

| Фаза | Що входить                                                                                        | Стан               | Скріншоти                                   |
| ---- | ------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------- |
| 0    | Вимоги, архітектура, дизайн-основа                                                                | готово, 31.10.2026 | —                                           |
| 1    | Вхід, ролі, вертикалі, налаштування, журнал дій                                                   | готово             | [фаза 1](../screenshots/phase-1/index.html) |
| 2    | Вакансії, кандидати, резюме, пошук, дублікати                                                     | готово             | [фаза 2](../screenshots/phase-2/index.html) |
| 3    | Етапи найму: розподіл між тімлідами, співбесіда, поліграф, офер, випробувальний термін, коментарі | готово, 29.12.2026 | [фаза 3](../screenshots/phase-3/index.html) |
| 4    | Бонуси рекрутерів, потім статистика                                                               | в роботі           | [фаза 4](../screenshots/phase-4/index.html) |
| 5    | Архів і сповіщення                                                                                | не почато          |                                             |
| 6    | Telegram: спершу питання власнику                                                                 | не почато          |                                             |
| —    | Повний редизайн, після фази 6                                                                     | заплановано        |                                             |
| 7    | Фінальні перевірки, відео для ролей, запуск                                                       | не почато          |                                             |

**Фаза 4, бонуси**

| Частина                                                        | Стан                             |
| -------------------------------------------------------------- | -------------------------------- |
| Сума і схема для посади, сторінка «Бонуси»                     | готово                           |
| Сума закріплюється за кандидатом у день додавання до вакансії  | готово                           |
| Головна тімліда без плиток з показниками                       | готово                           |
| Власна сума вакансії                                           | написано, перевірка не завершена |
| Запити Head Recruiter на зміну суми                            | написано, перевірка не завершена |
| Нарахування 30/70 і 100%                                       | написано, чекає на рев’ю         |
| Щоденне нарахування і кнопка «Додати бонуси чинним кандидатам» | почато                           |
| Список бонусів, виплата, файл для Excel                        | почато                           |
| Статистика: «Огляд», «Рекрутери», «Тімліди», «Бонуси»          | план погоджено, після бонусів    |

**Preserved CSV branch progress (historical):**

| Частина                                                        | Стан                            |
| -------------------------------------------------------------- | ------------------------------- |
| Сума і схема для посади, сторінка «Бонуси»                     | готово                          |
| Сума закріплюється за кандидатом у день додавання до вакансії  | готово                          |
| Головна тімліда без плиток з показниками                       | готово                          |
| Власна сума вакансії                                           | PR 185 ready, CI триває         |
| Запити Head Recruiter на зміну суми                            | PR 185 ready, CI триває         |
| Нарахування 30/70 і 100%                                       | PR 186 draft, CI триває         |
| Щоденне нарахування і кнопка «Додати бонуси чинним кандидатам» | локально перевірено, без PR     |
| Список бонусів, виплата, файл для Excel                        | API списку в роботі; решта далі |
| Статистика: «Огляд», «Рекрутери», «Тімліди», «Бонуси»          | після бонусів                   |

**Де що шукати**

| Питання                               | Документ                            |
| ------------------------------------- | ----------------------------------- |
| Що має робити програма                | [PRD](PRD.md)                       |
| Рішення власника (D1, D2 …) і питання | [OPEN_QUESTIONS](OPEN_QUESTIONS.md) |
| Сценарії для кожної частини           | [stories](stories/)                 |
| Технічні рішення                      | [adr](adr/)                         |
| Хто що бачить і може робити           | [authz-matrix](authz-matrix.md)     |
| Поточні завдання команди              | [CLAUDE_HANDOFF](CLAUDE_HANDOFF.md) |

## 2026-12-29 — Phase 4.1 resumable checkpoint [BONUS-04, BONUS-11, BONUS-15..17, BONUS-21]

- Pending work, not merged: PR 185 ready (`2f403852`, vacancy amounts/requests, captures 496–502, 178 focused integration tests). Draft CI 52543277580 passed with draft skips; ready CI 52550314581 still running. At recheck static, unit/integration, desktop/mobile/admin E2E and dev-ui passed; performance, API/screens and request E2E remained pending.
- PR 186 is draft, stacked on 185: parts/guards (`4aea7ace`) and static fixes (`5dc0eb75`, `5b0ff23f`), 211 focused integration tests and independent review. CI 52552477669 static/secrets passed; unit/integration pending. Draft skips leave ready/full gates outstanding.
- Job/launch f: `9be41462`, local+remote branch `codex/p41-bonus-job-finish` at `edbee2d5` in `D:/orca/recruiting-app/p41-claude-d2`. Local validation passed: 16 DB, 27 UI unit, 22 browser tests, axe and captures 504; generated OpenAPI/Postman; one-time launch safety verified. No PR because the two slots are occupied. Capture 503 stays reserved for g2.
- g1 scoped parts/API work continues in `D:/orca/recruiting-app/p41-codex-g1`. Order: finish 185 gates → reconcile/finish 186 → submit f when a slot and prerequisites are ready; then g1 → g2/h1 → h2 → CSV i → bonus acceptance → statistics. Reconcile generated files and migration journal on integration; use the shared heavy-validation lock.
- Current branch, dependencies, risks and preserved launch requirements: [CLAUDE_HANDOFF](CLAUDE_HANDOFF.md). This checkpoint changes only documents; it does not launch the job, merge PRs or establish hosted acceptance for f.

## 2026-12-29 — Phase 4.1 bonuses, first parts [BONUS-01, BONUS-16..18, BONUS-20, D301-D318]

- Rules and events (PR 181). «Налаштування» → «Бонуси»: a USD amount and a scheme (30/70 or 100%) for each position, set by Admin. The amount is fixed on an application on the day the candidate is added to a vacancy. Migrations `0051`, `0052`. Design: ADR-032; stories: [phase-4-1](stories/phase-4-1.md).
- Team Lead home has no KPI row (D311). Head Recruiter sees «Бонуси» in the settings menu, read only for now.
- QA (isolated local stack): build and `perf:size` passed, `/settings/bonuses` 164.72 kB of 180. axe passed on the page, the dialog and its errors. Newman: 1840 requests, 10271 assertions, 0 failed.
- Fixed after CI: on a phone the «Бонус збережено» toast covered the buttons of the next bonus dialog for about 4 s. A success toast is now hidden while that dialog or the cancellation dialog is open.
- Seen once, then passed alone: `candidates-board.spec.ts:1181`, the cancellation dialog did not appear.
- Not built yet: own amount on a vacancy card, requests from the Head Recruiter, bonus parts, daily job and launch button, payout, CSV, statistics.
- Demo: `admin@demo` → «Налаштування» → «Бонуси» → choose a position → amount and scheme → save. `vasyl.tl@demo` → «Головна» without KPI tiles.

## 2026-12-29 — Phase 3 built; report to the owner [PIPE, ROUTE, POLY, OFFER, PROB, VAC-05]

- Parts 3.1 to 3.7 are on `main` (last PR 177). Phase 4 started on 2026-12-29.
- Deployment of the last parts: count `OPEN` vacancies with all places taken (expected 0), then migrations `0049` and `0050` outside working hours.
- 3.7 demo, force move: `admin@demo` → a candidate before «Офер» → «Дії з кандидатурою» → «Примусово перемістити» → stage and reason → «Перемістити»; «Історія» shows the move and the reason.
- 3.7 demo, suggestions: `head.recruiter.gambling@demo` rejects a candidate with «Невідповідність зарплатних очікувань», clones that vacancy and opens the clone: block «Відхилені, але хороші».

## 2026-12-29 — Admin force move (3.7) [PIPE-02, PIPE-03, D297, D299, D300]

- Admin moves an application forward from the candidate card («Дії з кандидатурою» → «Примусово перемістити»), with a required reason. Both histories show the move; only the candidate history shows the reason. No migration for the move itself. Rules: ADR-031.
- A move to «Офер» needs a confirmed polygraph with a PDF. An open interview or polygraph session is cancelled and the card gives the ready message.
- QA fix: at «Поліграф» the card said «Співбесіду пройдено» also when no interview took place. It now shows the stage name.
- QA (isolated local stack): build and `perf:size` passed, no limit changed. Initial JS (kB gzip): candidate card 180.36 of 185, vacancy card 176.38 of 180.
- New E2E `candidate-force-move.spec.ts`: 11 of 11 on `e2e-request-desktop` and on `-mobile`. Newman, Applications folder (13 force move cases): 312 requests, 1801 assertions, 0 failed.
- Existing specs (desktop / phone): card 15 / 15, pipeline, late stages and close 35 / 35, board 29 (2 skipped) / 25 (6 skipped), polygraph card, message and schedule 9 / 9, offer and interview dialogs 13 / 13.
- Captures 480-491 (`screenshots/phase-3/index.html`), desktop and phone, light and dark. Older captures are unchanged.
- Not run here: full suites, unit and integration beyond the card unit folder (CI).
- Known limits: axe reports `aria-hidden-focus` while a desktop card menu is open, with or without this item (live regions in the card); `candidates-board.spec.ts` leaves an inactive offer template, so `candidate-offer.spec.ts` fails if it runs after it on the same database (CI order is safe).

## 2026-12-28 — Clone suggestions (3.7) [VAC-05, D154, D192, D296]

- Card of a clone shows «Відхилені, але хороші»; `GET /api/v1/vacancies/{id}/clone-suggestions`; adding uses `POST /applications`. No migration.
- QA (2026-12-28, isolated stack): build and `perf:size` passed, no limit changed. Initial JS (kB gzip): card 176.37 of 180, vacancies 176.50, new 183.82 and edit 183.90 of 185.
- New E2E `vacancy-clone-suggestions.spec.ts`: 4 of 4 on `e2e-request-desktop` and `-mobile`. Clone 7 of 7 on each. Card, pool and add-to-vacancy specs: desktop 78 passed, 1 skipped; mobile 72 passed, 7 skipped. Newman, Vacancies folder: 442 requests, 0 failed.
- Captures 470–479 (`screenshots/phase-3/index.html`). Skeleton equals a row with a title: 114 px desktop, 170 px at 390 px; more rows extend the block (90–142 px desktop, 146–220 px phone).
- After QA: larger tap area of the source number, list refresh after changes elsewhere, focus return after the owner choice (unit tests; browser specs in CI).
- Not run here: full suites (CI).
- Known limit: the Head Recruiter query reads `candidate` by a sequential scan (hash join), about 16 ms at the perf seed.

## 2026-12-28 — Closed applications are guarded in the database [PIPE-07, PROB-05]

- Migration `0050_application_closed_stage_guard`: a closed application accepts only the undo of a rejection (back to the stage it was closed from) or of a probation result (back to «Випробування»). New `application.stage_changed` events accept only pairs of the transition table; old events stay readable.
- Known limits: the 7-day window, permissions and close reasons are checked in the services, not in the database; `closed_at`, `closed_by` and `closed_reason_code` of a closed row stay writable.
- Deploy: `CREATE TRIGGER` blocks writes to `application` for a moment; run it outside working hours or with a short `lock_timeout`.

## 2026-12-28 — Closing: probation (3.6) [PROB-01..07, SHOT-01..03, D282-D295]

| Part      | In the product                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------ |
| First day | «Перший робочий день відбувся» and «Не вийшов на роботу», also by board move «Офер» → «Випробування»               |
| Running   | Day and days left on the card, board, list and vacancy rows; overdue text on the stage bar                         |
| Result    | «Підтвердити проходження», «Завершити достроково», «Завершити з винятком», «Не пройдено» with a reason             |
| Change    | Admin: earlier start date and undo, comment required; lower limit without an offer is the creation day (D295)      |
| Around    | «Мої задачі» (first day, ending, overdue, «Відкрити знову?», «Перевірте кандидатуру»), history, vacancy fill guard |

Demo. Run `db:seed`, `db:seed:auth`, `db:seed:vacancies`, `db:seed:candidates`, `db:seed:offer`; log in through the dev login. Dates count from the first run of the seed: «Ярослав Кушнір» ends about a week after it, «Мирослава Савчук» ended five days before it. Do the rows in this order.

| #   | Login                      | Clicks                                                                                                          |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | `hr@demo`                  | «Головна» → «Мої задачі»: «Вероніка Гайдук» → «Перший робочий день відбувся», confirm the date                  |
| 2   | `vasyl.tl@demo`            | On the phone: «Головна» → «Мої задачі»: «Випробування закінчується» (Кушнір), «Завершіть випробування» (Савчук) |
| 3   | `recruiter2.gambling@demo` | «Кандидати» → «Канбан»: the days left on the card of «Ярослав Кушнір»                                           |
| 4   | `vasyl.tl@demo`            | «Мирослава Савчук» → «Підтвердити проходження»                                                                  |
| 5   | `head.hr@demo`             | «Ярослав Кушнір» → «Не пройдено», pick a reason                                                                 |
| 6   | `admin@demo`               | «Ярослав Кушнір» → «Скасувати завершення», enter a comment; «Історія» shows both records                        |

Deployment:

- Before the migration, count `OPEN` vacancies with all places taken (expected 0).
- Apply migration `0049`.

Checked on an isolated local stack: probation Newman cases (115 requests, 590 assertions), probation E2E and captures 449-469 on desktop and phone, card spec. Integration suites and bundle budgets are left to GitHub CI.

Known limits and gaps:

- E2E does not cover: «Завершити з винятком» submit, late confirmation submit, a shorter length, vacancy fill and reopen, Team Lead takeover, history rows.
- The board lets the user drag to «Випробування» when the vacancy is on hold or cancelled, then shows the general refusal text.
- The demo people start on the day they accepted the offer, so «Виправити дату початку» is not offered to them.

## 2026-12-28 — Wave 3 CI contract follow-up [PROB-01, PROB-06]

- Offer acceptance on the confirmed first day now expects the HR and Head HR task `PROBATION_FIRST_DAY` instead of an empty task list.
- Checked: 117 offer-outcome and probation-task integration cases, 38 task unit cases, TypeScript, focused ESLint and formatting.
- The Head HR task query is within the unchanged 40 ms budget: the vertical is compared on the joined candidate row (PR 173).

## 2026-12-28 — Probation (3.6), wave 3: screens, tasks, history [PROB-01..07, D282-D293]

- Built: card block «Випробування», dialogs for the first day, «Не вийшов на роботу», «Пройдено», «Не пройдено», board move «Офер» → «Випробування», progress on the board and in the list, probation tasks, records in both histories, vacancy fill and reopen guard, API for the date correction and the undo.
- Closed later: tasks «Відкрити знову?» and «Перевірте кандидатуру» (S12); Newman, E2E and captures (S16).

## 2026-12-28 — Probation (3.6), wave 2: server actions [PROB-01..05, D282-D293]

- Built: confirm the first day, «Не вийшов на роботу», «Пройдено», «Не пройдено» (API), `GET probation`, progress in the card, list, board and vacancy rows from the probation record, Team Lead takeover of people on probation, audit labels.
- Offer «Прийнято»: the start date is not before today and not before the letter date.
- Undo of a rejection at «Офер» gives the current Team Lead of the vacancy. If the vacancy has none, only Admin or Head HR can close the probation until one is set.
- Closed later: buttons (S8 to S10); Newman and E2E (S16).

## 2026-12-28 — Probation (3.6), wave 1: base without screens [PROB-01..09, D282-D289]

- Built: table `probation` with a guard against a later end date (migration 0049), backfill, three reasons for «Не пройдено» and «Не вийшов на роботу», day and permission rules, typed events, three Admin-only codes. Design: ADR-030.
- Nothing is visible to users yet: routes and screens come with waves 2 to 6 (ADR-030 §12).
- Closed later: undo refuses a vacancy without an active Team Lead (S15b).
- Deploy: migration 0049; before it, count `OPEN` vacancies with all places taken (expected 0).

## 2026-12-28 — Date and author on the stage bar [HIST-02, D281]

- Every passed, current and closed stage on the card shows the date of its last entry; the author and time show on hover, focus or tap. Rules: ADR-003.
- Below 1024 px the bar shows three stages around the current one, as before; the other dates are in «Історія».
- Captures of late-stage test fixtures show no date after «У тімліда»: the fixtures set the stage without a stage event.

## 2026-12-28 — Closing: offer (3.5) [OFFER-01..05, PIPE-06, VIS-01]

| Part   | In the product                                                                          |
| ------ | --------------------------------------------------------------------------------------- |
| Draft  | Terms on the card, warning outside the vacancy range, probation length (Admin, Head HR) |
| Letter | PDF from the template, preview, download, «Надіслано вручну», no email (D209)           |
| Answer | «Прийнято» with the start date, «Відхилено» with a reason, expiry after 5 days          |
| Change | «Нова версія» over a sent or accepted offer, cancellation message, all versions kept    |
| Around | Board chips, «Мої задачі», history, restricted view, template screen (Admin)            |

Demo. Run `db:seed`, `db:seed:auth`, `db:seed:vacancies`, `db:seed:candidates`, `db:seed:offer`; log in through the dev login; open «Кандидати». Dates count from the first run of the seed: the sent offer expires 5 days later.

| #   | Login                      | Clicks                                                                                                                                                                |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `hr@demo`                  | «Ярина Олійник» → «Створити офер»; enter an amount above 3 000 USD to see the warning; save                                                                           |
| 2   | `head.hr@demo`             | «Богдан Савченко» → «Сформувати лист»; «Вікторія Мельничук» → «Завантажити PDF» → «Надіслано вручну»                                                                  |
| 3   | `hr@demo`                  | «Назар Романюк» → «Прийнято», confirm the start date                                                                                                                  |
| 4   | `recruiter1.gambling@demo` | «Катерина Литвин» → «Кандидатура»: pick the «Офер» one: accepted terms, no PDF; «Головна» → «Мої задачі» → «Показати ще»: «Офер прийнято: перевірте іншу кандидатуру» |
| 5   | `head.hr@demo`             | «Роман Поліщук» (declined) and «Ангеліна Бойко» (expired) → «Нова версія»; «Максим Кравець»: version 1 replaced, version 2 draft                                      |
| 6   | `admin@demo`               | `/settings/offer-template`: edit, preview                                                                                                                             |

Deployment:

- Apply migration `0048_offer.sql`.
- Run `cron:schedule` again (new job `offer-expire`, every 5 minutes).
- Run `storage:ensure` (private bucket `offer`).
- Form one letter on a Vercel preview and open the PDF: the fonts and the PDF library must be in the function bundle.

Known limits and gaps:

- The cancellation message of an offer is lost on a page reload.
- The polygraph message on the card can still be lost when the server response is lost.
- The expired state is not covered over HTTP (Newman).
- Card captures that show the stage bar were retaken with the dates (plus 448, the author bubble). Older captures without the stage bar can still be stale (sidebar «Календар», polygraph chips, comments block).

## 2026-12-28 — Part 3.5 «Офер» started [OFFER-01..05]

- Owner decisions D263 – D275 (PRD §14); ADR-029 accepted; stories, ERD, state machine and authz matrix aligned.
- Wave 1 in work on branches `tolkyu/p35-*`: E0 (write shell), A0 (schema), D0 (domain), K0 (events, authz), P0 (PDF renderer).
- Owner approved the UI texts and audit labels (D276).
- B8b and the audit labels of part 3.5 are built: task «Офер прийнято: перевірте іншу кандидатуру», audit group «Офер».
- Letter inputs are complete (D277): short letter text, signature title «Керівник HR», no company name, no logo. A2 puts the text into the product.

## 2026-12-28 — Closing: comments (3.1b), routing (3.3), polygraph (3.4)

| Part                                               | In the product                                                                                                                                                                                            | Demo (local seed, log in through the dev login)                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1b comments and private notes [CAND-04, CAND-07] | Comments per application with «@» mentions, edit and delete, history row, task «Вас згадали», private notes of the reader                                                                                 | `recruiter1.gambling@demo`: «Кандидати» → «Андрій Мельник» → «Коментарі»: type «@», pick a colleague, «Додати»; then «+ Нотатка». Log in as `head.recruiter.gambling@demo` and open the same card: the comment is visible, the note is not                                                                                                                    |
| 3.3 routing [ROUTE-01, ROUTE-03, ROUTE-11]         | «Подати на посаду», hand-over to the next Team Lead after a decline (job `handover-finalize`), offer on the card for a direct submission, «Повернути в роботу», routing group and priority on the vacancy | 1. `vasyl.tl@demo`: open «Євген Ґудзь» → «Відхилити», pick a reason. 2. After 10 s log in as `recruiter2.gambling@demo`, open the card: «Запропонувати наступному тімліду» → the vacancy of «Тарас Лисенко» → «Передати». 3. `recruiter1.gambling@demo`: «Катерина Бойко» → «Подати на посаду» → «Медіабаєр — Facebook»; «Юрій Гнатюк» → «Повернути в роботу» |
| 3.4 polygraph [POLY-01..05]                        | Places (Admin), assign, schedule, no-show, ready message, PDF result, return, review, retake, reject, board, calendar, «Мої задачі», cancellation text, handover on deactivation                          | Run `pnpm db:seed:polygraph` after the other seeds (states in the table of the Q1 entry below). `hr@demo`: «Кирило Ткаченко» → «Взяти собі» → «Призначити поліграф»; «Мілана Гнатенко» → «Внести результат» (PDF up to 15 MB). `head.hr@demo`: «Уляна Семенюк» → «Відкрити висновок» → «Підтвердити»                                                          |

Closed in this slice:

- Newman success paths: submit to position, submit to the Team Lead, finalize hand-over, routing options, route next, reactivate, vacancy priority override; polygraph assign, schedule, no-show, result with a real PDF upload, return, review, retake, reject. The flows create their own throwaway position, vacancies and candidates.
- A case may now borrow a request of another folder and wait before it (`waitMs`). `vacancies-newest-page` skips `Тест API` vacancies.
- Plan test of the routing group and of the Team Lead rejection history on the PERF-01 seed: `tests/integration/routing-group-plans.test.ts`.
- Polygraph captures 418-427 (`tests/e2e/candidate-polygraph-captures.spec.ts`); the capture table of `docs/ux/phase-3-4-polygraph.md` has the real numbers.

Gaps:

- Newman needs a fresh seed. A second run on the same data fails in older folders (Candidates, Comments, Notes, Polygraph refusal cases): their keys and seed rows are fixed. The new flows pass on a second run.
- Newman cannot cover `confirm` of a polygraph result: the run covers «Не підтверджено», retake and reject.
- The native date field shows the browser locale format in the captures.
- Hosted deployment and real devices are not verified.

## 2026-12-28 — Candidate card: no old actions after a write [PIPE-02, D196]

- After any application write, including `STALE_STATE`, the pipeline panel buttons stay in place but are dimmed and do nothing until a server read of the card succeeds. A local cache patch during that read does not unblock them; fresh data hydrated from the server does. The dim starts after 300 ms; the block is immediate. A failed read shows the existing retry block under the panel.
- Validation: unit suite (465 files, 10655 tests, after merging the D113 branch), `tsc --noEmit`, ESLint, Prettier.
- QA (2026-12-28, stack `hris-recruiting-u1`): build and `perf:size` passed, no limit changed. Initial JS (kB gzip): card 179.42, edit 183.70, new 183.68 of 185; candidate edit 178.75, candidate new 178.00, vacancies 177.36, board 176.98 of 180.
- QA E2E: card, positions, vacancy form and draft close 188 passed, 3 skipped (desktop), 186 passed, 5 skipped (mobile); settings (places, open work) 14 (desktop) and 9 passed, 1 skipped (mobile); pipeline, close, late stages, interview, polygraph, history, board, comments, notes, delete, merge, transfer, files, live updates, vacancy status and delete 162 (desktop) and 158 (mobile) passed. The pipeline walk hit the known 429; the whole pipeline spec then passed 17/17 on both.
- QA in the browser with a held card read: submit, reject, withdraw, stale state, polygraph take, schedule and result ignore mouse, touch, Enter, Space, ArrowDown, the more menu and the phone sticky bar, and send no request. Reads of 0 and 120 ms never dim; a 700 ms read dims after about 300 ms. Retry block passed at 320 and 390 px. A dialog with a failed write stays usable. A board write followed by the card gives live buttons.
- Added E2E: `candidates-pipeline.spec.ts` holds the card read.
- Gap: the blocked buttons are not announced as disabled to screen readers (the wrapper has `aria-busy` only). Header card actions are not blocked.
- Fixed after QA: when the fresh card removes the focused button, focus moves to the stage status (unit test).
- Fixed after QA (older code): the live-update session is refreshed at most one hour later, so a client clock far behind no longer calls `/auth/realtime` in a loop (unit test).

## 2026-12-28 — Refused characters in reasons and comments; position toggle focus [D113]

- Every reason and comment dialog with a multiline schema now shows «Текст містить недопустимі символи. Приберіть їх.» on the field, keeps the text, focuses the field and sends nothing; the server field error (400, `custom`) lands on the same field. Cancel and draft cancel keep their own approved text.
- Shared: `useReasonChars`, `refusedTexts`, `ConfirmDialog` reason. Polygraph dialogs, polygraph place and vacancy request already had the check.
- `focusByKey` no longer accepts a disabled element as focused (possible cause of the mobile flake in `positions.spec.ts:187`; the CI failure itself has no trace to confirm it).
- QA (2026-12-28): at 320 and 390 px a zero-width space gave a field error, focus, kept text and no write request, and the corrected text was sent: submit (both fields), comment add and edit, private note, withdraw, decline, propose time, pass, not pass, undo, move back, candidate delete, transfer, merge, former-employee flag removal, vacancy cancel, vacancy delete, draft cancel, reassign. The vacancy delete comment field stays while it has text after a change to a reason without a comment.
- QA: `positions.spec.ts` on mobile 85/85 (five repeats).
- Added E2E: `candidates-close.spec.ts` checks four refused characters on the withdraw comment.

## 2026-12-28 — Polygraph Q1: local demo seed [POLY-01, POLY-02, POLY-05]

- New opt-in step `pnpm db:seed:polygraph`, after `db:seed`, `db:seed:auth`, `db:seed:vacancies` and `db:seed:candidates`. `db:seed`, `pnpm setup` and CI do not run it, so no existing count, spec or screenshot changes.
- It adds the vacancy «Медіабаєр — Facebook (демо поліграфа)» (Team Lead `vasyl.tl@demo`), «Демо-місце 1» and «Демо-місце 2», and 12 candidates. Every polygraph change goes through the application services with a fixed clock.
- All times are fixed. The future session is 15.06.2027, so that it is still ahead on the real clock of local dev.
- Without a reachable local Storage the step finishes, warns, and leaves six candidates at «Очікує висновку»; a later run completes them. A run never changes an application that someone changed after the seed.
- Validation: unit 10372/10372 (456 files); integration 4334/4334 (175 files, 2 shards) before the review fixes, which ran their targeted tests; ESLint on changed files, Prettier and `tsc --noEmit` passed. No build or browser run.
- QA (2026-12-28, stack `hris-recruiting-u1`, real Storage): the first run gave no storage warning and added 1 vacancy, 2 places, 12 candidates and applications, 13 attempts, 7 results with 7 files; the second run changed nothing. The run also recounts the stage counters of all vacancies.
- QA: each card shows the state from the table for `hr@demo` and `head.hr@demo`; 7 PDFs open with the seeded bytes. `recruiter1.gambling@demo` and `vasyl.tl@demo` see no outcome before the Head HR decision and no file (file link 404); demo places show in the scheduling dialog and in the Admin list. The seed rows and files were removed after the check.
- Gap: no committed E2E or screenshots for the seed.

| Candidate         | State                                         | Open as                                           |
| ----------------- | --------------------------------------------- | ------------------------------------------------- |
| Кирило Ткаченко   | Unassigned                                    | `head.hr@demo` (assign), `hr@demo` («Взяти собі») |
| Соломія Бабенко   | Assigned, no time                             | `head.hr@demo` (the assignee)                     |
| Тимофій Ярошенко  | Scheduled, 15.06.2027 11:00                   | `hr@demo`                                         |
| Мілана Гнатенко   | Session passed, no result                     | `hr@demo`                                         |
| Остап Вдовиченко  | No-show                                       | `head.hr@demo` (the assignee)                     |
| Уляна Семенюк     | Waiting for review, PDF                       | `head.hr@demo`                                    |
| Арсен Пономаренко | Returned for correction, two revisions, PDFs  | `hr@demo`                                         |
| Злата Кириленко   | Confirmed fail, PDF                           | `head.hr@demo`                                    |
| Даниїл Шевченко   | Not confirmed, PDF                            | `head.hr@demo`                                    |
| Єва Тимошенко     | Attempt 1 failed, attempt 2 assigned          | `head.hr@demo`                                    |
| Марко Лук’яненко  | Passed, stage «Офер», PDF                     | `hr@demo` or `head.hr@demo`                       |
| Поліна Мартиненко | Cancelled: withdrawn with a scheduled session | `recruiter1.gambling@demo` or `hr@demo`           |

## 2026-12-28 Bundle room, step 1 [PERF-04]

- Candidate photo uses a native `img` with the same attributes; `next/image` (about 5 kB) left the card. ESLint rule is off for that one file.
- On-click code moved to lazy chunks: edit send and reload (`lib/vacancy-edit-run.ts`), create send (`lib/vacancy-form-submit.ts`), board action read and dialogs (`board-action-dialog.tsx`), live-update feed (`lib/realtime-feed.ts`, retry after 30 s if the chunk fails).
- Vacancy numeric limits moved to `lib/vacancy-limits.ts`, so the form pages do not carry the option lists.
- Local initial JS (kB gzip): card 178.91, edit 183.69, new 183.67, candidate edit 178.77, candidate new 178.01, vacancies 177.30, board 177.01. No limit changed.
- Gap: edit and new have about 1.1 kB of room in CI, not the 3 kB target.

## 2026-12-27 — U3 cancellation text on the board [POLY-02, D244]

- Board: after reject, withdraw or move back (menu and drag) of a future session, the actor gets «Повідомте кандидата» in a dialog, with «Скопіювати» and «Відкрити Telegram». This closes the U1 board gap. All new logic except the small queue hook is in a lazy chunk; no server change. Interviews on the board are unchanged.
- The read starts when the dialog opens and never blocks the write. Nothing shows on a failed read, another time, a started session or no permission. The time comes from the detail read before the write, so a lagging board card does not hide the text. Lost board access or changed grants remove it. If the controller chunk itself fails, the text is not shown (same as a failed read).
- Validation: unit projects, ESLint, Prettier and `tsc --noEmit`.
- QA (2026-12-28, stack `hris-recruiting-u1`): production build; board 179.22 kB of 180, candidate card 184.94 kB of 185 (the integration base without this slice: 178.42 and 184.94).
- QA E2E (board, board interview, close, polygraph, history): 53 passed, 2 skipped on desktop; 49 passed, 6 skipped on mobile; board unit, candidates and polygraph units 111 files, 2521 tests.
- QA in the browser: reject, withdraw, Head HR move back, focus on the «Поліграф» column, copy, mobile sheet, 320 and 390 px, dark, no notice without a future session, lost board access. HR has no move back (STORY-PIPE-06-1); the Head HR board has no «Співбесіда» column, so drag back is checked as Admin.
- QA fix: when the read ended after the write, the success toast covered the text on a phone. The toast is now hidden while the notice is open; E2E added.
- QA: captures 417 (desktop and phone, light and dark) are in `screenshots/phase-3` and `screenshots/latest`; the galleries are regenerated.
- Open (Low): a read that reaches the server after the write returns no time, so no notice shows. The read starts when the dialog opens and does not block the write.
- Open: `/vacancies/[vacancyId]/edit` is 185.2 kB of 185 on the integration base and on this branch; `perf:size` fails there. This slice does not change that route.

## 2026-12-27 — U2 polygraph result and review [POLY-03, POLY-04, POLY-05, D183, D245, D254]

- Card: HR enters the result (PDF, outcome, comment) with upload progress, cancel and retry, and corrects a returned one with or without a new file. Head HR and Admin confirm, refuse, return, order a retake and reject with «Поліграф не пройдено» in the existing close dialog. Earlier attempts and PDFs are listed for the roles the server projection allows.
- Every control follows the server actions; ordinary readers get no outcome before the decision, no comment and no file row. The signed URL is requested on click and opens in a new tab.
- The CV upload and the polygraph upload share `lib/signed-upload.ts`. No server change.
- Validation: units of candidates, i18n, polygraph and authz (122 files, 4636 tests), ESLint, Prettier, `tsc --noEmit`. E2E `candidate-polygraph-result.spec.ts` and the build ran in QA, see below.
- Review fixes: a stale upload refreshes the card; a failed or wrong replacement blocks save; a saved file shows date and author (`recordedByName`, restricted readers only; OpenAPI, Postman, ADR-028); a dialog closes when the read no longer grants its action; comment labels and the rejection toast follow D261.
- Review validation: polygraph integration on a disposable PostgreSQL 17 (10 files, 391 tests); two cancellation assertions in `polygraph-routes.test.ts` of the earlier slice were repaired.
- QA (production build, stack `hris-recruiting-u1`): build and all route limits passed; candidate card 184.57 kB of 185, board 178.10 kB of 180.
- QA E2E: polygraph specs 17/17 mobile and 15 desktop plus the two new tests; card, close, pipeline, late-stage and board set 95 passed and 2 skipped on desktop, 92 passed and 5 skipped on mobile; polygraph settings 16/16; result, close and no-show rerun after the fix 36/36 (both viewports).
- QA real storage: progress, cancel, offline and retry, renamed non-PDF, file over 15 MB, signed URL returns the same PDF, role reads and file URLs, confirm on on-hold and filled vacancy, return, replaced file, rejection, 320 and 390 px. Newman `Polygraph` folder: 78 requests, 436 assertions, 0 failed. OpenAPI and Postman regenerate without drift.
- QA fix: after a rejection because of the polygraph the focus went to the candidate name; it now goes to the block status (design §0). Unit and E2E tests added.
- Captures 413 (result dialog), 414 (confirm dialog), 415 (earlier attempt) on desktop and phone, light and dark; 407 desktop refreshed (new «Внести результат» button).
- Gap: design §11 also lists captures of the uploading, uploaded, returned and retake states, and uses 414 and 415 for the home queue and calendar; renumber before those slices.
- Gap: the label of the reserved rejection reason comes from `messages/uk.json`, not from the reason directory.

## 2026-12-27 — Polygraph T1: HR screen and «Мої задачі» [UI-01, D88, D91, D208, D252, D256]

- HR and Head HR land on «Головна»; six polygraph task types; queue block with `GET /api/v1/polygraph/queue` (30 rows, keyset cursor). Vertical HR and Head HR grants only. No migration.
- Perf seed, best of 3: tasks HR 3.7 ms, Head HR 12.6 ms; queue HR 6.9 ms, Head HR 5.5 ms; no sequential scan of `application` or `polygraph`.
- QA (2026-12-28): E2E `home-tasks`, `profile`, `dashboard-kpi`, `shell-navigation`, `shell` 98 passed, 2 skipped (desktop and mobile); `home-tasks-link` 5 passed, 1 skipped; `settings-verticals` 8 passed (desktop project only).
- QA: production build and all route limits passed; `/home` 159.12 kB of 180. Newman: folder «Tasks» and the queue requests of «Polygraph», 10 requests, 52 assertions passed; the write requests of «Polygraph» run in CI only.
- QA in the browser: landing, take and schedule with refresh after return, live update in a second session, three empty texts, 37-row queue, 320 and 390 px passed.
- QA fix: the lazy queue chunk moved the KPI cards on a phone after client navigation (CLS 0.17 with a long queue, 0 after the static import). Test fix: the landing test waited for a control that HR «Головна» does not always have.
- QA: captures 416 are in `screenshots/phase-3` and `screenshots/latest`; the galleries are regenerated. Older home and profile captures do not show «Календар» in the navigation; this slice did not change them.
- Open (UX): a queue row of an assigned attempt without time reads «Не призначено · {HR}», as UX §7 and the card state say.
- Review fixes: an impossible cursor date is 400; an HR with nothing assigned reads «Немає поліграфів, призначених вам» (D262); landing of a two-role user stays «Головна» (D262).
- Decided by the coordinator: Admin has no queue (UX §7); tasks without a session sort by entry to the stage.

## 2026-12-27 — Polygraph C1 calendar and .ics [UI-04, D249, D253, D242, D258]

- `GET /calendar` adds polygraph sessions in the same statement (`UNION ALL`); the server scope is the interview scope. New `GET /polygraphs/{polygraphId}/ics`. No migration: `polygraph_scheduled_idx` serves the range.
- Review round: participants are the HR and the active Head HR of the vertical (D260); the list statement limits a narrow union before it reads the columns; the session file is `polygraph.ics`.
- Checked: unit tests, calendar and calendar-plan integration tests on PostgreSQL 17, tsc, eslint, prettier.
- QA: production build passed; `/calendar` 164.69 kB of 180 (first load 144 kB).
- QA: `calendar.spec` 26 passed, 6 skipped by viewport; `calendar-screens` and `shell-navigation` 32 passed; `candidates-interview-dialogs` 16 passed (desktop and mobile). Newman folder Calendar: 11 requests, 63 assertions, 0 failed.
- QA: browser checks passed for D260 participants, the recruiter filter, neutral muted states, a Crypto-only HR (no rows, `.ics` 404) and the file name `polygraph.ics`.
- QA fixes: the server skeleton toolbar takes the real toolbar height; the phone week and day grids end above the bottom bar; at 320 px the view switch stays in the header row; the hour column no longer scrolls away on a phone week (older defect). Skeleton and content positions match at 1440, 1024, 768, 390, 360 and 320 px.
- QA: captures 409 (32) and 313 (132) regenerated and looked at.
- Gaps: at 1440x900 the page still scrolls 38 px (bottom padding, same as before); at 320x700, in the 360x780 day view and at 1024x768 with a wrapped toolbar the grid minimum or offset goes below the fold; at 1280 px and wider the skeleton grid has no side-panel column.
- A browser tab loaded before this change rejects a period that holds a session until it is reloaded.

## 2026-12-27 — U1 polygraph cancellation text [POLY-02, D244]

- Card: after reject, withdraw or move back of a future session, the actor gets «Повідомте кандидата» (approved §7 text). State is in memory only. A move back that removes access shows it in a dialog that outlives the card; closing it opens the candidate list.
- Planning read: new `cancellation.scheduledAt` under the `message` rule, also on a cancelled vacancy. OpenAPI and ADR-028 updated.
- Review fixes: the closed application stays selected; the route refresh is held only during the write and the open dialog; the text uses the card session time with the planning read as the permission; a failed dialog chunk falls back to inline text.
- Validation: card, polygraph, pipeline and board units (78 files, 2069 tests), ESLint, Prettier and `tsc --noEmit` passed.
- QA after the U3 merge: candidate card 184.27 kB of 185, board 178.02 kB of 180; integration `polygraph-routes` and `polygraph-return` 57/57 on PostgreSQL 17; card and polygraph units 1635/1635; polygraph E2E 11/11 desktop and 11/11 mobile; the pipeline-panel set (with the polygraph specs) 65/66 on each, the one failure being the recruiter screening walk (below).
- QA fixes: the stage toast covered the text on a phone, so it is not shown when the dialog takes over; «Не знайдено» showed between closing the dialog and the list, so the dialog now stays until the route changes. Tests: rejection at «Поліграф» is done by HR and the owner recruiter records a withdrawal; the recruiter capture 412 uses a real write.
- QA browser checks, both viewports: focus stays in the dialog after access loss; focus returns after the no-show dialog from the button and the menu; the sticky bar does not cover the no-show button; the invitation disappears at the start time. Captures 407, 408, 412 are new and 406 is refreshed.
- Flaky (not from this slice): `candidates-pipeline.spec.ts` screening walk gets 429 (`candidate:write:user`, 30 per minute) when neighbouring specs seed as the same recruiter; it passes alone.

## 2026-12-27 — U1 no-show and ready message [POLY-02, T12b, D244, D255, D258]

- Card: «Кандидат не зʼявився» in the block and in «Дії з кандидатурою» (lazy dialog, comment 1–2000, counted like the server); ready invitation or new-time message from the planning read; take, schedule and no-show share one write hook.
- Validation: targeted card and i18n units, ESLint and `tsc --noEmit` passed. E2E `candidate-polygraph-noshow-message.spec.ts` (series 407, 408) ran later, see the entry above.
- Gap: the cancellation text «Повідомте кандидата» after reject, withdraw or move back (STORY-POLY-02-4) is a separate slice.

## 2026-12-27 — Polygraph U3: board and close texts [POLY-05, HIST-02, PIPE-06, D242, D258]

- Board cards in «Поліграф» show the neutral state or the Kyiv date and time; no chip after the decision; no result.
- Drag and «Перемістити в…» from «Поліграф» to «Офер» give the approved reason, derived from `POLYGRAPH_CONFIRM` in the state machine.
- Reject, withdraw and move-back dialogs on board and card say «Незавершений поліграф буде скасовано.» while an unfinished attempt exists. The candidate panel needs no change.
- History rows for all nine polygraph events were already present from B5; U3 adds E2E coverage only.
- Targeted unit tests (1352), ESLint, Prettier and `tsc --noEmit` passed.
- QA: production build and all route limits passed; board 177922 B of 180000, candidate card 183071 B of 185000.
- QA: 11 affected specs passed on desktop (91 passed, 2 skipped, 1 one-off failure in the recruiter screening walk; `candidates-pipeline.spec.ts` then passed 16/16 alone) and on mobile (89 passed, 5 skipped).
- QA fixes in tests only: history event times stay before the fixed clock; the second result row and a Recruiter chip during correction («Очікує висновку») are asserted on real data; the card move-back tests seed an attempt and assert the new line; capture 410 chips scrolls the column into view.
- Captures 410, 411 and the refreshed 314 move-back-polygraph dialogs are in `screenshots/phase-3` and `screenshots/latest`; the galleries are regenerated.

## 2026-12-27 — U1 scheduling UI slice [POLY-02, D244, D255, D258]

- Baseline `2ccc9b31` merges tested assignment `995a34bf` and planning read through `0190c19e`, preserving both progress entries.
- Server `SCHEDULE` grants expose «Призначити поліграф» / «Змінити час» in stage actions and the primary block/mobile CTA. A lazy dialog captures version, preloads saved fields, uses one Kyiv date/time input, optional active places and editable city/address; directions require both fields to match.
- Retry keys survive server failure; duplicate submissions, application switching and retired authority cannot complete a stale interaction. Success focuses the block status, cancel returns to the menu; no success toast. Both projection keys refresh through the candidate cache prefix.
- Saved inactive location IDs remain attached. A newly unavailable location produces a field error and preserves fields; manual recovery requires explicitly clearing or replacing it. No write/API changes. The owner approved this rule on 2026-12-27 (D259). Story §POLY-02-1 and ADR-028 §16 agree.
- Validation: 27 focused scheduling/assignment/panel units, full ESLint, Next.js type generation and TypeScript passed. Ready message and no-show controls remain later U1 slices.
- QA found one defect: the saved switched-off place showed an empty field with «Недоступно», because `Combobox` ignores `selectedOption` with a local list. The dialog now adds that place to the list.
- QA validation: 29 polygraph card units; schedule, assign and card E2E 6/6 desktop and 6/6 mobile; pipeline and late-stage E2E 24/24 on each; build and size pass (candidate card 183.13 kB of 185). PNGs: 406 new, 403 and 405 changed (HR now has the schedule button).

## 2026-12-27 — U1 HR assignment slice [POLY-01, D246, D255]

- Head HR and Admin open a lazy HR assignment/reassignment dialog from the candidate stage menu when the current projection grants `ASSIGN`. The scoped assignees API supplies the radio list; the current HR is checked.
- Confirmation captures the application version, uses a stable retry key and the ordinary assignment API without `handover`. Authority loss and duplicate submissions are blocked. Empty, loading, retry and error states use Ukrainian copy; the shared responsive dialog provides keyboard and mobile controls.
- Focused dialog and existing panel tests, scoped lint and generated Next.js TypeScript checks passed. Independent review, affected-screen E2E, captures and route-size measurement remain with the orchestrator before acceptance.
- Isolated production-build QA passed: 11 session setups, four polygraph-card/assignment scenarios on desktop and the same four on mobile. Real Head HR assignment and reassignment preserve the current attempt, select the existing HR on reopen, block unchanged confirmation and omit `handover`; pending-review projection hides ordinary reassignment. Existing HR self-assignment and protected Recruiter projection remain green.
- New captures 405 contain eight assignment/reassignment dialog PNGs (desktop/mobile, light/dark), with Ukrainian gallery entries in `screenshots/phase-3/index.html` and `screenshots/latest/index.html`. Axe passed; visual inspection found no clipping. The disabled unchanged selection has no explanatory reason (nonblocking review note).
- Production build, scoped ESLint, `tsc --noEmit`, configured route-size checks and `git diff --check` passed. Candidate card: 183.08 kB gzip / 185 kB. The disposable local U1 stack was stopped with backup and the owned integration lock released. Full shared-screen suites and coverage reports were not rerun for this tests-only QA slice.

## 2026-12-27 — Polygraph U1 candidate card, first slice [POLY-01, POLY-02, D244, D246, D255, D258]

- Lazy candidate-card panel reads the selected application's B5 projection: state, Kyiv date/time, HR, city, address and permitted directions. Authorized final decisions use the projected result label; protected comments, revisions and files remain for U2.
- HR can use «Взяти собі» only when B5 supplies `TAKE`. The existing assignment API validates the actor, scope, version and replay key. No optimistic write or success toast; completion focuses the block status and refreshes application caches.
- Read access and mutation lifetime follow the candidate-card authority; selected applications have separate read keys. The D255 stage-menu label was already correct.
- Eleven panel and 90 related pipeline/interview tests passed, together with TypeScript, lint and production build. Candidate-card initial JavaScript is 183.04 kB gzip (185 kB cap).
- Four isolated Playwright tests passed (HR and Recruiter, desktop and mobile), including real self-assignment and accessibility checks. Captures 403–404 provide 12 screenshots across light and dark themes. UX, code and security review found no blockers.
- Remaining U1 slices: assign/reassign HR, schedule/reschedule, no-show and ready message. U2 retains result/files/review/attempt history.

## 2026-12-27 — U1 scheduling read preparation [POLY-02, D244, D248, D250, D258]

- Added explicit `includePlanning=true` on the polygraph GET: schedule prefill follows server `SCHEDULE` eligibility; the ready-message descriptor follows the row-scoped `polygraph.message` permission, future scheduled time and vacancy rules. Default GET and application card projections keep the B5 contract.
- Internal location/reschedule metadata stays out of attempt/stepper DTOs; directions retain D258 filtering. Candidate version, schedule writes, inactive-place behavior and cancellation messages are unchanged.
- Validation: 193 focused units, 57 integration tests (`polygraph-return`, `polygraph-routes`) on owned disposable PostgreSQL 17, focused lint, route type generation and TypeScript passed; OpenAPI/Postman regenerated. Integration covers legacy/opt-in responses, role/vertical isolation, exact start, no-show, stage, vacancy and catalog edits. Independent QA/security review remains a coordinator gate.

## 2026-12-26 — Polygraph B5 card and history [POLY-05, HIST-02, D258]

- The board read model is in PR #149. The candidate stepper shares its neutral state and scheduled time.
- `GET /applications/{id}/polygraph` and application detail use the application visibility scope. Only scoped HR, Head HR and Admin receive protected attempt summaries, revisions, comments and file references. Ordinary viewers see the result after the review decision.
- Candidate history filters return and correction events before pagination for ordinary viewers. Timeline rows carry safe facts only. Vacancy and user history keep their existing scope.
- The card and history read model passed 352 focused PostgreSQL integration tests and source/security review. OpenAPI and Newman cases cover the new route. PR #150 is open with all 15 GitHub checks green.
- U1–U3 cover the candidate controls, board chips and new screen captures.

## 2026-12-26 — Polygraph B5 board read model [POLY-05, HIST-02, D258]

- Board reads the latest numbered attempt only for picked cards in the polygraph column and emits its neutral state and scheduled time. In-scope HR, Head HR and Admin see `RETURNED`; other readers see `AWAITING_RESULT`.
- Unit and board UI tests passed (137). PostgreSQL board and plan tests passed (37). At 50k, the latest-attempt index scan used `polygraph_attempt_uq` with 21 loops at about 0.002 ms each.
- Dedicated 50k board route P95 passed in all five role/filter cases (13.35–75.95 ms; 30 samples each, limit 150 ms). One cold Head Recruiter EXPLAIN reported 262.51 ms including 64.05 ms of JIT, distinct from the route P95. Newman remains pending.
- After deployment, refresh already open board tabs. Their older browser bundle validates the response with a strict schema that predates the new field.
- Card and history projections are tracked in the remaining B5 work.

## 2026-12-26 — Polygraph R1: deactivation and role removal (PR #148, merged)

| Item           | State                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Block          | Deactivation and HR or Head HR role removal answer `USER_HAS_OPEN_WORK` while open attempts exist in that vertical [ROLE-06, D43]    |
| Handover       | `GET /users/{userId}/open-polygraphs` (Admin, Head HR); `POST .../polygraph/assign` with `handover: true`. Screenshots 394-395       |
| Pending review | Admin can hand over the attempt in Settings. Head HR can use the API in their vertical (owner confirmed 2026-12-26).                 |
| B4 regression  | Close or move back from Polygraph, deactivate the assigned HR, then undo or pass the interview again. The new attempt is unassigned. |
| Tech debt      | `open-polygraphs-section.tsx` repeats the loading, error and picker rows of `open-applications-section.tsx`                          |
| CI             | All 15 checks passed, including desktop/mobile Playwright, integration tests and Newman.                                             |

## 2026-12-26 — Polygraph B4: cancel on close, «Офер», undo (PR #147, merged)

| Item                 | State                                                                                                                                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API                  | Reject, withdraw and move back from «Поліграф» cancel the open attempt in the same transaction. They also work at «Офер»; move back to «Поліграф» and undo of a rejection create a new attempt [PIPE-02, PIPE-08, D240, D241, D251]                  |
| Deploy               | Closes the B3a release block on the API level                                                                                                                                                                                                        |
| No attempt change    | Vacancy deletion closes only «Новий» and «В роботі». Vacancy status, routing and hand-over do not close applications                                                                                                                                 |
| Screens at «Офер»    | Fixed after review. Before the fix the board dialog from «Офер» said «У тімліда» → «В роботі», that the Team Lead decision is cancelled, and the toast said «В роботі»; the card had no move-back button. The target now comes from `moveBackTarget` |
| Closed in U3         | Move back from «Поліграф» says «Незавершений поліграф буде скасовано.»                                                                                                                                                                               |
| Notifier             | The future notifier must not show a move-back comment to an HR who lost access to the application                                                                                                                                                    |
| Read access          | Head HR and HR relying on HR-stage access lose it on return to «Співбесіда». Another role may still grant access                                                                                                                                     |
| Follow-up            | Narrow the shared polygraph writer's scope-loss response so unrelated role or visibility changes return 404 rather than the concurrent pipeline conflict                                                                                             |
| Audit                | «Поліграф скасовано» is the label of `polygraph.cancelled` (D257 line)                                                                                                                                                                               |
| Unit and integration | 10,201 unit and 2,409 focused integration tests passed on `d3ba36b9`                                                                                                                                                                                 |
| Playwright           | Request suites: desktop 91 passed, 2 skipped and one failed screening test; the screening group passed 3/3 on rerun. Mobile 90 passed and 4 skipped. All offer move-back and capture cases passed on desktop and mobile                              |
| Build and size       | Local production build and configured route size limits passed. Candidate card 183.09 kB of 185 kB, board 176.41 kB of 180 kB                                                                                                                        |
| CI                   | All 15 CI checks passed after fixing the Newman stale-version fixture. The Newman collection covers refusals; integration tests cover successful transitions                                                                                         |

## 2026-12-26 — Polygraph decisions and places

- PR #146 merged after all 15 checks passed. Admin manages the shared polygraph places catalogue in Settings.
- Owner approved D256 copy and D258 visibility. The PRD, stories, UX and ADR record the decisions.
- ROLE-06 / D246: during review, Admin can hand over an attempt from user settings before deactivation or role removal. Head HR retains the scoped reassignment API. The R1 implementation follows B4.

## 2026-12-26 — Polygraph A1 + A2: places (PR #146, merged)

| Item       | State                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API        | `GET, POST /settings/polygraph-locations`, `PATCH /{locationId}` (Admin, 2FA); `GET /polygraph-locations` active places (Admin, Head HR, HR) [POLY-02, D250] |
| Screen     | `/settings/polygraph-places`: list, add, edit, switch off and on. Screenshots 391-393                                                                        |
| Audit view | «Змінено місця для поліграфа» (D256 wording, approved), object label = place name. Places add no timeline events                                             |
| Not wired  | No dialog uses the picker yet (U1). Demo places come with the seed slice (Q1)                                                                                |
| Gaps       | Admin record sheet has no «open object» link for a place                                                                                                     |

## 2026-12-26 — Polygraph B3b: return and corrected result (branch `tolkyu/p34-b3b-return`, not pushed)

| Item      | State                                                                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| API       | `POST .../polygraph/return` for Admin and Head HR; `POST .../polygraph/result` saves a corrected revision, `fileId` optional [POLY-03, POLY-05, D254] |
| Files     | Every revision keeps its file. Cleanup already skips referenced files; now tested                                                                     |
| D258      | Approved. Recruiter, Head Recruiter and Team Lead read the same as before the return (tested)                                                         |
| Not wired | No UI. HR cannot read the return comment, result or result id in the app before B5                                                                    |
| Gaps      | No Ukrainian audit label for `polygraph.result_returned` (D256). If the assigned HR is inactive, the return event has no addressee                    |
| History   | The slice that adds polygraph rows to history must filter the return and the second file row for recruiters, head recruiters and Team Leads (D258)    |
| Not run   | Newman, build, perf size, Playwright                                                                                                                  |

## 2026-12-26 — Polygraph B3a: review, retake, reject (branch `tolkyu/p34-b3a-review`, not pushed)

| Item      | State                                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| API       | `POST .../polygraph/review`, `/retake`, `/reject` for Admin and Head HR [POLY-05, D183, D243, D245, D247]                                 |
| Reason    | «Поліграф не пройдено» is out of the ordinary reject, its list and vacancy deletion. Only the after-review reject accepts it              |
| Not wired | No UI. No result, return or retake in card, board or history (B5). Return is B3b                                                          |
| Deploy    | Do not release before B4: a confirmed pass reaches «Офер», where reject, withdraw and move back do not work yet (D241)                    |
| Gaps      | Ordinary reject, withdraw and move back still leave the attempt open (B4). The retake comment is stored but no screen or API reads it yet |
| Open      | Who reads the retake comment (decide in B5). D256 copy and D258 visibility are approved for later slices                                  |
| Not run   | Newman, build, perf size, Playwright                                                                                                      |

- B4: close and move back must cancel open attempts. Test: `PENDING_REVIEW` → move back → Team Lead interview passed again → the old result cannot be confirmed.
- B4: give Head HR the writes at «Офер» (D241). The race "confirm against move back" must then return `STALE_STATE` for Head HR.
- Purge (Phase 5): remove the attempt comments and the retake comment.
- Tech debt: close columns, event and audit in `polygraph-write.ts` repeat `application-transition.ts`.

## Return to work screens R13 - 2026-12-26

- ROUTE-11, D216: a closed candidacy with `canReactivate` shows «Повернути в роботу». The dialog returns it to a vacancy or a position (preview without the source vacancy), with the warnings, the owner step and a safe retry after a lost response. Own lazy chunk; card bundle 182.85 kB (limit 185 kB).
- «Подати на посаду» and this dialog share the position field, the preview and the failure texts. `VACANCY_CLOSED` now has its text «Вакансію закрито.».
- The vacancy list in the dialog shows the first page of open vacancies; typing in the field finds the others (no «load more» in the combobox).
- Screenshots 368-370. Newman not run.

## 2026-12-26 — Polygraph B2: PDF upload, result, file URL, cleanup (branch `tolkyu/p34-b2-result`, not pushed)

| Item      | State                                                                                                                               |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| API       | Upload intent `purpose: polygraph`, complete, `POST .../polygraph/result`, `GET .../results/{resultId}/file-url` [POLY-03, POLY-04] |
| Cleanup   | `files-cleanup` also purges ready polygraph files older than 24 h without a revision                                                |
| Deploy    | Run `pnpm storage:ensure` once per environment: new private bucket `polygraph`                                                      |
| Not wired | No UI. No result in card, board or history (B5). Return and corrected result are B3b                                                |
| Gaps      | Cleanup of ready files has no index (sequential scan of `file_object`, once a day). No antivirus (Phase 7)                          |
| Not run   | Newman, build, perf size, Playwright                                                                                                |

## 2026-12-26 — Polygraph B1: assign, schedule, new date, no-show (branch `tolkyu/p34-b1-assign`, not pushed)

| Item       | State                                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| API        | `POST .../polygraph/assign`, `/schedule`, `/no-show`; `GET .../polygraph/assignees` [POLY-01, POLY-02, D240, D246, D248]               |
| Events     | `polygraph.assigned`, `scheduled`, `rescheduled`, `no_show`, audit without values, change kind `polygraph_changed`. No history row yet |
| Audit view | Group «Поліграф»; the scheduled label is «Поліграф заплановано» (history line without the time)                                        |
| Seed fix   | Seeded attempt ids were not valid UUIDs, so every event on them failed. Re-seed local databases                                        |
| Not wired  | No UI. No polygraph data in card, board, history, calendar or tasks (B5, C1, T1)                                                       |
| Gaps       | Reject, withdraw, move back do not cancel the attempt yet (B4). Deactivation does not check open polygraphs (R1)                       |
| Not run    | Newman, build, perf size, Playwright                                                                                                   |

## 2026-12-26 — Polygraph D0 and K0 (branch `tolkyu/p34-d0-k0`, not pushed)

| Item             | State                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D0               | `server/domain/polygraph/`: attempt plan, entry and exit rules, state codes of ADR-028 §9.1 [POLY-01..05, D240, D251, D254]                                   |
| K0               | 9 strict events, `via: POLYGRAPH_REVIEW`, `polygraph.no_show.record` and `polygraph.message`, error code lists, `keyedRequestHash`                            |
| Not wired        | No service, route or UI calls any of it. No migration. No user-visible change                                                                                 |
| For later slices | B1: pass `facts.stage`; B1–B3b: use `keyedRequestHash` with the server secret; A1: map `polygraph_location_name_uq`; B5: history, redaction, SQL state `case` |
| Open             | D258: the stories hide the return state and row from recruiters and Team Lead; ADR-028 §9 and §15 do not. Decide before B5                                    |

## Comment mentions, edit and delete V2 - 2026-12-25

- CAND-04, D225-D237: mention list on the first «@» (own chunk, at most 10 people), own comment edit, delete with confirmation, conflict and deleted-elsewhere states, D236 #1 placeholder restored. Card bundle 182.74 kB after the review fixes (limit 185 kB).
- Edit save is optimistic as the screen spec says: the editor closes, the row shows the new text, and the editor returns with the draft on failure. While a draft is unsaved, other comment editors are disabled.
- Two new strings outside D236/D237: the list name «Згадати колегу» and «Є незбережені зміни» (existing wording).
- Screenshots 381-385 in `screenshots/phase-3/`; 382 (refused mention), 383 and 384 use stubbed server answers, 385 adds one stubbed own comment to the real closed application.

## Task «Вас згадали» and the comments link T1 - 2026-12-26

- CAND-04, UI-01, D225, D233, D235: a mention gives the task «Вас згадали в коментарі» to the end of Kyiv day 3, one row per application, without comment text. It goes when the mention is removed, the comment is deleted or access is lost. A cut Team Lead gets no task for a mention added after the close. No migration.
- The task opens `?app={id}&tab=comments`: phone tab «Коментарі», focus on the heading, newest comment in view. Input before the thread loads cancels the focus and the scroll.
- HR and Head HR see «Мої задачі» on «Головна» only while they have a task. A live update does not add the block without a page load.
- Plan: `comment_mention_user_idx`, then `comment_pkey`; 1.4 ms on demo data, 8-13 ms for the whole tasks query on the performance seed. Card bundle 182.38 kB (limit 185 kB), home 157.26 kB (limit 180 kB). Screenshot 390. Newman not run.
- A removal after the close does not remove the task of a cut Team Lead: the task uses the same mention rule as the comments.

## History row and filter H1 - 2026-12-25

- CAND-04, HIST-01, D232, D235: an added comment shows in the candidate history as «Додано коментар» (who and when, no text). Edit and delete add no row. New filter «Коментарі» in the API and the screen. Card bundle 182.34 kB (limit 185 kB).
- A Team Lead of a closed application does not get rows of comments added by others after the close, also across pages. A row stays after its comment is deleted.
- The filter wraps to two rows at 320 px; the lazy-load skeleton there is one row. Screenshot 389. Newman not run.

## Comments and notes screens V1 + V3 - 2026-12-25

- CAND-04, CAND-07, D225-D237: the candidate card shows the comments of the selected application (list, older pages, composer, mention highlight, closed-application hint, phone tab «Коментарі») and the reader's own private notes (add, edit, delete, 50 limit). Card bundle 181.88 kB before, 182.34 kB after (limit 185 kB).
- The comment list response has a new `closedNotice` flag for the closed-application hint (D237 Y5).
- Not built: mention picker and comment edit/delete (V2), history row (H1), task and the `tab=comments` deep link (T1). Newman not run.
- Until V2 the field placeholder is «Напишіть коментар.» without the «@» sentence of D236 #1; V2 restores it.
- Review fixes: while a note draft is unsaved or saving, other note editors are disabled with «Є незбережені зміни» (existing wording from settings).
- The card is one column on desktop, so notes sit under the profile, not in a right column as the screen spec draws.

## Mentions K3 - 2026-12-25

- CAND-04, D225-D237: `GET /api/v1/applications/{id}/mentionable` and `mentionIds` on comment add and edit. Migration 0047 soft-removes dropped mentions. No screens yet. Security review passed.
- Open: history row (H1), screens (V1-V3), task «Вас згадали» (T1, must skip mentions with `removed_at`).

## Private notes N1 - 2026-12-25

- CAND-07, D56, D192, D225-D237: list, add, edit and delete own private notes through `/api/v1`; merge moves notes to the surviving card. No screens yet. Newman not run.
- After a merge an author can hold more than 50 notes on one card. The list shows all of them; new notes are refused until fewer than 50 remain.
- Security review passed.
- Open: mentions (K3), history row (H1), screens (V1-V3).

## Comment service K2 - 2026-12-25

- CAND-04, D225-D235: list, add, edit and delete comments through `/api/v1`. A Team Lead of a closed application sees the text as it was at the close. No screens yet.
- Security review passed. The comment list reads one page through its index, 0.4-0.6 ms on the demo data with 400 comments per application.
- Open: mentions (K3), private notes (N1), history row (H1), screens (V1-V3).

## Part 3.4 A0 database checkpoint — 2026-12-25

- POLY-01..05, ADR-028. Migration 0046 adds attempts, result revisions and saved locations. It creates one unassigned attempt for each current, undeleted application in the polygraph stage. Passing the Team Lead interview creates an attempt in the same transaction.
- Claude's saved runs on these files show 3,660 integration and 9,558 unit tests passing. The four representative queries on the performance seed took 0.32–2.47 ms and used indexes without scanning all applications or attempts. The resumed review confirmed migration metadata, TypeScript, formatting, lint and 373 targeted unit tests.
- Merge after the comments migration 0045. The polygraph UI, authorisation, workflow and cancellation on leaving the stage are later slices in ADR-028.

## Comment scopes K0 - 2026-12-25

- CAND-04, CAND-07, D225-D237: closed-application read scopes, comment and note contracts, and six audit actions. The event-access check now accounts for the scope predicate and seed writer. OpenAPI regenerated with the 57-action filter limit; Postman regenerated without a diff.
- The focused event-access suite passed 52 tests. The prior K0 run passed 57 comment integration tests. K2/K3 still need to wire the scopes into live readers and enforce recipient and mention limits.
- Security review: comments of a deleted or merged candidate were still readable through the old application. The read scope now checks the candidate; 60 comment integration tests pass. Requirements for K2 are at the end of ADR-027.

## Next Team Lead R9 - 2026-12-25

- ROUTE-08, ROUTE-09, D217: resumed after server routing PR #128. Updated the offer fixture for the reactivation field and scoped cleanup of persisted handover offers to committed test fixtures.
- 124 focused unit tests passed after the main merge. Before the merge, 41 targeted PostgreSQL tests passed on Claude's saved cleanup. OpenAPI and Postman regenerate with no diff.
- A hand-over now always opens the new application and moves focus to its status line. The refreshed card used to remove the offer block first and skip that step.
- Captures 356-361 are in [the Phase 3 gallery](../screenshots/phase-3/index.html). The PostgreSQL tests run in the PR checks.

## Part 3.3 R11 · Submit to a position — 2026-12-25

- [PR 130](https://github.com/tolkyu/rcrt-app/pull/130) adds «Подати на посаду» to the candidate card (ROUTE-02, ROUTE-06, D216). The recruiter previews the vacancy and Team Lead chosen by the routing group and confirms the applicable warnings. The add-to-vacancy and pool dialogs display the same warnings when relevant. The server work is in [PR 128](https://github.com/tolkyu/rcrt-app/pull/128).
- D255 labels the stage menu «Дії з кандидатурою». Its mobile loading placeholder reserves 44 px, matching the rendered icon button.
- Demo with `recruiter1.gambling@demo`. Open a candidate card, choose «Подати на посаду», then choose «Медіабаєр — Facebook» and review the vacancy and Team Lead before submitting. Find captures 362–367 and 373 in [the Phase 3 gallery](../screenshots/phase-3/index.html).

## Part 3.2 finished - 2026-12-25

| Role              | What the user can do now                                                                                                                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recruiter (owner) | Schedule the Team Lead interview; change time, link or duration; change the screening call; answer a reschedule request; mark a no-show; record the result on behalf; reject or withdraw; copy a ready message and open Telegram; calendar and tasks |
| Team Lead         | Request another time; confirm or propose again; «Пройдено» / «Не пройдено» with feedback; tasks, board, calendar, «Додати в календар»                                                                                                                |
| Head Recruiter    | All recruiter actions in the vertical; move back from «Співбесіда» and «Поліграф»; task for a repeated reschedule; invite a Recruiter when Admin allows it (D210)                                                                                    |
| Head HR, HR       | See applications from «Поліграф»; reject; Head HR moves back; invite an HR (Head HR, when allowed)                                                                                                                                                   |
| Admin             | All of the above; switch «Може запрошувати»                                                                                                                                                                                                          |

- PRs: 112 (calendar page), 115 (calendar grid), 117, 118 (interview data, candidate letters removed), 119 (close and move back), 120 (delegated invitations, interview tasks), 121 (interview dialogs, ready message), 122 (interview on the board and in home tasks).
- Candidate letters and reminders are not sent (D209). D222 (tasks only while the vacancy is open) and a faster theme menu ship in the closing PR.

| Known limit         | Detail                                                                   |
| ------------------- | ------------------------------------------------------------------------ |
| Ready message       | Copying is not recorded; the app does not know if the candidate was told |
| Staff notifications | Events only; delivery is Phase 5                                         |
| Calendar            | Read only; a downloaded file does not update; no Google sync             |
| Not verified        | Hosted deployment; real devices                                          |

Gaps for later: routing and «Повернути в роботу» (3.3, includes D215-D221 and D223), polygraph (3.4), offer (3.5), probation (3.6), comments (3.1b), bell and staff reminders (Phase 5), statistics screens (Phase 4).

## Phase 3.1 closing - 2026-12-24

- Vacancy card: change and remove the Team Lead in separate dialogs with the number of moved applications and the blocked reasons (VAC-08, D189). Expired undo shows its date (D188). The screening summary stays visible at stages without a pipeline panel. Texts D204 and D205.
- Pipeline and Team Lead events store their addressees for the Phase 5 notifications (ADR-024 §7); no notification is sent yet.
- CI starts the test database from the first of three registries that answers.
- Gaps: no approved status line for a plain rejection after the 7 days; the `urgency-open` images are out of date because the shared local stack holds leftover test rows; no real-device check.

## Phase 3.1 S15 live updates on a real Realtime server - 2026-12-23

- Branch `tolkyu/p3-s15-hardening`. `tests/e2e/live-updates.spec.ts` runs against the local Supabase Realtime (v2.147.1) with real tokens: 6 tests, 12/12 on desktop and on mobile with `--repeat-each=2`. That run changed no product code. Hosted Supabase and the CI run are not verified.
- Latency over ten moves: confirm click to visible on the second user's card and vacancy page 566-748 ms (desktop and mobile); server response to visible 289-317 ms. The own write is refetched once (the check fails when echo suppression is removed).
- Isolation: another vertical and Finance receive nothing. A Team Lead of the same vertical without a right to the row receives the opaque ids (ADR-007 vertical topic, by design); the reads stay 404. Frames carry no names or contacts.
- Refused: a private join of a foreign `vertical:` or `user:` topic, an anonymous private join, client broadcasts into a private channel. The local server accepts public channels: an outsider with the publishable key can join any topic name publicly and exchange own messages there, but receives no database event and reaches no private subscriber. Closing setting: Realtime settings, public access off (deploy checklist item 2).
- Reconnect refetches; a renewed token keeps the subscription. One local 17 minute run of `startChangeFeed` outside the browser: events arrived 150 s after the first token expired; a client without renewal was closed with `Token has expired`. Sign-out closes the socket of the signing-out tab; another open tab still receives ids and its refetch answers 401 (accepted limit, ADR-007 errata).
- Fixed: a row menu (desktop) or sheet (phone) stays closed when its actions disappear and return. Candidate merge emits one `application` change per moved application in its transaction.
- Limits: a change between page render and the first channel join is missed; what a second tab shows after sign-out is not checked.
- Since `tolkyu/p3-live-writers` candidate writers (merge included) and vacancy writers emit change rows (topics and keys: ADR-007 errata 2026-12-23). Still uncovered:

| Gap                                                               | Stale for other users                                                                                            |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| former-employee and merge dialogs open when the candidate changes | the dialog closes into the stale state and drops typed input; keeping it needs a redesign of the dialog lifetime |

## Phase 3.1 S12: «Мої задачі» - 2026-12-22

- `GET /api/v1/me/tasks` and the home block (`components/home/*`, key `['tasks','me']`, RSC prefetch, hidden for roles without a task arm). One statement: four arms `UNION ALL`, each `LIMIT 50`, outer `LIMIT 99`, total capped at 99. Kinds: `TL_DECISION`, `TL_RECORDED`, `START_SCREENING`, `HAND_OVER`, `TL_SILENT`. Scope comes from `server/authz/task-scope.ts`: Team Lead `SUBMITTED_TO_ME`, Recruiter and Head Recruiter own `NEW`/`IN_WORK`, Head Recruiter (vertical) and Admin (global) silent Team Lead; an own-scope grant never yields the escalation arm.
- New index `application_tl_recorded_idx (team_lead_id, tl_decided_at DESC) WHERE deleted_at IS NULL AND tl_decided_by <> team_lead_id` (migration 0037): «Зафіксовано за вас» reads closed (declined) rows that IDX-01..03 do not cover. Plan test on the PERF-01 seed: no seq scan on `application`, each role under 40 ms.
- Gaps: no personal tasks (Phase 5); reminders delivery (Phase 5).
- Team Lead on a phone: «Відхилити» and «Прийняти» on `TL_DECISION` rows open the card dialogs, loaded lazily.
- Sizes with the final S8 code: the candidate card route is 182.61 kB of 185 kB (S12 adds 38 B to the webpack chunk map), `/home` is 154.05 kB of 180 kB.

## Phase 3.1 merges - 2026-12-22

- On `main`: S1-S7, S9, S11 and S13 (PR 90, 92-97). Still open: S8 card UI, S10 board UI, S12 «Мої задачі», S14, S15.
- S14 «На іншу вакансію» is on `tolkyu/p3-s14-vacancy-move` (D199): server, dialog, histories, unit/integration tests, security and code review, `build`, `perf:size`, E2E `vacancy-delete*.spec.ts` (desktop and mobile) and the screenshots `303-*` are done. Gaps before merge: Newman runs only in GitHub CI; no successful move in Newman (ADR-024 §20).
- Stories, UX spec and owner decisions D196 and D197 for part 3.1 are recorded.
- `main` runs after PR 94 and PR 95 were red. PR 94: the vacancy history test changed the last two cursor characters to `AA`, which can decode to the same cursor; it now changes a middle character. PR 95: gitleaks found the fake S11 test key, now allowed by exact fingerprint. No product defect.

## Phase 3.1 browser vitals - 2026-12-24

- Board, `/home` and candidate card measured (`pnpm perf:screens`, 50k seed, 5 runs, desktop and phone). CI runs the two desktop board blocks only (about 50 s locally).
- Board columns and cards are memoised: phone Team Lead decision dialog INP 232 ms to 80 ms.
- Gap (PERF-03): the candidate card server HTML is the skeleton, because `useReadAccess` starts in `checking`. Phone LCP is 2452-2468 ms on an idle machine and 2668-3084 ms with other work, limit 2500 ms. A fix changes the read-access gate and needs a security review.

## Phase 3.1 S10 board - 2026-12-22

- `/candidates/board` (D138, UI-01, UI-05, UI-07); accepted deviations are in ADR-024 «S10 as built».
- Gap for S15: the board P95 config `tests/perf/application-board.config.ts` is not part of CI; run it by hand.

## Phase 3.1 S8 card pipeline actions - 2026-12-22

- Branch `tolkyu/p3-s8-card-ui`. The card panel renders from `actions[]` and `blocked[]`: start screening, submit to the Team Lead, accept and decline, reject and withdraw, move back, 5-second and 7-day undo, on-behalf notice, screening time, Team Lead name, block reasons, Team Lead change in history. Start, submit and decline use `Dialog` [PIPE-02..08].
- The server decides the 5-second undo window; the client only shows the button. A skewed client clock shows it shorter or longer, and a late press gets the server refusal.
- Copy `blocked.otherOwner` is approved (D198); `blocked.toVacancy` is already in the UX spec. It shows as a line of text, only to a viewer whose role holds the action in that vertical.
- The panel shows the Team Lead summary and notes to each role that receives them, and the on-behalf banner names the Team Lead.
- `onRetired` on the pipeline and close dialogs reports a stale submit for the board (S10).
- Card route JavaScript: 182574 B of 185000 B; the pipeline panel loads lazily and is preloaded.
- `candidates-cv:331`, `candidates-photo:240` and `:310` also fail on the local stack on `origin/main` (the storage image request fails on CORS). `candidates-list` raced with `candidates-card` writes; it now runs in the serial project.
- Gaps: no captures of the blocked states and the Team Lead history row; `application.handed_over` stays unrendered (Open O9).

## Phase 3.1 S11 change feed - 2026-12-22

- Migration 0036: `AFTER INSERT` trigger on `change_feed` sends private broadcasts, `realtime.messages` SELECT policy through `app_realtime.can_subscribe`. `RealtimeBridge` in the app shell, key mapping in `lib/realtime-events.ts`, token and topic route `POST /api/v1/auth/realtime`. `emitChange` added to application create, owner reassign and the vacancy-delete close.
- Gaps: the Realtime project setting "private channels only" is a manual step per environment; candidate and vacancy writers still emit no change row (list under S15); own-echo suppression covers `apiRequest` only; security review approved; follow-ups done (token route rate limit, bridge stops on lost session, `pnpm realtime:drift`, deploy checklist).

## Phase 3 S13 — Team Lead change checkpoint — 2026-12-22

- Branch `tolkyu/p3-s13-vacancy-tl`; WIP `5e9f7ea6` pushed before resuming QA. S1 `b839f513` and main `c8bb3924` (PR 92) integrated; merge conflicts were only PROGRESS and the generated latest gallery. No S13 PR opened; Claude owns publication and the separate security review.
- D134 rejects actual published-position changes with active applications; same-position and unrelated edits retain their behavior. D189 permits replacement only before any active SUBMITTED_TO_TL-or-later application, propagates NEW/IN_WORK Team Lead/version/updatedAt, and permits removal only with zero active applications. Closed history, stages, counters and activity timestamps stay intact.
- Reviewer found an implicit event-FK deadlock with vacancy FOR UPDATE. Coordinator approved FOR NO KEY UPDATE, compatible with FK KEY SHARE and still serializing against create/transition SHARE; ADR-024 §5.2 corrected. Exact-set ordered merge prelocking added. Transfer, candidate delete, owner reassign and vacancy delete inspected; no additional bulk-lock-order repair required.
- Targeted SQL: three invariant/eligibility/published-edit files passed (166 tests); two race files passed (20 tests), including actual create, close/reassign both orders, ordered merge and protocol-only submit (S4 is not integrated yet). Initial Date serialization and self-benefit fixture failures repaired without relaxing product guards. Disposable PostgreSQL removed; shared lock untouched by SQL.
- Focused units: authz/MFA/contracts/team UI 176 cases across five files (171 initial, then expanded UI 45); history/event/audit catalog checks 151 cases; D134 owning checks 100 cases. Independent source review approved the lock correction; runtime acceptance remains bounded by these targeted checks.
- Production build and all 26 size budgets pass. Vacancy card 167.57/180 kB, vacancy list/preview 172.95/180 kB; vacancy edit 181.47/185 kB. Typecheck and owning lint/format passed. OpenAPI/Postman regenerated. Detailed local evidence: `.cache/p3-s13/` (ignored, no private QA artifacts committed).
- All 18 behavioral card/preview spec files passed: desktop 250 + 2 designed skips; mobile 223 + 29 designed skips. Seven new Phase 3 captures passed their original runs and visual review; the mobile removed-state history has an offscreen `content-visibility` artifact. Its first completeness repair hit a detached history row; a test-only rendering fix is written but awaits the coordinator's next browser window. Current lock/stack released with zero owned containers, volumes and listeners; S9 has priority and S13 will not reacquire until told.
- Separate security review at `03ffa722` approved with no blocking findings. Position guard authority: PRD VAC-08 and owner decision D134 (2026-11-24/Q-196): «From Phase 3: allowed only while the vacancy has no active applications.» Null-to-Team-Lead, including after removal, retains `vacancy.team_lead_assigned` and «Тімліда призначено»; replacement/removal uses the new vacancy changed event. The application TL event remains outside candidate history under the explicit S7 ownership decision.
- New API errors (all HTTP 409, documented in OpenAPI): `POSITION_CHANGE_BLOCKED` — actual published-position change with active applications (D134); `TEAM_LEAD_CHANGE_BLOCKED` — active SUBMITTED_TO_TL-or-later application (D189); `TEAM_LEAD_REMOVE_BLOCKED` — removal with any active application (D189). Existing authz/eligibility/status/version codes retain their behavior.
- Gaps: PR 92/main integration pending; one mobile capture completeness rerun awaits a new window. Nonblocking UX follow-up: the existing «Оберіть тімліда» hint can be clearer when the current TL is preselected. No physical-device safe-area/keyboard/gesture claim, no new dedicated late-success-after-unmount test. Full hosted CI remains the coordinator's PR gate.

## Copy D195 - 2026-12-21

- Owner approved the seven Phase 2 copy proposals (D195). Network, rate-limit, MFA-for-action and window-failure texts are unified in `messages/uk.json`; the sign-in MFA screen and messages that say what was not saved keep their wording.
- Candidate history: a CV upload reads «Завантажено резюме», any other file «Завантажено файл» (kind already in the event data). Audit viewer: the same two texts for `candidate.file_uploaded`; `AuditEntry.fileKind` (CV, ATTACHMENT or null, never a file name) comes from the same list query and the record detail, and rows without a kind read «Завантажено файл». `candidate.file_removed` reads «Вилучено файл» for both kinds. The action filter lists one generic label per code.
- ADR-024 is Accepted; Phase 3 may start.

## Phase 2 close - 2026-12-20

- PR 85 (attachments), PR 87 (former-employee flag, merge duplicates) merged on green CI; all five D176 functions are on main.
- PR 87 fixes on the way: main merge (card view imports), 9 missing 116/117 captures, native spec harness (rate-limit bucket reset in `createCandidate`, delete Keep button, `visibilitychange` on window), Team Lead card key allowlist in Newman (three capability booleans; leave date and `createdAt` stay hidden).
- Recaptured 107 candidate-card PNGs on combined main; merge capture uses real names that contain the search text. Local: sessions 11, desktop 24 (+2 designed skips), mobile 26, request-desktop 39, request-mobile 38 passed.
- Owner summary, demo script and copy proposals: [phase-2-close](phase-2-close.md). Five list PNGs changed height from fixture data and were not committed.

## Candidate header regression repaired - 2026-12-20

- Existing desktop transfer/header regression exposed two action rows instead of the approved single row. Commit `577c32d4` removes only the added XL placement overrides and uses the existing wide action row beneath identity; controls, permissions, DOM order and phone behavior are unchanged. UX source review approved; the wireframe records the current Phase 2 layout.
- Header units 25/25, typecheck, owning lint/format pass. Existing native geometry assertion was strengthened with Share, overflow and 1440/1536/1920 px. The real new-build transfer run passes 6/6, including that assertion; this closes the observed layout defect. Remaining native/mobile/Newman/captures and hosted CI are still pending.
- One normal production build on `577c32d4` passed with all 26 budgets: card 180032/185000, list 177447/180000; BuildID `H8wxRbHIpbzhixWIhT4iX`. Matching build singleton released. Detailed source/output/route evidence: `.cache/cand-merge-flag-final-1220/header-layout/build-size/`. No runtime-speed claim or further size optimization.
- Earlier failed add native cases were harness close-locator mistakes. Final shared close helper uses the actual add Close target and existing Cancel target for other forms; source `daf9abd5` passed statics. Original failures remain retained, and actual rerun results will be recorded separately.

## Parallel lane checkpoint - 2026-12-20

- Claude coordinates again. Codex owns only `tolkyu/cand-merge-flag-ui` in `c2b-edit` through a PR with green CI; Claude owns attachments, Phase 3 documents and the main merge. Main handoff is Claude-owned; this branch removes its handoff diff and records status here and in the PR. Decision numbers are coordinated by Claude; next free is D194.
- D193 exact owner confirmation relayed by Claude: «так, 185 КБ погоджував». Current unchanged card build is 180067/185000 bytes; all 26 route budgets pass. No new byte refactor is planned.
- Window 2 passed eight focused SQL files / 223 tests and session setup 11/11. Provisioning repair through the exact owned DB container's `supabase_admin` succeeded. Its earlier 42501 and failed window remain retained separately.
- First new desktop add scenario passed actual host and leaf interception plus real form visibility, then timed out on its incorrect Cancel locator; the actual footer uses Close. One bounded test repair is under verification. No product defect is established by this timeout; the original 1 failed / 2 not run result is retained.
- Window 2 cleanup proved zero owned containers, volumes and listeners and released its matching singleton. Remaining local scope is changed card/flag-merge/transfer/delete/close plus native cases on desktop/mobile, canonical Newman and changed captures. Successful SQL is reused; unaffected list/create/photo/CV suites will not be repeated. Browser work is split into short windows to share the machine with attachments. Native results, screenshots, PR and hosted CI remain pending.

## Owner budget correction - 2026-12-20, native continuation authorized

- Owner reaffirmed the raised limit and instructed continuation. D193 applies the185000-byte ceiling to the candidate card; the180067-byte historical measurement is within that ceiling. Existing vacancy-form exceptions and all other route budgets remain unchanged.
- Updated PERF-04, decision log, generator and engineering references. Reuse the verified b97ed66b production chunks; rerun perf:size only, then continue actual native QA, SQL/Newman, captures and ordered publication. The earlier180000-limit failures remain historical evidence, not current blockers. New checkout lease: codex-phase2-native-20261220-root.

## Resumed candidate merge/flag - 2026-12-20, PERF-04 blocked

- Resumed Dec19 owner stop in existing c2b-edit. Main a0ea8d59/CI 50374156715 green; PR 83 complete. Branch2 remains unpublished as a PR, not accepted or merged.
- Reviewed623a465c lazy renderer retains five independent error owners and synchronous opening/history/access;281 owning tests plus19final host tests pass separately. Reviewedb97ed66b mechanically moves unchanged focus helper; final 45 focused tests and static gates pass. Counts overlap; initial red executions retained.
- Two normal builds succeed but size gates fail:180147 then180067/180000 card bytes; final list 177448 and25/26 routes pass. Config/limits/accounting unchanged; exact chunks/source bindings retained. Initial bytes do not prove runtime speed.
- After two resumed unsuccessful budget repairs, dependent native work stopped under CLAUDE section 13; next requires owner rescoping. No third automatic edit/build, native service/test/capture, PR/merge/deploy, attachments or Phase 3 work. Build locks released/watchdogs normal; checkout lease released after publication.
- Full source/checks/limits and evidence: [continuation report](perf/report-candidate-merge-flag-1220.md); next steps/resource state: [handoff](CLAUDE_HANDOFF.md). Earlier67/147/276-byte failures remain explicit, not waived.

## Owner stop checkpoint - 2026-12-19

- Work stopped at owner's request. Full current handoff: [CLAUDE_HANDOFF](CLAUDE_HANDOFF.md). PR83 is merged as a0ea8d59 after13green checks; no open PRs at stop. Branch2 product source36ccbac68882c604a6ce92cc5d18e4c1d8d5b2d2 is committed and independently source-reviewed, but NOT complete.
- Former/merge R1/R2 lifecycle blockers were repaired through separate reviewed checkpoints; R3 winner-read claim was withdrawn. Latest lazy mutation factory extraction passed266focused tests,15old/new provider parity cases and3form proofs on each owner, plus static/graph checks. These are overlapping scopes, not a final aggregate full-suite run.
- Latest normal build passes, perf:size fails: card180276 >180000 by276bytes, list177434 passes,25of26routes pass. Prior180783/180397 failures and actual386/121net reductions remain retained. No budget waiver or runtime-performance claim.
- Last proposed lazy mutation renderer was stopped before source/test changes: one untagged host-import failure has ambiguous multi-action routing. Five independent outer boundaries/shared-loader refinement is only a proposal, requires explicit next-scope decision; no new build authorized.
- Branch2 current native card/flag/merge E2E, delayed network chunk/focus cases, screenshots116117/gallery, hostedCI/PR/merge remain unexecuted. Attachments branch and Phase3 docs untouched; no Phase3 code. All agents stopped/released, no shared integration lock; checkout lease released after this handoff. Preserve ignored evidence under .cache/cand-merge-flag-final-1218 and .cache/cand-merge-flag-security-1218.

## Phase 2 branch 1 merged; branch 2 integration - 2026-12-18

- PR [83](https://github.com/tolkyu/rcrt-app/pull/83) merged as `a0ea8d5976dd712395b2ad174d22810801aba932` after all 13 hosted checks succeeded at `90979769`, run [50371141320](https://github.com/tolkyu/rcrt-app/actions/runs/50371141320). The original MFA400 remains unexplained, retained alongside safe test-only diagnostics; no auth-policy change or claim of causal repair.
- Branch1 local validation, source reviews, screenshots and full hosted CI are complete. Branch2 `tolkyu/cand-merge-flag-ui` now integrates this main in its existing clean checkout; conflict resolution, changed card-actions tests, independent security, build/size, native card E2E and 116/117 gallery remain pending. Phase2 overall is unfinished, Phase3 code remains blocked.

## Phase 2 branch 1: local close/share verification ? 2026-12-18

- PR [83](https://github.com/tolkyu/rcrt-app/pull/83), first hosted run `50366158021`: 11/13 checks passed, including tests, performance and all E2E jobs. `api-screens` failed before Newman during Admin MFA bootstrap (HTTP 400); `quality` failed downstream. Cause remains unknown, no auth-policy change or blind rerun. Test-only diagnostics `e2cdc34f` now retain only fixed stages, allowlisted problem codes and numeric timing with bounded parsing; 23 owning tests/static checks and independent privacy review pass. New hosted CI is pending; no merge yet.
- Source checkpoint `c87f358a`: terminal close feedback survives a canonical stale refetch until safe Close; private form/captures still retire on version, eligibility, membership and access changes. Frozen opening version is preserved across lazy loading. Independent source reviews cover lifecycle, terminal feedback and scoped filter query; hosted CI and merge remain pending.
- Fresh production build and `perf:size` passed on this checkpoint: candidate card **178529**, list **177337**, edit **174919**, vacancy card **167450**, content edit **167861** gzip bytes (180000 cap); vacancy create **181017**, own-draft edit **181355** (existing 185000 exceptions). All 26 configured routes pass. Build/config/chunk hashes and separate native exits are archived in `.cache/cand-close-ui-final-1218/final-c87/`.
- Current affected E2E: mobile **22/22** (11 session setups, 9 close/share cases, 2 card render/add-selection/navigation smoke cases), desktop **11/11** (same 9 + 2 without repeated setup); no skips. Strict actual409 stale feedback, absence of private fields/confirm/retry, safe Close and heading focus pass on both viewports. Capture runs add **1 desktop + 3 mobile passes** with fixed clock, Ukrainian copy and animations disabled.
- Prior-source census remains separately attributed: frozen `15a39ee6` desktop **170 passed / 2 skipped / 1 failed**; `164f29a0` full mobile **167 passed / 5 skipped / 1 failed**. Both failures were the stale-feedback scenario now corrected and passed above; other historical skips were not rerun or reclassified. Newman on `164f29a0` passed **1018 scripts / 5875 assertions**, generated contract retained all **1013** prior request/operation/assertion identities. Server/contracts are unchanged at the current checkpoint; generation/freshness passed again, full Newman was reused rather than repeated.
- Filter options: retained original 194 ms, 165.796 ms and named Head Recruiter vacancy query 203.619 ms failures. Reviewed scoped materialized query has a first cold PG17 sample **140.833 ms Execution Time / 149.833 ms wall**, unchanged 150 ms limit; 9 role budgets and 31 initial passing cases plus 2 separately repaired fixture cases pass. This is a bounded sample, not a universal latency or measurement-noise claim; no SQL timing rerun in final UI validation.
- Recaptured exactly four states: `116-head-recruiter-candidate-close-new-mobile-light`, `116-hr-candidate-share-failed-mobile-light`, `116-head-recruiter-candidate-withdraw-stale-desktop-light`, `116-head-recruiter-candidate-withdraw-stale-mobile-light`. The share-failed capture is byte-identical to the old image; three PNGs and their latest mirrors changed. Pixels inspected; automated axe/focus assertions pass. No physical-device or manual assistive-technology claim. Gallery metadata now lists all 12 existing branch-1 images, including unchanged rejection light/dark states; previous entries/assets preserved. No new product copy; stale feedback uses existing withdrawal title and stale-error wording.
- All disposable runtime resources, private auth and matching integration lock were cleaned; protected/foreign resources were not reset or stopped. Historical source/static/native failures remain in the ignored reports. Final owner audit, hosted full CI, true merge and main checkpoint are pending; this is not completion of all Phase 2 branches.

## STORY-CAND-01-3 attachments «Файли» on the candidate card — 2026-12-17

- PDF, DOC, DOCX, PNG, JPG up to 10 MB (D158) through the CV flow: intent, direct signed upload, complete with size, magic bytes and extension checks, macro documents refused, object removed. New private bucket `attachment`.
- `GET /candidates/{id}/files` now returns `attachments` with `canRemove`. New `DELETE /candidates/{id}/files/{fileId}`: soft removal by the uploader, Head Recruiter or Admin (D141); CV versions answer 409. Event `candidate.file_removed` and audit row; the file name stays in the PII store.
- New permission `candidate.file.remove_any` (Admin, Head Recruiter). Migration `0034`: `app_rw` may update only the three soft-removal columns of `candidate_file`.
- Inline preview for PDF only; every other type is a download with the unscanned-file warning. Images have no preview.
- Merge of duplicates moves attachments, removed ones too.
- Deploy: run `pnpm storage:ensure` to create the `attachment` bucket before the release.
- Checked on the merge with main `7ce1c074`: typecheck, eslint, prettier, full unit 7606/7606, integration (files, merge, card, schema, privileges, audit) 552/552, candidate card and request E2E desktop and mobile (new spec 4/4 per viewport), Newman 1024 requests, 0 failures. Card first-load JS 179.06 kB gzip (section is a lazy chunk).
- Screenshots: `97-candidate-files-*` (empty, list light/dark, remove confirm, MFA error; phone and desktop) in the Phase 2 gallery.
- Limit: 200 live attachments per candidate, refused at the intent and again under the lock at complete (the object is removed); copy `candidates.files.limit` is proposed.
- Gaps: the stored object and the name of a removed attachment stay in storage until the candidate purge (Phase 5); no cleanup removes them earlier. Inline PDF preview follows the CV rule (D158, D170).
- A failed lazy chunk shows a message with a retry that reloads the page (card section, «Резюме» and «Файли» blocks).
- Proposed copy (not in the story): every `candidates.files.*` string except `tooLarge` and `typeNotAllowed`; audit labels «Завантажено файл кандидата», «Видано посилання на файл кандидата», «Файл відхилено після перевірки вмісту», «Вилучено вкладення».

## Phase 2 close, step 3: final gallery capture — 2026-12-17

- After the first CI run of PR 78: the Select keeps its enabled colours while it waits for hydration (no flash), the phone row skeleton has the recruiters line, and the candidates 404 capture waits for the list refresh to end. The full dev-ui suite passes locally (455).
- Full suite on a fresh seed after both fix branches; 1000 PNGs, none added or removed. Review items 1–16 and 18–21 are checked in the shots; 17 stays (D155). «Система» remains on POLYGRAPH and OFFER moves, which are system steps (PRD §6.1).
- A temporary log in the capture helper found shots with the wall clock in the pool, search, delete, status and card specs; they now use the fixed clock. A repeat run of the affected specs logged none; the log code is not committed.
- Local two-shard runs leave data between specs: `candidates-list`, `vacancies-screens` title search, `vacancies-draft-close` and `positions-target-geometry` failed there and passed alone on a fresh seed.

## Phase 2 close, step 2: gallery review fixes — 2026-12-17

Review: `docs/ux/phase-2-gallery-review.md`. Items 1–6, 12 and 18 are fixed; items 7–11 and 13–17, 19–21 are not part of this change.

- Captures: the CV block is waited for on candidate card shots; the empty vertical group is scrolled into view on a phone; d117 drafts have fixed titles and timestamps.
- Fixed clock in shots: `installFixedClock(…, { wallClock: true })` rewrites later API timestamps and the probation day in the browser; `expectNoWallClock` fails a shot that still shows today.
- Phone header: tighter gaps and padding, «Усі мої вертикалі» is shown in full at 390 px. Copy did not change.
- Candidate card on a phone: a name with a word over 14 letters takes the full width, so it breaks at spaces and hyphens. A single word longer than the line still wraps.
- Vacancy search field is wider on desktop; the create-form skeleton sample in the dev gallery is titled «Нова вакансія».
- 159 PNGs recaptured. Card route 177.27 kB, vacancy list 172.38 kB (PERF-04 ≤180).

## Phase 2 gallery review, items 13–16 and 19–21 — 2026-12-17

- 13: the stale reload dialogs say «Оновити з сервера» / «Ваші правки буде втрачено» and are no longer red. 14: the chip row end fade is 48 px. 15: phone cards show «Рекрутери».
- 16: the card button reads «Редагувати» (accessible name unchanged). 19: «Без вакансії (резерв)». 20: warning icon and consequence on an unscanned CV. 21: stronger claim button border in dark (`--border-strong`).
- Item 17 stays as is (D155). The new copy is proposed.

## Gallery review fixes A (items 7-11) — 2026-12-17

- Funnel tiles always show the count, zero included; on a phone the seventh tile spans the row.
- The positions vertical filter is the shared `Select`; `chooseOption` waits for the field to hydrate.
- The whole avatar opens the photo menu; on a phone it is a bottom sheet.
- «Система» came from the demo seed (events older than the invite), not from the mapper; POLYGRAPH and OFFER stay system steps (PRD §6.1).
- Item 9 is not reproducible: at the end of the list nothing lies under the bar (`tests/e2e/sticky-bar-clearance.spec.ts`).
- Gap: a `Select` rendered by the server ignores a click until its own boundary hydrates.

## Phase 2 close, step 1: screenshot gallery — 2026-12-17

- Full capture run (e2e, admin, request, screens and dev-ui projects) on fresh seed; gallery `screenshots/phase-2/index.html`, 1000 PNGs for 309 screen states, copied to `screenshots/latest/`.
- Removed 5 PNGs no spec produces (`95-team-lead-vacancy-request-form` ×3, head recruiter `51-…-content-card-loading/error`); added the unlisted `95-recruiter-d117-draft-content-clear`.
- Variants (D125 lean matrix, no new specs): 203 states have light and dark on 1440×900 and 390×844; 43 light only; 10 without one dark; 31 desktop only; 22 phone only.
- Capture defects: `97-candidate-cv-empty-upload` desktop shows the CV block still loading; `33-admin-positions-empty-group` phone shows only the first screen; d117 draft titles contain a random test id; some candidate shots show the wall clock.
- UI to review: the phone header vertical selector truncates to «Усі мої вертик...»; a very long candidate name breaks mid-word on a phone.

## Dev-UI select keyboard flake and test database image — 2026-12-17

- `select.spec.ts` keyboard case waits for the keyboard-focus swap to the Radix trigger before Enter; a new case holds the list chunk and pins Enter on the static trigger.
- `docker-compose.test.yml` uses the same postgres image and digest as CI.
- Gap: the CI failure (run 49905776006, both attempts, popup never visible) did not reproduce locally and the private reporter omits the error, so its cause is not proven.

## CAND-06-1 «Перенести в іншу вертикаль» dialog on the candidate card — 2026-12-16

- The button follows the server flag `canTransfer` (Admin at aal2, Head Recruiter, Head HR after Polygraph).
- New read `GET /candidates/{id}/transfer-options`: the other verticals with id and name of their active Recruiters and Head Recruiters (SEC-ADR-021 N-11). No migration.
- After the transfer the card refreshes and history shows the event; a user who loses access returns to the list.
- On a phone up to two card header actions stay inline; from three, one primary action («Редагувати», else the first allowed) stays and the rest go into «Ще дії»; desktop stays one row. Card route 177.22 kB (PERF-04 ≤180).
- The owner approved the dialog and «Ще дії» copy.

## Stable flakes and CV preview without inline PDF — 2026-12-16

- Dead first press (cause of the `vacancy-candidates.spec` and `vacancy-pool.spec` flakes): the server-rendered candidates section was enabled before its lazy boundary hydrated. Candidates and history now stay disabled until then (`components/ui/hydration-gate.tsx`, also used by the shell). Both specs: before 5 of 108 failed (`--repeat-each=3`, desktop + mobile), after 0 of 216 (two rounds).
- History page plan (PERF-02): candidate names are checked per row, not through a set over every application. 4 fresh databases: 54–121 ms → 18–31 ms, 21475 → 17079 shared buffers.
- `vacancies-vertical-switcher` unit: the menu module loads before the cases. Under CPU load: 4 of 8 runs failed before, 0 of 8 after.
- CV preview (D170 unchanged): when `navigator.pdfViewerEnabled` is false (Chrome on Android), «Відкрити» opens the same signed URL in a new tab; a link older than 55 s is minted again and needs a second press.
- Gaps: not checked on a real Android or iOS device; the pool spec failure was not reproduced in this session, the fix covers its first press; in one full local run of `tests/unit/shell` + `tests/unit/vacancies`, `applications-list` (2 cases, 5 s timeout) and `status-row-menu` «Admin on OPEN» failed under load and are not fixed; other lazy server-rendered sections (candidate card) are not gated.

## CAND-03-1 owner choice in the add flows — 2026-12-16

- When the sourcer and the «Відповідальний» are both not eligible, the card dialog, the after-save step and the pool picker show one shared recruiter picker (`components/applications/owner-picker.tsx`) and add with the chosen `ownerId`.
- New read `GET /api/v1/candidates/{candidateId}/application-owners` (same readable-candidate scope and `application.create` grant as the create; 403 without the grant, 404 outside the scope). It uses the eligibility rule of the create.
- The first answer without an owner is `VALIDATION_FAILED` with `body.ownerId: required`, not `OWNER_NOT_ELIGIBLE`; the client handles both and `not_allowed`.
- Copy of the picker is proposed, the story has none.
- D172: the acting user is preselected when eligible (`defaultOwnerId`), otherwise nobody. D173: a Recruiter who picks a colleague may not see that application afterwards. D174: the choice does not change the candidate «Відповідальний».

## STORY-CAND-01-4 photo on the candidate card header — 2026-12-16

- Profile editors (D141) add, replace and remove the photo from the header avatar; a team lead sees it without a control. Lists keep initials.
- Removing asks «Видалити фото?» first, because the old photo is not kept (D171).
- Missing or failed load shows initials. The signed URL is minted after `candidate.read` and lives only while the card is open.
- The card response now returns `photoFileId`; CSP `img-src` allows the storage origin.
- Gaps: menu and error copy beyond the story needs the owner's review.

## PERF-04 vacancy early taps — 2026-12-16

- Vacancy header actions (draft and published), urgency, conditions and description fields render a same-size placeholder on the server and until their code is loaded (`lib/use-loaded-component.ts`, shared with the header vertical selector); no control can be visible without a handler. Salvaged from closed PR 28, without its perf sample files.
- Desktop 1440×900 «Створити вакансію», 15 visits × 2 rounds, before → after: CLS median 0.00373 → 0.00373 (CPU 1x and 4x), max 1x 0.00515 → 0.00515, max 4x 0.00524–0.00657 → 0.00515; form ready median 1x 977–1032 → 872–926 ms, 4x 2086–3295 → 1757–1978 ms. `/vacancies/new` initial JS 180.43 kB (limit 185).
- Gaps: `vacancy-pool.spec.ts:33` and `vacancy-candidates.spec.ts:100` are flaky under parallel load on main too (6 of 108 on each build with `--repeat-each=2`); table rows and other non-form click targets are still not gated.

## PERF-04 phone early taps — 2026-12-16

- Cause: after hydration «Ще» (and the header selector) showed a Suspense fallback; its delayed reveal held back hydration of the rest of the page by about 300 ms. The server HTML also showed buttons that dropped taps.
- Fix: «Ще» is a real button in the server HTML, its sheet and the header selector load into state without Suspense; a `fieldset` gate keeps every shell and page button, input and select disabled until hydration, without dimming or layout shift. Links work at once.
- Phone 390×844, CPU 4x, median of 7, two rounds, same machine, «Ще» usable, ms (before → after): Профіль 1255 → 959; Користувачі 1336 → 1106; Журнал 1348 → 1041; Вакансії 1288 → 950. JS and bundle limits unchanged.
- Gaps: server-rendered controls inside lazy boundaries are fixed for the vacancy screens (entry above); click targets that are not form controls (table rows) are not gated; about 1 s to usable at 4x is the root hydration of ~217–270 kB of JS.

## CAND-03-1 «Додати до вакансії» on the candidate card — 2026-12-16

- Header action «Додати до вакансії» (before «Редагувати» and «Видалити»), shown on the server flag `canAddToVacancy` (`application.create` grant in the candidate vertical; Admin, Head Recruiter, Recruiter with a readable card). The card also returns `verticalId` for the picker.
- Same lazy picker and add hook as the after-save step (addable vacancies only); success closes the dialog and re-reads the card, so the application appears; focus returns to the button.
- Tests: integration (flag per role, raw key sets), card view DOM, E2E (add from the card, focus, HR without the action).
- Gaps: no owner chooser; «Подати на посаду» is not offered.

## PERF-04: candidate new and edit bundles — 2026-12-16

- `components/ui/checkbox.tsx` is a plain `button role="checkbox"` with the same DOM; the Radix checkbox chunk left both routes.
- First-load gzip: `candidates/new` 178.53 → 173.73 kB, `candidates/[id]/edit` 179.07 → 174.28 kB (budget 180).
- Gap: the 170 kB target is not met. About 148 kB is the shared framework of every route; the rest is mostly react-hook-form and the form itself, which the first paint needs. Deferring them delays hydration or shifts layout.

## STORY-CAND-01-3 «Резюме» block on the candidate card — 2026-12-16

- New `GET /api/v1/candidates/{candidateId}/files` (read scope + `candidate.file.read`, 404 outside it): ready CV versions, current first, `canUpload`, and the sanitized original file name (D169). No URL and no storage key.
- UI: upload by button or drop (direct signed PUT), version list, «Завантажити» and lazy PDF preview with the URL minted on click, field errors, loading/empty/error states. The upload control shows only with `canUpload`. Candidate card initial JS 168.9 kB gzip (limit 180).
- CSP: `connect-src` and `frame-src` now include the Supabase origin (needed for the signed upload and the preview); security review needed.
- Download names: the signed URL now encodes the name once, so Storage sends `filename` (ASCII, percent-encoded) and `filename*=UTF-8''` (RFC 6266); a non-ASCII name saves as is.
- Security review of the branch: APPROVED, no blocking findings. `SUPABASE_URL` must be set in every Vercel environment, else CSP blocks upload and preview.
- Deferred to Phase 5 (D170): STORY-CAND-01-3 «scripting off» is not enforced. The preview stays a cross-origin iframe with a 60 s signed URL; fix there with CSP `sandbox` on the signed response or pdf.js with `enableScripting: false`. A bare `sandbox` attribute breaks the Chrome, Firefox and Safari PDF viewers.
- Gaps: attachments and photo UI are out of scope; copy other than the story strings is proposed.

## CAND-01-1/02-2 form gaps: add to vacancy after save, exact duplicate before the panel — 2026-12-15

- After-save step: «Додати до вакансії» next to «Відкрити картку» (D165, C4 delivered). A lazy dialog (`components/applications/add-to-vacancy-dialog.tsx`, load-failure toast) lists OPEN vacancies of the candidate's vertical from `GET /api/v1/vacancies` (search from 3 characters, «Показати ще», urgent rows highlighted) and adds through `POST /api/v1/applications` with an Idempotency-Key (kept on a lost connection). Success opens the card; 409 in-group refreshes the list; not-open, forbidden and gone close the dialog.
- The add hook is generic now (`use-add-application.ts`, `lib/application-add.ts`); the vacancy pool picker is a thin wrapper over it. The pool search box uses `CANDIDATE_SEARCH_MAX` (100) instead of 200.
- Exact duplicate before the panel: `POST /api/v1/candidates/possible-duplicates` also answers `exact` (`VISIBLE` with the id, or neutral `HIDDEN`) for the four exact keys (telegram added to the lookup). Same slot accounting, daily hidden cap and `candidate.duplicate_blocked` audit as create; the form shows the refusal and never the partial panel. A create still enforces the block server-side.
- The picker asks `GET /vacancies?vertical=&status=OPEN&addable=true`: one query on `vacancyWorkWhere` plus the `application.create` grant of the vertical (same predicate as `POST /applications`), so every row can be added.
- Tests: integration (addable filter per role, hidden probe slot kept/released/429 at the cap, exact visible/hidden/none, edited candidate, audit), unit (schema, request, submit order), DOM (dialog states and failures), E2E (after-save step, chunk failure, exact beats similar name), Postman (two exact cases).
- Gaps: no owner chooser in the picker (400 `OWNER_NOT_ELIGIBLE` shows a message); «Подати на посаду» not offered.

## STORY-UI-01-1 KPI row on «Головна» — 2026-12-15

- New page `/home` («Головна», D145): only the KPI row, no deltas, no period selector; start pages unchanged (`landing: false`); Finance and roles without `application.read` get 404. `GET /api/v1/dashboard/kpi`, one SQL statement with four scalar subselects, RSC prefetch + hydration.
- Tiles (D155): «Кандидати» = distinct people with a visible active application; «Відкриті вакансії» = visible OPEN; «На співбесідах» = unique people with a visible application at TL_INTERVIEW (D168); «Вийшли на роботу» = visible applications that entered PROBATION in the current Kyiv month (from `application.stage_changed` events). A tile without the read grant is omitted. «Середній час найму» is absent (Phase 4).
- Plan test at PERF-01 volume, no new index or migration: Admin 73 ms / 15 344 buffers, Head Recruiter 36 / 49 125, Head Recruiter of two verticals 77 / 89 884, Recruiter 64 / 26 419, Head HR 51 / 23 945, HR 43 / 23 945, Team Lead 39 / 73 820 (budget 150 ms). The candidates tile dominates (~36 ms).
- Counts of every role are compared with hand-written SQL; month boundaries are tested in Europe/Kyiv; Finance, aal1 Admin and a user without roles are denied.
- Nav: «Головна» is the first item. Admin mobile bar is «Головна», «Вакансії», «Кандидати» + «Ще» (Профіль, Налаштування): owner decision D167.
- `/home` initial JS 148.3 kB gzip (limit 180). Screenshots `109-*` in phase-2; sidebar changed in the profile, settings-denied and navigation PNGs, which were recaptured.
- Gaps: «Кандидати» has no equal list filter, so it is not a link; the live count is not a PERF-05 aggregate.

## CAND-03-3 propose from the pool on the vacancy card — 2026-12-15

- `POST /api/v1/vacancies/{vacancyId}/pool-candidates` (search text and cursor in the body, B-6): one SQL query, 20 per page, newest activity first; candidates of the vacancy vertical inside `candidateReadWhere` and `candidatePoolVisibleWhere` that are in the pool by the D160 rule (`inTalentPool`, now exported from the candidate repository). 403 for a reader who may not add (D53 read-only Recruiter, HR, Head HR, TL of the vacancy), 404 out of scope and for Finance, 409 `VACANCY_NOT_OPEN`, 400 `SEARCH_QUERY_TOO_SHORT`, 429 on the search limit.
- The add action reuses `POST /api/v1/applications` (D142, D148, Idempotency-Key). One predicate `mayAddToVacancy` (`server/services/shared/vacancy-add-access.ts`) serves the picker, the new detail flag `canProposeFromPool` and `createApplication`.
- UI: «Запропонувати з резерву» in the «Кандидати» header, lazy dialog (chunk failure toast), debounced server search from 3 characters, «Показати ще», the dialog stays open after an add; the card list, counts, history, detail and candidate lists are invalidated; a 409 in-group race refreshes the picker. Vacancy card route 165.86 kB gzip (limit 180).
- Plan test at PERF-01 volume: 3.6–9.3 ms and under 3 400 buffers for Head Recruiter and Recruiter, with and without a search.
- Gaps: no owner chooser in the picker — when the sourcer and the candidate owner are both ineligible the server asks for an explicit owner (400 `OWNER_NOT_ELIGIBLE`) and the picker shows a message; no browser E2E of the add itself (it would change the shared seed; unit and integration tests cover it); the detail read does one more query when the vacancy is open and the viewer holds the add right.

## CAND-06-1 transfer a candidate to another vertical — 2026-12-15

- `POST /api/v1/candidates/{candidateId}/transfer` (STORY-CAND-06-1, D50, D144, D148): Admin at aal2, Head Recruiter of the current vertical, Head HR of the current vertical when the candidate reached Polygraph there (scope `V≥P`, a live application with `max_stage_reached ≥ POLYGRAPH`). Body `expectedVersion`, `toVerticalId`, `newOwnerId`, mandatory multi-line `reason`; `Idempotency-Key` replay checks the current rights again. No UI (readiness row 21).
- One transaction under the candidate lock: vertical and owner change (sourcer unchanged, version +1), one `candidate_vertical_transfer` row, `candidate.vertical_transferred` stamped with the target vertical (reason in `entity_event_pii`) and one audit row. The event type joins `EVENT_PAYLOADS` (`fromVerticalId`, `toVerticalId`, `newOwnerId`).
- Refusals: 403 Recruiter, HR and Team Lead; 404 Finance, the target vertical's heads, a Head HR before Polygraph; 401 `MFA_REQUIRED` for Admin at aal1; 400 same vertical, unknown vertical and `OWNER_NOT_ELIGIBLE` (the one `isEligibleSourcer` predicate); 409 `STALE_STATE` and `CANDIDATE_HAS_ACTIVE_APPLICATIONS`.
- Migration `0033_candidate_transfer`: grants only (`INSERT` on `candidate_vertical_transfer`, `UPDATE (vertical_id, owner_id)` on `candidate`); the append-only trigger and the active-application guard from 0017 stay. Two grant-pinning tests were updated.
- Gaps: the transfer dialog and the owner picker for Head HR (ADR-021 N-11: `id` and `name` of active Recruiters and Head Recruiters of the target vertical) are not built; the reason is stored but no reader renders it yet (ADR-021 N-2: Admin and heads of the new vertical); the D148 owner default for the next application is covered by the existing `chooseApplicationOwner` tests only.

## PERF-02 vacancy application list for a Recruiter — 2026-12-14

- Causes: the correlated candidate-vertical subquery made the planner expect 86 rows instead of 3751, so it sorted the whole set; candidate visibility hashed all of the caller's applications to label 26 rows.
- Fix, no index or migration: the page is picked in a subquery joined to `candidate`; visibility uses `candidateRowReadWhere` (per-row lookup). `candidateReadWhere` and the candidate list SQL are unchanged: the per-row form took 490 ms on the two-vertical Recruiter list.
- 5 000 applications on one vacancy, Recruiter: active page 28 ms / 33 534 shared buffers before, 0.2 ms / 309 after; closed 10 ms / 2 584 before, 0.2 ms / 402 after. Old and new visibility are compared for every role in `vacancies-applications-scope-equivalence.test.ts`.
- Roles dialog and invite dialog at 390 px: the role matrix fits without horizontal scroll (up to three verticals) and keeps its row borders; desktop is unchanged.

## VAC-04-5 application events in the vacancy history — 2026-12-14

- One «Історія» block on the vacancy card: `vacancy.*` events (allowlist and readers of `docs/security/review-d137-history-values.md`) plus `application.created`, `application.stage_changed` and `application.owner_reassigned`. API: `GET /api/v1/vacancies/{id}/history`, one cursor query on `(occurred_at, id)`; the application predicate is in SQL and equals the one of the candidate rows. No migration.
- Team Lead and HR see events only of applications that reached their stage floor; for such an application they see all its stage changes, as on the candidate card.
- Candidate names resolve at read time; deleted, merged-away and unreadable candidates have no name and no link.
- No vacancy history existed before this slice (only the candidate history); the feed component is now shared by both.
- Plan test at PERF-01 volume: under 50 ms for Head Recruiter and Recruiter. Card route 165.59 kB gzip (limit 180).
- `application.owner_reassigned` (ROLE-06-2) is shown as a bare sentence with the candidate link, as on the candidate card; an unlisted type never reaches the feed.
- Gaps: no history filters («Усі / Етапи / Поля» of the wireframe, not in the story); `vacancy.cloned` is outside the D137 allowlist; the D137 value display still needs its independent security review.

## CAND-DEL-1 delete a candidate — 2026-12-14

- `POST /api/v1/candidates/{candidateId}/delete` (STORY-CAND-DEL-1, D65, D158): Head Recruiter of the vertical and Admin at aal2; mandatory multi-line reason kept in the purgeable places only; `expectedVersion`; `Idempotency-Key` replay checks the current rights again. An active application gives 409 `CANDIDATE_HAS_ACTIVE_APPLICATIONS`, checked under the candidate lock. No migration.
- The card shows «Видалити» by the server permission (`canDelete`); after success the list opens with the same filters. Vacancy rows show no name and no link for the deleted record; stage counters do not change.
- Gap: restore and the Deleted archive are Phase 5.

## ROLE-06-2 applications are open work — 2026-12-14

- `GET /api/v1/users/{userId}/open-applications` (first 50 by age, total, eligible replacements) and `POST /api/v1/applications/reassign-owner` (1–50 items, one transaction, Idempotency-Key): owner only, `sourcer_id` never, version +1, event `application.owner_reassigned {from,to}`, reason on the purgeable side row and in the audit. Admin and the Head Recruiter of the vertical; self-benefit refused.
- Deactivation, role removal and reactivation with fewer roles are refused by the server while an active application is owned (`server/repositories/open-work.ts`). Add-to-vacancy and reassignment serialise with them on the user row; lock order candidate (`FOR NO KEY UPDATE`, sorted) then application.
- UI: section «Кандидатури» in the Admin deactivation dialog and role dialog; the action stays disabled while the list is not empty.
- Migration 0032: `GRANT UPDATE (owner_id)` only.
- With the vacancy delete: reassignment takes candidate then application, a subsequence of candidates → vacancy → applications; an owner change after the delete preview gives 409 `STALE_STATE`. The open-work list hides the name of a candidate the caller may not read and keeps the row.
- Gap: no Head Recruiter UI for changing the application owner (API only).

## PR55 reconciliation and verification — 2026-12-14

- Main `d085a887` is true-merged into PR55; candidate merge, D161 and global search stay present. The two Team Lead API reads use the Team Lead's own V-0001. Candidate-card and vacancy read access closes on verified `/me` actor or grant changes and session loss.
- Added: per-stage row/count parity for a Head Recruiter; Team Lead phone captures (light, dark) of the candidates section, no layout defect found.
- Local, own isolated stack: six vacancy and application integration files pass; Newman 899 requests / 5210 assertions, 0 failed; `perf:size` passes; vacancy card and candidate E2E pass on desktop and mobile. In one full desktop batch five list assertions saw vacancies that parallel create specs had just added; the two files pass alone (76/76).
- After PR54 (0030) merged: main `595ff058` is merged in, and 0031 is regenerated on the 0030 snapshot (same SQL, `when` above 0030).

## VAC-04-3 + VIS-03-1 candidates on the vacancy card — 2026-12-13

- The vacancy card shows stage counts (mini-funnel) and the candidates the viewer may open, with «Активні / Завершені» tabs in the URL, cursor paging and empty, error and retry states. API: `GET /api/v1/vacancies/{id}/applications` and `/stage-counts`. A Recruiter reads a vacancy that holds an application he owns (D53, D157); the sourcer alone does not.
- Fixed before merge: the D53 read also let such a Recruiter add candidates to that vacancy (`POST /applications` answered 201). `vacancyWorkWhere` keeps the read without the D53 arm and the create answers 403. Clone stays allowed by VAC-05-1 (read the source, create in the vertical).
- Migration `0031_vacancy_application_activity` (partial index `(vacancy_id, last_activity_at DESC, id DESC)`). Plan test at 5 000 applications on one vacancy: a broad reader walks 26 rows instead of reading and sorting all of them (0.2 ms instead of 18 ms). For a scoped Recruiter the planner may still sort; the test checks the time budget only.
- `/vacancies/[vacancyId]` initial JS 167.02 kB gzip (limit 180); `/candidates` 178.47 kB, candidate card 176.91 kB.

## ARCH-03-1 delete a vacancy with active applications — 2026-12-13

- D163/D164 (owner 2026-12-13): history past `NEW` blocks the delete; any application change after the preview, also hidden, gives 409 `STALE_STATE`. The preview returns a sealed `baseline` of every retained application; the delete locks the candidates of all of them, then the vacancy, then the applications, with no automatic retry. Real `mergeCandidates` races cover both orders against delete and close.
- STORY-ARCH-03-1 (ARCH-03, D13, D152, D153, D158): «Видалити…» on the vacancy card and list preview; one choice for all («У кадровий резерв» or «Відхилити з причиною») or per application; one transaction with locks candidates → vacancy → applications; `VACANCY_DELETED` system reason (migration `0030`, not offered in forms).
- A Recruiter decides only their own applications; readable ones they do not own are read-only and go to the pool; unreadable ones go to the pool with no count shown.
- Tests: integration for service, concurrency and close; unit for plan, authz and dialog; E2E `vacancy-delete.spec.ts` (desktop and phone); Newman cases; screenshots `97-*`.
- Gap: the close write runs per application (about 7 statements each) inside one transaction, so a vacancy with very many applications deletes slowly.
- Gap: the baseline has no lifetime of its own; it stays valid while no application of the vacancy changes.

## C6b merge duplicates API — 2026-12-13

- `POST /api/v1/candidates/{candidateId}/merge` (STORY-CAND-02-3, CAND-02, D143, D156): path id is the duplicate B, body `intoCandidateId` the earlier-created A (never swapped; a tie on `created_at` goes to the lower id), `expectedVersion` (B), `intoExpectedVersion` (A), mandatory multi-line `reason` (500), required `Idempotency-Key`. Admin at aal2 and Head Recruiter of the vertical; Admin aal1 401, other roles 403, Finance and out-of-scope 404.
- Codes (owner answers 2026-12-08): 409 `MERGE_CROSS_VERTICAL` (Admin too), 400 `MERGE_TARGET_NOT_OLDER`, 400 `MERGE_SAME_CANDIDATE`, 409 `MERGE_ACTIVE_SAME_GROUP` (active + active, same position), 409 `STALE_STATE`, B or A merged/deleted 404. Both rows locked `FOR NO KEY UPDATE` in id order; separate-connection tests (A→B vs B→A, two losers into one winner, chain, same key) show no deadlock.
- One transaction: all applications of B (also closed and deleted) move to A with version +1, vacancy stage counters unchanged; CV and attachment versions of both numbered per kind by upload date; records merged into B are re-pointed to A; B soft-deleted with `merged_into_id`, reason in `delete_reason`; A version +1 and `last_activity_at` = the later of the two; `candidate.merged` on both (reason only in the B side row) and two audit rows. The winner history shows its own merge event once (the event of B is hidden from the winner timeline).
- Migration 0029: column-level UPDATE grants only (candidate merge columns, application candidate_id/version/updated_at, candidate_file candidate_id/version).
- Former-employee flag (D161, owner 2026-12-09): when B has the flag and A does not, the merge sets it on A with the leave date of B in the same transaction (`candidate.flag_set` event and audit as in the flag endpoint, audit details `cause: MERGE`).
- Closed applications that kept the vertical of an earlier transfer (D143) may change `candidate_id`: migration 0029 relaxes `application_candidate_vertical` for closed stages only; active ones stay enforced.
- Merge vs CV upload: `completeUpload` locks the candidate `FOR NO KEY UPDATE` with the read scope before the file row and re-checks the file owner (a merged-away record answers 404); the merge takes the `candidate_file` advisory locks of both ids in id order. Tests: deterministic wait on a held merge lock, plus a race loop; merge vs concurrent edit of A or B.
- Open for purge and pending uploads: they must follow `candidate_file.candidate_id`, never `file_object.owner_id` (a moved file keeps B as `owner_id`; a pending upload created for B before the merge stays tied to B and completes with 404). `candidate_file.candidate_id` has no DB guard beyond the column grants, so any later writer must go through the merge service.
- Merge vs close: close first, the closed application moves to A; merge first, the close answers 409 `STALE_STATE`. A photo stays on the record it was uploaded to.
- Repeated request (D162): the same `Idempotency-Key` within 24 h writes nothing, re-checks the current rights and returns the current card of A, or 404 when A is merged away or deleted.
- Gaps: the photo of B is not carried to A; no UI; Newman cases cover refusals only.

## D160 hired candidate is not reserve — 2026-12-09

- Owner decision D160 (CAND-03, STORY-CAND-03-2): a candidate whose latest application ended `PROBATION_PASSED` is no longer «Резерв» and is not listed under «Лише резерв». `PROBATION_FAILED`, `REJECTED` and `WITHDRAWN` stay in the pool; a newer ended application returns the candidate to the pool, a soft-deleted one is ignored.
- One predicate `inTalentPool` in `candidateListQuery` and the card query drives the filter and both status labels: two anti-joins (no active application, latest non-deleted application not passed) instead of an `or`, which the planner could not turn into anti-joins. No migration; the plan test keeps `application_active_in_group_uq` and the 150 ms budget for the pool filter.
- Tests: pool and list integration suites updated, plan test mirrors the new predicate. OpenAPI description of `poolOnly` updated. The «Резерв» badge of Ольга Ковальчук leaves the `60-*` list screenshots (Admin, Head Recruiter, Recruiter; re-captured on an isolated stack, 12 PNGs in `phase-2` and `latest`): her row now reads «Немає доступних кандидатур» because the list chips show active applications only. Open UX question for the owner: show a passed-probation chip for a hired candidate. The probation day count in the list uses the wall clock, so the Ігор Бондаренко line in these PNGs changes every day (pre-existing).

## PR51 global search (Ctrl+K) — 2026-12-13

- STORY-UI-03-1: candidate and vacancy search stays scoped by server authorization; the query text stays in the POST body. Private results end with the actor and scope lifetime.
- The palette loads lazily. Pending = spinner and `aria-busy` on the header trigger plus polite text; failure = non-modal alert with close and reload. The shell loads no Radix Dialog eagerly.
- Every route is under its PERF-04 cap; `/candidates` is 179.71 kB gzip.
- Gap: the 174 kB goal for list and card is main's baseline, not this change. It is a separate slice after PR51 merges.

## C5a talent pool rule proven — 2026-12-08

- STORY-CAND-03-2: the server rule and the UI were already built in C1 (`candidatePoolVisibleWhere` + `not exists` over active stages in `candidateListQuery`, `poolOnly` 400 for roles without pool status, «Лише резерв» in the toolbar and the phone sheet). No migration: the probe uses the partial unique index `application_active_in_group_uq` (plan-tested at PERF-01 volume in `candidates-plans.test.ts`). This slice adds the missing proof.
- Integration `candidates-pool.test.ts` (19 tests): the filter equals the rows marked «Резерв» for Admin, Head Recruiter, both Recruiters and the Крипто Recruiter; a Recruiter never gets another recruiter’s pool; Head Recruiter is limited to his vertical; ended (WITHDRAWN) and soft-deleted applications leave the candidate in the pool; adding to a vacancy (`createApplication`) removes her and ending the application returns her; an inactive owner is still listed with `isActive: false` for Head Recruiter and Admin; 120 pool rows page 50/50/20 without gap; HR, Head HR, Team Lead get 400 `poolOnly/not_available`; Finance 404. Mutation check: dropping the `not exists` clause fails 7 tests. The shared `candidate-context.ts` replaces the copy in `candidates-list.test.ts`.
- Postman: 4 cases (HR refused, Head Recruiter pool, Крипто Recruiter pool, Finance 404); collection regenerated, OpenAPI unchanged.
- E2E `candidates-list.spec.ts`: for Admin, Head Recruiter and both Recruiters the filter shows exactly the API rows, sets and clears `pool=1`, restores the list; a shared `pool=1` link and a no-match filter; negatives for Recruiter and Head Recruiter. New shot `68-admin-candidates-pool-only` (desktop and phone, light and dark) and gallery entry.

## CARD-11 card entry and PERF-TRIM — 2026-12-08

- List rows and phone cards open `/candidates/<id>` through the name link (stretched link, one interactive element per row, no prefetch, Enter and new-tab work); the URL carries the page filters only (no `q`, no cursor). The card has «Назад до кандидатів» to `/candidates` with those filters; the card loading state renders the same frame. Phone cards got a chevron. Initials only (D141).
- Link helpers live in `lib/candidate-card-link.ts`, not `candidate-card-location.ts`: that file imports the card zod schemas and pulled about 30 kB gzip into the list.
- Toolbar: «Скинути фільтри» is a reserved slot in the toolbar row (search basis 8rem, selects 8rem, slot 8.5rem), so 1440 keeps one row with every filter active; E2E asserts the toolbar height does not change. Count copy: «Показано: N кандидат/кандидати/кандидатів».
- Bundle: `next.config.ts` app-core group now also holds the TanStack hydration modules and five small shared modules that were duplicated across chunks (about 20 kB source). `/candidates` 179.66 → 178.01 kB gzip, card 177.49 → 176.78. The 8 kB target is not met: the remaining cut is TanStack virtual-core (10.2 kB) and the shell layout (8.5 kB). Lazy-loading the virtualizer would replace the natural server rows when windowing starts, which breaks the B1b-1 contract (same nodes); it needs an owner decision. Comments stripped from `next.config.ts` (owner rule); the reasons are here.

## C1-R2-F candidate list polish — 2026-12-08

- Design review fixes on `tolkyu/c1-list-polish`: one-row desktop toolbar (search, five filters, «Лише резерв»), phone «Фільтри (n)» sheet (lazy, own Suspense), compact phone card meta, fixed «Резерв» badge, one tag plus «+N», one-line truncated vacancy, tabular dates, ICU plural counter, search-minimum hint with reserved space, rate-limit title and wait hint, «Не вдалося завантажити кандидатів», one NotFound panel with the way home.
- Root causes: opening the lazy sheet suspended the page-level boundary, which hid the view and ran the access cleanup, so the list and the options were purged and re-read (own `Suspense` per lazy part fixes it); the review's «3 filters» shots were owner/vertical selects vanishing while the purged options re-read (layout is now latched).
- «Лише резерв» shows only for roles with `candidate.read` scope GLOBAL, VERTICAL or OWN (`canSeeCandidatePool`); StageChip keeps dot plus icon (design-system chip contract, shared with the stepper).
- `/candidates` initial JS 184.1 → 179.49 kB gzip (limit 180, headroom 0.5 kB); `/candidates/[candidateId]` 177.4 kB unchanged by this slice.
- 66 candidate PNGs (6 roles list, loading, empty scope, filtered empty, rate limit, error, options error, too short, pager, sheet, closed, finance 404; light and dark, desktop and phone; theme pinned). B1b hydration harness not rerun: it needs a coordinator GO pinned to the old source hashes.

## C1-R2-B1b-1 virtualizer and CARD-T0/01 integrated — 2026-12-07

- B1b-1 `95fe07a`: one persistent window virtualizer (all rows ≤100, overscan 8 above), keyed measured rows, generation reset, spacers colSpan 4/6, root-width-only observer. Review requested 2 anchor fixes (stale scrollOffset; anchor above the list); fixed with mutation-proven tests. Harness: 150/300 rows keep 12–26 DOM rows, End reaches the last row, breakpoint anchor ≤0.5 px with variable heights, overflow-anchor none, 0 shift, idle 0 rAF. 278 candidate unit tests.
- Codex CARD-T0 (declarative jsdom unit-card project, collection unchanged plus 109) and CARD-01 (safe card links/selection helpers) `8ed8cb4`, independent review APPROVED after one repair. Card plan `61de506` (CARD-T0..11) merged as docs.
- Owner rule 2026-12-07: no comments in code. C2a create API is in PR36 (CI rerun after gitleaks false positive and expected 0018 test updates).

## C1-R2-B1b-0 runtime-proven, C0 helper integrated; Claude coordinates — 2026-12-06

- Phase 2 backlog readiness 2026-12-06: 26 stories audited, Q-200..Q-208 and listed defaults decided by owner (D151–D158); all remaining Phase 2 stories ready except BONUS-05-1 (Phase 4). PR35 merged `4e6de97`.
- B1b-0 `8c52092` integrated: controlled native SSR→hydrate harness proves 0 px component shift, node identity, pruning, 4/6 columns, D151 widths (all 6 columns from about 1320 px), origin tracking ≤2 frames and idle 0 rAF (event-driven bursts). Harness found and fixed tag overflow and the Джерело width. Independent post-gate review APPROVED; notes fixed. Real-route CLS/LCP/INP and bundle remain later gates.
- C0 return-path helper `cf38ff4` integrated: pure, open-redirect-safe; independent review APPROVED; 73 tests. No callers yet. Owner made Claude coordinator again; Codex runs assigned lanes.

## C1-R2-C0 — bounded return-path design complete — 2026-12-06

- Sol High architect verified owning parser/redirect/persistence sources and defined a pure `canonicalCandidateReturnPath(string): string | null`, exact list-root matching, reused filter serialization and once-only query decoding. Full original input must reach existing safeNextPath first; caller fallback remains unchanged.
- Next implementation owns one new helper and test file only (≤400 combined lines); no actual auth/middleware/storage/route wiring. Pool syntax survives pre-auth; verified route/API scope still owns hidden-pool removal. [Contract and gates](architecture/c1-ui-r2c-return-plan.md).
- Source inspection only; no tests/runtime or privacy-in-live-callers acceptance. Claude's independent controlled-runtime harness preparation continues in parallel; native build/browser GO remains separate.

## C1-R2-B1b-0 — bootstrap source integrated; runtime open — 2026-12-06

- Claude's `374a6da` integrated conflict-free as `f88a5e3`; list/hook/test remain byte-identical. Engineer 17 mounted/static gates PASS, independent critical code/design APPROVED, security PASS, source-performance no blocker and QA two distinct proofs PASS first attempt. No integration suite repetition. [Evidence](c1-ui-recovery-r2b1b0.md).
- The CSS-responsive real-data bootstrap is complete at source level. Native columns/activity fit, hydration no-new-shift, rAF tracker cost, bundle/route budgets and whole-screen/access acceptance remain open. An isolated exact-source harness must be prepared/reviewed before root runtime GO; no route/server/DB exposure.
- Parallel feedback widgets remain accepted. Next: controlled native proof for the bootstrap plus independent return-path design; full virtual spacing remains gated.
- Phase 7 non-UI wording debt (D126): the optional missing-matchMedia comment should describe compatibility policy rather than jsdom when touched. No UI defect or behavior waiver is deferred by this item.

## C1-R2-B2a — error/pager widgets integrated, unexposed — 2026-12-06

- Engineer branch `f6425f8` fast-forwarded into recovery without conflicts: 80 production lines, 22 real-provider mounted cases and focused static gates PASS. Independent code/source UI-QA APPROVED with no findings; root verified reviewed hashes and exact source identity. No passing suites repeated.
- Typed 429 feedback, safe generic errors, loaded-count ICU/status, conditional pending controls and current callbacks are complete as supplied-only widgets. No list, skeleton, view/route, API/provider or shared primitive change. [Evidence](c1-ui-recovery-r2b2a.md).
- Claude's separate bootstrap `374a6da` has independent code/design and source-performance approval; security/QA/native geometry/hydration/tracker cost/bundle gates remain open. No runtime GO, candidate exposure, PR or whole-C1 acceptance.

## C1-R2-B1b — plan repaired after independent review — 2026-12-06

- Claude's source-only review found four blocking plan risks: count-threshold remount/cache loss, underspecified scroll origin, auto-layout column instability and desktop-first mobile hydration. No runtime failure was claimed or reproduced.
- Focused Sol High architecture validation selected persistent virtualization, CSS-responsive real-data SSR bootstrap with hidden-tree pruning, visible-node-only measurement and fixed header widths with synchronized 4/6-column spacers. The first implementation slice proves bootstrap/layout before full virtual spacing; current cells/head/shared hooks stay unchanged.
- Added append anchoring, upstream layout movement, hydration DOM identity/no new shift, generation/shrink/reorder and End-key pager gates. Existing PERF-03 thresholds retained; mobile CLS <0.1 does not waive component hydration stability. Frame-tracker cost and native table geometry remain unmeasured. [Revised plan](architecture/c1-ui-r2b-list-plan.md).
- Main `028e067` is green; M8-C's exact code merge `8dca2e1` passed all 13 pre/post hosted checks. C1 remains unexposed; only bounded isolated bootstrap work may follow this plan, with root-owned reviews/runtime GO and merges.

## C1-R2-B1a — scoped cells and stage icons complete, unexposed — 2026-12-06

- Recovered candidate identity/application/owner/source/tag cells, six native column headers and stage chips. Only supplied DTO fields render; no hidden contacts/counts, selection, navigation or route exposure.
- Engineer 35 mounted tests/static checks PASS. Independent review found missing required stage icons: 11 regression failures before repair1, 11 focused PASS after; 24 unchanged cases not repeated. Final critical code/design review APPROVED, independent security three SSR/DOM proofs PASS and QA three distinct mounted transition/semantic proofs PASS.
- Root verified final hashes; build/browser/server authorization remain separate. Added the bounded measured-list plan; original nonvirtualized WIP is not accepted as the final list. [Evidence](c1-ui-recovery-r2b1a.md), [next list plan](architecture/c1-ui-r2b-list-plan.md). M8-C merged separately as `8dca2e1` after all 13 hosted checks; post-merge main verification remains pending.

## C1-R2-B0 — scoped filter renderer complete, unexposed — 2026-12-06

- Recovered callback-only candidate filters and additive Ukrainian namespace: 312 production lines. Shared controls/constants retained; hidden pool and permission-specific search hint, scoped options and unavailable values checked. No route/navigation/provider/API exposure.
- Engineer 12 mounted tests/typegen/typecheck/focused lint/format PASS; independent critical code review APPROVED, security four SSR/DOM proofs PASS, QA three distinct mounted transitions PASS, 67-message translation proof PASS. Root verified reviewed hashes. No passing suites repeated; no build/browser/DB run for this unexposed renderer.
- Conflict-free main sync `12557fd` retains A/B M8 delivery. M8-C PR33 full hosted CI is separate; max two open PRs retained. Next bounded cells/head/stage-chip recovery and later virtualized list/access integration. [Evidence and limits](c1-ui-recovery-r2b0.md).

## C3b candidate photo API and files-cleanup cron — 2026-12-08

- Photo API only, no UI [CAND-01-4, D57, D141, D159, ADR-021 §Photo]: `POST /files/upload-intents` (`purpose: 'photo'`, JPEG/PNG/WebP ≤ 2 MiB, `expectedVersion`), `POST /files/{id}/complete` (magic bytes, `sharp` re-encode: 40 MP limit, orientation applied, ≤ 1024 px, metadata dropped, new READY row, link, version +1; stale version → 409 and the upload is removed), `GET /files/{id}/url` (60 s, no audit on success, 60/min then 429 + one `DENIED` row per window), `DELETE /candidates/{id}/photo?expectedVersion=`. Events `candidate.photo_set` / `candidate.photo_removed`, audit with Ukrainian labels.
- Migration `0028_candidate_photo`: `photo` bucket in `file_object` CHECKs (2 MiB, JPEG/PNG/WebP), `expected_version`, cleanup index for `REJECTED`, trigger `candidate_photo_guard`, `GRANT UPDATE (photo_file_id)`. Private bucket `photo` (2 MiB, JPEG/PNG/WebP) in `supabase/config.toml`; `pnpm storage:ensure` now configures `cv` and `photo` (hosted: run it once per environment).
- `/api/cron/files-cleanup` (first cron; `Authorization: Bearer $CRON_SECRET`, else 404; `job_run` claim per Kyiv day, retry on FAILED or expired lease): `PENDING` older than 2 h → `PURGED`, objects of `PURGED`/`REJECTED` removed, never `READY`. `vercel.json` cron `0 3 * * *`. Hosted: set `CRON_SECRET` (≥ 32 chars) in every Vercel environment.
- Tests: unit 66 (photo rules, re-encode, cron auth, route), integration 87 photo + 12 cleanup, `database` grants/index/trigger ACL, 10 Newman refusal cases. Errata in ADR-021 §Photo and ADR-004.
- Gaps (Low): the card DTO field `photo: { fileId } | null` and the avatar/upload UI arrive with the card slice; an object stays without a row if the commit fails after the clean copy was stored and its removal also fails; object `Cache-Control` is `max-age=60` (no `private`, supabase-js limit); `files-cleanup` does not yet alert on a FAILED run (ADR-004 monitoring).
- Security review of PR 48 (merge approved, fixes applied): `files-cleanup` checks the time budget per object and stops the batch at the first `StorageUnavailableError`; `completePhoto` re-reads `photo_file_id` before removing the clean object after an uncertain commit and keeps the object when the photo is live or the re-read fails; the pixel limit is 25 MP (`PHOTO_MAX_PIXELS`).
- Open items for later slices: re-uploading a photo after its removal leaves the older retired object until the cleanup cron reaches it (orphan window); the card slice must read the photo through `candidateFileScopes` or add a scope-equality test; the UI slice must add the exact Supabase storage origin to CSP `img-src`; purge must retire the photo before it removes the candidate.

## C4b close a mistaken application at NEW API — 2026-12-08

- `POST /api/v1/applications/{applicationId}/reject` and `/withdraw` [CAND-03-4, D142, T23, T24]: state machine `NEW → REJECTED | WITHDRAWN` (any other stage 409 `INVALID_TRANSITION`), write order of ADR-021 B-3 (no grant 403 → scoped 404 → owner-only write 403 → body and reason 400 → `expectedVersion` 409 `STALE_STATE` → CAS), candidate then application row locks, `vacancy_stage_count` NEW −1 and target +1 in the same transaction, `application.stage_changed` with the comment only in `entity_event_pii`, audit, idempotency key, 30 candidate writes per user per minute.
- ADR-021 B-5 implemented: Recruiter write on an application is owner-only in `can()` and in `applicationWriteWhere`.
- Migration `0027`: column UPDATE grant on `application` for the closing columns; chained after 0026 with a journal `when` above every entry on main.
- Tests: unit (transitions, close rules, schemas, owner-only scope), integration 13 + 5 concurrency (two closes, close vs stage change, same key, close vs T01 with the SEC N-3 deadlock pin), 14 Newman refusal cases. No UI. Gaps: no success case in Newman (would change seeded counters); the closed-stage counters follow the recount, the vacancy card reads only active stages.
- Phase 3 items (security review of PR 47): done in p37-stage-guard: migration `0050` closed-stage trigger, `application.stage_changed` write check against the machine table, ADR-021 write order aligned with the code. ADR-021 condition C7 (candidate delete and merge vs a closable `NEW` application) is recorded in the errata table.

## C4a add candidate to vacancy API — 2026-12-08

- `POST /api/v1/applications` [CAND-03-1, D142, D148]: pipeline T01 (`server/domain/pipeline/`, one table) creates a `DIRECT` application at `NEW`; scoped candidate and vacancy reads under row locks (404), `can(application.create)` (403), owner rule and body (400), guards `VACANCY_NOT_OPEN` / `CANDIDATE_VERTICAL_MISMATCH` / `ACTIVE_APPLICATION_IN_GROUP` (409), idempotency key, event `application.created`, audit, candidate `last_activity_at`.
- Migration `0023`: `vacancy_stage_count` + backfill from live applications, grants (`application` INSERT, `stage_rank` EXECUTE, `candidate.last_activity_at` UPDATE). Counter `NEW` +1 in the same transaction; seeds recount. `0023` snapshot chains to the `0022` snapshot id.
- Tests: unit 24, integration 13 (new) plus `database` and `candidates-schema` updates, 11 Newman refusal cases. No UI. Gaps: no success case in Newman (would change seeded counts); T23/T24 and counter decrement are C4b.

## C3a CV upload API (PR 41) — 2026-12-08

- Upload intent, complete and signed read URL for candidate CVs (CAND-01-3, ADR-005, D29, D141), no UI. Migration `0024_cv_file_upload` (`candidate_file`), private `cv` bucket in `supabase/config.toml`. Complete refuses on a transient storage error (503) and never removes the object of a READY row.
- Gaps: `sha256` is not recorded (ranged reads never see the whole file, the etag is re-checked on every URL); no quarantine state after `FILE_CHANGED`; attachments; inline preview UI. Hosted: run `pnpm storage:ensure` once per environment before the first upload.

## VAC-05-2 clone follow-up — 2026-12-08

- Migration `0026_vacancy_cloned_from`: nullable self-FK `vacancy.cloned_from_vacancy_id` (ON DELETE SET NULL, CHECK `<> id`), set by the clone service; renumber if 0024/0025 land first.
- Draft cap race closed: one per-author advisory lock helper (`server/services/shared/draft-capacity.ts`) used by create and clone; two concurrent requests at cap-1 give one draft and one 409 (3 race tests, fail without the lock).
- Tests added: 429 write limit, non-assigned Recruiter on ON_HOLD/FILLED/CANCELLED source → 404, draft-cap 409 leaves no vacancy, idempotency or event row.
- UI: «Клонувати» on the vacancy card for authors (lazy chunk, one request per press, same Idempotency-Key on retry, toast + navigation to the draft); card route 167.78 kB gzip (budget 180).
- Local E2E on an isolated Supabase stack: all vacancy specs pass; one first-pass batch had parallel-run residue failures that passed on rerun. Full CI run is the gate. Screenshots `96-*` in phase-2.

## M8-C merged / C1 renderer recovery pushed — 2026-12-06

- PR33 merged as `8dca2e1` after exact final head `e940f7c` passed all 13 full hosted jobs in run `47631954168`, with no runtime skips. Post-merge main run `47667135974` also passed all 13 jobs on that exact merge SHA; root independently verified counts and conclusions.
- Independent audit confirmed accepted C source unchanged, exact 64-case union (63 PASS / 1 declared desktop touch-only SKIP, mobile counterpart PASS), three matching capture pairs and bounded loading parity/focus evidence. Local successful suites were not repeated. Historical pending statements in QA/source review are explicitly marked. [QA](qa-m8-c.md), [review](review-m8-c.md), [UX](ux/review-m8-c.md).
- Separate recovery branch `tolkyu/c1-ui-recovery` checkpoint `84d3f53` contains reviewed B0 filters/messages and B1a cells/head/stage icons. Engineer units, independent critical code/security/QA gates PASS; required-icon repair1 retained its 11 failing-before / 11 passing-after proof. No candidate route/list/view/nav exposure; virtualized list and access/search/server/browser gates remain open.
- Physical-phone/actual-zoom checks and hydration PR28's original CLS failure remain separate. No deployment, M9, Phase 3 or VAC-01-2 B advance.

## M8-C local acceptance complete / full hosted CI pending - 2026-12-06

- Source ebafdde / exact production artifact `kJ86yfHuK3V-MkUI_Ooa6`. Four serial whole-file/project batches: request desktop17PASS, content desktop14PASS/1declaredSKIP, request mobile17PASS, content mobile15PASS. Exact64unique=63PASS/1expected touch-only desktopSKIP; mobile counterpartPASS; zero failed/missing/unexpected/duplicate IDs, all exits0, no retries. No successful suite repeated.
- Actual loaded geometry and controlled real-component SSR parity PASS at320/390/720/1440; maximum delta0px against2px gate. Both mobile actions48px, desktop40px;20 real forward/reverse focus observations PASS, no horizontal overflow/page/HTTP errors/mutations. Script-free loading fixture has0script tags/requests; this is not an actual Suspense-transition or CLS claim.
- Three approved95 request PNGs captured (desktop light/dark, mobile light), exact matching latest copies, gallery regenerated. Independent ux-ui-designer Sol Medium opened all3 and returned PASS,0blocking findings. Actual browser zoom and physical phone remain unclaimed.
- Normal-Origin probe02 returned400 VALIDATION_FAILED, all8actors200, no renewal/reset/reseed. C-R1 product repair1 and Origin configuration repair1 PASS. Geometry harness repair1 PASS after causal JS-disabled RAF stall; originals preserved. No server/build/app changes during QA. PR33 publication/full13 hosted gates remain before merge; no M9/Phase3/deployment. [QA](qa-m8-c.md), [UX](ux/review-m8-c.md).

## M8-C R1 built / corrected runtime restart pending - 2026-12-06

- Old C geometry4/4 and20 focus checks PASS; matrix2PASS/2FAIL/60unrun retained. Both write failures map to CSRF; schema-invalid Origin3100 probe403 CSRF_FORBIDDEN, DB read-only probe PASS. Full startup variables are now required explicitly; no guard/client-Origin spoof.
- C-R1 source `ebafdde`: only request-loading buttons opt into48px, other skeleton defaults44px/md40 unchanged.31 units/static gates and18 default real-render comparisons PASS; focused source review APPROVED. Fresh isolated runtime artifact `kJ86yfHuK3V-MkUI_Ooa6` in `m8-request-runtime`, build/config/size0, request162.11kB gzip/180kB. Old owner server untouched.
- Same64 IDs prepared in separate R1 runner, old history/counters retained; controlled actual RequestLoading SSR versus loaded geometry must be within2px. Owner full-block restart pending, new manifest404 at00:26UTC, no corrected-target live QA/PNGs yet. PR33 draft CI `47586890607` passes non-runtime checks; no C/M8 acceptance.
- B post-merge main `47561906460` verified all13 SUCCESS. No repeated B170/A1276, deployment or M9/Phase3 advance. [C source review](review-m8-c.md), [QA](qa-m8-c.md).

## M8-B merged / M8-C runtime pending - 2026-12-05 (Codex)

- B PR32 merged as`e02f251` after all13 full hosted jobs SUCCESS on`76758d6`, run`47560412476`; post-merge main`47561906460` remains in progress. Local170/170 and independent six-image review complete; recorded synthetic bulk-replacement CLS limits unchanged. No deployment initiated.
- C synchronized merged main as`6299df8`; only PROGRESS conflict, both records kept. Complete runtime-input diff against built`0dc7e22` is empty, so combined artifact`DFu8T3DkqpeEbrYjP4Zcd` remains valid.59 units/static/build/size pass; request162.12kB gzip/180kB.
- C64 cases and guarded geometry/capture helpers prepared, unrun. Owner switch requested; live C manifest404 at19:52UTC, B still served. No alternate launch or owner-server stop. C draft/publication and actual runtime/three captures/UX/full hosted gates remain before M8 acceptance; physical phone/actual zoom remain unclaimed.

## Isolated M8-C request footer — 2026-12-05 (Codex)

- Branch `tolkyu/m8-request-actions`, source `78e99cb`, base/main `284d5d3`. Two local mobile footer heights44→48px, desktop40px and handlers unchanged.59 existing units/typegen/typecheck/lint/format PASS; root small-risk diff review PASS.
- One isolated production build/size PASS: artifact `gQKSYprxcBkbRA2LgDyr_`, request162.12kB gzip/180kB; all route caps PASS. No C server or post-fix runtime yet. Exact shared-screen inventory preparation is collection-only. [Checkpoint](m8-c-checkpoint.md), [visual finding](ux/review-m8-c.md).
- Separate B draft PR32 executes its own170-case matrix on owner-started artifact `hdkvuI4jsm-fYpZuz0us2`; C did not rebuild/restart B. A post-merge main CI `47531369354` verified all13 SUCCESS. No third PR, deployment or acceptance advance.
- Current combined C build at0dc7e22 PASS, artifactDFu8T3DkqpeEbrYjP4Zcd, request162.12kB and positions163.71kB gzip/180kB. Exact64-ID runner bound; owner manual switch requested, C manifest404 at last observation, no C runtime yet. B170/170 and six-image visual review now complete; Bfinalevidence76758d6/fullhostedgates remain separate.

## M8-B local gates complete / C combined ready - 2026-12-05 (Codex)

- Actual B170/170PASS across seven batches, zero missing/duplicate/failed/skipped cases; root independently reconciled raw IDs. Source/code/security,47 units/static/build/size and six-image independent visual gates PASS.72 geometry cases establish initial axe/44px targets/footer separation/focus reachability. No repeated successful A/B suite. [QA](qa-m8-b.md), [UX](ux/review-m8-b.md).
- Runtime B real SSR and post-hydration300 rows at390/768/1440 had no page/HTTP errors. Detached-SSR fixture418 and first harness timeout retained; second repair PASS, two-repair cap exhausted for that diagnostic. Synthetic7-to300 desktop shifts0.605642/0.461592 are explicitly not general CLS/capacity acceptance. Full hosted performance gate required. [Performance](perf/review-m8-b.md).
- C integrated B as8414b5b, checkpoint0dc7e22; only documentation conflict, reviewed product files unchanged. Fresh combined build/size PASS, artifactDFu8T3DkqpeEbrYjP4Zcd, request162.12kB gzip/180kB.64 cases prepared/unrun; owner manual switch requested after B runtime finished. B PR32 still needs latest/full hosted CI; no third PR or deployment.

## M8 resumed server verification — 2026-12-05 16:34 UTC (Codex)

- A post-merge main `284d5d3`, run `47531369354`: all13 hosted jobs SUCCESS. B draft `fd5a817`, run `47532311236`: static/secrets/tests/quality PASS; runtime jobs skipped by draft policy.
- Owner reported B started, but live build fingerprint still shows old A: A manifest200, B manifest404, public login A ID, PID18592. Asked for manual switch again; B170 cases remain unrun. No server stopped or alternate launch attempted.
- C source checkpoint `78e99cb` pushed separately: two mobile footer heights44→48px, desktop40 retained;59units/typecheck/lint/format PASS. Actual C build/runtime/E2E pending; collecting exact shared-screen inventory only. No acceptance or third PR.
- Update16:36UTC: owner switch now verified B manifest200/PID17328; root GO issued for exact170-case runtime matrix. Isolated C build/size also PASS, artifact `gQKSYprxcBkbRA2LgDyr_`, request162.12kB gzip/180kB. No C server/runtime yet.

## M8-A merged; M8-B combined build ready — 2026-12-05 (Codex)

- A PR31 merged as `284d5d3` after all13 full hosted jobs passed on `2dcacd2`, run `47529451783`. Post-merge main run `47531369354` is in progress; no deployment.
- B integrated main conflict-free as `5136687`, retaining its four product/test files unchanged. Fresh combined build/size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`. Source/code/security/performance review and47 focused units pass;170 browser cases are prepared and unrun against B.
- Owner manual switch from A to B is pending because automatic approval rejected server starts. Actual B runtime/visual gates, F10 and M8-C remain open. No repeated passing A suite or Phase3 advance. [B checkpoint](m8-b-checkpoint.md).
- B draft PR32 published at `79b4db8`; draft CI `47532031966` in progress. C inspection opened10 images and confirmed44px request-footer actions against48px policy. Isolated two-class repair active on `tolkyu/m8-request-actions`; built C runtime remains unrun. [C review](ux/review-m8-c.md).

## M8-A local QA complete — 2026-12-05 (Codex)

- Complete shared-screen union:1182PASS/94declaredconditionalSKIP,1276 unique cases across44whole files; zero missing/duplicate/unresolved failing IDs. Source/code/security reviews,13-image visual review,40keyboard checks, scoped runtime observations and earlier build/size/static gates pass within their stated limits. Original fixture/harness failures retained; no product repair or repeated successful local suite. [QA](qa-m8-a.md), [UX](ux/review-m8-a.md), [review](review-m8-a.md).
- Hosted draft47503721228 on0bf17fb passed static/tests/secrets/quality, skipped browser/perf by policy. Final evidence needs fresh checks/full hosted CI before merge. Actual browser zoom/physical phone and whole-card pending-height parity remain unclaimed; no Phase2/deployment acceptance.
- M8-B R1 source checkpoint1a86530 pushed in separatetolkyu/m8-positions; R2 initial-overlap prototype passed7viewport sizes with axe0 and complete focus/scroll reachability, then implementation started. Fresh built React evidence and B gates remain open. M8-C follows. [Handoff](CLAUDE_HANDOFF.md).

## M8-A resumed runtime — 2026-12-05 (Codex)

- Owner manually started the frozen artifact after server-launch approval rejection. Geometry9 PASS, names/40 keyboard-focus checks PASS;13 changed captures/latest pairs and independent scoped visual review PASS. Production source/artifact unchanged. One illegal-emoji fixture repair and one native-radio diagnostic correction retain original failure evidence; no product repair.
- QA inventory expanded to44 whole files/1276 unique cases for default inspector consumers. All403 desktop cases reconcile to398PASS/5conditionalSKIP; remaining873 cases running serially. Counts are not overall acceptance. Scoped runtime perf is observational only; hydration PR28 failed gate stays open. [Review](review-m8-a.md), [QA](qa-m8-a.md), [handoff](CLAUDE_HANDOFF.md).
- Draft PR31 remains unmerged; hosted draft static/tests/secrets/quality passed on c73ecfd, browser/perf skipped. Fresh full CI, remaining QA and M8-B/C are open. No deployment or Phase3 advance.

## M8-A source checkpoint — 2026-12-05 (Codex)

- Implemented full-width detail/pending and xl 1:1.6 section grid, with unchanged inspector, action gates, labels and data behavior. Source-only code/security review PASS; 98 engineer units + distinct 5 code-review and 24 security cases PASS. Product static gates, fresh production build and all initial-JS caps PASS; card 167.7 kB gzip.
- Runtime remains blocked by automatic command approval rejecting local server launches (`blocked by policy`). New geometry tests and the complete shared-screen inventory are prepared, not browser-verified. No captures or M8 acceptance; draft only. [Evidence/limits](review-m8-a.md), [QA](qa-m8-a.md), [handoff](CLAUDE_HANDOFF.md).
- M7/main baseline verified green (`56d482d`, run `47335621232`). M8-B/C, separate C1-R2-B and failed hydration acceptance remain open. No merge/deployment, data reset or Phase 3 advance.

## M7 delivery and C1 recovery checkpoint — 2026-12-04 (Codex)

- M7-R2 PR #29 merged as `0bdfa23` after all 13 hosted checks passed on final `8c45c61` (`47328909218`). Post-merge main CI `47331211915` also passed all 13 checks. Local 946-case union and eight-image visual acceptance remain complete; no repeated local suite.
- C1-R1 transport checkpoint pushed `591430a`, with 177/177 units, typecheck/lint/format and independent critical code/security/QA PASS. QA added 15 scenarios / 16 real loopback HTTP requests. Main integrated conflict-free into the recovery branch at `746b49c`; no route consumer or standalone main merge. [R1 evidence](https://github.com/tolkyu/rcrt-app/blob/591430a/docs/c1-ui-recovery-r1.md), [next bounded plan](https://github.com/tolkyu/rcrt-app/blob/3e3c41e/docs/architecture/c1-ui-r2-integration-plan.md).
- C1-R2-A pushed `ebb17ea`: candidate-local access controller, 26 final mounted cases PASS plus 81 unchanged earlier passes, final static gates and independent critical code/security/QA PASS (distinct 3/2/3 proofs). Initial added-entry and local-reset failures and focused repairs retained. [Evidence/limits](https://github.com/tolkyu/rcrt-app/blob/ebb17ea/docs/c1-ui-recovery-r2a.md). No route/UI exposure; R2-B/C/D and real browser/bundle gates remain open.
- Read-only [M8/F10 diagnostic](ux/m8-f10-baseline.md) reproduces 40×44 coarse-table actions at 768px and initial mobile sticky-action occlusion. Product code is unchanged; M8 implementation remains next.
- Hydration PR #28 retains its failed original CLS gate. No Phase 3, VAC-01-2 B, data reset or deployment. [Current handoff](CLAUDE_HANDOFF.md).

## M7-R2 final local acceptance — 2026-12-04 (Codex)

- Final shared-screen union: **883 PASS / 63 conditional SKIP, 946 unique cases**; no unresolved test failure. Independent code/security/performance reviews and scoped eight-image visual review pass. Initial failures and focused repairs remain documented in [QA](qa-m7-r2.md).
- Eight final images and their paired latest copies published with the current gallery; gallery generation, document formatting and diff checks pass. Application source is unchanged from the tested artifact. Final-head hosted CI remains a merge gate; hydration PR #28 retains its failed CLS gate.

## Phase 2 continuation — 2026-12-04 (Codex)

- PR #27 on `053991b` passed all 13 hosted checks. Header captures/gallery, code/security and scoped visual checks are published. Local 984-case matrix is complete: **925 pass, 59 existing conditional skips**, no remaining cases or unresolved post-repair test failures. Initial failures and focused corrections remain recorded. Final readiness-test/QA checkpoint needs fresh CI after push; application source is unchanged, no full local repetition.
- Account-menu navigation test now waits for actual trigger hydration; focused desktop/mobile pass. Early user-menu interaction remains a separate unconfirmed Phase 2 concern, not a product-repair claim.
- Draft PR #28 pushed `df2512a`; static/tests/quality pass, browser/performance jobs skipped. Original repaired maximum-CLS comparison still fails. Forty diagnostic visits explain common baseline footer shifts only; no acceptance waiver.
- M7-R2 isolated in `m7-verify` / `tolkyu/m7-r2`: 75 focused units/typecheck/lint and independent code/security reviews pass; baseline geometry/build/browser execution is starting under the shared lock. Its list-screen matrix is 25 files / 946 collected cases, not passes. No third PR, Phase 3 or VAC-01-2 B advance. [Current handoff](CLAUDE_HANDOFF.md).

## Phase 2 recovery — 2026-12-03 (Codex)

- PR #26 tooling repair merged as `c2b876b`; PR #25 published operational-fields API merged as `3052028`. Each PR passed all 13 hosted checks, including desktop/mobile E2E, Newman and performance. Post-merge main CI `47114960801` passed on `3052028`.
- M7-R1 restores D150 in `tolkyu/m7-resume`: one header vertical filter on desktop/phone, truthful unavailable-vertical label and retry after a failed lazy import. Independent code/security reviews and focused units/typecheck/lint/format passed. Fresh production build/size passed; the 28-file/984-case shared-screen browser matrix is running in serial batches. Original stopped M7 source and approximately 876 PNG changes are preserved untouched.
- Hydration conditions repair passed independent code review, 32 focused tests and four held-chunk cases. Fresh production build/size passed. The repaired 80/80 comparison passes 7/8 groups, including both previously failed timing gates; create/desktop maximum CLS now fails (0.00365034 baseline, 0.00488035 fixed). Shift-source diagnosis is next; no performance acceptance or causal speedup claim. Historical failures are retained. No Phase 3 or VAC-01-2 B work started.
- Current handoff: [CLAUDE_HANDOFF](CLAUDE_HANDOFF.md). M7 execution evidence: [QA](qa-m7-r1.md). No deployment.

## VAC-01-2 A - coordinator checkpoint, 2026-12-02

- PR #25 adds the published operational-fields command, strict purgeable old/new storage and sanitized audit projection; no migration, UI, timeline reader or purge/restore procedure. ADR-022 and [evidence](vacancy-published-edit-contract.md) describe the boundaries.
- Local gates passed: 129 feature units, 14 performance-summary units, 140 unique integration cases and 306 affected regressions. Critical code/security/QA passed; 16 unit and 12 service mutation guards proved and restored. Hosted CI remains required.
- TASK B follow-up writes the same validated summary to stdout. The old green run 46674219350 remains documented as not captured.
- Codex now coordinates the remaining Phase 2 work. Hydration runtime verification and isolated recovery of stopped M7 remain in progress; Phase 2 is not complete.

## TOOLING-SEC-02 — dependency audit repair, 2026-12-02

- Parent-scoped overrides update Postman `node-forge` to 1.4.1 and Puppeteer `ws` to 8.23.0. No application source, audit exemption or threshold changed.
- Independent code and security reviews approved the exact diff; both verified real parent resolution and RSA/WebSocket compatibility. Coordinator rerun of `pnpm audit:check` passed; existing 36 focused units and frozen-install evidence were retained rather than repeated.
- Local implementation/review complete; hosted CI remains a merge gate and was not awaited. On 2026-12-03 the owner explicitly authorized commit and push of this branch, without merge. The refreshed local dependency audit passed. Evidence: [tooling dependency repair](security/tooling-advisories-20261202.md). Active product handoff is unchanged; no merge or deployment.

## DESIGN-AUDIT-01 — design v2 audit and migration plan, 2026-11-30 (docs only)

- `docs/ux/design-audit.md`, `docs/ux/design-migration-plan.md`, baseline in `screenshots/design-baseline/`. No application code changed. Awaiting owner review (DQ-1..DQ-9).

## CI-LOG-01 — private browser diagnostics

- Integrated onto `main` merge `d520d08`, preserving the GET-only ECONNRESET retry and serial browser projects. Credential filtering protects list/HTML reports; a reconstructed context retains roles, states and exact static Ukrainian UI copy while omitting private values.
- Independent security/code reviews approved metadata, tags, attachment handling and context reconstruction. Post-integration verification: 49 units, full isolated synthetic browser/report canary, focused ESLint and diff checks passed. No shared application/DB tests were run; hosted CI remains pending.
- Raw traces, screenshots, arbitrary attachments and worker output remain excluded from CI publication. Matcher context covers its captured subtree, not necessarily the whole page. Evidence and limits: [CI-LOG-01](security/review-ci-log-01.md).

Current phase status, active boundaries and owner decisions. Historical checkpoints: [through 2026-11-17](archive/progress-through-2026-11-17.md). Read [CLAUDE_HANDOFF.md](CLAUDE_HANDOFF.md) first for the latest handoff.

## Vacancy content batch closure — 2026-11-24 (Claude)

- **Scope:** content UI fixes (720 px form, one-row toolbar, typography, Clear rules, save feedback, borders, contrast), shared form footer and back link, native `Label`, access-loss handling (synchronous purge, one full reload, hashed per-URL+key marker, session throttle, `#main`, MFA step-up redirect), content freshness gate, transient 401 retry, own-delete and lost-claim notices, list/preview/card UI fixes, `ConfirmDialog` reason slot.
- **Reviews:** blast-radius code review, final code review and several focused security rounds; every blocking finding fixed. UX final check: all fixes visible; six last items fixed and recaptured.
- **Verification:** unit suites green (latest focused runs 3278+ tests); full local browser pass of every touched screen on desktop and mobile, then a final recapture run; all routes under 180 kB (`/vacancies/new` 179.33). Hosted CI on the merge head is the final gate.

## Small follow-up — mixed MFA and runtime boundaries (CONTENT-E2E-MFA/RUNTIME)

- Six new real-browser scenarios across two isolated specs: Admin plus three lower roles at aal1, scoped denials and pure-Admin MFA gating; actual editor chunk failure/retry; delayed GET cancellation and committed PATCH success across an actor change. Desktop **6/6**, mobile **6/6 PASS**, no browser assertion repairs. TypeScript, focused lint/format/diff checks and independent cross-security reviews **PASS**. Content scenarios now **28**.
- Existing build/sessions reused. Initial runtime attempt stopped at fixture setup because Docker/local Supabase were off; restarted local services, then successful sequential runs. Final DB check: zero live content fixtures, zero active/linked MFA actors and zero remaining fixture Auth actors. Inactive audit-referenced app identities retained. No product/dependency/shared seed changes or publishing. Evidence and exact limits: [QA browser follow-up](qa-phase-2-content-browser.md).
- Current consolidated browser gates closed; next are V-block UX/new-state screenshots, runtime performance and final independent feature QA. Actual TOTP step-up is outside these new tests; existing provider/MFA evidence retained separately. D117 and physical-phone checks remain open.

## Small follow-up — same actor, new session (CONTENT-E2E-SESSION)

- With two reused agents, added one paired browser scenario in `vacancy-content-session.spec.ts`. Same-session refresh preserves editor node/dirty buffers/selection/Clear undo; a real new session of the same actor replaces editor memory and adopts canonical documents without document reload. Old Undo history cannot resurrect text; no replay/discard prompt. Desktop 1/1, mobile 1/1 PASS; focused lint/format/TypeScript and independent security PASS. One test-only repair replaces an unsuitable RSC stream-end wait with actual DOM commit checks. Content scenarios now22.
- Existing build/sessions reused; no application code, screenshots, shared auth files or publishing changes. Direct provider-key units remain attributed evidence; browser adapter explicitly depends on pinned Next's exposed router global. Remaining consolidated browser gates: mixed-role MFA and delayed/chunk failures, then V-block UX/perf/final QA. Evidence: [CONTENT-E2E session follow-up](qa-phase-2-content-browser.md).

## Small follow-up — status changes during editing (CONTENT-E2E-STATUS)

- With two bounded agents, added three browser cases in `vacancy-content-status.spec.ts`: real HOLD stale/reload/deliberate save, real CANCEL locked/no replay, and explicitly fixture-only FILLED background-read gating. Browser GET, exact error codes, retained/selectable local text, no auto-reopen/replay and unchanged stored content after denial are asserted. Desktop 3/3 and mobile 3/3 PASS, no repairs; focused lint/format/TypeScript PASS; independent security PASS. Content scenarios now21.
- Tests-only, existing build/sessions reused; no product/snapshot/publishing change or repeated full suites. Status-during-edit gate closed. Remaining consolidated browser gates are mixed-role MFA/new-session and delayed/chunk failures, followed by V-block UX/perf/final QA. Evidence: [CONTENT-E2E status follow-up](qa-phase-2-content-browser.md).

## Small follow-up — recruiter removed during editing (CONTENT-E2E-UNASSIGN)

- Two real-API browser scenarios added: last recruiter removal retains pool reading but blocks saving (PATCH403 → GET200/canEditContent:false); another recruiter remaining removes reading and local text (PATCH404 → GET404). Failed writes leave canonical documents/version unchanged, and disabled Save/keyboard cannot replay. Desktop 2/2 + setup11 PASS; mobile 2/2 PASS. TypeScript/lint/format PASS; independent security PASS after adding explicit browser GET observation.
- Tests-only; reused the verified production build, no full-suite duplication, product changes, snapshots or publishing. The assignment-removal browser gate is closed. Status-change/session/chunk/delayed-result and V-block UX/perf/final QA gates remain. Evidence: [CONTENT-E2E follow-up](qa-phase-2-content-browser.md).

## Content editor browser checkpoint — 2026-11-21 (CONTENT-E2E)

- Added 16 real-Tiptap E2E scenarios with isolated fixtures: persistence, NULL/empty/Clear/undo, paste/link safety and WCAG, keyboard/IME, discard, stale conflict, terminal denial, roles, closed states, identity switch and owning TL on ON_HOLD. Desktop 16/16 PASS; mobile 15 PASS plus corrected keyboard test PASS (also rechecked on desktop). Existing auth/MFA/profile/draft regression desktop 81 + setup 11 PASS; mobile 80 PASS/one existing desktop-only skip. No unchanged captures regenerated.
- Fixed **BUG-CONTENT-SESSION-01**: dirty leave-guard teardown traversed history and cancelled the session-loss refresh, leaving the editor skeleton instead of login. Existing guard released in layout teardown; three unit regressions failed before (unexpected history.back), 28/28 form units passed after. Fresh browser login destination now passes on desktop/mobile. [Code APPROVED](review-phase-2-content-terminal.md), [integrated security PASS](security/content-integrated-browser-review.md).
- Fresh build, typecheck, focused lint/format PASS; bundles remain below 180 kB (content/edit 164.35; card 165.27; draft edit 179.85). Full evidence, harness corrections and pending gates: [QA browser checkpoint](qa-phase-2-content-browser.md).
- All earlier dirty product/harness work preserved; HEAD stays `b0e7c3e`, no commit/push/merge/deploy. Whole-feature approval remains open: mixed-role MFA/new-session and delayed/chunk/assignment/status browser cases, V-block UX/screenshots/runtime perf and final independent QA. D117 create/draft adoption remains separate; no Phase 3 advance.

## Shared AI harness — 2026-11-19 (HARNESS-01, tooling)

- **Objective/result:** shared Codex/Claude orchestration added to `CLAUDE.md` §13, linked from AGENTS; existing product rules and D125/D126/D128/D129 retained. Complexity and risk are independent; bounded context, at most two workers, no nested delegation and two automatic repairs per failure. No commit/push/deploy/merge performed.
- **Files:** AGENTS/CLAUDE; `.codex/config.toml` comments + new repository-explorer adapter; new Claude explorer and focused reviewer/engineer/QA instruction corrections; `scripts/ai-edit-lease.mjs`, `scripts/check-ai-harness.py`, `tests/harness/edit-lease.test.mjs`; CI harness step; `docs/ai-harness.md`, one D129 self-check correction and this scoped checkpoint. Existing dirty product work and active product handoff preserved.
- **Decisions:** retain CLAUDE as the engineering source of truth and existing specialist models. Add Sol Low only for bounded read-only exploration; existing Claude Sonnet frontmatter retained. One atomic cooperative edit lease per checkout covers the orchestrator and its assigned workers; no automatic stale recovery. Separate worktrees still serialize integration and shared heavy-test resources.
- **Validation:** Python validator PASS for project TOML / 12 Codex roles / 11 Claude plain-scalar frontmatters; Python and Node syntax PASS; lease tests **6/6 PASS** including eight competing processes, owner denial, corrupt metadata and isolated CLI. Focused ESLint/Prettier PASS after one explicit-import lint repair. Architecture consistency check and focused code review APPROVED; CLI status/argument checks passed. Installed Codex `0.169.0-alpha.11.1` accepted an isolated copy of the project config with strict parsing. Final check details and reproduction: `docs/ai-harness.md`.
- **Risks/unverified:** fresh live Codex read-only smoke stopped before model execution (sandbox local-state access denied; project trust absent in that CLI context); Claude CLI not found, so live Claude compatibility and Sol Low/new-role execution remain unverified. Existing session's simple read-only routing check used zero additional workers. Lease protection requires cooperative clients. Product suites and hosted CI were not rerun for tooling-only changes; no measured token/cost savings claimed.
- **HARNESS-02 (Claude, same day):** live Claude smoke PASS in VS Code extension 2.1.328 — Haiku `repository-explorer` returned the expected bounded answer (0 workers, ~22k tokens, 3 tool calls). `repository-explorer` pinned to `model: haiku`; validator allows Haiku only for that role; all other Claude roles unchanged (Sonnet, D128). Validator PASS, lease tests 6/6, Prettier/diff-check PASS. Savings not yet measured.
- **Next:** use the daily commands and bounded smoke prompt in `docs/ai-harness.md`; verify live CLI/role loading in the owner's normal trusted environment, then gather equivalent-task usage baselines. Resume product work from the unchanged current `docs/CLAUDE_HANDOFF.md`; this is not approval of the local editor feature.

## Codex configuration — 2026-11-18

- Owner's orchestration optimization: Sol Medium orchestrator and ordinary roles; Sol High architecture/security and critical specialist; at most two open subagents. Configuration: `.codex/config.toml`, `.codex/agents/*.toml`; operating contract: `CLAUDE.md` §12. Replaces only the former Codex Astra High default; Claude settings and D125/D126/D128/D129 are preserved.
- Luna remains unevaluated and disabled as a default: present in the local catalog, absent from this session's spawn-model options. No measured savings claimed. New-session defaults do not change the active session or global preferences.
- Audit baseline: `phase-2` @ `c712eb9`; existing untracked `.agents/skills/` directories left untouched. Product checkpoints below and the shared handoff describe earlier commits; inspect actual Git state before resuming product work.
- Verification: Python `tomllib` parsed the project config and all 11 role files; asserted model/effort support against the local catalog, routing and inherited permissions. Installed Codex `0.169.0-alpha.11.1` accepted `--strict-config app-server --print-startup-config`; current spawn tool reflects the ten existing role overrides. `git diff --check` passed; `.claude/`, PRD, AGENTS, shared handoff and application files unchanged. Product suites and Luna comparison not run for this configuration-only change; no commit/push.

## Current checkpoint — 2026-11-19 (Codex, published vacancy content API)

- `phase-2` HEAD/pushed `b0e7c3e`; hosted CI **44474819422 fully SUCCESS**, including E2E/screenshots/Newman/performance. PR #1 description reconciled, owner retains merge control. Later GET/editor changes are local and are not covered by this hosted result.
- Local GET/query/loader (ADR-019) and F10-A renderer/adapter: code APPROVED (`review-phase-2-content-read-f10.md`), security PASS (`security/content-read-f10-review.md`); 145 GET units, 58 read/write integration tests and 17 F10 units passed. Fourteen approved Tiptap packages pinned 3.34.0; dependency audit passed under existing policy.
- ADR-020 form/access contract approved by security and UX. CONTENT-ACCESS and F10-B editor are actively being finished after a usage-limit interruption; 12 access-hook tests plus 7 runtime/3 shell tests currently pass. Final identity/link/reset/ARIA validation and separate implementation reviews remain. No content-edit page is wired yet; feature/browser QA and bundle/screenshots remain gates.
- Following `bc8f061`, STORY-VAC-01-2a adds the published-content PATCH, narrow Recruiter grant/permission union, fresh locked authorization, version/no-op semantics and field-only atomic history. Old draft PATCH unchanged; no UI, migration or bundle change. Contract: ADR-018; owner closed-state decision D133/Q-195 is recorded in PRD.
- Code review APPROVED, security PASS and independent QA PASS: `docs/review-phase-2-vacancy-content.md`, `docs/security/vacancy-content-review.md`, `docs/qa-phase-2-vacancy-content.md`. Local gates: 1667 affected units, 33 content integration/race, 319 affected vacancy regressions and 1 independent mixed-role aal1 QA passed; typecheck/lint/format and generated contracts passed. Shared integration lock released.
- Earlier `fea6edd` CI failed three audit-label assertions; `b0e7c3e` fixed the missing Ukrainian label without weakening checks. Focused evidence: 3 failures → 9/9 passes; subsequent full hosted run 44474819422 passed.
- Captures updated in `0530cf1` + `3edabbb`; all 41 changed phase-2 PNGs match `screenshots/latest/`. Focused UX acknowledgement approves the corrected claim notice and bottom sheet: `docs/ux/review-phase-2-v3-fixed-captures.md`. Existing gallery nits remain deferred under D126.
- Older CI 44382912511 on `bc8f061` is historical; 44474819422 on `b0e7c3e` is the verified committed baseline. PR #1 latest checks remain authoritative when publishing subsequent local work.
- ADR-020 and `docs/ux/wireframes/vacancy-content-edit.md` define the visible form/full-card viewer and sequential ownership. STATE/PAGE/CARD integration and D117 create/draft adoption remain. Physical-phone checks stay owner-run.

## Next work and verification boundaries

- Finish ACCESS/F10-B, their reviews and ADR-020 STATE/PAGE/CARD integration; then consolidated focused browser/auth/session, UX, bundle/performance and independent QA gates before push/CI. Preserve all concurrent edits; no duplicate passing full local suites.
- D117 create/draft adoption remains an explicit follow-on. Full Phase 2 is not complete: V4, candidates/files, deduplication, talent pool, dashboard and custom roles remain. Owner alone merges; do not advance automatically to Phase 3.
- Screenshots only at V-block end (D125/D126); the share E2E no longer overwrites PNG47 on every regression run. Keep unrelated PNG changes out of feature commits; determinism triage remains deferred.
- Owner's physical-phone check of selection/sticky footer/toast remains open. Desktop/mobile E2E projects run sequentially to avoid shared 30 writes/min limits; never overlap Playwright/integration/build runs.
- Earlier slice/security review evidence and implementation checkpoints remain in `docs/archive/handoff-log.md` and [the progress archive](archive/progress-through-2026-11-17.md); superseded next-task labels are not open work.

## Gaps and later-phase boundaries

- **C2a-2 duplicate answer (2026-12-07, CAND-02-1):** the «Head Recruiter alert on bursts» of `docs/authz-matrix.md` row «Dedupe (CAND-02)» and `docs/security/threat-model.md` T-Z07 is not implemented; the 20 HIDDEN answers per user per Kyiv day cap (429) and the `candidate.duplicate_blocked` / `candidate.duplicate_capped` audit rows are. The alert needs a notification channel, so it ships with the notification layer (Phase 6) or an owner decision.
- **C1-API-1 read API (2026-12-01):** `GET /candidates`, `POST /candidates/search`, `GET /candidates/filter-options` built on the C1 schema; open items are the three C1-API-1 rows of the ADR-021 errata table (no PALETTE mode, no tag autocomplete, cursor shows the real activity time, filter semantics). Card, history and writes follow in C1 card.
- **C1-API-2 card and history (2026-12-01):** `GET /candidates/{id}` and `GET /candidates/{id}/history` (server only, no UI). Open owner items are the two C1-API-2 rows of the ADR-021 errata table; Newman cases run in CI only.
- **V3 carry-over (security 2026-11-18, `docs/security/v3-adr-017-prereview.md`, `v3-s1-review.md`):** purge has no code for `entity_event_pii` (cancel reason, T-Z22) → Phase 5 purge; slice 8 adds audit labels for `recruiter_unassigned`/`team_lead_assigned` (S1-4), unit cases custom role at OWN/ASSIGNED refused + `canSelfAssign` false on DRAFT/unassigned ON_HOLD (S1-5), ADR-012 converse-lock rule (A6); optional parent-status trigger on `vacancy_recruiter` (S1-2). A5 closed by D131 (no claim cap). ADR-017 errata: ineligible user = 400 (no 422 class), TL race loser = `TEAM_LEAD_ALREADY_SET`, claim on another vacancy = 404.
- **Share (UI-09-1) follow-ups:** fallback UI fixed and verified in the checkpoint above. Still open: story AC «HR gets 404» contradicts D46 (HR in both verticals) → story copy fix; no Крипто Head Recruiter in seed; update PNG47/U1 and gallery registration at V-block end.
- **Audit exemption (security 2026-11-18):** picomatch GHSA-fc5q-39xc-vjpf has no published fix (4.0.8 absent from npm); path `next-intl > @parcel/watcher > picomatch` is dev-extractor only, not reachable at runtime. Time-boxed exemption in `.github/production-advisories.json`, **expires 2026-12-18** (CI fails after that). Re-check: `docs/security/dependency-audit-picomatch.md`.
- **V3 UI gap closed (2026-11-18):** `needsMfa` DTO flag + step-up `DisabledReason` for mixed-role Admin at aal1 (merge `074b785`; code review APPROVED, security PASS). Preview `[⋯]` items cannot carry the reason (menu item limit).
- **V3 status UI gaps (UX 2026-11-18):** DTO has no `closedAt` (banner date uses `updatedAt`); «Клонувати» toast action, clone hint and «створіть копію» wait for the clone feature.
- **Phase 2 and content gallery findings:** fixed on 2026-11-24, see `docs/ux/review-phase-2-content-gallery.md` ("Final check") and `docs/ux/review-phase-2-v3-gallery.md`. The stale detail read and late write after denial are fixed by the denial guard (ADR-020 "Access loss" errata).
- **Flaky under parallel local load (pass alone and in CI history):** perf P95 profile write and audit interaction on slow runners, `mfa.spec.ts:172`, `vacancies-create-team-lead.spec.ts:216` (shared draft counts), `vacancies-create-limits-errors.spec.ts:57`, `vacancies.spec.ts:108`, `vacancy-content-edit.spec.ts:288` (Tiptap bold/link save once).
- **Local `settings-users` (`:78`, `:142`, `:195`):** fail locally only because inactive isolated `E2E Denial` actors stay for audit history; verified by hosted CI on a clean DB. The local DB was not reset (it would delete data).
- **Tech debt → Phase 7 (D126, non-UI only):** S3.7 thermo items 2–5, 9–11 (`docs/qa-phase-2-s3.md`), form-error link buttons, `clampDescription` non-string, shared actions-cell helper; tooltip clone strips the child's whole `aria-describedby`; toast fallback keeps only the latest notice; a denial refresh discarded by a fast navigation can leave the user's own deleted draft in the router cache until a full reload (server refuses any action on it). Owner rule 2026-11-24: UI findings are never deferred here.

Historical local Phase 1 closure supersedes resolved Phase-1 labels in older reports. The current vacancy V-block still requires the CI gates above; later-phase boundaries remain below.

| Item                                                                                        | Reason                                                                                                                                                                                                                                           | Unblocked by                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Orphan Supabase auth users (SEC-EML-01, T-A14)                                              | Invite acceptance calls `ensureUser` before the locked re-check; a lost race (revoke / D69 email change) or abandoned Google start leaves a confirmed `auth.users` row with no `app_user` link — no access, but a stranger's email stays in Auth | Cron `/api/cron/auth-orphans` (24 h, skip pending invitees) — T9 or Phase 6 jobs                                                                                                                                                                                                         |
| Purge vs `team_lead_priority` FK (restrict)                                                 | DG-20 anonymisation must not hard-delete users or must delete priority rows first; routing engine must read priorities only for eligible TLs (T-Z14)                                                                                             | Phase 3 / Phase 5                                                                                                                                                                                                                                                                        |
| Reopen or restore of a closed application (SEC N-4, C1 review)                              | `candidate_vertical_guard` does not re-check a terminal-to-active update after a transfer; never add such a transition without the vertical check                                                                                                | Phase 3                                                                                                                                                                                                                                                                                  |
| Purge test over `candidatePiiColumns` (SEC N-6)                                             | The DB CHECK does not force `tags`, `portfolio_urls`, `delete_reason` empty on purge; the purge test must assert every `candidatePiiColumns` entry                                                                                               | Phase 5                                                                                                                                                                                                                                                                                  |
| `application.delete_reason` free text (SEC N-9)                                             | Outside the purge map; decide enum or add it to the purge map before its first writer                                                                                                                                                            | Phase 3                                                                                                                                                                                                                                                                                  |
| FKs `audit_log.candidate_id`, `entity_event.vacancy_id` / `candidate_id` / `application_id` | Parent tables don't exist yet (`docs/erd.md` §10)                                                                                                                                                                                                | Phase 2                                                                                                                                                                                                                                                                                  |
| `vertical.default_bonus_scheme_id`, `app_setting.global_bonus_scheme_id`                    | Added together with `bonus_scheme`                                                                                                                                                                                                               | Phase 4                                                                                                                                                                                                                                                                                  |
| `purge_log`, `app.purge_candidate`, `app.reapply_purges` (ARCH-04, DG-20)                   | Need the candidate PII tables                                                                                                                                                                                                                    | Phase 5                                                                                                                                                                                                                                                                                  |
| Demo videos of the full cycle (owner request 2026-11-17)                                    | Needs the finished app                                                                                                                                                                                                                           | Phase 7: Playwright video scripts on seed data, Ukrainian captions, ffmpeg merge — one end-to-end video (vacancy → candidate → interview → offer → probation → bonus) + one per role; TL also on mobile; no voice-over (paid TTS needs owner OK). **Remind the owner at Phase 7 start.** |
| Telegram bot (VAC-06, Phase 6)                                                              | Scope not defined by owner                                                                                                                                                                                                                       | Owner answers to Telegram questions                                                                                                                                                                                                                                                      |
| Supabase pooler / region / cold start / Realtime / Cyrillic trigram checks                  | Perf CI runs on local PostgreSQL (owner: no paid tier)                                                                                                                                                                                           | Staging free tier before launch (`docs/perf/plan.md` §8.7)                                                                                                                                                                                                                               |

## Owner decisions log

| Date       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Ref                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| 2026-11-30 | New application after a transfer: sourcer if active in the candidate's vertical, else «Відповідальний», else manual pick; vacancy create/draft forms may use 185 kB JS, other routes 180 kB; Codex finishes D117; PR #3 merged by owner approval (`7d3904b`)                                                                                                                                                                                                                                                                                     | PRD D148, D149                   |
| 2026-11-24 | Candidates after transfer: only Admin sees old closed applications of the other vertical; «Теги» filter matches any selected tag                                                                                                                                                                                                                                                                                                                                                                                                                 | PRD D146, D147; ADR-021          |
| 2026-11-24 | Candidates Phase 2 («згоден зі всім»): seed stage + events only, table view only; profile history field names only, salary expectations visible to card readers; Admin picks sourcer, fixed source list, optional consent, +380 default, 20 hidden-duplicate answers/day; CV versions never removed, photo on card only; `NEW → REJECTED/WITHDRAWN` in Phase 2, owner = active sourcer, `OPEN` only; partial-duplicate rule, search 3 chars / phone 5 digits; delete + transfer in Phase 2, Head HR `V≥P`; new «Головна» with KPI row, no deltas | D138–D145 (QC-1..QC-16)          |
| 2026-11-24 | Published vacancy edit («згоден зі всім»): position change by Head Recruiter/Admin only, same vertical, title and opening bonus kept, Phase 3 only without active applications; all fields editable only on `OPEN`/`ON_HOLD`; vacancy probation = default for new offers only; history old → new for simple fields (security review of SEC-CORE-07 before build)                                                                                                                                                                                 | D134–D137 (Q-196..Q-199)         |
| 2026-11-23 | On confirmed loss of read access, purge client data and do one full page reload (replaces soft refresh)                                                                                                                                                                                                                                                                                                                                                                                                                                          | ADR-020 errata, security review  |
| 2026-11-23 | All UI findings are fixed before merge; no Phase 7 deferral for UI                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | owner, D126 narrowed             |
| 2026-11-23 | Every session ends with all work on GitHub; Claude merges PR #1 with a true merge commit after green CI                                                                                                                                                                                                                                                                                                                                                                                                                                          | owner                            |
| 2026-11-18 | Late claim (404 after open dialog) shows «Вакансію вже взяв інший рекрутер»                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | PRD D132, BUG-V3-1               |
| 2026-11-18 | No claim cap for recruiters; removed last recruiter may reclaim the vacancy from the pool                                                                                                                                                                                                                                                                                                                                                                                                                                                        | PRD D131, ADR-017 E7             |
| 2026-11-16 | One Team Lead eligibility rule everywhere (active, TEAM_LEAD in the vertical, invite accepted) on create, draft create/update, publish and picker; server-enforced; implemented with S3.2b                                                                                                                                                                                                                                                                                                                                                       | PRD D122, Q-187                  |
| 2026-11-16 | Bonus settings in a separate Admin «Бонуси» menu; vacancy form has no bonus fields; new vacancy takes its position's preset bonus                                                                                                                                                                                                                                                                                                                                                                                                                | PRD D114, D119, Q-181, Q-186     |
| 2026-11-16 | BONUS-16 stays: Admin changes a vacancy's bonus; Head Recruiter may request, Admin approves (limit 1 per 2 months for approved changes)                                                                                                                                                                                                                                                                                                                                                                                                          | PRD D120, Q-186                  |
| 2026-11-16 | A changed bonus keeps the old one for vacancies already in work (interpretation, confirm at bonus phase start)                                                                                                                                                                                                                                                                                                                                                                                                                                   | PRD D121, Q-186                  |
| 2026-11-16 | Probation field in create form: Admin only; Head HR edits on the card                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | PRD D115, Q-182                  |
| 2026-11-16 | Salary currencies: USD, EUR, UAH                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | PRD D116, Q-183                  |
| 2026-11-16 | «Опис»/«Вимоги» hidden in S3 until F10; S3 shown with F10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | PRD D117, Q-184                  |
| 2026-11-16 | A draft's vertical cannot change after the first save                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | PRD D118, Q-185                  |
| 2026-11-10 | «ок реки»: own drafts only under «Чернетки»; seniority/employment fixed lists (Джуніор/Мідл/Сеніор/Лід; Повна/Часткова/Проєктна зайнятість; API must be restricted); cancelled drafts: author may delete, purge wipes reason, no cap (1a/2a/3a)                                                                                                                                                                                                                                                                                                  | PRD D110, D111, D112, Q-177..179 |
| 2026-11-11 | Reason fields multi-line: Enter = new line, server accepts line breaks only in reason schemas                                                                                                                                                                                                                                                                                                                                                                                                                                                    | PRD D113, Q-180                  |
| 2026-11-01 | Email change in Phase 1 only for not-yet-activated users (revoke + new invite), activated users later (Phase 5, ends sessions); revoked invite can be re-sent with a new link                                                                                                                                                                                                                                                                                                                                                                    | PRD D69, D70, Q-153, Q-154       |
| 2026-10-31 | Recovery uses second TOTP or reset by another Admin, without recovery codes. Mixed-role users retain nonprivileged role grants at aal1; ADMIN/FINANCE grants require aal2                                                                                                                                                                                                                                                                                                                                                                        | PRD D22/D63, Q-30/Q-128, ADR-002 |
| —          | Probation extension not allowed, only shorter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | PRD D10, PROB-05                 |
| —          | Finance role included, sees Statistics only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | PRD D12, STAT-08                 |
| 2026-10-30 | No paid Supabase tier for perf tests; perf runs on local PostgreSQL 16 (Docker)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | perf plan Q6                     |
| 2026-10-30 | Mobile budget left to team: desktop keeps PERF-03; mobile 4G = CWV "good" (LCP < 2.5 s, INP < 200 ms, CLS < 0.1). App is mainly desktop                                                                                                                                                                                                                                                                                                                                                                                                          | PERF-03, perf plan Q2            |
| 2026-10-30 | New BONUS-16: Admin sets/changes recruiter reward per vacancy (e.g. $1000 → $500), max once per 2 months; accepted offers keep their snapshot                                                                                                                                                                                                                                                                                                                                                                                                    | BONUS-16, BONUS-02               |
| 2026-10-31 | Paid services: nothing now; Supabase Pro + Vercel Pro before launch; backups = free nightly pg_dump (30 d); Resend free, staff reminders in-app                                                                                                                                                                                                                                                                                                                                                                                                  | Q-114..117                       |
| 2026-10-31 | Candidate belongs to one vertical; transfer by Admin, Head Recruiter, Head HR; history kept                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Q-13, CAND-06                    |
| 2026-10-31 | PII in history stored separately, purged only by Admin purge; funnel counts only of what viewer can open; HR sees contacts, TL not; Finance reports = full name + application ID                                                                                                                                                                                                                                                                                                                                                                 | Q-38, Q-15, Q-17, Q-23           |
| 2026-10-31 | Google login only when email = invite email (domain later); Admin invites and assigns roles                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Q-29                             |
| 2026-10-31 | No vertical deactivation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Q-37, ROLE-03                    |
| 2026-10-31 | Role combos allowed; nobody approves/pays/adjusts own bonus; Head Recruiter may carry candidates and earn bonuses                                                                                                                                                                                                                                                                                                                                                                                                                                | Q-21, Q-44, Q-130                |
| 2026-10-31 | Block A (D1–D9, D11, D13) confirmed; + Head Recruiter assigns recruiters; **D4 changed: Head HR polygraph review mandatory** (confirm / not confirmed → retake or reject)                                                                                                                                                                                                                                                                                                                                                                        | Q-01..12, POLY-05                |
| 2026-10-31 | 2FA mandatory for Admin + Finance; no CAPTCHA (invite-only); DOC/DOCX download-only until AV; DPAs before launch; Kyiv timezone for all                                                                                                                                                                                                                                                                                                                                                                                                          | Q-128, Q-132, Q-129, Q-131, Q-40 |
| 2026-10-31 | "Go phase 1"; repo https://github.com/tolkyu/rcrt-app; all remaining Top-10 / phase-1 questions per recommendations (Q-14, Q-16, Q-22, Q-25, Q-32, Q-34..36, Q-43, Q-44, Q-46, Q-93, Q-133..135, Q-140, Q-141 = local only)                                                                                                                                                                                                                                                                                                                      | OPEN_QUESTIONS                   |
| 2026-10-31 | Designer mockups = target look for the whole app (docs/ux/reference). Approved: brand «Hiring» in UI; manual personal tasks (Ph5); private notes author-only (Ph3); optional candidate photo (Ph2); «Поділитися» link (Ph2); dashboard KPI row; stats funnel on our stages; no «Онлайн»; Google Calendar post-launch; primary colour contrast tweak                                                                                                                                                                                              | design-adoption                  |
| 2026-10-31 | PostgreSQL 17 instead of 16 (Supabase CLI supports 15/17 only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Q-142, CLAUDE.md §2              |
| 2026-10-31 | Design adoption A-11…A-48 approved as recommended; KPI «Вийшли на роботу»; probation marker on every candidate card                                                                                                                                                                                                                                                                                                                                                                                                                              | PRD D64                          |
| 2026-10-31 | Recruiters can't delete candidates (reject → archive; delete = Head Recruiter/Admin); clearing bonus flags Admin-only; previous TL loses vacancy control; vacancy number V-0001                                                                                                                                                                                                                                                                                                                                                                  | PRD D65–D67, VAC-07              |
| 2026-10-30 | Phase 6 input (not designed yet): vacancy is entered fully via Telegram bot, then appears in the app (`source = TELEGRAM_BOT`)                                                                                                                                                                                                                                                                                                                                                                                                                   | VAC-06                           |
