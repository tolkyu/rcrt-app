import { pathToFileURL } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { candidateSearchKeys } from '../../../lib/candidate-search';
import {
  assertDisposableLocalData,
  parseLocalDatabaseTargets,
} from '../../../lib/env';
import { fixedClockNow } from '../../../lib/fixed-clock';
import { positionNameKey } from '../../../lib/position-name';
import { kyivDate } from '../../../lib/kyiv-date';
import {
  insertProbations,
  type NewProbation,
} from '../../repositories/probation';
import { recountStageCounts } from '../../repositories/vacancy-stage-count';
import * as schema from '../schema';
import { toolErrorSummary } from '../tool-error';
import {
  PROGRESSION,
  type Stage,
  stagePath,
  syntheticContacts,
} from './candidates';
import { launchSeedBonuses } from './bonus';
import { demoId } from './index';
import { seedPerfComments } from './perf-comments';
import { seedPerfStatistics } from './perf-statistics';
import { interviewFollowUps } from './perf-interviews';
import { pipelineSeed } from './pipeline';
import { seedOpenAttempts } from './polygraph';

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert'];

export const PERF = { candidates: 50_000, vacancies: 2_000, verticals: 10 };
const VERTICAL_SLOTS = [
  0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9,
];
const RECRUITERS = 6;
const LEADS = 3;
const POSITIONS = 10;
const CONTACT_OFFSET = 10_000;
const DAY = 86_400_000;
const SEED_LOCK = 742918608;

const FIRST =
  'Олександр Марія Андрій Ірина Дмитро Наталія Сергій Оксана Максим Юлія Роман Тетяна Богдан Софія Ігор Катерина Владислав Анастасія Тарас Вікторія'.split(
    ' ',
  );
const LAST =
  'Бондаренко Шевченко Коваленко Мельник Ткаченко Кравченко Олійник Поліщук Лисенко Савченко Руденко Марченко Мороз Гончаренко Павленко Захарчук Клименко Гнатюк Яценко Василенко Їжакевич Ґудзь Журавель Остапенко Литвиненко Пилипенко Кузьменко Сидоренко Федоренко Дячук'.split(
    ' ',
  );
const TAGS = [
  'Facebook',
  'TikTok',
  'Affiliate',
  'Трейдинг',
  'Дизайн',
  'SQL',
  'Сеніор',
  'Мідл',
];

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const perfId = (key: string) => demoId(`perf:${key}`);
export const perfVerticalId = (v: number) => perfId(`vertical:${v}`);
export const perfUserId = (v: number, role: string, n = 0) =>
  perfId(`user:${v}:${role}:${n}`);

function pick<T>(list: readonly T[], at: number): T {
  const value = list[at % list.length];
  if (value === undefined) throw new Error('Empty perf value list');
  return value;
}

interface PerfVacancy {
  id: string;
  vertical: number;
  positionId: string;
  leadId: string;
  bonus: ReturnType<typeof perfBonus>;
}

const perfBonus = (position: number) =>
  position % 2
    ? { bonusAmountMinor: 200_000n, bonusScheme: 'FULL' as const }
    : { bonusAmountMinor: 100_000n, bonusScheme: 'SPLIT_30_70' as const };

function organisation() {
  const createdAt = new Date(fixedClockNow().getTime() - 400 * DAY);
  const verticals: Insert<typeof schema.vertical>[] = [];
  const users: Insert<typeof schema.appUser>[] = [];
  const roles: Insert<typeof schema.userRole>[] = [];
  const priorities: Insert<typeof schema.teamLeadPriority>[] = [];
  const positions: Insert<typeof schema.position>[] = [];
  for (let v = 0; v < PERF.verticals; v++) {
    const verticalId = perfVerticalId(v);
    verticals.push({
      id: verticalId,
      name: `Навантаження ${v + 1}`,
      createdAt,
    });
    for (const [role, count] of [
      ['HEAD_RECRUITER', 1],
      ['RECRUITER', RECRUITERS],
      ['TEAM_LEAD', LEADS],
      ['HEAD_HR', 1],
      ['HR', 1],
    ] as const)
      for (let n = 0; n < count; n++) {
        const id = perfUserId(v, role, n);
        users.push({
          id,
          email: `perf.${role.toLowerCase()}.${v}.${n}@fixture.test`,
          fullName: `${pick(FIRST, v + n)} ${pick(LAST, v * 3 + n)}`,
          createdAt,
        });
        roles.push({
          id: perfId(`role:${v}:${role}:${n}`),
          userId: id,
          role,
          verticalId,
          createdAt,
        });
        if (role === 'TEAM_LEAD')
          priorities.push({ verticalId, userId: id, priority: n });
      }
    for (let p = 0; p < POSITIONS; p++) {
      const name = `Посада ${p + 1}`;
      positions.push({
        id: perfId(`position:${v}:${p}`),
        verticalId,
        name,
        nameKey: positionNameKey(name),
        createdBy: perfUserId(v, 'HEAD_RECRUITER'),
        createdAt,
        ...perfBonus(p),
      });
    }
  }
  const vacancies: Insert<typeof schema.vacancy>[] = [];
  const recruiters: Insert<typeof schema.vacancyRecruiter>[] = [];
  const byGroup = new Map<string, PerfVacancy[]>();
  const perVertical = new Map<number, number>();
  for (let i = 0; i < PERF.vacancies; i++) {
    const vertical = pick(VERTICAL_SLOTS, i);
    const n = perVertical.get(vertical) ?? 0;
    perVertical.set(vertical, n + 1);
    const p = n % POSITIONS;
    const ref: PerfVacancy = {
      id: perfId(`vacancy:${i}`),
      vertical,
      positionId: perfId(`position:${vertical}:${p}`),
      bonus: perfBonus(p),
      leadId: perfUserId(
        vertical,
        'TEAM_LEAD',
        Math.floor(n / POSITIONS) % LEADS,
      ),
    };
    const key = `${vertical}:${p}`;
    byGroup.set(key, [...(byGroup.get(key) ?? []), ref]);
    const deleted = i % 100 < 3;
    vacancies.push({
      id: ref.id,
      verticalId: perfVerticalId(vertical),
      positionId: ref.positionId,
      title: `Вакансія ${i + 1}`,
      teamLeadId: ref.leadId,
      status: 'OPEN',
      openedAt: createdAt,
      createdBy: ref.leadId,
      createdAt,
      updatedAt: createdAt,
      deletedAt: deleted ? createdAt : null,
      deletedBy: deleted ? ref.leadId : null,
      deleteReason: deleted ? 'Дублікат' : null,
    });
    for (let r = 0; r < (i % 2 === 0 ? 2 : 1); r++)
      recruiters.push({
        vacancyId: ref.id,
        userId: perfUserId(vertical, 'RECRUITER', (n + r) % RECRUITERS),
        assignedBy: perfUserId(vertical, 'HEAD_RECRUITER'),
        assignedAt: createdAt,
      });
  }
  return {
    verticals,
    users,
    roles,
    priorities,
    positions,
    vacancies,
    recruiters,
    byGroup,
  };
}

type Organisation = ReturnType<typeof organisation>;

const PURGED: Partial<Insert<typeof schema.candidate>> = {
  fullName: null,
  email: null,
  emailNormalized: null,
  phone: null,
  phoneE164: null,
  telegram: null,
  telegramNormalized: null,
  linkedinUrl: null,
  linkedinNormalized: null,
  currentTitle: null,
  tags: [],
  searchName: '',
  searchContacts: '',
};

function candidateBundle(i: number, org: Organisation, next: () => number) {
  const now = fixedClockNow().getTime();
  const id = perfId(`candidate:${i}`);
  const kind = i % 10;
  const vertical = pick(VERTICAL_SLOTS, Math.floor(i / 10) + i);
  const verticalId = perfVerticalId(vertical);
  const ownerId = perfUserId(
    vertical,
    'RECRUITER',
    Math.floor(next() * RECRUITERS),
  );
  const headId = perfUserId(vertical, 'HEAD_RECRUITER');
  const createdAt = new Date(now - Math.floor((20 + next() * 340) * DAY));
  const count = kind === 0 ? 0 : kind <= 5 ? 1 : 2;
  const purged = i % 100 === 3;
  const deleted = i % 20 === 3;
  const transferred = i % 100 === 9;

  const applications: Insert<typeof schema.application>[] = [];
  const interviews: Insert<typeof schema.interview>[] = [];
  const events: Insert<typeof schema.entityEvent>[] = [];
  const position = Math.floor(next() * POSITIONS);
  const firstVacancy = Math.floor(next() * 1_000);
  let cursor = createdAt.getTime();
  for (let n = 0; n < count; n++) {
    const active = [1, 2, 6, 7].includes(kind) && n === count - 1;
    const routedAway = kind === 7 && n === 0;
    const routedIn = kind === 7 && n === 1;
    const group = org.byGroup.get(
      `${vertical}:${kind === 7 ? position : (position + n) % POSITIONS}`,
    );
    const vacancy = pick(group ?? [], firstVacancy + n);
    const rank = routedAway
      ? 3
      : routedIn
        ? 3 + Math.floor(next() * 5)
        : 1 + Math.floor(next() ** 3.4 * 7);
    const reached = pick(PROGRESSION, rank - 1);
    const end: Stage = active
      ? reached
      : routedAway || next() < 0.8
        ? 'REJECTED'
        : 'WITHDRAWN';
    const to = cursor + Math.floor(DAY + next() * 8 * DAY);
    const full = stagePath(reached, end, new Date(cursor), new Date(to));
    const path = routedIn ? full.slice(2) : full;
    const created = path[0]?.at ?? new Date(cursor);
    const applicationId = perfId(`application:${i}:${n}`);
    const sourceType = routedIn ? 'ROUTED' : routedAway ? 'POSITION' : 'DIRECT';
    const closedReasonCode =
      end === 'REJECTED'
        ? routedAway
          ? 'TL_DECLINED_PROFILE'
          : 'SALARY_MISMATCH'
        : null;
    const pipeline = pipelineSeed({
      applicationId,
      interviewId: perfId(`interview:${i}:${n}`),
      teamLeadInterviewId: perfId(`interview:tl:${i}:${n}`),
      ownerId,
      teamLeadId: vacancy.leadId,
      end,
      reasonCode: closedReasonCode,
      decided: full.some((s) => s.stage === 'TL_INTERVIEW'),
      closedAt: active ? null : new Date(to),
      path,
      routedIn,
    });
    interviews.push(...pipeline.interviews);
    applications.push({
      ...pipeline.application,
      id: applicationId,
      candidateId: id,
      vacancyId: vacancy.id,
      verticalId,
      positionId: vacancy.positionId,
      ...vacancy.bonus,
      bonusFixedAt: created,
      teamLeadId: vacancy.leadId,
      stage: end,
      maxStageReached: rank,
      ownerId,
      sourcerId: ownerId,
      sourceType,
      tlDecision: rank < 3 ? null : rank === 3 ? 'PENDING' : 'ACCEPTED',
      tlDecidedFor: rank > 3 ? vacancy.leadId : null,
      tlDecidedAt: full.find((s) => s.stage === 'TL_INTERVIEW')?.at ?? null,
      routed: routedAway,
      routedFromApplicationId: routedIn ? perfId(`application:${i}:0`) : null,
      closedReasonCode,
      closedAt: active ? null : new Date(to),
      closedBy: active ? null : ownerId,
      submittedAt: full.find((s) => s.stage === 'SUBMITTED_TO_TL')?.at ?? null,
      stageEnteredAt: new Date(to),
      lastActivityAt: new Date(to),
      createdBy: ownerId,
      createdAt: created,
      updatedAt: new Date(to),
    });
    for (const [s, step] of path.entries()) {
      const previous = path[s - 1];
      events.push({
        occurredAt: step.at,
        actorKind: 'USER',
        actorId: ownerId,
        type: previous ? 'application.stage_changed' : 'application.created',
        verticalId,
        vacancyId: vacancy.id,
        candidateId: id,
        applicationId,
        subjectType: 'application',
        subjectId: applicationId,
        payload: previous
          ? {
              v: 1,
              from: previous.stage,
              to: step.stage,
              ...(step.stage === 'REJECTED'
                ? { reasonCode: closedReasonCode }
                : {}),
            }
          : {
              v: 1,
              vacancyId: vacancy.id,
              sourceType,
              ownerId,
            },
      });
    }
    cursor = to + 1;
  }

  const fullName = `${pick(FIRST, Math.floor(next() * FIRST.length))} ${pick(LAST, Math.floor(next() * LAST.length))}`;
  const phone = `+38000${String(CONTACT_OFFSET + i).padStart(7, '0')}`;
  const contacts = {
    ...syntheticContacts(CONTACT_OFFSET + i),
    phone,
    phoneE164: phone,
  };
  const changedAt = new Date(cursor + 1_000);
  const candidate: Insert<typeof schema.candidate> = {
    id,
    verticalId,
    sourceChannel: pick(schema.sourceChannels, Math.floor(next() * 5)),
    sourcerId: ownerId,
    ownerId,
    sourcerSince: createdAt,
    lastActivityAt: new Date(count ? cursor - 1 : createdAt),
    createdBy: ownerId,
    createdAt,
    updatedAt: changedAt,
    fullName,
    ...contacts,
    ...candidateSearchKeys({ fullName, ...contacts }),
    currentTitle: pick(TAGS, i),
    tags: [
      pick(TAGS, i),
      pick(TAGS, i + 3),
      ...(i % 1_000 === 1 ? ['Рідкісний'] : []),
    ],
  };
  const removal: Partial<Insert<typeof schema.candidate>> | null = deleted
    ? {
        deletedAt: changedAt,
        deletedBy: headId,
        ...(purged
          ? { ...PURGED, purgedAt: changedAt, purgedBy: headId }
          : { deleteReason: 'Запит кандидата' }),
      }
    : null;
  return {
    index: i,
    candidate,
    applications,
    ...interviewFollowUps({
      seedIndex: i,
      requestedBy: (applicationId) =>
        applications.find((a) => a.id === applicationId)?.teamLeadId,
      interviews,
    }),
    events,
    removal,
    transferredAt: transferred ? changedAt : null,
  };
}

export async function seedPerf(
  source: Record<string, string | undefined>,
): Promise<void> {
  const { migrationUrl } = parseLocalDatabaseTargets(source);
  const client = postgres(migrationUrl, {
    prepare: false,
    max: 1,
    onnotice: () => undefined,
  });
  const db = drizzle(client, { schema });
  try {
    await assertDisposableLocalData(client);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${SEED_LOCK})`);
      const [loaded] = await tx
        .select({ id: schema.vertical.id })
        .from(schema.vertical)
        .where(eq(schema.vertical.id, perfVerticalId(0)));
      if (loaded) return;
      const org = organisation();
      await tx.insert(schema.vertical).values(org.verticals);
      await tx.insert(schema.appUser).values(org.users);
      await tx.insert(schema.userRole).values(org.roles);
      await tx.insert(schema.teamLeadPriority).values(org.priorities);
      await tx.insert(schema.position).values(org.positions);
      await launchSeedBonuses(tx, org.verticals[0]!.createdAt!);
      for (let i = 0; i < org.vacancies.length; i += 500)
        await tx.insert(schema.vacancy).values(org.vacancies.slice(i, i + 500));
      await tx.insert(schema.vacancyRecruiter).values(org.recruiters);

      const next = random(20_261_116);
      for (let start = 0; start < PERF.candidates; start += 500) {
        const size = Math.min(500, PERF.candidates - start);
        const bundles = Array.from({ length: size }, (_, n) =>
          candidateBundle(start + n, org, next),
        );
        await tx
          .insert(schema.candidate)
          .values(bundles.map((b) => b.candidate));
        const applications = bundles.flatMap((b) => b.applications);
        if (applications.length)
          await tx.insert(schema.application).values(applications);
        const interviews = bundles.flatMap((b) => b.interviews);
        if (interviews.length)
          await tx.insert(schema.interview).values(interviews);
        await insertProbations(tx, probationsOf(applications));
        const requests = bundles.flatMap((b) => b.requests);
        if (requests.length)
          await tx.insert(schema.rescheduleRequest).values(requests);
        const events = bundles.flatMap((b) => b.events);
        if (events.length) await tx.insert(schema.entityEvent).values(events);
        for (const {
          index,
          candidate,
          removal,
          transferredAt: at,
        } of bundles) {
          if (removal && candidate.id)
            await tx
              .update(schema.candidate)
              .set(removal)
              .where(eq(schema.candidate.id, candidate.id));
          if (at) await transfer(tx, index, candidate, at);
        }
      }
      await seedPerfStatistics(
        tx,
        org.verticals.map((v) => v.id!),
        perfId,
        kyivDate(fixedClockNow()),
      );
      await recountStageCounts(tx);
      await seedOpenAttempts(tx);
      await seedPerfComments(
        tx,
        Array.from({ length: PERF.verticals }, (_, v) => perfVerticalId(v)),
      );
    });
    await client`vacuum (analyze) app.vertical, app.app_user, app.user_role, app.position, app.vacancy,
      app.vacancy_recruiter, app.candidate, app.application, app.interview, app.reschedule_request,
      app.candidate_vertical_transfer, app.entity_event, app.comment, app.probation,
      app.comment_revision, app.comment_mention, app.private_note, app.polygraph, app.offer, app.file_object`;
  } finally {
    await client.end();
  }
}

function probationsOf(
  applications: readonly Insert<typeof schema.application>[],
): NewProbation[] {
  return applications.flatMap(({ id, stage, stageEnteredAt, ownerId }) =>
    id && stage === 'PROBATION'
      ? {
          applicationId: id,
          startDate: kyivDate(stageEnteredAt),
          probationDays: 90,
          createdBy: ownerId,
        }
      : [],
  );
}

type Tx = Parameters<
  Parameters<ReturnType<typeof drizzle<typeof schema>>['transaction']>[0]
>[0];

async function transfer(
  tx: Tx,
  index: number,
  candidate: Insert<typeof schema.candidate>,
  at: Date,
): Promise<void> {
  const { id, verticalId, createdBy } = candidate;
  if (!id || !createdBy) throw new Error('Perf candidate without id or author');
  const from = Array.from({ length: PERF.verticals }, (_, v) => v).findIndex(
    (v) => perfVerticalId(v) === verticalId,
  );
  const to = (from + 1) % PERF.verticals;
  const toVerticalId = perfVerticalId(to);
  const newOwnerId = perfUserId(to, 'RECRUITER');
  const headId = perfUserId(from, 'HEAD_RECRUITER');
  const [event] = await tx
    .insert(schema.entityEvent)
    .values({
      occurredAt: at,
      actorKind: 'USER',
      actorId: headId,
      type: 'candidate.vertical_transferred',
      verticalId: toVerticalId,
      candidateId: id,
      subjectType: 'candidate',
      subjectId: id,
      payload: { v: 1, fromVerticalId: verticalId, toVerticalId, newOwnerId },
    })
    .returning({ id: schema.entityEvent.id });
  if (!event) throw new Error('Perf transfer event insert failed');
  await tx
    .update(schema.candidate)
    .set({ verticalId: toVerticalId, ownerId: newOwnerId, version: 2 })
    .where(eq(schema.candidate.id, id));
  await tx.insert(schema.candidateVerticalTransfer).values({
    id: perfId(`transfer:${index}`),
    candidateId: id,
    fromVerticalId: verticalId,
    toVerticalId,
    transferredBy: headId,
    transferredAt: at,
    eventId: event.id,
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  seedPerf(process.env)
    .then(() => console.info('Local perf fixture loaded and analyzed'))
    .catch((error: unknown) => {
      console.error(
        `Perf seed refused or failed (${toolErrorSummary(error)}); verify the local environment and migrations`,
      );
      process.exitCode = 1;
    });
}
