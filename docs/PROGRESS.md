# PROGRESS

## Коротко: стан проєкту

Оновлено 29.12.2026. Цю сторінку оновлюємо, коли готова частина потрапляє в `main`.

| Фаза | Що входить                                                                          | Стан               |
| ---- | ----------------------------------------------------------------------------------- | ------------------ |
| 0    | Вимоги, архітектура, дизайн-основа                                                  | готово, 31.10.2026 |
| 1    | Вхід, ролі, вертикалі, налаштування, журнал дій                                     | готово             |
| 2    | Вакансії, кандидати, резюме, пошук, дублікати                                       | готово             |
| 3    | Етапи найму: розподіл, співбесіда, поліграф, офер, випробувальний термін, коментарі | готово, 29.12.2026 |
| 4    | Бонуси рекрутерів, потім статистика                                                 | в роботі           |
| 5    | Архів і сповіщення                                                                  | не почато          |
| 6    | Telegram: спершу питання власнику                                                   | не почато          |
| —    | Повний редизайн, після фази 6                                                       | заплановано        |
| 7    | Фінальні перевірки, відео для ролей, запуск                                         | не почато          |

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

## Current work

- Branches, order of work and open findings: [CLAUDE_HANDOFF](CLAUDE_HANDOFF.md).
- Phase 4.1 design: [ADR-032](adr/032-bonuses-phase-4-1.md), [stories](stories/phase-4-1.md). Statistics: [ADR-033](adr/033-statistics-phase-4-2.md), [stories](stories/phase-4-2.md).
- Codex HARNESS-V2 (local): see [ai-harness](ai-harness.md).

## Latest on main

- 2026-12-29, Phase 4.1 first parts (PR 181): amount and scheme per position, amount fixed when a candidate is added to a vacancy, migrations `0051`, `0052`.
- 2026-12-29, Phase 3 complete (last PR 177). Deployment: count `OPEN` vacancies with all places taken (expected 0), then migrations `0049`, `0050` outside working hours.

## Open gaps and later phases

| Item                                                                                    | When           |
| --------------------------------------------------------------------------------------- | -------------- |
| Notification delivery, bell, staff reminders                                            | Phase 5        |
| PII purge, restore, Deleted archive, purge tests over candidate PII                     | Phase 5        |
| Orphan Supabase auth users cron                                                         | Jobs / Phase 6 |
| Telegram bot: scope not defined, ask the owner                                          | Phase 6        |
| Demo videos per role (remind the owner at start), antivirus for files, tech debt (D126) | Phase 7        |
| Staging checks: pooler, region, cold start, Realtime private-only setting, real devices | Before launch  |

## History

Full log, known limits per slice and the owner decisions log: [progress through 2026-12-29](archive/progress-through-2026-12-29.md), [earlier](archive/progress-through-2026-11-17.md). Decisions are also in PRD §14. Search with `rg`, never read whole.
