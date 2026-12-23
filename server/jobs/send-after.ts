import { after } from 'next/server';
import { getDb } from '../db';
import { systemClock } from '../domain/clock';
import { dispatchDueDeliveries } from '../services/notification/dispatch';

const DRAIN_LIMIT = 5;

export function sendAfterResponse(
  dueIds: readonly string[],
  requestId: string,
): void {
  if (dueIds.length === 0) return;
  after(async () => {
    await dispatchDueDeliveries(
      { db: getDb(), clock: systemClock, requestId },
      { first: dueIds, limit: DRAIN_LIMIT },
    );
  });
}
