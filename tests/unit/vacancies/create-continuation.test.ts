// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCreateVacancy } from '@/components/vacancies/use-create-vacancy';
import type { ConditionsReadiness } from '@/components/vacancies/use-conditions-readiness';
import { recordVacancyDenial } from '@/lib/denial-log';
import { emptyVacancyForm, type VacancyFormValues } from '@/lib/vacancy-form';
import type { FormContentHandle } from '@/lib/vacancy-content-form';
import messages from '@/messages/uk.json';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/toast', () => ({
  toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('create form attempt continuation [D117]', () => {
  it.each([
    'conditions',
    'owner',
    'session',
    'editor-retry',
    'editor-unmount',
    'missing-editor',
  ] as const)(
    'does not retry a reused key after losing %s during the first POST',
    async (lost) => {
      const client = new QueryClient();
      const conditions: ConditionsReadiness = {
        current: { ready: true, generation: 0 },
      };
      let editorGeneration = 0;
      const content: { current: FormContentHandle | null } = {
        current: {
          collect: () => ({}),
          captureReadiness: () => {
            const generation = editorGeneration;
            return () => generation === editorGeneration;
          },
        },
      };
      let answer: (response: Response) => void = () => {
        throw new Error('No request pending');
      };
      const first = new Promise<Response>((resolve) => {
        answer = resolve;
      });
      const fetcher = vi.fn().mockReturnValue(first);
      vi.stubGlobal('fetch', fetcher);
      const mount = () =>
        renderHook(
          () => {
            const form = useForm<VacancyFormValues>({
              defaultValues: {
                ...emptyVacancyForm('8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70'),
                title: 'Тестова чернетка',
              },
            });
            return useCreateVacancy({
              form,
              modeRef: { current: 'DRAFT' },
              guard: { current: null },
              content,
              conditions,
            });
          },
          {
            wrapper: ({ children }: { children: ReactNode }) =>
              createElement(
                QueryClientProvider,
                { client },
                createElement(NextIntlClientProvider, {
                  locale: 'uk',
                  messages,
                  children,
                }),
              ),
          },
        );
      const view = mount();
      if (lost === 'missing-editor') content.current = null;
      await act(async () => view.result.current.submit('DRAFT'));
      if (lost === 'missing-editor') {
        expect(fetcher).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();
        expect(view.result.current.pending).toBe(false);
        client.clear();
        return;
      }
      await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
      if (lost === 'conditions')
        conditions.current = { ready: false, generation: 1 };
      if (lost === 'session') recordVacancyDenial(client);
      if (lost === 'editor-retry') editorGeneration += 2;
      if (lost === 'editor-unmount') content.current = null;
      if (lost === 'owner') {
        view.unmount();
        mount();
      }
      await act(async () => {
        answer(
          Response.json({ code: 'IDEMPOTENCY_KEY_REUSED' }, { status: 409 }),
        );
      });
      if (lost !== 'owner')
        await waitFor(() => expect(view.result.current.pending).toBe(false));
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(router.replace).not.toHaveBeenCalled();
      if (lost === 'conditions') {
        conditions.current = { ready: true, generation: 2 };
        await act(async () => Promise.resolve());
        expect(fetcher).toHaveBeenCalledTimes(1);
      }
      client.clear();
    },
  );
});
