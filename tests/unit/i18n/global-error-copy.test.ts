// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/uk.json';

const { appErrorTitle, appErrorDescription, appErrorReload } = messages.errors;

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('copy of the last-resort error screen [PERF-04, ADR-014]', () => {
  it('is inlined by the build from the catalog, so the client chunk never imports it', async () => {
    const { default: config } = await import('../../../next.config');
    expect(config.env).toMatchObject({
      APP_ERROR_TITLE: appErrorTitle,
      APP_ERROR_DESCRIPTION: appErrorDescription,
      APP_ERROR_RELOAD: appErrorReload,
    });
    expect(readFileSync('app/global-error.tsx', 'utf8')).not.toContain(
      'messages/',
    );
  });

  it('renders the three inlined strings', async () => {
    vi.stubEnv('APP_ERROR_TITLE', appErrorTitle);
    vi.stubEnv('APP_ERROR_DESCRIPTION', appErrorDescription);
    vi.stubEnv('APP_ERROR_RELOAD', appErrorReload);
    const { default: GlobalError } = await import('@/app/global-error');
    const view = render(createElement(GlobalError), {
      container: document.documentElement,
    });
    for (const text of [appErrorTitle, appErrorDescription, appErrorReload])
      expect(view.getByText(text)).toBeTruthy();
  });
});
