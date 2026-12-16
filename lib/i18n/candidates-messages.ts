import type messages from '@/messages/uk.json';
import { vacancyPickerClientMessages } from './vacancy-picker-messages';

type Messages = typeof messages;

export const candidatesClientMessages = (all: Messages) => {
  const { candidates, common, errors, form, states } = all;
  return {
    candidates,
    common,
    errors,
    form,
    states,
    ...vacancyPickerClientMessages(all),
  };
};
