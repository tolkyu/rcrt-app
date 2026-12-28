import type { OfferFieldCode } from '../../lib/offer-errors';
import {
  OFFER_ADDITIONAL_TERMS_MAX_LINES,
  OFFER_PROBATION_DAYS_MAX,
  OFFER_PROBATION_DAYS_MIN,
} from '../../lib/offer-options';
import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  CreateOfferVersionInput,
  OfferTermsInput,
  UpdateOfferDraftInput,
} from '../../lib/schemas/offer';
import { writeAudit } from '../audit';
import { can } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import type { OfferFacts, OfferTerms } from '../domain/offer/model';
import {
  offerPlan,
  type OfferCommand,
  type OfferPlan,
} from '../domain/offer/plan';
import { OFFER_PERMISSIONS, versionAction } from '../domain/offer/rules';
import { salaryOutsideRange } from '../domain/offer/salary';
import type { OfferWrite } from '../domain/offer/writes';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  ValidationError,
} from '../http/errors';
import { findUnprintableCharacters } from '../integrations/pdf/font-coverage';
import { headHrOfVertical } from '../repositories/event-addressees';
import {
  expireOffer,
  insertOfferVersion,
  lockOfferVersions,
  updateOfferDraft,
  type LockedOfferVersion,
  type OfferTermsValues,
} from '../repositories/offer';
import { readOfferTerms } from '../repositories/offer-expiry';
import { findOfferVacancyDefaults } from '../repositories/offer-vacancy';
import { applicationRefOf } from './application-transition';
import { addressees } from './shared/addressees';
import {
  writeApplicationRecord,
  type ApplicationRecordStep,
} from './shared/application-record-write';

type AppliedWrite =
  | {
      readonly type: 'drafted' | 'updated';
      readonly offerId: string;
      readonly versionNo: number;
      readonly terms: OfferTerms;
      readonly fields: readonly string[];
    }
  | {
      readonly type: 'expired';
      readonly offerId: string;
      readonly versionNo: number;
    };

const TERM_FIELDS: Record<keyof OfferTerms, string> = {
  amountMinor: 'salary_amount',
  currency: 'salary_currency',
  grossNet: 'gross_net',
  period: 'pay_period',
  startDate: 'start_date',
  probationDays: 'probation_days',
  additionalTerms: 'additional_terms',
};
const TERM_KEYS = Object.keys(TERM_FIELDS) as (keyof OfferTerms)[];

const changedFields = (before: OfferTerms | null, after: OfferTerms) =>
  TERM_KEYS.filter((key) =>
    before ? before[key] !== after[key] : after[key] !== null,
  ).map((key) => TERM_FIELDS[key]);

const refusedTerm = (field: keyof OfferTerms, code: OfferFieldCode) =>
  new ValidationError([{ path: `body.terms.${field}`, code }]);

async function checkedTerms(
  step: ApplicationRecordStep,
  input: OfferTermsInput,
  probationBaseline: number,
): Promise<OfferTerms> {
  const { probationDays } = input;
  if (
    probationDays !== probationBaseline &&
    !can(
      step.authors.auth,
      'probation.length.set',
      applicationRefOf(step.locked),
    )
  )
    throw new ForbiddenError();
  if (
    probationDays < OFFER_PROBATION_DAYS_MIN ||
    probationDays > OFFER_PROBATION_DAYS_MAX
  )
    throw refusedTerm('probationDays', 'probation_range');
  const amountMinor = BigInt(input.amountMinor);
  if (amountMinor <= 0n) throw refusedTerm('amountMinor', 'positive');
  const additionalTerms = input.additionalTerms || null;
  if (additionalTerms) {
    if (additionalTerms.split('\n').length > OFFER_ADDITIONAL_TERMS_MAX_LINES)
      throw refusedTerm('additionalTerms', 'too_many_lines');
    if ((await findUnprintableCharacters([additionalTerms])).length)
      throw refusedTerm('additionalTerms', 'unsupported_char');
  }
  return { ...input, amountMinor, additionalTerms };
}

const valuesOf = (terms: OfferTerms): OfferTermsValues => ({
  salaryAmountMinor: terms.amountMinor,
  salaryCurrency: terms.currency,
  grossNet: terms.grossNet,
  payPeriod: terms.period,
  startDate: terms.startDate,
  probationDays: terms.probationDays,
  additionalTerms: terms.additionalTerms,
});

async function latestFacts(
  step: ApplicationRecordStep,
  row: LockedOfferVersion,
): Promise<OfferFacts> {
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

function plannedWrites(
  step: ApplicationRecordStep,
  latest: OfferFacts | null,
  command: OfferCommand,
): readonly OfferWrite[] {
  const planned: OfferPlan = offerPlan(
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
  const { code, field } = planned;
  switch (code) {
    case 'INVALID_TRANSITION':
      throw new InvalidTransitionError(code);
    case 'required':
    case 'date_in_past':
    case 'before_letter_date':
    case 'nothing_changed':
      throw new ValidationError([
        {
          path:
            field && field !== 'terms' ? `body.terms.${field}` : 'body.terms',
          code,
        },
      ]);
    default:
      throw new ConflictError(code);
  }
}

async function applyWrite(
  step: ApplicationRecordStep,
  latest: OfferFacts | null,
  write: OfferWrite,
): Promise<AppliedWrite> {
  const { tx, locked, now } = step;
  switch (write.type) {
    case 'drafted': {
      const inserted = await insertOfferVersion(
        tx,
        {
          applicationId: locked.id,
          createdBy: step.authors.auth.userId,
          now,
        },
        valuesOf(write.terms),
      );
      return {
        type: 'drafted',
        offerId: inserted.id,
        versionNo: inserted.versionNo,
        terms: write.terms,
        fields: changedFields(null, write.terms),
      };
    }
    case 'updated': {
      if (!(await updateOfferDraft(tx, latest!.id, valuesOf(write.terms), now)))
        throw new ConflictError('STALE_STATE');
      return {
        type: 'updated',
        offerId: latest!.id,
        versionNo: latest!.versionNo,
        terms: write.terms,
        fields: changedFields(latest!.terms, write.terms),
      };
    }
    case 'expired': {
      if (!(await expireOffer(tx, latest!.id, now)))
        throw new ConflictError('STALE_STATE');
      return {
        type: 'expired',
        offerId: latest!.id,
        versionNo: latest!.versionNo,
      };
    }
    default:
      throw new Error(`UNEXPECTED_OFFER_DRAFT_WRITE ${write.type}`);
  }
}

async function recordWrite(
  step: ApplicationRecordStep,
  range: Parameters<typeof salaryOutsideRange>[1],
  applied: AppliedWrite,
) {
  const { tx, at, locked, subjectRefs } = step;
  const { offerId, versionNo } = applied;
  const actorId = step.authors.auth.userId;
  const author = applied.type === 'expired' ? { ...at, auth: null } : at;
  const type = `offer.${applied.type}` as const;
  const envelope = {
    subjectType: 'offer' as const,
    subjectId: offerId,
    ...subjectRefs,
  };
  const headHr = () => headHrOfVertical(tx, locked.verticalId, actorId);
  switch (applied.type) {
    case 'drafted':
      await appendEvent(tx, author, {
        type: 'offer.drafted',
        ...envelope,
        payload: {
          offerId,
          versionNo,
          salaryOutsideRange: salaryOutsideRange(applied.terms, range),
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId,
            userIds: [],
            among: headHr(),
          })),
        },
      });
      break;
    case 'updated':
      await appendEvent(tx, author, {
        type: 'offer.updated',
        ...envelope,
        payload: {
          offerId,
          versionNo,
          salaryOutsideRange: salaryOutsideRange(applied.terms, range),
        },
      });
      break;
    case 'expired':
      await appendEvent(tx, author, {
        type: 'offer.expired',
        ...envelope,
        payload: {
          offerId,
          versionNo,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId,
            userIds: [locked.ownerId],
            among: headHr(),
          })),
        },
      });
      break;
    default: {
      const unreachable: never = applied;
      throw new Error(`Unhandled write ${JSON.stringify(unreachable)}`);
    }
  }
  await writeAudit(tx, author, {
    action: type,
    entityType: 'offer',
    entityId: offerId,
    candidateId: locked.candidateId,
    details: {
      versionNo,
      fields:
        applied.type === 'expired'
          ? ['status', 'expired_at']
          : [...applied.fields],
    },
  });
}

async function changeOf(
  step: ApplicationRecordStep,
  latest: OfferFacts | null,
  command: OfferCommand,
  range: Parameters<typeof salaryOutsideRange>[1],
) {
  const applied: AppliedWrite[] = [];
  for (const write of plannedWrites(step, latest, command))
    applied.push(await applyWrite(step, latest, write));
  return {
    to: step.locked.stage,
    columns: {},
    changeKind: 'offer_changed' as const,
    record: async () => {
      for (const write of applied) await recordWrite(step, range, write);
    },
  };
}

export const createOfferVersion = (
  ctx: RequestContext,
  applicationId: string,
  body: CreateOfferVersionInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'offer.create_version',
    permissions: ['offer.draft'],
    body,
    write: async (step) => {
      const [row] = await lockOfferVersions(step.tx, step.locked.id);
      const latest = row ? await latestFacts(step, row) : null;
      const action = versionAction(latest ? [latest] : [], step.now);
      if (action === 'REPLACE_SENT' || action === 'REPLACE_ACCEPTED') {
        if (
          !can(
            step.authors.auth,
            OFFER_PERMISSIONS[action],
            applicationRefOf(step.locked),
          )
        )
          throw new ForbiddenError();
        throw new InvalidTransitionError('INVALID_TRANSITION');
      }
      const vacancy = await findOfferVacancyDefaults(
        step.tx,
        step.locked.vacancyId,
      );
      const terms =
        body.terms &&
        (await checkedTerms(
          step,
          body.terms,
          latest?.terms.probationDays ?? vacancy.probationDays,
        ));
      return changeOf(
        step,
        latest,
        { type: 'createVersion', ...(terms ? { terms } : {}) },
        vacancy,
      );
    },
  });

export const editOfferDraft = (
  ctx: RequestContext,
  applicationId: string,
  body: UpdateOfferDraftInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'offer.edit_draft',
    permissions: ['offer.draft'],
    body,
    write: async (step) => {
      const [row] = await lockOfferVersions(step.tx, step.locked.id);
      if (!row) throw new InvalidTransitionError('INVALID_TRANSITION');
      const latest = await latestFacts(step, row);
      const vacancy = await findOfferVacancyDefaults(
        step.tx,
        step.locked.vacancyId,
      );
      const terms = await checkedTerms(
        step,
        body.terms,
        latest.terms.probationDays,
      );
      return changeOf(
        step,
        latest,
        { type: 'edit', offerId: body.offerId, terms },
        vacancy,
      );
    },
  });
