import type { createTranslator } from 'next-intl';
import type messages from '../messages/uk.json';
import type { ProbationHistoryType } from './candidate-history';
import { DATE_ONLY } from './format';
import type { ProbationFacts } from './schemas/probation-history';

export type CandidatesTranslate = ReturnType<
  typeof createTranslator<typeof messages, 'candidates'>
>;

const day = new Intl.DateTimeFormat('uk-UA', {
  ...DATE_ONLY,
  timeZone: 'Europe/Kyiv',
});
const format = (value: string) => day.format(new Date(value));

export function probationSentence(
  type: ProbationHistoryType,
  data: ProbationFacts | undefined,
  t: CandidatesTranslate,
): string {
  switch (type) {
    case 'probation.started':
      return t('history.events.probationStarted');
    case 'probation.passed':
      if (data?.override) return t('history.events.probationOverride');
      return t(
        data?.early
          ? 'history.events.probationPassedEarly'
          : 'history.events.probationPassed',
      );
    case 'probation.failed':
      return t('history.events.probationFailed');
    case 'probation.corrected':
      return t('history.events.probationCorrected');
    case 'probation.reopened':
      return t('history.events.probationReopened');
    default: {
      const unreachable: never = type;
      throw new Error(`Unhandled probation event ${String(unreachable)}`);
    }
  }
}

export function probationDates(
  data: ProbationFacts | undefined,
  t: CandidatesTranslate,
): string[] {
  const line = (
    key: 'start' | 'end',
    value: string | undefined,
    previous: string | undefined,
  ) =>
    value
      ? [
          t(`history.probation.${key}`, {
            date: previous
              ? t('history.probation.change', {
                  old: format(previous),
                  new: format(value),
                })
              : format(value),
          }),
        ]
      : [];
  return [
    ...line('start', data?.startDate, data?.previousStartDate),
    ...line('end', data?.endDate, data?.previousEndDate),
  ];
}
