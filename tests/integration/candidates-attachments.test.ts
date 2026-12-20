import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ATTACHMENT_LIMIT } from '../../lib/schemas/candidate-file';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  CV_TYPES,
} from '../../lib/file-content';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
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
import { fixedClock } from '../../server/domain/clock';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { getCandidateFiles } from '../../server/services/candidate-file-list';
import {
  completeUpload,
  createUploadIntent,
  issueFileUrl,
  removeCandidateFile,
} from '../../server/services/candidate-file';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { FakeFileStorage } from '../support/file-storage-fake';
import { buildZip, DOCX_ENTRIES } from '../support/zip-fixture';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let storage: FakeFileStorage;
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
const FINANCE = 'finance@demo';
const IHOR = demoCandidateId('ihor-bondarenko');

const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const DOC = Uint8Array.from([
  0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2,
]);
const DOCX = buildZip(DOCX_ENTRIES);
const MACRO_DOCX = buildZip([...DOCX_ENTRIES, { name: 'word/vbaProject.bin' }]);
const SECRET_NAME = 'Шевчук_Олена_диплом.pdf';

const SAMPLES = [
  ['pdf', PDF],
  ['doc', DOC],
  ['docx', DOCX],
  ['png', PNG],
  ['jpg', JPG],
  ['jpeg', JPG],
] as const;

let tick = 0;
const nextMinute = () => new Date(BASE.getTime() + (tick += 1) * 60_000);

function context(email: string, aal: 'aal1' | 'aal2' = 'aal2'): RequestContext {
  const roles = DEMO_USERS.find((u) => u.email === email)!.roles;
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal,
    },
    auth: buildAuthContext({
      userId: userId(email) as UserId,
      roles,
      aal,
      timezone: 'Europe/Kyiv',
    }),
    db: appDb(),
    clock: fixedClock(nextMinute()),
  };
}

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

const intentBody = (
  candidateId: string,
  extension: keyof typeof ATTACHMENT_TYPES = 'pdf',
  size: number = PDF.length,
  filename = `Файл.${extension}`,
) => ({
  purpose: 'attachment' as const,
  entityType: 'candidate' as const,
  entityId: candidateId,
  filename,
  size,
  mime: ATTACHMENT_TYPES[extension].mime,
});

async function intentFor(
  email: string,
  candidateId: string,
  extension: keyof typeof ATTACHMENT_TYPES,
  bytes: Uint8Array,
  filename?: string,
) {
  const intent = await createUploadIntent(
    context(email),
    intentBody(candidateId, extension, bytes.length, filename),
    storage,
  );
  storage.put(
    'attachment',
    `${G}/${intent.fileId}`,
    bytes,
    ATTACHMENT_TYPES[extension].mime,
  );
  return intent.fileId;
}

async function attach(
  email: string,
  candidateId: string,
  extension: keyof typeof ATTACHMENT_TYPES = 'pdf',
  bytes: Uint8Array = PDF,
  filename?: string,
) {
  const fileId = await intentFor(
    email,
    candidateId,
    extension,
    bytes,
    filename,
  );
  await completeUpload(context(email), fileId, storage);
  return fileId;
}

const links = (candidateId: string) =>
  adminDb()
    .select()
    .from(schema.candidateFile)
    .where(eq(schema.candidateFile.candidateId, candidateId))
    .orderBy(asc(schema.candidateFile.kind), asc(schema.candidateFile.version));
const eventsOf = (candidateId: string) =>
  adminDb()
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.candidateId, candidateId))
    .orderBy(asc(schema.entityEvent.id));
const auditOf = (candidateId: string) =>
  adminDb()
    .select()
    .from(schema.auditLog)
    .where(eq(schema.auditLog.candidateId, candidateId))
    .orderBy(asc(schema.auditLog.id));

beforeAll(async () => {
  storage = new FakeFileStorage();
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

describe('attachment upload [STORY-CAND-01-3, D141, D158, Q-124]', () => {
  it.each(SAMPLES)(
    'accepts %s, numbers attachments apart from CV versions and keeps the name out of the event payload',
    async (extension, bytes) => {
      const candidateId = await newCandidate();
      const fileId = await intentFor(
        REC1,
        candidateId,
        extension,
        bytes,
        `Шевчук.${extension}`,
      );
      await expect(
        completeUpload(context(REC1), fileId, storage),
      ).resolves.toEqual({
        fileId,
        kind: 'ATTACHMENT',
        version: 1,
        previewable: extension === 'pdf',
      });
      expect(await links(candidateId)).toMatchObject([
        { fileObjectId: fileId, kind: 'ATTACHMENT', version: 1 },
      ]);
      const [event] = await eventsOf(candidateId);
      expect(event).toMatchObject({
        type: 'candidate.file_uploaded',
        payload: { v: 1, kind: 'ATTACHMENT', version: 1 },
      });
      expect(
        JSON.stringify([event, await auditOf(candidateId)], bigint),
      ).not.toContain('Шевчук');
    },
  );

  it.each([ADMIN, HEAD, REC1])('lets %s upload', async (email) => {
    const candidateId = await newCandidate();
    await expect(attach(email, candidateId)).resolves.toBeTruthy();
  });

  it.each([HEAD_HR, HR, VASYL, TARAS, FINANCE])(
    'refuses %s with 403',
    async (email) => {
      const candidateId = await newCandidate();
      await expect(
        createUploadIntent(context(email), intentBody(candidateId), storage),
      ).rejects.toBeInstanceOf(ForbiddenError);
    },
  );

  it.each([REC2, RECC])('answers 404 to %s', async (email) => {
    const candidateId = await newCandidate();
    await expect(
      createUploadIntent(context(email), intentBody(candidateId), storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers 404 to another user who completes the upload', async () => {
    const candidateId = await newCandidate();
    const fileId = await intentFor(REC1, candidateId, 'png', PNG);
    await expect(
      completeUpload(context(ADMIN), fileId, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([
    ['.docm', { filename: 'a.docm' }, 'body.filename'],
    ['.exe', { filename: 'a.exe' }, 'body.filename'],
    ['.gif', { filename: 'a.gif' }, 'body.filename'],
    ['a mismatched declared type', { mime: CV_TYPES.doc.mime }, 'body.mime'],
    ['a file over 10 MiB', { size: ATTACHMENT_MAX_BYTES + 1 }, 'body.size'],
  ])('refuses %s with a field error', async (_name, over, path) => {
    const candidateId = await newCandidate();
    const error = await createUploadIntent(
      context(REC1),
      { ...intentBody(candidateId), ...over },
      storage,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).errors.map((e) => e.path)).toContain(
      path,
    );
  });

  it.each([
    ['a macro document', 'docx', MACRO_DOCX, 'macro_enabled'],
    ['PNG bytes named jpg', 'jpg', PNG, 'content_mismatch'],
    ['text named png', 'png', PDF, 'content_mismatch'],
  ] as const)(
    'refuses %s after the upload and removes the object',
    async (_name, extension, bytes, code) => {
      const candidateId = await newCandidate();
      const fileId = await intentFor(REC1, candidateId, extension, bytes);
      const error = await completeUpload(context(REC1), fileId, storage).catch(
        (caught: unknown) => caught,
      );
      expect((error as ValidationError).errors).toEqual([
        { path: 'file', code },
      ]);
      expect(storage.removed).toContain(`attachment/${G}/${fileId}`);
      expect(await links(candidateId)).toEqual([]);
    },
  );
});

describe('attachment list and URL [STORY-CAND-01-3, D48, D169]', () => {
  it('lists newest first with the file name and the removal right per role', async () => {
    const candidateId = await newCandidate();
    const own = await attach(REC1, candidateId, 'png', PNG, 'Диплом.png');
    const heads = await attach(HEAD, candidateId, 'pdf', PDF, 'Тест.pdf');
    const rights = async (email: string) =>
      (await getCandidateFiles(context(email), candidateId)).attachments.map(
        (item) => [item.fileId, item.filename, item.canRemove],
      );
    await expect(rights(REC1)).resolves.toEqual([
      [heads, 'Тест.pdf', false],
      [own, 'Диплом.png', true],
    ]);
    for (const email of [HEAD, ADMIN])
      await expect(rights(email)).resolves.toEqual([
        [heads, 'Тест.pdf', true],
        [own, 'Диплом.png', true],
      ]);
    const result = await getCandidateFiles(context(REC1), candidateId);
    expect(result.cvVersions).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/storage|https?:|token/i);
  });

  it('gives the TL of the candidate a URL and no removal control, and hides it from others', async () => {
    const fileId = await attach(ADMIN, IHOR, 'png', PNG, 'Скан.png');
    const list = await getCandidateFiles(context(VASYL), IHOR);
    expect(list.canUpload).toBe(false);
    expect(list.attachments).toMatchObject([{ fileId, canRemove: false }]);
    await expect(
      issueFileUrl(context(VASYL), fileId, { disposition: 'inline' }, storage),
    ).resolves.toMatchObject({ disposition: 'attachment', scanned: false });
    for (const email of [TARAS, RECC, REC2, FINANCE])
      await expect(
        issueFileUrl(
          context(email),
          fileId,
          { disposition: 'attachment' },
          storage,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
    const last = (await auditOf(IHOR)).at(-1)!;
    expect(last).toMatchObject({
      action: 'candidate.file_url_issued',
      actorId: userId(VASYL),
    });
    expect(JSON.stringify(last, bigint)).not.toMatch(/https?:|Скан/);
  });
});

describe('attachment removal [STORY-CAND-01-3, D141]', () => {
  it.each([
    ['the uploader', REC1, REC1],
    ['the Head Recruiter', REC1, HEAD],
    ['an Admin', REC1, ADMIN],
  ])(
    'lets %s remove softly with an event and an audit row',
    async (_name, uploader, remover) => {
      const candidateId = await newCandidate();
      const fileId = await attach(
        uploader,
        candidateId,
        'pdf',
        PDF,
        SECRET_NAME,
      );
      const result = await removeCandidateFile(
        context(remover),
        candidateId,
        fileId,
      );
      expect(result.attachments).toEqual([]);
      expect(await links(candidateId)).toMatchObject([
        { deletedBy: userId(remover), deleteReason: 'REMOVED_BY_USER' },
      ]);
      expect(storage.removed).not.toContain(`attachment/${G}/${fileId}`);
      const event = (await eventsOf(candidateId)).at(-1)!;
      expect(event).toMatchObject({
        type: 'candidate.file_removed',
        actorId: userId(remover),
        subjectId: fileId,
        payload: { v: 1, kind: 'ATTACHMENT', version: 1 },
      });
      const [pii] = await adminDb()
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, event.id));
      expect(pii!.data).toEqual({ filename: SECRET_NAME });
      const audit = (await auditOf(candidateId)).at(-1)!;
      expect(audit.action).toBe('candidate.file_removed');
      expect(JSON.stringify([event, audit], bigint)).not.toContain('Шевчук');
      await expect(
        issueFileUrl(
          context(ADMIN),
          fileId,
          { disposition: 'attachment' },
          storage,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
    },
  );

  it.each([
    ['the owner who did not upload it', REC1, ForbiddenError],
    ['HR', HR, ForbiddenError],
    ['a Team Lead', VASYL, ForbiddenError],
    ['Finance', FINANCE, ForbiddenError],
    ['another recruiter', REC2, NotFoundError],
    ['a recruiter of another vertical', RECC, NotFoundError],
  ])('refuses %s', async (_name, email, error) => {
    const candidateId = await newCandidate();
    const fileId = await attach(HEAD, candidateId);
    await expect(
      removeCandidateFile(context(email), candidateId, fileId),
    ).rejects.toBeInstanceOf(error);
    expect(await links(candidateId)).toMatchObject([{ deletedAt: null }]);
  });

  it('answers 409 the second time and never removes a CV version', async () => {
    const candidateId = await newCandidate();
    const fileId = await attach(REC1, candidateId);
    await removeCandidateFile(context(REC1), candidateId, fileId);
    await expect(
      removeCandidateFile(context(HEAD), candidateId, fileId),
    ).rejects.toMatchObject({ code: 'FILE_ALREADY_REMOVED' });
    const cv = await createUploadIntent(
      context(REC1),
      { ...intentBody(candidateId), purpose: 'cv' },
      storage,
    );
    storage.put('cv', `${G}/${cv.fileId}`, PDF);
    await completeUpload(context(REC1), cv.fileId, storage);
    await expect(
      removeCandidateFile(context(ADMIN), candidateId, cv.fileId),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(
      (await getCandidateFiles(context(ADMIN), candidateId)).cvVersions,
    ).toHaveLength(1);
  });

  it('answers 404 for a file of another candidate and for unknown ids', async () => {
    const candidateId = await newCandidate();
    const other = await newCandidate();
    const fileId = await attach(REC1, other);
    for (const [candidate, file] of [
      [candidateId, fileId],
      [candidateId, randomUUID()],
      ['not-a-uuid', fileId],
      [other, 'not-a-uuid'],
    ] as const)
      await expect(
        removeCandidateFile(context(ADMIN), candidate, file),
      ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('attachment rules around assurance, transfer and the limit [STORY-CAND-01-3, D141]', () => {
  it('lets an Admin at aal2 remove a file of another uploader and refuses an Admin at aal1', async () => {
    const candidateId = await newCandidate();
    const first = await attach(REC1, candidateId);
    const second = await attach(REC1, candidateId, 'png', PNG);
    await expect(
      removeCandidateFile(context(ADMIN, 'aal1'), candidateId, first),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await links(candidateId)).toMatchObject([
      { deletedAt: null },
      { deletedAt: null },
    ]);
    await expect(
      removeCandidateFile(context(ADMIN), candidateId, second),
    ).resolves.toMatchObject({ attachments: [{ fileId: first }] });
  });

  it('moves access with a transfer and keeps the stored object', async () => {
    const candidateId = await newCandidate();
    const fileId = await attach(REC1, candidateId, 'png', PNG, 'Скан.png');
    await expect(
      getCandidateFiles(context(RECC), candidateId),
    ).rejects.toBeInstanceOf(NotFoundError);
    await adminDb()
      .update(schema.candidate)
      .set({ verticalId: DEMO_VERTICALS.crypto, ownerId: userId(RECC) })
      .where(eq(schema.candidate.id, candidateId));
    for (const email of [REC1, REC2])
      await expect(
        getCandidateFiles(context(email), candidateId),
      ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      issueFileUrl(
        context(REC1),
        fileId,
        { disposition: 'attachment' },
        storage,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      removeCandidateFile(context(REC1), candidateId, fileId),
    ).rejects.toBeInstanceOf(NotFoundError);
    const list = await getCandidateFiles(context(RECC), candidateId);
    expect(list.attachments).toMatchObject([{ fileId, canRemove: false }]);
    await expect(
      issueFileUrl(
        context(RECC),
        fileId,
        { disposition: 'attachment' },
        storage,
      ),
    ).resolves.toMatchObject({ disposition: 'attachment' });
    expect(await fileRowStatus(fileId)).toBe('READY');
  });

  it('refuses the 201st attachment at the intent and again at complete, and removes the object', async () => {
    const candidateId = await newCandidate();
    const pending = await intentFor(REC1, candidateId, 'pdf', PDF);
    for (let n = 0; n < ATTACHMENT_LIMIT; n += 1) {
      const id = randomUUID();
      await adminDb()
        .insert(schema.fileObject)
        .values({
          id,
          bucket: 'attachment',
          storageKey: `${G}/${id}`,
          verticalId: G,
          ownerType: 'candidate',
          ownerId: candidateId,
          status: 'READY',
          originalFilename: `f${n}.pdf`,
          mimeType: ATTACHMENT_TYPES.pdf.mime,
          sizeBytes: 10n,
          etag: 'x',
          uploadedBy: userId(REC1),
          completedAt: BASE,
        });
      await adminDb()
        .insert(schema.candidateFile)
        .values({
          candidateId,
          fileObjectId: id,
          kind: 'ATTACHMENT',
          version: n + 1,
          createdBy: userId(REC1),
        });
    }
    await expect(
      createUploadIntent(context(REC1), intentBody(candidateId), storage),
    ).rejects.toMatchObject({
      errors: [{ path: 'body.entityId', code: 'attachment_limit' }],
    });
    await expect(
      completeUpload(context(REC1), pending, storage),
    ).rejects.toMatchObject({
      errors: [{ path: 'body.entityId', code: 'attachment_limit' }],
    });
    expect(storage.removed).toContain(`attachment/${G}/${pending}`);
    expect(await fileRowStatus(pending)).toBe('REJECTED');
    const live = await getCandidateFiles(context(REC1), candidateId);
    expect(live.attachments).toHaveLength(ATTACHMENT_LIMIT);
    await removeCandidateFile(
      context(REC1),
      candidateId,
      live.attachments[0]!.fileId,
    );
    await expect(attach(REC1, candidateId)).resolves.toBeTruthy();
  }, 60_000);
});

async function fileRowStatus(fileId: string) {
  const [row] = await adminDb()
    .select({ status: schema.fileObject.status })
    .from(schema.fileObject)
    .where(eq(schema.fileObject.id, fileId));
  return row?.status;
}

describe('merge keeps attachments [CAND-02, D141]', () => {
  it('moves live and removed attachments to the surviving record and renumbers them', async () => {
    const winner = await newCandidate({
      createdAt: new Date('2026-01-01T08:00:00Z'),
    });
    const loser = await newCandidate({
      createdAt: new Date('2026-02-01T08:00:00Z'),
    });
    const kept = await attach(REC1, winner);
    const moved = await attach(REC1, loser, 'png', PNG);
    const removed = await attach(REC1, loser, 'jpg', JPG);
    await removeCandidateFile(context(REC1), loser, removed);
    const version = async (id: string) =>
      (
        await adminDb()
          .select({ version: schema.candidate.version })
          .from(schema.candidate)
          .where(eq(schema.candidate.id, id))
      )[0]!.version;
    await mergeCandidates(
      context(HEAD),
      loser,
      {
        intoCandidateId: winner,
        expectedVersion: await version(loser),
        intoExpectedVersion: await version(winner),
        reason: 'Дублікат',
      },
      randomUUID(),
    );
    expect(await links(loser)).toEqual([]);
    expect((await links(winner)).map((row) => row.version)).toEqual([1, 2, 3]);
    const list = await getCandidateFiles(context(HEAD), winner);
    expect(list.attachments.map((item) => item.fileId).sort()).toEqual(
      [kept, moved].sort(),
    );
    await expect(
      issueFileUrl(
        context(HEAD),
        moved,
        { disposition: 'attachment' },
        storage,
      ),
    ).resolves.toMatchObject({ disposition: 'attachment' });
  });
});

function bigint(_key: string, value: unknown) {
  return typeof value === 'bigint' ? value.toString() : value;
}
