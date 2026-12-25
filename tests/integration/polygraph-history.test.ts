import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HISTORY_FILTERS } from '../../lib/candidate-history';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { appendEvent, EVENT_TYPES } from '../../server/events';
import { listUserEvents } from '../../server/repositories/user';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let app: App;

const ROLES = [
  'ADMIN',
  'HEAD_RECRUITER',
  'HEAD_HR',
  'HR',
] as const satisfies readonly BuiltinRole[];
const users = {} as Record<(typeof ROLES)[number], User>;
const polygraphTypes = EVENT_TYPES.filter((type) =>
  type.startsWith('polygraph.'),
);

const as = (user: User) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(new Date(FIXED_CLOCK_ISO)),
});

async function histories() {
  const pages = [];
  for (const role of ROLES) {
    for (const filter of HISTORY_FILTERS)
      pages.push(
        await getCandidateHistory(as(users[role]), app.candidateId, { filter }),
      );
    pages.push(
      await listUserEvents(as(users.ADMIN).db, users[role].id, null, 50),
    );
  }
  for (const role of ['ADMIN', 'HEAD_RECRUITER'] as const)
    pages.push(
      await listVacancyHistoryPage(as(users[role]), app.vacancyId, {}),
    );
  return pages.map((page) =>
    'items' in page ? page.items.map((item) => item.id) : page,
  );
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'PROBATION');
  for (const role of ROLES)
    users[role] = await addUser(
      db,
      role,
      role === 'ADMIN' ? null : app.verticalId,
    );
}, 300_000);
afterAll(() => db.drop());

describe('polygraph events before their display slices [HIST-02, D242]', () => {
  it('adds no row to candidate, vacancy or user history', async () => {
    const before = await histories();
    const ref = { polygraphId: randomUUID(), attemptNo: 1 };
    const instant = FIXED_CLOCK_ISO;
    const extra: Partial<Record<string, object>> = {
      'polygraph.assigned': { hrUserId: users.HR.id },
      'polygraph.scheduled': { scheduledAt: instant },
      'polygraph.rescheduled': { scheduledAt: instant, previousAt: instant },
    };
    const ids: bigint[] = [];
    await as(users.HR).db.transaction(async (tx) => {
      for (const type of polygraphTypes)
        for (const subject of [
          { subjectType: 'polygraph', subjectId: ref.polygraphId },
          { subjectType: 'app_user', subjectId: users.HR.id },
        ])
          ids.push(
            await appendEvent(tx, as(users.HR), {
              type,
              ...subject,
              verticalId: app.verticalId,
              vacancyId: app.vacancyId,
              candidateId: app.candidateId,
              applicationId: app.id,
              payload: { ...ref, ...extra[type] } as never,
            }),
          );
    });
    expect(ids).toHaveLength(polygraphTypes.length * 2);
    expect(await histories()).toEqual(before);
  });
});
