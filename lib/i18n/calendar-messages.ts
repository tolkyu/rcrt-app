import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const calendarClientMessages = (all: Messages) => {
  const { calendar, common, states, vacancies } = all;
  return {
    calendar,
    common,
    states,
    vacancies: { workFormat: vacancies.workFormat },
  };
};
