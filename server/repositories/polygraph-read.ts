import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { POLYGRAPH_STATUSES } from '../../lib/polygraph-options';
import { polygraphAttemptReadSchema } from '../../lib/schemas/polygraph-read';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  polygraph,
  polygraphLocation,
  polygraphResult,
} from '../db/schema';
import { utc } from './candidate-card-interview';

export const neutralAttemptRowSchema = z.object({
  status: z.enum(POLYGRAPH_STATUSES),
  scheduledAt: z.iso.datetime().nullable(),
  canReadReturn: z.boolean(),
});
export function cardPolygraphColumn(restricted: SQL) {
  return sql<
    string | null
  >`(select jsonb_build_object('status', p.status, 'scheduledAt', ${utc(sql`p.scheduled_at`)}, 'canReadReturn', coalesce(${restricted}, false))::text from ${polygraph} p where p.application_id = ${application.id} order by p.attempt_no desc limit 1)`;
}

export const attemptReadRowSchema = polygraphAttemptReadSchema
  .omit({ state: true })
  .extend({
    status: z.enum(POLYGRAPH_STATUSES),
    restricted: z.boolean(),
    cancelledAt: z.iso.datetime().nullable(),
    locationId: z.uuid().nullable(),
    rescheduledAt: z.iso.datetime().nullable(),
  });
export type AttemptReadRow = z.infer<typeof attemptReadRowSchema>;

export async function readPolygraphAttempts(
  db: DbExecutor,
  applicationId: string,
  read: SQL,
  restricted: SQL,
  includePlanning = false,
) {
  const hr = alias(appUser, 'polygraph_hr');
  const protection = sql`coalesce(${restricted}, false)`;
  const locationId = includePlanning
    ? sql`case when ${protection} then ${polygraph.locationId} end`
    : sql`null::uuid`;
  const rescheduledAt = includePlanning
    ? utc(sql`${polygraph.rescheduledAt}`)
    : sql`null::text`;
  const revisions = sql`coalesce((select jsonb_agg(jsonb_build_object(
    'id', r.id, 'revisionNo', r.revision_no, 'outcome', r.outcome, 'comment', r.comment,
    'fileId', r.file_id, 'recordedBy', r.recorded_by, 'recordedAt', ${utc(sql`r.recorded_at`)},
    'recordedByName', u.full_name, 'recordedByActive', u.is_active,
    'returnedBy', r.returned_by, 'returnedAt', ${utc(sql`r.returned_at`)}, 'returnComment', r.return_comment
  ) order by r.revision_no) from ${polygraphResult} r join ${appUser} u on u.id = r.recorded_by where r.polygraph_id = ${polygraph.id}), '[]'::jsonb)`;
  const rows = await db
    .select({
      data: sql<string>`(jsonb_build_object(
      'status', ${polygraph.status}, 'scheduledAt', ${utc(sql`${polygraph.scheduledAt}`)},
      'cancelledAt', ${utc(sql`${polygraph.cancelledAt}`)}, 'restricted', ${protection},
      'locationId', ${locationId}, 'rescheduledAt', ${rescheduledAt},
      'hrName', ${hr.fullName}, 'city', ${polygraph.city}, 'address', ${polygraph.address},
      'directions', case when ${polygraphLocation.city} = ${polygraph.city} and ${polygraphLocation.address} = ${polygraph.address} then ${polygraph.directions} end
    ) || case when ${polygraph.status} in ('PASSED', 'FAILED', 'NOT_CONFIRMED') then jsonb_build_object('result', ${polygraph.status}) else '{}'::jsonb end
    || case when ${protection} then jsonb_build_object(
      'id', ${polygraph.id}, 'attemptNo', ${polygraph.attemptNo}, 'hrUserId', ${polygraph.hrUserId},
      'noShowComment', ${polygraph.noShowComment}, 'reviewComment', ${polygraph.reviewComment},
      'reviewedAt', ${utc(sql`${polygraph.reviewedAt}`)}, 'reviewedBy', ${polygraph.reviewedBy}, 'revisions', ${revisions}
    ) else '{}'::jsonb end)::text`,
    })
    .from(application)
    .innerJoin(polygraph, eq(polygraph.applicationId, application.id))
    .leftJoin(hr, eq(hr.id, polygraph.hrUserId))
    .leftJoin(polygraphLocation, eq(polygraphLocation.id, polygraph.locationId))
    .where(
      and(
        eq(application.id, applicationId),
        read,
        sql`(${protection} or ${polygraph.attemptNo} = (select max(p.attempt_no) from ${polygraph} p where p.application_id = ${application.id}))`,
      ),
    )
    .orderBy(desc(polygraph.attemptNo));
  return rows.map(({ data }) => attemptReadRowSchema.parse(JSON.parse(data)));
}
