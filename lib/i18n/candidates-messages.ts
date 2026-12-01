import type messages from '@/messages/uk.json';

type Messages = typeof messages;

/** The route's nested provider replaces the shell's messages, so every namespace the list reads is named here. */
export const candidatesClientMessages = ({
  candidates,
  common,
  states,
}: Messages) => ({ candidates, common, states });
