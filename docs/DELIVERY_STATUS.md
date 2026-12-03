# Стан поставки — 2026-12-02

Оновлення публікації — 2026-12-03: dependency repair і hydration WIP запушені окремими гілками, без merge. Приймання D117 нижче зберігає свою визначену межу.

База аудиту: `origin/main` / `main` **`e0efb19`** (merge M10, PR #24).
Це поточний реєстр підтверджених меж роботи, а не приймання всієї Phase 2.
Вимоги: [PRD](PRD.md); наступні дії й власники: [handoff](CLAUDE_HANDOFF.md).
Локальні результати нижче наведено за звітами відповідних виконавців; це не нові прогони цього документа.

## Закрита реалізація

| Межа                                                                | Підстава                                                                                                                                                                                                   | Що не означає це закриття                 |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Foundation, вакансії V1–V3                                          | [#1](https://github.com/tolkyu/rcrt-app/pull/1)                                                                                                                                                            | Не всі V4 й кандидатські залежності       |
| Приватні діагностичні звіти CI                                      | [#2](https://github.com/tolkyu/rcrt-app/pull/2)                                                                                                                                                            | Не гарантія зеленого поточного CI         |
| D117: rich text create/draft                                        | [#9](https://github.com/tolkyu/rcrt-app/pull/9)                                                                                                                                                            | Залишок приймання нижче                   |
| Кандидати: схема, seed, read API, картка й історія на сервері, D146 | [#12](https://github.com/tolkyu/rcrt-app/pull/12), [#14](https://github.com/tolkyu/rcrt-app/pull/14), [#21](https://github.com/tolkyu/rcrt-app/pull/21)                                                    | Не C1 UI і не повний кандидатський модуль |
| Дизайн M3, M4, M5, M6                                               | [#11](https://github.com/tolkyu/rcrt-app/pull/11), [#17](https://github.com/tolkyu/rcrt-app/pull/17), [#20](https://github.com/tolkyu/rcrt-app/pull/20), [#22](https://github.com/tolkyu/rcrt-app/pull/22) | Не M7–M9/M11                              |
| Дизайн M10: settings/profile/auth/states                            | [#24](https://github.com/tolkyu/rcrt-app/pull/24)                                                                                                                                                          | Не нова політика прав або MFA             |
| Поставлені зміни CI та performance summary                          | [#10](https://github.com/tolkyu/rcrt-app/pull/10), [#18](https://github.com/tolkyu/rcrt-app/pull/18)                                                                                                       | Не виправлення поточного dependency audit |

**D117 — приймання закрито в автоматизованій і source-review межі:** [фінальні незалежні code/security review](review-d117-final-integration.md) схвалили інтегрований D117 на продуктовій базі `e0efb19`. Автоматизовані 320 px, landscape і погоджена емуляція 200% reflow вже пройшли на фінальному SHA PR #9 `c2647a3`, merged як `370a9ac`: [desktop](https://github.com/tolkyu/rcrt-app/actions/runs/46521319972/job/142210769695), [mobile](https://github.com/tolkyu/rcrt-app/actions/runs/46521319972/job/142210769735), [request-mobile](https://github.com/tolkyu/rcrt-app/actions/runs/46521319972/job/142210770268). Ці межі не перевіряти повторно без конкретної зміни. Емуляція 200% — viewport 720×450; це не доказ справжнього browser zoom або фізичного телефону. Фізичний телефон лишається за власником. D149 прийнято: create/draft ≤185 kB, інші маршрути ≤180 kB.

## Правило повторного відкриття

Для цього запиту закриту межу відкриваємо знову лише через конкретний дефект, нову вимогу або зміну коду/залежності, яка на неї впливає. Стара примітка `pending` сама по собі не є підставою. Новий запис має назвати дефект чи зміну, зачеплені критерії й потрібну вузьку перевірку. Регресійні перевірки в CI збережено.

## Активна робота — не дублювати

| Межа                                    | Статус і власник                                                                                                    | Наступний gate                                                                                                                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VAC-01-2 A: серверні operational fields | Codex 1; [#25](https://github.com/tolkyu/rcrt-app/pull/25) відкритий; `vacancy-published-fields`                    | Зелений hosted CI й merge координатором. UI, detail DTO, timeline reader, purge/restore не входять                                                                                                                                              |
| HYDRATION-FIX-1                         | Codex; WIP `f4fcd86`, `tolkyu/vacancy-hydration-fix`; без merge                                                     | Локально: 12 E2E з утриманою гідратацією, 11 нових unit, 96 affected і 49 content; baseline 6 failures → після виправлення 6 pass. Performance: 80/80 повних вимірів, але 2 gates failed (mobile draft readiness, desktop card LCP); не закрито |
| M7                                      | `D:/recruiting-wt/m7`, `design/m7-list`; також є незавершений `D:/orca/recruiting-app/m7-recovery` із власним lease | Звірити поточного власника, не дублювати. D150: єдиний фільтр вертикалі з доступом і на телефоні                                                                                                                                                |
| Candidate list/card UI                  | `D:/recruiting-wt/c1-ui` та `D:/recruiting-wt/c1-cardui`; **ownership locks**                                       | Перед записом звірити власника lease. Не створювати другу реалізацію; серверний C1 вже поставлено                                                                                                                                               |
| M8 → M9 → M11                           | Послідовна черга Claude                                                                                             | M8 після M7 і hydration merge; M9 після M8; M11 після M7–M10. VAC-01-2 B узгодити за файлами з M8/M9                                                                                                                                            |

Наявний lease не доводить, що агент зараз працює. Завершений або відсутній агент сам по собі не дозволяє забрати чужий lease: діє процедура CLAUDE.md §13.

## Поточний CI — окремий блокер

- На `main e0efb19` dependency audit падає окремо від функціональних перевірок, що пройшли. Не подавати це як функціональний регрес або завершене виправлення.
- Dependency repair **1.4.1 / 8.23.0** від `e0efb19` закомічено й запушено з явного дозволу власника: [`8c7d0a5`, `tolkyu/ci-tooling-security`](https://github.com/tolkyu/rcrt-app/commit/8c7d0a5). Code/security review approved; повторний локальний audit 2026-12-03 PASS.
- Repair не merged; новий hosted результат не перевірявся. Для цього реєстру очікування hosted CI не виконували. Сам merge лишається окремим gate.

## Залишок Phase 2 і залежності

1. **VAC-01-2 B:** після A й узгодження M8/M9 — UI полів, серверні flags у DTO, stale/closed/access-loss, TL mobile, Head HR probation control. Повна D137 history/purge/restore межа лишається окремою.
2. **C1 UI + C8 share:** чинний власник; M6 уже merged. Таблиця, картка, історія, scope контактів/заявок; share зберігає перевірку доступу.
3. **C2:** після C1 і цільових рішень — create/edit, exact dedupe, former employee. Перед стартом звільнити спільні `server/events` / `server/audit`.
4. **C3 та C4:** після C2, можна паралельно лише з окремими файлами. C3 — CV/attachments/photo; C4 — заявки, visible-only counts, D53, ROLE-06; обов'язковий gate [C1 schema security review](security/c1-schema-review.md).
5. **C5–C10:** C5 pool після C4; C6 possible duplicates/merge після C2+C4; C7 delete/transfer після C4; C9 KPI після C4; C10 global search після C1/C2. C8 наведено вище. V4 залежить від заявок/резерву й погоджених правил.

Джерела: [vacancy stories](stories/phase-2.md), [candidate delivery order](stories/phase-2-candidates.md), [ADR-021](adr/021-candidates-foundation.md), [design migration plan](ux/design-migration-plan.md).

## Рішення й питання

- **Прийнято:** D134–D148; QC-1..QC-16; DQ-1..DQ-9. Не просити повторного погодження. D149 і D150 також чинні.
- **До C2:** Q-122 (редактори профілю), Q-47 (дата звільнення), Q-51 (валюти/періоди).
- **До C3:** Q-90 (PDF preview), Q-124 (вкладення).
- **До відповідної функції:** Q-45 (180-day takeover), Q-52 (delete з активними заявками), Q-152 (точні KPI); Q-100/Q-127 для відповідних V4/archive/clone меж.
- **ADR-021, owner semantics:** probation `daysLeft`, відмова `poolOnly` для ролі без pool scope; не видавати поточне припущення за прийняте рішення.
- Відповіді й критерії фіксуються в [OPEN_QUESTIONS](OPEN_QUESTIONS.md). Цей реєстр не приймає нових продуктових рішень.

## Свідомо пізніше

PRD §15: Phase 3 — pipeline/routing/kanban; Phase 4 — bonuses/statistics; Phase 5 — archives/restore/purge UI й доставка notifications; Phase 6 — Telegram; Phase 7 — launch hardening/demo videos. Автоматичний FILLED потребує даних найму Phase 3/4. ROLE-07 лишається в черзі **не починати** (D109). Дозволу стартувати Phase 3 немає.

## Застарілі артефакти

- Handoff `main=34c55bf` і M10 `running` старіші за merge #24 на `e0efb19`.
- Top PROGRESS «awaiting DQ» суперечить прийнятим DQ; migration plan «M0–M2 in progress» старіший за merged M3–M6/M10.
- Candidate stories «таблиць немає» — історична база 2026-11-24, не поточний стан після #12/#14/#21.
- Старі D117, CI та V-block `pending` — історичні звіти; звіряти з PR/новими артефактами й точною межею приймання, а не переносити автоматично в backlog.
