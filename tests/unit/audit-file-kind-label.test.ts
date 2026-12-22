import type * as NextIntl from 'next-intl';
import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { useAuditLabels } from '@/components/settings/audit-labels';
import messages from '@/messages/uk.json';

vi.mock('next-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof NextIntl>()),
  useTranslations: (namespace: 'settings.audit') =>
    createTranslator({ locale: 'uk', messages, namespace }),
}));

describe('upload label by file kind [D195, UI-06]', () => {
  const { action } = useAuditLabels();

  it.each([
    ['candidate.file_uploaded', 'CV', 'Завантажено резюме'],
    ['candidate.file_uploaded', 'ATTACHMENT', 'Завантажено файл'],
    ['candidate.file_uploaded', null, 'Завантажено файл'],
    ['candidate.file_uploaded', undefined, 'Завантажено файл'],
    ['candidate.file_removed', 'CV', 'Вилучено файл'],
    ['candidate.file_removed', 'ATTACHMENT', 'Вилучено файл'],
    ['candidate.file_removed', null, 'Вилучено файл'],
  ] as const)('%s with kind %s reads «%s»', (code, kind, text) => {
    expect(action(code, kind)).toBe(text);
  });
});
