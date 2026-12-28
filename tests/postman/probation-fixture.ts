import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { and, inArray, isNull, sql } from 'drizzle-orm';
import {
  assertDisposableLocalData,
  parseLocalDatabaseTargets,
} from '../../lib/env';
import { kyivDate } from '../../lib/kyiv-date';
import * as schema from '../../server/db/schema';
import {
  app,
  demoApplicationId,
  demoCandidateId,
  insertSeedCandidates,
  type SeedCandidate,
} from '../../server/db/seed/candidates';
import {
  demoVacancyId,
  insertSeedVacancy,
} from '../../server/db/seed/vacancies';
import { plannedEndDate } from '../../server/domain/probation/period';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import type { PROBATION_VARIABLES } from './probation-variables';

const DAY = 86_400_000;
const OWNER = 'recruiter1.gambling@demo';
const A_STARTED_DAYS_AGO = 45;
const B_STARTED_DAYS_AGO = 100;
const PROBATION_DAYS = 90;

type FixtureVariables = { key: string; value: string }[];

export interface ProbationFixture {
  variables: FixtureVariables;
  cleanup: () => Promise<void>;
}

async function cleanupRun(
  migrationUrl: string,
  applicationIds: string[],
  candidateIds: string[],
  vacancyIds: string[],
) {
  const client = postgres(migrationUrl, { prepare: false, max: 1 });
  const markDeleted = {
    deletedAt: sql`now()`,
    deleteReason: 'Прибирання після перерваної перевірки API',
  };
  try {
    await assertDisposableLocalData(client);
    await drizzle(client, { schema }).transaction(async (tx) => {
      await tx
        .update(schema.application)
        .set({ ...markDeleted, deletedBy: schema.application.createdBy })
        .where(
          and(
            inArray(schema.application.id, applicationIds),
            isNull(schema.application.deletedAt),
          ),
        );
      await tx
        .update(schema.candidate)
        .set({ ...markDeleted, deletedBy: schema.candidate.createdBy })
        .where(
          and(
            inArray(schema.candidate.id, candidateIds),
            isNull(schema.candidate.deletedAt),
          ),
        );
      await tx
        .update(schema.vacancy)
        .set({ ...markDeleted, deletedBy: schema.vacancy.createdBy })
        .where(
          and(
            inArray(schema.vacancy.id, vacancyIds),
            isNull(schema.vacancy.deletedAt),
          ),
        );
      await recountStageCounts(tx);
    });
  } finally {
    await client.end();
  }
}

export async function createProbationFixture(
  source: Record<string, string | undefined>,
  now: Date = new Date(),
): Promise<ProbationFixture> {
  const { migrationUrl } = parseLocalDatabaseTargets({
    ...source,
    APP_ENV: 'local',
  });
  const client = postgres(migrationUrl, {
    prepare: false,
    max: 1,
    onnotice: () => undefined,
  });
  const run = now.getTime().toString(36);
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const day = (offset: number) => kyivDate(ago(-offset));
  const vacancies = [1, 2].map((n) => `newman-probation-${run}-${n}`);
  const candidate = (
    letter: 'a' | 'b' | 'c',
    vacancy: string,
    reached: 'OFFER' | 'PROBATION',
    startedDaysAgo: number,
  ): SeedCandidate => ({
    key: `newman-probation-${run}-${letter}`,
    name: `Тест API — probation ${letter} ${run}`,
    owner: OWNER,
    title: 'Медіабаєр',
    company: 'Демо-компанія',
    location: 'Демо-місто',
    source: 'OTHER',
    tags: [],
    createdAt: ago(startedDaysAgo + 20),
    applications: [
      app(vacancy, reached, ago(startedDaysAgo + 15), ago(startedDaysAgo)),
    ],
  });
  const candidates = [
    candidate('a', vacancies[0]!, 'PROBATION', A_STARTED_DAYS_AGO),
    candidate('b', vacancies[0]!, 'PROBATION', B_STARTED_DAYS_AGO),
    candidate('c', vacancies[1]!, 'OFFER', 1),
  ];
  try {
    await assertDisposableLocalData(client);
    await drizzle(client, { schema }).transaction(async (tx) => {
      const users = await tx
        .select({ id: schema.appUser.id, email: schema.appUser.email })
        .from(schema.appUser);
      const need = (email: string) =>
        users.find((user) => user.email === email)!.id;
      for (const [index, key] of vacancies.entries())
        await insertSeedVacancy(
          tx,
          {
            key,
            vertical: 'gambling',
            position: 'gambling-media-buyer-facebook',
            title: `Тест API — probation ${index + 1} ${run}`,
            teamLead: 'vasyl.tl@demo',
            createdBy: 'vasyl.tl@demo',
            createdAt: ago(B_STARTED_DAYS_AGO + 30),
            status: 'OPEN',
            headcount: index === 0 ? 5 : 1,
          },
          need,
        );
      await insertSeedCandidates(
        tx,
        candidates,
        1_000_000 + (now.getTime() % 8_000_000),
      );
      await recountStageCounts(tx);
    });
  } finally {
    await client.end();
  }

  const startA = kyivDate(ago(A_STARTED_DAYS_AGO));
  const shifted = (date: string, days: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY)
      .toISOString()
      .slice(0, 10);
  const variables: Record<(typeof PROBATION_VARIABLES)[number], string> = {
    prob_run: run,
    prob_today: day(0),
    prob_past: day(-1),
    prob_future: day(1),
    prob_a_app: demoApplicationId(candidates[0]!.key, 0),
    prob_a_cand: demoCandidateId(candidates[0]!.key),
    prob_a_earlier: shifted(startA, -1),
    prob_a_later: shifted(startA, 1),
    prob_b_app: demoApplicationId(candidates[1]!.key, 0),
    prob_b_cand: demoCandidateId(candidates[1]!.key),
    prob_b_end: plannedEndDate(
      kyivDate(ago(B_STARTED_DAYS_AGO)),
      PROBATION_DAYS,
    ),
    prob_c_app: demoApplicationId(candidates[2]!.key, 0),
    prob_c_cand: demoCandidateId(candidates[2]!.key),
    prob_vac_1: demoVacancyId(vacancies[0]!),
    prob_vac_2: demoVacancyId(vacancies[1]!),
  };
  return {
    variables: Object.entries(variables).map(([key, value]) => ({
      key,
      value,
    })),
    cleanup: () =>
      cleanupRun(
        migrationUrl,
        [variables.prob_a_app, variables.prob_b_app, variables.prob_c_app],
        [variables.prob_a_cand, variables.prob_b_cand, variables.prob_c_cand],
        [variables.prob_vac_1, variables.prob_vac_2],
      ),
  };
}
