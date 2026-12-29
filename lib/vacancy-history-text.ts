import { formatBonusDollars } from './bonus-amount';
import {
  probationDates,
  probationSentence,
  type CandidatesTranslate,
} from './probation-history-text';
import { salaryRange } from './salary-range';
import type { createTranslator } from 'next-intl';
import type messages from '../messages/uk.json';
import type { VacancyHistoryChange } from './schemas/vacancy-history';
import type { VacancyHistoryEvent } from './schemas/vacancy-history-page';
import { vacancyMovedMessage } from './vacancy-moved-text';

type Messages = typeof messages;
type Translate = ReturnType<typeof createTranslator<Messages, 'vacancies'>>;
type StageTranslate = ReturnType<
  typeof createTranslator<Messages, 'candidates.stages'>
>;
type Status = Messages['vacancies']['status'];

export interface VacancyHistoryText {
  sentence: string;
  details: string[];
}

export interface VacancyHistoryTranslators {
  t: Translate;
  stages: StageTranslate;
  candidates: CandidatesTranslate;
  money: (minor: string, currency: string) => string;
}

type UpdatedData = NonNullable<
  Extract<VacancyHistoryEvent, { type: 'vacancy.updated' }>['data']
>;
type SalaryChange = Extract<VacancyHistoryChange, { field: 'salary' }>;
type SalaryValue = SalaryChange['old' | 'new'];

const only = (sentence: string): VacancyHistoryText => ({
  sentence,
  details: [],
});

function fieldLabel(field: string, t: Translate): string {
  const labels: Record<string, () => string> = {
    title: () => t('history.fields.title'),
    positionId: () => t('history.fields.positionId'),
    teamLeadId: () => t('history.fields.teamLeadId'),
    headcount: () => t('history.fields.headcount'),
    seniority: () => t('history.fields.seniority'),
    workFormat: () => t('history.fields.workFormat'),
    employmentType: () => t('history.fields.employmentType'),
    location: () => t('history.fields.location'),
    salary: () => t('history.fields.salary'),
    priority: () => t('history.fields.priority'),
    probationDays: () => t('history.fields.probationDays'),
    descriptionDoc: () => t('history.fields.descriptionDoc'),
    requirementsDoc: () => t('history.fields.requirementsDoc'),
  };
  return (labels[field] ?? (() => t('history.fields.unknown')))();
}

function salaryValue(
  value: SalaryValue,
  { t, money }: VacancyHistoryTranslators,
): string {
  const { minMinor, maxMinor, currency } = value;
  if (!currency) return t('history.notSet');
  return (
    salaryRange<string | number>(
      { min: minMinor, max: maxMinor },
      {
        format: (minor) => money(String(minor), currency),
        range: (values) => t('salaryRange', values),
        from: (values) => t('salaryFrom', values),
        to: (values) => t('salaryTo', values),
      },
    ) ?? t('history.notSet')
  );
}

function changeValues(
  change: VacancyHistoryChange,
  positions: UpdatedData['positions'],
  translators: VacancyHistoryTranslators,
): [string, string] {
  const { t } = translators;
  const plain = (value: string | number | null) =>
    value === null ? t('history.notSet') : String(value);
  switch (change.field) {
    case 'salary':
      return [
        salaryValue(change.old, translators),
        salaryValue(change.new, translators),
      ];
    case 'positionId': {
      const name = (id: string | null) =>
        id === null
          ? t('history.notSet')
          : (positions?.[id] ?? t('history.positionUnavailable'));
      return [name(change.old), name(change.new)];
    }
    case 'workFormat': {
      const name = (value: typeof change.new) =>
        value === null ? t('history.notSet') : t(`workFormat.${value}`);
      return [name(change.old), name(change.new)];
    }
    case 'probationDays':
      return [
        t('probationDays', { count: change.old }),
        t('probationDays', { count: change.new }),
      ];
    case 'title':
    case 'headcount':
    case 'seniority':
    case 'employmentType':
    case 'location':
      return [plain(change.old), plain(change.new)];
    default: {
      const unreachable: never = change;
      throw new Error(`Unhandled change ${String(unreachable)}`);
    }
  }
}

function updated(
  data: UpdatedData | undefined,
  translators: VacancyHistoryTranslators,
): VacancyHistoryText {
  const { t } = translators;
  if (!data?.fields.length) return only(t('history.events.updatedBare'));
  const fields = [
    ...new Set(data.fields.map((field) => fieldLabel(field, t))),
  ].join(', ');
  return {
    sentence: t('history.events.updated', { fields }),
    details: (data.changes ?? []).map((change) => {
      const [before, after] = changeValues(change, data.positions, translators);
      return t('history.change', {
        field: fieldLabel(change.field, t),
        old: before,
        new: after,
      });
    }),
  };
}

function bonusChanged(
  data: NonNullable<
    Extract<VacancyHistoryEvent, { type: 'vacancy.bonus_changed' }>['data']
  >,
  { t }: VacancyHistoryTranslators,
): VacancyHistoryText {
  const value = ({ override, amountMinor }: typeof data.to) => {
    if (!override) return t('history.bonus.asPosition');
    if (amountMinor === null) return t('history.bonus.none');
    return t('history.bonus.amount', {
      amount: formatBonusDollars(amountMinor),
    });
  };
  return {
    sentence: t('history.events.bonusChanged'),
    details: [
      t('history.change', {
        field: t('history.fields.bonus'),
        old: value(data.from),
        new: value(data.to),
      }),
      ...(data.reason ? [t('history.reason', { reason: data.reason })] : []),
    ],
  };
}

function bonusRequested(
  data: NonNullable<
    Extract<VacancyHistoryEvent, { type: 'bonus.change_requested' }>['data']
  >,
  { t }: VacancyHistoryTranslators,
): VacancyHistoryText {
  const proposed =
    data.mode === 'INHERIT'
      ? t('history.bonus.asPosition')
      : data.amountMinor === null
        ? t('history.bonus.none')
        : t('history.bonus.amount', {
            amount: formatBonusDollars(data.amountMinor),
          });
  return {
    sentence: t('history.events.bonusRequested'),
    details: [
      proposed,
      ...(data.reason ? [t('history.reason', { reason: data.reason })] : []),
    ],
  };
}

function statusSentence(
  from: keyof Status,
  to: keyof Status,
  t: Translate,
): string {
  if (to === 'CANCELLED') return t('history.events.cancelled');
  if (to === 'FILLED') return t('history.events.filled');
  if (to === 'ON_HOLD' && from === 'OPEN') return t('history.events.paused');
  if (to === 'OPEN') {
    if (from === 'DRAFT') return t('history.events.published');
    if (from === 'ON_HOLD') return t('history.events.resumed');
    return t('history.events.reopened');
  }
  return t('history.events.statusChanged', {
    from: t(`status.${from}`),
    to: t(`status.${to}`),
  });
}

export function describeVacancyHistoryEvent(
  event: VacancyHistoryEvent,
  translators: VacancyHistoryTranslators,
): VacancyHistoryText {
  const { t, stages, candidates } = translators;
  switch (event.type) {
    case 'vacancy.created':
      return only(t('history.events.created'));
    case 'vacancy.deleted':
      return only(t('history.events.deleted'));
    case 'vacancy.updated':
      return updated(event.data, translators);
    case 'vacancy.bonus_changed':
      return event.data
        ? bonusChanged(event.data, translators)
        : only(t('history.events.bonusChanged'));
    case 'bonus.change_requested':
      return event.data
        ? bonusRequested(event.data, translators)
        : only(t('history.events.bonusRequested'));
    case 'bonus.change_approved':
      return only(t('history.events.bonusApproved'));
    case 'bonus.change_declined':
      return {
        sentence: t('history.events.bonusDeclined'),
        details: event.data
          ? [t('history.reason', { reason: event.data.reason })]
          : [],
      };
    case 'bonus.change_withdrawn':
      return only(t('history.events.bonusWithdrawn'));
    case 'vacancy.status_changed':
      return event.data
        ? {
            sentence: statusSentence(event.data.from, event.data.to, t),
            details: event.data.reason
              ? [t('history.reason', { reason: event.data.reason })]
              : [],
          }
        : only(t('history.events.statusChangedBare'));
    case 'vacancy.urgency_changed':
      return only(
        event.data
          ? t('history.events.urgencyChanged', {
              from: t(`urgency.${event.data.from}`),
              to: t(`urgency.${event.data.to}`),
            })
          : t('history.events.urgencyChangedBare'),
      );
    case 'vacancy.priority_override_changed': {
      if (!event.data)
        return only(t('history.events.priorityOverrideChangedBare'));
      const value = (priority: number | null) =>
        priority === null
          ? t('priorityOverride.historyInherited')
          : t('priorityOverride.value', { priority });
      return only(
        t('history.events.priorityOverrideChanged', {
          from: value(event.data.from),
          to: value(event.data.to),
        }),
      );
    }
    case 'vacancy.team_lead_changed':
      return only(
        event.data
          ? t(
              event.data.removed
                ? 'history.events.teamLeadRemoved'
                : 'history.events.teamLeadChanged',
              {
                from: event.data.from ?? t('history.events.userUnavailable'),
                to: event.data.to ?? t('history.events.userUnavailable'),
              },
            )
          : t('history.events.teamLeadChangedBare'),
      );
    case 'vacancy.team_lead_assigned':
      return only(
        event.data?.user
          ? t('history.events.teamLeadAssigned', { name: event.data.user })
          : t('history.events.teamLeadAssignedBare'),
      );
    case 'vacancy.recruiter_unassigned':
      return only(
        event.data?.user
          ? t('history.events.recruiterUnassigned', { name: event.data.user })
          : t('history.events.recruiterUnassignedBare'),
      );
    case 'vacancy.recruiter_assigned': {
      if (!event.data?.user)
        return only(t('history.events.recruiterAssignedBare'));
      const key = (
        {
          SELF: 'history.events.recruiterClaimed',
          MANAGER: 'history.events.recruiterAssigned',
          CREATOR: 'history.events.recruiterAtCreation',
        } as const
      )[event.data.how];
      return only(t(key, { name: event.data.user }));
    }
    case 'application.created':
      return only(t('history.events.applicationCreated'));
    case 'application.stage_changed':
      if (event.data?.noShow)
        return only(candidates('history.events.firstDayNoShow'));
      return only(
        event.data
          ? t('history.events.stageChanged', {
              from: stages(event.data.from),
              to: stages(event.data.to),
            })
          : t('history.events.stageChangedBare'),
      );
    case 'application.force_moved':
      return only(
        event.data
          ? t('history.events.forceMoved', {
              from: stages(event.data.from),
              to: stages(event.data.to),
            })
          : t('history.events.forceMovedBare'),
      );
    case 'probation.started':
    case 'probation.passed':
    case 'probation.failed':
    case 'probation.corrected':
    case 'probation.reopened':
      return {
        sentence: probationSentence(event.type, event.data, candidates),
        details: probationDates(event.data, candidates),
      };
    case 'application.vacancy_changed': {
      const { key, values } = vacancyMovedMessage(event.data);
      return only(t(key, values));
    }
    case 'application.owner_reassigned':
      return only(t('history.events.ownerReassigned'));
    default: {
      const unreachable: never = event;
      throw new Error(`Unhandled history event ${String(unreachable)}`);
    }
  }
}
