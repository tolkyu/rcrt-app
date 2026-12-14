import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const candidateFormClientMessages = ({
  candidates,
  common,
  errors,
  states,
  form,
  richText,
}: Messages) => ({ candidates, common, errors, states, form, richText });
