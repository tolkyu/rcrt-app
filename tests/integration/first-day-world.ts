import { offerWriteWorld } from './offer-write-world';

export async function firstDayWorld() {
  const w = await offerWriteWorld();
  const { db, app } = w;

  const reset = async () => {
    await db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from app.probation where application_id = ${app.id}`;
    });
    await w.reset();
    await db.admin`update app.application set team_lead_id = ${w.users.lead.id}
      where id = ${app.id}`;
  };

  const application = async () => {
    const [row] = await db.admin<
      {
        stage: string;
        version: number;
        closedFromStage: string | null;
        reasonCode: string | null;
        closed: boolean;
        closedBy: string | null;
      }[]
    >`select stage, version, closed_from_stage as "closedFromStage",
      closed_reason_code as "reasonCode", closed_at is not null as closed,
      closed_by as "closedBy" from app.application where id = ${app.id}`;
    return row!;
  };

  const probations = () =>
    db.admin<
      {
        id: string;
        offerId: string;
        startDate: string;
        days: number;
        plannedEndDate: string;
        status: string;
        createdBy: string;
      }[]
    >`select id, offer_id as "offerId", start_date::text as "startDate",
      probation_days as days, planned_end_date::text as "plannedEndDate",
      status, created_by as "createdBy"
      from app.probation where application_id = ${app.id}`;

  const offerStatuses = async () => (await w.offers()).map((o) => o.status);

  const counters = async () => {
    const rows = await db.admin<{ stage: string; count: number }[]>`
      select stage, count from app.vacancy_stage_count
      where vacancy_id = ${app.vacancyId}`;
    const byStage = new Map(rows.map((row) => [row.stage, row.count]));
    return (stage: string) => byStage.get(stage) ?? 0;
  };

  const history = () =>
    db.admin<
      {
        type: string;
        payload: Record<string, unknown> & { recipientUserIds?: string[] };
        comment: string | null;
      }[]
    >`select e.type, e.payload, p.data->>'comment' as comment from app.entity_event e
      left join app.entity_event_pii p on p.event_id = e.id
      where e.application_id = ${app.id} and e.type not like 'offer.%'
      order by e.id`;

  const auditMark = async () => {
    const [row] = await db.admin<{ id: string }[]>`
      select coalesce(max(id), 0)::text as id from app.audit_log`;
    return row!.id;
  };

  const auditSince = (mark: string) =>
    db.admin<
      {
        action: string;
        entityType: string;
        candidateId: string;
        before: unknown;
        after: unknown;
        details: unknown;
      }[]
    >`select action, entity_type as "entityType",
      candidate_id as "candidateId", before, after, details
      from app.audit_log where id > ${mark}::bigint
      and entity_id = ${app.id} order by id`;

  const feed = () =>
    db.admin`select kind from app.change_feed where entity_id = ${app.id}`;

  const candidateName = async () => {
    const [row] = await db.admin<{ name: string }[]>`
      select full_name as name from app.candidate
      where id = ${app.candidateId}`;
    return row!.name;
  };

  return {
    ...w,
    reset,
    application,
    probations,
    offerStatuses,
    counters,
    history,
    auditMark,
    auditSince,
    feed,
    candidateName,
  };
}

export type FirstDayWorld = Awaited<ReturnType<typeof firstDayWorld>>;
