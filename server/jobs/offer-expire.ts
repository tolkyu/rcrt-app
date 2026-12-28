import { getDb, type DbExecutor } from '../db';
import { systemClock, type Clock } from '../domain/clock';
import { listDueOffers } from '../repositories/offer';
import { expireDueOffer } from '../services/offer-expire';
import { drainDue, jobContext } from './drain-due';
import { cronSlotKey, runJob, type JobResult } from './run-job';

export const OFFER_EXPIRE_JOB = 'offer-expire';
const BATCH = 500;

type DueOfferCursor = Exclude<Parameters<typeof listDueOffers>[2], null>;

export function runOfferExpire(
  db: DbExecutor,
  clock: Clock,
  batchSize: number = BATCH,
): Promise<JobResult> {
  return runJob(db, clock, OFFER_EXPIRE_JOB, cronSlotKey(clock.now()), () => {
    const system = jobContext(db, clock);
    return drainDue(clock, batchSize, {
      jobName: OFFER_EXPIRE_JOB,
      doneStat: 'expired',
      list: (after: DueOfferCursor | null) =>
        listDueOffers(db, clock.now(), after, batchSize),
      cursorOf: ({ validUntil, id }) =>
        validUntil ? { validUntil, id } : null,
      process: (due) => expireDueOffer(system, due),
      logFields: ({ id, applicationId }) => ({ offerId: id, applicationId }),
      failureMessage: 'offer expiry failed',
    });
  });
}

export const runOfferExpireNow = () => runOfferExpire(getDb(), systemClock);
