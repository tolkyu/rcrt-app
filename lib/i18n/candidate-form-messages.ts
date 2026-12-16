import type messages from '@/messages/uk.json';
import { vacancyPickerClientMessages } from './vacancy-picker-messages';

type Messages = typeof messages;

export const candidateFormClientMessages = (all: Messages) => {
  const { candidates, common, errors, states, form, richText } = all;
  return {
    candidates,
    common,
    errors,
    states,
    form,
    richText,
    ...vacancyPickerClientMessages(all),
  };
};
