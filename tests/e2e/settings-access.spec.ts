import { expect, test } from '@playwright/test';
import { SETTINGS_SECTIONS } from '../../lib/nav';
import { sessionFile } from '../support/e2e-session';

const ROLES = [
  { user: 'admin@demo', allowed: () => true },
  {
    user: 'head.recruiter.gambling@demo',
    allowed: (id: string) => id === 'bonuses',
  },
] as const;

for (const { user, allowed } of ROLES)
  test.describe(user, () => {
    test.use({ storageState: sessionFile(user) });

    test(`${user} gets 200 or a real 404 on every settings page [VIS-02, D302]`, async ({
      page,
    }) => {
      for (const section of SETTINGS_SECTIONS) {
        const response = await page.goto(section.href);
        expect(response?.status(), section.href).toBe(
          allowed(section.id) ? 200 : 404,
        );
      }
    });
  });
