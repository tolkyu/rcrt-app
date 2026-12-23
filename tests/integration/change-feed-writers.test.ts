import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import { updateCandidateSchema } from '../../lib/schemas/candidate-edit';
import { uploadIntentSchema } from '../../lib/schemas/candidate-file';
import { loadAuthContext } from '../../server/context/request-context';
import {
  ATTACHMENT_BUCKET,
  CV_BUCKET,
} from '../../server/integrations/storage';
import type { RequestContext } from '../../server/context/request-context';
import type { DbExecutor } from '../../server/db';
import * as schema from '../../server/db/schema';
import { createCandidate } from '../../server/services/candidate-create';
import { deleteCandidate } from '../../server/services/candidate-delete';
import { updateCandidate } from '../../server/services/candidate-edit';
import {
  completeUpload,
  createUploadIntent,
  removeCandidateFile,
} from '../../server/services/candidate-file';
import {
  clearFormerEmployee,
  setFormerEmployee,
} from '../../server/services/candidate-flag';
import { removeCandidatePhoto } from '../../server/services/candidate-photo';
import { transferCandidate } from '../../server/services/candidate-transfer';
import { createVacancy } from '../../server/services/vacancy';
import {
  assignVacancyRecruiters,
  claimVacancy,
  unassignVacancyRecruiter,
} from '../../server/services/vacancy-assignment';
import { cloneVacancy } from '../../server/services/vacancy-clone';
import { updateVacancyContent } from '../../server/services/vacancy-content';
import {
  cancelVacancyDraft,
  deleteVacancyDraft,
  patchVacancyDraft,
  publishVacancyDraft,
} from '../../server/services/vacancy-draft';
import { updatePublishedVacancy } from '../../server/services/vacancy-published-edit';
import { requestVacancy } from '../../server/services/vacancy-request';
import { changeVacancyStatus } from '../../server/services/vacancy-status';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import { setVacancyUrgency } from '../../server/services/vacancy-urgency';
import { FakeAuthServer } from '../support/auth-fakes';
import {
  adminDb,
  clock,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';
import { FakeFileStorage } from '../support/file-storage-fake';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase, testDatabaseUrls } from './database';

const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const providerSql = connectTestDatabase(testDatabaseUrls().migration);
let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
beforeAll(async () => {
  jwks = await startJwksFixture();
});
afterAll(async () => {
  await Promise.all([jwks.stop(), providerSql.end(), closeCommitted()]);
});

type World = Awaited<ReturnType<typeof committedWorld>>;
type Role = 'ADMIN' | 'RECRUITER' | 'TEAM_LEAD';

async function addUser(role: Role, verticalId: string) {
  const id = randomUUID();
  const authUserId = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId,
    email: `${id}@fixture.test`,
    fullName: `Стрічка ${role}`,
    activatedAt: now,
  });
  await adminDb.insert(schema.userRole).values({
    userId: id,
    role,
    verticalId: role === 'ADMIN' ? null : verticalId,
  });
  return { id, authUserId };
}

async function actor(
  role: Role,
  verticalId: string,
  user?: { id: string; authUserId: string },
): Promise<RequestContext> {
  const who = user ?? (await addUser(role, verticalId));
  const provider = new FakeAuthServer(jwks, providerSql, clock.now);
  const session = await provider.issueSession(who.authUserId);
  await adminDb.insert(schema.userSession).values({
    userId: who.id,
    sessionId: session.sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
    mfaVerifiedAt: now,
  });
  const identity = {
    authUserId: who.authUserId,
    sessionId: session.sessionId,
    aal: 'aal2',
  } as const;
  return {
    ...contextFor(who.id, verticalId),
    identity,
    auth: await loadAuthContext(runtimeDb, identity, clock),
    mutationId: randomUUID(),
  };
}

const feed = async (entityId: string, db: DbExecutor = adminDb) =>
  (
    await db
      .select()
      .from(schema.changeFeed)
      .where(eq(schema.changeFeed.entityId, entityId))
      .orderBy(asc(schema.changeFeed.id))
  ).map(({ entityType, kind, verticalId, userId, mutationId }) => ({
    entityType,
    kind,
    topic: verticalId ? `vertical:${verticalId}` : `user:${userId}`,
    mutationId,
  }));

function rows(entityType: 'candidate' | 'vacancy', ctx: RequestContext) {
  return (kind: string, topic: string) => ({
    entityType,
    kind,
    topic,
    mutationId: ctx.mutationId,
  });
}

class Rollback extends Error {}

async function rolledBack(
  ctx: RequestContext,
  entityId: string,
  write: (ctx: RequestContext) => Promise<unknown>,
) {
  const before = await feed(entityId);
  let inside = 0;
  await expect(
    runtimeDb.transaction(async (tx) => {
      await write({ ...ctx, db: tx });
      inside = (await feed(entityId, tx)).length;
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
  expect(inside).toBeGreaterThan(before.length);
  expect(await feed(entityId)).toEqual(before);
}

const newCandidate = (world: World, name = 'Оксана Мельничук') =>
  createCandidateSchema.parse({
    verticalId: world.verticalId,
    sourcerId: world.recruiterId,
    fullName: name,
  });

const versionOfCandidate = async (id: string) =>
  (
    await adminDb
      .select({ version: schema.candidate.version })
      .from(schema.candidate)
      .where(eq(schema.candidate.id, id))
  )[0]!.version;

const versionOfVacancy = async (id: string) =>
  (
    await adminDb
      .select({ version: schema.vacancy.version })
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, id))
  )[0]!.version;

describe('change feed rows written by candidate services [ADR-007]', () => {
  it('create: one row on the vertical topic; none on replay or rollback', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const key = randomUUID();
    const body = newCandidate(world);
    const card = await createCandidate(ctx, body, key);
    await createCandidate(ctx, body, key);
    expect(await feed(card.id)).toEqual([
      rows('candidate', ctx)('created', `vertical:${world.verticalId}`),
    ]);
    const before = await adminDb.select().from(schema.changeFeed);
    await expect(
      runtimeDb.transaction(async (tx) => {
        await createCandidate(
          { ...ctx, db: tx },
          newCandidate(world, 'Інша Людина'),
          randomUUID(),
        );
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
    expect(await adminDb.select().from(schema.changeFeed)).toHaveLength(
      before.length,
    );
  });

  it('edit and former-employee flag: one row per real write', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const id = await world.addCandidate();
    const row = rows('candidate', ctx);
    const topic = `vertical:${world.verticalId}`;
    const edit = async (location: string, expectedVersion: number) =>
      updateCandidate(
        ctx,
        id,
        updateCandidateSchema.parse({ location, expectedVersion }),
      );
    await rolledBack(ctx, id, (inner) =>
      updateCandidate(
        inner,
        id,
        updateCandidateSchema.parse({ location: 'Львів', expectedVersion: 1 }),
      ),
    );
    await edit('Київ', 1);
    await edit('Київ', 2);
    await expect(edit('Одеса', 1)).rejects.toMatchObject({ status: 409 });
    expect(await feed(id)).toEqual([row('updated', topic)]);

    const set = async () =>
      setFormerEmployee(ctx, id, {
        leftOn: '2026-10-01',
        expectedVersion: await versionOfCandidate(id),
      });
    const clear = async () =>
      clearFormerEmployee(ctx, id, {
        reason: 'Повернення',
        expectedVersion: await versionOfCandidate(id),
      });
    await set();
    await set();
    await clear();
    await clear();
    const kinds = await adminDb
      .selectDistinct({ kind: schema.changeFeed.kind })
      .from(schema.changeFeed);
    expect(
      kinds.filter(({ kind }) => /flag|former|employee/.test(kind)),
    ).toEqual([]);
    expect(await feed(id)).toEqual([
      row('updated', topic),
      row('updated', topic),
      row('updated', topic),
    ]);
  });

  it('delete: one row; none on replay or rollback', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const id = await world.addCandidate();
    const body = { reason: 'Дубль запису', expectedVersion: 1 };
    await rolledBack(ctx, id, (inner) =>
      deleteCandidate(inner, id, body, randomUUID()),
    );
    const key = randomUUID();
    await deleteCandidate(ctx, id, body, key);
    await deleteCandidate(ctx, id, body, key);
    expect(await feed(id)).toEqual([
      rows('candidate', ctx)('updated', `vertical:${world.verticalId}`),
    ]);
  });

  it('transfer: one row for the source and one for the target vertical', async () => {
    const world = await committedWorld();
    const target = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const id = await world.addCandidate();
    const body = {
      toVerticalId: target.verticalId,
      newOwnerId: target.recruiterId,
      reason: 'Є відповідна вакансія',
      expectedVersion: 1,
    };
    await rolledBack(ctx, id, (inner) =>
      transferCandidate(inner, id, body, randomUUID()),
    );
    const key = randomUUID();
    await transferCandidate(ctx, id, body, key);
    await transferCandidate(ctx, id, body, key);
    expect(await feed(id)).toEqual([
      rows('candidate', ctx)('updated', `vertical:${world.verticalId}`),
      rows('candidate', ctx)('updated', `vertical:${target.verticalId}`),
    ]);
  });

  it('files and photo: rows on complete and remove only', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const id = await world.addCandidate();
    const storage = new FakeFileStorage();
    const changed = rows('candidate', ctx)(
      'files_changed',
      `vertical:${world.verticalId}`,
    );
    const upload = async (purpose: 'cv' | 'attachment', bytes: Uint8Array) => {
      const intent = await createUploadIntent(
        ctx,
        uploadIntentSchema.parse({
          purpose,
          entityType: 'candidate',
          entityId: id,
          filename: 'Резюме.pdf',
          size: bytes.length,
          mime: 'application/pdf',
        }),
        storage,
      );
      const bucket = purpose === 'cv' ? CV_BUCKET : ATTACHMENT_BUCKET;
      storage.put(bucket, `${world.verticalId}/${intent.fileId}`, bytes);
      return intent.fileId;
    };
    const broken = await upload('cv', new TextEncoder().encode('not a pdf'));
    await expect(completeUpload(ctx, broken, storage)).rejects.toMatchObject({
      code: 'FILE_CONTENT_MISMATCH',
    });
    expect(await feed(id)).toEqual([]);

    const cv = await upload('cv', PDF);
    await completeUpload(ctx, cv, storage);
    await expect(completeUpload(ctx, cv, storage)).rejects.toMatchObject({
      code: 'FILE_NOT_PENDING',
    });
    expect(await feed(id)).toEqual([changed]);

    const attachment = await upload('attachment', PDF);
    await completeUpload(ctx, attachment, storage);
    await rolledBack(ctx, id, (inner) =>
      removeCandidateFile(inner, id, attachment),
    );
    await removeCandidateFile(ctx, id, attachment);
    await expect(
      removeCandidateFile(ctx, id, attachment),
    ).rejects.toMatchObject({ code: 'FILE_ALREADY_REMOVED' });
    expect(await feed(id)).toEqual([changed, changed, changed]);

    const jpeg = new Uint8Array(
      await sharp({
        create: { width: 64, height: 64, channels: 3, background: '#336699' },
      })
        .jpeg()
        .toBuffer(),
    );
    const photo = await createUploadIntent(
      ctx,
      uploadIntentSchema.parse({
        purpose: 'photo',
        entityType: 'candidate',
        entityId: id,
        filename: 'фото.jpg',
        size: jpeg.length,
        mime: 'image/jpeg',
        expectedVersion: 1,
      }),
      storage,
    );
    storage.put(
      'photo',
      `${world.verticalId}/${photo.fileId}`,
      jpeg,
      'image/jpeg',
    );
    await completeUpload(ctx, photo.fileId, storage);
    await removeCandidatePhoto(ctx, id, {
      expectedVersion: await versionOfCandidate(id),
    });
    expect(await feed(id)).toEqual(Array.from({ length: 5 }, () => changed));
  });
});

describe('change feed rows written by vacancy services [ADR-007]', () => {
  it('a private draft reaches only its author, publishing reaches the vertical', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const mine = rows('vacancy', ctx);
    const own = mine('draft_changed', `user:${ctx.auth.userId}`);
    const createKey = randomUUID();
    const input = {
      mode: 'DRAFT' as const,
      verticalId: world.verticalId,
      title: 'Чернетка',
      positionId: world.positionId,
    };
    const draft = await createVacancy(ctx, input, createKey);
    await createVacancy(ctx, input, createKey);
    const patch = async (headcount: number) =>
      patchVacancyDraft(ctx, draft.id, {
        headcount,
        expectedVersion: await versionOfVacancy(draft.id),
      });
    await patch(2);
    await patch(2);
    expect(await feed(draft.id)).toEqual([own, own]);

    const key = randomUUID();
    const publish = { expectedVersion: await versionOfVacancy(draft.id) };
    await rolledBack(ctx, draft.id, (inner) =>
      publishVacancyDraft(inner, draft.id, randomUUID(), publish),
    );
    await publishVacancyDraft(ctx, draft.id, key, publish);
    await publishVacancyDraft(ctx, draft.id, key, publish);
    expect(await feed(draft.id)).toEqual([
      own,
      own,
      mine('created', `vertical:${world.verticalId}`),
    ]);
  });

  it('clone, draft cancel and draft delete stay on the author topic', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const own = rows('vacancy', ctx)(
      'draft_changed',
      `user:${ctx.auth.userId}`,
    );
    const key = randomUUID();
    const source = await world.addVacancy();
    const clone = await cloneVacancy(ctx, source, key);
    await cloneVacancy(ctx, source, key);
    expect(await feed(clone.id)).toEqual([own]);
    expect(await feed(source)).toEqual([]);
    await cancelVacancyDraft(ctx, clone.id, { reason: 'Не потрібна' });
    await deleteVacancyDraft(ctx, clone.id);
    expect(await feed(clone.id)).toEqual([own, own, own]);
  });

  it('published create and Team Lead request: vertical topic, none on replay', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const topic = `vertical:${world.verticalId}`;
    const key = randomUUID();
    const input = {
      mode: 'PUBLISH' as const,
      verticalId: world.verticalId,
      title: 'Медіабаєр',
      positionId: world.positionId,
    };
    const open = await createVacancy(ctx, input, key);
    await createVacancy(ctx, input, key);
    expect(await feed(open.id)).toEqual([
      rows('vacancy', ctx)('created', topic),
    ]);

    const lead = await actor('TEAM_LEAD', world.verticalId);
    const requestKey = randomUUID();
    const body = { positionId: world.positionId };
    const requested = await requestVacancy(lead, body, requestKey);
    await requestVacancy(lead, body, requestKey);
    expect(await feed(requested.id)).toEqual([
      rows('vacancy', lead)('created', topic),
    ]);
  });

  it('status, published edit, content and urgency: one row per real change', async () => {
    const world = await committedWorld();
    const ctx = await actor('ADMIN', world.verticalId);
    const id = await world.addVacancy();
    const row = rows('vacancy', ctx);
    const topic = `vertical:${world.verticalId}`;
    const version = () => versionOfVacancy(id);

    await rolledBack(ctx, id, async (inner) =>
      changeVacancyStatus(inner, id, {
        action: 'HOLD',
        expectedVersion: 1,
      }),
    );
    const hold = async () =>
      changeVacancyStatus(ctx, id, {
        action: 'HOLD',
        expectedVersion: await version(),
      });
    await hold();
    await hold();
    const edit = async () =>
      updatePublishedVacancy(ctx, id, {
        headcount: 3,
        expectedVersion: await version(),
      });
    await edit();
    await edit();
    const content = async () =>
      updateVacancyContent(ctx, id, {
        expectedVersion: await version(),
        descriptionDoc: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Опис' }] },
          ],
        },
      });
    await content();
    await content();
    const urgent = async () =>
      setVacancyUrgency(ctx, id, {
        priority: 'URGENT',
        expectedVersion: await version(),
      });
    await urgent();
    await urgent();
    await expect(
      setVacancyUrgency(ctx, id, { priority: 'NORMAL', expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await feed(id)).toEqual([
      row('updated', topic),
      row('updated', topic),
      row('content_changed', topic),
      row('urgency_changed', topic),
    ]);
  });

  it('Team Lead change, claim, assign and unassign: none for a no-op', async () => {
    const world = await committedWorld();
    const admin = await actor('ADMIN', world.verticalId);
    const id = await world.addVacancy();
    const topic = `vertical:${world.verticalId}`;
    const [stored] = await adminDb
      .select({ authUserId: schema.appUser.authUserId })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, world.recruiterId));
    const recruiter = await actor('RECRUITER', world.verticalId, {
      id: world.recruiterId,
      authUserId: stored!.authUserId!,
    });
    await rolledBack(recruiter, id, (inner) => claimVacancy(inner, id, {}));
    await claimVacancy(recruiter, id, {});
    await claimVacancy(recruiter, id, {});

    const second = await addUser('RECRUITER', world.verticalId);
    const assign = async () =>
      assignVacancyRecruiters(admin, id, {
        recruiterIds: [second.id],
        expectedVersion: await versionOfVacancy(id),
      });
    await assign();
    await assign();
    const unassign = async () =>
      unassignVacancyRecruiter(admin, id, second.id, {
        expectedVersion: await versionOfVacancy(id),
      });
    await unassign();
    await unassign();

    const lead = await addUser('TEAM_LEAD', world.verticalId);
    const setLead = async () =>
      setVacancyTeamLead(admin, id, {
        teamLeadId: lead.id,
        expectedVersion: await versionOfVacancy(id),
      });
    await setLead();
    await setLead();

    const team = rows('vacancy', admin);
    expect(await feed(id)).toEqual([
      rows('vacancy', recruiter)('team_changed', topic),
      team('team_changed', topic),
      team('team_changed', topic),
      team('updated', topic),
    ]);
  });
});
