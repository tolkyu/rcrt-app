export const isStillAhead = (scheduledAt: string) =>
  Date.parse(scheduledAt) > Date.now();

export const isPermittedSession = (
  permitted: string | undefined,
  scheduledAt: string | null | undefined,
): scheduledAt is string => Boolean(scheduledAt) && permitted === scheduledAt;
