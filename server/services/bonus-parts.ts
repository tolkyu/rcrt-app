import { sql } from 'drizzle-orm';
import { BONUS_PART_STATES } from '../../lib/bonus-options';
import { bonusCsv } from '../../lib/bonus-csv';
import { writeAudit } from '../audit';
import {
  bonusPartListQuerySchema,
  bonusPartExportQuerySchema,
  type BonusPartExportQuery,
  RECIPIENT_CURSOR,
  type ApplicationBonus,
  type BonusPartList,
  type BonusPartListQuery,
  type BonusPartOptions,
} from '../../lib/schemas/bonus-parts';
import {
  decodeTimeUuidCursor,
  encodeTimeUuidCursor,
} from '../../lib/schemas/cursor';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import { bonusPartScope, scopeWhere } from '../authz/scopes';
import {
  isFinanceAssignment,
  type UserId,
  type VerticalId,
} from '../authz/types';
import { vacancyReadWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import type { PartState } from '../domain/bonus/types';
import { NotFoundError, ValidationError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findBonusApplication,
  listApplicationBonusParts,
  listBonusParts,
  listBonusExportRows,
  listBonusPartValues,
  sumBonusParts,
  type BonusPartCursor,
} from '../repositories/bonus-part-list';
import { money } from './shared/bonus-change';

type PartRow = Awaited<ReturnType<typeof listApplicationBonusParts>>[number];

const UNPAID: readonly PartState[] = ['PLANNED', 'EARNED'];
const EXPORT_LIMIT = 10_000;

const toPart = (row: PartRow) => ({
  id: row.id,
  kind: row.kind,
  share: row.share,
  state: row.state,
  amountMinor: row.amountMinor.toString(),
  expectedOn: row.expectedOn,
  earnedOn: row.earnedOn,
  payoutMonth: row.payoutMonth?.slice(0, 7) ?? null,
  recruiter: row.recruiter,
});

function parseCursor(
  value: string,
  sort: BonusPartCursor['sort'],
): BonusPartCursor {
  if (sort === 'date') {
    const found = decodeTimeUuidCursor(value);
    if (found)
      return { sort, day: found.at.toISOString().slice(0, 10), id: found.id };
  } else {
    const match = RECIPIENT_CURSOR.exec(value);
    if (match && !Number.isNaN(Date.parse(match[1]!)))
      return { sort, day: match[1]!, holderId: match[2]!, id: match[3]! };
  }
  throw new ValidationError([{ path: 'query.cursor', code: 'invalid_cursor' }]);
}

const nextCursorOf = (
  last: { sortDay: string; id: string; recruiter: { id: string } },
  sort: BonusPartCursor['sort'],
) =>
  sort === 'date'
    ? encodeTimeUuidCursor({
        at: new Date(`${last.sortDay}T00:00:00.000Z`),
        id: last.id,
      })
    : `${last.sortDay}_${last.recruiter.id}_${last.id}`;

export async function listBonusPartOptions(
  ctx: RequestContext,
): Promise<BonusPartOptions> {
  requirePermission(ctx.auth, 'bonus.read');
  const rows = await listBonusPartValues(
    ctx.db,
    scopeWhere(ctx.auth, 'bonus.read', bonusPartScope),
  );
  const collator = new Intl.Collator('uk');
  const unique = <T extends { id: string }>(
    items: readonly T[],
    label: (item: T) => string,
  ) =>
    [...new Map(items.map((item) => [item.id, item])).values()].sort((a, b) =>
      collator.compare(label(a), label(b)),
    );
  return {
    positions: unique(
      rows.flatMap((row) =>
        row.positionId && row.positionName
          ? [{ id: row.positionId, name: row.positionName }]
          : [],
      ),
      (item) => item.name,
    ),
    recruiters: unique(
      rows.map((row) => ({
        id: row.recruiterId,
        fullName: row.recruiterName,
        isActive: row.recruiterActive,
      })),
      (item) => item.fullName,
    ),
    verticals: unique(
      rows.map((row) => ({ id: row.verticalId, name: row.verticalName })),
      (item) => item.name,
    ),
  };
}

function bonusPartReadQuery(ctx: RequestContext, input: BonusPartListQuery) {
  const { auth } = ctx;
  requirePermission(auth, 'bonus.read');
  const { state, cursor, limit, sort, ...filters } =
    bonusPartListQuerySchema.parse(input);
  const ownOnly = auth.grants
    .get('bonus.read')!
    .every(({ scope }) => scope.kind === 'OWN');
  if (ownOnly && filters.recipientId && filters.recipientId !== auth.userId)
    throw new NotFoundError();

  const scope = scopeWhere(auth, 'bonus.read', bonusPartScope);
  const finance = auth.assignments.some(isFinanceAssignment);
  const linksAny = !finance && hasAnyGrant(auth, 'application.read');
  return {
    scope,
    applicationReadable: linksAny ? applicationReadWhere(auth) : sql`false`,
    vacancyReadable:
      !finance && hasAnyGrant(auth, 'vacancy.read')
        ? vacancyReadWhere(auth)
        : sql`false`,
    filters,
    states: state ? [state] : filters.payoutMonth ? null : UNPAID,
    sort,
    cursor: cursor ? parseCursor(cursor, sort) : null,
    limit,
  };
}

export async function exportBonusParts(
  ctx: RequestContext,
  input: BonusPartExportQuery,
): Promise<string> {
  requirePermission(ctx.auth, 'bonus.read');
  const query = bonusPartExportQuerySchema.parse(input);
  const args = bonusPartReadQuery(ctx, query);
  const rows = await listBonusExportRows(ctx.db, {
    ...args,
    limit: EXPORT_LIMIT + 1,
  });
  if (rows.length > EXPORT_LIMIT)
    throw new ValidationError([], 'TOO_MANY_ROWS');
  const csv = bonusCsv(rows);
  const { payoutMonth, ...auditFilters } = args.filters;
  await writeAudit(ctx.db, ctx, {
    action: 'bonus.exported',
    details: {
      rowCount: rows.length,
      ...auditFilters,
      ...(payoutMonth
        ? { payoutMonth: Number(payoutMonth.replace('-', '')) }
        : {}),
      states: [...(args.states ?? BONUS_PART_STATES)],
      sort: args.sort,
    },
  });
  return csv;
}

export async function listBonusPartsFor(
  ctx: RequestContext,
  input: BonusPartListQuery,
): Promise<BonusPartList> {
  const args = bonusPartReadQuery(ctx, input);
  const { scope, filters, sort, limit } = args;
  const [rows, sums] = await Promise.all([
    listBonusParts(ctx.db, {
      ...args,
      limit: limit + 1,
    }),
    sumBonusParts(ctx.db, scope, filters),
  ]);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      ...toPart(row),
      verticalId: row.verticalId,
      candidate: {
        number: row.candidateNumber,
        fullName: row.candidateName,
      },
      vacancyTitle: row.vacancyTitle,
      positionName: row.positionName,
      ...(row.linked && {
        link: {
          candidateId: row.candidateId,
          applicationId: row.applicationId,
          vacancyId: row.vacancyLinked ? row.vacancyId : null,
        },
      }),
    })),
    totals: Object.fromEntries(
      BONUS_PART_STATES.map((partState) => {
        const sum = sums.find((entry) => entry.state === partState);
        return [
          partState,
          { count: sum?.count ?? 0, amountMinor: sum?.amountMinor ?? '0' },
        ];
      }),
    ) as BonusPartList['totals'],
    nextCursor: rows.length > limit && last ? nextCursorOf(last, sort) : null,
  };
}

export async function getApplicationBonus(
  ctx: RequestContext,
  rawId: string,
): Promise<ApplicationBonus> {
  const { auth } = ctx;
  if (auth.assignments.some(isFinanceAssignment)) throw new NotFoundError();
  requirePermission(auth, 'application.read');
  requirePermission(auth, 'bonus.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const found = await findBonusApplication(
    ctx.db,
    id,
    applicationReadWhere(auth),
    candidateRowReadWhere(auth),
  );
  if (!found) throw new NotFoundError();
  const parts = await listApplicationBonusParts(
    ctx.db,
    id,
    scopeWhere(auth, 'bonus.read', bonusPartScope),
  );
  const seesTerms = can(auth, 'bonus.read', {
    type: 'bonus_part',
    id,
    verticalId: found.verticalId as VerticalId,
    state: 'PLANNED',
    ownerId: found.ownerId as UserId,
    recipientId: null,
  });
  if (!seesTerms && parts.length === 0) throw new NotFoundError();
  return {
    terms:
      seesTerms && found.amountMinor !== null && found.scheme !== null
        ? { amountMinor: money(found.amountMinor)!, scheme: found.scheme }
        : null,
    parts: parts.map(toPart),
  };
}
