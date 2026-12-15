import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const candidatesClientMessages = ({
  candidates,
  common,
  errors,
  form,
  states,
}: Messages) => ({ candidates, common, errors, form, states });
