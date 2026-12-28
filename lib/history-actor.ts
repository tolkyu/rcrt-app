import type { createTranslator } from 'next-intl';
import type messages from '../messages/uk.json';
import type { CandidateHistoryEvent } from './schemas/candidate-card';

type Translate = ReturnType<
  typeof createTranslator<typeof messages, 'candidates'>
>;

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
