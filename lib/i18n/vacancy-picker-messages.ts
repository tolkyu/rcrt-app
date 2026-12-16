import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const vacancyPickerClientMessages = ({
  applications,
  vacancies: { urgent, urgentClosed, fromBot },
}: Messages) => ({
  applications,
  vacancies: { urgent, urgentClosed, fromBot },
});
