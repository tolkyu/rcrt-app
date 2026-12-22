import type { createTranslator } from 'next-intl';
import type messages from '../messages/uk.json';
import type { CandidateHistoryEvent } from './schemas/candidate-card';

type Messages = typeof messages;
type Translate = ReturnType<typeof createTranslator<Messages, 'candidates'>>;
const HISTORY_FIELDS = [
  'fullName',
  'email',
  'phone',
  'telegram',
  'linkedinUrl',
  'portfolioUrls',
  'location',
  'currentCompany',
  'currentTitle',
  'expectedSalary',
  'tags',
  'sourceChannel',
  'summary',
] as const;

export function describeHistoryEvent(
  event: CandidateHistoryEvent | undefined,
  t: Translate,
): string {
  if (!event) return t('history.events.unknown');
  switch (event.type) {
    case 'application.created':
      return event.data
        ? t(`history.events.applicationCreated${event.data.sourceType}`)
        : t('history.events.applicationCreated');
    case 'application.stage_changed':
      return event.data
        ? t('history.events.stageChanged', {
            from: t(`stages.${event.data.from}`),
            to: t(`stages.${event.data.to}`),
          })
        : t('history.events.stageChangedBare');
    case 'candidate.updated': {
      if (!event.data?.fields.length) return t('history.events.updatedBare');
      const fields = event.data.fields.map((code) => {
        const known = HISTORY_FIELDS.find((field) => field === code);
        return known
          ? t(`history.fields.${known}`)
          : t('history.fields.unknown');
      });
      return t('history.events.updated', {
        fields: [...new Set(fields)].join(', '),
      });
    }
    case 'candidate.flag_set':
      return t(
        event.data ? 'history.events.flagSet' : 'history.events.flagSetBare',
      );
    case 'candidate.flag_cleared':
      return t(
        event.data
          ? 'history.events.flagCleared'
          : 'history.events.flagClearedBare',
      );
    case 'candidate.file_uploaded':
      return t(
        event.data?.kind === 'CV'
          ? 'history.events.cvUploaded'
          : 'history.events.fileUploaded',
      );
    case 'candidate.file_removed': {
      const kind =
        event.data?.kind === 'ATTACHMENT' ? 'OTHER' : event.data?.kind;
      return kind === 'CV' || kind === 'OTHER'
        ? t('history.events.fileRemovedKind', {
            kind: t(`history.fileKinds.${kind}`),
          })
        : t('history.events.fileRemoved');
    }
    case 'candidate.created':
      return t('history.events.created');
    case 'candidate.merged':
      return t('history.events.merged');
    case 'candidate.vertical_transferred':
      return t('history.events.verticalTransferred');
    case 'candidate.deleted':
      return t('history.events.deleted');
    case 'candidate.photo_set':
      return t('history.events.photoSet');
    case 'candidate.photo_removed':
      return t('history.events.photoRemoved');
    case 'application.owner_reassigned':
      return t('history.events.ownerReassigned');
    default: {
      const unreachable: never = event;
      return unknownHistoryEvent(unreachable, t);
    }
  }
}

function unknownHistoryEvent(_event: never, t: Translate): string {
  return t('history.events.unknown');
}

export function historyActorText(
  actor: CandidateHistoryEvent['actor'] | undefined,
  t: Translate,
): string {
  if (actor === null) return t('history.system');
  if (!actor) return t('history.actorUnavailable');
  return actor.isActive
    ? t('history.actorName', { name: actor.fullName })
    : t('history.actorWithStatus', {
        name: actor.fullName,
        status: t('list.inactive'),
      });
}
