import { after } from 'next/server';
import { getDb } from '../db';
import { systemClock } from '../domain/clock';
import { describeError, logger } from '../observability/logger';
import { dispatchDueDeliveries } from '../services/notification/dispatch';

const DRAIN_LIMIT = 5;

const report = (requestId: string, error: unknown) =>
  logger.warn(
    { requestId, err: describeError(error) },
    'candidate email first attempt not started',
  );

export function sendAfterResponse(
  dueIds: readonly string[],
  requestId: string,
): void {
  if (dueIds.length === 0) return;
  try {
    after(async () => {
      try {
        await dispatchDueDeliveries(
          { db: getDb(), clock: systemClock, requestId },
          { first: dueIds, limit: DRAIN_LIMIT },
        );
      } catch (error) {
        report(requestId, error);
      }
    });
  } catch (error) {
    report(requestId, error);
  }
}
