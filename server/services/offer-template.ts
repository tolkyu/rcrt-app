import { randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type { OfferFieldCode } from '../../lib/offer-errors';
import {
  OFFER_PREVIEW_RATE_LIMIT,
  OFFER_TEMPLATE_WRITE_RATE_LIMIT,
} from '../../lib/offer-options';
import {
  OFFER_TEMPLATE_FIELDS,
  hasTooManyOfferFields,
  offerTemplateRuns,
  unknownOfferTokens,
  usesOfferField,
  type OfferTemplateValues,
} from '../../lib/offer-template';
import {
  offerTemplateSchema,
  saveOfferTemplateSchema,
  type OfferTemplate,
  type SaveOfferTemplateInput,
} from '../../lib/schemas/offer-template';
import { hasVisibleChar } from '../../lib/visible-text';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import {
  ConflictError,
  ForbiddenError,
  OfferRenderFailedError,
  ValidationError,
} from '../http/errors';
import {
  findUnprintableCharacters,
  renderOfferLetter,
} from '../integrations/pdf/offer-letter';
import { describeError, logger } from '../observability/logger';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  findActiveOfferTemplate,
  insertOfferTemplate,
  updateOfferTemplate,
} from '../repositories/offer-template';
import { requestHash } from '../security/idempotency';
import { consumeRateLimit } from '../security/rate-limit';

const MANAGE = 'settings.reference_data.manage';
const TEMPLATE_NAME = 'default';
const AUDITED = {
  body: 'body',
  companyName: 'company_name',
  signerTitle: 'signer_title',
} as const;

function admit(ctx: RequestContext) {
  requirePermission(ctx.auth, 'vertical.read');
  if (!hasAnyGrant(ctx.auth, MANAGE) && !ctx.auth.mfaWithheld.has(MANAGE))
    throw new ForbiddenError();
  requirePermission(ctx.auth, MANAGE);
}

function limit(
  ctx: RequestContext,
  namespace: string,
  rate: { readonly perUser: number; readonly windowSeconds: number },
) {
  return consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [{ namespace, value: ctx.auth.userId, limit: rate.perUser }],
    rate.windowSeconds,
  );
}

const toTemplate = (row: unknown): OfferTemplate =>
  offerTemplateSchema.parse(row);

export async function getOfferTemplate(
  ctx: RequestContext,
): Promise<OfferTemplate | null> {
  admit(ctx);
  const row = await findActiveOfferTemplate(ctx.db);
  return row && toTemplate(row);
}

const refused = (field: keyof typeof AUDITED, code: OfferFieldCode) => ({
  path: `body.${field}`,
  code,
});

async function assertSavable({
  body,
  companyName,
  signerTitle,
}: Omit<OfferTemplate, 'version'>) {
  const runs = offerTemplateRuns(body);
  const errors = [
    ...(runs.some(hasVisibleChar) ? [] : [refused('body', 'required')]),
    ...(unknownOfferTokens(body).length
      ? [refused('body', 'unknown_field')]
      : []),
    ...(hasTooManyOfferFields(body)
      ? [refused('body', 'too_many_fields')]
      : []),
    ...(!companyName && usesOfferField(body, 'companyName')
      ? [refused('companyName', 'required')]
      : []),
  ];
  const texts = [
    ['body', runs],
    ['companyName', [companyName]],
    ['signerTitle', [signerTitle]],
  ] as const;
  for (const [field, values] of texts)
    if ((await findUnprintableCharacters(values)).length)
      errors.push(refused(field, 'unsupported_char'));
  if (errors.length) throw new ValidationError(errors);
}

export async function saveOfferTemplate(
  ctx: RequestContext,
  input: SaveOfferTemplateInput,
  rawKey: string,
): Promise<OfferTemplate> {
  admit(ctx);
  await limit(
    ctx,
    'offer_template:write:user',
    OFFER_TEMPLATE_WRITE_RATE_LIMIT,
  );
  const key = idempotencyKeySchema.parse(rawKey);
  const data = saveOfferTemplateSchema.parse(input);
  await assertSavable(data);
  const { expectedVersion, ...content } = data;
  return ctx.db.transaction(async (tx) => {
    const now = ctx.clock.now();
    const current = await findActiveOfferTemplate(tx);
    const hash = requestHash(data);
    const claimed = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: 'offer_template.save',
      key,
      requestHash: hash,
      resourceId: current?.id ?? randomUUID(),
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claimed.replayed) {
      if (claimed.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      return toTemplate(await findActiveOfferTemplate(tx));
    }
    if ((current?.version ?? 0) !== expectedVersion)
      throw new ConflictError('OFFER_TEMPLATE_CHANGED');
    const before = current && toTemplate(current);
    const changed = (Object.keys(AUDITED) as (keyof typeof AUDITED)[]).filter(
      (field) =>
        !before || requestHash(before[field]) !== requestHash(content[field]),
    );
    if (before && changed.length === 0) return before;
    const values = { ...content, actorId: ctx.auth.userId, now };
    const saved = current
      ? await updateOfferTemplate(tx, current.id, expectedVersion, values)
      : await insertOfferTemplate(tx, { ...values, name: TEMPLATE_NAME });
    if (!saved) throw new ConflictError('OFFER_TEMPLATE_CHANGED');
    await writeAudit(tx, ctx, {
      action: 'offer_template.changed',
      entityType: 'offer_template',
      entityId: saved.id,
      details: { changedFields: changed.map((field) => AUDITED[field]) },
    });
    return toTemplate(saved);
  });
}

const placeholders = Object.fromEntries(
  Object.entries(OFFER_TEMPLATE_FIELDS).map(([field, name]) => [
    field,
    `«${name}»`,
  ]),
) as OfferTemplateValues;

export async function previewOfferTemplate(
  ctx: RequestContext,
): Promise<Uint8Array> {
  admit(ctx);
  await limit(ctx, 'offer_template:preview:user', OFFER_PREVIEW_RATE_LIMIT);
  const row = await findActiveOfferTemplate(ctx.db);
  if (!row) throw new ConflictError('OFFER_TEMPLATE_MISSING');
  const template = toTemplate(row);
  try {
    return await renderOfferLetter({
      template: template.body,
      values: placeholders,
      signerTitle: template.signerTitle,
    });
  } catch (error) {
    logger.error({ err: describeError(error) }, 'offer preview render failed');
    throw new OfferRenderFailedError();
  }
}
