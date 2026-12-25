import { ApiError } from './api-client';
import { ROUTING_WARNINGS, type RoutingWarning } from './routing-warnings';

export interface PendingWarnings {
  readonly codes: readonly RoutingWarning[];
  readonly rejectedOn?: string | undefined;
}

const isWarning = (code: string): code is RoutingWarning =>
  (ROUTING_WARNINGS as readonly string[]).includes(code);

export function warningsOfError(error: unknown): PendingWarnings | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  if (!isWarning(error.code)) return null;
  const listed = (error.details.pending ?? error.code)
    .split(',')
    .filter(isWarning);
  return { codes: listed, rejectedOn: error.details.rejectedOn };
}

export const mergeWarnings = (
  known: PendingWarnings | null,
  next: PendingWarnings,
): PendingWarnings => ({
  codes: [...new Set([...(known?.codes ?? []), ...next.codes])],
  rejectedOn: next.rejectedOn ?? known?.rejectedOn,
});
