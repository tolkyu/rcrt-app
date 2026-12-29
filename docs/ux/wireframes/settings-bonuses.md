# Wireframe — Налаштування › Бонуси — `/settings/bonuses` [BONUS-01, BONUS-17, BONUS-18, D301–D303, ADR-032 §8, §11]

Pattern source: «Довідник посад» (`position-catalog.md`): same vertical switch, «Показати неактивні», table from 768 px and cards below. Texts: stories `phase-4-1.md` §13 and `messages/uk.json`.

## Access

| Role                         | Sees                                      |
| ---------------------------- | ----------------------------------------- |
| Admin (2FA)                  | All verticals; row action «Редагувати»    |
| Head Recruiter               | Own vertical, read-only; no action column |
| Everyone else, incl. Фінанси | No menu item; HTTP 404                    |

Menu: «Налаштування → Бонуси». For a Head Recruiter it is the only settings section and never the landing page. One tab only, so no tab bar.

## List

| Element | Rule                                                                                                     |
| ------- | -------------------------------------------------------------------------------------------------------- |
| Header  | «Бонуси»                                                                                                 |
| Filters | «Вертикаль» (several only), «Пошук» by name, «Показати неактивні»                                        |
| Row     | Посада (+ «Неактивна» chip) · «1 000 USD · 30/70» / «100%» or «Без бонусу» · action                      |
| Groups  | By vertical when «Усі вертикалі»                                                                         |
| States  | Skeleton; «Не вдалося завантажити бонуси.» + retry; «Посад ще немає»; all inactive; search finds nothing |

## Dialog (Admin)

| Element            | Rule                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Title              | Position name; below it the stored value                                                                                     |
| «Сума бонусу, USD» | Whole dollars 1 – 1 000 000; hint «Нова сума діятиме лише для кандидатів, доданих після зміни.»                              |
| «Схема виплати»    | Two radios; nothing selected while the position has no bonus, the stored scheme otherwise                                    |
| «Причина зміни»    | Required, up to 500 characters                                                                                               |
| Buttons            | «Прибрати бонус» (only with a bonus) · «Скасувати» · «Зберегти суму» (disabled with «Змін немає.»)                           |
| Pending            | Only the pressed button reads «Зберігаємо…»; one request per press                                                           |
| Success            | Toast «Бонус збережено», dialog closes, focus returns to the row action; a success toast is hidden while this dialog is open |

| Failure                    | Shown                                                                    |
| -------------------------- | ------------------------------------------------------------------------ |
| 400                        | Error at the field, focus moves there                                    |
| 409 `STALE_STATE`          | «Дані вже змінилися», new stored value; typed text stays                 |
| 409 `NOTHING_CHANGED`      | «Змін немає.»                                                            |
| 403, 429, offline, 5xx     | Banner in the dialog; typed text stays; retry reuses the Idempotency-Key |
| 401 `MFA_REQUIRED`         | 2FA alert with a link back                                               |
| 404                        | Toast, dialog closes, list refreshes                                     |
| Dialog chunk fails to load | Toast «Не вдалося завантажити дані»; the page stays                      |

Requests and the pending queue (BONUS-17 for the Head Recruiter) are added in slice c2.
