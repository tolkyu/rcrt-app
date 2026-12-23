import { isDeepStrictEqual } from 'node:util';
import type { CandidateEditField } from '../../lib/candidate-options';
import type { ContactKey } from '../../lib/candidate-contacts';
import { candidateSearchKeys } from '../../lib/candidate-search';
import type { UpdateCandidateInput } from '../../lib/schemas/candidate-edit';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import { richTextDocSchema } from '../../lib/schemas/rich-text';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidateReadWhere,
  candidateUpdateWhere,
} from '../authz/candidate-scope';
import { appendEvent, emitCandidateChange } from '../events';
import { ConflictError, ForbiddenError, NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import type { RequestContext } from '../context/request-context';
import type { CandidateKeys } from '../repositories/candidate';
import {
  lockCandidateForEdit,
  updateCandidateRow,
  type CandidateEditChanges,
  type CandidateEditRow,
} from '../repositories/candidate-edit';
import { readCandidateCard } from './candidate-card';
import {
  DuplicateFound,
  findDuplicate,
  refuseFailedWrite,
  releaseSlot,
  reserveDuplicateSlot,
} from './candidate-duplicate';
import {
  assertConsentNotFuture,
  consumeCandidateWriteLimit,
} from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
type Salary = { readonly amountMinor: string; readonly currency: string };

const NO_KEYS: CandidateKeys = {
  emailNormalized: null,
  phoneE164: null,
  telegramNormalized: null,
  linkedinNormalized: null,
};

const requestedKeys = (body: UpdateCandidateInput): CandidateKeys => ({
  emailNormalized: body.email?.key ?? null,
  phoneE164: body.phone?.key ?? null,
  telegramNormalized: body.telegram?.key ?? null,
  linkedinNormalized: body.linkedinUrl?.key ?? null,
});

const changedKey = (
  incoming: ContactKey | null | undefined,
  stored: string | null,
) => (incoming && incoming.key !== stored ? incoming.key : null);

const keyAfter = (
  incoming: ContactKey | null | undefined,
  stored: string | null,
) => (incoming === undefined ? stored : (incoming?.key ?? null));

function changedKeys(
  row: CandidateEditRow,
  body: UpdateCandidateInput,
): CandidateKeys {
  return {
    emailNormalized: changedKey(body.email, row.emailNormalized),
    phoneE164: changedKey(body.phone, row.phoneE164),
    telegramNormalized: changedKey(body.telegram, row.telegramNormalized),
    linkedinNormalized: changedKey(body.linkedinUrl, row.linkedinNormalized),
  };
}

interface EditPlan {
  readonly fields: CandidateEditField[];
  readonly changes: CandidateEditChanges;
  readonly before: Record<string, JsonValue>;
  readonly after: Record<string, JsonValue>;
}

export function planCandidateEdit(
  row: CandidateEditRow,
  body: UpdateCandidateInput,
): EditPlan {
  const plan: EditPlan = { fields: [], changes: {}, before: {}, after: {} };
  const apply = <T extends JsonValue>(
    field: CandidateEditField,
    current: T,
    incoming: T | undefined,
    columns: CandidateEditChanges,
  ) => {
    if (incoming === undefined || isDeepStrictEqual(incoming, current)) return;
    plan.fields.push(field);
    plan.before[field] = current;
    plan.after[field] = incoming;
    Object.assign(plan.changes, columns);
  };
  const contact = (key: ContactKey | null | undefined) =>
    key === undefined ? undefined : (key?.value ?? null);
  const salary: Salary | null =
    row.expectedSalaryMinor !== null && row.expectedSalaryCurrency !== null
      ? {
          amountMinor: row.expectedSalaryMinor.toString(),
          currency: row.expectedSalaryCurrency,
        }
      : null;

  apply('fullName', row.fullName ?? '', body.fullName, {
    fullName: body.fullName,
  });
  apply('email', row.email, contact(body.email), {
    email: body.email?.value ?? null,
    emailNormalized: body.email?.key ?? null,
  });
  apply('phone', row.phone, contact(body.phone), {
    phone: body.phone?.value ?? null,
    phoneE164: body.phone?.key ?? null,
  });
  apply('telegram', row.telegram, contact(body.telegram), {
    telegram: body.telegram?.value ?? null,
    telegramNormalized: body.telegram?.key ?? null,
  });
  apply('linkedinUrl', row.linkedinUrl, contact(body.linkedinUrl), {
    linkedinUrl: body.linkedinUrl?.value ?? null,
    linkedinNormalized: body.linkedinUrl?.key ?? null,
  });
  apply('portfolioUrls', row.portfolioUrls, body.portfolioUrls, {
    portfolioUrls: body.portfolioUrls,
  });
  apply('location', row.location, body.location, { location: body.location });
  apply('currentCompany', row.currentCompany, body.currentCompany, {
    currentCompany: body.currentCompany,
  });
  apply('currentTitle', row.currentTitle, body.currentTitle, {
    currentTitle: body.currentTitle,
  });
  apply<Salary | null>('expectedSalary', salary, body.expectedSalary, {
    expectedSalaryMinor: body.expectedSalary
      ? BigInt(body.expectedSalary.amountMinor)
      : null,
    expectedSalaryCurrency: body.expectedSalary?.currency ?? null,
  });
  const storedDoc = richTextDocSchema.nullable().safeParse(row.summaryDoc);
  apply(
    'summaryDoc',
    storedDoc.success ? storedDoc.data : (row.summaryDoc as JsonValue),
    body.summaryDoc,
    { summaryDoc: body.summaryDoc },
  );
  apply('tags', row.tags, body.tags, { tags: body.tags });
  apply('sourceChannel', row.sourceChannel, body.sourceChannel, {
    sourceChannel: body.sourceChannel,
  });
  apply('consentGivenOn', row.consentGivenOn, body.consentGivenOn, {
    consentGivenOn: body.consentGivenOn,
  });

  if (
    plan.fields.some((field) =>
      ['fullName', 'email', 'phone', 'telegram'].includes(field),
    )
  )
    Object.assign(
      plan.changes,
      candidateSearchKeys({
        fullName: body.fullName ?? row.fullName,
        emailNormalized: keyAfter(body.email, row.emailNormalized),
        phoneE164: keyAfter(body.phone, row.phoneE164),
        telegramNormalized: keyAfter(body.telegram, row.telegramNormalized),
      }),
    );
  return plan;
}

export async function updateCandidate(
  ctx: RequestContext,
  rawId: string,
  body: UpdateCandidateInput,
): Promise<CandidateCard> {
  requirePermission(ctx.auth, 'candidate.read');
  if (!hasAnyGrant(ctx.auth, 'candidate.update')) throw new ForbiddenError();
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const now = ctx.clock.now();
  assertConsentNotFuture(now, body.consentGivenOn);
  await consumeCandidateWriteLimit(ctx, now);

  const slot = await reserveDuplicateSlot(ctx, requestedKeys(body));
  let checked = NO_KEYS;
  return ctx.db
    .transaction(async (tx) => {
      const { auth } = await lockAuthors(ctx, tx, []);
      const scoped = { ...ctx, auth };
      const row = await lockCandidateForEdit(tx, id, {
        read: candidateReadWhere(auth),
        edit: candidateUpdateWhere(auth),
      });
      if (!row) throw new NotFoundError();
      if (!row.canEdit) throw new ForbiddenError();
      if (row.version !== body.expectedVersion)
        throw new ConflictError('STALE_STATE');
      const plan = planCandidateEdit(row, body);
      if (plan.fields.length === 0) return readCandidateCard(scoped, tx, id);

      checked = changedKeys(row, body);
      const duplicate = await findDuplicate(scoped, tx, checked);
      if (duplicate) throw new DuplicateFound(duplicate);
      if (!(await updateCandidateRow(tx, id, row.version, plan.changes, now)))
        throw new ConflictError('STALE_STATE');
      await appendEvent(tx, ctx, {
        type: 'candidate.updated',
        subjectType: 'candidate',
        subjectId: id,
        verticalId: row.verticalId,
        candidateId: id,
        payload: { fields: plan.fields },
      });
      await writeAudit(tx, ctx, {
        action: 'candidate.updated',
        entityType: 'candidate',
        entityId: id,
        candidateId: id,
        before: { ...plan.before, version: row.version },
        after: { ...plan.after, version: row.version + 1 },
      });
      await emitCandidateChange(tx, ctx, id, row.verticalId, 'updated');
      return readCandidateCard(scoped, tx, id);
    })
    .then(
      async (card) => {
        await releaseSlot(slot);
        return card;
      },
      (error: unknown) => refuseFailedWrite(ctx, checked, slot, error),
    );
}
