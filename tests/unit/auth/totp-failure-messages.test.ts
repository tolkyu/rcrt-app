// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TotpCodeForm } from '@/components/auth/totp-code-form';
import { ApiError, apiRequest } from '@/lib/api-client';
import messages from '@/messages/uk.json';

vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.mocked(apiRequest).mockReset();
});

async function submit(error: ApiError) {
  vi.mocked(apiRequest).mockRejectedValue(error);
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(TotpCodeForm, {
        factorId: '1692ead0-7054-4a51-8809-4e9a126e4800',
        next: null,
      }),
    }),
  );
  await userEvent.type(
    screen.getByLabelText(messages.auth.mfa.codeLabel),
    '480215',
  );
  await userEvent.click(
    screen.getByRole('button', { name: messages.auth.mfa.submit }),
  );
  await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(1));
}

describe('TOTP step names the real failure [D63]', () => {
  it.each([
    [400, 'MFA_CODE_INVALID', messages.auth.mfa.invalidCode],
    [429, 'RATE_LIMITED', messages.auth.mfa.locked],
    [429, 'AUTH_RATE_LIMITED', messages.auth.rateLimited],
    [503, 'AUTH_UNAVAILABLE', messages.auth.genericError],
    [404, 'NOT_FOUND', messages.auth.mfa.noFactor],
    [500, 'INTERNAL', messages.auth.genericError],
  ])('%i %s', async (status, code, text) => {
    await submit(new ApiError(status, code));
    expect(await screen.findByText(text)).toBeDefined();
  });

  it('leaves the form for a lost session instead of blaming the code', async () => {
    await submit(new ApiError(401, 'SESSION_EXPIRED'));
    expect(screen.queryByText(messages.auth.mfa.invalidCode)).toBeNull();
    expect(screen.queryByText(messages.auth.genericError)).toBeNull();
  });
});
