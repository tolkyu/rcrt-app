import type { OfferFacts } from '../../domain/offer/model';
import {
  offerPlan,
  type OfferCommand,
  type OfferRefusalField,
} from '../../domain/offer/plan';
import type { OfferWrite } from '../../domain/offer/writes';
import { InvalidTransitionError } from '../../http/errors';
import { lockOfferVersions } from '../../repositories/offer';
import { readOfferTerms } from '../../repositories/offer-expiry';
import type {
  ApplicationRecordChange,
  ApplicationRecordStep,
} from './application-record-write';
import {
  offerRefusalError,
  recordOfferWrite,
  type OfferRecord,
} from './offer-record';

const REFUSED_PATHS: Record<OfferRefusalField, string> = {
  terms: 'body.terms',
  startDate: 'body.terms.startDate',
  letterDate: 'body.letterDate',
  confirmedStartDate: 'body.confirmedStartDate',
  comment: 'body.comment',
};

export async function lockLatestOffer(
  step: ApplicationRecordStep,
): Promise<OfferFacts | null> {
  const [row] = await lockOfferVersions(step.tx, step.locked.id);
  if (!row) return null;
  const terms = await readOfferTerms(step.tx, row.id);
  if (!terms) throw new InvalidTransitionError('INVALID_TRANSITION');
  const { id, versionNo, status, letterDate, validThrough, validUntil } = row;
  return {
    id,
    versionNo,
    status,
    terms,
    term:
      letterDate && validThrough && validUntil
        ? { letterDate, validThrough, validUntil }
        : null,
    sentAt: row.sentAt,
  };
}

export function plannedWrites(
  step: ApplicationRecordStep,
  latest: OfferFacts | null,
  command: OfferCommand,
): readonly OfferWrite[] {
  const planned = offerPlan(
    latest ? [latest] : [],
    command,
    {
      stage: step.locked.stage,
      vacancyStatus: step.vacancy.status,
      vacancyDeleted: step.vacancy.deleted,
      verticalHasHeadHr: false,
    },
    step.at.clock,
  );
  if (planned.ok) return planned.writes;
  throw offerRefusalError(
    planned.code,
    REFUSED_PATHS[planned.field ?? 'terms'],
  );
}

export async function lockedOfferWrite<T extends OfferWrite['type']>(
  step: ApplicationRecordStep,
  command: OfferCommand,
  type: T,
) {
  const latest = await lockLatestOffer(step);
  const [write] = plannedWrites(step, latest, command);
  if (!latest || write?.type !== type)
    throw new Error(`UNEXPECTED_OFFER_WRITE ${write?.type}`);
  return {
    write: write as Extract<OfferWrite, { type: T }>,
    versionNo: latest.versionNo,
  };
}

export function offerChange(
  step: ApplicationRecordStep,
  records: readonly OfferRecord[],
): ApplicationRecordChange {
  return {
    to: step.locked.stage,
    columns: {},
    changeKind: 'offer_changed',
    record: async () => {
      for (const record of records)
        await recordOfferWrite(step.tx, step.at, step.locked, record);
    },
  };
}
