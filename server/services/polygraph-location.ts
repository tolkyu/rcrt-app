import { randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import { POLYGRAPH_PLACE_WRITE_RATE_LIMIT } from '../../lib/polygraph-options';
import {
  createPolygraphLocationSchema,
  patchPolygraphLocationSchema,
  type CreatePolygraphLocationInput,
  type PatchPolygraphLocationInput,
  type PolygraphLocation,
  type PolygraphLocationList,
  type PolygraphLocationOptions,
} from '../../lib/schemas/polygraph-location';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { PermissionCode } from '../authz/permissions';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { ConflictError, ForbiddenError, NotFoundError } from '../http/errors';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  insertLocation,
  listActiveLocations,
  listLocations,
  lockLocation,
  readLocation,
  updateLocation,
} from '../repositories/polygraph-location';
import { requestHash } from '../security/idempotency';
import { consumeRateLimit } from '../security/rate-limit';

const MANAGE = 'settings.reference_data.manage';
const EDITABLE = ['name', 'city', 'address', 'directions', 'isActive'] as const;

function admit(ctx: RequestContext, permission: PermissionCode) {
  requirePermission(ctx.auth, 'vertical.read');
  if (
    !hasAnyGrant(ctx.auth, permission) &&
    !ctx.auth.mfaWithheld.has(permission)
  )
    throw new ForbiddenError();
  requirePermission(ctx.auth, permission);
}

export async function listPolygraphLocations(
  ctx: RequestContext,
): Promise<PolygraphLocationList> {
  admit(ctx, MANAGE);
  return { items: await listLocations(ctx.db) };
}

export async function listPolygraphLocationOptions(
  ctx: RequestContext,
): Promise<PolygraphLocationOptions> {
  admit(ctx, 'polygraph.schedule');
  return { items: await listActiveLocations(ctx.db) };
}

async function admitWrite(ctx: RequestContext) {
  admit(ctx, MANAGE);
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [
      {
        namespace: 'polygraph_location:write:user',
        value: ctx.auth.userId,
        limit: POLYGRAPH_PLACE_WRITE_RATE_LIMIT.perUser,
      },
    ],
    POLYGRAPH_PLACE_WRITE_RATE_LIMIT.windowSeconds,
  );
}

async function claim(
  ctx: RequestContext,
  tx: DbExecutor,
  input: {
    readonly operation: string;
    readonly key: string;
    readonly body: unknown;
    readonly resourceId: string;
  },
) {
  const now = ctx.clock.now();
  const hash = requestHash(input.body);
  const result = await claimIdempotencyKey(tx, {
    userId: ctx.auth.userId,
    operation: input.operation,
    key: input.key,
    requestHash: hash,
    resourceId: input.resourceId,
    now,
    expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
  });
  if (result.replayed && result.requestHash !== hash)
    throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
  return result;
}

type AuditValues = Record<string, string | boolean | null>;

const auditValues = (
  row: PolygraphLocation,
  keys: readonly (typeof EDITABLE)[number][],
): AuditValues =>
  Object.fromEntries(
    keys.map((key) => [key === 'isActive' ? 'enabled' : key, row[key]]),
  );

function audit(
  tx: DbExecutor,
  ctx: RequestContext,
  entityId: string,
  values: { readonly before?: AuditValues; readonly after: AuditValues },
) {
  return writeAudit(tx, ctx, {
    action: 'polygraph_location.changed',
    entityType: 'polygraph_location',
    entityId,
    ...values,
  });
}

export async function createPolygraphLocation(
  ctx: RequestContext,
  input: CreatePolygraphLocationInput,
  rawKey: string,
): Promise<PolygraphLocation> {
  await admitWrite(ctx);
  const key = idempotencyKeySchema.parse(rawKey);
  const body = createPolygraphLocationSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    const id = randomUUID();
    const claimed = await claim(ctx, tx, {
      operation: 'polygraph_location.create',
      key,
      body,
      resourceId: id,
    });
    if (claimed.replayed) {
      const stored = await readLocation(tx, claimed.resourceId);
      if (!stored) throw new NotFoundError();
      return stored;
    }
    const created = await insertLocation(
      tx,
      { ...body, id, directions: body.directions || null },
      ctx.clock.now(),
    );
    await audit(tx, ctx, id, { after: auditValues(created, EDITABLE) });
    return created;
  });
}

export async function patchPolygraphLocation(
  ctx: RequestContext,
  locationId: string,
  input: PatchPolygraphLocationInput,
  rawKey: string,
): Promise<PolygraphLocation> {
  await admitWrite(ctx);
  const key = idempotencyKeySchema.parse(rawKey);
  const { expectedVersion, directions, ...rest } =
    patchPolygraphLocationSchema.parse(input);
  const changes = {
    ...rest,
    ...(directions === undefined ? {} : { directions: directions || null }),
  };
  return ctx.db.transaction(async (tx) => {
    const claimed = await claim(ctx, tx, {
      operation: 'polygraph_location.update',
      key,
      body: { locationId, expectedVersion, ...changes },
      resourceId: locationId,
    });
    const current = await lockLocation(tx, locationId);
    if (!current) throw new NotFoundError();
    if (claimed.replayed) return current;
    if (current.version !== expectedVersion)
      throw new ConflictError('STALE_STATE');
    const changed = EDITABLE.filter(
      (field) =>
        changes[field] !== undefined && changes[field] !== current[field],
    );
    if (changed.length === 0) return current;
    const updated = await updateLocation(
      tx,
      locationId,
      changes,
      ctx.clock.now(),
    );
    await audit(tx, ctx, locationId, {
      before: auditValues(current, changed),
      after: auditValues(updated, changed),
    });
    return updated;
  });
}
