import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import type { OwnInvitePage } from '../../lib/schemas/invite';
import type { UserDetail, UserPage } from '../../lib/schemas/user';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { E2E_ORIGIN } from '../support/origins';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  forEachTheme,
  freezeWallClockValues,
  installFixedClock,
  viewportOf,
} from './screens';

test.use({ storageState: sessionFile('admin@demo') });

const HEAD: E2EUser = 'head.recruiter.gambling@demo';
const HEAD_NAME = 'Олена Мельник';
const INVITEE_PREFIX = 'e2e-invite-';
const t = messages.invitations;
const drawerT = messages.settings.users.drawer;
const rightT = drawerT.inviteRight;
const formT = messages.settings.users.inviteDialog;

async function cleanUp() {
  await withOwner((sql) =>
    sql.begin(async (tx) => {
      const pattern = `${INVITEE_PREFIX}%@fixture.test`;
      await tx`
        delete from app.user_invite where user_id in
          (select id from app.app_user where email like ${pattern})`;
      await tx`
        delete from app.user_role where user_id in
          (select id from app.app_user where email like ${pattern})`;
      await tx`delete from app.app_user where email like ${pattern}`;
      await tx`
        update app.app_user
        set invite_right_granted_at = null, invite_right_granted_by = null
        where email = ${HEAD}`;
    }),
  );
}

test.beforeEach(cleanUp);
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await cleanUp();
});

async function signedPage(browser: Browser, user: E2EUser, info: TestInfo) {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } =
    info.project.use;
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile(user),
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  return context.newPage();
}

async function openHeadCard(page: Page) {
  const listing = await page.request.get(
    `/api/v1/users?q=${encodeURIComponent(HEAD_NAME)}`,
  );
  const head = ((await listing.json()) as UserPage).items.find(
    (item) => item.fullName === HEAD_NAME,
  )!;
  await openHydrated(
    page,
    `/settings/users?q=${encodeURIComponent(HEAD_NAME)}&user=${head.id}`,
  );
  const card = page.getByRole('dialog').filter({
    has: page.getByRole('button', { name: drawerT.close, exact: true }),
  });
  await expect(card).toBeVisible();
  return card;
}

const inviteSwitch = (page: Page) =>
  page.getByRole('switch', { name: rightT.label });

const visibleRow = (page: Page, name: string) =>
  page
    .locator('[data-invite-user]')
    .filter({ hasText: name })
    .filter({ visible: true });

test('the Admin grants the right, the head invites into the own vertical, switching off revokes and closes the page [D210, ROLE-05]', async ({
  page,
  browser,
}, testInfo) => {
  await openHeadCard(page);
  await expect(inviteSwitch(page)).not.toBeChecked();
  await inviteSwitch(page).click();
  await expect(inviteSwitch(page)).toBeChecked();
  await expect(inviteSwitch(page)).toBeEnabled();

  const head = await signedPage(browser, HEAD, testInfo);
  const run = randomUUID().slice(0, 8);
  const name = `Запрошена Людина ${run}`;
  expect((await head.goto('/invitations'))?.status()).toBe(200);
  await expect(
    head.getByRole('heading', { level: 1, name: t.title }),
  ).toBeVisible();
  if (viewportOf(testInfo) === 'desktop')
    await expect(
      head.getByRole('link', { name: messages.nav.invitations, exact: true }),
    ).toBeVisible();

  await head.getByRole('button', { name: t.invite, exact: true }).click();
  const dialog = head.getByRole('dialog', { name: t.dialogTitle });
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await dialog.getByLabel(formT.nameLabel).fill(name);
  await dialog
    .getByLabel(formT.emailLabel)
    .fill(`${INVITEE_PREFIX}${run}@fixture.test`);
  await dialog.getByRole('button', { name: formT.submit }).click();
  await expect(dialog).toHaveCount(0);
  await expect(visibleRow(head, name)).toContainText(t.status.INVITED);
  await checkAccessibility(head, testInfo);

  await inviteSwitch(page).click();
  const confirm = page.getByRole('alertdialog', {
    name: rightT.offTitle.replace('{name}', HEAD_NAME),
  });
  await expect(confirm).toContainText(
    rightT.revokeCount.replace('{count}', '1'),
  );
  await confirm.getByRole('button', { name: rightT.offSubmit }).click();
  await expect(confirm).toHaveCount(0);
  await expect(inviteSwitch(page)).not.toBeChecked();

  expect((await head.goto('/invitations'))?.status()).toBe(404);
  expect((await head.request.get('/api/v1/invites')).status()).toBe(404);
  await head.context().close();
});

test('a recruiter without the right has no menu item and gets 404 [D210, ROLE-05]', async ({
  browser,
}, testInfo) => {
  const page = await signedPage(browser, 'recruiter1.gambling@demo', testInfo);
  expect((await page.goto('/invitations'))?.status()).toBe(404);
  expect((await page.request.get('/api/v1/invites')).status()).toBe(404);
  await page.goto('/profile');
  await expect(
    page.getByRole('link', { name: messages.nav.invitations, exact: true }),
  ).toHaveCount(0);
  await page.context().close();
});

const ownInvites: OwnInvitePage = {
  nextCursor: null,
  items: (
    [
      ['1', 'Анна Савченко', 'INVITED', false],
      ['2', 'Дмитро Кравець', 'INVITE_EXPIRED', false],
      ['3', 'Софія Бойко', 'REVOKED', false],
      ['4', 'Марко Ткаченко', 'ACCEPTED', false],
      ['5', 'Ірина Гнатюк', 'INVITED', true],
    ] as const
  ).map(([n, fullName, status, managedByAdmin]) => ({
    userId: `00000000-0000-4000-8000-00000000000${n}`,
    fullName,
    email: `person${n}@demo`,
    status,
    roles: [
      {
        role: 'RECRUITER',
        vertical: {
          id: '00000000-0000-4000-8000-0000000000a1',
          name: 'Гемблінг',
        },
      },
    ],
    sentAt: '2026-10-30T08:00:00.000Z',
    expiresAt: '2026-11-02T08:00:00.000Z',
    actions: {
      resend:
        !managedByAdmin &&
        (status === 'INVITED' || status === 'INVITE_EXPIRED'),
      revoke:
        !managedByAdmin &&
        (status === 'INVITED' || status === 'INVITE_EXPIRED'),
      reinvite: status === 'REVOKED',
    },
    managedByAdmin,
  })),
};

const problem = (status: number, code: string, details = {}) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ code, details }),
});

const refusals = [
  [
    '335-head-recruiter-invitations-taken',
    problem(409, 'INVITE_EMAIL_UNAVAILABLE'),
    t.errors.duplicate,
  ],
  [
    '336-head-recruiter-invitations-own',
    problem(409, 'INVITE_OWN', { userId: ownInvites.items[0]!.userId }),
    t.errors.own,
  ],
  [
    '337-head-recruiter-invitations-limit',
    problem(429, 'RATE_LIMITED'),
    t.errors.limit,
  ],
] as const;

test('captures the card switch, the confirmation, the list and the dialog states [D210, SHOT-01..03]', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const viewport = viewportOf(testInfo);
  const capture = (target: Page, name: string, theme: string) =>
    captureScreen(
      target,
      testInfo,
      `${name}-${viewport}-${theme}.png`,
      'phase-3',
    );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installFixedClock(page, [], { wallClock: true });
  await openHeadCard(page);
  await inviteSwitch(page).click();
  await expect(inviteSwitch(page)).toBeChecked();
  await page.route(
    (url) => /^\/api\/v1\/users\/[0-9a-f-]{36}$/.test(url.pathname),
    async (route) => {
      const response = await route.fetch();
      const detail = JSON.parse(
        freezeWallClockValues(await response.text()),
      ) as UserDetail;
      if (detail.inviteRight) detail.inviteRight.pendingCount = 2;
      await route.fulfill({ response, json: detail });
    },
  );

  await forEachTheme(page, async (theme) => {
    await openHeadCard(page);
    await inviteSwitch(page).scrollIntoViewIfNeeded();
    await checkAccessibility(page, testInfo);
    await capture(page, '330-admin-user-invite-right', theme);
    await inviteSwitch(page).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText(
      rightT.revokeCount.replace('{count}', '2'),
    );
    await checkAccessibility(page, testInfo);
    await capture(page, '331-admin-user-invite-right-off', theme);
  });

  const head = await signedPage(browser, HEAD, testInfo);
  await head.emulateMedia({ reducedMotion: 'reduce' });
  await installFixedClock(head);
  let list: OwnInvitePage = ownInvites;
  let refusal = problem(429, 'RATE_LIMITED');
  await head.route(
    (url) => url.pathname === '/api/v1/invites',
    (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: list })
        : route.fulfill(refusal),
  );
  const openDialog = async () => {
    await head.getByRole('button', { name: t.invite, exact: true }).click();
    const dialog = head.getByRole('dialog', { name: t.dialogTitle });
    await expect(dialog).toBeVisible();
    return dialog;
  };
  await forEachTheme(head, async (theme) => {
    list = ownInvites;
    await openHydrated(head, '/invitations');
    await expect(visibleRow(head, 'Анна Савченко')).toBeVisible();
    await checkAccessibility(head, testInfo);
    await capture(head, '332-head-recruiter-invitations-list', theme);
    await openDialog();
    await checkAccessibility(head, testInfo);
    await capture(head, '333-head-recruiter-invitations-dialog', theme);

    for (const [name, response, text] of refusals) {
      refusal = response;
      await openHydrated(head, '/invitations');
      await expect(visibleRow(head, 'Анна Савченко')).toBeVisible();
      const dialog = await openDialog();
      await dialog.getByLabel(formT.nameLabel).fill('Анна Савченко');
      await dialog.getByLabel(formT.emailLabel).fill('person1@demo.test');
      await dialog.getByRole('button', { name: formT.submit }).click();
      await expect(dialog.getByText(text)).toBeVisible();
      if (name.endsWith('own'))
        await expect(
          dialog.getByRole('button', { name: formT.errors.showInList }),
        ).toBeVisible();
      await checkAccessibility(head, testInfo);
      await capture(head, name, theme);
    }

    list = { items: [], nextCursor: null };
    await openHydrated(head, '/invitations');
    await expect(head.getByText(t.emptyTitle)).toBeVisible();
    await checkAccessibility(head, testInfo);
    await capture(head, '334-head-recruiter-invitations-empty', theme);
  });
  await head.unrouteAll({ behavior: 'ignoreErrors' });
  await head.context().close();
});
