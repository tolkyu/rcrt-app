import { writeAudit } from '../../audit';
import type { WriteContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import type { OfferRefusal } from '../../domain/offer/gate';
import { appendEvent } from '../../events';
import {
  ConflictError,
  InvalidTransitionError,
  ValidationError,
} from '../../http/errors';
import { headHrOfVertical } from '../../repositories/event-addressees';
import { addressees, type Addressed } from './addressees';

export interface OfferApplication {
  readonly id: string;
  readonly verticalId: string;
  readonly vacancyId: string;
  readonly candidateId: string;
  readonly ownerId: string;
  readonly teamLeadId?: string | null;
}

export type OfferRecord = {
  readonly offerId: string;
  readonly versionNo: number;
} & (
  | {
      readonly type: 'drafted' | 'updated';
      readonly salaryOutsideRange: boolean;
      readonly fields: readonly string[];
    }
  | {
      readonly type: 'letter_prepared' | 'sent' | 'accepted' | 'declined';
    }
  | { readonly type: 'expired' }
  | {
      readonly type: 'superseded';
      readonly wasSent: boolean;
      readonly commented: boolean;
    }
);

export function assertOfferApplied(applied: boolean): void {
  if (!applied) throw new ConflictError('STALE_STATE');
}

export function offerRefusalError(
  code: OfferRefusal,
  path: string,
): ConflictError | InvalidTransitionError | ValidationError {
  switch (code) {
    case 'INVALID_TRANSITION':
      return new InvalidTransitionError(code);
    case 'required':
    case 'date_in_past':
    case 'before_letter_date':
    case 'nothing_changed':
      return new ValidationError([{ path, code }]);
    default:
      return new ConflictError(code);
  }
}

const AUDITED_FIELDS = {
  letter_prepared: [
    'letter_file_id',
    'letter_date',
    'valid_through',
    'signer_id',
  ],
  sent: ['status', 'sent_by', 'sent_at'],
  accepted: [
    'status',
    'accepted_at',
    'answered_on',
    'confirmed_start_date',
    'outcome_recorded_by',
  ],
  declined: [
    'status',
    'declined_at',
    'answered_on',
    'decline_reason_code',
    'decline_comment',
    'outcome_recorded_by',
  ],
  expired: ['status', 'expired_at'],
  superseded: ['status', 'superseded_at', 'superseded_cause'],
} as const;

function recipientsOf(
  tx: DbExecutor,
  actorId: string | null,
  application: OfferApplication,
  record: OfferRecord,
): Promise<Addressed> | Addressed {
  const { verticalId, ownerId, teamLeadId = null } = application;
  const headHr = () => headHrOfVertical(tx, verticalId, actorId ?? ownerId);
  const to = (input: Omit<Parameters<typeof addressees>[1], 'actorId'>) =>
    addressees(tx, { ...input, actorId });
  switch (record.type) {
    case 'drafted':
      return to({ verticalId, userIds: [], among: headHr() });
    case 'expired':
      return to({ verticalId, userIds: [ownerId], among: headHr() });
    case 'superseded':
      return to({
        verticalId,
        userIds: record.wasSent ? [ownerId, teamLeadId] : [],
      });
    case 'sent':
      return to({ verticalId, userIds: [ownerId, teamLeadId] });
    case 'accepted':
    case 'declined':
      return to({
        verticalId,
        userIds: [ownerId, teamLeadId],
        among: headHr(),
      });
    case 'updated':
    case 'letter_prepared':
      return {};
  }
}

export async function recordOfferWrite(
  tx: DbExecutor,
  ctx: WriteContext,
  application: OfferApplication,
  record: OfferRecord,
): Promise<void> {
  const { type, offerId, versionNo } = record;
  const actorId = ctx.auth?.userId ?? null;
  const author = type === 'expired' ? { ...ctx, auth: null } : ctx;
  const action = `offer.${type}` as const;
  await appendEvent(tx, author, {
    type: action,
    subjectType: 'offer',
    subjectId: offerId,
    verticalId: application.verticalId,
    vacancyId: application.vacancyId,
    candidateId: application.candidateId,
    applicationId: application.id,
    payload: {
      offerId,
      versionNo,
      ...('salaryOutsideRange' in record
        ? { salaryOutsideRange: record.salaryOutsideRange }
        : {}),
      ...(await recipientsOf(tx, actorId, application, record)),
    },
  });
  await writeAudit(tx, author, {
    action,
    entityType: 'offer',
    entityId: offerId,
    candidateId: application.candidateId,
    details: {
      versionNo,
      fields: [
        ...('fields' in record ? record.fields : AUDITED_FIELDS[record.type]),
        ...(record.type === 'superseded' && record.commented
          ? ['superseded_comment']
          : []),
      ],
    },
  });
}
