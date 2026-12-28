'use client';

import { useTranslations } from 'next-intl';
import { AUDIT_UNKNOWN_ACTOR_ACTION } from '@/lib/audit-constants';
import type { AuditActor, AuditEntry } from '@/lib/schemas/audit';
import type messages from '@/messages/uk.json';

type AuditMessages = typeof messages.settings.audit;
type ActionCode = {
  [
    Group in keyof AuditMessages['actions']
  ]: `${Group}.${keyof AuditMessages['actions'][Group] & string}`;
}[keyof AuditMessages['actions']];

const shortId = (id: string) => `#${id.slice(0, 8)}`;

export function useAuditLabels() {
  const t = useTranslations('settings.audit');
  const action = (code: string, fileKind?: AuditEntry['fileKind']) => {
    if (code === 'candidate.file_uploaded' && fileKind === 'CV')
      return t('fileUploadedCv');
    const key = `actions.${code}` as `actions.${ActionCode}`;
    return t.has(key) ? t(key) : t('actionUnknown', { code });
  };
  const actorName = ({ fullName, isActive }: Omit<AuditActor, 'id'>) =>
    isActive ? fullName : `${fullName} ${t('deactivatedSuffix')}`;
  const actor = (
    entry: Pick<AuditEntry, 'actor' | 'actorKind' | 'action' | 'entity'>,
  ) => {
    if (entry.actor) return actorName(entry.actor);
    return entry.action === AUDIT_UNKNOWN_ACTOR_ACTION && !entry.entity
      ? t('actorUnknown')
      : t('system');
  };
  const entityType = (type: string) => {
    return type === 'user' ||
      type === 'vertical' ||
      type === 'position' ||
      type === 'polygraph_location' ||
      type === 'vacancy' ||
      type === 'candidate' ||
      type === 'application' ||
      type === 'offer' ||
      type === 'offer_template'
      ? t(`entityTypes.${type}`)
      : type;
  };
  const entity = (value: AuditEntry['entity']) =>
    value
      ? t('entityLabel', {
          type: entityType(value.type),
          label: value.label ?? shortId(value.id),
        })
      : null;
  return {
    action,
    actor,
    actorName,
    entity,
    entityType,
    shortId,
  };
}
