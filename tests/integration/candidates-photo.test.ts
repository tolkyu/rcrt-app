import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import sharp, { type Sharp } from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { PHOTO_MAX_BYTES } from '../../lib/photo-content';
import type { PhotoIntentInput } from '../../lib/schemas/candidate-file';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  StorageUnavailableError,
  ValidationError,
} from '../../server/http/errors';
import * as image from '../../server/integrations/image';
import {
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import {
  completeUpload,
  createUploadIntent,
  issueFileUrl,
} from '../../server/services/candidate-file';
import { getCandidateCard } from '../../server/services/candidate-card';
import { removeCandidatePhoto } from '../../server/services/candidate-photo';
import { FakeFileStorage } from '../support/file-storage-fake';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const appDb = () => drizzle(db.runtime, { schema });
const adminDb = () => drizzle(db.admin, { schema });
const G = DEMO_VERTICALS.gambling;
const BASE = new Date(FIXED_CLOCK_ISO);
const userId = (email: string) => demoId(`user:${email}`);

const ADMIN = 'admin@demo';
const HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const RECC = 'recruiter.crypto@demo';
const HEAD_HR = 'head.hr@demo';
const HR = 'hr@demo';
const VASYL = 'vasyl.tl@demo';
const TARAS = 'taras.tl@demo';
const TL_CRYPTO = 'tl.crypto@demo';
const FINANCE = 'finance@demo';
const IHOR = demoCandidateId('ihor-bondarenko');
const SECRET_EXIF = 'SECRET-CAMERA-OWNER';

function context(email: string, now: Date = BASE): RequestContext {
  const roles = DEMO_USERS.find((u) => u.email === email)!.roles;
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    auth: buildAuthContext({
      userId: userId(email) as UserId,
      roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: appDb(),
    clock: fixedClock(now),
  };
}

const solid = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: '#336699' },
  });
const tagged = { orientation: 6, exif: { IFD0: { Copyright: SECRET_EXIF } } };
const asBytes = async (pipeline: Sharp) =>
  new Uint8Array(await pipeline.toBuffer());

let JPEG: Uint8Array;
let PNG: Uint8Array;
let WEBP: Uint8Array;
let BIG_JPEG: Uint8Array;
let HUGE_PNG: Uint8Array;
const GIF = new TextEncoder().encode('GIF89a\u0001\u0000\u0001\u0000');
const BROKEN_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 9, 9, 9, 9,
]);

let storage: FakeFileStorage;
let intentWindow = 0;
let completeWindow = 0;
const nextIntentTime = () =>
  new Date(BASE.getTime() + 86_400_000 + (intentWindow += 1) * 60_000);
const nextCompleteTime = () =>
  new Date(BASE.getTime() + 172_800_000 + (completeWindow += 1) * 60_000);
const keyOf = (fileId: string) => `${G}/${fileId}`;
const objectOf = (fileId: string) => `photo/${keyOf(fileId)}`;

const photoBody = (
  candidateId: string,
  over: Partial<PhotoIntentInput> = {},
): PhotoIntentInput => ({
  purpose: 'photo',
  entityType: 'candidate',
  entityId: candidateId,
  filename: 'Олена Шевчук.jpg',
  size: JPEG.length,
  mime: 'image/jpeg',
  expectedVersion: 1,
  ...over,
});

async function newCandidate(
  over: Partial<typeof schema.candidate.$inferInsert> = {},
) {
  const name = `Фікстура ${randomUUID()}`;
  const [row] = await adminDb()
    .insert(schema.candidate)
    .values({
      verticalId: G,
      fullName: name,
      searchName: name.toLowerCase(),
      sourcerId: userId(REC1),
      ownerId: userId(REC1),
      sourcerSince: BASE,
      lastActivityAt: BASE,
      sourceChannel: 'OTHER',
      ...over,
    })
    .returning({ id: schema.candidate.id });
  return row!.id;
}

async function uploaded(
  email: string,
  candidateId: string,
  bytes: Uint8Array = JPEG,
  over: Partial<PhotoIntentInput> = {},
) {
  const intent = await createUploadIntent(
    context(email, nextIntentTime()),
    photoBody(candidateId, { size: bytes.length, ...over }),
    storage,
  );
  storage.put('photo', keyOf(intent.fileId), bytes, 'image/jpeg');
  return intent.fileId;
}

const fileRow = async (fileId: string) =>
  (
    await adminDb()
      .select()
      .from(schema.fileObject)
      .where(eq(schema.fileObject.id, fileId))
  )[0];
const fileCount = async () =>
  (await adminDb().select().from(schema.fileObject)).length;
const candidateRow = async (candidateId: string) =>
  (
    await adminDb()
      .select()
      .from(schema.candidate)
      .where(eq(schema.candidate.id, candidateId))
  )[0]!;
const eventsOf = (candidateId: string, type: string) =>
  adminDb()
    .select()
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.candidateId, candidateId),
        eq(schema.entityEvent.type, type as 'candidate.photo_set'),
      ),
    )
    .orderBy(asc(schema.entityEvent.id));
const auditOf = (action: string, candidateId?: string) =>
  adminDb()
    .select()
    .from(schema.auditLog)
    .where(
      candidateId
        ? and(
            eq(schema.auditLog.action, action),
            eq(schema.auditLog.candidateId, candidateId),
          )
        : eq(schema.auditLog.action, action),
    )
    .orderBy(asc(schema.auditLog.id));

async function readyPhoto(candidateId: string, attach = true) {
  const fileId = randomUUID();
  storage.put('photo', keyOf(fileId), JPEG, 'image/jpeg');
  await adminDb()
    .insert(schema.fileObject)
    .values({
      id: fileId,
      bucket: 'photo',
      storageKey: keyOf(fileId),
      verticalId: G,
      ownerType: 'candidate',
      ownerId: candidateId,
      status: 'READY',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(JPEG.length),
      uploadedBy: userId(REC1),
      completedAt: BASE,
    });
  if (attach)
    await adminDb()
      .update(schema.candidate)
      .set({ photoFileId: fileId })
      .where(eq(schema.candidate.id, candidateId));
  return fileId;
}

async function applicationOnlyRecruiterCandidate() {
  const candidateId = await newCandidate();
  const [position] = await adminDb()
    .insert(schema.position)
    .values({
      verticalId: G,
      name: `Позиція ${randomUUID()}`,
      nameKey: randomUUID(),
      createdBy: userId(ADMIN),
    })
    .returning({ id: schema.position.id });
  const [vacancy] = await adminDb()
    .insert(schema.vacancy)
    .values({
      verticalId: G,
      positionId: position!.id,
      title: `Вакансія ${randomUUID()}`,
      status: 'OPEN',
      openedAt: BASE,
      createdBy: userId(ADMIN),
      recruiterInitiated: true,
    })
    .returning({ id: schema.vacancy.id });
  await adminDb()
    .insert(schema.application)
    .values({
      candidateId,
      vacancyId: vacancy!.id,
      verticalId: G,
      positionId: position!.id,
      stage: 'NEW',
      maxStageReached: 1,
      ownerId: userId(REC2),
      sourcerId: userId(REC1),
      sourceType: 'DIRECT',
      stageEnteredAt: BASE,
      lastActivityAt: BASE,
    });
  return candidateId;
}

const bumpVersion = (candidateId: string) =>
  adminDb()
    .update(schema.candidate)
    .set({ version: 2, updatedAt: BASE })
    .where(eq(schema.candidate.id, candidateId));

beforeAll(async () => {
  [JPEG, PNG, WEBP, BIG_JPEG, HUGE_PNG] = await Promise.all([
    asBytes(solid(200, 100).withMetadata(tagged).jpeg()),
    asBytes(solid(120, 120).png()),
    asBytes(solid(120, 120).webp()),
    asBytes(solid(3000, 1500).withMetadata(tagged).jpeg()),
    asBytes(
      sharp({
        create: {
          width: 8001,
          height: 5000,
          channels: 3,
          background: '#000000',
        },
      }).png({ compressionLevel: 9 }),
    ),
  ]);
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await allowHandMadeApplications(db.admin);
  storage = new FakeFileStorage();
}, 120_000);
afterAll(() => db.drop());

describe('photo upload intent [STORY-CAND-01-4, D57, D141, D159]', () => {
  it('stores a pending photo row bound to the candidate version, with no name', async () => {
    const candidateId = await newCandidate();
    const result = await createUploadIntent(
      context(REC1),
      photoBody(candidateId),
      storage,
    );
    expect(result).toEqual({
      fileId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      uploadUrl: `https://storage.test/upload/photo/${G}/${result.fileId}?token=upload-secret`,
      contentType: 'image/jpeg',
    });
    expect(await fileRow(result.fileId)).toMatchObject({
      bucket: 'photo',
      storageKey: keyOf(result.fileId),
      verticalId: G,
      ownerType: 'candidate',
      ownerId: candidateId,
      status: 'PENDING',
      originalFilename: null,
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(JPEG.length),
      expectedVersion: 1,
      uploadedBy: userId(REC1),
    });
    expect(await eventsOf(candidateId, 'candidate.photo_set')).toHaveLength(0);
    expect((await candidateRow(candidateId)).photoFileId).toBeNull();
  });

  it.each([ADMIN, HEAD, REC1])('lets %s ask for an intent', async (email) => {
    const candidateId = await newCandidate();
    const result = await createUploadIntent(
      context(email, nextIntentTime()),
      photoBody(candidateId),
      storage,
    );
    expect((await fileRow(result.fileId))?.uploadedBy).toBe(userId(email));
  });

  it.each([
    ['photo.jpg', 'image/jpeg'],
    ['photo.jpeg', 'image/jpeg'],
    ['PHOTO.PNG', 'image/png'],
    ['photo.webp', 'image/webp'],
  ])('accepts %s as %s', async (filename, mime) => {
    const candidateId = await newCandidate();
    await expect(
      createUploadIntent(
        context(REC1, nextIntentTime()),
        photoBody(candidateId, { filename, mime }),
        storage,
      ),
    ).resolves.toMatchObject({ contentType: mime });
  });

  it('accepts exactly 2 MiB', async () => {
    const candidateId = await newCandidate();
    await expect(
      createUploadIntent(
        context(REC1, nextIntentTime()),
        photoBody(candidateId, { size: PHOTO_MAX_BYTES }),
        storage,
      ),
    ).resolves.toBeDefined();
  });

  it.each([
    ['a GIF', { filename: 'a.gif', mime: 'image/gif' }, 'body.filename'],
    ['an SVG', { filename: 'a.svg', mime: 'image/svg+xml' }, 'body.filename'],
    ['a HEIC', { filename: 'a.heic', mime: 'image/heic' }, 'body.filename'],
    ['a name without extension', { filename: 'photo' }, 'body.filename'],
    [
      'a PNG type under a JPEG extension',
      { filename: 'a.jpg', mime: 'image/png' },
      'body.mime',
    ],
    ['a file over 2 MiB', { size: PHOTO_MAX_BYTES + 1 }, 'body.size'],
  ])('refuses %s with a field error', async (_name, over, path) => {
    const candidateId = await newCandidate();
    const before = await fileCount();
    const error = await createUploadIntent(
      context(REC1, nextIntentTime()),
      photoBody(candidateId, over),
      storage,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).errors.map((e) => e.path)).toEqual([
      path,
    ]);
    expect(await fileCount()).toBe(before);
  });

  it('reports the exact codes of each field error', async () => {
    const candidateId = await newCandidate();
    const codes = async (over: Partial<PhotoIntentInput>) =>
      (
        (await createUploadIntent(
          context(REC1, nextIntentTime()),
          photoBody(candidateId, over),
          storage,
        ).catch((caught: unknown) => caught)) as ValidationError
      ).errors;
    expect(await codes({ filename: 'a.gif', mime: 'image/gif' })).toEqual([
      { path: 'body.filename', code: 'type_not_allowed' },
    ]);
    expect(await codes({ mime: 'image/png' })).toEqual([
      { path: 'body.mime', code: 'mime_mismatch' },
    ]);
    expect(await codes({ size: PHOTO_MAX_BYTES + 1 })).toEqual([
      { path: 'body.size', code: 'too_large' },
    ]);
  });

  it.each([HEAD_HR, HR, VASYL, TARAS, TL_CRYPTO, FINANCE])(
    'refuses %s with 403 and writes nothing',
    async (email) => {
      const candidateId = await newCandidate();
      const before = await fileCount();
      await expect(
        createUploadIntent(
          context(email, nextIntentTime()),
          photoBody(candidateId),
          storage,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      expect(await fileCount()).toBe(before);
    },
  );

  it.each([
    ['another recruiter of the same vertical', REC2],
    ['a recruiter of another vertical', RECC],
  ])('answers 404 to %s', async (_name, email) => {
    const candidateId = await newCandidate();
    const before = await fileCount();
    await expect(
      createUploadIntent(
        context(email, nextIntentTime()),
        photoBody(candidateId),
        storage,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await fileCount()).toBe(before);
  });

  it('answers 404 for an unknown and a deleted candidate', async () => {
    const deleted = await newCandidate({
      deletedAt: BASE,
      deletedBy: userId(ADMIN),
      deleteReason: 'Дублікат',
    });
    for (const id of [randomUUID(), deleted])
      await expect(
        createUploadIntent(
          context(ADMIN, nextIntentTime()),
          photoBody(id),
          storage,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a recruiter who only owns an application on the candidate with 403 (D159)', async () => {
    const candidateId = await applicationOnlyRecruiterCandidate();
    const before = await fileCount();
    await expect(
      createUploadIntent(
        context(REC2, nextIntentTime()),
        photoBody(candidateId),
        storage,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await fileCount()).toBe(before);
  });

  it('answers 409 STALE_STATE when the candidate version moved on', async () => {
    const candidateId = await newCandidate();
    const before = await fileCount();
    await expect(
      createUploadIntent(
        context(REC1, nextIntentTime()),
        photoBody(candidateId, { expectedVersion: 7 }),
        storage,
      ),
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
    expect(await fileCount()).toBe(before);
  });

  it('refuses the 21st intent of one user inside a minute with 429', async () => {
    const candidateId = await newCandidate();
    const at = new Date(BASE.getTime() + 400 * 86_400_000);
    const ask = () =>
      createUploadIntent(context(REC1, at), photoBody(candidateId), storage);
    for (let i = 0; i < 20; i += 1) await ask();
    await expect(ask()).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('photo complete [STORY-CAND-01-4, D57, ADR-021 §Photo, R-3, R-4]', () => {
  it('re-encodes the upload, links the clean copy and bumps the candidate version', async () => {
    storage = new FakeFileStorage();
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const at = nextCompleteTime();
    const result = await completeUpload(context(REC1, at), fileId, storage);
    expect(result).toEqual({
      fileId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      kind: 'PHOTO',
      candidateVersion: 2,
    });
    const cleanId = result.fileId;
    expect(cleanId).not.toBe(fileId);
    const clean = await fileRow(cleanId);
    expect(clean).toMatchObject({
      bucket: 'photo',
      storageKey: keyOf(cleanId),
      status: 'READY',
      mimeType: 'image/jpeg',
      originalFilename: null,
      uploadedBy: userId(REC1),
      completedAt: at,
    });
    expect(clean!.sizeBytes).toBe(
      BigInt(storage.objects.get(objectOf(cleanId))!.length),
    );
    expect(await fileRow(fileId)).toMatchObject({
      status: 'PURGED',
      originalFilename: null,
      etag: null,
      purgedAt: at,
      storageDeletedAt: null,
    });
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: cleanId,
      version: 2,
    });
    expect(storage.uploaded).toEqual([
      {
        key: objectOf(cleanId),
        contentType: 'image/jpeg',
        cacheSeconds: 60,
      },
    ]);
    expect(storage.removed).toEqual([]);
    expect(storage.objects.has(objectOf(fileId))).toBe(true);
  });

  it('drops the EXIF block, applies the orientation and limits the size', async () => {
    storage = new FakeFileStorage();
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const { fileId: cleanId } = await completeUpload(
      context(REC1, nextCompleteTime()),
      fileId,
      storage,
    );
    const stored = storage.objects.get(objectOf(cleanId))!;
    const meta = await sharp(stored).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 100, height: 200 });
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(Buffer.from(stored).includes(SECRET_EXIF)).toBe(false);

    const bigId = await uploaded(REC1, await newCandidate(), BIG_JPEG);
    const big = await completeUpload(
      context(REC1, nextCompleteTime()),
      bigId,
      storage,
    );
    const bigMeta = await sharp(
      storage.objects.get(objectOf(big.fileId))!,
    ).metadata();
    expect(bigMeta).toMatchObject({ width: 512, height: 1024 });
  });

  it.each([
    ['PNG', () => PNG, 'image/png', 'png'],
    ['WebP', () => WEBP, 'image/webp', 'webp'],
  ])('keeps the %s format', async (_name, bytes, mime, format) => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId, bytes(), {
      filename: `p.${format}`,
      mime,
    });
    const { fileId: cleanId } = await completeUpload(
      context(REC1, nextCompleteTime()),
      fileId,
      storage,
    );
    expect(await fileRow(cleanId)).toMatchObject({ mimeType: mime });
    expect(
      (await sharp(storage.objects.get(objectOf(cleanId))!).metadata()).format,
    ).toBe(format);
  });

  it('writes the event and the audit row without any file detail', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const { fileId: cleanId } = await completeUpload(
      context(REC1, nextCompleteTime()),
      fileId,
      storage,
    );
    const [event] = await eventsOf(candidateId, 'candidate.photo_set');
    expect(event).toMatchObject({
      type: 'candidate.photo_set',
      actorId: userId(REC1),
      verticalId: G,
      subjectType: 'file_object',
      subjectId: cleanId,
      payload: { v: 1 },
    });
    const pii = await adminDb()
      .select()
      .from(schema.entityEventPii)
      .where(eq(schema.entityEventPii.eventId, event!.id));
    expect(pii).toHaveLength(0);
    const [audit] = await auditOf('candidate.photo_set', candidateId);
    expect(audit).toMatchObject({
      actorId: userId(REC1),
      entityType: 'file_object',
      entityId: cleanId,
      details: {
        sizeBytes: storage.objects.get(objectOf(cleanId))!.length,
        replaced: false,
      },
    });
    expect(
      JSON.stringify([event, audit], (_key, v: unknown) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    ).not.toContain('Шевчук');
  });

  it('replaces the current photo and queues the old one for removal', async () => {
    const candidateId = await newCandidate();
    const first = await completeUpload(
      context(REC1, nextCompleteTime()),
      await uploaded(REC1, candidateId),
      storage,
    );
    const second = await completeUpload(
      context(REC1, nextCompleteTime()),
      await uploaded(REC1, candidateId, JPEG, { expectedVersion: 2 }),
      storage,
    );
    expect(second).toMatchObject({ kind: 'PHOTO', candidateVersion: 3 });
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: second.fileId,
      version: 3,
    });
    expect(await fileRow(first.fileId)).toMatchObject({
      status: 'PURGED',
      storageDeletedAt: null,
    });
    expect(await fileRow(second.fileId)).toMatchObject({ status: 'READY' });
    const [, replacement] = await auditOf('candidate.photo_set', candidateId);
    expect(replacement).toMatchObject({
      entityId: second.fileId,
      details: { replaced: true },
    });
    expect(await eventsOf(candidateId, 'candidate.photo_set')).toHaveLength(2);
  });

  it('lets the Head Recruiter and the Admin complete their own uploads', async () => {
    for (const email of [HEAD, ADMIN]) {
      const candidateId = await newCandidate();
      const result = await completeUpload(
        context(email, nextCompleteTime()),
        await uploaded(email, candidateId),
        storage,
      );
      expect(result.kind).toBe('PHOTO');
    }
  });

  describe.each([
    ['a GIF declared as JPEG', () => GIF, 'content_mismatch'],
    ['a PNG declared as JPEG', () => PNG, 'content_mismatch'],
    ['a truncated JPEG', () => BROKEN_JPEG, 'image_invalid'],
    ['an image over 40 megapixels', () => HUGE_PNG, 'image_invalid'],
  ])('refuses %s', (_name, bytes, reason) => {
    it('removes the object and leaves the candidate unchanged', async () => {
      const candidateId = await newCandidate();
      const content = bytes();
      const type = content === HUGE_PNG ? 'image/png' : 'image/jpeg';
      const fileId = await uploaded(REC1, candidateId, content, {
        filename: type === 'image/png' ? 'a.png' : 'a.jpg',
        mime: type,
      });
      const error = await completeUpload(
        context(REC1, nextCompleteTime()),
        fileId,
        storage,
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error).toMatchObject({
        code: 'FILE_CONTENT_MISMATCH',
        errors: [{ path: 'file', code: reason }],
      });
      expect(await fileRow(fileId)).toMatchObject({ status: 'REJECTED' });
      expect(storage.objects.has(objectOf(fileId))).toBe(false);
      expect(await candidateRow(candidateId)).toMatchObject({
        photoFileId: null,
        version: 1,
      });
      const [audit] = await auditOf('candidate.file_rejected', candidateId);
      expect(audit).toMatchObject({
        entityId: fileId,
        details: { reason },
      });
    });
  });

  it('refuses an object whose real size differs from the declared size', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId, JPEG, {
      size: JPEG.length + 5,
    });
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toMatchObject({
      code: 'FILE_CONTENT_MISMATCH',
      errors: [{ path: 'file', code: 'content_mismatch' }],
    });
    expect(storage.objects.has(objectOf(fileId))).toBe(false);
    expect(await fileRow(fileId)).toMatchObject({ status: 'REJECTED' });
  });

  it('refuses a re-encoded copy over 2 MiB', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const spy = vi.spyOn(image, 'reencodePhoto').mockResolvedValueOnce({
      bytes: new Uint8Array(PHOTO_MAX_BYTES + 1),
      mime: 'image/jpeg',
    });
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toMatchObject({ errors: [{ path: 'file', code: 'too_large' }] });
    spy.mockRestore();
    expect(await fileRow(fileId)).toMatchObject({ status: 'REJECTED' });
    expect((await candidateRow(candidateId)).photoFileId).toBeNull();
  });

  it('answers 409 STALE_STATE and removes the upload when the version moved before complete', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await bumpVersion(candidateId);
    const before = await fileCount();
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
    expect(await fileRow(fileId)).toMatchObject({ status: 'REJECTED' });
    expect(storage.objects.has(objectOf(fileId))).toBe(false);
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: null,
      version: 2,
    });
    expect(await fileCount()).toBe(before);
    const [audit] = await auditOf('candidate.file_rejected', candidateId);
    expect(audit).toMatchObject({ details: { reason: 'stale_version' } });
  });

  it('keeps the clean object when the commit outcome is unknown and the photo is live', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const ctx = context(REC1, nextCompleteTime());
    const real = ctx.db;
    const lostAck: RequestContext = {
      ...ctx,
      db: new Proxy(real, {
        get: (target, property, receiver) =>
          property === 'transaction'
            ? async (run: Parameters<typeof target.transaction>[0]) => {
                await target.transaction(run);
                throw new Error('connection lost');
              }
            : Reflect.get(target, property, receiver),
      }),
    };
    await expect(completeUpload(lostAck, fileId, storage)).rejects.toThrow(
      'connection lost',
    );
    const row = await candidateRow(candidateId);
    expect(row.photoFileId).not.toBeNull();
    expect(storage.objects.has(objectOf(row.photoFileId!))).toBe(true);
    expect(await fileRow(row.photoFileId!)).toMatchObject({ status: 'READY' });
  });

  it('removes both files when the version moves while the upload is being checked', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const before = await fileCount();
    const uploadsBefore = storage.uploaded.length;
    const download = storage.download.bind(storage);
    const spy = vi
      .spyOn(storage, 'download')
      .mockImplementationOnce(async (...args) => {
        await bumpVersion(candidateId);
        return download(...args);
      });
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
    spy.mockRestore();
    expect(await fileRow(fileId)).toMatchObject({ status: 'REJECTED' });
    expect(storage.objects.has(objectOf(fileId))).toBe(false);
    expect(storage.uploaded).toHaveLength(uploadsBefore);
    expect(await fileCount()).toBe(before);
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: null,
      version: 2,
    });
  });

  it('answers 503 and changes nothing when storing the clean copy fails', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const before = await fileCount();
    storage.failUploads = true;
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toBeInstanceOf(StorageUnavailableError);
    storage.failUploads = false;
    expect(await fileRow(fileId)).toMatchObject({ status: 'PENDING' });
    expect(await fileCount()).toBe(before);
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: null,
      version: 1,
    });
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).resolves.toMatchObject({ kind: 'PHOTO' });
  });

  it('answers 503 and keeps the row pending when reading the upload fails', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    storage.failReads = true;
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toBeInstanceOf(StorageUnavailableError);
    storage.failReads = false;
    expect(await fileRow(fileId)).toMatchObject({ status: 'PENDING' });
  });

  it('answers 409 and keeps the row pending while no object has arrived', async () => {
    const candidateId = await newCandidate();
    const intent = await createUploadIntent(
      context(REC1, nextIntentTime()),
      photoBody(candidateId),
      storage,
    );
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), intent.fileId, storage),
    ).rejects.toMatchObject({ code: 'UPLOAD_MISSING' });
    expect(await fileRow(intent.fileId)).toMatchObject({ status: 'PENDING' });
  });

  it('answers 409 to a replay of a finished upload and links nothing twice', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await completeUpload(context(REC1, nextCompleteTime()), fileId, storage);
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toMatchObject({ code: 'FILE_NOT_PENDING' });
    expect((await candidateRow(candidateId)).version).toBe(2);
    expect(await eventsOf(candidateId, 'candidate.photo_set')).toHaveLength(1);
  });

  it('lets only one of two simultaneous completes win', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const results = await Promise.allSettled([
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected');
    expect(lost).toMatchObject({ reason: expect.any(ConflictError) });
    expect(await candidateRow(candidateId)).toMatchObject({ version: 2 });
    expect(await eventsOf(candidateId, 'candidate.photo_set')).toHaveLength(1);
  });

  it('answers 404 to another user, even one who may edit the candidate', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await expect(
      completeUpload(context(HEAD, nextCompleteTime()), fileId, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a user without the update right, even for a row they own', async () => {
    const candidateId = await newCandidate();
    const fileId = randomUUID();
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: fileId,
        bucket: 'photo',
        storageKey: keyOf(fileId),
        verticalId: G,
        ownerType: 'candidate',
        ownerId: candidateId,
        mimeType: 'image/jpeg',
        sizeBytes: BigInt(JPEG.length),
        expectedVersion: 1,
        uploadedBy: userId(HR),
      });
    storage.put('photo', keyOf(fileId), JPEG);
    await expect(
      completeUpload(context(HR, nextCompleteTime()), fileId, storage),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await fileRow(fileId)).toMatchObject({ status: 'PENDING' });
  });

  it('refuses a recruiter who only owns an application on the candidate with 403 (D159)', async () => {
    const candidateId = await applicationOnlyRecruiterCandidate();
    const fileId = randomUUID();
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: fileId,
        bucket: 'photo',
        storageKey: keyOf(fileId),
        verticalId: G,
        ownerType: 'candidate',
        ownerId: candidateId,
        mimeType: 'image/jpeg',
        sizeBytes: BigInt(JPEG.length),
        expectedVersion: 1,
        uploadedBy: userId(REC2),
      });
    storage.put('photo', keyOf(fileId), JPEG);
    await expect(
      completeUpload(context(REC2, nextCompleteTime()), fileId, storage),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect((await candidateRow(candidateId)).photoFileId).toBeNull();
  });

  it('answers 404 once the candidate is no longer open to the uploader', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await adminDb()
      .update(schema.candidate)
      .set({
        deletedAt: BASE,
        deletedBy: userId(ADMIN),
        deleteReason: 'Дублікат',
      })
      .where(eq(schema.candidate.id, candidateId));
    await expect(
      completeUpload(context(REC1, nextCompleteTime()), fileId, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('photo signed read URL [STORY-CAND-01-4, D141, B-7]', () => {
  let ihorPhoto: string;
  let ownPhoto: string;
  beforeAll(async () => {
    storage = new FakeFileStorage();
    ihorPhoto = await readyPhoto(IHOR);
    ownPhoto = await readyPhoto(await newCandidate());
  });

  const inMinute = (n: number) =>
    new Date(BASE.getTime() + 600 * 86_400_000 + n * 60_000);
  const inline = { disposition: 'inline' } as const;

  it('mints a 60 s inline URL and writes no audit row', async () => {
    storage.issued.length = 0;
    const result = await issueFileUrl(
      context(REC1, inMinute(1)),
      ownPhoto,
      inline,
      storage,
    );
    expect(result).toEqual({
      url: `https://storage.test/read/photo/${keyOf(ownPhoto)}?token=read-secret`,
      expiresAt: new Date(inMinute(1).getTime() + 60_000).toISOString(),
      disposition: 'inline',
      scanned: false,
    });
    expect(storage.issued).toEqual([
      { key: objectOf(ownPhoto), ttlSeconds: 60, download: undefined },
    ]);
    expect(await auditOf('candidate.file_url_issued')).toHaveLength(0);
    expect(await auditOf('candidate.photo_url_limited')).toHaveLength(0);
  });

  it.each([ADMIN, HEAD, REC1, HEAD_HR, HR, VASYL])(
    'lets %s see the photo of a candidate they may open',
    async (email) => {
      await expect(
        issueFileUrl(context(email, inMinute(2)), ihorPhoto, inline, storage),
      ).resolves.toMatchObject({ scanned: false });
    },
  );

  it.each([
    ['a Team Lead of another vertical', TL_CRYPTO],
    ['a Team Lead the candidate was not submitted to', TARAS],
    ['a recruiter of another vertical', RECC],
    ['Finance', FINANCE],
    ['another recruiter of the vertical', REC2],
  ])('answers 404 to %s', async (_name, email) => {
    await expect(
      issueFileUrl(context(email, inMinute(3)), ownPhoto, inline, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers 404 for a replaced photo, a pending one, an unknown id and a deleted candidate', async () => {
    const candidateId = await newCandidate();
    const old = await readyPhoto(candidateId);
    const pending = await uploaded(REC1, candidateId);
    await completeUpload(
      context(REC1, nextCompleteTime()),
      await uploaded(REC1, candidateId, JPEG, { expectedVersion: 1 }),
      storage,
    );
    const goneCandidate = await newCandidate();
    const gone = await readyPhoto(goneCandidate);
    await adminDb()
      .update(schema.candidate)
      .set({
        deletedAt: BASE,
        deletedBy: userId(ADMIN),
        deleteReason: 'Дублікат',
      })
      .where(eq(schema.candidate.id, goneCandidate));
    for (const id of [old, pending, randomUUID(), gone])
      await expect(
        issueFileUrl(context(REC1, inMinute(4)), id, inline, storage),
      ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('judges the candidate current vertical, not the vertical the file was uploaded to', async () => {
    const candidateId = await newCandidate({
      verticalId: DEMO_VERTICALS.crypto,
    });
    const fileId = randomUUID();
    storage.put('photo', keyOf(fileId), JPEG);
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: fileId,
        bucket: 'photo',
        storageKey: keyOf(fileId),
        verticalId: G,
        ownerType: 'candidate',
        ownerId: candidateId,
        status: 'READY',
        mimeType: 'image/jpeg',
        sizeBytes: BigInt(JPEG.length),
        uploadedBy: userId(REC1),
        completedAt: BASE,
      });
    await adminDb()
      .update(schema.candidate)
      .set({ photoFileId: fileId })
      .where(eq(schema.candidate.id, candidateId));
    await expect(
      issueFileUrl(context(ADMIN, inMinute(5)), fileId, inline, storage),
    ).resolves.toMatchObject({ disposition: 'inline' });
    await expect(
      issueFileUrl(context(HEAD, inMinute(5)), fileId, inline, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      issueFileUrl(context(RECC, inMinute(5)), fileId, inline, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses the 61st photo URL of a minute with 429 and writes one denied audit row', async () => {
    const at = inMinute(10);
    const ask = () =>
      issueFileUrl(context(HEAD_HR, at), ihorPhoto, inline, storage);
    for (let i = 0; i < 60; i += 1) await ask();
    await expect(ask()).rejects.toBeInstanceOf(RateLimitedError);
    await expect(ask()).rejects.toBeInstanceOf(RateLimitedError);
    const rows = await auditOf('candidate.photo_url_limited');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: userId(HEAD_HR),
      result: 'DENIED',
      entityType: null,
      entityId: null,
      candidateId: null,
      details: { limit: 60 },
    });
  });

  it('does not spend the CV URL budget on photos', async () => {
    const at = inMinute(20);
    for (let i = 0; i < 60; i += 1)
      await issueFileUrl(context(VASYL, at), ihorPhoto, inline, storage);
    const cv = randomUUID();
    storage.put('cv', keyOf(cv), new TextEncoder().encode('%PDF-1.7'));
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: cv,
        bucket: 'cv',
        storageKey: keyOf(cv),
        verticalId: G,
        ownerType: 'candidate',
        ownerId: IHOR,
        status: 'READY',
        originalFilename: 'cv.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 8n,
        etag: storage.etagOf('cv', keyOf(cv)),
        uploadedBy: userId(REC1),
        completedAt: BASE,
      });
    await adminDb()
      .insert(schema.candidateFile)
      .values({
        candidateId: IHOR,
        fileObjectId: cv,
        kind: 'CV',
        version: 1,
        createdBy: userId(REC1),
      });
    await expect(
      issueFileUrl(
        context(VASYL, at),
        cv,
        { disposition: 'attachment' },
        storage,
      ),
    ).resolves.toMatchObject({ scanned: false });
  });
});

describe('photo removal [STORY-CAND-01-4, D141, D159]', () => {
  const remove = (
    email: string,
    candidateId: string,
    expectedVersion: number,
  ) =>
    removeCandidatePhoto(context(email, nextCompleteTime()), candidateId, {
      expectedVersion,
    });

  async function withPhoto(owner = REC1) {
    const candidateId = await newCandidate();
    const photo = await completeUpload(
      context(owner, nextCompleteTime()),
      await uploaded(owner, candidateId),
      storage,
    );
    return { candidateId, photo };
  }

  it('unlinks the photo, queues the object and returns the card at the next version', async () => {
    storage = new FakeFileStorage();
    const { candidateId, photo } = await withPhoto();
    const card = await remove(REC1, candidateId, 2);
    expect(card).toMatchObject({ id: candidateId, version: 3 });
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: null,
      version: 3,
    });
    expect(await fileRow(photo.fileId)).toMatchObject({
      status: 'PURGED',
      storageDeletedAt: null,
    });
    const [event] = await eventsOf(candidateId, 'candidate.photo_removed');
    expect(event).toMatchObject({
      type: 'candidate.photo_removed',
      actorId: userId(REC1),
      subjectType: 'file_object',
      subjectId: photo.fileId,
      payload: { v: 1 },
    });
    const [audit] = await auditOf('candidate.photo_removed', candidateId);
    expect(audit).toMatchObject({
      entityType: 'file_object',
      entityId: photo.fileId,
      details: null,
    });
  });

  it.each([ADMIN, HEAD])('lets %s remove a photo', async (email) => {
    const { candidateId } = await withPhoto();
    await expect(remove(email, candidateId, 2)).resolves.toMatchObject({
      version: 3,
    });
  });

  it('answers 409 STALE_STATE and keeps the photo when the version differs', async () => {
    const { candidateId, photo } = await withPhoto();
    await expect(remove(REC1, candidateId, 1)).rejects.toMatchObject({
      code: 'STALE_STATE',
    });
    expect(await candidateRow(candidateId)).toMatchObject({
      photoFileId: photo.fileId,
      version: 2,
    });
  });

  it('answers 409 PHOTO_NOT_SET for a candidate without a photo', async () => {
    const candidateId = await newCandidate();
    await expect(remove(REC1, candidateId, 1)).rejects.toMatchObject({
      code: 'PHOTO_NOT_SET',
    });
    expect((await candidateRow(candidateId)).version).toBe(1);
  });

  it.each([HEAD_HR, HR, VASYL, FINANCE])(
    'refuses %s with 403',
    async (email) => {
      const { candidateId } = await withPhoto();
      await expect(remove(email, candidateId, 2)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect((await candidateRow(candidateId)).photoFileId).not.toBeNull();
    },
  );

  it.each([
    ['another recruiter of the vertical', REC2],
    ['a recruiter of another vertical', RECC],
  ])('answers 404 to %s', async (_name, email) => {
    const { candidateId } = await withPhoto();
    await expect(remove(email, candidateId, 2)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('answers 404 for an unknown, a malformed and a deleted candidate', async () => {
    const deleted = await newCandidate({
      deletedAt: BASE,
      deletedBy: userId(ADMIN),
      deleteReason: 'Дублікат',
    });
    for (const id of [randomUUID(), 'not-a-uuid', deleted])
      await expect(remove(ADMIN, id, 1)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a recruiter who only owns an application on the candidate with 403 (D159)', async () => {
    const candidateId = await applicationOnlyRecruiterCandidate();
    await expect(remove(REC2, candidateId, 1)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe('the database guards photo rows [ADR-021 §Photo, DG-12]', () => {
  it('accepts only a READY photo of the same candidate as the current photo', async () => {
    const candidateId = await newCandidate();
    const other = await newCandidate();
    const pending = randomUUID();
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: pending,
        bucket: 'photo',
        storageKey: keyOf(pending),
        verticalId: G,
        ownerType: 'candidate',
        ownerId: candidateId,
        mimeType: 'image/jpeg',
        sizeBytes: 10n,
        expectedVersion: 1,
        uploadedBy: userId(REC1),
      });
    const foreign = await readyPhoto(other, false);
    const cvId = randomUUID();
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: cvId,
        bucket: 'cv',
        storageKey: keyOf(cvId),
        verticalId: G,
        ownerType: 'candidate',
        ownerId: candidateId,
        status: 'READY',
        originalFilename: 'cv.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10n,
        uploadedBy: userId(REC1),
        completedAt: BASE,
      });
    for (const id of [pending, foreign, cvId, randomUUID()])
      await expect(
        db.admin.unsafe(
          `update app.candidate set photo_file_id = '${id}' where id = '${candidateId}'`,
        ),
      ).rejects.toMatchObject({ code: 'P0001', message: 'PHOTO_FILE_INVALID' });
    const ok = await readyPhoto(candidateId, false);
    await db.admin.unsafe(
      `update app.candidate set photo_file_id = '${ok}' where id = '${candidateId}'`,
    );
    expect((await candidateRow(candidateId)).photoFileId).toBe(ok);
  });

  it('names the guard on a wrong photo', async () => {
    const candidateId = await newCandidate();
    const other = await newCandidate();
    const foreign = await readyPhoto(other, false);
    await expect(
      db.admin.unsafe(
        `update app.candidate set photo_file_id = '${foreign}' where id = '${candidateId}'`,
      ),
    ).rejects.toMatchObject({ code: 'P0001', message: 'PHOTO_FILE_INVALID' });
  });

  it.each([
    ['a GIF type', `mime_type = 'image/gif'`, 'file_object_mime_chk'],
    ['a size over 2 MiB', `size_bytes = 2097153`, 'file_object_size_chk'],
    [
      'a version of 0',
      `expected_version = 0`,
      'file_object_expected_version_chk',
    ],
  ])('refuses a photo row with %s', async (_name, set, constraint) => {
    const fileId = await readyPhoto(await newCandidate(), false);
    await expect(
      db.admin.unsafe(
        `update app.file_object set ${set} where id = '${fileId}'`,
      ),
    ).rejects.toMatchObject({ code: '23514', constraint_name: constraint });
  });

  it('keeps the expected version for photo rows only', async () => {
    const candidateId = await newCandidate();
    const cvId = randomUUID();
    await expect(
      db.admin.unsafe(
        `insert into app.file_object (id, bucket, storage_key, vertical_id, owner_type, owner_id, original_filename, mime_type, size_bytes, expected_version, uploaded_by) values ('${cvId}', 'cv', '${keyOf(cvId)}', '${G}', 'candidate', '${candidateId}', 'cv.pdf', 'application/pdf', 10, 1, '${userId(REC1)}')`,
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint_name: 'file_object_expected_version_chk',
    });
  });
});

describe('photo on the card read [STORY-CAND-01-4, D141]', () => {
  let candidate: string;
  let photo: string;
  beforeAll(async () => {
    storage = new FakeFileStorage();
    candidate = await newCandidate();
    const linked = await completeUpload(
      context(REC1, nextCompleteTime()),
      await uploaded(REC1, candidate),
      storage,
    );
    photo = linked.fileId;
  });

  it('gives every reader of the card the current photo id and no URL', async () => {
    for (const email of [ADMIN, HEAD, REC1]) {
      const card = await getCandidateCard(context(email), candidate);
      expect(card.photoFileId, email).toBe(photo);
      expect(JSON.stringify(card), email).not.toMatch(/https?:\/\/storage/);
    }
  });

  it('gives no card, so no photo id, to a role that may not open the candidate', async () => {
    for (const email of [FINANCE, RECC, TL_CRYPTO, TARAS, REC2])
      await expect(
        getCandidateCard(context(email), candidate),
        email,
      ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('gives null before a photo and after its removal', async () => {
    const other = await newCandidate();
    expect((await getCandidateCard(context(HEAD), other)).photoFileId).toBe(
      null,
    );
    const version = (await candidateRow(candidate)).version;
    const card = await removeCandidatePhoto(context(HEAD), candidate, {
      expectedVersion: version,
    });
    expect(card.photoFileId).toBe(null);
  });
});
