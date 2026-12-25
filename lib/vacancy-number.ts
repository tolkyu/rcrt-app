export const formatBoardVacancyNumber = (digits: string): string =>
  `V-${digits.padStart(4, '0')}`;
