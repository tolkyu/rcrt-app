import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { vacancyHistoryDataSchema } from '../../lib/schemas/vacancy-history';
import * as schema from '../../server/db/schema';
import { appendEvent } from '../../server/events';
import { writeAudit } from '../../server/audit';
import { getAuditRecord } from '../../server/services/audit';
import { updatePublishedVacancy } from '../../server/services/vacancy-published-edit';
import {
  addPosition,
  createScenarioRunner,
  NOW,
  problem,
  rolesOf,
} from '../support/vacancy-write-harness';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, { max: 4, prepare: false });
let world: VacancyWorld;
let scenario: ReturnType<typeof createScenarioRunner>;
beforeAll(async () => {
  world = await createVacancyWorld(admin);
  scenario = createScenarioRunner(client);
});
afterAll(async () => {
  await world.cleanup();
  await Promise.all([admin.end(), client.end()]);
});

describe('D137 operational storage and audit disclosure boundary', () => {
  it('stores one exact diff in purgeable side/audit only, with one revision/event/audit and no unrelated effects', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).admin);
      const id = world.v.assignedOpen;
      const [before] = await s.tx
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, id));
      if (!before) throw new Error('Missing owned fixture');
      const positionId = await addPosition(s.tx, world.verticals.v1, s.actorId);
      const result = await updatePublishedVacancy(ctx, id, {
        expectedVersion: 1,
        title: 'Приватна назва private@example.test',
        positionId,
        headcount: 2,
        seniority: 'Мідл',
        workFormat: 'REMOTE',
        employmentType: 'Повна зайнятість',
        location: 'Київ private@example.test',
        salaryMinMinor: '0',
        salaryMaxMinor: '999999999999999',
        salaryCurrency: 'USD',
        probationDays: 60,
      });
      expect(result).toEqual({ id, version: 2, updatedAt: NOW.toISOString() });
      const events = await s.tx
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.vacancyId, id))
        .orderBy(schema.entityEvent.id);
      const audits = await s.tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, id))
        .orderBy(schema.auditLog.id);
      expect(events).toHaveLength(1);
      expect(audits).toHaveLength(1);
      const event = events[0]!;
      const audit = audits[0]!;
      const fields = [
        'title',
        'positionId',
        'headcount',
        'seniority',
        'workFormat',
        'employmentType',
        'location',
        'salary',
        'probationDays',
      ];
      expect(event).toMatchObject({
        subjectType: 'vacancy',
        subjectId: id,
        vacancyId: id,
        candidateId: null,
        applicationId: null,
        verticalId: world.verticals.v1,
        actorId: s.actorId,
        sensitivity: 'GENERAL',
        payload: { v: 1, fields },
      });
      expect(audit.details).toEqual({ fields });
      expect(
        JSON.stringify({ payload: event.payload, details: audit.details }),
      ).not.toContain('private@example.test');
      const side = await s.tx
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, event.id));
      expect(side).toHaveLength(1);
      const data = vacancyHistoryDataSchema.parse(side[0]!.data);
      expect(data.changes.map((change) => change.field)).toEqual(fields);
      expect(data.changes.find((change) => change.field === 'salary')).toEqual({
        field: 'salary',
        old: { minMinor: null, maxMinor: null, currency: null },
        new: { minMinor: '0', maxMinor: '999999999999999', currency: 'USD' },
      });
      expect(audit.before).toEqual({
        version: 1,
        ...Object.fromEntries(
          data.changes.map((change) => [change.field, change.old]),
        ),
      });
      expect(audit.after).toEqual({
        version: 2,
        ...Object.fromEntries(
          data.changes.map((change) => [change.field, change.new]),
        ),
      });
      const [after] = await s.tx
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, id));
      expect(after).toMatchObject({
        status: before.status,
        priorityFlag: before.priorityFlag,
        teamLeadId: before.teamLeadId,
        openedAt: before.openedAt,
        createdBy: before.createdBy,
        recruiterInitiated: before.recruiterInitiated,
        descriptionDoc: before.descriptionDoc,
        requirementsDoc: before.requirementsDoc,
      });
      const detail = await getAuditRecord(ctx, audit.id.toString());
      expect(detail.before).toEqual(audit.before);
      expect(detail.after).toEqual(audit.after);
      expect(Object.hasOwn(detail, 'candidateId')).toBe(false);
    });
  });
  it('preserves exact legacy old text/enums, and requires a supported merged NEW currency only when salary changes', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).head);
      const id = world.v.assignedOpen;
      const old = 'Назва  вакансії e\u0301';
      await s.tx
        .update(schema.vacancy)
        .set({
          title: old,
          seniority: 'SENIOR',
          location: 'Київ  центр',
          salaryMinMinor: 100n,
          salaryMaxMinor: 200n,
          salaryCurrency: 'PLN',
        })
        .where(eq(schema.vacancy.id, id));
      await expect(
        problem(
          updatePublishedVacancy(ctx, id, {
            expectedVersion: 1,
            salaryMinMinor: '101',
          }),
        ),
      ).resolves.toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'body.salaryCurrency', code: 'invalid_salary' }],
      });
      expect(
        (
          await updatePublishedVacancy(ctx, id, {
            expectedVersion: 1,
            title: 'Назва вакансії é',
            seniority: 'Сеніор',
            location: 'Київ центр',
          })
        ).version,
      ).toBe(2);
      const [event] = await s.tx
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.vacancyId, id));
      const [side] = await s.tx
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, event!.id));
      expect(vacancyHistoryDataSchema.parse(side!.data).changes).toContainEqual(
        { field: 'title', old, new: 'Назва вакансії é' },
      );
      expect(
        (
          await updatePublishedVacancy(ctx, id, {
            expectedVersion: 2,
            salaryCurrency: 'EUR',
          })
        ).version,
      ).toBe(3);
    });
  });
  it('rejects raw values/rich text and malformed envelopes at the shared write boundaries', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).admin);
      const id = world.v.assignedOpen;
      await expect(
        appendEvent(s.tx, ctx, {
          type: 'vacancy.updated',
          subjectType: 'vacancy',
          subjectId: id,
          vacancyId: id,
          verticalId: world.verticals.v1,
          payload: { fields: ['title'] },
          pii: {
            schemaVersion: 1,
            changes: [
              {
                field: 'title',
                old: 'Назва',
                new: 'Нова назва',
                descriptionDoc: '<p>private</p>',
              },
            ],
          },
        }),
      ).rejects.toThrow();
      await expect(
        writeAudit(s.tx, ctx, {
          action: 'vacancy.updated',
          entityType: 'vacancy',
          entityId: id,
          before: { version: 1, descriptionDoc: '<p>private</p>' },
          after: { version: 2, descriptionDoc: '<p>changed</p>' },
          details: { fields: ['descriptionDoc'] },
        }),
      ).rejects.toThrow();
      expect(
        await s.tx
          .select()
          .from(schema.entityEvent)
          .where(eq(schema.entityEvent.vacancyId, id)),
      ).toEqual([]);
      expect(
        await s.tx
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.entityId, id)),
      ).toEqual([]);
    });
  });
});
