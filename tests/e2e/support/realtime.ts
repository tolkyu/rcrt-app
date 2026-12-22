import type { Page } from '@playwright/test';
import type { RealtimeSession } from '../../../lib/schemas/realtime';

export const REALTIME_SESSION_PATH = '/api/v1/auth/realtime';

export const withoutLiveUpdates = (page: Page) =>
  page.route(`**${REALTIME_SESSION_PATH}`, (route) =>
    route.fulfill({
      json: {
        url: 'http://127.0.0.1:1',
        publishableKey: 'unused',
        accessToken: 'unused',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        topics: [],
      } satisfies RealtimeSession,
    }),
  );
