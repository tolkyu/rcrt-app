import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { SETTINGS_SECTIONS } from '../../lib/nav';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile, type E2EUser } from '../support/e2e-session';
import {
  PROFILE_SHOTS,
  type ProfileShotUser,
} from '../support/profile-shot-fixture';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const t = {
  shell: messages.shell,
  nav: messages.nav,
  profile: messages.profile,
};
const SETTINGS_PATHS = [
  '/settings',
  ...SETTINGS_SECTIONS.map((section) => section.href),
];

const NON_ADMIN_ROLES: readonly {
  email: E2EUser;
  verticalSwitcher: boolean;
  vacancies: boolean;
  statistics?: true;
  home?: true;
  settings?: true;
}[] = [
  {
    email: 'head.recruiter.gambling@demo',
    verticalSwitcher: false,
    vacancies: true,
    settings: true,
    statistics: true,
  },
  {
    email: 'recruiter1.gambling@demo',
    verticalSwitcher: false,
    vacancies: true,
    statistics: true,
  },
  {
    email: 'head.hr@demo',
    verticalSwitcher: false,
    vacancies: true,
    home: true,
  },
  {
    email: 'hr@demo',
    verticalSwitcher: false,
    vacancies: true,
    home: true,
  },
  { email: 'vasyl.tl@demo', verticalSwitcher: false, vacancies: true },
  {
    email: 'finance@demo',
    verticalSwitcher: false,
    vacancies: false,
    statistics: true,
  },
];

const kyivDateTime = (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kyiv',
  }).format(new Date(iso));

const notFound = (page: Page) =>
  page.getByRole('heading', { level: 1, name: messages.errors.notFoundTitle });
const userMenu = (page: Page) =>
  page.getByRole('button', { name: new RegExp(`^${t.shell.userMenu}:`) });

for (const role of NON_ADMIN_ROLES) {
  test.describe(role.email, () => {
    test.use({ storageState: sessionFile(role.email) });

    const [landingName, landingUrl] = role.home
      ? ['«Головна»', /\/home$/]
      : role.vacancies
        ? ['«Вакансії»', /\/vacancies$/]
        : ['«Статистика»', /\/statistics\/bonuses$/];

    test(`${role.email} lands on ${landingName} and gets a 404 inside the shell for ${role.settings ? 'every settings page but «Бонуси»' : '«Налаштування»'} [UI-04-1, VIS-02, ROLE-05-6, D302]`, async ({
      page,
      isMobile,
    }) => {
      await page.goto('/');
      await expect(page).toHaveURL(landingUrl);
      if (role.email === 'finance@demo') {
        await page
          .getByRole('navigation', {
            name: isMobile ? t.shell.mobileNav : t.shell.mainNav,
          })
          .getByRole('link', { name: t.nav.profile, exact: true })
          .click();
        await expect(page).toHaveURL(/\/profile$/);
      } else await page.goto('/profile');
      await expect(
        page.getByRole('heading', { level: 1, name: t.profile.title }),
      ).toBeVisible();
      await expect(page.getByText(role.email).first()).toBeVisible();
      const sections = role.vacancies
        ? [
            t.nav.home,
            t.nav.vacancies,
            t.nav.candidates,
            t.nav.calendar,
            ...(role.statistics ? [t.nav.statistics] : []),
            t.nav.profile,
            ...(role.settings ? [t.nav.settings] : []),
          ]
        : [t.nav.statistics, t.nav.profile];
      if (isMobile) {
        const mobileNav = page.getByRole('navigation', {
          name: t.shell.mobileNav,
        });
        if (role.vacancies)
          await expect(mobileNav.getByRole('link')).toHaveText(
            sections.slice(0, 4),
          );
        else await expect(mobileNav.getByRole('link')).toHaveText(sections);
      } else {
        await expect(
          page
            .getByRole('navigation', { name: t.shell.mainNav })
            .getByRole('link'),
        ).toHaveText(sections);
        await expect(
          page.getByRole('button', {
            name: t.shell.verticalFilter.replace(
              '{name}',
              t.shell.allVerticals,
            ),
          }),
        ).toHaveCount(role.verticalSwitcher ? 1 : 0);
      }
      for (const path of SETTINGS_PATHS.filter(
        (entry) =>
          !role.settings ||
          (entry !== '/settings' && entry !== '/settings/bonuses'),
      )) {
        const response = await page.goto(path);
        expect(response?.status(), path).toBe(404);
        await expect(notFound(page), path).toBeVisible();
        await expect(userMenu(page)).toBeVisible();
      }
    });
  });
}

async function captureProfiles(
  page: Page,
  testInfo: TestInfo,
  user: ProfileShotUser,
  name: string,
) {
  const shot = PROFILE_SHOTS[user];
  await page.route('**/api/v1/auth/sessions', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { items: shot.sessions } })
      : route.abort(),
  );
  await page.route('**/api/v1/auth/login-history?*', (route) =>
    route.fulfill({ json: { items: shot.history, nextCursor: null } }),
  );
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/profile$/);
    await expect(
      page.getByText(
        t.profile.sessionStarted.replace(
          '{at}',
          kyivDateTime(shot.sessions[0]!.startedAt),
        ),
        { exact: true },
      ),
    ).toBeVisible();
    const history = page.getByRole('main').locator('time');
    await expect(history).toHaveCount(shot.history.length);
    await expect(history.first()).toHaveAttribute(
      'datetime',
      shot.history[0]!.occurredAt,
    );
    await captureScreen(page, testInfo, `${name}-${viewport}-${theme}.png`);
  });
}

const PROFILE_SHOT_ROLES: readonly {
  user: ProfileShotUser;
  name: string;
  check: (page: Page) => Promise<void>;
}[] = [
  {
    user: 'vasyl.tl@demo',
    name: '15-team-lead-profile',
    check: async (page) =>
      expect(
        page.getByRole('link', { name: t.profile.mfaSetup }),
      ).toBeVisible(),
  },
  {
    user: 'head.hr@demo',
    name: '15-head-hr-profile',
    check: async (page) =>
      expect(page.getByText('Крипто', { exact: true }).first()).toBeVisible(),
  },
  {
    user: 'finance@demo',
    name: '15-finance-profile',
    check: async (page) =>
      expect(
        page.getByText(t.profile.mfaVerified, { exact: true }),
      ).toBeVisible(),
  },
  {
    user: 'admin@demo',
    name: '18-admin-profile',
    check: async (page) =>
      expect(
        page.getByRole('link', { name: t.profile.mfaAddBackup }),
      ).toBeVisible(),
  },
];

for (const { user, name, check } of PROFILE_SHOT_ROLES) {
  test.describe(user, () => {
    test.use({ storageState: sessionFile(user) });

    test(`captures «Профіль» as ${user} with fixed sessions and sign-in history [SHOT-01..03, ROLE-05-6]`, async ({
      page,
    }, testInfo) => {
      await captureProfiles(page, testInfo, user, name);
      await check(page);
    });
  });
}

test.describe('head.recruiter.gambling@demo', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('captures the in-shell 404 a Head Recruiter gets for «Користувачі та ролі» [SHOT-01..03, VIS-02]', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await forEachTheme(page, async (theme) => {
      await page.goto('/settings/users');
      await expect(notFound(page)).toBeVisible();
      await expect(userMenu(page)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `16-head-recruiter-settings-denied-${viewportOf(testInfo)}-${theme}.png`,
      );
    });
  });
});
