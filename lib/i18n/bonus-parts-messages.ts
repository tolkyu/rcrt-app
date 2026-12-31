import type messages from '@/messages/uk.json';
export const bonusPartsMessages = ({
  bonusParts,
  common,
  states,
  settings,
  form,
}: typeof messages) => ({
  bonusParts,
  common,
  states,
  form,
  settings: { common: settings.common },
});
