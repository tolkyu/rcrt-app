import type { getMessages } from 'next-intl/server';

type Messages = Awaited<ReturnType<typeof getMessages>>;

const CLIENT_NAMESPACES = [
  'common',
  'shell',
  'nav',
  'theme',
  'states',
  'dashboard',
  'profile',
  'settings',
  'vacancies',
  'form',
] as const;

export function appClientMessages(messages: Messages) {
  const events = messages.candidates?.history?.events;
  const probation = messages.applications?.probation;
  const interview = messages.applications?.pipeline?.interview;
  return {
    ...Object.fromEntries(
      CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
    ),
    bonus: messages.bonus,
    positions: { errors: messages.positions?.errors },
    candidates: {
      stages: messages.candidates?.stages,
      card: {
        formerEmployee: messages.candidates?.card?.formerEmployee,
      },
      history: {
        probation: messages.candidates?.history?.probation,
        events: {
          probationStarted: events?.probationStarted,
          probationPassed: events?.probationPassed,
          probationPassedEarly: events?.probationPassedEarly,
          probationOverride: events?.probationOverride,
          probationFailed: events?.probationFailed,
          probationCorrected: events?.probationCorrected,
          probationReopened: events?.probationReopened,
          firstDayNoShow: events?.firstDayNoShow,
        },
      },
    },
    applications: {
      owner: messages.applications?.owner,
      routing: messages.applications?.routing,
      probation: {
        daysLeft: probation?.daysLeft,
        lastDay: probation?.lastDay,
        overdue: probation?.overdue,
      },
      pipeline: {
        interview: {
          noShowCandidate: interview?.noShowCandidate,
          noShowTl: interview?.noShowTl,
        },
      },
    },
  };
}
