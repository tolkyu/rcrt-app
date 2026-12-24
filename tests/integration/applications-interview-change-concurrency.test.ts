import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import * as schema from '../../server/db/schema';
import { rejectApplication } from '../../server/services/application-close';
import {
  markInterviewNoShow,
  updateTlInterview,
} from '../../server/services/application-interview-change';
import { moveApplicationBack } from '../../server/services/application-move-back';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';

const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
const ACTIONS = ['INTERVIEW_UPDATE', 'MARK_NO_SHOW'];
beforeAll(() => {
  for (const list of lists) list.push(...ACTIONS);
});
afterAll(async () => {
  for (const list of lists)
    for (const action of ACTIONS) list.splice(list.indexOf(action), 1);
  await closeCommitted();
});

const MEET = 'https://meet.google.com/abc-defg-hij';
const STARTS_AT = new Date(now.getTime() + 3_600_000);

type World = Awaited<ReturnType<typeof committedWorld>>;

const owner = (world: World, at = now) => ({
  ...contextFor(world.recruiterId, world.verticalId),
  clock: { now: () => at },
});
const head = (world: World) => ({
  ...contextFor(
    world.headId,
    world.verticalId,
    runtimeDb,
    'HEAD_RECRUITER' as const,
  ),
  clock: { now: () => new Date(STARTS_AT.getTime() + 60_000) },
});

async function interviewing(world: World, vacancyId: string) {
  const candidateId = await world.addCandidate();
  const app = await world.addApplication(candidateId, vacancyId);
  await adminDb
    .update(schema.application)
    .set({
      stage: 'TL_INTERVIEW',
      maxStageReached: 4,
      teamLeadId: world.headId,
      tlDecision: 'ACCEPTED',
      tlDecidedAt: now,
      tlDecidedBy: world.headId,
      submittedAt: now,
    })
    .where(eq(schema.application.id, app.id));
  await adminDb
    .update(schema.vacancyStageCount)
    .set({ count: 0 })
    .where(eq(schema.vacancyStageCount.vacancyId, vacancyId));
  await adminDb
    .insert(schema.vacancyStageCount)
    .values({ vacancyId, stage: 'TL_INTERVIEW', count: 1 });
  await adminDb.insert(schema.interview).values({
    applicationId: app.id,
    kind: 'TL_INTERVIEW',
    meetUrl: MEET,
    scheduledAt: STARTS_AT,
    interviewerId: world.headId,
    createdBy: world.recruiterId,
  });
  return app.id;
}

const stateOf = async (applicationId: string) => {
  const [application] = await adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.id, applicationId));
  const [interview] = await adminDb
    .select()
    .from(schema.interview)
    .where(eq(schema.interview.applicationId, applicationId));
  return { application: application!, interview: interview! };
};

const move = (world: World, applicationId: string) => () =>
  updateTlInterview(
    owner(world),
    applicationId,
    {
      expectedVersion: 1,
      scheduledAt: new Date(STARTS_AT.getTime() + 86_400_000).toISOString(),
    },
    randomUUID(),
  );
const noShow = (world: World, applicationId: string) => () =>
  markInterviewNoShow(
    head(world),
    applicationId,
    { expectedVersion: 1, who: 'CANDIDATE' },
    randomUUID(),
  );
const reject = (world: World, applicationId: string) => () =>
  rejectApplication(
    head(world),
    applicationId,
    { expectedVersion: 1, reasonCode: 'DUPLICATE' },
    randomUUID(),
  );
const back = (world: World, applicationId: string) => () =>
  moveApplicationBack(
    head(world),
    applicationId,
    { expectedVersion: 1, comment: 'Перенесли на крок назад' },
    randomUUID(),
  );

type Writer = typeof move;

describe('interview writes on separate connections [ADR-025 §8]', () => {
  it.each<[string, Writer, Writer]>([
    ['a time change and a no-show', move, noShow],
    ['a time change and a rejection', move, reject],
    ['a no-show and a rejection', noShow, reject],
    ['a no-show and a move back', noShow, back],
  ])('lets one of %s win', async (_name, first, second) => {
    const world = await committedWorld();
    for (let round = 0; round < 4; round += 1) {
      const applicationId = await interviewing(world, await world.addVacancy());
      const results = await Promise.allSettled([
        first(world, applicationId)(),
        second(world, applicationId)(),
      ]);
      const lost = results.filter((result) => result.status === 'rejected');
      expect(lost).toHaveLength(1);
      expect(lost[0]!.reason).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      const { application, interview } = await stateOf(applicationId);
      expect(application.version).toBe(2);
      if (application.stage === 'TL_INTERVIEW')
        expect(['SCHEDULED', 'NO_SHOW_CANDIDATE']).toContain(interview.status);
      else expect(interview.status).toBe('CANCELLED');
    }
  });
});
