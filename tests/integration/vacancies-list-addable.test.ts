import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreateVacancyInput } from '../../lib/schemas/vacancy';
import { createVacancy, listVacancyPage } from '../../server/services/vacancy';
import {
  createScenarioRunner,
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

const roles = () => rolesOf(world);
const ids = (page: Awaited<ReturnType<typeof listVacancyPage>>) =>
  page.items.map((item) => item.id);

describe('vacancy list «addable» filter for the add-to-vacancy picker [STORY-CAND-03-1, CAND-03]', () => {
  it('lists only vacancies the caller may add to: Admin and Head yes, readers without application.create and other verticals no', async () => {
    await scenario(async (s) => {
      const tag = `Додавання ${randomUUID().slice(0, 8)}`;
      const author = await s.as(roles().head);
      const open = await createVacancy(
        author,
        {
          mode: 'PUBLISH',
          verticalId: world.verticals.v1,
          title: tag,
          positionId: world.positions.p1,
        } as CreateVacancyInput,
        randomUUID(),
      );
      const list = async (
        role: ReturnType<typeof roles>[keyof ReturnType<typeof roles>],
        addable: boolean,
      ) =>
        listVacancyPage(await s.as(role, { userId: randomUUID() }), {
          limit: 25,
          q: tag,
          vertical: world.verticals.v1,
          status: 'OPEN',
          ...(addable ? { addable: 'true' as const } : {}),
        });

      for (const role of [roles().admin, roles().head])
        expect(ids(await list(role, true))).toEqual([open.id]);
      for (const role of [
        roles().headHr,
        roles().hr,
        roles().teamLead,
        roles().headOther,
        roles().recruiterOther,
      ])
        expect(ids(await list(role, true))).toEqual([]);
      const stranger = await list(roles().recruiter, true);
      const readable = await list(roles().recruiter, false);
      expect(ids(stranger).every((id) => ids(readable).includes(id))).toBe(
        true,
      );
    });
  });

  it('refuses the filter without a vertical or without status OPEN', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(roles().head);
      await expect(
        listVacancyPage(ctx, { limit: 25, status: 'OPEN', addable: 'true' }),
      ).rejects.toThrow();
      await expect(
        listVacancyPage(ctx, {
          limit: 25,
          vertical: world.verticals.v1,
          addable: 'true',
        }),
      ).rejects.toThrow();
    });
  });
});
