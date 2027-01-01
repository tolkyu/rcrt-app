import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';

const VIEWPORTS = {
  desktop: 'компʼютер',
  tablet: 'планшет',
  mobile: 'телефон',
};
const THEMES = { light: 'світла', dark: 'темна' };
const STANDARD = [
  'desktop-light',
  'desktop-dark',
  'mobile-light',
  'mobile-dark',
];
const STYLE =
  'body{margin:32px;background:#f8fafc;color:#0f172a;font:16px/1.5 system-ui}section{margin:40px 0}.screen{margin:0;font-size:14px;font-weight:600;color:#475569}h2{margin:16px 0 8px;font-size:20px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:24px}figure{margin:0}img{width:100%;border:1px solid #94a3b8;border-radius:12px}figcaption{padding:8px 0}nav ul{columns:2 320px;padding-left:20px}a{color:#4338ca}';

const capitalize = (text) => text[0].toLocaleUpperCase('uk') + text.slice(1);
const caption = (label, variant) => {
  const [viewport, theme] = variant.split('-');
  return capitalize(
    [label, VIEWPORTS[viewport], THEMES[theme]].filter(Boolean).join(' · '),
  );
};
const html = (title, body) => `<!doctype html>
<html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
<h1>${title}</h1>
${body}</html>\n`;

const groups = [
  {
    screen: 'Вхід і публічні сторінки',
    role: 'без входу',
    roles: [],
    states: [
      { file: '01-public-login', heading: 'Вхід — форма входу' },
      { file: '26-public-login-sent', heading: 'Вхід — посилання надіслано' },
      {
        file: '26-public-login-google-mismatch',
        heading: 'Вхід — Google-акаунт не збігається із запрошенням',
      },
      {
        file: '26-public-login-google-failed',
        heading: 'Вхід — не вдалося увійти через Google',
      },
      {
        file: '26-public-login-deactivated',
        heading: 'Вхід — обліковий запис деактивовано',
      },
      {
        file: '22-public-login-google',
        heading:
          'Вхід — з кнопкою «Увійти через Google» (коли вхід через Google увімкнено)',
      },
      {
        file: '02-public-confirm',
        heading: 'Вхід — підтвердження за посиланням',
      },
      {
        file: '03-public-confirm-invalid',
        heading: 'Вхід — недійсне посилання',
      },
      {
        file: '21-public-invite-valid',
        heading:
          'Запрошення — дійсне: імʼя, пошта, ролі й термін дії (приклад: Марина Савчук, HR-менеджер у двох вертикалях)',
      },
      {
        file: '22-public-invite-google',
        heading: 'Запрошення — з кнопкою «Прийняти через Google»',
      },
      {
        file: '04-public-invite-invalid',
        heading: 'Запрошення — недійсне посилання',
      },
      { file: '05-public-session-expired', heading: 'Сесію завершено' },
      {
        file: '01-public-not-found',
        heading: 'Сторінку не знайдено (404)',
        dir: 'foundation',
      },
    ],
  },
  {
    screen: 'Двофакторна автентифікація (2FA)',
    role: 'Тімлід, Адміністратор',
    roles: ['Тімлід', 'Адміністратор'],
    states: [
      {
        file: '19-team-lead-mfa-setup-optional',
        label: 'за бажанням',
        heading: '2FA — налаштування за бажанням (Тімлід: QR-код і ключ)',
      },
      {
        file: '19-admin-mfa-setup-backup',
        label: 'резервний пристрій',
        heading: '2FA — додати резервний пристрій (Адміністратор)',
      },
      {
        file: '20-admin-mfa-verify-form',
        label: 'код',
        heading: '2FA — підтвердження входу кодом (Адміністратор)',
      },
      {
        file: '20-admin-mfa-verify-wrong-code',
        label: 'невірний код',
        heading: '2FA — невірний код',
      },
    ],
  },
  {
    screen: 'Профіль',
    role: 'усі ролі',
    roles: [
      'Керівник рекрутингу',
      'Рекрутер',
      'Тімлід',
      'Керівник HR',
      'HR-менеджер',
      'Фінансист',
      'Адміністратор',
    ],
    states: [
      {
        file: '15-team-lead-profile',
        label: 'тімлід',
        heading:
          'Профіль — Тімлід (Василь Мороз): одна вертикаль, у меню «Вакансії» і «Профіль». Так само бачать Керівник рекрутингу й Рекрутер',
      },
      {
        file: '15-head-hr-profile',
        label: 'керівник HR',
        heading:
          'Профіль — Керівник HR (Наталія Кравченко): дві вертикалі й перемикач «Усі мої вертикалі». Так само бачить HR-менеджер',
      },
      {
        file: '15-finance-profile',
        label: 'фінансист',
        heading:
          'Профіль — Фінансист (Ірина Романенко): без вертикалей, вхід підтверджено кодом 2FA',
      },
      {
        file: '18-admin-profile',
        label: 'адміністратор',
        heading:
          'Профіль — Адміністратор (Іван Коваленко): у меню ще «Налаштування»',
      },
    ],
  },
  {
    screen: 'Налаштування без доступу',
    role: 'усі ролі, крім Адміністратора',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '16-head-recruiter-settings-denied',
        heading:
          'Налаштування — «Сторінку не знайдено» в застосунку (приклад: Керівник рекрутингу; так само для всіх ролей, крім Адміністратора)',
      },
    ],
  },
  {
    screen: 'Журнал дій',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      { file: '25-admin-audit-loading', heading: 'Журнал дій — завантаження' },
      {
        file: '25-admin-audit-error',
        heading: 'Журнал дій — помилка з можливістю повторити',
      },
      {
        file: '25-admin-audit-empty',
        heading: 'Журнал дій — записів не знайдено',
      },
      {
        file: '25-admin-audit-period-invalid',
        heading: 'Журнал дій — період довший за рік',
      },
      {
        file: '25-admin-audit-json',
        heading: 'Журнал дій — деталі у форматі JSON',
      },
      {
        file: '25-admin-audit-not-found',
        heading: 'Журнал дій — запис недоступний або відсутній',
      },
      {
        file: '06-admin-audit-list',
        label: 'список',
        heading: 'Журнал дій — усі записи за останні 7 днів',
      },
      {
        file: '06-admin-audit-detail',
        label: 'деталі',
        heading: 'Журнал дій — деталі успішного запису',
      },
      {
        file: '06-admin-audit-detail-denied',
        label: 'відмова',
        heading: 'Журнал дій — деталі відмови з причиною',
      },
      {
        file: '06-admin-audit-actors',
        label: 'хто',
        heading: 'Журнал дій — пошук автора («Хто»)',
      },
      {
        file: '06-admin-audit-multi',
        label: 'кілька дій',
        heading: 'Журнал дій — вибрано кілька дій',
      },
      {
        file: '06-admin-audit-actions',
        label: 'вибір дій',
        heading: 'Журнал дій — згрупований вибір дій',
      },
      {
        file: '06-admin-audit-security',
        label: 'безпека',
        heading: 'Журнал дій — входи та безпека',
      },
      {
        file: '06-admin-audit-newer',
        label: 'новіші',
        heading: 'Журнал дій — «Показати новіші» після старіших записів',
      },
    ],
  },
  {
    screen: 'Навігація',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '07-admin-navigation-open',
        heading: 'Навігація — відкрите меню',
        variants: ['tablet-light', 'tablet-dark'],
      },
      {
        file: '07-admin-navigation-direct',
        heading: 'Навігація — прямі посилання на телефоні',
        variants: ['mobile-light', 'mobile-dark'],
      },
    ],
  },
  {
    screen: 'Користувачі та ролі',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      { file: '08-admin-users-list', heading: 'Користувачі та ролі — список' },
      {
        file: '23-admin-users-loading',
        heading: 'Користувачі та ролі — завантаження',
      },
      {
        file: '23-admin-users-error',
        heading: 'Користувачі та ролі — помилка з можливістю повторити',
      },
      {
        file: '23-admin-users-empty',
        heading: 'Користувачі та ролі — нікого не знайдено',
      },
      {
        file: '08-admin-users-filters',
        heading: 'Користувачі та ролі — мобільні фільтри',
        variants: ['mobile-light', 'mobile-dark'],
      },
      { file: '09-admin-invite-dialog', heading: 'Запросити користувача' },
      {
        file: '24-admin-user-self',
        heading: 'Картка адміністратора — власну 2FA і доступ захищено',
      },
      {
        file: '24-admin-user-not-found',
        heading: 'Картка користувача — недоступний або відсутній користувач',
      },
      {
        file: '24-admin-reset-mfa-dialog',
        heading: 'Скинути 2FA — підтвердження з обовʼязковою причиною',
      },
      {
        file: '24-admin-reset-mfa-incomplete',
        heading: 'Скинути 2FA — частково виконано, можна повторити',
      },
      {
        file: '10-admin-user-drawer-profile',
        label: 'профіль',
        heading: 'Картка користувача — профіль і ролі',
      },
      {
        file: '10-admin-user-drawer-history',
        label: 'історія',
        heading: 'Картка користувача — історія',
      },
      {
        file: '11-admin-user-invite-actions',
        label: 'дії',
        heading: 'Прострочене запрошення — дії',
      },
      {
        file: '11-admin-user-invite-revoke',
        label: 'відкликання',
        heading: 'Прострочене запрошення — підтвердження відкликання',
      },
      {
        file: '11-admin-user-change-email-menu',
        label: 'меню',
        heading: 'Змінити email — меню «⋯»',
      },
      {
        file: '11-admin-user-change-email-dialog',
        label: 'діалог',
        heading: 'Змінити email — діалог',
      },
      {
        file: '11-admin-user-change-email-taken',
        label: 'зайнята адреса',
        heading: 'Змінити email — адреса вже зайнята',
      },
      {
        file: '12-admin-user-roles-dialog',
        label: 'матриця',
        heading: 'Змінити ролі — матриця доступу',
      },
      {
        file: '12-admin-user-roles-remove',
        label: 'зняття',
        heading: 'Змінити ролі — підтвердження зняття',
      },
      {
        file: '13-admin-user-deactivate-dialog',
        label: 'причина',
        heading: 'Деактивувати — підтвердження з причиною',
      },
      {
        file: '13-admin-user-deactivate-failed',
        label: 'незавершено',
        heading: 'Деактивувати — блокування входу не завершено',
      },
      {
        file: '13-admin-user-reactivate-card',
        label: 'картка',
        heading: 'Активувати знову — картка деактивованого користувача',
      },
      {
        file: '13-admin-user-reactivate-dialog',
        label: 'ролі',
        heading: 'Активувати знову — вибір попередніх ролей',
      },
    ],
  },
  {
    screen: 'Вертикалі',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '17-admin-verticals-list',
        label: 'список',
        heading: 'Вертикалі — список (Гемблінг, Крипто)',
      },
      {
        file: '17-admin-verticals-create',
        label: 'нова',
        heading: 'Вертикалі — нова вертикаль',
      },
      {
        file: '17-admin-verticals-duplicate',
        label: 'назва зайнята',
        heading: 'Вертикалі — вертикаль з такою назвою вже існує',
      },
      {
        file: '17-admin-verticals-rename',
        label: 'перейменування',
        heading: 'Вертикалі — перейменування: назва ще не змінилася',
      },
      {
        file: '17-admin-verticals-empty',
        label: 'порожньо',
        heading: 'Вертикалі — порожній стан (приклад: вертикалей ще немає)',
      },
    ],
  },
  {
    screen: 'Пріоритети тімлідів',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '14-admin-priorities-list',
        label: 'список',
        heading:
          'Пріоритети тімлідів — Гемблінг (Василь Мороз П0, Тарас Лисенко П1)',
      },
      {
        file: '14-admin-priorities-edited',
        label: 'рівні пріоритети',
        heading: 'Пріоритети тімлідів — рівні пріоритети та незбережена зміна',
      },
      {
        file: '14-admin-priorities-unset',
        label: 'без пріоритету',
        heading: 'Пріоритети тімлідів — група «Без пріоритету»',
      },
      {
        file: '14-admin-priorities-conflict',
        label: 'конфлікт',
        heading: 'Пріоритети тімлідів — зміни іншого адміністратора',
      },
      {
        file: '14-admin-priorities-empty',
        label: 'порожньо',
        heading:
          'Пріоритети тімлідів — вертикаль без тімлідів (приклад: «Дейтинг»)',
      },
    ],
  },
];

const VAC = 'phase-2';
const LIGHT = ['desktop-light'];
const BOTH = ['desktop-light', 'mobile-light'];
const groups2 = [
  ...[
    ['admin', 'Адміністратор'],
    ['head-recruiter', 'Керівник рекрутингу'],
    ['recruiter', 'Рекрутер'],
  ].map(([role, label]) => ({
    screen: 'Власні чернетки вакансій',
    role: label,
    roles: [label],
    states: [
      ['draft-list', 'Список власних чернеток'],
      ['draft-menu', 'Меню чернетки'],
      ['draft-card', 'Картка чернетки'],
      ['edit-loaded', 'Редагування чернетки'],
      ['edit-stale', 'Чернетка змінилася — введені значення збережено'],
    ].map(([state, title]) => ({
      file: `41-${role}-vacancy-form-${state}`,
      heading: `${title} (${label})`,
      dir: VAC,
    })),
  })),
  {
    screen: 'Скасування й видалення чернетки',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      ['cancel-empty', 'Скасування — причина обов’язкова'],
      ['cancel-filled', 'Скасування — багаторядкова причина'],
      ['cancel-max-reason', 'Скасування — причина на межі 500 символів'],
      ['cancel-stale', 'Скасування — дані вже змінилися'],
      ['cancel-long-title', 'Скасування — назва на межі 200 символів'],
      [
        'cancel-long-title-320',
        'Скасування — назва на межі 200 символів, екран 320 px',
      ],
      ['cancel-pending', 'Скасування — очікування відповіді'],
      ['delete-draft', 'Видалення чернетки'],
      ['delete-cancelled', 'Видалення скасованої чернетки'],
      ['cancelled-card', 'Картка скасованої чернетки'],
    ].map(([state, title]) => ({
      file: `41-recruiter-vacancy-form-${state}`,
      heading: title,
      dir: VAC,
      ...(state.endsWith('-320')
        ? { variants: ['mobile-light', 'mobile-dark'] }
        : {}),
    })),
  },
  ...[
    ['admin', 'Адміністратор'],
    ['head-recruiter', 'Керівник рекрутингу'],
    ['recruiter', 'Рекрутер'],
  ].map(([role, label]) => ({
    screen: 'Створення вакансії',
    role: label,
    roles: [label],
    states: [
      ['empty', 'Порожня форма'],
      ['draft-errors', 'Мінімальні поля чернетки — помилки'],
      ['position-picker', 'Вибір посади'],
      ['filled', 'Заповнена форма'],
      ['salary-errors', 'Помилки зарплатної вилки'],
      ['rate-limited', 'Обмеження частоти — значення збережено'],
      ['publish-errors', 'Публікація — зведення помилок'],
    ].map(([state, title]) => ({
      file: `40-${role}-vacancy-form-${state}`,
      heading: `${title} (${label})`,
      dir: 'phase-2',
    })),
  })),
  {
    screen: 'Чернетки та форми — нові стани (Рекрутер)',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      [
        '41',
        'incomplete-draft-menu',
        'Чернетка без посади — «Опублікувати» недоступне, причина в меню',
        BOTH,
      ],
      [
        '41',
        'incomplete-draft-card',
        'Чернетка без посади — причина біля кнопки «Опублікувати» (підказка на компʼютері, текст на телефоні)',
        BOTH,
      ],
      [
        '41',
        'drafts-empty',
        'Чернетки 0 — порожній список власних чернеток',
        BOTH,
      ],
      ['41', 'edit-loading', 'Редагування — завантаження форми', LIGHT],
      [
        '41',
        'edit-not-draft',
        'Редагування — вакансію вже опубліковано, форми немає',
        LIGHT,
      ],
      [
        '41',
        'publish-refused',
        'Редагування — публікацію відхилено: посада неактивна, поле позначено',
        BOTH,
      ],
      [
        '41',
        'toast-published',
        'Сповіщення — вакансію опубліковано, дія «Відкрити»',
        BOTH,
      ],
      [
        '40',
        'position-empty',
        'Створення — у вертикалі немає активних посад',
        LIGHT,
      ],
      [
        '40',
        'draft-limit',
        'Створення — ліміт чернеток: «Зберегти чернетку» недоступна, причина в підказці (компʼютер) або під кнопкою (телефон)',
        BOTH,
      ],
      [
        '40',
        'pending-create',
        'Створення — очікування відповіді сервера',
        LIGHT,
      ],
      ['40', 'loading', 'Створення — завантаження форми', LIGHT],
      [
        '40',
        'leave-guard',
        'Створення — вихід із формою без збереження: діалог і шторка',
        ['desktop-light', 'desktop-dark', 'mobile-light', 'mobile-dark'],
      ],
    ].map(([prefix, state, heading, variants]) => ({
      file: `${prefix}-recruiter-vacancy-form-${state}`,
      heading,
      dir: VAC,
      variants,
    })),
  },
  {
    screen: 'Створення вакансії — зміна вертикалі',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '40-admin-vacancy-form-vertical-changed',
        heading:
          'Зміна вертикалі — посаду й тімліда скинуто, про це сказано під полем',
        dir: VAC,
        variants: LIGHT,
      },
    ],
  },
  {
    screen: 'Вакансії — порожній список без права створювати',
    role: 'Тімлід, Керівник HR, HR-менеджер',
    roles: ['Тімлід', 'Керівник HR', 'HR-менеджер'],
    states: [
      {
        file: '32-team-lead-vacancies-empty',
        heading:
          'Вакансії — вакансій поки немає: без кнопки створення (так само Керівник HR і HR-менеджер)',
        dir: VAC,
        variants: LIGHT,
      },
    ],
  },
  {
    screen: 'Нова вакансія без доступу',
    role: 'HR-менеджер, Керівник HR, Тімлід, Фінансист',
    roles: ['HR-менеджер', 'Керівник HR', 'Тімлід', 'Фінансист'],
    states: [
      {
        file: '40-hr-vacancy-form-denied',
        heading:
          'Нова вакансія — «Сторінку не знайдено» (справжній HTTP 404): так само Керівник HR, Тімлід і Фінансист',
        dir: VAC,
        variants: LIGHT,
      },
    ],
  },
  {
    screen: 'Вакансії — список',
    role: 'Адміністратор, Керівник рекрутингу, Рекрутер, Тімлід, Керівник HR',
    roles: [
      'Адміністратор',
      'Керівник рекрутингу',
      'Рекрутер',
      'Тімлід',
      'Керівник HR',
    ],
    states: [
      {
        file: '30-admin-vacancies-list',
        label: 'адміністратор',
        dir: VAC,
        heading:
          'Вакансії — Адміністратор бачить усі 12 вакансій обох вертикалей; праворуч огляд вибраної вакансії (на телефоні — картки)',
      },
      {
        file: '30-head-recruiter-vacancies-list',
        label: 'керівник рекрутингу',
        dir: VAC,
        heading:
          'Вакансії — Керівник рекрутингу бачить лише вакансії Гемблінгу (9 з 12)',
      },
      {
        file: '30-recruiter-vacancies-list',
        label: 'рекрутер',
        dir: VAC,
        heading:
          'Вакансії — Рекрутер (Марія Шевченко): призначені вакансії та вільні відкриті у своїй вертикалі',
      },
      {
        file: '30-team-lead-vacancies-list',
        label: 'тімлід',
        dir: VAC,
        heading:
          'Вакансії — Тімлід (Василь Мороз): лише власні вакансії, зокрема з дуже довгою назвою',
      },
      {
        file: '30-head-hr-vacancies-list',
        label: 'керівник HR',
        dir: VAC,
        heading:
          'Вакансії — Керівник HR бачить усі вакансії двох вертикалей. Так само бачить HR-менеджер',
      },
    ],
  },
  {
    screen: 'Кандидати — список',
    role: 'Адміністратор, Керівник рекрутингу, Рекрутер, Тімлід, Керівник HR, HR-менеджер, Фінансист',
    roles: [
      'Адміністратор',
      'Керівник рекрутингу',
      'Рекрутер',
      'Тімлід',
      'Керівник HR',
      'HR-менеджер',
      'Фінансист',
    ],
    states: [
      {
        file: '60-admin-candidates-list',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — Адміністратор бачить усіх кандидатів: пошук і фільтри в одному рядку, «Лише резерв», таблиця з шістьма колонками (на телефоні — картки з кнопкою «Фільтри»)',
      },
      {
        file: '60-head-recruiter-candidates-list',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — Керівник рекрутингу бачить кандидатів своєї вертикалі, з «Лише резерв»',
      },
      {
        file: '60-recruiter-candidates-list',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — Рекрутер бачить своїх кандидатів і резерв, з «Лише резерв»',
      },
      {
        file: '60-team-lead-candidates-list',
        label: 'тімлід',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — Тімлід бачить кандидатів своїх вакансій від етапу «Передано тімліду»: без «Лише резерв», пошук лише за імʼям',
      },
      {
        file: '60-head-hr-candidates-list',
        label: 'керівник HR',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — Керівник HR бачить кандидатів, що дійшли до поліграфа: без «Лише резерв»',
      },
      {
        file: '60-hr-candidates-list',
        label: 'HR-менеджер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — HR-менеджер бачить кандидатів, що дійшли до поліграфа, у двох вертикалях',
      },
      {
        file: '61-admin-candidates-loading',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading: 'Кандидати — скелет списку під час читання',
      },
      {
        file: '61-admin-candidates-empty-scope',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading: 'Кандидати — у доступному колі ще немає кандидатів',
      },
      {
        file: '62-admin-candidates-filtered-empty',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — «Нічого не знайдено за фільтрами»; «Скинути фільтри» стоїть у панелі фільтрів',
      },
      {
        file: '63-admin-candidates-rate-limited',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading: 'Кандидати — забагато запитів: зачекати хвилину й повторити',
      },
      {
        file: '63-admin-candidates-error',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading: 'Кандидати — «Не вдалося завантажити кандидатів» з повтором',
      },
      {
        file: '63-admin-candidates-options-error',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — «Не вдалося завантажити фільтри»: власне повідомлення з поясненням і повтором, панель фільтрів на місці',
      },
      {
        file: '64-admin-candidates-search-too-short',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — «Введіть щонайменше 3 символи»: запит не надсилається, місце під підказку зарезервоване, у списку пояснення',
      },
      {
        file: '65-admin-candidates-pager',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading: 'Кандидати — лічильник і кнопка «Показати ще»',
      },
      {
        file: '65-admin-candidates-pager-21',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — 21 рядок завантажено: «Показано 21 кандидата» і кнопка «Показати ще»',
      },
      {
        file: '66-admin-candidates-filters-applied',
        label: 'адміністратор',
        dir: VAC,
        variants: ['mobile-light', 'mobile-dark'],
        heading:
          'Кандидати — на телефоні кнопка показує кількість застосованих фільтрів «Фільтри (2)»; «Скинути фільтри» стоїть у рядку підказки',
      },
      {
        file: '66-admin-candidates-filter-sheet-active',
        label: 'адміністратор',
        dir: VAC,
        variants: ['mobile-light', 'mobile-dark'],
        heading: 'Кандидати — нижня панель фільтрів із вибраними значеннями',
      },
      {
        file: '66-admin-candidates-filter-sheet',
        label: 'адміністратор',
        dir: VAC,
        variants: ['mobile-light', 'mobile-dark'],
        heading:
          'Кандидати — на телефоні фільтри відкриваються в нижній панелі',
      },
      {
        file: '68-admin-candidates-pool-only',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — «Лише резерв»: лише кандидати без активної кандидатури, у кожному рядку позначка «Резерв»',
      },
      {
        file: '67-admin-candidates-closed',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — сервер відповів 404 на читання: перегляд закрито, є кнопка «На початкову сторінку»',
      },
      {
        file: '67-finance-candidates-not-found',
        label: 'фінансист',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Кандидати — Фінансист отримує справжню сторінку 404 з кнопкою «На початкову сторінку»',
      },
    ],
  },
  {
    screen: 'Кандидати — новий кандидат',
    role: 'Рекрутер, Адміністратор',
    roles: ['Рекрутер', 'Адміністратор'],
    states: [
      {
        file: '97-recruiter-candidate-create-empty',
        label: 'рекрутер',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
        heading:
          'Новий кандидат — порожня форма; вертикаль рекрутера задана наперед',
      },
      {
        file: '98-recruiter-candidate-create-errors',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Новий кандидат — помилки полів і перелік угорі, фокус на першому полі',
      },
      {
        file: '99-recruiter-candidate-created',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Новий кандидат — крок після збереження: «Додати до вакансії» і «Відкрити картку»',
      },
      {
        file: '100-recruiter-candidate-create-possible',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Новий кандидат — можливий дублікат: відкрити картку або створити все одно',
      },
      {
        file: '101-recruiter-candidate-create-hidden-duplicate',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Новий кандидат — точний дублікат чужого кандидата: нейтральна відмова без даних',
      },
      {
        file: '105-recruiter-candidate-create-visible-duplicate',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Новий кандидат — точний дублікат свого кандидата: відмова з посиланням на картку',
      },
      {
        file: '106-recruiter-candidate-create-submitting',
        label: 'рекрутер',
        dir: VAC,
        variants: ['desktop-light', 'mobile-light'],
        heading: 'Новий кандидат — збереження триває',
      },
      {
        file: '102-admin-candidate-create-sourcer',
        label: 'адміністратор',
        dir: VAC,
        variants: ['desktop-light', 'mobile-light'],
        heading: 'Новий кандидат — адміністратор обирає, хто знайшов кандидата',
      },
    ],
  },
  {
    screen: 'Кандидати — редагування кандидата',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '103-recruiter-candidate-edit',
        label: 'рекрутер',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
        heading: 'Редагування кандидата — форма з поточними даними',
      },
      {
        file: '104-recruiter-candidate-edit-stale',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Редагування кандидата — дані вже змінив хтось інший: введене лишається, доки не натиснути «Оновити»',
      },
      {
        file: '107-recruiter-candidate-edit-errors',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading: 'Редагування кандидата — помилка поля та перелік угорі',
      },
      {
        file: '108-recruiter-candidate-edit-duplicate',
        label: 'рекрутер',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Редагування кандидата — контакт належить іншому кандидату: відмова з посиланням на картку',
      },
    ],
  },
  {
    screen: 'Головна — ряд показників',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '109-head-recruiter-home-kpi',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Головна — чотири показники: кандидати, відкриті вакансії, на співбесідах, вийшли на роботу цього місяця',
      },
      {
        file: '109-head-recruiter-home-kpi-error',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: ['desktop-light', 'mobile-light'],
        heading:
          'Головна — показники не завантажились: помилка й «Спробувати ще раз» лише в межах ряду',
      },
    ],
  },
  {
    screen: 'Глобальний пошук (Ctrl+K)',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '69-head-recruiter-search-results',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Пошук — кандидат у групі «Кандидати»: ПІБ, посада · компанія, перший результат виділено, підказка клавіш на комп’ютері',
      },
      {
        file: '69-head-recruiter-search-vacancies',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Пошук — вакансії в групі «Вакансії»: назва, номер V-NNNN і статус',
      },
      {
        file: '69-head-recruiter-search-hint',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: ['desktop-light', 'mobile-light'],
        heading:
          'Пошук — «Введіть щонайменше 3 символи»: запит не надсилається',
      },
      {
        file: '69-head-recruiter-search-empty',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: ['desktop-light', 'mobile-light'],
        heading: 'Пошук — «Нічого не знайдено»',
      },
      {
        file: '69-head-recruiter-search-rate-limited',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: ['desktop-light', 'mobile-light'],
        heading:
          'Пошук — забагато запитів (429): повідомлення на місці результатів і кнопка «Повторити»',
      },
      {
        file: '69-head-recruiter-search-pending',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Пошук завантажується — індикатор на кнопці пошуку в шапці, сторінка лишається доступною',
      },
      {
        file: '69-head-recruiter-search-load-failed',
        label: 'керівник рекрутингу',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Пошук не завантажився — повідомлення під шапкою з кнопками «Закрити» та «Оновити сторінку»',
      },
    ],
  },
  {
    screen: 'Вакансії — поділитися посиланням',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '47-admin-vacancy-share-clipboard-blocked',
        dir: VAC,
        variants: LIGHT,
        heading:
          'Поділитися: буфер обміну недоступний — посилання виділено для ручного копіювання',
      },
    ],
  },
  {
    screen: 'Вакансії — картка',
    role: 'Адміністратор, Тімлід, Рекрутер, Керівник рекрутингу',
    roles: ['Адміністратор', 'Тімлід', 'Рекрутер', 'Керівник рекрутингу'],
    states: [
      {
        file: '31-admin-vacancy-detail',
        label: 'термінова',
        dir: VAC,
        heading: 'Картка вакансії — термінова: команда, умови, дати',
      },
      {
        file: '31-admin-vacancy-detail-urgent-on-hold',
        label: 'термінова, призупинена',
        dir: VAC,
        heading:
          'Картка вакансії — термінова на паузі: червоний акцент разом із бейджем статусу',
      },
      {
        file: '31-admin-vacancy-detail-urgent-cancelled',
        label: 'термінова, скасована',
        dir: VAC,
        heading:
          'Картка вакансії — термінова, але скасована: нейтральна позначка без червоного',
      },
      {
        file: '31-admin-vacancy-detail-urgent-filled',
        label: 'термінова, заповнена',
        dir: VAC,
        heading:
          'Картка вакансії — термінова, але заповнена: нейтральна позначка без червоного',
      },
      {
        file: '31-team-lead-vacancy-detail-long-title',
        label: 'довга назва',
        dir: VAC,
        heading:
          'Картка вакансії — дуже довга назва переноситься без горизонтальної прокрутки',
      },
      {
        file: '31-recruiter-vacancy-detail-no-team-lead',
        label: 'без тімліда',
        dir: VAC,
        heading:
          'Картка вакансії — ініціатива рекрутера, тімліда ще не призначено',
      },
      {
        file: '32-head-recruiter-vacancy-not-found',
        label: 'недоступна',
        dir: VAC,
        heading:
          'Картка вакансії — вакансія іншої вертикалі або видалена: «Сторінку не знайдено» (справжній HTTP 404)',
      },
    ],
  },
  {
    screen: 'Вакансії — терміновість',
    role: 'Адміністратор, Керівник рекрутингу, Тімлід',
    roles: ['Адміністратор', 'Керівник рекрутингу', 'Тімлід'],
    states: [
      {
        file: '48-admin-vacancy-urgency-open',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          'Термінова відкрита вакансія — червона шапка й перемикач «Звичайна / Термінова». Так само бачить Керівник рекрутингу',
      },
      {
        file: '48-head-recruiter-vacancy-urgency-filled',
        dir: VAC,
        variants: LIGHT,
        label: 'заповнена',
        heading:
          'Термінова, але заповнена — нейтральна шапка й банер із датою закриття, перемикача немає (Керівник рекрутингу; так само бачить Адміністратор)',
      },
      {
        file: '48-head-recruiter-vacancy-urgency-switching',
        dir: VAC,
        variants: ['mobile-light'],
        heading:
          'Телефон: звичайну вакансію перемикають на термінову — шапка червоніє одразу, ще до відповіді сервера (Керівник рекрутингу)',
      },
      {
        file: '48-team-lead-vacancy-urgency-open',
        dir: VAC,
        variants: ['mobile-light'],
        heading:
          'Телефон, Тімлід: термінова відкрита вакансія — червона шапка, перемикача терміновості немає',
      },
    ],
  },
  {
    screen: 'Вакансії — команда: рекрутери й тімлід',
    role: 'Керівник рекрутингу, Рекрутер',
    roles: ['Керівник рекрутингу', 'Рекрутер'],
    states: [
      {
        file: '49-head-recruiter-vacancy-team-unassigned',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          'Вакансія з ініціативи рекрутера: тімліда й рекрутерів ще немає — кнопки «Призначити тімліда» та «Призначити рекрутера» (Керівник рекрутингу; так само Адміністратор)',
      },
      {
        file: '49-head-recruiter-vacancy-team-assign-dialog',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          '«Призначити рекрутера» — один уже призначений, один вибраний, кількість у кнопці',
      },
      {
        file: '49-head-recruiter-vacancy-team-lead-dialog',
        dir: VAC,
        variants: LIGHT,
        heading:
          '«Призначити тімліда» — попередження, що тімліда призначають лише раз, вибрано одного',
      },
      {
        file: '49-head-recruiter-vacancy-team-remove-confirm',
        dir: VAC,
        variants: LIGHT,
        heading:
          '«Прибрати рекрутера з вакансії?» — останній рекрутер: вакансія стане вільною',
      },
      {
        file: '49-recruiter-vacancy-team-claim-confirm',
        dir: VAC,
        variants: LIGHT,
        label: 'Рекрутер',
        heading:
          'Рекрутер: вільна вакансія — кнопка «Взяти вакансію» у блоці «Команда» і підтвердження',
      },
      {
        file: '49-recruiter-vacancy-team-claim-list',
        dir: VAC,
        variants: ['mobile-light'],
        heading:
          'Телефон, Рекрутер: у списку вільна вакансія з кнопкою «Взяти вакансію» на всю ширину й шторка підтвердження',
      },
    ],
  },
  {
    screen: 'Вакансії — статуси: призупинити, скасувати, відкрити знову',
    role: 'Керівник рекрутингу, Тімлід',
    roles: ['Керівник рекрутингу', 'Тімлід'],
    states: [
      {
        file: '50-head-recruiter-vacancy-status-on-hold',
        dir: VAC,
        variants: LIGHT,
        heading:
          'Призупинена вакансія без рекрутера — примітка про паузу, кнопка «Відновити» (Керівник рекрутингу)',
      },
      {
        file: '50-admin-vacancy-status-step-up',
        dir: VAC,
        variants: ['mobile-light'],
        label: 'Адміністратор',
        heading:
          'Телефон, Адміністратор без коду 2FA: дії зі статусом і командою видно, але вимкнено — причина й посилання «Підтвердити»',
      },
      {
        file: '50-team-lead-vacancy-status-menu',
        dir: VAC,
        variants: ['mobile-light'],
        heading:
          'Телефон, Тімлід: власна відкрита вакансія — «Призупинити» й нижня шторка «⋯» з пунктом «Скасувати вакансію…»',
      },
      {
        file: '50-team-lead-vacancy-status-cancel-sheet',
        dir: VAC,
        variants: ['mobile-light'],
        heading:
          'Телефон, Тімлід: «Скасувати вакансію?» — причина введена, лічильник символів',
      },
      {
        file: '50-head-recruiter-vacancy-status-cancel-dialog',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          '«Скасувати вакансію?» — причина введена, кнопка скасування активна (Керівник рекрутингу)',
      },
      {
        file: '50-head-recruiter-vacancy-status-cancelled',
        dir: VAC,
        variants: LIGHT,
        label: 'скасована',
        heading:
          'Скасована вакансія — повідомлення про скасування, причина, жодних дій; кнопки «Клонувати» ще немає (функцію не створено)',
      },
      {
        file: '50-head-recruiter-vacancy-status-reopen-sheet',
        dir: VAC,
        variants: ['mobile-light'],
        heading:
          'Телефон: заповнена вакансія — «Відкрити знову» і шторка з кількістю місць 2 → 3 (Керівник рекрутингу)',
      },
      {
        file: '50-head-recruiter-vacancy-status-reopen-dialog',
        dir: VAC,
        variants: LIGHT,
        heading:
          '«Відкрити вакансію знову?» — кількість місць за замовчуванням (Керівник рекрутингу)',
      },
    ],
  },
  {
    screen: 'Вакансії — пошук і фільтри',
    role: 'Керівник рекрутингу, Адміністратор',
    roles: ['Керівник рекрутингу', 'Адміністратор'],
    states: [
      {
        file: '32-admin-vacancies-header-vertical-crypto',
        label: 'вертикаль у шапці',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Вакансії — єдиний фільтр вертикалі в шапці компʼютера й телефона: вибрано «Крипто», список відфільтровано за цією вертикаллю',
      },
      {
        file: '32-head-recruiter-vacancies-filtered',
        label: 'пошук',
        dir: VAC,
        heading:
          'Вакансії — пошук «tiktok» знайшов три вакансії; «Скинути фільтри» доступне',
      },
      {
        file: '32-admin-vacancies-status-chips',
        label: 'фільтр статусу',
        dir: VAC,
        heading:
          'Вакансії — фільтр «Статус» чипами: вибрано «Відкриті», «Чернетки» бачить автор чернеток',
      },
      {
        file: '32-admin-vacancies-filtered-empty',
        label: 'нічого не знайдено',
        dir: VAC,
        heading:
          'Вакансії — нічого не знайдено за фільтрами і працююче «Скинути фільтри»',
      },
    ],
  },
  {
    screen: 'Вакансії — стани',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '32-admin-vacancies-refreshing',
        label: 'оновлення',
        dir: VAC,
        heading:
          'Вакансії — оновлення списку: попередній список приглушено, поруч повідомлення «Оновлюємо список…»',
      },
      {
        file: '32-admin-vacancies-error',
        label: 'помилка',
        dir: VAC,
        heading: 'Вакансії — помилка завантаження з можливістю повторити',
      },
      {
        file: '32-admin-vacancies-empty',
        label: 'порожньо',
        dir: VAC,
        heading:
          'Вакансії — вакансій поки немає: Адміністратор, з кнопкою «Створити вакансію»',
      },
      {
        file: '32-admin-vacancies-preview-selected',
        label: 'вибрана вакансія',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          'Вакансії — огляд іде за вибраним рядком (приклад: вакансія з довгою назвою)',
      },
      {
        file: '32-admin-vacancies-preview-urgent-open',
        label: 'огляд, термінова відкрита',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading: 'Вакансії — огляд термінової відкритої вакансії (червоний)',
      },
      {
        file: '32-admin-vacancies-preview-urgent-on-hold',
        label: 'огляд, термінова призупинена',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading: 'Вакансії — огляд термінової призупиненої вакансії (червоний)',
      },
      {
        file: '32-admin-vacancies-preview-urgent-cancelled',
        label: 'огляд, термінова скасована',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          'Вакансії — огляд термінової скасованої вакансії (без червоного)',
      },
      {
        file: '32-admin-vacancies-preview-urgent-filled',
        label: 'огляд, термінова заповнена',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading:
          'Вакансії — огляд термінової заповненої вакансії (без червоного)',
      },
      {
        file: '32-admin-vacancies-preview-error',
        label: 'помилка огляду',
        dir: VAC,
        variants: ['desktop-light', 'desktop-dark'],
        heading: 'Вакансії — помилка лише в огляді, список працює',
      },
    ],
  },
  {
    screen: 'Вакансії без доступу',
    role: 'Фінансист',
    roles: ['Фінансист'],
    states: [
      {
        file: '30-finance-vacancies-denied',
        label: 'фінансист',
        dir: VAC,
        heading:
          'Вакансії — «Сторінку не знайдено» в застосунку для Фінансиста (справжній HTTP 404)',
      },
    ],
  },
  {
    screen: 'Кандидати — картка',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '64-admin-candidate-card',
        label: 'адміністратор',
        dir: VAC,
        variants: STANDARD,
        heading:
          'Картка кандидата — шапка, інформація, профіль із контактами, етапи кандидатури й історія (на телефоні — вкладка «Інфо»)',
      },
      {
        file: '65-admin-candidate-history',
        label: 'адміністратор',
        dir: VAC,
        variants: ['mobile-light', 'mobile-dark'],
        heading:
          'Телефон: вкладка «Історія» картки кандидата — події за місяцями й фільтри',
      },
    ],
  },
];

const POSITION_ROLES = {
  admin: 'Адміністратор',
  'head-recruiter': 'Керівник рекрутингу',
};
const positionState = (role, state, heading) => ({
  file: `33-${role}-positions-${state}`,
  label: POSITION_ROLES[role],
  dir: VAC,
  heading: `${heading} (${POSITION_ROLES[role]})`,
});
const bothRoles = (state, heading) =>
  Object.keys(POSITION_ROLES).map((role) =>
    positionState(role, state, heading),
  );
const POSITION_ACCESS = 'Адміністратор, Керівник рекрутингу';

groups2.push({
  screen: 'Вакансії — картка',
  role: 'Рекрутер',
  roles: ['Рекрутер', 'Керівник рекрутингу', 'Адміністратор'],
  states: [
    {
      file: '96-recruiter-vacancy-card-clone-action',
      dir: VAC,
      heading:
        'Картка вакансії — дія «Клонувати» у шапці поруч із «Поділитися» (бачать усі, хто створює вакансії)',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '96-recruiter-vacancy-card-clone-pending',
      dir: VAC,
      heading:
        'Картка вакансії — «Клонуємо…» під час запиту, повторне натискання не діє',
      variants: ['desktop-light', 'mobile-light'],
    },
  ],
});

groups2.push({
  screen: 'Вакансії — видалення з кандидатурами',
  role: 'Керівник рекрутингу, Рекрутер',
  roles: ['Керівник рекрутингу', 'Рекрутер', 'Адміністратор'],
  states: [
    {
      file: '97-head-recruiter-vacancy-delete-pool',
      dir: VAC,
      heading:
        'Видалення вакансії — одне рішення для всіх кандидатур: «У кадровий резерв»',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '97-head-recruiter-vacancy-delete-blocker',
      dir: VAC,
      heading:
        'Видалення вакансії — причину відмови не обрано: пояснення, чому кнопка неактивна',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '97-head-recruiter-vacancy-delete-reject',
      dir: VAC,
      heading:
        'Видалення вакансії — «Відхилити з причиною», для «Інше» коментар обовʼязковий',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-head-recruiter-vacancy-delete-per-application',
      dir: VAC,
      heading:
        'Видалення вакансії — «Налаштувати окремо»: рішення для кожної кандидатури',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-head-recruiter-vacancy-delete-refused',
      dir: VAC,
      heading:
        'Видалення вакансії — немає права: без імен кандидатів і без повтору',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '97-recruiter-vacancy-delete-read-only',
      dir: VAC,
      heading:
        'Видалення вакансії Рекрутером — чужі кандидатури лише для перегляду, підуть у резерв',
      variants: ['desktop-light', 'mobile-light'],
    },
  ],
});

groups2.push({
  screen: 'Кандидати — видалення картки',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу', 'Адміністратор'],
  states: [
    {
      file: '98-head-recruiter-candidate-delete-action',
      dir: VAC,
      heading: 'Картка кандидата — дія «Видалити» в шапці',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '98-head-recruiter-candidate-delete-dialog',
      dir: VAC,
      heading:
        'Видалення кандидата — наслідки та обовʼязкова причина, кнопка неактивна без причини',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '98-head-recruiter-candidate-delete-ready',
      dir: VAC,
      heading: 'Видалення кандидата — причину введено, кнопка активна',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '98-head-recruiter-candidate-delete-pending',
      dir: VAC,
      heading: 'Видалення кандидата — запит виконується',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '98-head-recruiter-candidate-delete-network',
      dir: VAC,
      heading: 'Видалення кандидата — немає зʼєднання, повтор дозволено',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '98-head-recruiter-candidate-delete-long-name-card',
      dir: VAC,
      heading: 'Картка кандидата — дуже довге імʼя та дія «Видалити»',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '98-head-recruiter-candidate-delete-long-name-dialog',
      dir: VAC,
      heading: 'Видалення кандидата — дуже довге імʼя в діалозі',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '98-head-recruiter-candidate-delete-blocked',
      dir: VAC,
      heading:
        'Видалення кандидата — є активна кандидатура: пояснення, повторити не можна',
      variants: ['desktop-light', 'mobile-light'],
    },
  ],
});

groups2.push({
  screen: 'Кандидати — блок «Резюме» на картці',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу', 'Адміністратор', 'Рекрутер'],
  states: [
    {
      file: '97-candidate-cv-empty-upload',
      dir: VAC,
      heading: 'Картка кандидата — блок «Резюме» без файлів, зона завантаження',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-uploading',
      dir: VAC,
      heading: 'Картка кандидата — файл завантажується, кнопка заблокована',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-versions',
      dir: VAC,
      heading:
        'Картка кандидата — версії резюме, поточна перша; PDF можна переглянути, DOCX лише завантажити',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '97-candidate-cv-preview',
      dir: VAC,
      heading: 'Картка кандидата — перегляд PDF у блоці «Резюме»',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-preview-unsupported',
      dir: VAC,
      heading:
        'Картка кандидата — браузер не показує PDF на сторінці, дія «Відкрити»',
      variants: ['mobile-light', 'mobile-dark'],
    },
    {
      file: '97-candidate-cv-preview-error',
      dir: VAC,
      heading: 'Картка кандидата — не вдалося відкрити файл',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-error-type',
      dir: VAC,
      heading: 'Завантаження резюме — тип файлу не підтримується',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-error-network',
      dir: VAC,
      heading: 'Завантаження резюме — немає зʼєднання',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-load-error',
      dir: VAC,
      heading: 'Картка кандидата — не вдалося завантажити резюме, повтор',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-hr-no-upload',
      dir: VAC,
      heading: 'Картка кандидата — HR бачить блок «Резюме» без завантаження',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-cv-team-lead-no-upload',
      dir: VAC,
      heading:
        'Картка кандидата — Team Lead бачить блок «Резюме» без завантаження',
      variants: ['desktop-light', 'mobile-light'],
    },
  ],
});

groups2.push({
  screen: 'Кандидати — блок «Файли» на картці',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу', 'Адміністратор', 'Рекрутер'],
  states: [
    {
      file: '97-candidate-files-empty',
      dir: VAC,
      heading: 'Картка кандидата — блок «Файли» без файлів, зона завантаження',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-files-list',
      dir: VAC,
      heading:
        'Картка кандидата — список файлів; зображення з попередженням про антивірус, PDF можна переглянути',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '97-candidate-files-remove-confirm',
      dir: VAC,
      heading: 'Вилучення файлу — підтвердження',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '97-candidate-files-remove-error',
      dir: VAC,
      heading: 'Вилучення файлу — потрібен код підтвердження',
      variants: ['desktop-light', 'mobile-light'],
    },
  ],
});

groups2.push(
  {
    screen: 'Довідник посад — список',
    role: POSITION_ACCESS,
    roles: Object.values(POSITION_ROLES),
    states: [
      positionState(
        'admin',
        'list',
        'Довідник посад — посади згруповано за вертикалями, довга назва переноситься, праворуч дії; на телефоні — картки',
      ),
      positionState(
        'head-recruiter',
        'list',
        'Довідник посад — одна вертикаль: плоский список без фільтра вертикалі',
      ),
      positionState(
        'admin',
        'list-vertical',
        'Довідник посад — вибрано одну вертикаль: підзаголовок називає її, груп немає',
      ),
      ...bothRoles(
        'list-inactive',
        'Довідник посад — «Показати неактивні»: неактивна посада з дією «Активувати»',
      ),
    ],
  },
  {
    screen: 'Довідник посад — стани списку',
    role: POSITION_ACCESS,
    roles: Object.values(POSITION_ROLES),
    states: [
      ...bothRoles(
        'loading',
        'Довідник посад — завантаження: заголовок і фільтри на місці, у списку скелет',
      ),
      ...bothRoles(
        'empty',
        'Довідник посад — посад ще немає, є кнопка «Додати посаду»',
      ),
      positionState(
        'admin',
        'empty-group',
        'Довідник посад — вертикаль без посад усередині згрупованого списку',
      ),
      ...bothRoles(
        'all-inactive',
        'Довідник посад — усі посади неактивні, пропонується показати їх',
      ),
      ...bothRoles(
        'error',
        'Довідник посад — помилка завантаження з можливістю повторити',
      ),
    ],
  },
  {
    screen: 'Довідник посад — нова посада',
    role: POSITION_ACCESS,
    roles: Object.values(POSITION_ROLES),
    states: [
      ...bothRoles(
        'create',
        'Нова посада — порожня форма (з вибором вертикалі лише для кількох вертикалей; на телефоні — нижня панель)',
      ),
      positionState(
        'admin',
        'create-invalid-vertical',
        'Нова посада — не вибрано вертикаль і занадто коротка назва',
      ),
      ...bothRoles(
        'create-invalid-length',
        'Нова посада — назва довша за 80 символів',
      ),
      ...bothRoles(
        'create-duplicate',
        'Нова посада — посада з такою назвою вже є',
      ),
      ...bothRoles(
        'create-duplicate-inactive',
        'Нова посада — така назва є в неактивної посади, підказано активувати її',
      ),
      ...bothRoles(
        'long-name',
        'Нова посада — назва з 80 символів переноситься без горизонтальної прокрутки',
      ),
      positionState(
        'admin',
        'created-toast',
        'Довідник посад — посаду створено: сповіщення і новий рядок із нулем відкритих вакансій',
      ),
    ],
  },
  {
    screen: 'Довідник посад — перейменування і деактивація',
    role: POSITION_ACCESS,
    roles: Object.values(POSITION_ROLES),
    states: [
      ...bothRoles(
        'rename',
        'Перейменування — поточна назва, підказка «Назва не змінилася»',
      ),
      ...bothRoles(
        'rename-stale',
        'Перейменування — посаду щойно змінили, дані оновлено, можна повторити',
      ),
      ...bothRoles(
        'deactivate',
        'Деактивація — підтвердження для посади без відкритих вакансій',
      ),
      ...bothRoles(
        'deactivate-open',
        'Деактивація — попередження про дві відкриті вакансії (вони не блокують дію)',
      ),
    ],
  },
  {
    screen: 'Довідник посад — вхід і доступ',
    role: `${POSITION_ACCESS}, Рекрутер, Фінансист`,
    roles: [...Object.values(POSITION_ROLES), 'Рекрутер', 'Фінансист'],
    states: [
      ...bothRoles(
        'entry',
        'Вакансії — кнопка «Довідник посад» у заголовку є лише тим, хто керує довідником',
      ),
      {
        file: '33-recruiter-positions-no-entry',
        label: 'рекрутер',
        dir: VAC,
        heading: 'Вакансії — Рекрутер не бачить кнопки «Довідник посад»',
      },
      {
        file: '33-recruiter-positions-denied',
        label: 'рекрутер',
        dir: VAC,
        heading:
          'Довідник посад — «Сторінку не знайдено» в застосунку для Рекрутера (справжній HTTP 404; так само Тімлід, HR-менеджер, Керівник HR)',
      },
      {
        file: '33-finance-positions-denied',
        label: 'фінансист',
        dir: VAC,
        heading:
          'Довідник посад — «Сторінку не знайдено» в застосунку для Фінансиста (справжній HTTP 404)',
      },
      positionState(
        'admin',
        'mfa-redirect',
        'Довідник посад — Адміністратор без коду 2FA потрапляє на сторінку підтвердження зі шляхом назад',
      ),
      positionState(
        'admin',
        'mfa-alert',
        'Довідник посад — код 2FA втрачено під час сеансу: повідомлення з кнопкою «Підтвердити вхід», дані не змінено',
      ),
    ],
  },
);

const DIALOG_DESKTOP = ['desktop-light', 'desktop-dark'];
const dialogState = (state, heading, variants) => ({
  file: `34-admin-ui-dialogs-${state}`,
  label: 'адміністратор',
  dir: VAC,
  heading,
  ...(variants ? { variants } : {}),
});

groups2.push(
  {
    screen: 'Каркас інтерфейсу — діалоги',
    role: 'Адміністратор (галерея розробника)',
    roles: ['Адміністратор'],
    states: [
      dialogState(
        'dialog-sm',
        'Діалог малий (28 rem): шапка з іконкою й підзаголовком, дії праворуч',
        DIALOG_DESKTOP,
      ),
      dialogState(
        'dialog-md',
        'Діалог середній (36 rem); на телефоні — нижня шторка з діями в стовпчик, головна дія внизу',
      ),
      dialogState('dialog-lg', 'Діалог великий (48 rem)', DIALOG_DESKTOP),
    ],
  },
  {
    screen: 'Каркас інтерфейсу — підтвердження',
    role: 'Адміністратор (галерея розробника)',
    roles: ['Адміністратор'],
    states: [
      dialogState(
        'confirm-neutral',
        'Підтвердження — нейтральна дія: фокус на «Скасувати»',
      ),
      dialogState(
        'confirm-destructive',
        'Підтвердження — небезпечна дія з переліком наслідків: кнопка червона',
      ),
      dialogState(
        'confirm-reason-empty',
        'Підтвердження з причиною — кнопка недоступна, поки в полі немає тексту; на телефоні причину видно під кнопкою',
      ),
      dialogState(
        'confirm-reason-filled',
        'Підтвердження з причиною — текст введено, кнопка активна, лічильник символів',
      ),
      dialogState(
        'confirm-pending',
        'Підтвердження — запит виконується: індикатор у кнопці, ширина кнопок не змінюється',
      ),
      dialogState(
        'confirm-conflict',
        'Підтвердження — помилка 409 показана в самому діалозі, причину збережено',
      ),
      dialogState(
        'confirm-worst',
        'Підтвердження — довга назва в лапках і причина з 500 символів переносяться без горизонтальної прокрутки',
      ),
      dialogState(
        'confirm-long-labels',
        'Підтвердження — довгі підписи кнопок (31 і 58 символів) переносяться, дії лишаються в діалозі',
      ),
    ],
  },
  {
    screen: 'Каркас інтерфейсу — шари й шторка',
    role: 'Адміністратор (галерея розробника)',
    roles: ['Адміністратор'],
    states: [
      dialogState(
        'layers-select-open',
        'Випадний список відкривається над діалогом і не обрізається ним',
      ),
      dialogState(
        'sheet-400',
        'Бокова шторка 400 px; на телефоні займає всю ширину',
      ),
    ],
  },
);

groups2.push({
  screen: 'Каркас інтерфейсу — фільтри',
  role: 'Адміністратор (галерея розробника)',
  roles: ['Адміністратор'],
  states: [
    {
      file: '35-admin-ui-filter-chips-states',
      label: 'адміністратор',
      dir: VAC,
      heading:
        'Фільтри статусів — лічильники, вибраний останній статус, недоступні та порожні стани; на телефоні рядок прокручується',
    },
    {
      file: '36-admin-ui-filter-bar-idle',
      label: 'панель фільтрів, спокій',
      dir: VAC,
      heading: 'Панель фільтрів — елементи керування й результати без затримки',
    },
    {
      file: '36-admin-ui-filter-bar-busy',
      label: 'панель фільтрів, оновлення',
      dir: VAC,
      heading:
        'Панель фільтрів — результати тьмяніють лише після 150 мс, елементи керування залишаються доступними',
    },
  ],
});

groups2.push({
  screen: 'Каркас інтерфейсу — сторінка',
  role: 'Адміністратор (галерея розробника)',
  roles: ['Адміністратор'],
  states: [
    {
      file: '37-admin-ui-page-frame-header',
      label: 'шапка з дією',
      dir: VAC,
      heading:
        'Шапка сторінки — дії в порядку [другорядна, основна]; на телефоні основна дія в нижній панелі',
    },
    {
      file: '37-admin-ui-page-frame-row-menu',
      label: 'меню рядка',
      dir: VAC,
      heading:
        'Меню дій рядка — безпечні дії, недоступна з причиною, руйнівні після роздільника',
    },
    {
      file: '37-admin-ui-page-frame-form',
      label: 'сторінка форми',
      dir: VAC,
      heading:
        'Сторінка форми — посилання назад, заголовок, нижня панель «Скасувати / Зберегти чернетку / Створити вакансію»',
    },
    {
      file: '37-admin-ui-page-frame-leave-dialog',
      label: 'вихід без збереження',
      dir: VAC,
      heading:
        'Незбережені зміни — підтвердження перед виходом посиланням, кнопкою «Назад» або закриттям вкладки',
    },
    {
      file: '38-admin-ui-page-frame-skeletons',
      label: 'скелети рядка й форми',
      dir: VAC,
      heading:
        'Скелети — рядок списку й форма мають ті самі рамки, що й завантажений вигляд (внизу пари: скелет і готовий вміст)',
    },
    {
      file: '38-admin-ui-page-frame-preview-header',
      label: 'шапка перегляду',
      dir: VAC,
      heading:
        'Шапка перегляду вакансії — дії в порядку [другорядна, основна, меню], назва до трьох рядків, довге слово й розмітка як текст',
    },
    {
      file: '38-admin-ui-page-frame-empty',
      label: 'порожній стан',
      dir: VAC,
      heading:
        'Порожній стан — з кнопкою створення лише коли є право, без кнопки інакше',
    },
  ],
});

groups2.push(
  ...[
    {
      screen: 'Картка вакансії: опис і вимоги',
      role: 'Рекрутер, Тімлід, Керівник рекрутингу, Адміністратор, HR',
      roles: [
        'Рекрутер',
        'Тімлід',
        'Керівник рекрутингу',
        'Адміністратор',
        'HR',
      ],
      states: [
        {
          file: '51-recruiter-vacancy-content-card-editable',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Можна редагувати: є кнопка «Редагувати опис і вимоги»',
        },
        {
          file: '51-team-lead-vacancy-content-card-editable',
          label: 'Тімлід',
          dir: VAC,
          heading: 'Можна редагувати: тімлід своєї вакансії',
        },
        {
          file: '51-head-recruiter-vacancy-content-card-editable',
          label: 'Керівник рекрутингу',
          dir: VAC,
          heading: 'Можна редагувати: керівник рекрутингу',
        },
        {
          file: '51-admin-vacancy-content-card-editable',
          label: 'Адміністратор',
          dir: VAC,
          heading: 'Можна редагувати: адміністратор',
        },
        {
          file: '51-hr-vacancy-content-card-readonly',
          label: 'HR',
          dir: VAC,
          heading: 'Лише перегляд: без кнопки редагування',
        },
        {
          file: '51-recruiter-vacancy-content-card-empty',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Опис і вимоги ще не додано',
        },
        {
          file: '51-recruiter-vacancy-content-card-loading',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Завантаження блока',
        },
        {
          file: '51-recruiter-vacancy-content-card-error',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Помилка завантаження блока з повтором',
        },
        {
          file: '51-recruiter-vacancy-content-card-filled',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Заповнена вакансія: без кнопки редагування',
        },
        {
          file: '51-recruiter-vacancy-content-card-long-title',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Довга назва вакансії на телефоні',
          variants: ['mobile-light', 'mobile-dark'],
        },
      ],
    },
    {
      screen: 'Редагування опису і вимог',
      role: 'Рекрутер, Тімлід, Керівник рекрутингу, Адміністратор, HR',
      roles: [
        'Рекрутер',
        'Тімлід',
        'Керівник рекрутингу',
        'Адміністратор',
        'HR',
      ],
      states: [
        {
          file: '52-recruiter-vacancy-content-edit-loaded',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Форма редагування',
        },
        {
          file: '52-team-lead-vacancy-content-edit-loaded',
          label: 'Тімлід',
          dir: VAC,
          heading: 'Форма редагування: тімлід',
        },
        {
          file: '52-head-recruiter-vacancy-content-edit-loaded',
          label: 'Керівник рекрутингу',
          dir: VAC,
          heading: 'Форма редагування: керівник рекрутингу',
        },
        {
          file: '52-admin-vacancy-content-edit-loaded',
          label: 'Адміністратор',
          dir: VAC,
          heading: 'Форма редагування: адміністратор',
        },
        {
          file: '52-hr-vacancy-content-edit-readonly',
          label: 'HR',
          dir: VAC,
          heading: 'Немає права редагувати: лише текст',
        },
        {
          file: '52-recruiter-vacancy-content-edit-loading',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Завантаження форми',
        },
        {
          file: '52-recruiter-vacancy-content-edit-cleared',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Поле позначено до очищення',
        },
        {
          file: '52-recruiter-vacancy-content-edit-more-open',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Меню «Більше» відкрите на телефоні',
          variants: ['mobile-light', 'mobile-dark'],
        },
        {
          file: '52-recruiter-vacancy-content-edit-saving',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Збереження',
        },
        {
          file: '52-recruiter-vacancy-content-edit-saved',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Зміни збережено',
        },
        {
          file: '52-recruiter-vacancy-content-edit-validation',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Помилка перевірки поля',
        },
        {
          file: '52-recruiter-vacancy-content-edit-stale',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Конфлікт версій: дані вже змінив інший користувач',
        },
        {
          file: '52-recruiter-vacancy-content-edit-stale-dialog',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Підтвердження завантаження актуальної версії',
        },
        {
          file: '52-recruiter-vacancy-content-edit-closed-while-editing',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Вакансію закрили під час редагування',
        },
        {
          file: '52-recruiter-vacancy-content-edit-permission-lost',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Право редагування втрачено: лише читання',
        },
        {
          file: '52-recruiter-vacancy-content-edit-permission-retained',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Збереження відхилено, право редагування збережено: повтор',
        },
        {
          file: '52-recruiter-vacancy-content-edit-save-failed',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Не вдалося зберегти',
        },
        {
          file: '52-recruiter-vacancy-content-edit-chunk-failed',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Редактор не завантажився: повтор у кожному полі',
        },
        {
          file: '52-recruiter-vacancy-content-edit-leave-guard',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Вихід із незбереженими змінами',
        },
        {
          file: '52-recruiter-vacancy-content-edit-filled',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Заповнена вакансія: редагування закрито',
        },
        {
          file: '52-recruiter-vacancy-content-edit-cancelled',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Скасована вакансія: редагування закрито',
        },
        {
          file: '52-recruiter-vacancy-content-edit-unavailable',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Вакансія недоступна',
        },
        {
          file: '52-recruiter-vacancy-content-edit-read-error',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Помилка завантаження з повтором',
        },
        {
          file: '52-recruiter-vacancy-content-edit-long-title',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Довга назва вакансії на телефоні',
          variants: ['mobile-light', 'mobile-dark'],
        },
      ],
    },
    {
      screen: 'Опис і вимоги у формах вакансії',
      role: 'Рекрутер',
      roles: ['Рекрутер'],
      states: [
        {
          file: '90-recruiter-d117-create-content-ready',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Створення: опис і вимоги',
          variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
        },
        {
          file: '91-recruiter-d117-draft-content-ready',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Власна чернетка: опис і вимоги',
          variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
        },
        {
          file: '92-recruiter-d117-draft-content-loading',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Редактор завантажується: дії недоступні',
          variants: ['desktop-light'],
        },
        {
          file: '93-recruiter-d117-draft-content-failed',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Редактор не завантажився: повтор біля кожного поля',
          variants: ['mobile-light'],
        },
        {
          file: '94-recruiter-d117-draft-content-partial-retry',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Одне поле відновлено, друге чекає на повтор',
          variants: ['mobile-light'],
        },
        {
          file: '95-recruiter-d117-draft-content-clear',
          label: 'Рекрутер',
          dir: VAC,
          heading: 'Очищення поля: опис буде прибрано після збереження',
          variants: ['mobile-light'],
        },
      ],
    },
    {
      screen: 'Кандидатури як відкрита робота (Адміністратор)',
      role: 'Адміністратор',
      roles: ['Адміністратор'],
      states: [
        {
          file: '97-admin-user-deactivate-applications',
          label: 'Адміністратор',
          dir: VAC,
          heading:
            'Деактивація: активні кандидатури треба передати, кнопка недоступна',
        },
        {
          file: '97-admin-user-roles-applications',
          label: 'Адміністратор',
          dir: VAC,
          heading:
            'Зняття ролі рекрутера: кандидатури треба передати, збереження недоступне',
        },
      ],
    },
  ],
);

groups2.push({
  screen: 'Кандидати на картці вакансії',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу', 'Тімлід'],
  states: [
    [
      'candidates',
      'Міні-воронка за етапами, активні кандидатури та історія подій вакансії з посиланням на кандидата',
      ['desktop-light', 'desktop-dark', 'mobile-light'],
    ],
    [
      'candidates-closed',
      'Вкладка «Завершені»: видалений і переведений кандидати',
      ['desktop-light', 'mobile-light'],
    ],
    [
      'candidates-empty',
      'Кандидатур немає: порожній стан, воронка без чисел, історія без подій',
      ['desktop-light', 'mobile-light'],
    ],
  ]
    .map(([state, heading, variants]) => ({
      file: `97-head-recruiter-vacancy-card-${state}`,
      label: 'Керівник рекрутингу',
      dir: VAC,
      heading,
      variants,
    }))
    .concat({
      file: '97-team-lead-vacancy-card-candidates',
      label: 'Тімлід',
      dir: VAC,
      heading:
        'Власна вакансія на телефоні: кандидатури та історія лише з етапу «У тімліда»',
      variants: ['mobile-light', 'mobile-dark'],
    }),
});

groups2.push({
  screen: 'Запропонувати з резерву',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу'],
  states: [
    [
      'picker',
      'Вікно вибору кандидата з резерву на картці вакансії: пошук, ім’я, посада, відповідальний, кнопка «Додати»',
      ['desktop-light', 'desktop-dark', 'mobile-light'],
    ],
    [
      'picker-empty',
      'Пошук без результатів: порожній стан',
      ['desktop-light', 'mobile-light'],
    ],
  ].map(([state, heading, variants]) => ({
    file: `109-head-recruiter-vacancy-pool-${state}`,
    label: 'Керівник рекрутингу',
    dir: VAC,
    heading,
    variants,
  })),
});

groups2.push({
  screen: 'Запропонувати з резерву — вибір відповідального',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу'],
  states: [
    {
      file: '115-head-recruiter-vacancy-pool-owner',
      label: 'Керівник рекрутингу',
      dir: VAC,
      heading: 'Вибір рекрутера для кандидата з резерву',
      variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
    },
  ],
});

groups2.push({
  screen: 'Додати до вакансії після збереження',
  role: 'Рекрутер',
  roles: ['Рекрутер'],
  states: [
    [
      'dialog',
      'Вікно вибору відкритої вакансії вертикалі кандидата: номер, назва, тімлід, позначка термінової, кнопка «Додати»',
      STANDARD,
    ],
    [
      'empty',
      'Пошук без результатів: порожній стан',
      ['desktop-light', 'mobile-light'],
    ],
  ].map(([state, heading, variants]) => ({
    file: `${state === 'dialog' ? '110' : '111'}-recruiter-candidate-add-to-vacancy-${state}`,
    label: 'рекрутер',
    dir: VAC,
    heading,
    variants,
  })),
});

groups2.push({
  screen: 'Додати до вакансії з картки',
  role: 'Рекрутер',
  roles: ['Рекрутер'],
  states: [
    [
      'action',
      'Картка кандидата: дія «Додати до вакансії» перед «Редагувати» і «Видалити»',
      ['desktop-light', 'desktop-dark', 'mobile-light', 'mobile-dark'],
    ],
  ].map(([, heading, variants]) => ({
    file: '112-recruiter-candidate-card-add-to-vacancy',
    label: 'рекрутер',
    dir: VAC,
    heading,
    variants,
  })),
});

groups2.push({
  screen: 'Додати до вакансії — вибір відповідального',
  role: 'Рекрутер',
  roles: ['Рекрутер'],
  states: [
    {
      file: '114-recruiter-candidate-card-add-to-vacancy-owner',
      label: 'рекрутер',
      dir: VAC,
      heading: 'Вибір рекрутера, коли відповідального не визначено',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
  ],
});

mkdirSync('screenshots/latest', { recursive: true });
groups2.push({
  screen: 'Кандидати — фото на картці',
  role: 'Керівник рекрутингу',
  roles: ['Керівник рекрутингу', 'Адміністратор', 'Рекрутер', 'Тімлід'],
  states: [
    {
      file: '113-candidate-photo-initials',
      dir: VAC,
      heading: 'Картка кандидата без фото — ініціали та кнопка керування фото',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '113-candidate-photo-menu-add',
      dir: VAC,
      heading: 'Картка кандидата — меню «Фото» без фото',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '113-candidate-photo-shown',
      dir: VAC,
      heading: 'Картка кандидата — фото в шапці',
      variants: [
        'desktop-light',
        'desktop-dark',
        'mobile-light',
        'mobile-dark',
      ],
    },
    {
      file: '113-candidate-photo-menu-replace',
      dir: VAC,
      heading: 'Картка кандидата — меню «Фото» із заміною та видаленням',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '113-candidate-photo-remove-confirm',
      dir: VAC,
      heading: 'Картка кандидата — підтвердження видалення фото',
      variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
    },
    {
      file: '113-candidate-photo-team-lead',
      dir: VAC,
      heading: 'Картка кандидата очима тімліда — фото без керування',
      variants: ['desktop-light', 'mobile-light'],
    },
  ],
});

groups2.push({
  screen: 'Кандидати — перенесення в іншу вертикаль',
  role: 'Адміністратор, Керівник рекрутингу',
  roles: ['Адміністратор', 'Керівник рекрутингу', 'Керівник HR'],
  states: [
    {
      file: '114-candidate-transfer-header',
      dir: VAC,
      heading: 'Картка кандидата на телефоні — головна дія та «Ще дії»',
      variants: ['mobile-light', 'mobile-dark'],
    },
    {
      file: '114-candidate-transfer-actions-menu',
      dir: VAC,
      heading: 'Картка кандидата на телефоні — меню «Ще дії»',
      variants: ['mobile-light', 'mobile-dark'],
    },
    {
      file: '114-candidate-transfer-empty',
      dir: VAC,
      heading: 'Картка кандидата — вікно перенесення без вибору',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '114-candidate-transfer-filled',
      dir: VAC,
      heading: 'Картка кандидата — вікно перенесення заповнене',
      variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
    },
    {
      file: '114-candidate-transfer-history',
      dir: VAC,
      heading: 'Картка кандидата після перенесення — подія в історії',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '114-candidate-transfer-active-application',
      dir: VAC,
      heading: 'Картка кандидата — відмова через активну заявку',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '116-candidate-former-employee-set',
      dir: VAC,
      heading: 'Позначка «Колишній працівник» — дата звільнення',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '116-candidate-former-employee-badge',
      dir: VAC,
      heading: 'Картка кандидата з позначкою та датою звільнення',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '116-candidate-former-employee-clear',
      dir: VAC,
      heading: 'Зняття позначки — причина',
      variants: ['desktop-light', 'mobile-light'],
    },
    {
      file: '117-candidate-merge-filled',
      dir: VAC,
      heading: 'Обʼєднання дублікатів — який запис залишиться',
      variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
    },
  ],
});

groups2.push(
  {
    screen: 'Картка кандидата',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '116-head-recruiter-candidate-close-new',
        dir: 'phase-2',
        heading: 'Відмова / Самовідвід',
        variants: ['desktop-light', 'mobile-light'],
      },
      {
        file: '116-head-recruiter-candidate-reject-dialog',
        dir: 'phase-2',
        heading: 'Відмова кандидату',
        variants: [
          'desktop-light',
          'desktop-dark',
          'mobile-light',
          'mobile-dark',
        ],
      },
      {
        file: '116-head-recruiter-candidate-withdraw-dialog',
        dir: 'phase-2',
        heading: 'Самовідвід кандидата',
        variants: ['desktop-light', 'mobile-light'],
      },
      {
        file: '116-head-recruiter-candidate-withdraw-stale',
        dir: 'phase-2',
        heading:
          'Кандидатуру вже змінили. Ми оновили картку — перевірте її стадію.',
        variants: ['desktop-light', 'mobile-light'],
      },
    ],
  },
  {
    screen: 'Поділитися',
    role: 'HR-менеджер',
    roles: ['HR-менеджер'],
    states: [
      {
        file: '116-hr-candidate-share-failed',
        dir: 'phase-2',
        heading: 'Не вдалося скопіювати посилання. Скопіюйте його вручну:',
        variants: ['desktop-light', 'mobile-light'],
      },
    ],
  },
);

const groups3 = [
  {
    screen: 'Налаштування: місця для поліграфа',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['391-admin-polygraph-places', 'Список місць'],
      ['392-admin-polygraph-place-dialog', 'Нове місце з помилками полів'],
      ['393-admin-polygraph-places-empty', 'Порожній список'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Деактивація та зняття ролі: незавершені поліграфи',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['394-admin-user-deactivate-polygraphs', 'Деактивація HR-менеджера'],
      ['395-admin-user-roles-polygraphs', 'Зняття ролі HR-менеджера'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Картка кандидата: вибір наступного тімліда',
    role: 'Рекрутер',
    roles: ['Рекрутер', 'Керівник рекрутингу'],
    states: [
      ['356-recruiter-candidate-offer-suggest', 'Пропозиція тімліда'],
      ['357-recruiter-candidate-offer-pick', 'Розподіл вимкнено'],
      ['358-head-recruiter-candidate-pick', 'Діалог вибору'],
      ['359-head-recruiter-candidate-pick-owner', 'Крок відповідального'],
      ['360-head-recruiter-candidate-pick-empty', 'Немає вакансії'],
      ['361-recruiter-home-tasks-pick-task', 'Задача в «Мої задачі»'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Картка кандидата: передано далі',
    role: 'Рекрутер',
    roles: ['Рекрутер', 'Тімлід'],
    states: [
      ['353-recruiter-candidate-chain', 'Ланцюжок на новій кандидатурі'],
      ['354-recruiter-candidate-passed-on', 'Попередня кандидатура'],
      ['355-team-lead-candidate-chain', 'Наступний тімлід'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Подати на посаду та попередження',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      ['362-recruiter-candidate-submit-entry', 'Дія в картці кандидата'],
      ['363-recruiter-submit-preview', 'Обрана вакансія'],
      ['364-recruiter-submit-warnings', 'Обидва попередження'],
      ['365-recruiter-submit-no-vacancy', 'Немає відкритої вакансії'],
      ['366-recruiter-submit-choice-changed', 'Порядок тімлідів змінився'],
      ['367-recruiter-add-to-vacancy-warning', '«Додати до вакансії»'],
      ['373-recruiter-vacancy-pool-warning', '«Запропонувати з резерву»'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Повернення кандидата в роботу',
    role: 'Рекрутер, керівник рекрутингу',
    roles: ['Рекрутер', 'Керівник рекрутингу'],
    states: [
      ['368-recruiter-candidate-reactivate-entry', 'Закрита кандидатура'],
      ['369-recruiter-reactivate-warning', 'Вакансія з попередженням'],
      ['370-head-recruiter-reactivate-position', 'Посада з вибором вакансії'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Коментарі та приватні нотатки на картці',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      ['380-recruiter-comments-thread', 'Коментарі кандидатури'],
      ['382-recruiter-comments-too-long', 'Задовгий коментар'],
      ['382-recruiter-comments-mention-refused', 'Людину не можна згадати'],
      ['383-recruiter-comment-edit-conflict', 'Коментар уже змінили'],
      ['384-recruiter-comment-delete', 'Видалення коментаря'],
      ['384-recruiter-private-note-delete', 'Видалення нотатки'],
      ['386-recruiter-pool-candidate', 'Кандидат у резерві'],
      ['387-recruiter-private-notes-add', 'Нова приватна нотатка'],
      ['388-recruiter-blocks-load-error', 'Помилка завантаження'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Коментарі в історії кандидата',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '389-head-recruiter-history-comments',
        dir: 'phase-3',
        heading: 'Фільтр «Коментарі»',
      },
    ],
  },
  {
    screen: 'Коментарі тімліда',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      { file: '381-lead-comments', dir: 'phase-3', heading: 'Коментарі' },
      {
        file: '385-lead-comments-closed',
        dir: 'phase-3',
        heading: 'Закрита кандидатура',
      },
      {
        file: '388-recruiter-notes-load-error',
        dir: 'phase-3',
        heading: 'Помилка завантаження нотаток (телефон рекрутера)',
        variants: ['mobile-light', 'mobile-dark'],
      },
    ],
  },
  {
    screen: 'Задача «Вас згадали» на «Головній»',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '390-team-lead-home-tasks-mention',
        dir: 'phase-3',
        heading: 'Згадка в коментарі',
      },
    ],
  },
  {
    screen: 'Головна HR: поліграф і задачі',
    role: 'HR-менеджер',
    roles: ['HR-менеджер'],
    states: [
      {
        file: '416-hr-home-tasks-with-tasks',
        dir: 'phase-3',
        heading: 'Черга поліграфа та мої задачі',
      },
      {
        file: '416-hr-home-tasks-queue-empty',
        dir: 'phase-3',
        heading: 'Немає поліграфів, призначених вам',
      },
    ],
  },
  {
    screen: 'Головна керівника HR: поліграф і задачі',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      {
        file: '416-head-hr-home-tasks-with-tasks',
        dir: 'phase-3',
        heading: 'Без HR-менеджера та на перевірці',
      },
      {
        file: '416-head-hr-home-tasks-nothing-to-review',
        dir: 'phase-3',
        heading: 'Немає результатів на перевірку',
      },
    ],
  },
  {
    screen: 'Повернення з «Офер»',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '401-head-recruiter-board-move-back-offer-dialog',
        dir: 'phase-3',
        heading: 'Дошка: вікно повернення на «Поліграф»',
      },
      {
        file: '402-head-recruiter-candidate-pipeline-offer',
        dir: 'phase-3',
        heading: 'Картка кандидата на етапі «Офер»',
      },
    ],
  },
  {
    screen: 'Дошка: стан поліграфа на картці',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '410-admin-board-polygraph-chips',
        dir: 'phase-3',
        heading: 'Усі стани поліграфа в колонці',
      },
    ],
  },
  {
    screen: 'Дошка: переходи з «Поліграф»',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '410-head-recruiter-board-polygraph-move-back-dialog',
        dir: 'phase-3',
        heading: 'Повернення скасовує незавершений поліграф',
      },
      {
        file: '410-head-recruiter-board-polygraph-offer-refusal',
        dir: 'phase-3',
        heading: 'Перетягування на «Офер» заборонене',
        variants: ['desktop-light', 'desktop-dark'],
      },
    ],
  },
  {
    screen: 'Дошка: текст про скасування поліграфа',
    role: 'Рекрутер і Керівник HR',
    roles: ['Рекрутер', 'Керівник HR'],
    states: [
      {
        file: '417-recruiter-board-polygraph-cancelled',
        dir: 'phase-3',
        heading: 'Текст для кандидата після самовідводу',
      },
      {
        file: '417-head-hr-board-polygraph-cancelled',
        dir: 'phase-3',
        heading: 'Текст для кандидата після повернення назад',
      },
    ],
  },
  {
    screen: 'Історія кандидата: поліграф',
    role: 'Керівник HR і Рекрутер',
    roles: ['Керівник HR', 'Рекрутер'],
    states: [
      {
        file: '411-head-hr-history-polygraph',
        dir: 'phase-3',
        heading: 'Керівник HR: усі події поліграфа',
      },
      {
        file: '411-recruiter-history-polygraph',
        dir: 'phase-3',
        heading: 'Рекрутер: без повернення та другого файлу',
      },
    ],
  },
  {
    screen: 'Делеговані запрошення: картка користувача',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '330-admin-user-invite-right',
        dir: 'phase-3',
        heading: 'Право запрошувати увімкнено',
      },
      {
        file: '331-admin-user-invite-right-off',
        dir: 'phase-3',
        heading: 'Підтвердження вимкнення права',
      },
    ],
  },
  {
    screen: 'Мої запрошення',
    role: 'Головний рекрутер',
    roles: ['Головний рекрутер'],
    states: [
      {
        file: '332-head-recruiter-invitations-list',
        dir: 'phase-3',
        heading: 'Список запрошень з усіма статусами',
      },
      {
        file: '333-head-recruiter-invitations-dialog',
        dir: 'phase-3',
        heading: 'Запросити до команди',
      },
      {
        file: '334-head-recruiter-invitations-empty',
        dir: 'phase-3',
        heading: 'Порожній список',
      },
      {
        file: '335-head-recruiter-invitations-taken',
        dir: 'phase-3',
        heading: 'Адреса вже зайнята',
      },
      {
        file: '336-head-recruiter-invitations-own',
        dir: 'phase-3',
        heading: 'Власна адреса з переходом до рядка',
      },
      {
        file: '337-head-recruiter-invitations-limit',
        dir: 'phase-3',
        heading: 'Ліміт запрошень вичерпано',
      },
    ],
  },
  {
    screen: 'Видалення вакансії: перевести на іншу вакансію',
    role: 'Головний рекрутер',
    roles: ['Головний рекрутер'],
    states: [
      ['move-missing', 'Вакансію ще не обрано'],
      ['move-chosen', 'Обрано вакансію для всіх'],
      ['move-per-application', 'Окремий вибір для кандидатури'],
      ['move-no-target', 'Немає відкритої вакансії для переведення'],
    ].map(([state, heading]) => ({
      file: `303-head-recruiter-vacancy-delete-${state}`,
      dir: 'phase-3',
      heading,
    })),
  },
  {
    screen: 'Картка кандидата: дії з кандидатурою',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '311-recruiter-candidate-pipeline-new',
        dir: 'phase-3',
        heading: 'Нова кандидатура',
      },
      {
        file: '311-recruiter-candidate-pipeline-in-work',
        dir: 'phase-3',
        heading: 'Кандидатура в роботі',
      },
      {
        file: '311-recruiter-candidate-pipeline-pending',
        dir: 'phase-3',
        heading: 'Очікує рішення тімліда',
      },
      {
        file: '311-recruiter-candidate-pipeline-decided',
        dir: 'phase-3',
        heading: 'Рішення тімліда прийнято',
      },
      {
        file: '311-recruiter-candidate-start-dialog',
        dir: 'phase-3',
        heading: 'Почати скринінг',
      },
      {
        file: '311-recruiter-candidate-submit-dialog',
        dir: 'phase-3',
        heading: 'Передати тімліду',
      },
      {
        file: '311-recruiter-candidate-on-behalf-dialog',
        dir: 'phase-3',
        heading: 'Рішення за тімліда',
      },
      {
        file: '311-recruiter-candidate-screening-message',
        dir: 'phase-3',
        heading: 'Повідомлення для кандидата про скринінг',
      },
    ],
  },
  {
    screen: 'Картка кандидата: співбесіда й поліграф',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '314-head-recruiter-candidate-pipeline-interview',
        dir: 'phase-3',
        heading: 'Дії на етапі «Співбесіда»',
      },
      {
        file: '314-head-recruiter-candidate-move-back-interview-dialog',
        dir: 'phase-3',
        heading: 'Повернення зі співбесіди',
      },
      {
        file: '314-head-recruiter-candidate-cancellation-notice',
        dir: 'phase-3',
        heading: 'Текст про скасування співбесіди',
      },
      {
        file: '314-head-recruiter-candidate-cancellation-copied',
        dir: 'phase-3',
        heading: 'Текст скопійовано',
      },
      {
        file: '314-head-recruiter-candidate-cancellation-copy-failed',
        dir: 'phase-3',
        heading: 'Текст не вдалося скопіювати',
      },
      {
        file: '314-head-recruiter-candidate-move-back-polygraph-dialog',
        dir: 'phase-3',
        heading: 'Повернення з поліграфа',
      },
      {
        file: '314-head-recruiter-candidate-move-back-closed-vacancy',
        dir: 'phase-3',
        heading: 'Повернення недоступне: вакансію закрито',
      },
    ],
  },
  {
    screen: 'Картка кандидата: повернення з поліграфа для Head HR',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      {
        file: '314-head-hr-candidate-move-back-polygraph-dialog',
        dir: 'phase-3',
        heading: 'Попередження про втрату доступу',
      },
    ],
  },
  {
    screen: 'Картка кандидата: призначення HR на поліграф',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      {
        file: '405-head-hr-candidate-polygraph-assign-dialog',
        dir: 'phase-3',
        heading: 'Призначення HR-менеджера',
      },
      {
        file: '405-head-hr-candidate-polygraph-reassign-dialog',
        dir: 'phase-3',
        heading: 'Перепризначення: поточного HR позначено',
      },
    ],
  },
  {
    screen: 'Картка кандидата: поліграф для HR',
    role: 'HR-менеджер',
    roles: ['HR-менеджер'],
    states: [
      {
        file: '406-hr-candidate-polygraph-schedule-dialog',
        dir: 'phase-3',
        heading: 'Планування поліграфа: місце й київський час',
      },
      {
        file: '406-hr-candidate-polygraph-reschedule-dialog',
        dir: 'phase-3',
        heading: 'Перенесення поліграфа: збережені дані',
      },
      {
        file: '403-hr-candidate-polygraph-unassigned',
        dir: 'phase-3',
        heading: 'Поліграф ще не призначено HR-менеджеру',
      },
      {
        file: '403-hr-candidate-polygraph-assigned',
        dir: 'phase-3',
        heading: 'HR-менеджер взяв поліграф собі',
      },
      {
        file: '314-hr-candidate-pipeline-polygraph',
        dir: 'phase-3',
        heading: 'Співбесіду пройдено',
      },
      {
        file: '314-hr-candidate-reject-polygraph-dialog',
        dir: 'phase-3',
        heading: 'Відмова на етапі «Поліграф»',
      },
      {
        file: '407-hr-candidate-polygraph-noshow-dialog',
        dir: 'phase-3',
        heading: 'Неявка на поліграф: коментар обовʼязковий',
      },
      {
        file: '408-hr-candidate-polygraph-message',
        dir: 'phase-3',
        heading: 'Повідомлення для кандидата про поліграф',
      },
      {
        file: '413-hr-candidate-polygraph-result-dialog',
        dir: 'phase-3',
        heading: 'Результат поліграфа: PDF, оцінка й коментар',
      },
      {
        file: '414-head-hr-candidate-polygraph-review-dialog',
        dir: 'phase-3',
        heading: 'Перевірка результату керівником HR',
      },
      {
        file: '415-head-hr-candidate-polygraph-attempts',
        dir: 'phase-3',
        heading: 'Нова спроба й попередні висновки',
      },
      {
        file: '418-hr-candidate-polygraph-schedule-no-places',
        dir: 'phase-3',
        heading: 'Планування поліграфа: список місць порожній',
      },
      {
        file: '419-hr-candidate-polygraph-schedule-errors',
        dir: 'phase-3',
        heading: 'Планування поліграфа: помилки полів',
      },
      {
        file: '420-hr-candidate-polygraph-result-uploading',
        dir: 'phase-3',
        heading: 'Висновок поліграфа завантажується',
      },
      {
        file: '421-hr-candidate-polygraph-result-uploaded',
        dir: 'phase-3',
        heading: 'Висновок поліграфа завантажено',
      },
      {
        file: '422-hr-candidate-polygraph-result-wrong-file',
        dir: 'phase-3',
        heading: 'Відмова у завантаженні не PDF-файлу',
      },
      {
        file: '424-head-hr-candidate-polygraph-review-actions',
        dir: 'phase-3',
        heading: 'Три рішення керівника HR',
      },
      {
        file: '425-head-hr-candidate-polygraph-return-dialog',
        dir: 'phase-3',
        heading: 'Повернення результату на виправлення',
      },
      {
        file: '426-hr-candidate-polygraph-result-returned',
        dir: 'phase-3',
        heading: 'Повернений результат у HR-менеджера',
      },
      {
        file: '427-head-hr-candidate-polygraph-retake-dialog',
        dir: 'phase-3',
        heading: 'Новий поліграф: вибір HR і коментар',
      },
      {
        file: '412-recruiter-candidate-polygraph-cancelled',
        dir: 'phase-3',
        heading: 'Текст про скасування поліграфа після відмови',
      },
      {
        file: '412-head-hr-candidate-polygraph-cancelled-dialog',
        dir: 'phase-3',
        heading: 'Текст про скасування перед закриттям картки',
      },
    ],
  },
  {
    screen: 'Картка кандидата: стан поліграфа для рекрутера',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '404-recruiter-candidate-polygraph-unassigned',
        dir: 'phase-3',
        heading: 'Стан поліграфа без захищених відомостей і дій HR',
      },
      {
        file: '423-recruiter-candidate-polygraph-awaiting-result',
        dir: 'phase-3',
        heading: 'Рекрутер бачить «Очікує висновку»',
      },
    ],
  },
  {
    screen: 'Картка кандидата: рішення тімліда',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '311-team-lead-candidate-pipeline-pending',
        dir: 'phase-3',
        heading: 'Кандидатура чекає на рішення',
      },
      {
        file: '311-team-lead-candidate-pipeline-decided',
        dir: 'phase-3',
        heading: 'Рішення прийнято',
      },
      {
        file: '311-team-lead-candidate-decline-dialog',
        dir: 'phase-3',
        heading: 'Відхилити кандидата',
      },
      {
        file: '311-team-lead-candidate-undo-toast',
        dir: 'phase-3',
        heading: 'Скасувати відмову протягом 5 секунд',
      },
      {
        file: '311-team-lead-candidate-undo-done',
        dir: 'phase-3',
        heading: 'Відмову скасовано',
      },
      {
        file: '311-team-lead-candidate-undo-expired',
        dir: 'phase-3',
        heading: 'Час на скасування минув',
        variants: ['desktop-light', 'mobile-light'],
      },
    ],
  },
  {
    screen: 'Картка кандидата: повернення і скасування',
    role: 'Головний рекрутер',
    roles: ['Головний рекрутер'],
    states: [
      {
        file: '311-head-recruiter-candidate-move-back-dialog',
        dir: 'phase-3',
        heading: 'Повернути на попередній етап',
      },
      {
        file: '311-head-recruiter-candidate-undo-dialog',
        dir: 'phase-3',
        heading: 'Скасувати відмову протягом 7 днів',
      },
      {
        file: '311-head-recruiter-candidate-undo-no-team-lead',
        dir: 'phase-3',
        heading: 'Скасування без тімліда',
      },
    ],
  },
  {
    screen: 'Команда вакансії',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '119-head-recruiter-vacancy-team-assigned',
        dir: 'phase-3',
        heading: 'Призначений тімлід — дії «Змінити» і «Прибрати»',
        variants: ['desktop-light', 'mobile-light'],
      },
      {
        file: '119-head-recruiter-vacancy-team-change-dialog',
        dir: 'phase-3',
        heading: 'Вибір іншого тімліда, поточного позначено',
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
      },
      {
        file: '119-head-recruiter-vacancy-team-removed',
        dir: 'phase-3',
        heading: 'Вакансія без тімліда',
        variants: ['desktop-light', 'mobile-light'],
      },
    ],
  },
  {
    screen: 'Головна: мої задачі',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '301-team-lead-home-tasks-with-tasks',
        dir: 'phase-3',
        heading:
          'Рішення по кандидатах; на телефоні — кнопки «Відхилити» і «Прийняти»',
      },
      {
        file: '301-team-lead-home-tasks-empty',
        dir: 'phase-3',
        heading: 'Нових задач немає',
      },
    ],
  },
  {
    screen: 'Головна: мої задачі',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '301-recruiter-home-tasks-with-tasks',
        dir: 'phase-3',
        heading: 'Почати скринінг і передати тімліду',
      },
    ],
  },
  {
    screen: 'Головна: мої задачі',
    role: 'Головний рекрутер',
    roles: ['Головний рекрутер'],
    states: [
      {
        file: '301-head-recruiter-home-tasks-with-tasks',
        dir: 'phase-3',
        heading: 'Тімлід не відповів',
      },
      {
        file: '301-head-recruiter-home-tasks-empty',
        dir: 'phase-3',
        heading: 'Нових задач немає',
      },
    ],
  },
  {
    screen: 'Головна: мої задачі',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '301-admin-home-tasks-with-tasks',
        dir: 'phase-3',
        heading: 'Тімлід не відповів: обидві вертикалі',
        variants: ['desktop-light', 'desktop-dark'],
      },
    ],
  },
  {
    screen: 'Дошка кандидатів: переміщення',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '312-recruiter-board-drag-allowed',
        dir: 'phase-3',
        heading: 'Перетягування на дозволений етап',
        variants: ['desktop-light', 'desktop-dark'],
      },
      {
        file: '312-recruiter-board-drag-forbidden',
        dir: 'phase-3',
        heading: 'Заборонена колонка з поясненням',
        variants: ['desktop-light', 'desktop-dark'],
      },
      {
        file: '312-recruiter-board-drop-dialog',
        dir: 'phase-3',
        heading: 'Вікно дії після перетягування',
        variants: ['desktop-light', 'desktop-dark'],
      },
      {
        file: '312-recruiter-board-keyboard-pickup',
        dir: 'phase-3',
        heading: 'Картку підхоплено з клавіатури',
        variants: ['desktop-light', 'desktop-dark'],
      },
      {
        file: '312-recruiter-board-move-sheet',
        dir: 'phase-3',
        heading: 'Меню «Перемістити до…» на телефоні',
        variants: ['mobile-light', 'mobile-dark'],
      },
    ],
  },
  {
    screen: 'Дошка кандидатів: ролі',
    role: 'Рекрутинг, тімлід, HR, фінансист',
    roles: ['Рекрутинг, тімлід, HR, фінансист'],
    states: [
      {
        file: '312-head-board-cards',
        dir: 'phase-3',
        heading: 'Головний рекрутер: картки з тімлідом',
      },
      {
        file: '312-tl-board-decisions',
        dir: 'phase-3',
        heading: 'Тімлід: рішення на картці',
      },
      {
        file: '312-hr-board-late-columns',
        dir: 'phase-3',
        heading: 'HR: лише пізні етапи, без дій',
      },
      {
        file: '312-finance-board-not-found',
        dir: 'phase-3',
        heading: 'Фінансист: сторінку не знайдено',
      },
    ],
  },
  {
    screen: 'Дошка кандидатів: співбесіда',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '340-recruiter-board-schedule-dialog',
        dir: 'phase-3',
        heading: 'Призначення співбесіди з дошки',
      },
      {
        file: '341-recruiter-board-interview-card',
        dir: 'phase-3',
        heading: 'Картка з часом співбесіди',
      },
      {
        file: '342-recruiter-board-result-refused',
        dir: 'phase-3',
        heading: 'Результат до початку співбесіди недоступний',
      },
      {
        file: '343-recruiter-board-pass-dialog',
        dir: 'phase-3',
        heading: '«Пройдено» з дошки',
      },
    ],
  },
  {
    screen: 'Дошка кандидатів: співбесіда',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '344-team-lead-board-interview',
        dir: 'phase-3',
        heading: 'Тімлід: результат на картці',
      },
    ],
  },
  {
    screen: 'Головна: задачі співбесіди',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '345-team-lead-home-tasks-interview-tasks',
        dir: 'phase-3',
        heading: 'Результат і новий час; на телефоні — кнопки',
      },
    ],
  },
  {
    screen: 'Головна: задачі співбесіди',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '346-recruiter-home-tasks-interview-tasks',
        dir: 'phase-3',
        heading: 'Явка, перенесення і нове призначення',
      },
    ],
  },
  {
    screen: 'Картка вакансії: пріоритет тімліда',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '347-admin-vacancy-priority-overridden',
        dir: 'phase-3',
        heading: 'Пріоритет для цієї вакансії та запис в історії',
      },
      {
        file: '348-admin-vacancy-priority-dialog-invalid',
        dir: 'phase-3',
        heading: 'Діалог із помилкою в полі',
      },
      {
        file: '349-admin-vacancy-priority-blocked',
        dir: 'phase-3',
        heading: 'Без тімліда: кнопка з причиною',
      },
      {
        file: '351-admin-vacancy-priority-closed',
        dir: 'phase-3',
        heading: 'Закрита вакансія: кнопка з причиною',
      },
    ],
  },
  {
    screen: 'Картка вакансії: група розподілу',
    role: 'Head Recruiter, рекрутер',
    roles: ['Head Recruiter', 'Рекрутер'],
    states: [
      {
        file: '371-head-vacancy-routing-group',
        dir: 'phase-3',
        heading: 'Порядок тімлідів і причини пропуску',
      },
      {
        file: '372-recruiter-vacancy-routing-group-off',
        dir: 'phase-3',
        heading: 'Розподіл вимкнено, рядок без посилання',
      },
    ],
  },
  {
    screen: 'Вертикалі: автоматичний розподіл',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '350-admin-settings-verticals-auto-routing',
        dir: 'phase-3',
        heading: 'Увімкнено в одній вертикалі, вимкнено в іншій',
      },
      {
        file: '352-admin-settings-priorities-auto-routing-off',
        dir: 'phase-3',
        heading: 'Пріоритети: примітка, коли розподіл вимкнено',
      },
    ],
  },
  {
    screen: 'Дошка кандидатів: стани',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '312-admin-board-full',
        dir: 'phase-3',
        heading: 'Довгі імена, порожні колонки, 1000+',
      },
      {
        file: '312-admin-board-filtered-empty',
        dir: 'phase-3',
        heading: 'Нічого не знайдено за фільтрами',
      },
      {
        file: '312-admin-board-empty',
        dir: 'phase-3',
        heading: 'У вертикалі ще немає кандидатур',
      },
      {
        file: '312-admin-board-loading',
        dir: 'phase-3',
        heading: 'Завантаження',
      },
      {
        file: '312-admin-board-error',
        dir: 'phase-3',
        heading: 'Помилка завантаження',
      },
      {
        file: '312-admin-board-stale',
        dir: 'phase-3',
        heading: 'Не вдалося оновити',
        variants: ['desktop-light', 'desktop-dark'],
      },
    ],
  },
  {
    screen: 'Картка кандидата: помилки й блокування',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '311-recruiter-candidate-pipeline-in-work-meet',
        dir: 'phase-3',
        heading: 'В роботі, посилання Meet збережено',
      },
      {
        file: '311-recruiter-candidate-start-dialog-errors',
        dir: 'phase-3',
        heading: 'Помилки полів у вікні «Взяти в роботу»',
      },
      {
        file: '311-recruiter-candidate-start-dialog-stale',
        dir: 'phase-3',
        heading: 'Кандидатуру вже змінили',
      },
      {
        file: '311-recruiter-candidate-start-dialog-rate-limited',
        dir: 'phase-3',
        heading: 'Забагато дій',
      },
      {
        file: '311-recruiter-candidate-start-dialog-mfa',
        dir: 'phase-3',
        heading: 'Потрібен код підтвердження',
      },
      {
        file: '311-recruiter-candidate-start-dialog-offline',
        dir: 'phase-3',
        heading: 'Немає зʼєднання',
      },
      {
        file: '311-recruiter-candidate-window-failed',
        dir: 'phase-3',
        heading: 'Вікно не відкрилося',
      },
      {
        file: '311-recruiter-candidate-submit-dialog-empty',
        dir: 'phase-3',
        heading: 'Передача тімліду: незаповнена форма',
      },
      {
        file: '311-recruiter-candidate-submit-dialog-meet-error',
        dir: 'phase-3',
        heading: 'Передача тімліду: хибне посилання Meet',
      },
      {
        file: '311-recruiter-candidate-on-behalf-decline-dialog',
        dir: 'phase-3',
        heading: 'Відмова від імені тімліда',
      },
      {
        file: '311-recruiter-candidate-reject-at-tl-dialog',
        dir: 'phase-3',
        heading: 'Відмова на етапі «У тімліда»',
      },
      {
        file: '311-recruiter-candidate-blocked-on-hold',
        dir: 'phase-3',
        heading: 'Вакансію призупинено',
      },
      {
        file: '311-recruiter-candidate-blocked-closed',
        dir: 'phase-3',
        heading: 'Вакансію закрито',
      },
    ],
  },
  {
    screen: 'Картка кандидата: відмова та історія',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '311-head-recruiter-candidate-blocked-no-team-lead',
        dir: 'phase-3',
        heading: 'У вакансії немає тімліда',
      },
      {
        file: '311-head-recruiter-candidate-rejected',
        dir: 'phase-3',
        heading: 'Відмова, ще можна скасувати',
      },
      {
        file: '311-head-recruiter-candidate-rejected-expired',
        dir: 'phase-3',
        heading:
          'Відмова, строк скасування минув: кнопка недоступна, причина з датою',
      },
      {
        file: '311-head-recruiter-candidate-history',
        dir: 'phase-3',
        heading: 'Історія етапів і «Тімліда змінено»',
      },
    ],
  },
  {
    screen: 'Картка кандидата: чужа кандидатура',
    role: 'Рекрутер-сорсер',
    roles: ['Рекрутер-сорсер'],
    states: [
      {
        file: '311-sourcer-candidate-other-owner',
        dir: 'phase-3',
        heading: 'Кандидатуру веде інший рекрутер',
      },
      {
        file: '311-sourcer-candidate-pipeline-pending',
        dir: 'phase-3',
        heading: 'Лише перегляд: очікує рішення тімліда',
      },
    ],
  },
  {
    screen: 'Картка кандидата: тімлід',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '311-team-lead-candidate-overdue',
        dir: 'phase-3',
        heading: 'Позначка «Прострочено»',
      },
      {
        file: '311-team-lead-candidate-screening-open',
        dir: 'phase-3',
        heading: 'Розгорнутий підсумок і нотатки скринінгу',
      },
      {
        file: '311-team-lead-candidate-accept-dialog',
        dir: 'phase-3',
        heading: 'Підтвердження «Прийняти»',
      },
      {
        file: '311-team-lead-candidate-decline-other',
        dir: 'phase-3',
        heading: 'Причина «Інше» без коментаря',
      },
    ],
  },
  {
    screen: 'Картка кандидата: співбесіда з тімлідом',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '321-recruiter-candidate-interview-accepted',
        dir: 'phase-3',
        heading: 'Прийнято тімлідом: можна призначити співбесіду',
      },
      {
        file: '321-recruiter-candidate-schedule-dialog',
        dir: 'phase-3',
        heading: 'Вікно «Призначити співбесіду»',
      },
      {
        file: '321-recruiter-candidate-interview-scheduled',
        dir: 'phase-3',
        heading: 'Співбесіду призначено',
      },
    ],
  },
  {
    screen: 'Картка кандидата: призначена співбесіда',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '321-team-lead-candidate-interview-scheduled',
        dir: 'phase-3',
        heading: 'Час співбесіди без дій',
      },
    ],
  },
  {
    screen: 'Картка кандидата: вікна співбесіди',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '322-recruiter-candidate-interview-started',
        dir: 'phase-3',
        heading: 'Співбесіда почалася: результат',
      },
      {
        file: '322-recruiter-candidate-pass-dialog',
        dir: 'phase-3',
        heading: 'Вікно «Пройдено»: замалий відгук',
      },
      {
        file: '322-recruiter-candidate-no-show-dialog',
        dir: 'phase-3',
        heading: 'Кандидат не зʼявився: підтвердження',
      },
      {
        file: '322-recruiter-candidate-change-screening-dialog',
        dir: 'phase-3',
        heading: 'Зміна скринінгу: хибне посилання',
      },
      {
        file: '322-recruiter-candidate-schedule-duration-error',
        dir: 'phase-3',
        heading: 'Тривалість поза межами',
      },
      {
        file: '322-recruiter-candidate-interview-on-hold',
        dir: 'phase-3',
        heading: 'Вакансія на паузі: «Пройдено» недоступно',
      },
      {
        file: '322-recruiter-candidate-interview-planned',
        dir: 'phase-3',
        heading: 'Блок співбесіди: час і посилання',
      },
      {
        file: '322-recruiter-candidate-ready-message',
        dir: 'phase-3',
        heading: 'Повідомлення кандидату про співбесіду',
      },
      {
        file: '322-recruiter-candidate-change-time-past',
        dir: 'phase-3',
        heading: 'Зміна часу: минулий час',
      },
      {
        file: '322-recruiter-candidate-interview-passed',
        dir: 'phase-3',
        heading: 'Співбесіду пройдено: відгук',
      },
      {
        file: '322-recruiter-candidate-interview-no-show',
        dir: 'phase-3',
        heading: 'Потрібно перепризначити',
      },
      {
        file: '322-recruiter-candidate-interview-second-no-show',
        dir: 'phase-3',
        heading: 'Друга неявка: пропозиція відмови',
      },
      {
        file: '322-recruiter-candidate-request-pending',
        dir: 'phase-3',
        heading: 'Запит на перенесення очікує',
      },
      {
        file: '322-recruiter-candidate-confirm-time-dialog',
        dir: 'phase-3',
        heading: 'Вікно «Підтвердити час»',
      },
      {
        file: '322-recruiter-candidate-counter-time-dialog',
        dir: 'phase-3',
        heading: 'Вікно «Запропонувати інший час»',
      },
    ],
  },
  {
    screen: 'Картка кандидата: тімлід на співбесіді',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '322-team-lead-candidate-interview-started',
        dir: 'phase-3',
        heading: 'Співбесіда почалася: дії тімліда',
      },
      {
        file: '322-team-lead-candidate-not-pass-dialog',
        dir: 'phase-3',
        heading: 'Вікно «Не пройдено»',
      },
      {
        file: '322-team-lead-candidate-accept-counter-dialog',
        dir: 'phase-3',
        heading: 'Тімлід підтверджує запропонований час',
      },
      {
        file: '322-team-lead-candidate-request-time-dialog',
        dir: 'phase-3',
        heading: 'Інший час: минулий варіант',
      },
    ],
  },
  {
    screen: 'Головна: мої задачі, межі',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      {
        file: '301-team-lead-home-tasks-capped',
        dir: 'phase-3',
        heading: 'Понад 99 задач',
      },
      {
        file: '301-team-lead-home-tasks-error',
        dir: 'phase-3',
        heading: 'Не вдалося завантажити задачі',
      },
    ],
  },
  {
    screen: 'Дошка кандидатів: фільтри',
    role: 'Рекрутер-сорсер',
    roles: ['Рекрутер-сорсер'],
    states: [
      {
        file: '312-sourcer-board-filtered',
        dir: 'phase-3',
        heading: 'Лише мої; чужа кандидатура без дій',
      },
      {
        file: '312-sourcer-board-filters-sheet',
        dir: 'phase-3',
        heading: 'Вікно фільтрів на телефоні',
        variants: ['mobile-light', 'mobile-dark'],
      },
    ],
  },
  {
    screen: 'Команда вакансії: заборони',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '119-head-recruiter-vacancy-team-change-blocked',
        dir: 'phase-3',
        heading:
          'Тімліда не можна змінити: кнопки недоступні, причина з кількістю і «Показати кандидатури»',
      },
      {
        file: '119-head-recruiter-vacancy-team-remove-blocked',
        dir: 'phase-3',
        heading: 'Тімліда не можна прибрати: у вакансії є активна кандидатура',
      },
      {
        file: '119-head-recruiter-vacancy-team-change-dialog-moving',
        dir: 'phase-3',
        heading: 'Зміна тімліда: скільки кандидатур перейде',
      },
      {
        file: '119-head-recruiter-vacancy-team-change-refused',
        dir: 'phase-3',
        heading: 'Відмова сервера: у діалозі лише причина і «Закрити»',
      },
      {
        file: '119-head-recruiter-vacancy-team-remove-dialog',
        dir: 'phase-3',
        heading: 'Окремий діалог «Прибрати тімліда?»',
      },
    ],
  },
  ...[
    ['recruiter', 'Рекрутер'],
    ['team-lead', 'Тімлід'],
    ['hr', 'HR'],
  ].map(([role, title]) => ({
    screen: 'Календар',
    role: title,
    roles: [title],
    states: [
      ['week', 'Тиждень: сітка годин'],
      ['day', 'День'],
      ['week-panel', 'Тиждень із вибраною подією'],
      ['week-overlap', 'Накладення, ранні події та вихідні'],
      ['list', 'Список'],
      ['panel', 'Деталі події зі списку'],
      ['filtered-empty', 'За фільтром подій немає'],
      ['truncated', 'Показано перші 500 подій'],
      ['filters', 'Фільтри на телефоні', ['mobile-light', 'mobile-dark']],
      ['row-actions', 'Дії з подією', ['mobile-light', 'mobile-dark']],
      ['empty', 'Подій немає'],
      ['error', 'Не вдалося завантажити'],
    ].map(([state, heading, variants]) => ({
      file: `313-${role}-calendar-${state}`,
      dir: 'phase-3',
      heading,
      variants,
    })),
  })),
  ...[
    ['hr', 'HR'],
    ['recruiter', 'Рекрутер'],
  ].map(([role, title]) => ({
    screen: 'Календар: поліграф',
    role: title,
    roles: [title],
    states: [
      ['list', 'Список із поліграфами: запланований, завершений, неявка'],
      ['week', 'Тиждень із поліграфом'],
      ['day', 'День із поліграфом'],
      ['panel', 'Деталі поліграфа: місце, HR-менеджер і керівник HR'],
    ].map(([state, heading]) => ({
      file: `409-${role}-calendar-polygraph-${state}`,
      dir: 'phase-3',
      heading,
    })),
  })),
  {
    screen: 'Налаштування: шаблон листа-офера',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '428-admin-settings-offer-template',
        dir: 'phase-3',
        heading: 'Шаблон листа-офера з полями',
      },
    ],
  },
  {
    screen: 'Картка кандидата: офер',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      {
        file: '429-head-hr-candidate-offer-none',
        dir: 'phase-3',
        heading: 'Офер ще не створено',
      },
      {
        file: '431-head-hr-candidate-offer-draft-range',
        dir: 'phase-3',
        heading: 'Чернетка: зарплата поза вилкою вакансії',
      },
      {
        file: '433-head-hr-candidate-offer-letter-ready',
        dir: 'phase-3',
        heading: 'Лист сформовано, повідомлення кандидату',
      },
      {
        file: '435-head-hr-candidate-offer-sent',
        dir: 'phase-3',
        heading: 'Офер надіслано',
      },
      {
        file: '438-head-hr-candidate-offer-accepted',
        dir: 'phase-3',
        heading: 'Офер прийнято',
      },
      {
        file: '439-head-hr-candidate-offer-declined',
        dir: 'phase-3',
        heading: 'Офер відхилено',
      },
      {
        file: '440-head-hr-candidate-offer-expired',
        dir: 'phase-3',
        heading: 'Термін дії минув',
      },
      {
        file: '441-head-hr-candidate-offer-version-2',
        dir: 'phase-3',
        heading: 'Версія 2 і замінена версія 1',
      },
      {
        file: '443-head-hr-candidate-offer-cancellation-message',
        dir: 'phase-3',
        heading: 'Повідомлення про скасування після нової версії',
      },
    ],
  },
  {
    screen: 'Картка кандидата: вікна офера',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      {
        file: '430-head-hr-candidate-offer-draft-dialog',
        dir: 'phase-3',
        heading: 'Створення офера',
      },
      {
        file: '432-head-hr-candidate-offer-letter-dialog',
        dir: 'phase-3',
        heading: 'Формування листа',
      },
      {
        file: '434-head-hr-candidate-offer-mark-sent-dialog',
        dir: 'phase-3',
        heading: 'Позначка «Надіслано вручну»',
      },
      {
        file: '436-head-hr-candidate-offer-accept-dialog',
        dir: 'phase-3',
        heading: 'Прийняття офера',
      },
      {
        file: '437-head-hr-candidate-offer-decline-dialog',
        dir: 'phase-3',
        heading: 'Відхилення офера з причиною «Інше»',
      },
      {
        file: '442-head-hr-candidate-offer-new-version-dialog',
        dir: 'phase-3',
        heading: 'Нова версія замість надісланої',
      },
    ],
  },
  {
    screen: 'Картка кандидата: офер очима рекрутера',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '444-recruiter-candidate-offer-preparing',
        dir: 'phase-3',
        heading: 'Офер готується, без суми',
      },
      {
        file: '445-recruiter-candidate-offer-sent',
        dir: 'phase-3',
        heading: 'Надісланий офер: умови без файлу й дій',
      },
    ],
  },
  {
    screen: 'Дошка: стан офера на картці',
    role: 'Керівник HR і Рекрутер',
    roles: ['Керівник HR', 'Рекрутер'],
    states: [
      {
        file: '446-head-hr-board-offer-chips',
        dir: 'phase-3',
        heading: 'Стани офера для керівника HR',
      },
      {
        file: '447-recruiter-board-offer-chips',
        dir: 'phase-3',
        heading: 'Стани офера для рекрутера',
      },
    ],
  },
  {
    screen: 'Кандидати — дата й автор на шкалі етапів',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '448-admin-candidate-stage-author',
        dir: 'phase-3',
        heading: 'Дата етапу з відкритим підписом автора',
      },
    ],
  },
  {
    screen: 'Випробування',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      {
        file: '449-head-hr-candidate-first-day-confirmation-dialog',
        dir: 'phase-3',
        heading: 'Підтвердження першого робочого дня',
      },
    ],
  },
  {
    screen: 'Випробування: картка й вікна',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      [
        '450-head-hr-candidate-first-day-no-show-dialog',
        'Кандидат не вийшов на роботу',
      ],
      ['451-head-hr-candidate-probation-running', 'Триває'],
      [
        '455-head-hr-candidate-probation-override',
        'До 31-го дня: завершення з винятком',
      ],
      ['456-head-hr-candidate-probation-last-day', 'Останній день'],
      ['457-head-hr-candidate-probation-overdue', 'Термін минув'],
      ['459-head-hr-candidate-probation-passed', 'Пройдено'],
      ['461-head-hr-candidate-probation-failed', 'Не пройдено'],
      [
        '463-head-hr-candidate-probation-pass-dialog',
        'Вікно дострокового завершення',
      ],
      ['464-head-hr-candidate-probation-fail-dialog', 'Вікно «Не пройдено»'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Випробування: картка й вікна',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['453-admin-candidate-probation-running', 'Триває'],
      ['458-admin-candidate-probation-overdue', 'Термін минув'],
      ['460-admin-candidate-probation-passed', 'Пройдено'],
      ['462-admin-candidate-probation-failed', 'Не пройдено'],
      [
        '465-admin-candidate-probation-correction-dialog',
        'Виправлення дати початку',
      ],
      ['466-admin-candidate-probation-undo-dialog', 'Скасування завершення'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Випробування: картка',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [['454-team-lead-candidate-probation-early', 'До 31-го дня']].map(
      ([file, heading]) => ({ file, dir: 'phase-3', heading }),
    ),
  },
  {
    screen: 'Випробування: картка',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      ['452-recruiter-candidate-probation-running', 'Лише перегляд'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Випробування: дошка',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [['467-head-hr-board-probation-chips', 'Позначки на картках']].map(
      ([file, heading]) => ({ file, dir: 'phase-3', heading }),
    ),
  },
  {
    screen: 'Випробування: задачі',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      ['468-team-lead-home-tasks-probation', 'Закінчення й прострочення'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Випробування: задачі',
    role: 'HR-менеджер',
    roles: ['HR-менеджер'],
    states: [['469-hr-home-tasks-probation', 'Перший робочий день']].map(
      ([file, heading]) => ({ file, dir: 'phase-3', heading }),
    ),
  },
  {
    screen: 'Вакансія-клон: «Відхилені, але хороші»',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      [
        '470-head-recruiter-vacancy-clone-suggestions-draft',
        'Чернетка: «Додати» вимкнено',
      ],
      [
        '471-head-recruiter-vacancy-clone-suggestions-open',
        'Відкрита вакансія',
      ],
      [
        '472-head-recruiter-vacancy-clone-suggestions-on-hold',
        'Призупинена вакансія',
      ],
      [
        '473-head-recruiter-vacancy-clone-suggestions-empty',
        'Немає кого запропонувати',
      ],
      [
        '474-head-recruiter-vacancy-clone-suggestions-owner-choice',
        'Вибір відповідального',
      ],
      [
        '475-head-recruiter-vacancy-clone-suggestions-warning',
        'Попередження за 180 днів',
      ],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Вакансія-клон: «Відхилені, але хороші»',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      [
        '476-recruiter-vacancy-clone-suggestions-draft',
        'Чернетка: «Додати» вимкнено',
      ],
      ['477-recruiter-vacancy-clone-suggestions-open', 'Лише власні кандидати'],
      [
        '478-recruiter-vacancy-clone-suggestions-on-hold',
        'Призупинена вакансія',
      ],
      [
        '479-recruiter-vacancy-clone-suggestions-empty',
        'Немає кого запропонувати',
      ],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Примусове переміщення: вікно й повідомлення',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['480-admin-candidate-force-move-menu', 'Дія в меню кандидатури'],
      [
        '481-admin-candidate-force-move-dialog-empty',
        'Вікно: ще нічого не обрано',
      ],
      [
        '482-admin-candidate-force-move-dialog-interview',
        'Вікно: переміщення на співбесіду',
      ],
      [
        '483-admin-candidate-force-move-dialog-offer-warning',
        'Вікно: відкриту співбесіду буде скасовано',
      ],
      [
        '485-admin-candidate-force-move-history',
        'Історія кандидата з причиною',
      ],
      [
        '486-admin-candidate-force-move-cancellation-interview',
        'Повідомлення про скасовану співбесіду',
      ],
      [
        '487-admin-candidate-force-move-cancellation-polygraph',
        'Повідомлення про скасований поліграф',
      ],
      [
        '490-admin-candidate-force-move-stale',
        'Відмова: кандидатуру вже змінили',
      ],
      [
        '491-admin-candidate-force-move-vacancy-history',
        'Історія вакансії без причини',
      ],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Примусове переміщення: картка після нього',
    role: 'HR-менеджер',
    roles: ['HR-менеджер'],
    states: [
      [
        '484-hr-candidate-force-move-forced-polygraph',
        'Поліграф без співбесіди',
      ],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Примусове переміщення: картка після нього',
    role: 'Тімлід',
    roles: ['Тімлід'],
    states: [
      [
        '488-team-lead-candidate-force-move-forced-submitted',
        'Рішення без скринінгу',
      ],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
  {
    screen: 'Примусове переміщення: картка після нього',
    role: 'Керівник HR',
    roles: ['Керівник HR'],
    states: [
      ['489-head-hr-candidate-force-move-forced-offer', 'Офер ще не створено'],
    ].map(([file, heading]) => ({ file, dir: 'phase-3', heading })),
  },
];

const groups4 = [
  {
    screen: 'Налаштування: бонуси посад',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['492-admin-bonuses', 'Список посад із бонусами'],
      ['493-admin-bonuses-dialog', 'Сума й схема посади без бонусу'],
      ['494-admin-bonuses-dialog-errors', 'Помилки полів'],
    ].map(([file, heading]) => ({ file, dir: 'phase-4', heading })),
  },
  {
    screen: 'Налаштування: бонуси посад',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '495-head-recruiter-bonuses',
        dir: 'phase-4',
        heading: 'Лише перегляд своєї вертикалі',
      },
    ],
  },
  {
    screen: 'Картка вакансії: бонус',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['496-admin-vacancy-bonus', 'Сума вакансії'],
      ['497-admin-vacancy-bonus-dialog', 'Зміна бонусу вакансії'],
    ].map(([file, heading]) => ({ file, dir: 'phase-4', heading })),
  },
  {
    screen: 'Картка вакансії: бонус',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '498-recruiter-vacancy-bonus',
        dir: 'phase-4',
        heading: 'Лише перегляд призначеної вакансії',
      },
    ],
  },
  {
    screen: 'Картка вакансії: бонус',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '499-head-vacancy-bonus-pending',
        dir: 'phase-4',
        heading: 'Запит на суму очікує рішення',
      },
    ],
  },
  {
    screen: 'Запити на зміну бонусу',
    role: 'Керівник рекрутингу',
    roles: ['Керівник рекрутингу'],
    states: [
      {
        file: '500-head-bonus-requests',
        dir: 'phase-4',
        heading: 'Запити у своїй вертикалі',
      },
    ],
  },
  {
    screen: 'Запити на зміну бонусу',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      ['501-admin-bonus-requests', 'Черга запитів'],
      ['502-admin-bonus-decline', 'Відхилення запиту'],
    ].map(([file, heading]) => ({ file, dir: 'phase-4', heading })),
  },
  {
    screen: 'Запуск бонусів чинним кандидатам',
    role: 'Адміністратор',
    roles: ['Адміністратор'],
    states: [
      {
        file: '504-admin-bonus-launch-preview',
        dir: 'phase-4',
        heading:
          'Кількість кандидатів за посадами та попередження про відсутню суму',
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
      },
    ],
  },
  {
    screen: 'Статистика — позначки виплати бонусів',
    role: 'Фінансист, Адміністратор',
    roles: ['Фінансист', 'Адміністратор'],
    states: [
      {
        file: '505-finance-bonus-payout',
        dir: 'phase-4',
        heading:
          'Позначити бонус виплаченим — вибір місяця та підтвердження суми',
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
      },
      {
        file: '506-finance-bonus-undo',
        dir: 'phase-4',
        heading: 'Скасувати позначку виплати — обов’язкова причина',
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
      },
    ],
  },
];
groups4.push(
  {
    screen: 'Бонус кандидата',
    role: 'Рекрутер',
    roles: ['Рекрутер'],
    states: [
      {
        file: '503-recruiter-candidate-bonus',
        dir: 'phase-4',
        heading: 'Зафіксована сума та частини бонусу кандидата',
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
      },
    ],
  },
  {
    screen: 'Статистика — бонуси',
    role: 'Фінансист',
    roles: ['Фінансист'],
    states: [
      {
        file: '507-finance-bonus-statistics',
        dir: 'phase-4',
        heading: 'Фільтри, підсумки, частини бонусів та файл для Excel',
        variants: ['desktop-light', 'desktop-dark', 'mobile-light'],
      },
    ],
  },
);
const hasPhase4 = existsSync('screenshots/phase-4');

const listed = {
  ...(hasPhase4 ? { 'phase-4': new Set() } : {}),
  'phase-1': new Set(),
  'phase-2': new Set(),
  'phase-3': new Set(),
  foundation: new Set(),
};
const anchor = (file) => `s-${file}`;
const figures = (
  { file, label, heading, dir = 'phase-1', variants = STANDARD },
  linkOut,
) =>
  variants.map((variant) => {
    const name = `${file}-${variant}.png`;
    const source = `screenshots/${dir}/${name}`;
    if (!existsSync(source)) throw new Error(`Missing screenshot: ${source}`);
    listed[dir].add(name);
    if (dir !== 'foundation')
      copyFileSync(source, `screenshots/latest/${name}`);
    const href = linkOut && dir === 'foundation' ? `../${dir}/${name}` : name;
    const text = caption(label, variant);
    return `<figure><a href="${href}"><img src="${href}" alt="${heading} — ${text.toLocaleLowerCase('uk')}" loading="lazy"></a><figcaption>${text}</figcaption></figure>`;
  });

const tableOfContents = (list) =>
  list
    .map(
      (group) =>
        `<li><a href="#${anchor(group.states[0].file)}">${group.screen}</a> (${group.role}): ${group.states.map((state) => state.heading).join('; ')}</li>`,
    )
    .join('\n');
const sectionsOf = (list) =>
  list.map(
    (group) =>
      `<section><p class="screen">${group.screen} · ${group.role}</p>\n${group.states
        .map(
          (state) =>
            `<h2 id="${anchor(state.file)}">${state.heading}</h2><div class="grid">${figures(state, true).join('\n')}</div>`,
        )
        .join('\n')}</section>`,
  );
const rolesOf = (list) => [...new Set(list.flatMap((group) => group.roles))];

const intro = `<p>Ролі: ${rolesOf(groups).join(', ')}; також сторінки без входу. Теми: світла й темна. Екрани: компʼютер 1440×900 і телефон 390×844; навігація — планшет 900×900 і телефон.</p>
<p>Ролі з доступом до вакансій після входу бачать «Вакансії» і «Профіль» (сторінку вакансій показано в <a href="../phase-2/index.html">галереї фази 2</a>); Фінансист — лише «Профіль». Ролі з однаковим виглядом показано одним знімком, підпис називає, хто ще бачить так само.</p>
<p>Дані — демо-дані: ті самі люди, що й у демо-версії. Щоб знімки не змінювалися, час входів, сесії, дати в історії картки й дати створення вертикалей зафіксовано; журнал дій показує підготовлені записи з цими людьми. QR-код і ключ 2FA — зразки, справжній пристрій не створюється. Вертикаль «Дейтинг», порожній список вертикалей і дійсне запрошення — лише приклади станів. Сторінку 404 узято з <a href="../foundation/index.html">галереї фундаменту</a>.</p>
<nav aria-label="Розділи"><ul>
${tableOfContents(groups)}
</ul></nav>`;
const intro2 = `<p>Ролі: ${rolesOf(groups2).join(', ')}. Теми: світла й темна. Екрани: компʼютер 1440×900 і телефон 390×844 (картки замість таблиці, без бічного огляду).</p>
<p>Фаза 2: перегляд вакансій — список, пошук за назвою чи номером (V-0001), фільтри за вертикаллю й статусом, огляд і картка; «Довідник посад» для Адміністратора і Керівника рекрутингу; створення вакансій та власні чернетки з редагуванням, публікацією, скасуванням і видаленням; терміновість, команда вакансії (призначити або взяти рекрутера, призначити тімліда), призупинення, скасування з причиною й повторне відкриття. Кандидати й бонуси з’являться на наступних етапах. Ролі з однаковим виглядом показано одним знімком.</p>
<p>Дані — демо-дані з 12 доступних вакансій і однієї видаленої (її не бачить ніхто). Стани завантаження, помилки й порожнього списку відтворено підміною відповіді сервера; довідник посад показано на підготовленому українському наборі посад (є посада з двома відкритими вакансіями, з довгою назвою, неактивні в обох вертикалях). Ранніші екрани — у <a href="../phase-1/index.html">галереї фази 1</a>.</p>
<nav aria-label="Розділи"><ul>
${tableOfContents(groups2)}
</ul></nav>`;
const sections = sectionsOf(groups);
const sections2 = sectionsOf(groups2);
const sections3 = sectionsOf(groups3);
const sections4 = hasPhase4 ? sectionsOf(groups4) : [];
for (const [dir, names] of Object.entries(listed)) {
  const unlisted = readdirSync(`screenshots/${dir}`).filter(
    (name) => name.endsWith('.png') && !names.has(name),
  );
  if (unlisted.length)
    throw new Error(
      `Screenshots missing from the gallery: ${unlisted.map((name) => `screenshots/${dir}/${name}`).join(', ')}`,
    );
}
const gallery = html('Hiring — фаза 1', [intro, ...sections].join('\n'));
const gallery2 = html('Hiring — фаза 2', [intro2, ...sections2].join('\n'));
const gallery3 = html(
  'Hiring — фаза 3',
  `<p>Дошка кандидатів і дії з кандидатурою на картці кандидата: взяти в роботу, передати тімліду, рішення тімліда, скасування відмови; задачі на «Головній». Теми: світла й темна. Екрани: компʼютер 1440×900 і телефон 390×844.</p><p>Керівник рекрутингу може змінити тімліда, доки жодну кандидатуру не передано тімліду. Прибрати тімліда можна, коли активних кандидатур немає.</p><p><a href="../phase-2/index.html">Галерея фази 2</a></p>${sections3.join('\n')}`,
);
writeFileSync('screenshots/phase-1/index.html', gallery);
mkdirSync('screenshots/phase-2', { recursive: true });
writeFileSync('screenshots/phase-2/index.html', gallery2);
mkdirSync('screenshots/phase-3', { recursive: true });
writeFileSync('screenshots/phase-3/index.html', gallery3);
const gallery4 =
  hasPhase4 &&
  html(
    'Hiring — фаза 4',
    `<p>Бонуси. Теми: світла й темна. Екрани: компʼютер 1440×900 і телефон 390×844.</p><p><a href="../phase-3/index.html">Галерея фази 3</a></p>${sections4.join('\n')}`,
  );
if (gallery4) writeFileSync('screenshots/phase-4/index.html', gallery4);
writeFileSync('screenshots/latest/index.html', gallery4 || gallery3);

const notFound = groups[0].states.find((state) => state.dir === 'foundation');
writeFileSync(
  'screenshots/foundation/index.html',
  html(
    'Hiring — фундамент',
    `<p>Публічна сторінка 404 («Сторінку не знайдено»): світла й темна теми, компʼютер 1440×900 і телефон 390×844. Решта екранів — у <a href="../phase-1/index.html">галереї фази 1</a>.</p>
<section><h2>${notFound.heading}</h2><div class="grid">${figures(notFound, false).join('\n')}</div></section>`,
  ),
);
