import { isDeepStrictEqual } from 'node:util';
import { salaryIssues } from '../../lib/schemas/vacancy';
import {
  historyAuditFromDiff,
  vacancyHistoryDataSchema,
  VACANCY_HISTORY_FIELDS,
} from '../../lib/schemas/vacancy-history';
import {
  PUBLISHED_VACANCY_COLUMNS,
  publishedVacancyFields,
  updatePublishedVacancySchema,
  type UpdatePublishedVacancyInput,
  type PublishedVacancyUpdated,
} from '../../lib/schemas/vacancy-published-edit';
import { writeAudit } from '../audit';
import { requirePermission } from '../authz/can';
import { canEditPublishedVacancyField } from '../authz/vacancy-published-edit';
import type { RequestContext } from '../context/request-context';
import { appendEvent, emitVacancyChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { lockPositionShared } from '../repositories/position';
import {
  hasActiveVacancyApplications,
  lockVacancy,
  updateVacancy,
  type VacancyChanges,
  type VacancyLock,
} from '../repositories/vacancy';
import { assertLockedPositionUsable } from './position';
import { fillIfFull } from './shared/vacancy-fill';
import { consumeVacancyWriteLimit, lockAuthors, readVacancy } from './vacancy';

function historyValues(row: VacancyLock) {
  return {
    title: row.title,
    positionId: row.positionId,
    headcount: row.headcount,
    seniority: row.seniority,
    workFormat: row.workFormat,
    employmentType: row.employmentType,
    location: row.location,
    salary: {
      minMinor: row.salaryMinMinor?.toString() ?? null,
      maxMinor: row.salaryMaxMinor?.toString() ?? null,
      currency: row.salaryCurrency,
    },
    probationDays: row.probationDays,
  };
}

export async function updatePublishedVacancy(
  ctx: RequestContext,
  rawId: string,
  input: UpdatePublishedVacancyInput,
): Promise<PublishedVacancyUpdated> {
  requirePermission(ctx.auth, 'vacancy.read');
  await consumeVacancyWriteLimit(ctx);
  const body = updatePublishedVacancySchema.parse(input);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  return ctx.db.transaction(async (tx) => {
    const visible = await readVacancy(ctx, tx, id, { forCheck: true });
    const { auth } = await lockAuthors(ctx, tx, []);
    const requestedPosition =
      body.positionId === undefined
        ? null
        : await lockPositionShared(tx, body.positionId);
    const row = await lockVacancy(tx, id);
    if (!row || row.deletedAt) throw new NotFoundError();
    const fresh = { ...ctx, auth };
    if (
      row.openedAt === null &&
      (row.status === 'DRAFT' || row.status === 'CANCELLED')
    ) {
      await readVacancy(fresh, tx, id, { forCheck: true });
      throw new ConflictError('VACANCY_FIELDS_LOCKED');
    }
    const resource = {
      verticalId: visible.vertical.id,
      teamLeadId: row.teamLeadId,
    };
    for (const field of PUBLISHED_VACANCY_COLUMNS)
      if (
        body[field] !== undefined &&
        !canEditPublishedVacancyField(auth, resource, field)
      )
        throw new ForbiddenError();
    if (row.status !== 'OPEN' && row.status !== 'ON_HOLD')
      throw new ConflictError('VACANCY_FIELDS_LOCKED');
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (body.positionId !== undefined && body.positionId !== row.positionId) {
      assertLockedPositionUsable(fresh, requestedPosition, row.verticalId);
      if (await hasActiveVacancyApplications(tx, id))
        throw new ConflictError('POSITION_CHANGE_BLOCKED');
    }

    const changes: VacancyChanges = {};
    for (const column of PUBLISHED_VACANCY_COLUMNS) {
      const supplied = body[column];
      if (supplied === undefined) continue;
      const value =
        (column === 'salaryMinMinor' || column === 'salaryMaxMinor') &&
        supplied !== null
          ? BigInt(supplied)
          : supplied;
      if (!isDeepStrictEqual(value, row[column]))
        Object.assign(changes, { [column]: value });
    }
    const merged = { ...row, ...changes };
    const errors: { path: string; code: string }[] = [];
    if (
      ['salaryMinMinor', 'salaryMaxMinor', 'salaryCurrency'].some((field) =>
        Object.hasOwn(changes, field),
      ) &&
      !publishedVacancyFields.salaryCurrency
        .unwrap()
        .safeParse(merged.salaryCurrency).success
    )
      errors.push({ path: 'body.salaryCurrency', code: 'invalid_salary' });
    salaryIssues(
      {
        salaryMinMinor: merged.salaryMinMinor?.toString() ?? null,
        salaryMaxMinor: merged.salaryMaxMinor?.toString() ?? null,
        salaryCurrency: merged.salaryCurrency,
      },
      (field) => errors.push({ path: `body.${field}`, code: 'invalid_salary' }),
    );
    if (errors.length) throw new ValidationError(errors);
    const oldValues = historyValues(row);
    const newValues = historyValues(merged);
    const changed = VACANCY_HISTORY_FIELDS.filter(
      (field) => !isDeepStrictEqual(oldValues[field], newValues[field]),
    );
    let version = row.version;
    let updatedAt = row.updatedAt;
    if (changed.length) {
      const pii = vacancyHistoryDataSchema.parse({
        schemaVersion: 1,
        changes: changed.map((field) => ({
          field,
          old: oldValues[field],
          new: newValues[field],
        })),
      });
      const audit = historyAuditFromDiff(pii, row.version);
      updatedAt = ctx.clock.now();
      if (
        !(await updateVacancy(
          tx,
          id,
          { status: row.status, version: body.expectedVersion },
          changes,
          updatedAt,
        ))
      )
        throw new ConflictError('STALE_STATE');
      version += 1;
      await appendEvent(tx, fresh, {
        type: 'vacancy.updated',
        subjectType: 'vacancy',
        subjectId: id,
        vacancyId: id,
        verticalId: row.verticalId,
        payload: { fields: changed },
        pii,
      });
      await writeAudit(tx, fresh, {
        action: 'vacancy.updated',
        entityType: 'vacancy',
        entityId: id,
        before: audit.before,
        after: audit.after,
        details: { fields: changed },
      });
      await emitVacancyChange(
        tx,
        fresh,
        id,
        { verticalId: row.verticalId },
        'updated',
      );
      const at = { ...fresh, clock: { now: () => updatedAt } };
      if ('headcount' in changes && (await fillIfFull(tx, at, id)))
        version += 1;
    }
    await readVacancy(fresh, tx, id);
    return { id, version, updatedAt: updatedAt.toISOString() };
  });
}
