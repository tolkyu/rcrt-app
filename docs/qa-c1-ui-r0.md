# C1-UI-R0 — незалежна QA, 2026-12-04

**STATUS: DONE. Scoped PASS:** helper-checkpoint, без блокувальних QA-знахідок. Це не приймання C1, реального маршруту або merge до main.

## Межі та докази

- Роль: qa-engineer, High; MEDIUM complexity / critical PII transport risk. База/HEAD `03444951ce89135c5dd602f231f45ec5eaf2f30c`, гілка `tolkyu/c1-ui-recovery`.
- Read-only перевірено чотири нові файли, 385 рядків: `lib/candidate-filters.ts`, `lib/candidate-navigation.ts`, `tests/unit/candidates/filters.test.ts`, `tests/unit/candidates/navigation.test.ts`. Власність QA: цей звіт та ignored `.cache/c1-r0-qa-*`.
- Root lease `codex-c1-ui-recovery-20261204` підтверджено через `node scripts/ai-edit-lease.mjs status`; окрему lease не створено. Інші агенти/файли та збережені WIP/captures не змінені.
- Контракт: STORY-CAND-04-1 (CAND-04), ADR-021 B-2/B-6 і поточні read-API errata; чинні `lib/schemas/candidate.ts`, `server/http/define-route.ts:108` перевірено для API-межі.
- Прочитано [producer checkpoint](../.cache/c1-ui-r0-20261204.md) та [незалежний security PASS](security/review-c1-ui-r0.md). Producer-результати нижче є записаними доказами, а не повторними запусками QA. Незалежний critical code-review/recheck APPROVED повідомив orchestrator.

## AC: позитивні та негативні перевірки

| Межа                                                                         | Доказ                                                                                                                                                                                         | Результат                                                            |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| URL сторінки не містить пошукового тексту/PII, cursor, selection чи fragment | Proof 1: вхідний URL із q/cursor/app/candidate/hash, дубльованим stage і синтетичними email/телефоном/ім'ям у трьох ID; після очищення — точний `/candidates`                                 | PASS                                                                 |
| Невалідні ID не ламають наступні валідні зміни                               | Proof 1: після кожного з трьох невалідних рядків — два швидкі оновлення; uppercase UUID нормалізовано, stage/source/owner збережено, історія не росте при default replace                     | PASS                                                                 |
| History metadata і storage                                                   | Proof 1: початковий state із синтетичним текстом замінено на null; два попередньо записані storage sentinel залишаються єдиними значеннями. Proof 2: null state після Back/Forward            | PASS у звичайному jsdom history                                      |
| Push і відновлення фільтрів                                                  | Proof 2: два push додають рівно два записи; справжні події popstate після Back/Forward відновлюють точні URL без fragment                                                                     | PASS у jsdom; Next integration OPEN                                  |
| API GET зберігає дозволений контракт                                         | Proof 3: повторні stage/source, нормалізований vacancyId, poolOnly та незмінний opaque cursor проходять реальну candidateListQuerySchema; телефон у ownerId вилучено; точний allowlist ключів | PASS; cursor shape перевіряє схема, серверне opening тут не виконано |
| SSR input і прихований pool                                                  | Proof 4: навіть одноелементний array ID і дубльований stage відкинуто; q/tags/cursor відсутні; capability=false прибирає лише pool, решта валідних фільтрів зберігається                      | PASS; capability не є authz                                          |
| Типи та невиконаний tags-контракт                                            | Source/test review: schema-derived Pick + tags?: never на обох API-helper межах, type assertion у producer suite                                                                              | PASS для явного виключення; tags UI/autocomplete OPEN                |

Proof імпортує реальні helper-модулі, jsdom та API Zod-схему. Моків history, parser або serializer немає. Ручне збирання query-значень для schema parse не є запуском route handler. Чинний HTTP parser зберігає повторні значення через getAll; це перевірено читанням його owning source.

## Команди та результати

Виконано незалежно:

- `node --import tsx --test .cache/c1-r0-qa-proof.mjs` — **4/4 PASS**, fail/skip/cancelled=0, без repair. Запуск через `2>&1 | Tee-Object -FilePath .cache/c1-r0-qa-proof.log`; у логу всі чотири успішні результати.
- `rg -n 'candidate-filters|candidate-navigation' app components lib tests/unit/candidates` — лише navigation helper і два нові unit-файли; production consumer у app/components відсутній.
- `git check-ignore .cache/c1-r0-qa-proof.mjs .cache/c1-r0-qa-proof.log .cache/c1-r0-qa-hashes-before.json .cache/c1-r0-qa-hashes-after.json` — усі чотири артефакти ignored.
- `corepack pnpm exec prettier --check docs/qa-c1-ui-r0.md` — PASS після форматування звіту.

Перевірено у producer checkpoint, без дублювання запусків:

- `corepack pnpm exec vitest run --project unit tests/unit/candidates/filters.test.ts tests/unit/candidates/navigation.test.ts` — фінальні **25/25 PASS**, два файли.
- `corepack pnpm exec eslint lib/candidate-filters.ts lib/candidate-navigation.ts tests/unit/candidates/filters.test.ts tests/unit/candidates/navigation.test.ts --max-warnings=0` — PASS.
- `corepack pnpm exec prettier --check lib/candidate-filters.ts lib/candidate-navigation.ts tests/unit/candidates/filters.test.ts tests/unit/candidates/navigation.test.ts` — PASS.
- `corepack pnpm typecheck` (`next typegen && tsc --noEmit`) — PASS.
- Failing-before WIP збережено: 18 pass / 4 fail (зокрема витік `synthetic%40example.com` у vacancy/vertical/owner); sibling GET regression 15 pass / 1 fail (телефон/email у vacancyId/ownerId). Два bounded privacy repairs успішні; проміжні 23/23 та фінальні 25/25 не підмінено одним результатом. QA їх не змінювала і не виконувала третього repair.

Не запускалися build/server/browser/Playwright/DB/integration/Newman/perf/PNG; це явне обмеження assignment під час exclusive R2 QA. Немає production consumer/static route import, тому немає зміненого shared screen або виміряного route bundle. Повні 25 тестів не повторено: source незмінний, нової помилки немає.

## Незмінність source/tests

SHA-256 однакові до/після proof; JSON-пари збережено у `.cache/c1-r0-qa-hashes-{before,after}.json`. Початкові PowerShell Get-FileHash результати збігаються з proof.

| Файл                                     | SHA-256                                                          |
| ---------------------------------------- | ---------------------------------------------------------------- |
| lib/candidate-filters.ts                 | b1aca7221ae12c3d39a20d0f3ec0000375f9e57bf119c2253f4044d150aeb08d |
| lib/candidate-navigation.ts              | 605539ada51c6569a035eca4e1a08d1af8d34def3776a47deececa4d27e24e65 |
| tests/unit/candidates/filters.test.ts    | c81977b0f614059b4d0de738b93fbc2f67af059e192a1806645c9858d8897ce5 |
| tests/unit/candidates/navigation.test.ts | 7e299a1e7aa2242d702e0724d5489c95c069fbb66a77c1947104dc804c640e32 |

## Engineering self-check — заповнені релевантні пункти

- **checked:** PII/query rule: негативні ID, вхідний q/cursor/selection/hash, metadata; позитивні валідні ID та дозволений GET cursor. POST transport не реалізовано цим slice.
- **checked:** pure helpers мають table units; негативні validation paths і відновлення після них перевірено незалежно. Без часу доби, seed, DB, мережі або sleeps; Back/Forward чекає реальну popstate.
- **checked:** один набір stage/source constants; schema-derived API тип, спільні parser/ID validator; немає нового server eligibility/authz predicate або branded scope cast.
- **checked:** розмір найбільшого модуля 136 рядків, чотири implementation/test-файли разом 385. Немає any, suppressions, stub, TODO, blanket catch, логування чи persistence.
- **checked:** comments/deslop review застосовано read-only; public contracts і ADR-пояснення короткі, HOLD/MUST KILL=0, видалень=0. Тести та source не переписувалися під результат.
- **checked:** producer units/lint/typecheck/format відокремлено від власних 4 proof-тестів. QA Markdown проходить Prettier. Source hashes незмінні; tsconfig, lockfile, screenshots і tracked files поза ownership не змінено.
- **checked:** consumer search охопив app/components/lib/tests; source shared screen не змінює. D129: без повтору повного passing suite; без важкого запуску або сторонніх процесів.
- **checked:** failing-before evidence та обидва успішні ремонти збережені у producer checkpoint; QA ремонту не робила. Відхилень від binding spec або security findings, які потребують нової PROGRESS gap, не знайдено.
- **n/a — submit/mutations:** немає submit/editor/IME, mutation lock, idempotency, cache reconciliation/invalidation, retry/toast, unmount success, audit/event, CAS або optimistic write.
- **n/a — lazy/UI:** немає import(), Suspense, chunk/action dependency, rendered form/viewer/DTO, responsive layout, skeleton, animation, cloned child, menu або deferred UI action.
- **n/a — DB/server rules:** немає schema/service/table reader, test boot switch, SQL row ordering, role-field DTO change, live scope delete або scope-predicate extraction; domain/authz coverage не змінюється.
- **n/a — build/perf/screenshots:** жодного route consumer/static import, важкі gates заборонено assignment; runtime performance і фізичні пристрої не вимірювалися.
- **n/a — implementation cleanup:** review не авторизує переписування source; нових implementation-рішень, shared hook або UI-копії немає.

## Code quality (thermo-nuclear)

**Blocking: 0. Non-blocking: 0 у scoped diff.** Немає структурного погіршення, giant file, додаткової generic-абстракції, магічної sanitization, unchecked domain cast або розростання умов у shared flow. Parser перевикористовується для page/update/API mapping; GET serializer ділить ID validation. Navigation wrapper обґрунтований читанням live URL і централізованим вибором history mode. Очевидної перебудови, що прибере істотну складність без зміни контракту, не знайдено. Обмеження API input є явним typed contract, а не прихованим довільним sanitizer.

## Відкриті gates / наступна дія

- Next patched history/router state, reload/session/actor changes, дозволи/denial, скидання infinite-query cursor/cache/pending request та inspector selection потребують реального consumer integration. jsdom це не доводить.
- Раніше створені забруднені history entries або початкові platform logs не можна стерти цим helper. Тут доведено очищення поточного/нового запису у звичайному history.
- GET helper довіряє typed enums та API-owned opaque cursor; він не перевіряє довільні runtime objects, cursor provenance або server opening. Тексти пошуку мають іти через POST у R1.
- Tags UI/autocomplete залишається невиконаним. Повне приймання STORY-CAND-04-1/C1 і merge до main **OPEN**. Далі — окремий POST search/query slice та його critical review/security/consumer gates.

Середовище: Node 24.18.0, pnpm 11.3.0; незалежна QA без subagents, commit/push/PR і без env/secrets. Model/effort: assigned critical High; точний runtime model, usage/cost і зіставний elapsed baseline недоступні. Чотири proof-тести: 1.574 s за test runner; це тривалість тестів, не performance benchmark.
