import { randomUUID } from 'node:crypto';
import { getDb, type DbExecutor } from '../db';
import { systemClock, type Clock } from '../domain/clock';
import { logger } from '../observability/logger';
import { findOverdueDelivery } from '../repositories/notification-delivery';
import {
  dispatchDueDeliveries,
  type DispatchDependencies,
} from '../services/notification/dispatch';
import {
  cronSlotKey,
  runJob,
  type JobOutcome,
  type JobResult,
} from './run-job';

export const NOTIFICATIONS_DISPATCH_JOB = 'notifications-dispatch';
const TIME_BUDGET_MS = 45_000;
const OVERDUE_MS = 30 * 60 * 1000;

type Transport = Pick<DispatchDependencies, 'env' | 'send'>;

async function dispatch(
  db: DbExecutor,
  clock: Clock,
  transport: Transport,
): Promise<JobOutcome> {
  const startedAt = clock.now();
  const until = new Date(startedAt.getTime() + TIME_BUDGET_MS);
  const overdue = await findOverdueDelivery(
    db,
    new Date(startedAt.getTime() - OVERDUE_MS),
  );
  if (overdue)
    logger.warn(
      { jobName: NOTIFICATIONS_DISPATCH_JOB, deliveryId: overdue },
      'candidate email overdue',
    );
  let errors = 0;
  const sent = await dispatchDueDeliveries(
    { db, clock, requestId: randomUUID(), ...transport },
    { until, onError: () => (errors += 1) },
  );
  const stats = { ...sent, errors };
  if (errors > 0) return { complete: false, stats, errorCode: 'ROW_FAILURES' };
  return clock.now() >= until
    ? { complete: false, stats, errorCode: 'TIME_BUDGET' }
    : { complete: true, stats };
}

export function runNotificationsDispatch(
  db: DbExecutor,
  clock: Clock,
  transport: Transport = {},
): Promise<JobResult> {
  return runJob(
    db,
    clock,
    NOTIFICATIONS_DISPATCH_JOB,
    cronSlotKey(clock.now()),
    () => dispatch(db, clock, transport),
  );
}

export const runNotificationsDispatchNow = () =>
  runNotificationsDispatch(getDb(), systemClock);
