import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const candidatesClientMessages = ({
  candidates,
  common,
  errors,
  states,
}: Messages) => ({ candidates, common, errors, states });
