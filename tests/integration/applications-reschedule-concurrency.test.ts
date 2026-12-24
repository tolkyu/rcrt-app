import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { rejectApplication } from '../../server/services/application-close';
import {
  markInterviewNoShow,
  updateTlInterview,
} from '../../server/services/application-interview-change';
import {
  acceptRescheduleCounter,
  confirmReschedule,
  counterReschedule,
  requestReschedule,
} from '../../server/services/application-reschedule';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
} from '../support/committed-world';

const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
const ACTIONS = [
  'INTERVIEW_UPDATE',
  'MARK_NO_SHOW',
  'REQUEST_RESCHEDULE',
  'CONFIRM_RESCHEDULE',
  'COUNTER_PROPOSE',
  'TL_CONFIRM_COUNTER',
];
beforeAll(() => {
  for (const list of lists) list.push(...ACTIONS);
});
afterAll(async () => {
  for (const list of lists)
    for (const action of ACTIONS) list.splice(list.indexOf(action), 1);
  await closeCommitted();
});

const MEET = 'https://meet.google.com/abc-defg-hij';
const HOUR = 3_600_000;
const SLOT = new Date(now.getTime() + 48 * HOUR).toISOString();
const proposal = {
  expectedVersion: 1,
  slots: [{ startsAt: SLOT }],
  comment: 'Інший час, будь ласка',
};

type World = Awaited<ReturnType<typeof committedWorld>>;
type Status = 'PENDING_RECRUITER' | 'PENDING_TL' | null;

const head = (world: World) =>
  contextFor(
    world.headId,
    world.verticalId,
    undefined,
    'HEAD_RECRUITER' as const,
  );

const teamLead = (world: World) => ({
  ...head(world),
  auth: buildAuthContext({
    userId: world.headId as UserId,
    roles: [{ role: 'TEAM_LEAD', verticalId: world.verticalId }],
    aal: 'aal1',
    timezone: 'Europe/Kyiv',
  }),
});

async function interviewing(world: World, status: Status, startsIn: number) {
  const vacancyId = await world.addVacancy();
  const app = await world.addApplication(await world.addCandidate(), vacancyId);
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
  const [interview] = await adminDb
    .insert(schema.interview)
    .values({
      applicationId: app.id,
      kind: 'TL_INTERVIEW',
      status: status ? 'RESCHEDULE_PENDING' : 'SCHEDULED',
      meetUrl: MEET,
      scheduledAt: new Date(now.getTime() + startsIn),
      interviewerId: world.headId,
      createdBy: world.recruiterId,
    })
    .returning({ id: schema.interview.id });
  if (status)
    await adminDb.insert(schema.rescheduleRequest).values({
      interviewId: interview!.id,
      applicationId: app.id,
      requestedBy: world.headId,
      status,
      slots: [{ startsAt: SLOT }],
      counterSlots: status === 'PENDING_TL' ? [{ startsAt: SLOT }] : null,
    });
  return app.id;
}

type Writer = (world: World, applicationId: string) => Promise<unknown>;

const confirm: Writer = (world, id) =>
  confirmReschedule(
    head(world),
    id,
    { expectedVersion: 1, slotIndex: 0 },
    randomUUID(),
  );
const counter: Writer = (world, id) =>
  counterReschedule(head(world), id, proposal, randomUUID());
const request: Writer = (world, id) =>
  requestReschedule(teamLead(world), id, proposal, randomUUID());
const accept: Writer = (world, id) =>
  acceptRescheduleCounter(
    teamLead(world),
    id,
    { expectedVersion: 1, slotIndex: 0 },
    randomUUID(),
  );
const noShow: Writer = (world, id) =>
  markInterviewNoShow(
    head(world),
    id,
    { expectedVersion: 1, who: 'CANDIDATE' },
    randomUUID(),
  );
const reject: Writer = (world, id) =>
  rejectApplication(
    head(world),
    id,
    { expectedVersion: 1, reasonCode: 'DUPLICATE' },
    randomUUID(),
  );
const move: Writer = (world, id) =>
  updateTlInterview(
    head(world),
    id,
    {
      expectedVersion: 1,
      scheduledAt: new Date(now.getTime() + 96 * HOUR).toISOString(),
    },
    randomUUID(),
  );

describe('reschedule writes on separate connections [ADR-025 §8]', () => {
  it.each<[string, Status, number, Writer, Writer]>([
    [
      'a confirmation and a no-show',
      'PENDING_RECRUITER',
      -HOUR,
      confirm,
      noShow,
    ],
    [
      'a confirmation and a rejection',
      'PENDING_RECRUITER',
      HOUR,
      confirm,
      reject,
    ],
    [
      'a counter-proposal and a no-show',
      'PENDING_RECRUITER',
      -HOUR,
      counter,
      noShow,
    ],
    ['a new request and a time change', null, HOUR, request, move],
    ['a new request and a rejection', 'PENDING_TL', HOUR, request, reject],
    ['an accepted counter and a time change', 'PENDING_TL', HOUR, accept, move],
  ])('lets one of %s win', async (_name, status, startsIn, first, second) => {
    const world = await committedWorld();
    await adminDb.insert(schema.userRole).values({
      userId: world.headId,
      role: 'TEAM_LEAD',
      verticalId: world.verticalId,
    });
    for (let round = 0; round < 4; round += 1) {
      const applicationId = await interviewing(world, status, startsIn);
      const results = await Promise.allSettled([
        first(world, applicationId),
        second(world, applicationId),
      ]);
      const lost = results.filter((result) => result.status === 'rejected');
      expect(lost).toHaveLength(1);
      expect(lost[0]!.reason).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      const [application] = await adminDb
        .select({ version: schema.application.version })
        .from(schema.application)
        .where(eq(schema.application.id, applicationId));
      expect(application!.version).toBe(2);
    }
  });
});
