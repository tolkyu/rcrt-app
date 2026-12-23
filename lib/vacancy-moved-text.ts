export interface MovedVacancyNumbers {
  readonly from: string | null;
  readonly to: string | null;
}

export function vacancyMovedMessage(data: MovedVacancyNumbers | undefined) {
  const from = data?.from ?? '';
  const to = data?.to ?? '';
  const key =
    from && to
      ? 'history.events.vacancyMoved'
      : from
        ? 'history.events.vacancyMovedFrom'
        : to
          ? 'history.events.vacancyMovedTo'
          : 'history.events.vacancyMovedBare';
  return { key, values: { from, to } } as const;
}
