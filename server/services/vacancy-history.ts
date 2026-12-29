import { z } from 'zod';
import { vacancyHistoryDataSchema } from '../../lib/schemas/vacancy-history';
import type {
  VacancyHistoryEvent,
  VacancyHistoryPage,
  VacancyHistoryQuery,
} from '../../lib/schemas/vacancy-history-page';
import {
  VACANCY_HISTORY_EVENT_TYPES,
  VACANCY_HISTORY_PAGE_SIZE,
  type VacancyHistoryEventType,
} from '../../lib/vacancy-history-types';
import { candidateRowReadWhere } from '../authz/candidate-scope';
import { vacancyHistoryWhere, vacancyReadWhere } from '../authz/vacancy-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { EVENT_PAYLOADS } from '../events';
import { ValidationError } from '../http/errors';
import { logger } from '../observability/logger';
import {
  findPositionNames,
  findUserNames,
  vacancyHistoryQuery,
  type VacancyHistoryRow,
} from '../repositories/vacancy-history';
import {
  openHistoryCursor,
  sealHistoryCursor,
} from '../security/candidate-cursor';
import { PROBATION_FACTS } from './shared/probation-history';
import { movedVacancyData } from './shared/moved-vacancy';
import { readableVacancy } from './vacancy-application';

interface Names {
  readonly users: ReadonlyMap<string, string>;
  readonly positions: ReadonlyMap<string, string>;
}

const isHistoryType = (value: string): value is VacancyHistoryEventType =>
  (VACANCY_HISTORY_EVENT_TYPES as readonly string[]).includes(value);

function payloadOf<T extends VacancyHistoryEventType>(
  row: VacancyHistoryRow,
  type: T,
): z.output<(typeof EVENT_PAYLOADS)[T]> | undefined {
  const stored = Object.fromEntries(
    Object.entries(row.payload).filter(([key]) => key !== 'v'),
  );
  const parsed = EVENT_PAYLOADS[type].safeParse(stored);
  if (parsed.success)
    return parsed.data as z.output<(typeof EVENT_PAYLOADS)[T]>;
  logger.warn(
    { eventId: row.id.toString(), type },
    'vacancy history payload does not match its schema',
  );
  return undefined;
}

function changesOf(row: VacancyHistoryRow, fields: readonly string[]) {
  const parsed = vacancyHistoryDataSchema.safeParse(row.side);
  return parsed.success &&
    parsed.data.changes.every(({ field }) => fields.includes(field))
    ? parsed.data.changes
    : undefined;
}

const positionIdsOf = (row: VacancyHistoryRow): string[] =>
  (row.type === 'vacancy.updated'
    ? (vacancyHistoryDataSchema.safeParse(row.side).data?.changes ?? [])
    : []
  ).flatMap((change) =>
    change.field === 'positionId'
      ? [change.old, change.new].filter((id) => id !== null)
      : [],
  );

function userIdsOf(row: VacancyHistoryRow): string[] {
  switch (row.type) {
    case 'vacancy.team_lead_assigned':
      return [payloadOf(row, row.type)?.teamLeadId].filter(
        (id) => id !== undefined,
      );
    case 'vacancy.team_lead_changed': {
      const payload = payloadOf(row, row.type);
      return payload
        ? [payload.from, payload.to].filter((id) => id !== null)
        : [];
    }
    case 'vacancy.recruiter_assigned':
    case 'vacancy.recruiter_unassigned':
      return [payloadOf(row, row.type)?.userId].filter(
        (id) => id !== undefined,
      );
    default:
      return [];
  }
}

function present(row: VacancyHistoryRow, names: Names): VacancyHistoryEvent {
  if (!isHistoryType(row.type))
    throw new Error('History row outside the requested types');
  const type = row.type;
  const base = {
    id: row.id.toString(),
    occurredAt: row.occurredAt.toISOString(),
    actor: row.actor?.id ? row.actor : null,
  };
  const userId = userIdsOf(row)[0];
  const user = userId ? (names.users.get(userId) ?? null) : null;
  const candidate =
    row.candidateId && row.candidateName && row.applicationId
      ? {
          id: row.candidateId,
          applicationId: row.applicationId,
          fullName: row.candidateName,
        }
      : null;
  switch (type) {
    case 'vacancy.created':
    case 'vacancy.deleted':
      return { ...base, type };
    case 'vacancy.updated': {
      const payload = payloadOf(row, type);
      if (!payload) return { ...base, type };
      const changes = changesOf(row, payload.fields);
      const positions = Object.fromEntries(
        positionIdsOf(row).flatMap((id) => {
          const name = names.positions.get(id);
          return name ? [[id, name]] : [];
        }),
      );
      return {
        ...base,
        type,
        data: {
          fields: payload.fields,
          ...(changes ? { changes, positions } : {}),
        },
      };
    }
    case 'vacancy.status_changed': {
      const data = payloadOf(row, type);
      const reason =
        data?.to === 'CANCELLED'
          ? z.object({ reason: z.string() }).safeParse(row.side).data?.reason
          : undefined;
      return {
        ...base,
        type,
        data: data && {
          from: data.from,
          to: data.to,
          ...(reason ? { reason } : {}),
        },
      };
    }
    case 'vacancy.bonus_changed': {
      const payload = payloadOf(row, type);
      const reason = z.object({ reason: z.string() }).safeParse(row.side)
        .data?.reason;
      return {
        ...base,
        type,
        data: payload && {
          from: payload.from,
          to: payload.to,
          ...(reason ? { reason } : {}),
        },
      };
    }
    case 'bonus.change_requested': {
      const payload = payloadOf(row, type);
      const reason = z.object({ reason: z.string() }).safeParse(row.side)
        .data?.reason;
      return {
        ...base,
        type,
        data: payload && {
          mode: payload.mode,
          amountMinor: payload.amountMinor,
          ...(reason ? { reason } : {}),
        },
      };
    }
    case 'bonus.change_declined': {
      const side = z.object({ reason: z.string() }).safeParse(row.side);
      return { ...base, type, data: side.data };
    }
    case 'bonus.change_approved':
    case 'bonus.change_withdrawn':
      return { ...base, type };
    case 'vacancy.urgency_changed':
      return { ...base, type, data: payloadOf(row, type) };
    case 'vacancy.priority_override_changed':
      return { ...base, type, data: payloadOf(row, type) };
    case 'vacancy.team_lead_changed': {
      const payload = payloadOf(row, type);
      return {
        ...base,
        type,
        data: payload && {
          from: names.users.get(payload.from) ?? null,
          to: payload.to ? (names.users.get(payload.to) ?? null) : null,
          removed: payload.to === null,
        },
      };
    }
    case 'vacancy.team_lead_assigned':
    case 'vacancy.recruiter_unassigned':
      return { ...base, type, data: userId ? { user } : undefined };
    case 'vacancy.recruiter_assigned': {
      const payload = payloadOf(row, type);
      return {
        ...base,
        type,
        data: payload && { user, how: payload.method ?? 'CREATOR' },
      };
    }
    case 'application.created': {
      const payload = payloadOf(row, type);
      return {
        ...base,
        type,
        candidate,
        data: payload && { sourceType: payload.sourceType },
      };
    }
    case 'application.stage_changed': {
      const payload = payloadOf(row, type);
      return {
        ...base,
        type,
        candidate,
        data: payload && {
          from: payload.from,
          to: payload.to,
          ...(payload.via === 'FIRST_DAY_NO_SHOW'
            ? { noShow: true as const }
            : {}),
        },
      };
    }
    case 'application.force_moved': {
      const payload = payloadOf(row, type);
      return {
        ...base,
        type,
        candidate,
        data: payload && { from: payload.from, to: payload.to },
      };
    }
    case 'probation.started':
    case 'probation.passed':
    case 'probation.failed':
    case 'probation.corrected':
    case 'probation.reopened':
      return {
        ...base,
        type,
        candidate,
        data: PROBATION_FACTS[type].safeParse(row.payload).data,
      };
    case 'application.vacancy_changed':
      return {
        ...base,
        type,
        candidate,
        data: payloadOf(row, type) && movedVacancyData(row),
      };
    case 'application.owner_reassigned':
      return { ...base, type, candidate };
    default: {
      const unreachable: never = type;
      throw new Error(`Unhandled history type ${String(unreachable)}`);
    }
  }
}

export async function listVacancyHistoryPage(
  ctx: RequestContext,
  rawId: string,
  { cursor: cursorText }: VacancyHistoryQuery,
): Promise<VacancyHistoryPage> {
  const vacancy = await readableVacancy(ctx, rawId);
  const secret = rateLimitSecret();
  const context = `vacancy:${vacancy.id}:${ctx.auth.userId}`;
  const cursor = cursorText
    ? openHistoryCursor(cursorText, context, secret)
    : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: 'query.cursor', code: 'custom' }]);
  const rows = await vacancyHistoryQuery(ctx.db, {
    scope: vacancyHistoryWhere(ctx.auth, vacancy),
    candidateReadable: candidateRowReadWhere(ctx.auth),
    vacancyReadable: vacancyReadWhere(ctx.auth),
    cursor,
    limit: VACANCY_HISTORY_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, VACANCY_HISTORY_PAGE_SIZE);
  const [users, positions] = await Promise.all([
    findUserNames(ctx.db, [...new Set(page.flatMap(userIdsOf))]),
    findPositionNames(ctx.db, vacancy.verticalId, [
      ...new Set(page.flatMap(positionIdsOf)),
    ]),
  ]);
  const last = page.at(-1);
  return {
    items: page.map((row) => present(row, { users, positions })),
    nextCursor:
      rows.length > VACANCY_HISTORY_PAGE_SIZE && last
        ? sealHistoryCursor(
            { occurredAt: last.occurredAt, eventId: last.id },
            context,
            secret,
          )
        : null,
  };
}
