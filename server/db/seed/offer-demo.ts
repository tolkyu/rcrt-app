import { pathToFileURL } from 'node:url';
import { desc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  assertDisposableLocalData,
  parseLocalDatabaseTargets,
} from '../../../lib/env';
import { kyivDate } from '../../../lib/kyiv-date';
import {
  DEFAULT_OFFER_BODY,
  DEFAULT_OFFER_SIGNER_TITLE,
} from '../../../lib/offer-template-default';
import type { OfferTermsInput } from '../../../lib/schemas/offer';
import { fixedClock } from '../../domain/clock';
import { StorageUnavailableError } from '../../http/errors';
import { OFFER_BUCKET, type FileStorage } from '../../integrations/storage';
import { jobContext } from '../../jobs/drain-due';
import { recountStageCounts } from '../../repositories/vacancy-stage-count';
import { createOfferVersion } from '../../services/offer-draft';
import { confirmFirstDay } from '../../services/probation-first-day';
import { expireDueOffer } from '../../services/offer-expire';
import { formOfferLetter } from '../../services/offer-letter';
import {
  acceptOfferVersion,
  declineOfferVersion,
} from '../../services/offer-outcome';
import { markOfferVersionSent } from '../../services/offer-sent';
import {
  getOfferTemplate,
  saveOfferTemplate,
} from '../../services/offer-template';
import * as schema from '../schema';
import { toolErrorSummary } from '../tool-error';
import {
  app,
  demoApplicationId,
  demoCandidateId,
  insertSeedCandidates,
  type SeedCandidate,
} from './candidates';
import {
  demoContext,
  localStorageFrom,
  reachableStorage,
} from './demo-context';
import { demoId } from './index';
import {
  demoVacancyId,
  insertSeedVacancy,
  type SeedVacancy,
} from './vacancies';

const SEED_LOCK = 742918609;
const FIRST_CONTACT = 201;
const HR = 'hr@demo';
const HEAD_HR = 'head.hr@demo';
const ADMIN = 'admin@demo';
const RECRUITING_HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const VACANCY = 'offer-demo';
const PARALLEL_VACANCY = 'taras-affiliate-unassigned';
const PROBATION_VACANCY = 'probation-demo';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CREATED_BEFORE = 20 * DAY;
const ENTERED_BEFORE = 12 * DAY;
const CURRENT = 2 * HOUR;
const LAPSED = 10 * DAY;
const ENDING = 83 * DAY;
const OVERDUE = 95 * DAY;
const CREATED_LEAD = 8 * DAY;
const PROBATION_DAYS = 90;

type Terms = Pick<
  OfferTermsInput,
  'amountMinor' | 'grossNet' | 'additionalTerms'
>;
type Step =
  | { readonly type: 'draft'; readonly terms: Terms }
  | { readonly type: 'letter' }
  | { readonly type: 'sent' }
  | { readonly type: 'accept' }
  | { readonly type: 'decline'; readonly comment: string }
  | { readonly type: 'replace'; readonly terms: Terms }
  | { readonly type: 'expire' }
  | { readonly type: 'firstDay' };

interface OfferDemo {
  readonly key: string;
  readonly name: string;
  readonly owner: typeof REC1 | typeof REC2;
  readonly state: string;
  readonly steps: readonly Step[];
  readonly back?: number;
  readonly parallel?: true;
  readonly probation?: true;
}

const terms = (
  amountMinor: string,
  grossNet: Terms['grossNet'] = 'NET',
  additionalTerms?: string,
): Terms => ({ amountMinor, grossNet, additionalTerms });

const draft = (value: Terms): Step => ({ type: 'draft', terms: value });
const LETTER: Step = { type: 'letter' };
const SENT: Step = { type: 'sent' };
const ACCEPTED: readonly Step[] = [
  draft(terms('250000')),
  LETTER,
  SENT,
  { type: 'accept' },
];

export const DEMO_OFFER_CANDIDATES: readonly OfferDemo[] = [
  {
    key: 'none',
    name: 'Ярина Олійник',
    owner: REC1,
    state: 'no offer',
    steps: [],
  },
  {
    key: 'draft',
    name: 'Богдан Савченко',
    owner: REC2,
    state: 'draft, salary above the range',
    steps: [draft(terms('350000', 'NET', 'Компенсація коворкінгу.'))],
  },
  {
    key: 'ready',
    name: 'Вікторія Мельничук',
    owner: REC1,
    state: 'letter ready',
    steps: [draft(terms('250000')), LETTER],
  },
  {
    key: 'sent',
    name: 'Назар Романюк',
    owner: REC2,
    state: 'sent, waiting for the answer',
    steps: [draft(terms('280000')), LETTER, SENT],
  },
  {
    key: 'accepted',
    name: 'Катерина Литвин',
    owner: REC1,
    state: 'accepted, another active application',
    parallel: true,
    steps: [draft(terms('270000')), LETTER, SENT, { type: 'accept' }],
  },
  {
    key: 'declined',
    name: 'Роман Поліщук',
    owner: REC2,
    state: 'declined, salary below the range',
    steps: [
      draft(terms('180000', 'GROSS')),
      LETTER,
      SENT,
      { type: 'decline', comment: 'Очікував більшу зарплату.' },
    ],
  },
  {
    key: 'expired',
    name: 'Ангеліна Бойко',
    owner: REC1,
    state: 'expired',
    back: LAPSED,
    steps: [draft(terms('260000')), LETTER, SENT, { type: 'expire' }],
  },
  {
    key: 'replaced',
    name: 'Максим Кравець',
    owner: REC2,
    state: 'version 1 replaced, version 2 in draft',
    steps: [
      draft(terms('230000')),
      LETTER,
      SENT,
      { type: 'replace', terms: terms('320000') },
    ],
  },
  {
    key: 'first-day',
    name: 'Вероніка Гайдук',
    owner: REC1,
    state: 'accepted, first day planned for the seed day',
    probation: true,
    steps: ACCEPTED,
  },
  {
    key: 'ending',
    name: 'Ярослав Кушнір',
    owner: REC2,
    state: 'probation ends a week after the seed day',
    probation: true,
    back: ENDING,
    steps: [...ACCEPTED, { type: 'firstDay' }],
  },
  {
    key: 'overdue',
    name: 'Мирослава Савчук',
    owner: REC1,
    state: 'probation ended five days before the seed day',
    probation: true,
    back: OVERDUE,
    steps: [...ACCEPTED, { type: 'firstDay' }],
  },
];

export const offerDemoApplicationId = (key: string) =>
  demoApplicationId(`offer-${key}`, 0);

const demoVacancy = (
  key: string,
  title: string,
  headcount: number,
  createdAt: Date,
): SeedVacancy => ({
  key,
  vertical: 'gambling',
  position: 'gambling-media-buyer-facebook',
  title,
  teamLead: 'vasyl.tl@demo',
  createdBy: 'vasyl.tl@demo',
  createdAt,
  status: 'OPEN',
  headcount,
  workFormat: 'REMOTE',
  salary: { min: 200_000n, max: 300_000n, currency: 'USD' },
  recruiters: ([REC1, REC2] as const).map((email) => ({
    email,
    assignedAt: createdAt,
    assignedBy: RECRUITING_HEAD,
  })),
});

const chainStart = (demo: OfferDemo, anchor: Date) =>
  anchor.getTime() - (demo.back ?? CURRENT);

const enteredAt = (demo: OfferDemo, anchor: Date) =>
  new Date(anchor.getTime() - Math.max(ENTERED_BEFORE, (demo.back ?? 0) + DAY));

const seedCandidate = (demo: OfferDemo, anchor: Date): SeedCandidate => {
  const createdAt = new Date(
    anchor.getTime() -
      Math.max(CREATED_BEFORE, (demo.back ?? 0) + CREATED_LEAD),
  );
  const entered = enteredAt(demo, anchor);
  return {
    key: `offer-${demo.key}`,
    name: demo.name,
    owner: demo.owner,
    title: 'Медіабаєр',
    company: 'Демо-компанія',
    location: 'Демо-місто',
    source: 'OTHER',
    tags: ['Демо оферу'],
    createdAt,
    applications: [
      app(
        demo.probation ? PROBATION_VACANCY : VACANCY,
        'OFFER',
        createdAt,
        entered,
      ),
      ...(demo.parallel
        ? [app(PARALLEL_VACANCY, 'IN_WORK', createdAt, entered)]
        : []),
    ],
  };
};

const stepTime = (demo: OfferDemo, index: number, anchor: Date) =>
  new Date(
    demo.steps[index]!.type === 'expire'
      ? anchor.getTime()
      : chainStart(demo, anchor) + index * 60_000,
  );

async function latestOfferId(
  db: ReturnType<typeof drizzle<typeof schema>>,
  applicationId: string,
): Promise<string> {
  const [row] = await db
    .select({ id: schema.offer.id })
    .from(schema.offer)
    .where(eq(schema.offer.applicationId, applicationId))
    .orderBy(desc(schema.offer.versionNo))
    .limit(1);
  return row!.id;
}

async function runStep(
  db: ReturnType<typeof drizzle<typeof schema>>,
  step: Step,
  target: {
    readonly applicationId: string;
    readonly expectedVersion: number;
    readonly key: string;
    readonly at: Date;
    readonly startDate: string;
  },
  storage: FileStorage | null,
): Promise<boolean> {
  const { applicationId, expectedVersion, key, at, startDate } = target;
  const version = { expectedVersion };
  const fullTerms = (value: Terms): OfferTermsInput => ({
    ...value,
    currency: 'USD',
    period: 'MONTH',
    startDate,
    probationDays: PROBATION_DAYS,
  });
  if (step.type === 'draft') {
    await createOfferVersion(
      demoContext(db, HR, at),
      applicationId,
      { ...version, terms: fullTerms(step.terms) },
      key,
    );
    return true;
  }
  if (step.type === 'firstDay') {
    await confirmFirstDay(
      demoContext(db, HR, at),
      applicationId,
      { ...version, startDate },
      key,
    );
    return true;
  }
  const offerId = await latestOfferId(db, applicationId);
  const body = { ...version, offerId };
  switch (step.type) {
    case 'letter': {
      if (!storage) return false;
      return formOfferLetter(
        demoContext(db, HEAD_HR, at),
        applicationId,
        { ...body, letterDate: kyivDate(at) },
        key,
        storage,
      ).then(
        () => true,
        (error: unknown) => {
          if (error instanceof StorageUnavailableError) return false;
          throw error;
        },
      );
    }
    case 'sent':
      await markOfferVersionSent(
        demoContext(db, HEAD_HR, at),
        applicationId,
        body,
        key,
      );
      return true;
    case 'accept':
      await acceptOfferVersion(
        demoContext(db, HR, at),
        applicationId,
        { ...body, confirmedStartDate: startDate },
        key,
      );
      return true;
    case 'decline':
      await declineOfferVersion(
        demoContext(db, HR, at),
        applicationId,
        { ...body, reasonCode: 'SALARY_MISMATCH', comment: step.comment },
        key,
      );
      return true;
    case 'replace':
      await createOfferVersion(
        demoContext(db, HEAD_HR, at),
        applicationId,
        { ...version, terms: fullTerms(step.terms) },
        key,
      );
      return true;
    case 'expire':
      if (
        !(await expireDueOffer(jobContext(db, fixedClock(at)), {
          id: offerId,
          applicationId,
        }))
      )
        throw new Error('OFFER_DEMO_EXPIRY_REFUSED');
      return true;
  }
}

export async function seedDemoOffer(
  source: Record<string, string | undefined>,
  storage: FileStorage | null,
  now: Date = new Date(),
): Promise<{ pending: string[] }> {
  const { runtimeUrl, migrationUrl } = parseLocalDatabaseTargets(source);
  const options = { prepare: false, max: 1, onnotice: () => undefined };
  const admin = postgres(migrationUrl, options);
  const runtime = postgres(runtimeUrl, options);
  try {
    await assertDisposableLocalData(admin);
    const anchor = await drizzle(admin, { schema }).transaction(async (tx) => {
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
      const [first] = await tx
        .select({ createdAt: schema.candidate.createdAt })
        .from(schema.candidate)
        .where(
          eq(
            schema.candidate.id,
            demoCandidateId(`offer-${DEMO_OFFER_CANDIDATES[0]!.key}`),
          ),
        );
      const anchor = first
        ? new Date(first.createdAt.getTime() + CREATED_BEFORE)
        : now;
      for (const [key, title, headcount, age] of [
        [VACANCY, 'Медіабаєр — Facebook (демо оферу)', 3, CREATED_BEFORE + DAY],
        [
          PROBATION_VACANCY,
          'Медіабаєр — Facebook (демо випробування)',
          5,
          OVERDUE + CREATED_LEAD + DAY,
        ],
      ] as const) {
        const [vacancy] = await tx
          .select({ id: schema.vacancy.id })
          .from(schema.vacancy)
          .where(eq(schema.vacancy.id, demoVacancyId(key)));
        if (!vacancy)
          await insertSeedVacancy(
            tx,
            demoVacancy(
              key,
              title,
              headcount,
              new Date(anchor.getTime() - age),
            ),
            need,
          );
      }
      await insertSeedCandidates(
        tx,
        DEMO_OFFER_CANDIDATES.map((demo) => seedCandidate(demo, anchor)),
        FIRST_CONTACT,
      );
      await recountStageCounts(tx);
      return anchor;
    });

    const db = drizzle(runtime, { schema });
    const templateContext = demoContext(db, ADMIN, anchor);
    if (!(await getOfferTemplate(templateContext)))
      await saveOfferTemplate(
        templateContext,
        {
          expectedVersion: 0,
          body: DEFAULT_OFFER_BODY,
          companyName: '',
          signerTitle: DEFAULT_OFFER_SIGNER_TITLE,
        },
        demoId('offer-demo:template'),
      );

    const files = storage && (await reachableStorage(storage, OFFER_BUCKET));
    const startDateOf = (demo: OfferDemo) =>
      kyivDate(
        demo.probation
          ? stepTime(
              demo,
              demo.steps.findIndex(({ type }) => type === 'accept'),
              anchor,
            )
          : new Date(anchor.getTime() + 14 * DAY),
      );
    const pending: string[] = [];
    for (const demo of DEMO_OFFER_CANDIDATES) {
      const applicationId = offerDemoApplicationId(demo.key);
      for (const [index, step] of demo.steps.entries()) {
        const [row] = await db
          .select({
            version: schema.application.version,
            updatedAt: schema.application.updatedAt,
          })
          .from(schema.application)
          .where(eq(schema.application.id, applicationId));
        const expectedVersion = index + 1;
        if (!row || row.version > expectedVersion) continue;
        const seededAt = index
          ? stepTime(demo, index - 1, anchor)
          : enteredAt(demo, anchor);
        if (row.updatedAt.getTime() !== seededAt.getTime()) break;
        const done = await runStep(
          db,
          step,
          {
            applicationId,
            expectedVersion,
            key: demoId(`offer-step:${demo.key}:${index}`),
            at: stepTime(demo, index, anchor),
            startDate: startDateOf(demo),
          },
          files,
        );
        if (!done) {
          pending.push(demo.name);
          break;
        }
      }
    }
    return { pending };
  } finally {
    await Promise.all([admin.end(), runtime.end()]);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  seedDemoOffer(process.env, localStorageFrom(process.env))
    .then(({ pending }) => {
      console.info('Local offer demo loaded');
      if (pending.length)
        console.warn(
          `Storage is not reachable; ${pending.length} candidates have no letter yet. Run db:seed:offer again with local Supabase started.`,
        );
    })
    .catch((error: unknown) => {
      console.error(
        `Offer demo seed refused or failed (${toolErrorSummary(error)}); run db:seed, db:seed:auth, db:seed:vacancies and db:seed:candidates first and verify the local environment`,
      );
      process.exitCode = 1;
    });
}
