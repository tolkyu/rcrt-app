import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { kyivDate } from '../../lib/kyiv-date';
import { DEFAULT_OFFER_BODY } from '../../lib/offer-template-default';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { demoContext } from '../../server/db/seed/demo-context';
import { seedDemo } from '../../server/db/seed/index';
import {
  DEMO_OFFER_CANDIDATES,
  offerDemoApplicationId,
  seedDemoOffer,
} from '../../server/db/seed/offer-demo';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { getApplicationOffer } from '../../server/services/offer-read';
import { getOfferTemplate } from '../../server/services/offer-template';
import { getApplicationProbation } from '../../server/services/probation-read';
import { listMyTasks } from '../../server/services/tasks';
import { FakeFileStorage } from '../support/file-storage-fake';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const storage = new FakeFileStorage();
const now = new Date(FIXED_CLOCK_ISO);
let withoutStorage: { pending: string[] };
let firstRun: Awaited<ReturnType<typeof snapshot>>;
let firstPending: string[];

const context = (email: string) =>
  demoContext(drizzle(db.runtime, { schema }), email, now);

const snapshot = async () => ({
  offers:
    await db.admin`select to_jsonb(o) as row from app.offer o order by id`,
  applications:
    await db.admin`select to_jsonb(a) as row from app.application a order by id`,
  events:
    await db.admin`select to_jsonb(e) as row from app.entity_event e order by id`,
  audit:
    await db.admin`select to_jsonb(a) as row from app.audit_log a order by id`,
  files:
    await db.admin`select to_jsonb(f) as row from app.file_object f order by id`,
  template:
    await db.admin`select to_jsonb(t) as row from app.offer_template t order by id`,
});

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await expect(seedDemoOffer(db.source, storage, now)).rejects.toThrow(
    /run db:seed:auth/,
  );
  await db.admin`update app.app_user set activated_at = created_at
    where email in ('hr@demo', 'head.hr@demo')`;
  withoutStorage = await seedDemoOffer(db.source, null, now);
  firstPending = (await seedDemoOffer(db.source, storage, now)).pending;
  firstRun = await snapshot();
});
afterAll(() => db.drop());

describe('offer demo seed [STORY-OFFER-01..04, ADR-029 Q1]', () => {
  it('waits for storage before the letters and finishes later', () => {
    expect(withoutStorage.pending).toHaveLength(9);
    expect(firstPending).toEqual([]);
  });

  it('changes nothing on a second run', async () => {
    await expect(
      seedDemoOffer(db.source, storage, new Date(now.getTime() + 86_400_000)),
    ).resolves.toEqual({ pending: [] });
    expect(await snapshot()).toEqual(firstRun);
  });

  it('saves the approved letter as the template', async () => {
    const template = await getOfferTemplate(context('admin@demo'));
    expect(template).toMatchObject({ body: DEFAULT_OFFER_BODY, version: 1 });
  });

  it.each([
    ['none', 'NONE', [], []],
    ['draft', 'DRAFT', ['DRAFT'], ['SALARY_OUTSIDE_RANGE']],
    ['ready', 'DRAFT', ['DRAFT'], []],
    ['sent', 'SENT', ['SENT'], []],
    ['accepted', 'ACCEPTED', ['ACCEPTED'], []],
    ['declined', 'DECLINED', ['DECLINED'], []],
    ['expired', 'EXPIRED', ['EXPIRED'], []],
    ['replaced', 'DRAFT', ['DRAFT', 'SUPERSEDED'], ['SALARY_OUTSIDE_RANGE']],
    ['first-day', 'ACCEPTED', ['ACCEPTED'], []],
    ['ending', 'ACCEPTED', ['ACCEPTED'], []],
    ['overdue', 'ACCEPTED', ['ACCEPTED'], []],
  ])('leaves %s in its state', async (key, state, versions, warnings) => {
    const view = await getApplicationOffer(
      context('admin@demo'),
      offerDemoApplicationId(key),
    );
    expect(view.state).toBe(state);
    expect(view.versions.map((version) => version.state)).toEqual(versions);
    expect(view.warnings).toEqual(warnings);
  });

  it('has a letter only where one was formed', async () => {
    const letters = await Promise.all(
      ['draft', 'ready'].map(async (key) => {
        const view = await getApplicationOffer(
          context('admin@demo'),
          offerDemoApplicationId(key),
        );
        return view.versions[0]!.letter !== undefined;
      }),
    );
    expect(letters).toEqual([false, true]);
  });

  it('waits for the first day of the accepted candidate', async () => {
    const view = await getApplicationProbation(
      context('hr@demo'),
      offerDemoApplicationId('first-day'),
    );
    expect(view.probation).toBeNull();
    expect(view.plannedFirstDay).toBe(kyivDate(now));
    expect(view.actions.map(({ action }) => action)).toEqual([
      'confirmFirstDay',
      'noShow',
    ]);
  });

  it.each([
    ['ending', 'RUNNING', 6, 'PROBATION_ENDING'],
    ['overdue', 'OVERDUE', 0, 'PROBATION_OVERDUE'],
  ])(
    'puts %s on probation with its task for the Team Lead',
    async (key, phase, daysLeft, kind) => {
      const applicationId = offerDemoApplicationId(key);
      const view = await getApplicationProbation(
        context('vasyl.tl@demo'),
        applicationId,
      );
      expect(view.probation?.progress).toMatchObject({ phase, daysLeft });
      const tasks = await listMyTasks(context('vasyl.tl@demo'));
      expect(tasks.items).toContainEqual(
        expect.objectContaining({ applicationId, kind }),
      );
    },
  );

  it('raises the parallel application task for the owner of the accepted candidate', async () => {
    const owner = DEMO_OFFER_CANDIDATES.find(({ parallel }) => parallel)!.owner;
    const tasks = await listMyTasks(context(owner));
    expect(tasks.items.map((item) => item.kind)).toContain(
      'OFFER_ACCEPTED_ELSEWHERE',
    );
  });
});
