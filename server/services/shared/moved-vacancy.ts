import { formatVacancyNumber } from '../../../lib/schemas/vacancy';

const numberOf = (value: string | null) =>
  value === null ? null : formatVacancyNumber(BigInt(value));

export const movedVacancyData = (row: {
  readonly movedFrom: string | null;
  readonly movedTo: string | null;
}) => ({ from: numberOf(row.movedFrom), to: numberOf(row.movedTo) });
