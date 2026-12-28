import type * as NextIntl from 'next-intl';
import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { useAuditFieldLabel } from '@/components/settings/audit-field-label';
import { useAuditLabels } from '@/components/settings/audit-labels';
import { AUDIT_ACTION_GROUPS } from '@/lib/audit-constants';
import messages from '@/messages/uk.json';

vi.mock('next-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof NextIntl>()),
  useTranslations: (namespace: 'settings.audit') =>
    createTranslator({ locale: 'uk', messages, namespace }),
}));

describe('offer audit labels [AUD-01, UI-06, D276]', () => {
  const { action, entityType } = useAuditLabels();

  it('lists the offer group with a label for every action', () => {
    expect(messages.settings.audit.actionGroups.offer).toBe('Офер');
    expect(AUDIT_ACTION_GROUPS.offer.map((code) => action(code))).toEqual([
      'Створено чернетку оферу',
      'Чернетку оферу змінено',
      'Лист-офер сформовано',
      'Офер надіслано вручну',
      'Офер прийнято',
      'Офер відхилено',
      'Термін дії оферу минув',
      'Версію оферу замінено',
      'Відкрито файл оферу',
      'Переглянуто зарплату в офері',
      'Змінено шаблон листа-офера',
    ]);
  });

  it.each([
    ['offer', 'Офер'],
    ['offer_template', 'Шаблон листа-офера'],
  ])('names the entity %s', (type, name) => {
    expect(entityType(type)).toBe(name);
  });

  it('names the version number in the record details', () => {
    expect(useAuditFieldLabel()('versionNo')).toBe('Версія');
  });
});
