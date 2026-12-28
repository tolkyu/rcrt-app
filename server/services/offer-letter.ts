import { randomUUID } from 'node:crypto';
import { and, type SQL } from 'drizzle-orm';
import { kyivDate } from '../../lib/kyiv-date';
import {
  OFFER_FILE_MIME,
  OFFER_PREVIEW_RATE_LIMIT,
} from '../../lib/offer-options';
import { OFFER_TEMPLATE_FIELDS } from '../../lib/offer-template';
import type { ApplicationDto } from '../../lib/schemas/application';
import {
  FILE_URL_RATE_LIMIT,
  type FileUrlQuery,
} from '../../lib/schemas/candidate-file';
import type {
  FormOfferLetterInput,
  OfferSigners,
} from '../../lib/schemas/offer';
import { offerTemplateSchema } from '../../lib/schemas/offer-template';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import {
  applicationReadWhere,
  applicationWriteWhere,
  offerFileReadWhere,
} from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import type { OfferFacts } from '../domain/offer/model';
import { offerPlan } from '../domain/offer/plan';
import { validity } from '../domain/offer/validity';
import type { OfferWrite } from '../domain/offer/writes';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  OfferRenderFailedError,
  StorageUnavailableError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findUnprintableCharacters,
  renderOfferLetter,
  type OfferLetterInput,
} from '../integrations/pdf/offer-letter';
import {
  offerDraftWatermark,
  offerLetterValues,
  type OfferLetterData,
} from '../integrations/pdf/offer-values';
import { OFFER_BUCKET, type FileStorage } from '../integrations/storage';
import { describeError, logger } from '../observability/logger';
import { findApplicationRefs } from '../repositories/application-transition';
import { markFileReady } from '../repositories/candidate-file';
import { lockOfferVersions, setOfferLetter } from '../repositories/offer';
import {
  findOfferLetterSubject,
  insertPendingOfferFile,
  listOfferSigners,
} from '../repositories/offer-letter';
import { findOfferLetterFile } from '../repositories/offer-read';
import {
  findActiveOfferTemplate,
  lockActiveOfferTemplate,
} from '../repositories/offer-template';
import { liveApplicationWhere } from '../repositories/polygraph';
import { consumeRateLimit } from '../security/rate-limit';
import { writeApplicationRecord } from './shared/application-record-write';
import {
  assertOfferApplied,
  offerRefusalError,
  recordOfferWrite,
} from './shared/offer-record';

const URL_TTL_SECONDS = 60;

type Subject = NonNullable<Awaited<ReturnType<typeof findOfferLetterSubject>>>;
type Signers = Awaited<ReturnType<typeof listOfferSigners>>;
type LetterWrite = Extract<OfferWrite, { type: 'letter_prepared' }>;

const readScope = (auth: AuthContext) =>
  and(applicationReadWhere(auth), liveApplicationWhere())!;

const fileName = (versionNo: number) => `offer-${versionNo}.pdf`;

function requireSender(ctx: RequestContext) {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'offer.send')) throw new ForbiddenError();
}

function requireFileReader(ctx: RequestContext) {
  if (
    !hasAnyGrant(ctx.auth, 'application.read') ||
    !hasAnyGrant(ctx.auth, 'offer.file.read')
  )
    throw new NotFoundError();
}

const limitPerUser = (
  ctx: RequestContext,
  namespace: string,
  limit: { readonly perUser: number; readonly windowSeconds: number },
) =>
  consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [{ namespace, value: ctx.auth.userId, limit: limit.perUser }],
    limit.windowSeconds,
  );

async function senderSubject(
  db: DbExecutor,
  auth: AuthContext,
  applicationId: string,
): Promise<Subject> {
  const subject = await findOfferLetterSubject(
    db,
    applicationId,
    readScope(auth),
    applicationWriteWhere(auth, 'offer.send'),
  );
  if (!subject) throw new NotFoundError();
  if (!subject.canWrite) throw new ForbiddenError();
  return subject;
}

function draftFacts(offer: NonNullable<Subject['offer']>): OfferFacts {
  const {
    id,
    versionNo,
    status,
    letterDate,
    validThrough,
    validUntil,
    sentAt,
  } = offer;
  return {
    id,
    versionNo,
    status,
    sentAt,
    term:
      letterDate && validThrough && validUntil
        ? { letterDate, validThrough, validUntil }
        : null,
    terms: {
      amountMinor: offer.amountMinor!,
      currency: offer.currency as OfferFacts['terms']['currency'],
      grossNet: offer.grossNet,
      period: offer.period,
      startDate: offer.startDate,
      probationDays: offer.probationDays,
      additionalTerms: offer.additionalTerms,
    },
  };
}

async function activeTemplate(db: DbExecutor, find = findActiveOfferTemplate) {
  const row = await find(db);
  if (!row) throw new ConflictError('OFFER_TEMPLATE_MISSING');
  return { id: row.id, ...offerTemplateSchema.parse(row) };
}

function letterData(
  subject: Subject,
  offer: OfferFacts,
  signerName: string,
  companyName: string,
  dates: { readonly letterDate: string; readonly validThrough: string },
): OfferLetterData {
  return {
    ...offer.terms,
    amountMinor: offer.terms.amountMinor.toString(),
    candidateName: subject.candidateName,
    position: subject.position,
    vertical: subject.vertical,
    signerName,
    companyName,
    ...dates,
  };
}

async function assertPrintable(data: OfferLetterData) {
  const fields = [
    ['body.candidateName', data.candidateName],
    ['body.position', data.position],
    ['body.vertical', data.vertical],
    ['body.signerId', data.signerName],
    ['body.terms.additionalTerms', data.additionalTerms ?? ''],
  ] as const;
  const errors = [];
  for (const [path, value] of fields)
    if (
      (await findUnprintableCharacters([value.replace(/\r\n?/g, '\n')])).length
    )
      errors.push({ path, code: 'unsupported_char' });
  if (errors.length) throw new ValidationError(errors);
}

function chosenSigner(
  auth: AuthContext,
  signers: Signers,
  signerId: string | undefined,
) {
  const self = signers.find(({ id }) => id === auth.userId);
  const picks = auth.grants
    .get('offer.send')
    ?.some(({ scope }) => scope.kind === 'GLOBAL');
  const wanted = signerId ?? self?.id;
  const chosen = signers.find(({ id }) => id === wanted);
  if (chosen && (picks || chosen.id === self?.id)) return chosen;
  throw new ValidationError([
    { path: 'body.signerId', code: signerId ? 'not_eligible' : 'required' },
  ]);
}

async function planLetter(
  db: DbExecutor,
  auth: AuthContext,
  subject: Subject,
  input: FormOfferLetterInput,
  now: Date,
  findTemplate = findActiveOfferTemplate,
) {
  const signers = await listOfferSigners(db, subject.verticalId);
  const draft = subject.offer && draftFacts(subject.offer);
  const planned = offerPlan(
    draft ? [draft] : [],
    {
      type: 'formLetter',
      offerId: input.offerId,
      letterDate: input.letterDate,
      validityDays: subject.validityDays,
    },
    {
      stage: subject.stage,
      vacancyStatus: subject.vacancyStatus,
      vacancyDeleted: false,
      verticalHasHeadHr: signers.length > 0,
    },
    { now: () => now },
  );
  if (!planned.ok)
    throw offerRefusalError(
      planned.code,
      planned.field === 'startDate'
        ? 'body.terms.startDate'
        : 'body.letterDate',
    );
  const write = planned.writes[0] as LetterWrite;
  const signer = chosenSigner(auth, signers, input.signerId);
  const template = await activeTemplate(db, findTemplate);
  const data = letterData(
    subject,
    draft!,
    signer.fullName,
    template.companyName,
    write,
  );
  await assertPrintable(data);
  return {
    write,
    signer,
    template,
    versionNo: draft!.versionNo,
    letter: {
      template: template.body,
      values: offerLetterValues(data),
      signerTitle: template.signerTitle,
    },
  };
}

type PlannedLetter = Awaited<ReturnType<typeof planLetter>>;

function assertSameFacts(printed: PlannedLetter, current: PlannedLetter) {
  if (
    printed.template.id !== current.template.id ||
    printed.template.version !== current.template.version
  )
    throw new ConflictError('OFFER_TEMPLATE_CHANGED');
  const facts = ({ write, signer, letter }: PlannedLetter) =>
    JSON.stringify([write, signer.id, letter.values]);
  if (facts(printed) !== facts(current)) throw new ConflictError('STALE_STATE');
}

async function render(input: OfferLetterInput): Promise<Buffer> {
  try {
    return await renderOfferLetter(input);
  } catch (error) {
    logger.error({ err: describeError(error) }, 'offer letter render failed');
    throw new OfferRenderFailedError();
  }
}

async function storeLetter(
  ctx: RequestContext,
  planned: PlannedLetter,
  verticalId: string,
  storage: FileStorage,
) {
  const pdf = await render(planned.letter);
  const fileId = randomUUID();
  const storageKey = await insertPendingOfferFile(ctx.db, {
    id: fileId,
    verticalId,
    offerId: planned.write.offerId,
    filename: fileName(planned.versionNo),
    size: pdf.length,
    uploadedBy: ctx.auth.userId,
    now: ctx.clock.now(),
  });
  await storage.upload(OFFER_BUCKET, storageKey, pdf, {
    contentType: OFFER_FILE_MIME,
    cacheSeconds: 0,
  });
  const stored = await storage.stat(OFFER_BUCKET, storageKey);
  if (!stored) throw new StorageUnavailableError();
  return { fileId, stored };
}

export async function listSigners(
  ctx: RequestContext,
  rawId: string,
): Promise<OfferSigners> {
  requireSender(ctx);
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const subject = await senderSubject(ctx.db, ctx.auth, applicationId);
  return { items: await listOfferSigners(ctx.db, subject.verticalId) };
}

export async function previewOfferLetter(
  ctx: RequestContext,
  rawId: string,
  signerId?: string,
): Promise<Uint8Array> {
  requireFileReader(ctx);
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  await limitPerUser(
    ctx,
    'offer_letter:preview:user',
    OFFER_PREVIEW_RATE_LIMIT,
  );
  const subject = await findOfferLetterSubject(
    ctx.db,
    applicationId,
    and(readScope(ctx.auth), offerFileReadWhere(ctx.auth)) as SQL,
  );
  if (!subject) throw new NotFoundError();
  if (subject.stage !== 'OFFER' || subject.offer?.status !== 'DRAFT')
    throw new InvalidTransitionError('INVALID_TRANSITION');
  const [template, signers] = await Promise.all([
    activeTemplate(ctx.db),
    listOfferSigners(ctx.db, subject.verticalId),
  ]);
  const signer = signerId
    ? chosenSigner(ctx.auth, signers, signerId)
    : (signers.find(({ id }) => id === ctx.auth.userId) ??
      (signers.length === 1 ? signers[0] : undefined));
  const draft = draftFacts(subject.offer);
  const letterDate = kyivDate(ctx.clock.now());
  const data = letterData(
    subject,
    draft,
    signer?.fullName ?? `«${OFFER_TEMPLATE_FIELDS.signerName}»`,
    template.companyName,
    { letterDate, ...validity(letterDate, subject.validityDays) },
  );
  await assertPrintable(data);
  const pdf = await render({
    template: template.body,
    values: offerLetterValues(data),
    signerTitle: template.signerTitle,
    watermark: offerDraftWatermark,
  });
  await writeAudit(ctx.db, ctx, {
    action: 'offer.salary_viewed',
    entityType: 'offer',
    entityId: draft.id,
    candidateId: subject.candidateId,
    details: { versionNo: [draft.versionNo], source: 'letter_preview' },
  });
  return pdf;
}

export async function formOfferLetter(
  ctx: RequestContext,
  rawId: string,
  body: FormOfferLetterInput,
  rawKey: string,
  storage: FileStorage,
): Promise<ApplicationDto> {
  requireSender(ctx);
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const subject = await senderSubject(ctx.db, ctx.auth, applicationId);
  let printed:
    (PlannedLetter & Awaited<ReturnType<typeof storeLetter>>) | null = null;
  if (subject.version === body.expectedVersion) {
    const planned = await planLetter(
      ctx.db,
      ctx.auth,
      subject,
      body,
      ctx.clock.now(),
    );
    await limitPerUser(
      ctx,
      'offer_letter:render:user',
      OFFER_PREVIEW_RATE_LIMIT,
    );
    printed = {
      ...planned,
      ...(await storeLetter(ctx, planned, subject.verticalId, storage)),
    };
  }

  return writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'offer.form_letter',
    permissions: ['offer.send'],
    body,
    otherUserIds: printed ? [printed.signer.id] : [],
    write: async (step) => {
      if (!printed) throw new ConflictError('STALE_STATE');
      const { tx, locked, now } = step;
      await lockOfferVersions(tx, locked.id);
      const current = await planLetter(
        tx,
        step.authors.auth,
        await senderSubject(tx, step.authors.auth, locked.id),
        body,
        now,
        lockActiveOfferTemplate,
      );
      assertSameFacts(printed, current);
      const { fileId, stored, signer, template, write, versionNo } = printed;
      const { offerId, letterDate, validityDays, validThrough, validUntil } =
        write;
      assertOfferApplied(await markFileReady(tx, fileId, stored, now));
      assertOfferApplied(
        await setOfferLetter(
          tx,
          offerId,
          {
            letterFileId: fileId,
            templateId: template.id,
            templateVersion: template.version,
            signerId: signer.id,
            signerName: signer.fullName,
            preparedBy: step.authors.auth.userId,
            preparedAt: now,
            letterDate,
            validityDays,
            validThrough,
            validUntil,
          },
          now,
        ),
      );
      return {
        to: locked.stage,
        columns: {},
        changeKind: 'offer_changed' as const,
        record: () =>
          recordOfferWrite(tx, step.at, locked, {
            type: 'letter_prepared',
            offerId,
            versionNo,
          }),
      };
    },
  });
}

export async function issueOfferFileUrl(
  ctx: RequestContext,
  ids: { readonly applicationId: string; readonly offerId: string },
  query: FileUrlQuery,
  storage: FileStorage,
) {
  requireFileReader(ctx);
  const applicationId = uuidOf(ids.applicationId);
  const offerId = uuidOf(ids.offerId);
  if (!applicationId || !offerId) throw new NotFoundError();
  const now = ctx.clock.now();
  await limitPerUser(ctx, 'file:url:user', FILE_URL_RATE_LIMIT);
  const read = readScope(ctx.auth);
  const [file, refs] = await Promise.all([
    findOfferLetterFile(
      ctx.db,
      applicationId,
      offerId,
      read,
      offerFileReadWhere(ctx.auth),
    ),
    findApplicationRefs(ctx.db, read, applicationId),
  ]);
  if (!file || !refs) throw new NotFoundError();
  const url = await storage.createReadUrl(
    OFFER_BUCKET,
    file.storageKey,
    URL_TTL_SECONDS,
    query.disposition === 'inline' ? undefined : fileName(file.versionNo),
  );
  await writeAudit(ctx.db, ctx, {
    action: 'offer.file_url_issued',
    entityType: 'offer',
    entityId: offerId,
    candidateId: refs.candidateId,
    details: { versionNo: file.versionNo },
  });
  return {
    url,
    expiresAt: new Date(now.getTime() + URL_TTL_SECONDS * 1000).toISOString(),
    disposition: query.disposition,
    scanned: false as const,
  };
}
