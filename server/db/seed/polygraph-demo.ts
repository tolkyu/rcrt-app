import { pathToFileURL } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  assertDisposableLocalData,
  parseLocalDatabaseTargets,
} from '../../../lib/env';
import { fileStorageKey } from '../../../lib/file-content';
import {
  POLYGRAPH_FILE_MIME,
  POLYGRAPH_FILE_NAME,
  type POLYGRAPH_OUTCOMES,
  type POLYGRAPH_REVIEW_DECISIONS,
} from '../../../lib/polygraph-options';
import { buildAuthContext } from '../../authz/context';
import type { UserId } from '../../authz/types';
import type { RequestContext } from '../../context/request-context';
import { fixedClock } from '../../domain/clock';
import { StorageUnavailableError } from '../../http/errors';
import {
  createSupabaseFileStorage,
  POLYGRAPH_BUCKET,
  type FileStorage,
} from '../../integrations/storage';
import { withdrawApplication } from '../../services/application-close';
import { completeUpload } from '../../services/candidate-file';
import { assignPolygraph } from '../../services/polygraph-assign';
import { createPolygraphIntent } from '../../services/polygraph-file';
import { createPolygraphLocation } from '../../services/polygraph-location';
import { recordPolygraphNoShow } from '../../services/polygraph-no-show';
import { recordPolygraphResult } from '../../services/polygraph-result';
import { retakePolygraph } from '../../services/polygraph-retake';
import { returnPolygraphResult } from '../../services/polygraph-return';
import { reviewPolygraph } from '../../services/polygraph-review';
import { schedulePolygraph } from '../../services/polygraph-schedule';
import { recountStageCounts } from '../../repositories/vacancy-stage-count';
import * as schema from '../schema';
import { toolErrorSummary } from '../tool-error';
import {
  app,
  demoApplicationId,
  insertSeedCandidates,
  type SeedCandidate,
} from './candidates';
import { DEMO_USERS, DEMO_VERTICALS, demoId, kyiv } from './index';
import { seedOpenAttempts } from './polygraph';
import {
  demoVacancyId,
  insertSeedVacancy,
  type SeedVacancy,
} from './vacancies';

const SEED_LOCK = 742918608;
const FIRST_CONTACT = 101;
const HR = 'hr@demo';
const HEAD_HR = 'head.hr@demo';
const ADMIN = 'admin@demo';
const RECRUITING_HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const VACANCY = 'polygraph-demo';

const ENTERED_AT = kyiv('2026-11-11T16:00:00');
const ASSIGNED_AT = kyiv('2026-11-11T17:00:00');
const SCHEDULED_AT = kyiv('2026-11-11T17:30:00');
const SESSION_AT = kyiv('2026-11-12T11:00:00');
const RECORDED_AT = kyiv('2026-11-12T13:00:00');
const REVIEWED_AT = kyiv('2026-11-13T10:00:00');
const CORRECTED_AT = kyiv('2026-11-13T12:00:00');
const RETURNED_AGAIN_AT = kyiv('2026-11-13T15:00:00');
const RETAKEN_AT = kyiv('2026-11-13T16:00:00');
const WITHDRAWN_AT = kyiv('2026-11-13T17:00:00');
const FUTURE_SESSION_AT = new Date('2027-06-15T11:00:00+03:00');

const DEMO_VACANCY: SeedVacancy = {
  key: VACANCY,
  vertical: 'gambling',
  position: 'gambling-media-buyer-facebook',
  title: 'Медіабаєр — Facebook (демо поліграфа)',
  teamLead: 'vasyl.tl@demo',
  createdBy: 'vasyl.tl@demo',
  createdAt: kyiv('2026-11-02T08:30:00'),
  status: 'OPEN',
  headcount: 2,
  workFormat: 'REMOTE',
  recruiters: ([REC1, REC2] as const).map((email) => ({
    email,
    assignedAt: kyiv('2026-11-02T08:45:00'),
    assignedBy: RECRUITING_HEAD,
  })),
};

export const DEMO_PLACES = [1, 2].map((n) => ({
  name: `Демо-місце ${n}`,
  city: 'Демо-місто',
  address: `вул. Демонстраційна, ${n}`,
}));

type Actor = typeof HR | typeof HEAD_HR;
type Outcome = (typeof POLYGRAPH_OUTCOMES)[number];
type Decision = (typeof POLYGRAPH_REVIEW_DECISIONS)[number];
type Step = { readonly by: Actor | typeof REC1; readonly at: Date } & (
  | { readonly type: 'assign'; readonly hr: Actor }
  | { readonly type: 'schedule'; readonly session: Date; readonly place: 0 | 1 }
  | { readonly type: 'noShow'; readonly comment: string }
  | {
      readonly type: 'result';
      readonly outcome: Outcome;
      readonly comment: string;
    }
  | { readonly type: 'return'; readonly comment: string }
  | {
      readonly type: 'review';
      readonly decision: Decision;
      readonly comment?: string;
    }
  | { readonly type: 'withdraw'; readonly comment: string }
  | {
      readonly type: 'retake';
      readonly hr: Actor;
      readonly comment: string;
    }
);

const assigned = (hr: Actor, by: Actor = HEAD_HR): Step => ({
  type: 'assign',
  by,
  hr,
  at: ASSIGNED_AT,
});
const scheduled = (
  by: Actor,
  place: 0 | 1,
  session: Date = SESSION_AT,
): Step => ({
  type: 'schedule',
  by,
  place,
  session,
  at: SCHEDULED_AT,
});
const recorded = (
  outcome: Outcome,
  comment: string,
  at: Date = RECORDED_AT,
): Step => ({ type: 'result', by: HR, outcome, comment, at });
const reviewed = (decision: Decision, comment?: string): Step => ({
  type: 'review',
  by: HEAD_HR,
  decision,
  comment,
  at: REVIEWED_AT,
});
const held = (place: 0 | 1, outcome: Outcome, comment: string): Step[] => [
  assigned(HR),
  scheduled(HR, place),
  recorded(outcome, comment),
];

const candidate = (
  key: string,
  name: string,
  owner: typeof REC1 | typeof REC2,
  day: number,
  steps: readonly Step[],
) => {
  const createdAt = kyiv(`2026-11-0${day}T09:00:00`);
  return {
    key: `polygraph-${key}`,
    name,
    owner,
    title: 'Медіабаєр',
    company: 'Демо-компанія',
    location: 'Демо-місто',
    source: 'OTHER' as const,
    tags: ['Демо поліграфа'],
    createdAt,
    applications: [
      app(VACANCY, 'POLYGRAPH', kyiv(`2026-11-0${day}T09:30:00`), ENTERED_AT),
    ],
    steps,
  } satisfies SeedCandidate & { steps: readonly Step[] };
};

export const DEMO_POLYGRAPH_CANDIDATES = [
  candidate('unassigned', 'Кирило Ткаченко', REC1, 3, []),
  candidate('assigned', 'Соломія Бабенко', REC2, 3, [assigned(HEAD_HR)]),
  candidate('scheduled', 'Тимофій Ярошенко', REC1, 4, [
    assigned(HR, HR),
    scheduled(HR, 0, FUTURE_SESSION_AT),
  ]),
  candidate('awaiting-result', 'Мілана Гнатенко', REC2, 4, [
    assigned(HR),
    scheduled(HR, 1),
  ]),
  candidate('no-show', 'Остап Вдовиченко', REC1, 5, [
    assigned(HEAD_HR),
    scheduled(HEAD_HR, 0),
    {
      type: 'noShow',
      by: HEAD_HR,
      comment: 'Кандидат не прийшов і не відповідає.',
      at: RECORDED_AT,
    },
  ]),
  candidate(
    'review',
    'Уляна Семенюк',
    REC2,
    5,
    held(0, 'PASS', 'Демо-висновок: зауважень немає.'),
  ),
  candidate('returned', 'Арсен Пономаренко', REC1, 6, [
    ...held(1, 'PASS', 'Демо-висновок: перша редакція.'),
    {
      type: 'return',
      by: HEAD_HR,
      comment: 'Додайте пояснення до висновку.',
      at: REVIEWED_AT,
    },
    recorded('PASS', 'Демо-висновок: друга редакція.', CORRECTED_AT),
    {
      type: 'return',
      by: HEAD_HR,
      comment: 'Перевірте дату у файлі.',
      at: RETURNED_AGAIN_AT,
    },
  ]),
  candidate('failed', 'Злата Кириленко', REC2, 6, [
    ...held(0, 'FAIL', 'Демо-висновок: не пройдено.'),
    reviewed('CONFIRM'),
  ]),
  candidate('not-confirmed', 'Даниїл Шевченко', REC1, 7, [
    ...held(1, 'PASS', 'Демо-висновок: потрібна перевірка.'),
    reviewed('NOT_CONFIRM', 'Результат не підтверджено після перевірки.'),
  ]),
  candidate('retake', 'Єва Тимошенко', REC2, 7, [
    ...held(0, 'FAIL', 'Демо-висновок: не пройдено.'),
    reviewed('CONFIRM'),
    {
      type: 'retake',
      by: HEAD_HR,
      hr: HEAD_HR,
      comment: 'Повторна перевірка за рішенням керівника HR.',
      at: RETAKEN_AT,
    },
  ]),
  candidate('passed', 'Марко Лук’яненко', REC1, 8, [
    ...held(1, 'PASS', 'Демо-висновок: пройдено.'),
    reviewed('CONFIRM'),
  ]),
  candidate('cancelled', 'Поліна Мартиненко', REC1, 9, [
    assigned(HR),
    scheduled(HR, 0, FUTURE_SESSION_AT),
    {
      type: 'withdraw',
      by: REC1,
      comment: 'Кандидат відмовився від процесу.',
      at: WITHDRAWN_AT,
    },
  ]),
];

export function blankPdf(): Uint8Array {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join(
      '',
    )}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

function contextFor(
  db: RequestContext['db'],
  email: Step['by'] | typeof ADMIN,
  at: Date,
): RequestContext {
  const user = DEMO_USERS.find((u) => u.email === email)!;
  const userId = demoId(`user:${email}`);
  return {
    requestId: demoId(`seed-request:${email}:${at.toISOString()}`),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: { authUserId: userId, sessionId: userId, aal: 'aal2' },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: user.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock: fixedClock(at),
  };
}

async function uploadBlankResult(
  ctx: RequestContext,
  applicationId: string,
  storage: FileStorage,
): Promise<string> {
  const bytes = blankPdf();
  const { fileId } = await createPolygraphIntent(
    ctx,
    {
      purpose: 'polygraph',
      entityType: 'application',
      entityId: applicationId,
      filename: POLYGRAPH_FILE_NAME,
      mime: POLYGRAPH_FILE_MIME,
      size: bytes.length,
    },
    storage,
  );
  await storage.upload(
    POLYGRAPH_BUCKET,
    fileStorageKey(DEMO_VERTICALS.gambling, fileId),
    bytes,
    { contentType: POLYGRAPH_FILE_MIME, cacheSeconds: 60 },
  );
  await completeUpload(ctx, fileId, storage);
  return fileId;
}

async function runStep(
  ctx: RequestContext,
  step: Step,
  target: {
    readonly applicationId: string;
    readonly expectedVersion: number;
    readonly key: string;
  },
  places: readonly string[],
  storage: FileStorage | null,
): Promise<boolean> {
  const { applicationId, expectedVersion, key } = target;
  switch (step.type) {
    case 'assign':
      await assignPolygraph(
        ctx,
        applicationId,
        { expectedVersion, hrUserId: demoId(`user:${step.hr}`) },
        key,
      );
      return true;
    case 'schedule': {
      const { city, address } = DEMO_PLACES[step.place]!;
      await schedulePolygraph(
        ctx,
        applicationId,
        {
          expectedVersion,
          locationId: places[step.place]!,
          city,
          address,
          scheduledAt: step.session.toISOString(),
        },
        key,
      );
      return true;
    }
    case 'noShow':
      await recordPolygraphNoShow(
        ctx,
        applicationId,
        { expectedVersion, comment: step.comment },
        key,
      );
      return true;
    case 'result': {
      if (!storage) return false;
      const fileId = await uploadBlankResult(ctx, applicationId, storage).catch(
        (error: unknown) => {
          if (error instanceof StorageUnavailableError) return null;
          throw error;
        },
      );
      if (!fileId) return false;
      await recordPolygraphResult(
        ctx,
        applicationId,
        {
          expectedVersion,
          fileId,
          outcome: step.outcome,
          comment: step.comment,
        },
        key,
      );
      return true;
    }
    case 'return':
      await returnPolygraphResult(
        ctx,
        applicationId,
        { expectedVersion, comment: step.comment },
        key,
      );
      return true;
    case 'review':
      await reviewPolygraph(
        ctx,
        applicationId,
        step.decision === 'CONFIRM'
          ? { expectedVersion, decision: step.decision }
          : {
              expectedVersion,
              decision: step.decision,
              comment: step.comment ?? '',
            },
        key,
      );
      return true;
    case 'withdraw':
      await withdrawApplication(
        ctx,
        applicationId,
        { expectedVersion, comment: step.comment },
        key,
      );
      return true;
    case 'retake':
      await retakePolygraph(
        ctx,
        applicationId,
        {
          expectedVersion,
          hrUserId: demoId(`user:${step.hr}`),
          comment: step.comment,
        },
        key,
      );
      return true;
  }
}

const reachable = (storage: FileStorage) =>
  storage.stat(POLYGRAPH_BUCKET, 'demo-probe').then(
    () => storage,
    (error: unknown) => {
      if (error instanceof StorageUnavailableError) return null;
      throw error;
    },
  );

export async function seedDemoPolygraph(
  source: Record<string, string | undefined>,
  storage: FileStorage | null,
): Promise<{ pending: string[] }> {
  const { runtimeUrl, migrationUrl } = parseLocalDatabaseTargets(source);
  const options = { prepare: false, max: 1, onnotice: () => undefined };
  const admin = postgres(migrationUrl, options);
  const runtime = postgres(runtimeUrl, options);
  try {
    await assertDisposableLocalData(admin);
    await drizzle(admin, { schema }).transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${SEED_LOCK})`);
      const users = await tx
        .select({
          id: schema.appUser.id,
          email: schema.appUser.email,
          activatedAt: schema.appUser.activatedAt,
        })
        .from(schema.appUser);
      for (const email of [HR, HEAD_HR])
        if (!users.find((u) => u.email === email)?.activatedAt)
          throw new Error(`Demo user ${email} is not active; run db:seed:auth`);
      const userIds = new Map(users.map((u) => [u.email, u.id]));
      const need = (email: string): string => {
        const id = userIds.get(email);
        if (!id) throw new Error(`Demo user ${email} is missing; run db:seed`);
        return id;
      };
      const [vacancy] = await tx
        .select({ id: schema.vacancy.id })
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, demoVacancyId(VACANCY)));
      if (!vacancy) await insertSeedVacancy(tx, DEMO_VACANCY, need);
      await insertSeedCandidates(tx, DEMO_POLYGRAPH_CANDIDATES, FIRST_CONTACT);
      await recountStageCounts(tx);
      await seedOpenAttempts(tx);
    });

    const db = drizzle(runtime, { schema });
    const places: string[] = [];
    for (const place of DEMO_PLACES) {
      const [existing] = await db
        .select({ id: schema.polygraphLocation.id })
        .from(schema.polygraphLocation)
        .where(
          sql`lower(${schema.polygraphLocation.name}) = lower(${place.name})`,
        );
      places.push(
        existing?.id ??
          (
            await createPolygraphLocation(
              contextFor(db, ADMIN, kyiv('2026-11-02T10:00:00')),
              place,
              demoId(`polygraph-place:${place.name}`),
            )
          ).id,
      );
    }

    const files = storage && (await reachable(storage));
    const pending: string[] = [];
    for (const c of DEMO_POLYGRAPH_CANDIDATES) {
      const applicationId = demoApplicationId(c.key, 0);
      for (const [index, step] of c.steps.entries()) {
        const [row] = await db
          .select({
            version: schema.application.version,
            updatedAt: schema.application.updatedAt,
          })
          .from(schema.application)
          .where(eq(schema.application.id, applicationId));
        const expectedVersion = index + 1;
        if (!row || row.version > expectedVersion) continue;
        const seededAt = c.steps[index - 1]?.at ?? ENTERED_AT;
        if (row.updatedAt.getTime() !== seededAt.getTime()) break;
        const done = await runStep(
          contextFor(db, step.by, step.at),
          step,
          {
            applicationId,
            expectedVersion,
            key: demoId(`polygraph-step:${c.key}:${index}`),
          },
          places,
          files,
        );
        if (!done) {
          pending.push(c.name);
          break;
        }
      }
    }
    return { pending };
  } finally {
    await Promise.all([admin.end(), runtime.end()]);
  }
}

export function localStorageFrom(
  source: Record<string, string | undefined>,
): FileStorage | null {
  const url = source.SUPABASE_URL;
  if (!url || !source.SUPABASE_PUBLISHABLE_KEY || !source.SUPABASE_SECRET_KEY)
    return null;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
    throw new Error('Polygraph demo seed requires a loopback SUPABASE_URL');
  return createSupabaseFileStorage();
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  seedDemoPolygraph(process.env, localStorageFrom(process.env))
    .then(({ pending }) => {
      console.info('Local polygraph demo loaded');
      if (pending.length)
        console.warn(
          `Storage is not reachable; ${pending.length} candidates have no saved result yet. Run db:seed:polygraph again with local Supabase started.`,
        );
    })
    .catch((error: unknown) => {
      console.error(
        `Polygraph demo seed refused or failed (${toolErrorSummary(error)}); run db:seed, db:seed:auth, db:seed:vacancies and db:seed:candidates first and verify the local environment`,
      );
      process.exitCode = 1;
    });
}
