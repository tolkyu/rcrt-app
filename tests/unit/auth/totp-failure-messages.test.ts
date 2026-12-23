// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MfaSetupForm } from '@/components/auth/mfa-setup-form';
import { TotpCodeForm } from '@/components/auth/totp-code-form';
import { ApiError, apiRequest } from '@/lib/api-client';
import messages from '@/messages/uk.json';
import { CHALLENGE_REASONS } from '@/server/services/auth/auth-failure-error';

vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.mocked(apiRequest).mockReset();
  vi.unstubAllGlobals();
});

function stubLocation() {
  const replace = vi.fn();
  vi.stubGlobal('location', { replace });
  return replace;
}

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

describe('Auth failure texts [D201]', () => {
  it('uses the approved wording', () => {
    expect(messages.auth.mfa.unavailable).toBe(
      'Сервіс входу тимчасово недоступний. Спробуйте пізніше.',
    );
    expect(messages.settings.audit.reasons.AUTH_UNAVAILABLE).toBe(
      'Сервіс входу недоступний',
    );
  });

  it.each(Object.values(CHALLENGE_REASONS))(
    'labels the audit reason %s',
    (reason) => {
      expect(messages.settings.audit.reasons).toHaveProperty(reason);
    },
  );
});

describe('TOTP step names the real failure [D63]', () => {
  it.each([
    [400, 'MFA_CODE_INVALID', messages.auth.mfa.invalidCode],
    [429, 'RATE_LIMITED', messages.auth.mfa.locked],
    [429, 'AUTH_RATE_LIMITED', messages.auth.rateLimited],
    [503, 'AUTH_UNAVAILABLE', messages.auth.mfa.unavailable],
    [404, 'NOT_FOUND', messages.auth.mfa.noFactor],
    [500, 'INTERNAL', messages.auth.genericError],
  ])('%i %s', async (status, code, text) => {
    await submit(new ApiError(status, code));
    expect(await screen.findByText(text)).toBeDefined();
  });

  it('leaves the form for a lost session instead of blaming the code', async () => {
    const replace = stubLocation();
    await submit(new ApiError(401, 'SESSION_EXPIRED'));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/session-expired'),
    );
    expect(screen.queryByText(messages.auth.mfa.invalidCode)).toBeNull();
    expect(screen.queryByText(messages.auth.genericError)).toBeNull();
  });
});

describe('MFA setup failures [D63, D201]', () => {
  const setup = () =>
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(MfaSetupForm, {
          mode: 'required',
          next: null,
          canSkip: false,
        }),
      }),
    );

  it.each([
    [503, 'AUTH_UNAVAILABLE', messages.auth.mfa.unavailable],
    [500, 'INTERNAL', messages.auth.mfa.enrollFailed],
  ])('names a %i %s enrolment failure', async (status, code, text) => {
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(status, code));
    setup();
    expect(await screen.findByText(text)).toBeDefined();
  });

  it('goes to the expired-session page instead of offering a retry', async () => {
    const replace = stubLocation();
    vi.mocked(apiRequest).mockRejectedValue(
      new ApiError(401, 'SESSION_EXPIRED'),
    );
    setup();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/session-expired'),
    );
    expect(screen.queryByText(messages.auth.mfa.enrollFailed)).toBeNull();
  });
});
