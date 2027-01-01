import { addDays } from 'date-fns';
import { inArray, sql } from 'drizzle-orm';
import {
  DEFAULT_OFFER_BODY,
  DEFAULT_OFFER_SIGNER_TITLE,
} from '../../../lib/offer-template-default';
import { kyivDate } from '../../../lib/kyiv-date';
import type { DbExecutor } from '../index';
import {
  application,
  appUser,
  entityEvent,
  fileObject,
  offer,
  offerTemplate,
} from '../schema';

export async function seedPerfStatistics(
  tx: DbExecutor,
  verticalIds: readonly string[],
  idOf: (key: string) => string,
  today: string,
): Promise<void> {
  const rows = await tx
    .select({
      id: application.id,
      verticalId: application.verticalId,
      ownerId: application.ownerId,
      rank: application.maxStageReached,
      sentAt:
        sql<Date>`(select min(e.occurred_at) from ${entityEvent} e where e.application_id = ${application}.${sql.identifier('id')} and e.payload->>'to' = 'OFFER')`.mapWith(
          application.createdAt,
        ),
      start: application.stageEnteredAt,
    })
    .from(application)
    .where(inArray(application.verticalId, [...verticalIds]));
  const high = rows.filter((row) => row.rank >= 6 && row.sentAt);
  const author = high[0]?.ownerId;
  if (author) {
    const templateId = idOf('statistics:offer-template');
    await tx.insert(offerTemplate).values({
      id: templateId,
      name: 'Навантаження: офер',
      body: DEFAULT_OFFER_BODY,
      companyName: 'Тестова компанія',
      signerTitle: DEFAULT_OFFER_SIGNER_TITLE,
      isActive: false,
      createdBy: author,
      updatedBy: author,
    });
    for (let offset = 0; offset < high.length; offset += 500) {
      const batch = high.slice(offset, offset + 500);
      await tx.insert(fileObject).values(
        batch.map((row) => {
          const id = idOf(`statistics:file:${row.id}`);
          return {
            id,
            bucket: 'offer' as const,
            storageKey: `${row.verticalId}/${id}`,
            verticalId: row.verticalId,
            ownerType: 'offer' as const,
            ownerId: idOf(`statistics:offer:${row.id}`),
            status: 'PURGED' as const,
            mimeType: 'application/pdf',
            sizeBytes: 1n,
            purgedAt: row.sentAt,
            storageDeletedAt: row.sentAt,
          };
        }),
      );
      await tx.insert(offer).values(
        batch.map((row) => ({
          id: idOf(`statistics:offer:${row.id}`),
          applicationId: row.id,
          versionNo: 1,
          status: row.rank >= 7 ? ('ACCEPTED' as const) : ('SENT' as const),
          createdBy: row.ownerId,
          createdAt: row.sentAt,
          updatedAt: row.start,
          salaryAmountMinor: 150_000n,
          salaryCurrency: 'USD' as const,
          grossNet: 'NET' as const,
          payPeriod: 'MONTH' as const,
          startDate: kyivDate(row.start),
          probationDays: 90,
          letterFileId: idOf(`statistics:file:${row.id}`),
          templateId,
          templateVersion: 1,
          signerId: author,
          signerName: 'Тестовий підписант',
          preparedBy: row.ownerId,
          preparedAt: row.sentAt,
          letterDate: kyivDate(row.sentAt),
          sentBy: row.ownerId,
          validityDays: 30,
          validThrough: kyivDate(addDays(row.sentAt, 29)),
          validUntil: addDays(row.sentAt, 30),
          sentAt: row.sentAt,
          ...(row.rank >= 7
            ? {
                acceptedAt: row.start,
                answeredOn: kyivDate(row.start),
                confirmedStartDate: kyivDate(row.start),
              }
            : {}),
        })),
      );
    }
  }
  const scope = inArray(application.verticalId, [...verticalIds]);
  await tx.execute(sql`insert into app.polygraph (application_id, attempt_no, status, hr_user_id, scheduled_at, reviewed_by, reviewed_at)
    select a.id, 1, case when a.max_stage_reached >= 6 then 'PASSED' else 'FAILED' end,
      (select r.user_id from app.user_role r where r.role = 'HEAD_HR' and r.vertical_id = a.vertical_id order by r.user_id limit 1), a.stage_entered_at,
      (select r.user_id from app.user_role r where r.role = 'HEAD_HR' and r.vertical_id = a.vertical_id order by r.user_id limit 1), a.stage_entered_at
    from ${application} a where ${inArray(sql`a.vertical_id`, [...verticalIds])} and a.max_stage_reached >= 5
      and (a.max_stage_reached >= 6 or a.stage = 'REJECTED')
      and not exists (select from app.polygraph p where p.application_id = a.id)`);
  await tx.execute(sql`with finished as (
    update app.probation p set status = 'PASSED', actual_end_date = p.planned_end_date,
      closed_at = (p.planned_end_date::timestamp at time zone 'Europe/Kyiv'), closed_by = p.created_by
    from ${application} where p.application_id = ${application.id} and ${scope}
      and p.planned_end_date <= ${today}::date and p.status = 'ACTIVE'
    returning p.application_id, p.closed_at
  ), changed as (
    update ${application} set stage = 'PROBATION_PASSED', max_stage_reached = 8,
      stage_entered_at = finished.closed_at, closed_at = finished.closed_at, closed_by = ${application.ownerId}
    from finished where ${application.id} = finished.application_id returning ${application}.*
  ) insert into ${entityEvent} (occurred_at, actor_id, actor_kind, type, vertical_id, application_id, candidate_id, vacancy_id, subject_type, subject_id, payload)
    select stage_entered_at, owner_id, 'USER', 'application.stage_changed', vertical_id, id, candidate_id, vacancy_id, 'application', id::text,
      jsonb_build_object('v', 1, 'from', 'PROBATION', 'to', 'PROBATION_PASSED') from changed`);
  await tx.execute(sql`with reassigned as (
    select ${application.id} as id, ${application.ownerId} as old_owner,
      (select u.id from ${appUser} u join app.user_role r on r.user_id = u.id
        where r.role = 'RECRUITER' and r.vertical_id = ${application.verticalId} and u.id <> ${application.ownerId}
        order by u.id limit 1) as new_owner
    from ${application} where ${scope} and abs(hashtext(${application.id}::text)::bigint) % 11 = 0
  ), history as (
    insert into ${entityEvent} (occurred_at, actor_id, actor_kind, type, vertical_id, application_id, candidate_id, vacancy_id, subject_type, subject_id, payload)
    select a.created_at + interval '1 day', a.owner_id, 'USER', 'application.owner_reassigned', a.vertical_id, a.id, a.candidate_id, a.vacancy_id, 'application', a.id::text,
      jsonb_build_object('v', 1, 'from', r.old_owner, 'to', r.new_owner)
    from ${application} a join reassigned r on r.id = a.id where r.new_owner is not null
    returning application_id, payload
  ) update ${application} set owner_id = (history.payload->>'to')::uuid from history
    where ${application.id} = history.application_id`);
}
