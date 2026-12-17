import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../../lib/fixed-clock';
import type { VacancyDetail } from '../../../lib/schemas/vacancy';
import { DEMO_VERTICALS } from '../../../server/db/seed';
import { checkAccessibility } from '../../support/accessibility';
import messages from '../../../messages/uk.json' with { type: 'json' };
import { openHydrated } from '../../support/hydration';
import { chooseOption } from '../../support/select';
import {
  captureScreen,
  installFixedClock,
  settleRendering,
  viewportOf,
} from '../screens';
import { ta } from './vacancy-draft-actions';
import { activePositionId, write } from './vacancy-edit';
import { OWN_DRAFT_PREFIX, field, t, vertical } from './vacancy-create';

export const TITLE = 'Медіабаєр — Facebook, міжнародна команда';
export const AUTHORS = [
  { user: 'admin@demo', role: 'admin' },
  { user: 'head.recruiter.gambling@demo', role: 'head-recruiter' },
  { user: 'recruiter1.gambling@demo', role: 'recruiter' },
] as const;

export const PHONE_320 = { width: 320, height: 568 };
export const ZOOM_200 = { width: 720, height: 450 };

export async function ageCaches(page: {
  readonly clock: Pick<Page['clock'], 'setSystemTime' | 'fastForward'>;
  evaluate: (expression: () => number) => Promise<number>;
}) {
  const browserTime = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(Math.max(browserTime, Date.now()));
  await page.clock.fastForward(61_000);
}

export async function holdNavigation(page: Page, path: RegExp) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => path.test(url.pathname),
    async (route) => {
      const headers = await route.request().allHeaders();
      if (headers['rsc'] && !headers['next-router-prefetch']) await gate;
      await route.fallback();
    },
  );
  return release;
}

export async function freezeGalleryClock(
  page: Page,
  options?: Parameters<typeof installFixedClock>[2],
) {
  await installFixedClock(page, [], options);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

export async function openCreateForm(page: Page) {
  await openHydrated(page, '/vacancies/new');
  await expect(field(page, t.titleField.label)).toBeVisible();
  if (await vertical(page).isEnabled())
    await chooseOption(page, vertical(page), 'Гемблінг');
}

export const previewActionsReady = (page: Page) =>
  expect(
    page
      .getByRole('complementary', { name: messages.vacancies.previewLabel })
      .getByRole('link', { name: ta.edit, exact: true }),
  ).toBeVisible();

export async function expectFitsViewport(page: Page, state: string) {
  const fits = await page.evaluate(() => {
    const width = window.innerWidth;
    const footer = Array.from(
      document.querySelectorAll('[data-slot="form-page-footer"] > *'),
    );
    return {
      page: document.documentElement.scrollWidth <= width,
      footer: footer.every((item) => {
        const box = item.getBoundingClientRect();
        return box.left >= 0 && box.right <= width;
      }),
    };
  });
  expect(fits, state).toEqual({ page: true, footer: true });
}

export const openMenu = (button: Locator, item: Locator) =>
  expect(async () => {
    if (!(await item.isVisible())) await button.click();
    await expect(item).toBeVisible({ timeout: 1_500 });
  }).toPass();

export interface Capture {
  deviceViewport?: boolean;
  keepFocus?: boolean;
  scan?: boolean;
  png?: false | { mobile?: boolean; dark?: boolean };
}

const wanted = (png: Capture['png'], info: TestInfo, theme: string) =>
  png === undefined ||
  (png !== false &&
    (theme === 'light' || png.dark === true) &&
    (viewportOf(info) === 'desktop' || png.mobile === true));

export async function scanState(page: Page, info: TestInfo) {
  if (!(await page.getByRole('menu').count()))
    return checkAccessibility(page, info);
  await settleRendering(page);
  await expect(page.getByRole('menu').first()).toBeVisible();
  const result = await new AxeBuilder({ page })
    .include('[role="menu"]')
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(result.violations).toEqual([]);
}

export async function shoot(
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  theme: string,
  { scan = true, png, ...capture }: Capture = {},
  prefix: '40' | '41' = '41',
) {
  if (scan) await scanState(page, info);
  if (!wanted(png, info, theme)) return;
  await captureScreen(
    page,
    info,
    `${prefix}-${role}-vacancy-form-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
    capture,
  );
}

export async function createGalleryDraft(
  api: APIRequestContext,
  label: string,
  { withPosition = true } = {},
) {
  const response = await api.post('/api/v1/vacancies', {
    headers: write(),
    data: {
      mode: 'DRAFT',
      verticalId: DEMO_VERTICALS.gambling,
      ...(withPosition ? { positionId: await activePositionId(api) } : {}),
      title: `${OWN_DRAFT_PREFIX} ${label}`,
      priority: 'URGENT',
      headcount: 3,
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as VacancyDetail;
}

export async function removeGalleryDrafts(
  api: APIRequestContext | undefined,
  drafts: readonly (VacancyDetail | undefined)[],
) {
  for (const draft of drafts) {
    if (!api || !draft) continue;
    const response = await api.delete(`/api/v1/vacancies/${draft.id}`, {
      headers: write(),
      data: {},
    });
    expect([200, 404], await response.text()).toContain(response.status());
  }
  await api?.dispose();
}

const kyivDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const kyiv = (iso: string) => kyivDate.format(new Date(iso));

export const fixedDraft = (
  draft: VacancyDetail,
  overrides: Partial<VacancyDetail> = {},
): VacancyDetail => ({
  ...draft,
  title: TITLE,
  number: 'V-0501',
  createdAt: FIXED_CLOCK_ISO,
  updatedAt: FIXED_CLOCK_ISO,
  ...overrides,
});

export async function prepare(
  page: Page,
  draft: VacancyDetail,
  overrides: Partial<VacancyDetail> = {},
) {
  await page.clock.install({ time: new Date(FIXED_CLOCK_ISO) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fixed = fixedDraft(draft, overrides);
  await page.route(
    (url) => url.pathname.startsWith('/vacancies'),
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text())
        .replaceAll(draft.title, fixed.title)
        .replaceAll(draft.number, fixed.number)
        .replaceAll(draft.createdAt, fixed.createdAt)
        .replaceAll(draft.updatedAt, fixed.updatedAt)
        .replaceAll(kyiv(draft.updatedAt), kyiv(fixed.updatedAt))
        .replace(/(isInvalidated\\?":)false/g, '$1true');
      await route.fulfill({ response, body });
    },
  );
  await page.route(
    (url) => url.pathname === '/api/v1/vacancies',
    (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({
            json: { items: [fixed], nextCursor: null, prevCursor: null },
          })
        : route.fallback(),
  );
  await page.route('**/api/v1/vacancies/drafts/count', (route) =>
    route.fulfill({ json: { count: 1 } }),
  );
  await page.route(`**/api/v1/vacancies/${draft.id}`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: fixed })
      : route.fallback(),
  );
  return fixed;
}
