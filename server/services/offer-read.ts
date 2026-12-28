import { and } from 'drizzle-orm';
import { kyivDate } from '../../lib/kyiv-date';
import type { OfferVersionView, OfferView } from '../../lib/schemas/offer-read';
import { writeAudit } from '../audit';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  offerFileReadWhere,
  offerSalaryReadWhere,
} from '../authz/candidate-scope';
import type { PermissionCode } from '../authz/permissions';
import {
  STAGES,
  type ApplicationRef,
  type UserId,
  type VerticalId,
} from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { offerActions } from '../domain/offer/actions';
import {
  effectiveStatus,
  type OfferFacts,
  type OfferTerms,
} from '../domain/offer/model';
import { OFFER_PERMISSIONS, vacancyRefusal } from '../domain/offer/rules';
import { salaryOutsideRange } from '../domain/offer/salary';
import { ForbiddenError, NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  readOfferVersions,
  type OfferApplicationRead,
  type OfferVersionRead,
} from '../repositories/offer-read';
import { liveApplicationWhere } from '../repositories/polygraph';

const CLOSING_PERMISSIONS = [
  'application.reject.hr',
  'application.withdraw',
  'application.move_back.hr',
  'offer.send',
] as const satisfies readonly PermissionCode[];

const applicationRef = (
  applicationId: string,
  facts: OfferApplicationRead,
): ApplicationRef => ({
  type: 'application',
  id: applicationId,
  verticalId: facts.verticalId as VerticalId,
  stage: facts.stage,
  maxStageReached: STAGES[facts.maxStageReached - 1]!,
  ownerId: facts.ownerId as UserId,
  sourcerId: facts.sourcerId as UserId,
  teamLeadId: facts.teamLeadId as UserId | null,
  splitRecipientIds: [],
});

function termsOf(row: OfferVersionRead): OfferTerms | null {
  const { amountMinor, currency, grossNet, period, startDate, probationDays } =
    row;
  return amountMinor &&
    currency &&
    grossNet &&
    period &&
    startDate &&
    probationDays
    ? {
        amountMinor: BigInt(amountMinor),
        currency,
        grossNet,
        period,
        startDate,
        probationDays,
        additionalTerms: row.additionalTerms,
      }
    : null;
}

function factsOf(row: OfferVersionRead): readonly OfferFacts[] {
  const terms = termsOf(row);
  if (!terms) return [];
  const { id, versionNo, status, letterDate, validThrough, validUntil } = row;
  return [
    {
      id,
      versionNo,
      status,
      terms,
      term:
        letterDate && validThrough && validUntil
          ? { letterDate, validThrough, validUntil }
          : null,
      sentAt: row.sentAt,
    },
  ];
}

function presentVersion(row: OfferVersionRead, now: Date): OfferVersionView {
  const terms = termsOf(row);
  const { letterDate, validThrough, validUntil, signerName } = row;
  return {
    id: row.id,
    versionNo: row.versionNo,
    state: effectiveStatus(
      { status: row.status, term: validUntil ? { validUntil } : null },
      now,
    ),
    ...(row.supersededCause ? { supersededCause: row.supersededCause } : {}),
    ...(terms
      ? {
          terms: {
            amountMinor: terms.amountMinor.toString(),
            currency: terms.currency,
            grossNet: terms.grossNet,
            period: terms.period,
            startDate: terms.startDate,
            probationDays: terms.probationDays,
            ...(terms.additionalTerms
              ? { additionalTerms: terms.additionalTerms }
              : {}),
          },
        }
      : {}),
    ...(letterDate && validThrough && signerName
      ? { letter: { letterDate, validThrough, signerName } }
      : {}),
    ...(row.sentAt ? { sentAt: row.sentAt.toISOString() } : {}),
    ...(row.confirmedStartDate
      ? { confirmedStartDate: row.confirmedStartDate }
      : {}),
    ...(row.declineReasonCode
      ? {
          decline: {
            reasonCode: row.declineReasonCode,
            ...(row.declineComment ? { comment: row.declineComment } : {}),
          },
        }
      : {}),
  };
}

function warningsOf(
  facts: OfferApplicationRead,
  latest: OfferVersionRead | undefined,
  state: OfferView['state'],
): OfferView['warnings'] {
  const terms = latest && termsOf(latest);
  if (!terms || (state !== 'DRAFT' && state !== 'SENT')) return [];
  const warnings: OfferView['warnings'][number][] = [];
  const range = {
    minMinor: facts.minMinor === null ? null : BigInt(facts.minMinor),
    maxMinor: facts.maxMinor === null ? null : BigInt(facts.maxMinor),
    currency: facts.currency,
  };
  if (salaryOutsideRange(terms, range)) warnings.push('SALARY_OUTSIDE_RANGE');
  if (facts.committedCount !== null && facts.committedCount >= facts.headcount)
    warnings.push('PLACES_TAKEN');
  return warnings;
}

export async function getApplicationOffer(
  ctx: RequestContext,
  rawId: string,
): Promise<OfferView> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'offer.read')) throw new ForbiddenError();
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const found = await readOfferVersions(
    ctx.db,
    id,
    and(applicationReadWhere(ctx.auth), liveApplicationWhere())!,
    offerFileReadWhere(ctx.auth),
    offerSalaryReadWhere(ctx.auth),
  );
  if (!found) throw new NotFoundError();
  const { application: facts, restricted, versions: rows } = found;
  const now = ctx.clock.now();
  const ref = applicationRef(id, facts);
  const versions = rows.map((row) => presentVersion(row, now));
  const latest = rows[0];
  const state = found.preparing ? 'PREPARING' : (versions[0]?.state ?? 'NONE');
  const granted = new Set(
    Object.values(OFFER_PERMISSIONS).filter((code) => can(ctx.auth, code, ref)),
  );
  const actionsWith = (
    vacancyStatus: typeof facts.vacancyStatus,
    verticalHasHeadHr: boolean,
  ) =>
    offerActions(
      rows.flatMap(factsOf),
      {
        stage: facts.stage,
        vacancyStatus,
        vacancyDeleted: false,
        verticalHasHeadHr,
      },
      granted,
      ctx.clock,
    );
  const actions = restricted
    ? actionsWith(facts.vacancyStatus, facts.hasHeadHr)
    : [];
  const blocked: NonNullable<OfferView['blocked']> = restricted
    ? actionsWith('OPEN', true)
        .filter((action) => !actions.includes(action))
        .flatMap((action) => [
          ...(vacancyRefusal(action, facts.vacancyStatus)
            ? [{ action, reason: 'VACANCY_NOT_OPEN' as const }]
            : []),
          ...(action === 'FORM_LETTER' &&
          !facts.hasHeadHr &&
          granted.has('offer.send')
            ? [{ action, reason: 'NO_HEAD_HR' as const }]
            : []),
        ])
    : [];
  const atOffer = facts.stage === 'OFFER';
  const validThrough = latest?.validThrough;
  const sendable =
    actions.includes('MARK_SENT') ||
    (state === 'SENT' &&
      atOffer &&
      facts.vacancyStatus !== 'CANCELLED' &&
      can(ctx.auth, 'offer.send', ref));
  const cancellable =
    atOffer &&
    (state === 'SENT' || state === 'ACCEPTED') &&
    CLOSING_PERMISSIONS.some((code) => can(ctx.auth, code, ref));
  const salaried = versions.filter((version) => version.terms);
  if (salaried[0])
    await writeAudit(ctx.db, ctx, {
      action: 'offer.salary_viewed',
      entityType: 'offer',
      entityId: salaried[0].id,
      candidateId: facts.candidateId,
      details: { versionNo: salaried.map((version) => version.versionNo) },
    });
  return {
    applicationVersion: found.applicationVersion,
    state,
    versions,
    actions: [...actions],
    ...(blocked.length ? { blocked } : {}),
    warnings: restricted ? warningsOf(facts, latest, state) : [],
    ...(actions.includes('CREATE')
      ? { defaults: { probationDays: facts.probationDays } }
      : {}),
    ...(sendable && validThrough && kyivDate(now) <= validThrough
      ? { message: { validThrough } }
      : {}),
    ...(cancellable && latest?.letterDate
      ? { cancellation: { letterDate: latest.letterDate } }
      : {}),
  };
}
