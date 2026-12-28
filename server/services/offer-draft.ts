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
import { can } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import type { OfferFacts, OfferTerms } from '../domain/offer/model';
import type { OfferCommand } from '../domain/offer/plan';
import { OFFER_PERMISSIONS, versionAction } from '../domain/offer/rules';
import { salaryOutsideRange } from '../domain/offer/salary';
import type { OfferWrite } from '../domain/offer/writes';
import {
  ForbiddenError,
  InvalidTransitionError,
  ValidationError,
} from '../http/errors';
import { findUnprintableCharacters } from '../integrations/pdf/font-coverage';
import {
  expireOffer,
  insertOfferVersion,
  supersedeOffers,
  updateOfferDraft,
  type OfferTermsValues,
} from '../repositories/offer';
import { findOfferVacancyDefaults } from '../repositories/offer-vacancy';
import { applicationRefOf } from './application-transition';
import { assertOfferApplied, type OfferRecord } from './shared/offer-record';
import {
  lockLatestOffer,
  offerChange,
  plannedWrites,
} from './shared/offer-write';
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
  | Extract<OfferRecord, { type: 'expired' | 'superseded' }>;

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
      assertOfferApplied(
        await updateOfferDraft(tx, latest!.id, valuesOf(write.terms), now),
      );
      return {
        type: 'updated',
        offerId: latest!.id,
        versionNo: latest!.versionNo,
        terms: write.terms,
        fields: changedFields(latest!.terms, write.terms),
      };
    }
    case 'expired': {
      assertOfferApplied(await expireOffer(tx, latest!.id, now));
      return {
        type: 'expired',
        offerId: latest!.id,
        versionNo: latest!.versionNo,
      };
    }
    case 'superseded': {
      const { offerId, cause, comment } = write;
      assertOfferApplied(
        (await supersedeOffers(
          tx,
          [offerId],
          { cause, by: step.authors.auth.userId, comment },
          now,
        )) === 1,
      );
      return {
        type: 'superseded',
        offerId,
        versionNo: latest!.versionNo,
        wasSent: latest!.sentAt !== null,
        commented: comment !== null,
      };
    }
    default:
      throw new Error(`UNEXPECTED_OFFER_DRAFT_WRITE ${write.type}`);
  }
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
  return offerChange(
    step,
    applied.map((write) =>
      'terms' in write
        ? {
            type: write.type,
            offerId: write.offerId,
            versionNo: write.versionNo,
            salaryOutsideRange: salaryOutsideRange(write.terms, range),
            fields: write.fields,
          }
        : write,
    ),
  );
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
      const latest = await lockLatestOffer(step);
      const action = versionAction(latest ? [latest] : [], step.now);
      if (
        action &&
        !can(
          step.authors.auth,
          OFFER_PERMISSIONS[action],
          applicationRefOf(step.locked),
        )
      )
        throw new ForbiddenError();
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
        {
          type: 'createVersion',
          ...(terms ? { terms } : {}),
          ...(body.comment ? { comment: body.comment } : {}),
        },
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
      const latest = await lockLatestOffer(step);
      if (!latest) throw new InvalidTransitionError('INVALID_TRANSITION');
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
