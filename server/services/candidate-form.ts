import type { StoredCandidate } from '../../lib/candidate-form';
import { richTextDocSchema } from '../../lib/schemas/rich-text';
import { can, hasAnyGrant } from '../authz/can';
import { authorizeCandidateCreate } from '../authz/candidate-create';
import {
  candidateReadWhere,
  candidateUpdateWhere,
} from '../authz/candidate-scope';
import type { VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError } from '../http/errors';
import { uuidOf } from '../http/params';
import { readCandidateForEdit } from '../repositories/candidate-edit';
import { findEligibleSourcers } from '../repositories/sourcer-eligibility';

export interface SourcerOption {
  readonly id: string;
  readonly fullName: string;
}

export async function getCandidateCreateOptions(
  ctx: RequestContext,
  visible: readonly { id: string; name: string }[],
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.create')) throw new ForbiddenError();
  const verticals = visible.filter((vertical) =>
    can(ctx.auth, 'candidate.create', {
      type: 'vertical',
      id: vertical.id as VerticalId,
    }),
  );
  const picked = verticals.filter(
    (vertical) =>
      authorizeCandidateCreate(ctx.auth, vertical.id as VerticalId) === 'PICK',
  );
  if (picked.length === 0) return { verticals, sourcers: null };
  const rows = await findEligibleSourcers(
    ctx.db,
    picked.map((vertical) => vertical.id),
    ctx.auth.userId,
  );
  const sourcers: Record<string, SourcerOption[]> = {};
  for (const { verticalId, id, fullName } of rows)
    (sourcers[verticalId] ??= []).push({ id, fullName });
  return { verticals, sourcers };
}

export async function getCandidateForEdit(
  ctx: RequestContext,
  rawId: string,
): Promise<StoredCandidate | null> {
  const id = uuidOf(rawId);
  if (
    !id ||
    !hasAnyGrant(ctx.auth, 'candidate.read') ||
    !hasAnyGrant(ctx.auth, 'candidate.update')
  )
    return null;
  const row = await readCandidateForEdit(ctx.db, id, {
    read: candidateReadWhere(ctx.auth),
    edit: candidateUpdateWhere(ctx.auth),
  });
  if (!row?.canEdit) return null;
  const summary = richTextDocSchema.safeParse(row.summaryDoc);
  return {
    id: row.id,
    version: row.version,
    verticalId: row.verticalId,
    fullName: row.fullName ?? '',
    email: row.email,
    phone: row.phone,
    telegram: row.telegram,
    linkedinUrl: row.linkedinUrl,
    portfolioUrls: row.portfolioUrls,
    location: row.location,
    currentCompany: row.currentCompany,
    currentTitle: row.currentTitle,
    expectedSalary:
      row.expectedSalaryMinor !== null && row.expectedSalaryCurrency !== null
        ? {
            amountMinor: row.expectedSalaryMinor.toString(),
            currency: row.expectedSalaryCurrency,
          }
        : null,
    summaryDoc: summary.success ? summary.data : null,
    tags: row.tags,
    sourceChannel: row.sourceChannel,
    consentGivenOn: row.consentGivenOn,
  };
}
