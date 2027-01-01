import { pathToFileURL } from 'node:url';
import { eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { candidateSearchKeys } from '../../../lib/candidate-search';
import {
  assertDisposableLocalData,
  parseLocalDatabaseTargets,
} from '../../../lib/env';
import { fixedClockNow } from '../../../lib/fixed-clock';
import { kyivDate } from '../../../lib/kyiv-date';
import { fixedClock } from '../../domain/clock';
import {
  failOutcome,
  passOutcome,
  plannedEndDate,
} from '../../domain/probation/period';
import { insertProbations } from '../../repositories/probation';
import { recountStageCounts } from '../../repositories/vacancy-stage-count';
import { fixedBonusFor } from '../../services/shared/fixed-bonus';
import * as schema from '../schema';
import { toolErrorSummary } from '../tool-error';
import { launchSeedBonuses, seedDemoBonusParts } from './bonus';
import { seedDemoComments } from './comments';
import { DEMO_VERTICALS, demoId, kyiv } from './index';
import { pipelineSeed } from './pipeline';
import { seedOpenAttempts } from './polygraph';
import { demoVacancyId } from './vacancies';

export type Stage = (typeof schema.applicationStages)[number];
type Progress = Exclude<Stage, 'REJECTED' | 'WITHDRAWN' | 'PROBATION_FAILED'>;

export const PROGRESSION = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
  'PROBATION',
  'PROBATION_PASSED',
] as const satisfies readonly Progress[];

const DAY = 86_400_000;
const HIRED_RANK = 7;

export function stagePath(
  reached: Progress,
  end: Stage,
  from: Date,
  to: Date,
): { stage: Stage; at: Date }[] {
  const stages: Stage[] = PROGRESSION.slice(
    0,
    PROGRESSION.indexOf(reached) + 1,
  );
  if (end !== reached) stages.push(end);
  const span = to.getTime() - from.getTime();
  return stages.map((stage, i) => ({
    stage,
    at: new Date(
      from.getTime() +
        (stages.length === 1
          ? 0
          : Math.round((span * i) / (stages.length - 1))),
    ),
  }));
}

export function syntheticContacts(n: number) {
  const no = String(n).padStart(4, '0');
  const email = `demo.candidate.${no}@example.com`;
  const phoneE164 = `+38000${String(n).padStart(7, '0')}`;
  const telegramNormalized = `demo_cand_${no}`;
  const linkedinUrl = `https://linkedin.com/in/demo-candidate-${no}`;
  return {
    email,
    emailNormalized: email,
    phone: phoneE164,
    phoneE164,
    telegram: `@${telegramNormalized}`,
    telegramNormalized,
    linkedinUrl,
    linkedinNormalized: `linkedin.com/in/demo-candidate-${no}`,
  };
}

const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const RECC = 'recruiter.crypto@demo';
const HEAD = 'head.recruiter.gambling@demo';
const OWNER_VERTICAL = {
  [REC1]: 'gambling',
  [REC2]: 'gambling',
  [HEAD]: 'gambling',
  [RECC]: 'crypto',
} as const;

const VASYL = 'vasyl-facebook-senior';
const TARAS = 'taras-facebook';
const TRADER = 'crypto-trader-open';
const ONCHAIN = 'crypto-onchain-urgent';
const COMMUNITY = 'crypto-community-unassigned';
const AFFILIATE = 'taras-affiliate-unassigned';
const CREATIVE = 'recruiter-initiated-creative';

export interface SeedApplication {
  vacancy: string;
  sourceType?: 'POSITION';
  reached: Progress;
  from: Date;
  to: Date;
  end?: 'REJECTED' | 'WITHDRAWN' | 'PROBATION_FAILED';
  reason?: string;
  comment?: string;
  probationFrom?: Date;
  routed?: true;
  routedFrom?: number;
}

export interface SeedCandidate {
  key: string;
  name: string;
  owner: keyof typeof OWNER_VERTICAL;
  title: string;
  company: string;
  location: string;
  source: (typeof schema.sourceChannels)[number];
  tags: string[];
  salary?: bigint;
  createdAt: Date;
  applications?: SeedApplication[];
  formerEmployee?: true;
  transfer?: {
    to: keyof typeof DEMO_VERTICALS;
    owner: string;
    at: Date;
    reason: string;
  };
  deleted?: { at: Date; by: string; reason: string };
}

export const app = (
  vacancy: string,
  reached: Progress,
  from: Date,
  to: Date = from,
  rest: Partial<SeedApplication> = {},
): SeedApplication => ({ vacancy, reached, from, to, ...rest });

export const PROBATION_STARTED = new Date(fixedClockNow().getTime() - 34 * DAY);

export const DEMO_CANDIDATES: readonly SeedCandidate[] = [
  {
    key: 'ihor-bondarenko',
    name: 'Ігор Бондаренко',
    owner: REC1,
    title: 'Медіабаєр',
    company: 'Traffic Lab',
    location: 'Київ',
    source: 'LINKEDIN',
    tags: ['Facebook', 'iGaming'],
    salary: 300000n,
    createdAt: new Date('2026-09-14T08:10:00.000Z'),
    applications: [
      app(
        VASYL,
        'PROBATION',
        new Date('2026-09-14T09:00:00.000Z'),
        PROBATION_STARTED,
      ),
    ],
  },
  {
    key: 'olha-kovalchuk',
    name: 'Ольга Ковальчук',
    owner: REC1,
    title: 'Старша медіабаєрка',
    company: 'AdWave',
    location: 'Одеса',
    source: 'DJINNI',
    tags: ['Facebook', 'Сеніор'],
    salary: 320000n,
    createdAt: new Date('2026-07-06T07:30:00.000Z'),
    applications: [
      app(
        VASYL,
        'PROBATION_PASSED',
        new Date('2026-07-06T08:00:00.000Z'),
        new Date('2026-11-06T09:00:00.000Z'),
        { probationFrom: new Date('2026-10-01T07:00:00.000Z') },
      ),
    ],
  },
  {
    key: 'denys-hryhorenko',
    name: 'Денис Григоренко',
    owner: REC2,
    title: 'Медіабаєр',
    company: 'PixelBuy',
    location: 'Харків',
    source: 'TELEGRAM',
    tags: ['Facebook'],
    createdAt: new Date('2026-08-17T08:00:00.000Z'),
    applications: [
      app(
        VASYL,
        'PROBATION',
        new Date('2026-08-17T09:00:00.000Z'),
        kyiv('2026-11-05T17:20:00'),
        {
          end: 'PROBATION_FAILED',
          reason: 'PROBATION_REQUIREMENTS_NOT_MET',
          comment:
            'Не виконав план першого місяця після двох зустрічей з тімлідом.',
        },
      ),
    ],
  },
  {
    key: 'viktoriia-marchenko',
    name: 'Вікторія Марченко',
    owner: REC1,
    title: 'Performance-маркетологиня',
    company: 'BetMedia',
    location: 'Львів',
    source: 'REFERRAL',
    tags: ['Facebook', 'Google Ads'],
    salary: 280000n,
    createdAt: kyiv('2026-11-02T09:40:00'),
    applications: [
      app(
        VASYL,
        'POLYGRAPH',
        kyiv('2026-11-02T10:00:00'),
        kyiv('2026-11-13T15:30:00'),
      ),
    ],
  },
  {
    key: 'maksym-rudenko',
    name: 'Максим Руденко',
    owner: REC1,
    title: 'Медіабаєр',
    company: 'ClickHub',
    location: 'Київ',
    source: 'LINKEDIN',
    tags: ['Facebook', 'Сеніор'],
    salary: 340000n,
    createdAt: kyiv('2026-11-02T11:15:00'),
    applications: [
      app(
        VASYL,
        'OFFER',
        kyiv('2026-11-02T11:30:00'),
        kyiv('2026-11-14T12:10:00'),
      ),
    ],
  },
  {
    key: 'anna-kravets',
    name: 'Анна Кравець',
    owner: REC2,
    title: 'Медіабаєрка',
    company: 'Leadgen Pro',
    location: 'Дніпро',
    source: 'DJINNI',
    tags: ['Facebook'],
    createdAt: kyiv('2026-11-03T10:05:00'),
    applications: [
      app(
        VASYL,
        'TL_INTERVIEW',
        kyiv('2026-11-03T10:30:00'),
        kyiv('2026-11-12T14:00:00'),
      ),
    ],
  },
  {
    key: 'routed-chain',
    name: 'Роман Сидоренко',
    owner: REC1,
    title: 'Медіабаєр',
    company: 'ScaleUp Media',
    location: 'Вінниця',
    source: 'LINKEDIN',
    tags: ['Facebook', 'Мідл'],
    salary: 220000n,
    createdAt: kyiv('2026-11-03T11:20:00'),
    applications: [
      app(
        VASYL,
        'SUBMITTED_TO_TL',
        kyiv('2026-11-03T11:40:00'),
        kyiv('2026-11-10T16:00:00'),
        {
          end: 'REJECTED',
          reason: 'TL_DECLINED_PROFILE',
          comment: 'Потрібен більший досвід із великими бюджетами.',
          sourceType: 'POSITION',
          routed: true,
        },
      ),
      app(
        TARAS,
        'SUBMITTED_TO_TL',
        kyiv('2026-11-10T16:00:01'),
        kyiv('2026-11-10T16:00:03'),
        { routedFrom: 0 },
      ),
    ],
  },
  {
    key: 'rejected',
    name: 'Юрій Гнатюк',
    owner: REC1,
    title: 'SMM-менеджер',
    company: 'Brand Story',
    location: 'Полтава',
    source: 'OTHER',
    tags: ['SMM'],
    createdAt: kyiv('2026-11-04T09:30:00'),
    applications: [
      app(
        TARAS,
        'IN_WORK',
        kyiv('2026-11-04T10:00:00'),
        kyiv('2026-11-06T18:10:00'),
        {
          end: 'REJECTED',
          reason: 'SALARY_MISMATCH',
          comment: 'Очікування вищі за вилку вакансії.',
        },
      ),
    ],
  },
  {
    key: 'andrii-melnyk',
    name: 'Андрій Мельник',
    owner: REC1,
    title: 'Медіабаєр',
    company: 'AdCore',
    location: 'Київ',
    source: 'DJINNI',
    tags: ['Facebook'],
    salary: 250000n,
    createdAt: kyiv('2026-11-09T09:15:00'),
    applications: [
      app(
        VASYL,
        'IN_WORK',
        kyiv('2026-11-09T09:30:00'),
        kyiv('2026-11-11T11:00:00'),
      ),
    ],
  },
  {
    key: 'olena-shevchuk',
    name: 'Олена Шевчук',
    owner: REC1,
    title: 'Молодша медіабаєрка',
    company: 'Start Media',
    location: 'Житомир',
    source: 'LINKEDIN',
    tags: ['Facebook', 'Джуніор'],
    createdAt: kyiv('2026-11-13T10:00:00'),
    applications: [app(VASYL, 'NEW', kyiv('2026-11-13T10:20:00'))],
  },
  {
    key: 'transferred',
    name: 'Мар’яна Яценко',
    owner: REC1,
    title: 'Фінансова аналітикиня',
    company: 'Data Point',
    location: 'Київ',
    source: 'LINKEDIN',
    tags: ['Аналітика'],
    createdAt: kyiv('2026-11-02T13:10:00'),
    applications: [
      app(
        VASYL,
        'POLYGRAPH',
        kyiv('2026-11-02T13:30:00'),
        kyiv('2026-11-09T17:45:00'),
        {
          end: 'REJECTED',
          reason: 'POLYGRAPH_FAILED',
          comment: 'Результат підтверджено керівницею HR.',
        },
      ),
    ],
    transfer: {
      to: 'crypto',
      owner: RECC,
      at: kyiv('2026-11-11T10:25:00'),
      reason: 'Профіль краще підходить напряму «Крипто».',
    },
  },
  {
    key: 'deleted',
    name: 'Степан Коваль',
    owner: REC1,
    title: 'Медіабаєр',
    company: 'Old Media',
    location: 'Суми',
    source: 'OTHER',
    tags: ['Архів'],
    createdAt: kyiv('2026-11-04T12:00:00'),
    applications: [
      app(
        VASYL,
        'IN_WORK',
        kyiv('2026-11-04T12:10:00'),
        kyiv('2026-11-05T15:00:00'),
        { end: 'WITHDRAWN', comment: 'Кандидат відмовився від процесу.' },
      ),
    ],
    deleted: {
      at: kyiv('2026-11-10T09:00:00'),
      by: HEAD,
      reason: 'Запит кандидата на видалення даних',
    },
  },
  {
    key: 'pool-kateryna',
    name: 'Катерина Бойко',
    owner: REC1,
    title: 'Медіабаєрка',
    company: 'Media Force',
    location: 'Чернівці',
    source: 'REFERRAL',
    tags: ['Facebook', 'Резерв'],
    createdAt: kyiv('2026-11-05T10:40:00'),
  },
  {
    key: 'pool-vladyslav',
    name: 'Владислав Гончар',
    owner: REC2,
    title: 'TikTok-баєр',
    company: 'Viral Ads',
    location: 'Запоріжжя',
    source: 'TELEGRAM',
    tags: ['TikTok', 'Резерв'],
    createdAt: kyiv('2026-11-06T11:05:00'),
  },
  {
    key: 'head-sourced',
    name: 'Світлана Павленко',
    owner: HEAD,
    title: 'Керівниця медіабаїнгу',
    company: 'Growth Team',
    location: 'Київ',
    source: 'REFERRAL',
    tags: ['Facebook', 'Лід'],
    salary: 450000n,
    createdAt: kyiv('2026-11-05T14:20:00'),
    applications: [
      app(
        TARAS,
        'TL_INTERVIEW',
        kyiv('2026-11-05T14:40:00'),
        kyiv('2026-11-13T11:00:00'),
      ),
    ],
  },
  {
    key: 'taras-polygraph',
    name: 'Артем Кузьменко',
    owner: REC1,
    title: 'Медіабаєр',
    company: 'AdStorm',
    location: 'Львів',
    source: 'DJINNI',
    tags: ['Facebook'],
    createdAt: kyiv('2026-11-02T12:20:00'),
    applications: [
      app(
        TARAS,
        'POLYGRAPH',
        kyiv('2026-11-02T12:40:00'),
        kyiv('2026-11-12T17:00:00'),
      ),
    ],
  },
  {
    key: 'taras-submitted',
    name: 'Лілія Захарчук',
    owner: REC1,
    title: 'Медіабаєрка',
    company: 'Conversion.ua',
    location: 'Тернопіль',
    source: 'LINKEDIN',
    tags: ['Facebook', 'Мідл'],
    createdAt: kyiv('2026-11-08T09:50:00'),
    applications: [
      app(
        TARAS,
        'SUBMITTED_TO_TL',
        kyiv('2026-11-08T10:10:00'),
        kyiv('2026-11-11T16:40:00'),
      ),
    ],
  },
  {
    key: 'taras-new',
    name: 'Павло Литвиненко',
    owner: REC1,
    title: 'Таргетолог',
    company: 'Target Pro',
    location: 'Рівне',
    source: 'DJINNI',
    tags: ['Facebook', 'Instagram'],
    createdAt: kyiv('2026-11-14T13:00:00'),
    applications: [app(TARAS, 'NEW', kyiv('2026-11-14T13:10:00'))],
  },
  {
    key: 'vasyl-submitted',
    name: 'Євген Ґудзь',
    owner: REC2,
    title: 'Медіабаєр',
    company: 'Nutra Ads',
    location: 'Черкаси',
    source: 'TELEGRAM',
    tags: ['Facebook', 'Nutra'],
    createdAt: kyiv('2026-11-07T10:30:00'),
    applications: [
      app(
        VASYL,
        'SUBMITTED_TO_TL',
        kyiv('2026-11-07T11:00:00'),
        kyiv('2026-11-12T10:30:00'),
      ),
    ],
  },
  {
    key: 'vasyl-new-rec2',
    name: 'Христина Дячук',
    owner: REC2,
    title: 'Медіабаєрка',
    company: 'Social Boost',
    location: 'Івано-Франківськ',
    source: 'LINKEDIN',
    tags: ['Facebook'],
    createdAt: kyiv('2026-11-15T12:15:00'),
    applications: [app(VASYL, 'NEW', kyiv('2026-11-15T12:30:00'))],
  },
  {
    key: 'former-employee',
    name: 'Надія Їжакевич',
    owner: REC2,
    title: 'Афілейт-менеджерка',
    company: 'Partner Net',
    location: 'Київ',
    source: 'REFERRAL',
    tags: ['Affiliate'],
    createdAt: kyiv('2026-11-06T15:30:00'),
    formerEmployee: true,
    applications: [
      app(
        AFFILIATE,
        'IN_WORK',
        kyiv('2026-11-06T15:45:00'),
        kyiv('2026-11-10T12:00:00'),
      ),
    ],
  },
  {
    key: 'affiliate-withdrawn',
    name: 'Олександр Федоренко',
    owner: REC2,
    title: 'Афілейт-менеджер',
    company: 'CPA Hub',
    location: 'Миколаїв',
    source: 'DJINNI',
    tags: ['Affiliate'],
    createdAt: kyiv('2026-11-04T16:00:00'),
    applications: [
      app(
        AFFILIATE,
        'SUBMITTED_TO_TL',
        kyiv('2026-11-04T16:10:00'),
        kyiv('2026-11-09T11:30:00'),
        { end: 'WITHDRAWN', comment: 'Прийняв іншу пропозицію.' },
      ),
    ],
  },
  {
    key: 'creative-in-work',
    name: 'Дарина Клименко',
    owner: REC1,
    title: 'Моушн-дизайнерка',
    company: 'Creative Room',
    location: 'Київ',
    source: 'LINKEDIN',
    tags: ['Дизайн', 'Motion'],
    createdAt: kyiv('2026-11-10T10:00:00'),
    applications: [
      app(
        CREATIVE,
        'IN_WORK',
        kyiv('2026-11-10T10:20:00'),
        kyiv('2026-11-12T13:15:00'),
      ),
    ],
  },
  {
    key: 'crypto-trader-new',
    name: 'Богдана Остапенко',
    owner: RECC,
    title: 'Трейдерка',
    company: 'Coin Desk UA',
    location: 'Київ',
    source: 'LINKEDIN',
    tags: ['Трейдинг'],
    createdAt: kyiv('2026-11-14T11:30:00'),
    applications: [app(TRADER, 'NEW', kyiv('2026-11-14T11:45:00'))],
  },
  {
    key: 'crypto-trader-submitted',
    name: 'Назар Пилипенко',
    owner: RECC,
    title: 'Крипто-трейдер',
    company: 'Alpha Trade',
    location: 'Харків',
    source: 'TELEGRAM',
    tags: ['Трейдинг', 'DeFi'],
    salary: 240000n,
    createdAt: kyiv('2026-11-07T12:00:00'),
    applications: [
      app(
        TRADER,
        'SUBMITTED_TO_TL',
        kyiv('2026-11-07T12:20:00'),
        kyiv('2026-11-11T12:20:00'),
      ),
    ],
  },
  {
    key: 'crypto-trader-polygraph',
    name: 'Тетяна Василенко',
    owner: RECC,
    title: 'Аналітикиня ринків',
    company: 'Chain Data',
    location: 'Львів',
    source: 'DJINNI',
    tags: ['Трейдинг', 'Аналітика'],
    createdAt: kyiv('2026-11-03T13:00:00'),
    applications: [
      app(
        TRADER,
        'POLYGRAPH',
        kyiv('2026-11-03T13:20:00'),
        kyiv('2026-11-13T10:40:00'),
      ),
    ],
  },
  {
    key: 'crypto-onchain-interview',
    name: 'Сергій Кравчук',
    owner: RECC,
    title: 'On-chain аналітик',
    company: 'Block Insight',
    location: 'Київ',
    source: 'REFERRAL',
    tags: ['On-chain', 'SQL'],
    salary: 380000n,
    createdAt: kyiv('2026-11-05T09:20:00'),
    applications: [
      app(
        ONCHAIN,
        'TL_INTERVIEW',
        kyiv('2026-11-05T09:40:00'),
        kyiv('2026-11-12T15:00:00'),
      ),
    ],
  },
  {
    key: 'crypto-community-in-work',
    name: 'Ярослава Мазур',
    owner: RECC,
    title: 'Community-менеджерка',
    company: 'Token Talk',
    location: 'Одеса',
    source: 'TELEGRAM',
    tags: ['Community'],
    createdAt: kyiv('2026-11-10T15:00:00'),
    applications: [
      app(
        COMMUNITY,
        'IN_WORK',
        kyiv('2026-11-10T15:15:00'),
        kyiv('2026-11-13T16:00:00'),
      ),
    ],
  },
  {
    key: 'crypto-pool',
    name: 'Микита Журавель',
    owner: RECC,
    title: 'Трейдер',
    company: 'Desk 24',
    location: 'Дніпро',
    source: 'OTHER',
    tags: ['Трейдинг', 'Резерв'],
    createdAt: kyiv('2026-11-06T09:10:00'),
  },
  {
    key: 'crypto-rejected',
    name: 'Аліна Сорока',
    owner: RECC,
    title: 'Молодша аналітикиня',
    company: 'Ledger Lab',
    location: 'Ужгород',
    source: 'DJINNI',
    tags: ['Аналітика'],
    createdAt: kyiv('2026-11-04T10:10:00'),
    applications: [
      app(
        ONCHAIN,
        'TL_INTERVIEW',
        kyiv('2026-11-04T10:30:00'),
        kyiv('2026-11-11T18:00:00'),
        {
          end: 'REJECTED',
          reason: 'TL_INTERVIEW_FAILED',
          comment: 'Бракує практики з on-chain інструментами.',
        },
      ),
    ],
  },
];

export const demoCandidateId = (key: string) => demoId(`candidate:${key}`);
export const demoApplicationId = (key: string, index: number) =>
  demoId(`application:${key}:${index}`);

type SeedTx = Parameters<
  Parameters<ReturnType<typeof drizzle<typeof schema>>['transaction']>[0]
>[0];

export async function insertSeedCandidates(
  tx: SeedTx,
  candidates: readonly SeedCandidate[],
  firstContact: number,
) {
  const [users, vacancies, existingRows] = [
    await tx
      .select({ id: schema.appUser.id, email: schema.appUser.email })
      .from(schema.appUser),
    await tx.select().from(schema.vacancy),
    await tx
      .select({ id: schema.candidate.id })
      .from(schema.candidate)
      .where(
        inArray(
          schema.candidate.id,
          candidates.map((c) => demoCandidateId(c.key)),
        ),
      ),
  ];
  const userIds = new Map(users.map((u) => [u.email, u.id]));
  const vacancyById = new Map(vacancies.map((v) => [v.id, v]));
  const existing = new Set(existingRows.map((row) => row.id));
  const need = (email: string): string => {
    const id = userIds.get(email);
    if (!id) throw new Error(`Demo user ${email} is missing; run db:seed`);
    return id;
  };
  const actorOf = (email: string | null) =>
    email
      ? { actorKind: 'USER' as const, actorId: need(email) }
      : { actorKind: 'SYSTEM' as const, actorId: null };
  const record = async (
    values: Omit<
      typeof schema.entityEvent.$inferInsert,
      'payload' | 'actorKind' | 'actorId'
    > & { actor: string | null; payload: Record<string, unknown> },
    pii?: Record<string, string>,
  ): Promise<bigint> => {
    const { actor, payload, ...rest } = values;
    const [event] = await tx
      .insert(schema.entityEvent)
      .values({
        ...rest,
        ...actorOf(actor),
        payload: { v: 1, ...payload },
      })
      .returning({ id: schema.entityEvent.id });
    if (!event) throw new Error('Seed history insert failed');
    if (pii)
      await tx
        .insert(schema.entityEventPii)
        .values({ eventId: event.id, data: pii });
    return event.id;
  };

  const hires = new Map<string, number>();
  for (const c of candidates)
    for (const a of c.applications ?? [])
      if (PROGRESSION.indexOf(a.reached) + 1 >= HIRED_RANK)
        hires.set(a.vacancy, (hires.get(a.vacancy) ?? 0) + 1);
  for (const [key, count] of hires) {
    const vacancy = vacancyById.get(demoVacancyId(key));
    if (!vacancy) continue;
    const seats =
      count + (['OPEN', 'ON_HOLD'].includes(vacancy.status) ? 1 : 0);
    if (vacancy.headcount < seats)
      await tx
        .update(schema.vacancy)
        .set({ headcount: seats })
        .where(eq(schema.vacancy.id, vacancy.id));
  }

  for (const [index, c] of candidates.entries()) {
    const id = demoCandidateId(c.key);
    if (existing.has(id)) continue;
    const verticalId = DEMO_VERTICALS[OWNER_VERTICAL[c.owner]];
    const ownerId = need(c.owner);
    const applications = c.applications ?? [];
    const lastActivityAt = new Date(
      Math.max(
        c.createdAt.getTime(),
        ...applications.map((a) => a.to.getTime()),
      ),
    );
    const contacts = syntheticContacts(firstContact + index);
    await tx.insert(schema.candidate).values({
      id,
      verticalId,
      fullName: c.name,
      ...contacts,
      ...candidateSearchKeys({ fullName: c.name, ...contacts }),
      location: c.location,
      currentCompany: c.company,
      currentTitle: c.title,
      expectedSalaryMinor: c.salary ?? null,
      expectedSalaryCurrency: c.salary ? 'USD' : null,
      tags: c.tags,
      sourceChannel: c.source,
      formerEmployee: c.formerEmployee ?? false,
      sourcerId: ownerId,
      ownerId,
      sourcerSince: c.createdAt,
      lastActivityAt,
      createdBy: ownerId,
      createdAt: c.createdAt,
      updatedAt: c.createdAt,
    });

    for (const [n, a] of applications.entries()) {
      const vacancy = vacancyById.get(demoVacancyId(a.vacancy));
      if (!vacancy)
        throw new Error(
          `Demo vacancy ${a.vacancy} is missing; run db:seed:vacancies`,
        );
      const applicationId = demoApplicationId(c.key, n);
      const end = a.end ?? a.reached;
      const full = a.probationFrom
        ? [
            ...stagePath('PROBATION', 'PROBATION', a.from, a.probationFrom),
            { stage: end, at: a.to },
          ]
        : stagePath(a.reached, end, a.from, a.to);
      const sourceType =
        a.routedFrom === undefined ? (a.sourceType ?? 'DIRECT') : 'ROUTED';
      const path = a.routedFrom === undefined ? full : full.slice(2);
      const rank = PROGRESSION.indexOf(a.reached) + 1;
      const closed = a.end !== undefined || a.reached === 'PROBATION_PASSED';
      const decided = path.find((step) => step.stage === 'TL_INTERVIEW');
      const leadEmail =
        users.find((u) => u.id === vacancy.teamLeadId)?.email ?? null;
      const closer = stageActor(end, c.owner, leadEmail, a);
      const pipeline = pipelineSeed({
        applicationId,
        interviewId: demoId(`interview:${c.key}:${n}`),
        teamLeadInterviewId: demoId(`interview:tl:${c.key}:${n}`),
        ownerId,
        teamLeadId: vacancy.teamLeadId,
        end,
        reasonCode: a.reason ?? null,
        decided: decided !== undefined,
        closedAt: closed ? a.to : null,
        path,
        routedIn: a.routedFrom !== undefined,
      });
      const createdAt = path[0]?.at ?? a.from;
      const bonus = await fixedBonusFor(tx, vacancy.id, createdAt);
      await tx.insert(schema.application).values({
        ...pipeline.application,
        ...bonus,
        id: applicationId,
        candidateId: id,
        vacancyId: vacancy.id,
        verticalId: vacancy.verticalId,
        positionId: vacancy.positionId,
        teamLeadId: vacancy.teamLeadId,
        stage: end,
        maxStageReached: rank,
        ownerId,
        sourcerId: ownerId,
        sourceType,
        routed: a.routed ?? false,
        routedFromApplicationId:
          a.routedFrom === undefined
            ? null
            : demoApplicationId(c.key, a.routedFrom),
        tlDecision: rank < 3 ? null : decided ? 'ACCEPTED' : 'PENDING',
        tlDecidedAt: decided?.at ?? null,
        submittedAt:
          path.find((step) => step.stage === 'SUBMITTED_TO_TL')?.at ?? null,
        closedReasonCode: a.reason ?? null,
        closedAt: closed ? a.to : null,
        closedBy: closed ? actorOf(closer).actorId : null,
        stageEnteredAt: a.to,
        lastActivityAt: a.to,
        createdBy: ownerId,
        createdAt,
        updatedAt: a.to,
      });
      if (pipeline.interviews.length)
        await tx.insert(schema.interview).values(pipeline.interviews);
      const started = path.find((step) => step.stage === 'PROBATION');
      const probationRecords: Parameters<typeof record>[] = [];
      if (started) {
        const status =
          end === 'PROBATION_PASSED'
            ? 'PASSED'
            : end === 'PROBATION_FAILED'
              ? 'FAILED'
              : 'ACTIVE';
        const finished = status !== 'ACTIVE';
        const probationId = demoId(`probation:${c.key}:${n}`);
        const startDate = kyivDate(started.at);
        const period = {
          startDate,
          days: vacancy.probationDays,
          plannedEndDate: plannedEndDate(startDate, vacancy.probationDays),
        };
        await insertProbations(tx, [
          {
            id: probationId,
            applicationId,
            startDate,
            probationDays: vacancy.probationDays,
            status,
            actualEndDate: finished ? kyivDate(a.to) : null,
            failReasonCode: status === 'FAILED' ? a.reason : null,
            closedAt: finished ? a.to : null,
            closedBy: finished ? actorOf(closer).actorId : null,
            createdBy: need(stageActor('PROBATION', c.owner, leadEmail, a)!),
            createdAt: started.at,
            updatedAt: a.to,
          },
        ]);
        const event = {
          verticalId: vacancy.verticalId,
          vacancyId: vacancy.id,
          candidateId: id,
          applicationId,
          subjectType: 'probation',
          subjectId: probationId,
        };
        probationRecords.push([
          {
            ...event,
            occurredAt: started.at,
            actor: stageActor('PROBATION', c.owner, leadEmail, a),
            type: 'probation.started',
            payload: {
              probationId,
              startDate,
              days: period.days,
              plannedEndDate: period.plannedEndDate,
              ownerId,
              sourcerId: ownerId,
            },
          },
        ]);
        if (finished) {
          const clock = fixedClock(a.to);
          const closedPayload = {
            probationId,
            startDate,
            plannedEndDate: period.plannedEndDate,
            ownerId,
          };
          const closedEvent = { ...event, occurredAt: a.to, actor: closer };
          if (status === 'PASSED') {
            const { actualEndDate, early } = passOutcome(period, clock);
            probationRecords.push([
              {
                ...closedEvent,
                type: 'probation.passed',
                payload: {
                  ...closedPayload,
                  actualEndDate,
                  early,
                  override: false,
                },
              },
            ]);
          } else {
            const { actualEndDate, daysWorked } = failOutcome(period, clock);
            probationRecords.push([
              {
                ...closedEvent,
                type: 'probation.failed',
                payload: {
                  ...closedPayload,
                  actualEndDate,
                  reasonCode: a.reason,
                  daysWorked,
                },
              },
              a.comment ? { comment: a.comment } : undefined,
            ]);
          }
        }
      }
      const common = {
        verticalId: vacancy.verticalId,
        vacancyId: vacancy.id,
        candidateId: id,
        applicationId,
        subjectType: 'application',
        subjectId: applicationId,
      };
      for (const [i, step] of path.entries()) {
        const previous = path[i - 1];
        const last = i === path.length - 1;
        if (!previous)
          await record({
            ...common,
            occurredAt: step.at,
            actor: stageActor(step.stage, c.owner, leadEmail, a),
            type: 'application.created',
            payload: {
              vacancyId: vacancy.id,
              sourceType,
              ownerId,
            },
          });
        else
          await record(
            {
              ...common,
              occurredAt: step.at,
              actor: stageActor(step.stage, c.owner, leadEmail, a),
              type: 'application.stage_changed',
              payload: {
                from: previous.stage,
                to: step.stage,
                ...probationVia(step.stage),
                ...(step.stage === 'REJECTED' ||
                step.stage === 'PROBATION_FAILED'
                  ? { reasonCode: a.reason }
                  : {}),
              },
            },
            last && a.comment && step.stage !== 'PROBATION_FAILED'
              ? { comment: a.comment }
              : undefined,
          );
      }
      for (const entry of probationRecords) await record(...entry);
    }

    if (c.transfer) {
      const { to, owner, at, reason } = c.transfer;
      const toVerticalId = DEMO_VERTICALS[to];
      const newOwnerId = need(owner);
      const eventId = await record(
        {
          occurredAt: at,
          actor: HEAD,
          type: 'candidate.vertical_transferred',
          verticalId: toVerticalId,
          candidateId: id,
          subjectType: 'candidate',
          subjectId: id,
          payload: { fromVerticalId: verticalId, toVerticalId, newOwnerId },
        },
        { reason },
      );
      await tx
        .update(schema.candidate)
        .set({
          verticalId: toVerticalId,
          ownerId: newOwnerId,
          version: 2,
          updatedAt: at,
        })
        .where(eq(schema.candidate.id, id));
      await tx.insert(schema.candidateVerticalTransfer).values({
        id: demoId(`candidate-transfer:${c.key}`),
        candidateId: id,
        fromVerticalId: verticalId,
        toVerticalId,
        transferredBy: need(HEAD),
        transferredAt: at,
        eventId,
      });
    }

    if (c.deleted) {
      const { at, by, reason } = c.deleted;
      await record(
        {
          occurredAt: at,
          actor: by,
          type: 'candidate.deleted',
          verticalId,
          candidateId: id,
          subjectType: 'candidate',
          subjectId: id,
          payload: {},
        },
        { reason },
      );
      await tx
        .update(schema.candidate)
        .set({
          deletedAt: at,
          deletedBy: need(by),
          deleteReason: reason,
          version: 2,
          updatedAt: at,
        })
        .where(eq(schema.candidate.id, id));
    }
  }

  return { need };
}

const SEED_LOCK = 742918607;
const BONUS_LAUNCHED_AT = new Date('2026-07-01T06:00:00.000Z');

export async function seedDemoCandidates(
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
      const { need } = await insertSeedCandidates(tx, DEMO_CANDIDATES, 1);
      if (await launchSeedBonuses(tx, BONUS_LAUNCHED_AT))
        await seedDemoBonusParts(tx, fixedClockNow(), {
          applicationId: demoApplicationId('olha-kovalchuk', 0),
          paidBy: need('finance@demo'),
          paidAt: kyiv('2026-11-10T11:00:00'),
          payoutMonth: '2026-11-01',
        });
      await recountStageCounts(tx);
      await seedOpenAttempts(tx);
      await seedDemoComments(tx, {
        user: need,
        candidate: demoCandidateId,
        application: demoApplicationId,
      });
    });
  } finally {
    await client.end();
  }
}

function probationVia(to: string) {
  switch (to) {
    case 'PROBATION':
      return { via: 'CONFIRM_FIRST_DAY' };
    case 'PROBATION_PASSED':
      return { via: 'PROBATION_PASS' };
    case 'PROBATION_FAILED':
      return { via: 'PROBATION_FAIL' };
    default:
      return {};
  }
}

function stageActor(
  stage: Stage,
  owner: string,
  lead: string | null,
  a: SeedApplication,
): string | null {
  switch (stage) {
    case 'POLYGRAPH':
    case 'OFFER':
      return null;
    case 'NEW':
    case 'IN_WORK':
    case 'SUBMITTED_TO_TL':
      return a.routedFrom === undefined ? owner : null;
    case 'TL_INTERVIEW':
    case 'WITHDRAWN':
      return owner;
    case 'PROBATION':
      return 'hr@demo';
    case 'PROBATION_PASSED':
      return lead;
    case 'PROBATION_FAILED':
      return 'head.hr@demo';
    case 'REJECTED':
      return a.reason === 'POLYGRAPH_FAILED'
        ? 'head.hr@demo'
        : a.reason === 'TL_DECLINED_PROFILE' ||
            a.reason === 'TL_INTERVIEW_FAILED'
          ? lead
          : owner;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  seedDemoCandidates(process.env)
    .then(() => console.info('Local candidate fixture loaded'))
    .catch((error: unknown) => {
      console.error(
        `Candidate seed refused or failed (${toolErrorSummary(error)}); run db:seed and db:seed:vacancies first and verify the local environment`,
      );
      process.exitCode = 1;
    });
}
