import { randomUUID } from 'node:crypto';
import {
  expect,
  request as apiRequests,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import messages from '../../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../../support/accessibility';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
  type E2EUser,
} from '../../support/e2e-session';
import { captureScreen, viewportOf } from '../screens';

export const f = messages.candidates.form;

export const domain = () => `e2e-${viewportOf(test.info())}.example`;
export const address = (local: string) => `${local}@${domain()}`;

export const field = (page: Page, label: string) =>
  page.getByRole('textbox', { name: new RegExp(`^${label}`) });

export const shot = (
  page: Page,
  testInfo: TestInfo,
  name: string,
  theme = 'light',
) =>
  captureScreen(
    page,
    testInfo,
    `${name}-${viewportOf(testInfo)}-${theme}.png`,
    'phase-2',
  );

export const shotBothThemes = async (
  page: Page,
  testInfo: TestInfo,
  name: string,
) => {
  await shot(page, testInfo, name);
  await page.emulateMedia({ colorScheme: 'dark' });
  await checkAccessibility(page, testInfo);
  await shot(page, testInfo, name, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
};

export const expectTouchTarget = async (
  testInfo: TestInfo,
  target: Locator,
) => {
  if (viewportOf(testInfo) !== 'mobile') return;
  expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
};

export async function withApi<T>(
  user: E2EUser,
  run: (api: APIRequestContext) => Promise<T>,
) {
  const api = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile(user),
  });
  try {
    return await run(api);
  } finally {
    await api.dispose();
  }
}

export const createByApi = (body: {
  fullName: string;
  email: string;
  phone?: string;
  location?: string;
  currentTitle?: string;
  currentCompany?: string;
}) =>
  withApi('recruiter1.gambling@demo', async (api) => {
    const me = await api.get('/api/v1/me');
    const { grants } = (await me.json()) as {
      grants: { permission: string; verticalIds: string[] }[];
    };
    const verticalId = grants.find(
      (grant) => grant.permission === 'candidate.create',
    )!.verticalIds[0];
    const response = await api.post('/api/v1/candidates', {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: { verticalId, ...body },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  });
