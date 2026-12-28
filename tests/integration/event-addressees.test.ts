import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import { createDatabase } from '../../server/db';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { appendEvent } from '../../server/events';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import {
  finalizeDueHandover,
  systemContextOf,
} from '../../server/services/application-handover';
import { moveApplicationBack } from '../../server/services/application-move-back';
import {
  acceptByTeamLead,
  declineByTeamLead,
} from '../../server/services/application-tl-decision';
import { submitToTeamLead } from '../../server/services/application-transition-screening';
import { undoApplicationClose } from '../../server/services/application-undo';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { writeApplicationClose } from '../../server/services/shared/application-close-write';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import { rewound } from '../support/rewound';
import { createTemporaryDatabase } from './temporary-database';

const OWNER = 'recruiter1.gambling@demo';
const SOURCER = 'recruiter2.gambling@demo';
const LEAD = 'vasyl.tl@demo';
const NEXT_LEAD = 'taras.tl@demo';
const HEAD = 'head.recruiter.gambling@demo';
const ADMIN = 'admin@demo';

const idOf = (email: string) => demoId(`user:${email}`);
let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let database: ReturnType<typeof createDatabase>;
let applicationId: string;
let candidateId: string;
let vacancyId: string;
let since = 0n;
let now = new Date('2027-01-11T09:00:00Z');
const clock = { now: () => now };

beforeAll(async () => {
  temporary = await createTemporaryDatabase();
  await seedDemo(temporary.source);
  await seedDemoVacancies(temporary.source);
  await seedDemoCandidates(temporary.source);
  database = createDatabase(temporary.source.DATABASE_URL);
  await temporary.admin`update app.app_user set activated_at = created_at
    where activated_at is null and is_active`;
  const [row] = await temporary.admin`
    select a.id, a.candidate_id, a.vacancy_id from app.application a
    join app.candidate c on c.id = a.candidate_id and c.vertical_id = a.vertical_id
    join app.vacancy v on v.id = a.vacancy_id and v.status = 'OPEN'
    where a.vertical_id = ${DEMO_VERTICALS.gambling} and a.stage = 'SUBMITTED_TO_TL'
      and a.deleted_at is null order by a.id limit 1`;
  applicationId = row!.id as string;
  candidateId = row!.candidate_id as string;
  vacancyId = row!.vacancy_id as string;
}, 180_000);
afterAll(async () => {
  await database.close();
  await temporary.drop();
});

beforeEach(async () => {
  now = new Date(now.getTime() + 60_000);
  const { admin } = temporary;
  await admin`delete from app.rate_limit_bucket`;
  await admin`update app.app_user set is_active = true, deactivated_at = null,
    deactivated_by = null`;
  await admin`update app.vacancy set team_lead_id = ${idOf(LEAD)} where id = ${vacancyId}`;
  await place('SUBMITTED_TO_TL');
  const [last] =
    await admin`select coalesce(max(id), 0)::text as id from app.entity_event`;
  since = BigInt(last!.id as string);
});

const recount = async () => {
  await temporary.admin`delete from app.vacancy_stage_count where vacancy_id = ${vacancyId}`;
  await temporary.admin`insert into app.vacancy_stage_count (vacancy_id, stage, count)
    select vacancy_id, stage, count(*) from app.application
    where vacancy_id = ${vacancyId} and deleted_at is null group by vacancy_id, stage`;
};

async function place(stage: 'IN_WORK' | 'SUBMITTED_TO_TL') {
  const submitted = stage === 'SUBMITTED_TO_TL';
  await rewound(
    temporary.admin,
    (tx) => tx`update app.application set stage = ${stage},
    max_stage_reached = ${submitted ? 3 : 2}, tl_decision = ${submitted ? 'PENDING' : null},
    tl_decided_at = null, tl_decided_by = null, tl_rejected_at = null,
    owner_id = ${idOf(OWNER)}, sourcer_id = ${idOf(SOURCER)},
    team_lead_id = ${submitted ? idOf(LEAD) : null},
    closed_at = null, closed_by = null, closed_from_stage = null, closed_reason_code = null,
    handover_due_at = null, handover_at = null where id = ${applicationId}`,
  );
  await recount();
}

function as(email: string): RequestContext {
  return {
    auth: buildAuthContext({
      userId: idOf(email) as UserId,
      roles: DEMO_USERS.find((user) => user.email === email)!.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    identity: {},
    db: database.db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  } as unknown as RequestContext;
}

const version = async () =>
  (
    await temporary.admin`select version from app.application where id = ${applicationId}`
  )[0]!.version as number;

const written = async () =>
  (
    await temporary.admin`select type, payload from app.entity_event
      where id > ${since.toString()} order by id`
  ).map((row) => ({
    type: row.type as string,
    payload: row.payload as Record<string, unknown>,
  }));
const addressedBy = async (type: string) =>
  (await written()).find((event) => event.type === type)?.payload
    .recipientUserIds;
const ids = (...emails: string[]) => emails.map(idOf).sort();

const submit = async (email: string) =>
  submitToTeamLead(
    as(email),
    applicationId,
    {
      expectedVersion: await version(),
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      screeningNotes: 'Нотатки',
      tlSummary: 'Резюме',
    },
    randomUUID(),
  );
const accept = async (email: string) =>
  acceptByTeamLead(
    as(email),
    applicationId,
    { expectedVersion: await version() },
    randomUUID(),
  );
const decline = async (email: string) =>
  declineByTeamLead(
    as(email),
    applicationId,
    {
      expectedVersion: await version(),
      reasonCode: 'TL_DECLINED_PROFILE',
    },
    randomUUID(),
  );
const handOver = () => {
  now = new Date(now.getTime() + 10_000);
  return finalizeDueHandover(
    systemContextOf(as(ADMIN), database.db),
    applicationId,
  );
};
const undo = async (email: string) =>
  undoApplicationClose(
    as(email),
    applicationId,
    { expectedVersion: await version() },
    randomUUID(),
  );
const reject = async (email: string) =>
  rejectApplication(
    as(email),
    applicationId,
    {
      expectedVersion: await version(),
      reasonCode: 'SALARY_MISMATCH',
    },
    randomUUID(),
  );
const withdraw = async (email: string) =>
  withdrawApplication(
    as(email),
    applicationId,
    { expectedVersion: await version() },
    randomUUID(),
  );
const moveBack = async (email: string) =>
  moveApplicationBack(
    as(email),
    applicationId,
    { expectedVersion: await version(), comment: 'Повторний скринінг' },
    randomUUID(),
  );
const deactivate = (email: string) =>
  temporary.admin`update app.app_user set is_active = false, deactivated_at = ${now},
    deactivated_by = ${idOf(ADMIN)} where id = ${idOf(email)}`;
const changeLead = async (to: string) => {
  const [row] =
    await temporary.admin`select version from app.vacancy where id = ${vacancyId}`;
  return setVacancyTeamLead(as(HEAD), vacancyId, {
    teamLeadId: idOf(to),
    expectedVersion: row!.version as number,
  });
};
const moveOthersToWork = async () => {
  await temporary.admin`update app.application set stage = 'NEW', max_stage_reached = 1,
    tl_decision = null, team_lead_id = null
    where vacancy_id = ${vacancyId} and id <> ${applicationId}
      and stage not in ('NEW', 'IN_WORK', 'REJECTED', 'WITHDRAWN', 'PROBATION_FAILED')`;
  await recount();
};

describe('addressees of part 3.1 events [D93, D177]', () => {
  it.each([OWNER, ADMIN])(
    'a submission by %s is for the Team Lead',
    async (actor) => {
      await place('IN_WORK');
      await submit(actor);
      expect(await addressedBy('application.stage_changed')).toEqual(ids(LEAD));
      expect(await addressedBy('interview.completed')).toBeUndefined();
    },
  );

  it.each([
    [LEAD, ids(OWNER)],
    [OWNER, ids(LEAD)],
    [HEAD, ids(OWNER, LEAD)],
  ])('an acceptance recorded by %s', async (actor, expected) => {
    await accept(actor);
    expect(await addressedBy('application.tl_accepted')).toEqual(expected);
  });

  it('a decline by the Team Lead reaches the owner at the hand-over, not before', async () => {
    await decline(LEAD);
    expect(await addressedBy('application.stage_changed')).toBeUndefined();
    expect(await handOver()).toBe(true);
    expect(await addressedBy('application.handed_over')).toEqual(ids(OWNER));
  });

  it.each([
    [OWNER, undefined],
    [HEAD, ids(OWNER)],
  ])(
    'a decline on behalf by %s tells the Team Lead at once',
    async (actor, atHandOver) => {
      await decline(actor);
      expect(await addressedBy('application.stage_changed')).toEqual(ids(LEAD));
      expect(await handOver()).toBe(true);
      expect(await addressedBy('application.handed_over')).toEqual(atHandOver);
    },
  );

  it('a revocation repeats the addressees of the hand-over, whoever is active now', async () => {
    await decline(LEAD);
    await handOver();
    await deactivate(OWNER);
    await undo(HEAD);
    expect(await addressedBy('application.handover_revoked')).toEqual(
      ids(OWNER),
    );
  });

  it('a revocation does not address the person who undoes', async () => {
    await temporary.admin`update app.application set owner_id = ${idOf(HEAD)}
      where id = ${applicationId}`;
    await decline(LEAD);
    await handOver();
    expect(await addressedBy('application.handed_over')).toEqual(ids(HEAD));
    await undo(HEAD);
    const revoked = (await written()).find(
      (event) => event.type === 'application.handover_revoked',
    );
    expect(revoked!.payload).toEqual({ v: 1 });
  });

  it('a revocation of a hand-over without addressees has none', async () => {
    await decline(OWNER);
    await handOver();
    await undo(HEAD);
    const revoked = (await written()).find(
      (event) => event.type === 'application.handover_revoked',
    );
    expect(revoked!.payload).toEqual({ v: 1 });
  });

  it.each([
    ['IN_WORK', HEAD, ids(OWNER)],
    ['IN_WORK', OWNER, undefined],
    ['SUBMITTED_TO_TL', ADMIN, ids(OWNER)],
  ] as const)(
    'a rejection at %s by %s reaches the owner unless the owner did it',
    async (stage, actor, expected) => {
      await place(stage);
      await reject(actor);
      expect(await addressedBy('application.stage_changed')).toEqual(expected);
    },
  );

  it.each([
    ['SUBMITTED_TO_TL', ids(LEAD)],
    ['IN_WORK', undefined],
  ] as const)('a withdrawal at %s', async (stage, expected) => {
    await place(stage);
    await withdraw(OWNER);
    expect(await addressedBy('application.stage_changed')).toEqual(expected);
  });

  it('a rejection from the vacancy delete dialog reaches the owner', async () => {
    await place('IN_WORK');
    const actual = await version();
    const ctx = as(HEAD);
    await database.db.transaction((tx) =>
      writeApplicationClose(ctx, tx, {
        id: applicationId,
        storedVersion: actual,
        expectedVersion: actual,
        fromStage: 'IN_WORK',
        stage: 'REJECTED',
        reasonCode: 'SALARY_MISMATCH',
        comment: undefined,
        now,
      }),
    );
    expect(await addressedBy('application.stage_changed')).toEqual(ids(OWNER));
  });

  it('a move back before the polygraph has no addressees', async () => {
    await moveBack(HEAD);
    expect(await addressedBy('application.stage_changed')).toBeUndefined();
  });

  it.each([
    ['a rejection by HR', () => reject('hr@demo'), ids(OWNER, LEAD)],
    [
      'a move back by the Head Recruiter',
      () => moveBack(HEAD),
      ids(OWNER, LEAD),
    ],
    ['a withdrawal by the owner', () => withdraw(OWNER), ids(LEAD)],
  ])(
    '%s at the polygraph is for the owner and the Team Lead',
    async (_name, act, expected) => {
      await temporary.admin`update app.application set stage = 'POLYGRAPH',
        max_stage_reached = 5, tl_decision = 'ACCEPTED', tl_decided_at = ${now},
        tl_decided_by = ${idOf(LEAD)}, tl_decided_for = ${idOf(LEAD)}
        where id = ${applicationId}`;
      await recount();
      await act();
      expect(await addressedBy('application.stage_changed')).toEqual(expected);
    },
  );

  it('a new Team Lead is told once, on the vacancy event', async () => {
    await place('IN_WORK');
    await moveOthersToWork();
    await changeLead(NEXT_LEAD);
    expect(await addressedBy('vacancy.team_lead_changed')).toEqual(
      ids(NEXT_LEAD),
    );
    expect(
      (await written()).filter((event) => event.payload.recipientUserIds),
    ).toHaveLength(1);
  });

  it('a first assignment also reaches the recruiters of the vacancy, but not the actor', async () => {
    await place('IN_WORK');
    await moveOthersToWork();
    await temporary.admin`update app.vacancy set team_lead_id = null where id = ${vacancyId}`;
    await temporary.admin`delete from app.vacancy_recruiter where vacancy_id = ${vacancyId}`;
    for (const email of [OWNER, HEAD])
      await temporary.admin`insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by)
        values (${vacancyId}, ${idOf(email)}, ${idOf(HEAD)})`;
    await changeLead(NEXT_LEAD);
    expect(await addressedBy('vacancy.team_lead_assigned')).toEqual(
      ids(OWNER, NEXT_LEAD),
    );
  });

  it('a Team Lead who appoints themselves is not told', async () => {
    await place('IN_WORK');
    await moveOthersToWork();
    await temporary.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${idOf(HEAD)}, 'TEAM_LEAD', ${DEMO_VERTICALS.gambling})`;
    try {
      await changeLead(HEAD);
      const changed = (await written()).find(
        (event) => event.type === 'vacancy.team_lead_changed',
      );
      expect(changed!.payload.to).toBe(idOf(HEAD));
      expect(changed!.payload.recipientUserIds).toBeUndefined();
    } finally {
      await temporary.admin`delete from app.user_role
        where user_id = ${idOf(HEAD)} and role = 'TEAM_LEAD'`;
    }
  });

  it('a revocation reads the hand-over of its own application', async () => {
    await decline(LEAD);
    await handOver();
    const [other] =
      await temporary.admin`select id, candidate_id from app.application
        where vacancy_id = ${vacancyId} and id <> ${applicationId} limit 1`;
    await database.db.transaction((tx) =>
      appendEvent(tx, as(HEAD), {
        type: 'application.handed_over',
        subjectType: 'application',
        subjectId: other!.id as string,
        applicationId: other!.id as string,
        candidateId: other!.candidate_id as string,
        vacancyId,
        verticalId: DEMO_VERTICALS.gambling,
        payload: { recipientUserIds: [idOf(SOURCER)] },
      }),
    );
    await undo(HEAD);
    expect(await addressedBy('application.handover_revoked')).toEqual(
      ids(OWNER),
    );
  });

  it('keeps an Admin, who has no vertical, among the addressees', async () => {
    await place('IN_WORK');
    await temporary.admin`update app.application set owner_id = ${idOf(ADMIN)}
      where id = ${applicationId}`;
    await reject(HEAD);
    expect(await addressedBy('application.stage_changed')).toEqual(ids(ADMIN));
  });

  it('a withdrawal before the Team Lead stages is not for a Team Lead on record', async () => {
    await place('IN_WORK');
    await temporary.admin`update app.application set team_lead_id = ${idOf(LEAD)}
      where id = ${applicationId}`;
    await withdraw(OWNER);
    expect(await addressedBy('application.stage_changed')).toBeUndefined();
  });

  it('leaves out an owner who has not accepted the invite', async () => {
    await place('IN_WORK');
    await temporary.admin`update app.app_user set activated_at = null
      where id = ${idOf(OWNER)}`;
    try {
      await reject(HEAD);
      expect(await addressedBy('application.stage_changed')).toBeUndefined();
    } finally {
      await temporary.admin`update app.app_user set activated_at = created_at
        where id = ${idOf(OWNER)}`;
    }
  });

  it.each([
    ['deactivated', () => deactivate(OWNER)],
    [
      'without a role in the vertical',
      () =>
        temporary.admin`update app.user_role set vertical_id = ${DEMO_VERTICALS.crypto}
          where user_id = ${idOf(OWNER)}`,
    ],
  ])('leaves out an owner who is %s', async (_name, change) => {
    await decline(LEAD);
    await change();
    await handOver();
    await temporary.admin`update app.user_role set vertical_id = ${DEMO_VERTICALS.gambling}
      where user_id = ${idOf(OWNER)}`;
    const handed = (await written()).find(
      (event) => event.type === 'application.handed_over',
    );
    expect(handed!.payload).toEqual({ v: 1 });
  });

  it('addresses the Team Lead the application really got when both change at once', async () => {
    await moveOthersToWork();
    let checked = 0;
    for (let round = 0; round < 6; round += 1) {
      await place('IN_WORK');
      await temporary.admin`update app.vacancy set team_lead_id = ${idOf(LEAD)}
        where id = ${vacancyId}`;
      const [last] =
        await temporary.admin`select coalesce(max(id), 0)::text as id from app.entity_event`;
      since = BigInt(last!.id as string);
      const [submitted] = await Promise.allSettled([
        submit(OWNER),
        changeLead(NEXT_LEAD),
      ]);
      if (submitted.status === 'rejected') continue;
      const [row] =
        await temporary.admin`select team_lead_id from app.application
          where id = ${applicationId}`;
      const events = await written();
      expect(
        events.find(
          (event) =>
            event.type === 'application.stage_changed' &&
            event.payload.to === 'SUBMITTED_TO_TL',
        )!.payload.recipientUserIds,
      ).toEqual([row!.team_lead_id]);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('addressees stay on the server [D93]', () => {
  it('appear in no history, audit row or change row for any role', async () => {
    const hidden = randomUUID();
    const recipientUserIds = [hidden];
    const onApplication = {
      subjectType: 'application',
      subjectId: applicationId,
      applicationId,
      candidateId,
      vacancyId,
      verticalId: DEMO_VERTICALS.gambling,
    };
    const onVacancy = {
      subjectType: 'vacancy',
      subjectId: vacancyId,
      vacancyId,
      verticalId: DEMO_VERTICALS.gambling,
    };
    await database.db.transaction(async (tx) => {
      const ctx = as(HEAD);
      await appendEvent(tx, ctx, {
        ...onApplication,
        type: 'application.stage_changed',
        payload: {
          from: 'IN_WORK',
          to: 'SUBMITTED_TO_TL',
          recipientUserIds,
        },
      });
      await appendEvent(tx, ctx, {
        ...onApplication,
        type: 'application.tl_accepted',
        payload: { onBehalf: true, recipientUserIds },
      });
      await appendEvent(tx, ctx, {
        ...onApplication,
        type: 'application.stage_changed',
        payload: {
          from: 'SUBMITTED_TO_TL',
          to: 'REJECTED',
          via: 'TL_DECLINE',
          teamLeadId: hidden,
          recipientUserIds,
        },
      });
      for (const type of [
        'application.handed_over',
        'application.handover_revoked',
      ] as const)
        await appendEvent(tx, ctx, {
          ...onApplication,
          type,
          payload: { recipientUserIds },
        });
      await appendEvent(tx, ctx, {
        ...onVacancy,
        type: 'vacancy.team_lead_changed',
        payload: {
          from: idOf(LEAD),
          to: idOf(NEXT_LEAD),
          by: idOf(HEAD),
          recipientUserIds,
        },
      });
      await appendEvent(tx, ctx, {
        ...onVacancy,
        type: 'vacancy.team_lead_assigned',
        payload: {
          teamLeadId: idOf(LEAD),
          by: idOf(HEAD),
          recipientUserIds,
        },
      });
    });

    const seen: unknown[] = [];
    let readable = 0;
    for (const { email } of DEMO_USERS) {
      const reads = await Promise.allSettled([
        getCandidateHistory(as(email), candidateId, { filter: 'all' }),
        listVacancyHistoryPage(as(email), vacancyId, {}),
      ]);
      for (const read of reads)
        if (read.status === 'fulfilled') {
          readable += read.value.items.length;
          seen.push(read.value);
        }
    }
    expect(readable).toBeGreaterThan(10);
    seen.push(
      await temporary.admin`select before, after, details from app.audit_log`,
      await temporary.admin`select * from app.change_feed`,
    );
    const text = JSON.stringify(seen, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(text).not.toContain(hidden);
    expect(text).not.toContain('recipientUserIds');
    expect(text).not.toContain('teamLeadId":"' + hidden);
  });
});
