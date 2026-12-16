import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const candidateFormClientMessages = ({
  applications,
  candidates,
  common,
  errors,
  states,
  form,
  richText,
  vacancies: { urgent, urgentClosed, fromBot },
}: Messages) => ({
  applications,
  candidates,
  common,
  errors,
  states,
  form,
  richText,
  vacancies: { urgent, urgentClosed, fromBot },
});
