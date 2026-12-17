import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { CV_MAX_BYTES, CV_TYPES } from '../../lib/file-content';
import type { CvIntentInput } from '../../lib/schemas/candidate-file';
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
import { getCandidateFiles } from '../../server/services/candidate-file-list';
import { mergeCandidates } from '../../server/services/candidate-merge';
import {
  completeUpload,
  createUploadIntent,
  issueFileUrl,
} from '../../server/services/candidate-file';
import { buildZip, DOCX_ENTRIES } from '../support/zip-fixture';
import { FakeFileStorage } from '../support/file-storage-fake';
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

const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const DOC = Uint8Array.from([
  0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3, 4,
]);
const DOCX = buildZip(DOCX_ENTRIES);
const MACRO_DOCX = buildZip([...DOCX_ENTRIES, { name: 'word/vbaProject.bin' }]);
const SECRET_NAME = 'Шевчук_Олена_CV.pdf';
const ATTACHMENT = { disposition: 'attachment' } as const;

const intentBody = (
  candidateId: string,
  over: Partial<CvIntentInput> = {},
): CvIntentInput => ({
  purpose: 'cv',
  entityType: 'candidate',
  entityId: candidateId,
  filename: SECRET_NAME,
  size: PDF.length,
  mime: CV_TYPES.pdf.mime,
  ...over,
});

let storage: FakeFileStorage;
let intentWindow = 0;
let completeWindow = 0;
const nextCompleteWindow = () =>
  new Date(BASE.getTime() + 172_800_000 + (completeWindow += 1) * 60_000);
const finishing = (email: string, now = nextCompleteWindow()) =>
  context(email, now);
const text = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'bigint' ? v.toString() : v,
  );
const keyOf = (fileId: string) => `${G}/${fileId}`;
const objectOf = (fileId: string) => `cv/${keyOf(fileId)}`;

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

const deletedFields = () => ({
  deletedAt: BASE,
  deletedBy: userId(ADMIN),
  deleteReason: 'Дублікат',
});

async function uploaded(
  email: string,
  candidateId: string,
  bytes: Uint8Array = PDF,
  over: Partial<CvIntentInput> = {},
) {
  intentWindow += 1;
  const intent = await createUploadIntent(
    context(
      email,
      new Date(BASE.getTime() + 86_400_000 + intentWindow * 60_000),
    ),
    intentBody(candidateId, { size: bytes.length, ...over }),
    storage,
  );
  storage.put('cv', keyOf(intent.fileId), bytes);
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
const linksOf = (candidateId: string) =>
  adminDb()
    .select()
    .from(schema.candidateFile)
    .where(eq(schema.candidateFile.candidateId, candidateId))
    .orderBy(asc(schema.candidateFile.version));

async function readyCv(candidateId: string, bytes: Uint8Array = PDF) {
  const fileId = randomUUID();
  storage.put('cv', keyOf(fileId), bytes);
  await adminDb()
    .insert(schema.fileObject)
    .values({
      id: fileId,
      bucket: 'cv',
      storageKey: keyOf(fileId),
      verticalId: G,
      ownerType: 'candidate',
      ownerId: candidateId,
      status: 'READY',
      originalFilename: 'Резюме.pdf',
      mimeType: CV_TYPES.pdf.mime,
      sizeBytes: BigInt(bytes.length),
      etag: storage.etagOf('cv', keyOf(fileId)),
      uploadedBy: userId(REC1),
      completedAt: BASE,
    });
  await adminDb()
    .insert(schema.candidateFile)
    .values({
      candidateId,
      fileObjectId: fileId,
      kind: 'CV',
      version: ((await linksOf(candidateId)).at(-1)?.version ?? 0) + 1,
      createdBy: userId(REC1),
    });
  return fileId;
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

const IHOR = demoCandidateId('ihor-bondarenko');

describe('upload intent [STORY-CAND-01-3, CAND-01, D141, T-F04, T-F06]', () => {
  it('stores a pending row with a random key and no name, and returns the signed upload URL', async () => {
    storage = new FakeFileStorage();
    const candidateId = await newCandidate();
    const result = await createUploadIntent(
      context(REC1),
      intentBody(candidateId),
      storage,
    );
    expect(result).toEqual({
      fileId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      uploadUrl: `https://storage.test/upload/cv/${G}/${result.fileId}?token=upload-secret`,
      contentType: CV_TYPES.pdf.mime,
    });
    const row = await fileRow(result.fileId);
    expect(row).toMatchObject({
      bucket: 'cv',
      storageKey: keyOf(result.fileId),
      verticalId: G,
      ownerType: 'candidate',
      ownerId: candidateId,
      status: 'PENDING',
      originalFilename: SECRET_NAME,
      mimeType: CV_TYPES.pdf.mime,
      sizeBytes: BigInt(PDF.length),
      uploadedBy: userId(REC1),
      scanStatus: 'NOT_SCANNED',
    });
    expect(row!.storageKey).not.toMatch(/Шевчук|CV|pdf/i);
    const events = await adminDb()
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.candidateId, candidateId));
    expect(events).toHaveLength(0);
  });

  it.each([ADMIN, HEAD, REC1])('lets %s ask for an intent', async (email) => {
    const candidateId = await newCandidate();
    const result = await createUploadIntent(
      context(email),
      intentBody(candidateId),
      storage,
    );
    expect((await fileRow(result.fileId))?.uploadedBy).toBe(userId(email));
  });

  it.each([HEAD_HR, HR, VASYL, TARAS, TL_CRYPTO, FINANCE])(
    'refuses %s with 403 and writes nothing',
    async (email) => {
      const candidateId = await newCandidate();
      const before = await fileCount();
      await expect(
        createUploadIntent(context(email), intentBody(candidateId), storage),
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
      createUploadIntent(context(email), intentBody(candidateId), storage),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await fileCount()).toBe(before);
  });

  it('answers 404 for an unknown and a deleted candidate', async () => {
    const deleted = await newCandidate(deletedFields());
    for (const id of [randomUUID(), deleted])
      await expect(
        createUploadIntent(context(ADMIN), intentBody(id), storage),
      ).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([
    [
      '.docm',
      { filename: 'cv.docm', mime: CV_TYPES.docx.mime },
      'body.filename',
    ],
    [
      '.exe',
      { filename: 'cv.exe', mime: 'application/x-msdownload' },
      'body.filename',
    ],
    [
      'a type that does not match the extension',
      { mime: CV_TYPES.docx.mime },
      'body.mime',
    ],
    ['a file over 10 MiB', { size: CV_MAX_BYTES + 1 }, 'body.size'],
  ])('refuses %s with a field error', async (_name, over, path) => {
    const candidateId = await newCandidate();
    const before = await fileCount();
    const error = await createUploadIntent(
      context(REC1),
      intentBody(candidateId, over),
      storage,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).errors.map((e) => e.path)).toContain(
      path,
    );
    expect(await fileCount()).toBe(before);
  });

  it('takes the extension from the cleaned name, so a hidden character cannot hide it', async () => {
    const candidateId = await newCandidate();
    const before = await fileCount();
    const error = await createUploadIntent(
      context(REC1),
      intentBody(candidateId, { filename: '\u200b.pdf' }),
      storage,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).errors).toEqual([
      { path: 'body.filename', code: 'type_not_allowed' },
    ]);
    expect(await fileCount()).toBe(before);
  });

  it('accepts exactly 10 MiB, DOC and DOCX', async () => {
    const candidateId = await newCandidate();
    for (const over of [
      { size: CV_MAX_BYTES },
      { filename: 'a.doc', mime: CV_TYPES.doc.mime },
      { filename: 'a.docx', mime: CV_TYPES.docx.mime },
    ])
      await expect(
        createUploadIntent(
          context(REC1),
          intentBody(candidateId, over),
          storage,
        ),
      ).resolves.toMatchObject({ fileId: expect.any(String) });
  });

  it('refuses the 21st intent of one user inside a minute with 429 and a retry time', async () => {
    const candidateId = await newCandidate();
    const later = new Date(BASE.getTime() + 3_600_000);
    for (let n = 0; n < 20; n += 1)
      await createUploadIntent(
        context(HEAD, later),
        intentBody(candidateId),
        storage,
      );
    const error = await createUploadIntent(
      context(HEAD, later),
      intentBody(candidateId),
      storage,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe('complete [STORY-CAND-01-3, CAND-01, DG-12, T-F05]', () => {
  it('turns a checked PDF into «Версія 1» with event, PII side row and audit', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const at = nextCompleteWindow();
    const result = await completeUpload(finishing(REC1, at), fileId, storage);
    expect(result).toEqual({
      fileId,
      kind: 'CV',
      version: 1,
      previewable: true,
    });
    expect(await fileRow(fileId)).toMatchObject({
      status: 'READY',
      sizeBytes: BigInt(PDF.length),
      etag: storage.etagOf('cv', keyOf(fileId)),
      completedAt: at,
    });
    expect(await linksOf(candidateId)).toMatchObject([
      { fileObjectId: fileId, kind: 'CV', version: 1, createdBy: userId(REC1) },
    ]);
    const [event] = await adminDb()
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.candidateId, candidateId));
    expect(event).toMatchObject({
      type: 'candidate.file_uploaded',
      actorId: userId(REC1),
      verticalId: G,
      subjectType: 'file_object',
      subjectId: fileId,
      payload: { v: 1, kind: 'CV', version: 1 },
    });
    expect(JSON.stringify(event!.payload)).not.toContain('Шевчук');
    const [pii] = await adminDb()
      .select()
      .from(schema.entityEventPii)
      .where(eq(schema.entityEventPii.eventId, event!.id));
    expect(pii!.data).toEqual({ filename: SECRET_NAME });
    const [audit] = await adminDb()
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.candidateId, candidateId),
          eq(schema.auditLog.action, 'candidate.file_uploaded'),
        ),
      );
    expect(audit).toMatchObject({
      actorId: userId(REC1),
      entityType: 'file_object',
      entityId: fileId,
      details: {
        kind: 'CV',
        version: 1,
        extension: 'pdf',
        sizeBytes: PDF.length,
      },
    });
    expect(text(audit)).not.toContain('Шевчук');
  });

  it('makes a second CV «Версія 2» and keeps version 1', async () => {
    const candidateId = await newCandidate();
    const first = await uploaded(REC1, candidateId);
    await completeUpload(finishing(REC1), first, storage);
    const second = await uploaded(HEAD, candidateId, DOC, {
      filename: 'cv.doc',
      mime: CV_TYPES.doc.mime,
    });
    expect(await completeUpload(finishing(HEAD), second, storage)).toEqual({
      fileId: second,
      kind: 'CV',
      version: 2,
      previewable: false,
    });
    const links = await linksOf(candidateId);
    expect(links.map((l) => [l.version, l.fileObjectId, l.deletedAt])).toEqual([
      [1, first, null],
      [2, second, null],
    ]);
    expect((await fileRow(first))?.status).toBe('READY');
  });

  it('gives two uploads that finish together different versions', async () => {
    const candidateId = await newCandidate();
    const a = await uploaded(REC1, candidateId);
    const b = await uploaded(HEAD, candidateId);
    const results = await Promise.all([
      completeUpload(finishing(REC1), a, storage),
      completeUpload(finishing(HEAD), b, storage),
    ]);
    expect(
      results.map((r) => (r.kind === 'CV' ? r.version : 0)).sort(),
    ).toEqual([1, 2]);
  });

  it('accepts a DOCX with its document parts as a download-only version', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId, DOCX, {
      filename: 'cv.docx',
      mime: CV_TYPES.docx.mime,
    });
    expect(
      await completeUpload(finishing(REC1), fileId, storage),
    ).toMatchObject({
      version: 1,
      previewable: false,
    });
  });

  it.each([
    [
      'a macro DOCX',
      MACRO_DOCX,
      'cv.docx',
      CV_TYPES.docx.mime,
      'macro_enabled',
    ],
    [
      'a zip that is not a document',
      buildZip([{ name: 'a.txt' }]),
      'cv.docx',
      CV_TYPES.docx.mime,
      'content_mismatch',
    ],
    [
      'an executable named .pdf',
      Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4]),
      'cv.pdf',
      CV_TYPES.pdf.mime,
      'content_mismatch',
    ],
    [
      'HTML named .pdf',
      new TextEncoder().encode('<html><script>alert(1)</script>'),
      'cv.pdf',
      CV_TYPES.pdf.mime,
      'content_mismatch',
    ],
    ['a PDF named .doc', PDF, 'cv.doc', CV_TYPES.doc.mime, 'content_mismatch'],
    [
      'a DOC named .docx',
      DOC,
      'cv.docx',
      CV_TYPES.docx.mime,
      'content_mismatch',
    ],
  ])(
    'rejects %s, removes the object and records the refusal',
    async (_name, bytes, filename, mime, code) => {
      const candidateId = await newCandidate();
      const fileId = await uploaded(REC1, candidateId, bytes, {
        filename,
        mime,
      });
      const error = await completeUpload(
        finishing(REC1),
        fileId,
        storage,
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error).toMatchObject({
        code: 'FILE_CONTENT_MISMATCH',
        errors: [{ path: 'file', code }],
      });
      expect((await fileRow(fileId))?.status).toBe('REJECTED');
      expect(storage.objects.has(objectOf(fileId))).toBe(false);
      expect(await linksOf(candidateId)).toHaveLength(0);
      const audits = await adminDb()
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.candidateId, candidateId));
      expect(audits.map((a) => [a.action, a.details])).toEqual([
        ['candidate.file_rejected', { reason: code }],
      ]);
      await expect(
        completeUpload(finishing(REC1), fileId, storage),
      ).rejects.toBeInstanceOf(ConflictError);
    },
  );

  it('rejects an object whose real size differs from the declared size', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    storage.put('cv', keyOf(fileId), new Uint8Array([...PDF, 0, 0, 0]));
    await expect(
      completeUpload(finishing(REC1), fileId, storage),
    ).rejects.toMatchObject({ code: 'FILE_CONTENT_MISMATCH' });
    expect((await fileRow(fileId))?.status).toBe('REJECTED');
  });

  it('answers 503, keeps the row pending and the object when storage fails while reading', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    storage.failReads = true;
    try {
      await expect(
        completeUpload(finishing(REC1), fileId, storage),
      ).rejects.toMatchObject({ status: 503, code: 'STORAGE_UNAVAILABLE' });
    } finally {
      storage.failReads = false;
    }
    expect((await fileRow(fileId))?.status).toBe('PENDING');
    expect(storage.objects.has(objectOf(fileId))).toBe(true);
    expect(await linksOf(candidateId)).toHaveLength(0);
    await expect(
      completeUpload(finishing(REC1), fileId, storage),
    ).resolves.toMatchObject({ version: 1 });
  });

  it('keeps the object of a file that became READY while the other complete failed transiently', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const failing = Object.create(storage) as FakeFileStorage;
    failing.readRange = () => Promise.reject(new StorageUnavailableError());
    const results = await Promise.allSettled([
      completeUpload(finishing(REC1), fileId, storage),
      completeUpload(finishing(REC1), fileId, failing),
    ]);
    expect(results[0]?.status).toBe('fulfilled');
    expect(results[1]).toMatchObject({
      status: 'rejected',
      reason: { status: 503 },
    });
    expect((await fileRow(fileId))?.status).toBe('READY');
    expect(storage.objects.has(objectOf(fileId))).toBe(true);
  });

  it('never removes the object of a READY file when a slower complete judged the content bad', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const slow = Object.create(storage) as FakeFileStorage;
    slow.readRange = async () => {
      await completeUpload(finishing(REC1), fileId, storage);
      return Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7);
    };
    await expect(
      completeUpload(finishing(REC1), fileId, slow),
    ).rejects.toMatchObject({ status: 409, code: 'FILE_NOT_PENDING' });
    expect((await fileRow(fileId))?.status).toBe('READY');
    expect(storage.objects.has(objectOf(fileId))).toBe(true);
    expect(storage.removed).not.toContain(objectOf(fileId));
  });

  it('keeps the row pending when the object cannot be removed after a failed check', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId, MACRO_DOCX, {
      filename: 'cv.docx',
      mime: CV_TYPES.docx.mime,
    });
    const stuck = Object.create(storage) as FakeFileStorage;
    stuck.remove = () => Promise.reject(new StorageUnavailableError());
    await expect(
      completeUpload(finishing(REC1), fileId, stuck),
    ).rejects.toMatchObject({ status: 503 });
    expect((await fileRow(fileId))?.status).toBe('PENDING');
    await expect(
      completeUpload(finishing(REC1), fileId, storage),
    ).rejects.toMatchObject({ code: 'FILE_CONTENT_MISMATCH' });
    expect((await fileRow(fileId))?.status).toBe('REJECTED');
  });

  it('refuses the 31st complete of one user inside a minute with 429', async () => {
    const at = nextCompleteWindow();
    for (let n = 0; n < 30; n += 1)
      await completeUpload(finishing(HEAD, at), randomUUID(), storage).catch(
        () => undefined,
      );
    await expect(
      completeUpload(finishing(HEAD, at), randomUUID(), storage),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('answers 409 and keeps the row pending while no object has arrived', async () => {
    const candidateId = await newCandidate();
    const intent = await createUploadIntent(
      context(REC1),
      intentBody(candidateId),
      storage,
    );
    await expect(
      completeUpload(finishing(REC1), intent.fileId, storage),
    ).rejects.toMatchObject({ status: 409, code: 'UPLOAD_MISSING' });
    expect((await fileRow(intent.fileId))?.status).toBe('PENDING');
    storage.put('cv', keyOf(intent.fileId), PDF);
    await expect(
      completeUpload(finishing(REC1), intent.fileId, storage),
    ).resolves.toMatchObject({ version: 1 });
  });

  it('answers 409 to a replay of a finished upload and creates no second version', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await completeUpload(finishing(REC1), fileId, storage);
    await expect(
      completeUpload(finishing(REC1), fileId, storage),
    ).rejects.toMatchObject({ status: 409, code: 'FILE_NOT_PENDING' });
    expect(await linksOf(candidateId)).toHaveLength(1);
  });

  it('lets only one of two simultaneous completes win', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const results = await Promise.allSettled([
      completeUpload(finishing(REC1), fileId, storage),
      completeUpload(finishing(REC1), fileId, storage),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await linksOf(candidateId)).toHaveLength(1);
  });

  it('answers 404 to another user, even one who may upload to the candidate', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    for (const email of [HEAD, ADMIN, REC2])
      await expect(
        completeUpload(finishing(email), fileId, storage),
      ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      completeUpload(finishing(REC1), randomUUID(), storage),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await fileRow(fileId))?.status).toBe('PENDING');
  });

  it('refuses users without an upload grant, even for a row they own', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await adminDb()
      .update(schema.fileObject)
      .set({ uploadedBy: userId(HR) })
      .where(eq(schema.fileObject.id, fileId));
    await expect(
      completeUpload(finishing(HR), fileId, storage),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('answers 404 once the candidate is no longer open to the uploader', async () => {
    const candidateId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    await adminDb()
      .update(schema.candidate)
      .set(deletedFields())
      .where(eq(schema.candidate.id, candidateId));
    await expect(
      completeUpload(finishing(REC1), fileId, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await fileRow(fileId))?.status).toBe('PENDING');
  });

  it('rechecks the stored owner after inspecting the external file', async () => {
    const candidateId = await newCandidate();
    const otherId = await newCandidate();
    const fileId = await uploaded(REC1, candidateId);
    const readRange = storage.readRange.bind(storage);
    storage.readRange = async (...args) => {
      await adminDb()
        .update(schema.fileObject)
        .set({ ownerId: otherId })
        .where(eq(schema.fileObject.id, fileId));
      return readRange(...args);
    };
    try {
      await expect(
        completeUpload(finishing(REC1), fileId, storage),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    } finally {
      storage.readRange = readRange;
    }
    expect((await fileRow(fileId))?.status).toBe('PENDING');
    expect(await linksOf(candidateId)).toHaveLength(0);
    expect(await linksOf(otherId)).toHaveLength(0);
  });

  it('treats a file of another bucket as unknown', async () => {
    const candidateId = await newCandidate();
    const fileId = randomUUID();
    await adminDb()
      .insert(schema.fileObject)
      .values({
        id: fileId,
        bucket: 'polygraph',
        storageKey: keyOf(fileId),
        verticalId: G,
        ownerType: 'polygraph',
        ownerId: candidateId,
        originalFilename: 'p.pdf',
        mimeType: CV_TYPES.pdf.mime,
        sizeBytes: 10n,
        uploadedBy: userId(REC1),
      });
    await expect(
      completeUpload(finishing(REC1), fileId, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('signed read URL [STORY-CAND-01-3, CAND-04, D48, T-F03, T-D14]', () => {
  let ihorFile: string;
  let ownFile: string;
  beforeAll(async () => {
    storage = new FakeFileStorage();
    ihorFile = await readyCv(IHOR);
    ownFile = await readyCv(await newCandidate());
  });

  it('mints a 60 s attachment URL with the sanitised name and audits it', async () => {
    storage.issued.length = 0;
    const result = await issueFileUrl(
      context(REC1),
      ihorFile,
      ATTACHMENT,
      storage,
    );
    expect(result).toEqual({
      url: `https://storage.test/read/cv/${keyOf(ihorFile)}?token=read-secret`,
      expiresAt: new Date(BASE.getTime() + 60_000).toISOString(),
      disposition: 'attachment',
      scanned: false,
    });
    expect(storage.issued).toEqual([
      { key: objectOf(ihorFile), ttlSeconds: 60, download: 'Резюме.pdf' },
    ]);
    const audits = await adminDb()
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, 'candidate.file_url_issued'),
          eq(schema.auditLog.entityId, ihorFile),
        ),
      );
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: userId(REC1),
      candidateId: IHOR,
      result: 'SUCCESS',
      details: { kind: 'CV', version: 1, disposition: 'attachment' },
    });
    expect(text(audits[0])).not.toMatch(/read-secret|storage\.test/);
  });

  it('serves a PDF inline without a download name', async () => {
    storage.issued.length = 0;
    const result = await issueFileUrl(
      context(REC1),
      ihorFile,
      { disposition: 'inline' },
      storage,
    );
    expect(result.disposition).toBe('inline');
    expect(storage.issued[0]?.download).toBeUndefined();
  });

  it('forces a download when the stored content type is not exactly application/pdf', async () => {
    const odd = await readyCv(await newCandidate());
    storage.put('cv', keyOf(odd), PDF, 'text/html');
    await adminDb()
      .update(schema.fileObject)
      .set({ etag: storage.etagOf('cv', keyOf(odd)) })
      .where(eq(schema.fileObject.id, odd));
    storage.issued.length = 0;
    await expect(
      issueFileUrl(context(ADMIN), odd, { disposition: 'inline' }, storage),
    ).resolves.toMatchObject({ disposition: 'attachment' });
    expect(storage.issued[0]?.download).toBe('Резюме.pdf');
  });

  it('strips quotes, semicolons and percent signs from the download name', async () => {
    const file = await readyCv(await newCandidate());
    await adminDb()
      .update(schema.fileObject)
      .set({ originalFilename: 'Іван "Б"; 100%.pdf' })
      .where(eq(schema.fileObject.id, file));
    storage.issued.length = 0;
    await issueFileUrl(context(ADMIN), file, ATTACHMENT, storage);
    expect(storage.issued[0]?.download).toBe('Іван Б 100.pdf');
  });

  it('forces DOC to download even when inline is asked for', async () => {
    const docFile = await readyCv(IHOR, DOC);
    await adminDb()
      .update(schema.fileObject)
      .set({ originalFilename: 'cv.doc', mimeType: CV_TYPES.doc.mime })
      .where(eq(schema.fileObject.id, docFile));
    storage.issued.length = 0;
    await expect(
      issueFileUrl(context(REC1), docFile, { disposition: 'inline' }, storage),
    ).resolves.toMatchObject({ disposition: 'attachment', scanned: false });
    expect(storage.issued[0]?.download).toBe('cv.doc');
  });

  it.each([ADMIN, HEAD, REC1, HEAD_HR, HR, VASYL])(
    'lets %s read the CV of a candidate they may open (TL as is, D48)',
    async (email) => {
      await expect(
        issueFileUrl(context(email), ihorFile, ATTACHMENT, storage),
      ).resolves.toMatchObject({ scanned: false });
    },
  );

  it.each([
    ['a Team Lead of another vertical', TL_CRYPTO],
    ['a Team Lead the candidate was not submitted to', TARAS],
    ['a recruiter of another vertical', RECC],
    ['Finance', FINANCE],
    ['another recruiter of the vertical', REC2],
    ['HR before the candidate reaches their stage', HR],
    ['Head HR before the candidate reaches their stage', HEAD_HR],
    ['a Team Lead before the candidate is submitted', VASYL],
  ])('answers 404 to %s', async (_name, email) => {
    await expect(
      issueFileUrl(context(email), ownFile, ATTACHMENT, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers 404 for an unknown id, a pending file and a file of a deleted candidate', async () => {
    const pending = await uploaded(REC1, await newCandidate());
    const gone = await newCandidate();
    const goneFile = await readyCv(gone);
    await adminDb()
      .update(schema.candidate)
      .set(deletedFields())
      .where(eq(schema.candidate.id, gone));
    for (const id of [randomUUID(), pending, goneFile])
      await expect(
        issueFileUrl(context(ADMIN), id, ATTACHMENT, storage),
      ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers 409 and mints nothing when the stored object changed or vanished', async () => {
    const changed = await readyCv(await newCandidate());
    storage.put('cv', keyOf(changed), new Uint8Array([...PDF, 1]));
    const removed = await readyCv(await newCandidate());
    storage.objects.delete(objectOf(removed));
    storage.issued.length = 0;
    for (const id of [changed, removed])
      await expect(
        issueFileUrl(context(ADMIN), id, ATTACHMENT, storage),
      ).rejects.toMatchObject({ status: 409, code: 'FILE_CHANGED' });
    expect(storage.issued).toHaveLength(0);
  });

  it('refuses the 61st URL of one user inside a minute with 429', async () => {
    const later = new Date(BASE.getTime() + 7_200_000);
    for (let n = 0; n < 60; n += 1)
      await issueFileUrl(context(ADMIN, later), ihorFile, ATTACHMENT, storage);
    await expect(
      issueFileUrl(context(ADMIN, later), ihorFile, ATTACHMENT, storage),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('the database guards file rows [DG-12]', () => {
  it('keeps the key shaped as vertical/id and one row per CV version', async () => {
    const candidateId = await newCandidate();
    const fileId = await readyCv(candidateId);
    await expect(
      adminDb()
        .insert(schema.fileObject)
        .values({
          bucket: 'cv',
          storageKey: 'Резюме.pdf',
          verticalId: G,
          ownerType: 'candidate',
          ownerId: candidateId,
          mimeType: CV_TYPES.pdf.mime,
          sizeBytes: 1n,
          uploadedBy: userId(REC1),
        }),
    ).rejects.toThrow();
    await expect(
      adminDb()
        .insert(schema.candidateFile)
        .values({
          candidateId,
          fileObjectId: fileId,
          kind: 'CV',
          version: 5,
          createdBy: userId(REC1),
        }),
    ).rejects.toThrow();
    await expect(
      adminDb()
        .insert(schema.candidateFile)
        .values({
          candidateId,
          fileObjectId: randomUUID(),
          kind: 'CV',
          version: 1,
          createdBy: userId(REC1),
        }),
    ).rejects.toThrow();
  });

  it('never lets a CV version be hidden or deleted', async () => {
    const candidateId = await newCandidate();
    const fileId = await readyCv(candidateId);
    await expect(
      appDb()
        .update(schema.candidateFile)
        .set({ deletedAt: BASE })
        .where(eq(schema.candidateFile.fileObjectId, fileId)),
    ).rejects.toThrow();
    await expect(
      appDb()
        .delete(schema.candidateFile)
        .where(eq(schema.candidateFile.fileObjectId, fileId)),
    ).rejects.toThrow();
    await expect(
      adminDb()
        .update(schema.candidateFile)
        .set({ deletedAt: BASE, deletedBy: userId(ADMIN), deleteReason: 'x' })
        .where(eq(schema.candidateFile.fileObjectId, fileId)),
    ).rejects.toThrow();
  });
});

describe('a CV upload that finishes while its record is merged away [STORY-CAND-02-3, CAND-01-3, D156]', () => {
  it('either lands on the winner after the merge or answers 404, and never leaves a version on the merged record', async () => {
    storage = new FakeFileStorage();
    for (let round = 0; round < 8; round++) {
      const older = await newCandidate({
        createdAt: new Date('2026-01-01T08:00:00Z'),
      });
      const newer = await newCandidate({
        createdAt: new Date('2026-02-01T08:00:00Z'),
      });
      const fileId = await uploaded(REC1, newer);
      const merge = () =>
        mergeCandidates(
          context(HEAD),
          newer,
          {
            intoCandidateId: older,
            expectedVersion: 1,
            intoExpectedVersion: 1,
            reason: 'Дублікат',
          },
          randomUUID(),
        );
      const upload = () => completeUpload(finishing(REC1), fileId, storage);
      const results = await Promise.allSettled(
        round % 2 === 0 ? [merge(), upload()] : [upload(), merge()],
      );
      const mergeResult = results[round % 2 === 0 ? 0 : 1]!;
      const uploadResult = results[round % 2 === 0 ? 1 : 0]!;
      expect(mergeResult.status).toBe('fulfilled');
      expect(await linksOf(newer)).toHaveLength(0);
      if (uploadResult.status === 'fulfilled') {
        expect((await linksOf(older)).map((l) => l.fileObjectId)).toEqual([
          fileId,
        ]);
      } else {
        expect(uploadResult.reason).toBeInstanceOf(NotFoundError);
        expect(await linksOf(older)).toHaveLength(0);
      }
    }
  });

  it('waits for a merge that holds the record and then answers 404 without writing a version', async () => {
    storage = new FakeFileStorage();
    const winner = await newCandidate({
      createdAt: new Date('2026-01-01T08:00:00Z'),
    });
    const loser = await newCandidate({
      createdAt: new Date('2026-02-01T08:00:00Z'),
    });
    const fileId = await uploaded(REC1, loser);
    let pending: Promise<unknown> = Promise.resolve();
    await db.admin.begin(async (tx) => {
      await tx`select id from app.candidate where id = ${loser} for no key update`;
      pending = completeUpload(finishing(REC1), fileId, storage).catch(
        (error: unknown) => error,
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
      await tx`update app.candidate set merged_into_id = ${winner}, deleted_at = now(), deleted_by = ${userId(HEAD)}, delete_reason = 'Дублікат' where id = ${loser}`;
    });
    expect(await pending).toBeInstanceOf(NotFoundError);
    expect(await linksOf(loser)).toHaveLength(0);
    expect(await linksOf(winner)).toHaveLength(0);
  });
});

describe('CV versions of a candidate [STORY-CAND-01-3, CAND-01, D48]', () => {
  let ownCandidate: string;
  let first: string;
  let second: string;
  beforeAll(async () => {
    storage = new FakeFileStorage();
    ownCandidate = await newCandidate();
    first = await readyCv(ownCandidate);
    second = await readyCv(ownCandidate, DOC);
    await adminDb()
      .update(schema.fileObject)
      .set({ mimeType: CV_TYPES.doc.mime })
      .where(eq(schema.fileObject.id, second));
    await uploaded(REC1, ownCandidate);
  });

  it('lists the ready versions newest first with the file name and no URL or key', async () => {
    const result = await getCandidateFiles(context(REC1), ownCandidate);
    expect(result).toEqual({
      canUpload: true,
      cvVersions: [
        {
          fileId: second,
          version: 2,
          mime: CV_TYPES.doc.mime,
          size: DOC.length,
          filename: 'Резюме.pdf',
          previewable: false,
          createdAt: expect.stringMatching(/^\d{4}-/) as string,
        },
        {
          fileId: first,
          version: 1,
          mime: CV_TYPES.pdf.mime,
          size: PDF.length,
          filename: 'Резюме.pdf',
          previewable: true,
          createdAt: expect.stringMatching(/^\d{4}-/) as string,
        },
      ],
      attachments: [],
    });
    expect(text(result)).not.toMatch(/storage|https?:|token/i);
  });

  it('answers an empty list with the upload right for a candidate without a CV', async () => {
    await expect(
      getCandidateFiles(context(REC1), await newCandidate()),
    ).resolves.toEqual({
      canUpload: true,
      cvVersions: [],
      attachments: [],
    });
  });

  it.each([
    [ADMIN, true],
    [HEAD, true],
    [REC1, true],
    [HEAD_HR, false],
    [HR, false],
    [VASYL, false],
  ])(
    'shows %s the CV of Ihor with upload right %s (TL as is, D48)',
    async (email, canUpload) => {
      const result = await getCandidateFiles(context(email), IHOR);
      expect(result.canUpload).toBe(canUpload);
      expect(result.cvVersions.length).toBeGreaterThan(0);
    },
  );

  it.each([
    ['a Team Lead of another vertical', TL_CRYPTO],
    ['a Team Lead the candidate was not submitted to', TARAS],
    ['a recruiter of another vertical', RECC],
    ['Finance', FINANCE],
    ['another recruiter of the vertical', REC2],
    ['HR before the candidate reaches their stage', HR],
    ['Head HR before the candidate reaches their stage', HEAD_HR],
    ['a Team Lead before the candidate is submitted', VASYL],
  ])('answers 404 to %s', async (_name, email) => {
    await expect(
      getCandidateFiles(context(email), ownCandidate),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers 404 for an unknown, a malformed and a deleted candidate', async () => {
    const gone = await newCandidate();
    await readyCv(gone);
    await adminDb()
      .update(schema.candidate)
      .set(deletedFields())
      .where(eq(schema.candidate.id, gone));
    for (const id of [randomUUID(), 'not-a-uuid', gone])
      await expect(
        getCandidateFiles(context(ADMIN), id),
      ).rejects.toBeInstanceOf(NotFoundError);
  });
});
