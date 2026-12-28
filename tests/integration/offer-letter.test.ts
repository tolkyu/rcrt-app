import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { BuiltinRole } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  OfferRenderFailedError,
  StorageUnavailableError,
  ValidationError,
} from '../../server/http/errors';
import type * as OfferLetterPdf from '../../server/integrations/pdf/offer-letter';
import { renderOfferLetter } from '../../server/integrations/pdf/offer-letter';
import { runFilesCleanup } from '../../server/jobs/files-cleanup';
import { logger } from '../../server/observability/logger';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { editOfferDraft } from '../../server/services/offer-draft';
import {
  formOfferLetter,
  issueOfferFileUrl,
  listSigners,
  previewOfferLetter,
} from '../../server/services/offer-letter';
import { FakeFileStorage } from '../support/file-storage-fake';
import {
  addOffer,
  OFFER_SECRETS,
  type OfferState,
} from '../support/offer-exit-world';
import { readPdf } from '../support/pdf-text';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

vi.mock('../../server/integrations/pdf/offer-letter', async (original) => {
  const actual = await original<typeof OfferLetterPdf>();
  return { ...actual, renderOfferLetter: vi.fn(actual.renderOfferLetter) };
});

const { renderOfferLetter: realRender } = await vi.importActual<
  typeof OfferLetterPdf
>('../../server/integrations/pdf/offer-letter');

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let storage: FakeFileStorage;
let app: App;
let otherApp: App;
let users: Record<Actor, User>;

const ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'lead',
  'headHr',
  'secondHeadHr',
  'hr',
  'finance',
  'foreignHeadHr',
  'foreignHr',
] as const;
type Actor = (typeof ACTORS)[number];

const ROLE_OF: Record<Actor, BuiltinRole> = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  secondHeadHr: 'HEAD_HR',
  hr: 'HR',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
};

const forbidden: readonly Actor[] = ['hr', 'head', 'owner', 'sourcer', 'lead'];
const hidden: readonly Actor[] = ['finance', 'foreignHeadHr', 'foreignHr'];
const unreachableSenders: readonly Actor[] = ['finance', 'foreignHeadHr'];
const forbiddenSenders: readonly Actor[] = [...forbidden, 'foreignHr'];
const fileReaders: readonly Actor[] = ['admin', 'headHr', 'hr'];
const fileStrangers: readonly Actor[] = [
  'head',
  'owner',
  'sourcer',
  'lead',
  ...hidden,
];

const START = Date.parse('2026-11-16T09:00:00Z');
const DAY = 86_400_000;
let tick = 0;
let cleanupDay = 0;
const as = (user: User) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(new Date(START + ++tick * 120_000)),
});

const orm = () => drizzle(db.runtime, { schema });

const seedOffer = (state: OfferState, applicationId = app.id) =>
  addOffer(
    orm(),
    {
      applicationId,
      verticalId: app.verticalId,
      userId: users.headHr.id,
      now: new Date(START),
    },
    state,
  );

const form = (
  user: User,
  offerId: string,
  over: {
    letterDate?: string;
    signerId?: string;
    expectedVersion?: number;
  } = {},
  key: string = randomUUID(),
) =>
  formOfferLetter(
    as(user),
    app.id,
    { expectedVersion: 1, offerId, letterDate: '2026-11-16', ...over },
    key,
    storage,
  );

const preview = (user: User, signerId?: string) =>
  previewOfferLetter(as(user), app.id, signerId);

const fileUrl = (
  user: User,
  offerId: string,
  disposition: 'inline' | 'attachment' = 'attachment',
) =>
  issueOfferFileUrl(
    as(user),
    { applicationId: app.id, offerId },
    { disposition },
    storage,
  );

const letterOf = async (offerId: string) => {
  const [row] = await db.admin<
    {
      fileId: string | null;
      signerId: string | null;
      signerName: string | null;
      letterDate: string | null;
      validThrough: string | null;
      validityDays: number | null;
      templateVersion: number | null;
    }[]
  >`select letter_file_id as "fileId", signer_id as "signerId",
      signer_name as "signerName", letter_date::text as "letterDate",
      valid_through::text as "validThrough", validity_days as "validityDays",
      template_version as "templateVersion"
    from app.offer where id = ${offerId}`;
  return row!;
};

const files = () =>
  db.admin<
    { id: string; status: string; key: string; name: string | null }[]
  >`select id, status, storage_key as key, original_filename as name
    from app.file_object where bucket = 'offer' order by created_at, id`;

const textOf = (key: string) =>
  readPdf(Buffer.from(storage.objects.get(`offer/${key}`)!)).text.replace(
    /\s/g,
    '',
  );

const trail = () =>
  db.admin<{ type: string; payload: Record<string, unknown> }[]>`
    select type, payload from app.entity_event
    where application_id = ${app.id} and type like 'offer.%' order by id`;

const audits = () =>
  db.admin<
    { action: string; details: Record<string, unknown> }[]
  >`select action, details from app.audit_log
    where candidate_id = ${app.candidateId} and action like 'offer.%'
    order by id`;

const expectNothingSaved = async (offerId: string) => {
  expect((await letterOf(offerId)).fileId).toBeNull();
  expect((await files()).filter((file) => file.status === 'READY')).toEqual([]);
  expect(await trail()).toEqual([]);
};

const cleanupAt = (hoursAhead: number) => {
  const now = START + hoursAhead * 3_600_000 + ++cleanupDay * DAY;
  return runFilesCleanup(orm(), fixedClock(new Date(now)), storage);
};

const paragraph = (text: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

const TEMPLATE = {
  type: 'doc',
  content: [
    '{{ПІБ кандидата}}',
    '{{посада}}',
    '{{вертикаль}}',
    '{{зарплата}} {{валюта}} {{брутто/нетто}} {{період}}',
    '{{дата виходу}}',
    '{{випробувальний термін}}',
    '{{додаткові умови}}',
    '{{дата листа}}',
    '{{дійсна до}}',
    '{{назва компанії}}',
  ].map(paragraph),
};

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'POLYGRAPH');
  otherApp = await pickApplication(db, 'POLYGRAPH', [app.id]);
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? vertical!.id
          : app.verticalId;
    made[actor] = await addUser(db, role, verticalId, `Учасник ${actor}`);
  }
  users = made;
  await db.admin`update app.application set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${app.id}`;
  await db.admin`insert into app.offer_template
    (name, body, company_name, signer_title, created_by, updated_by)
    values ('default', ${db.admin.json(TEMPLATE)}, 'Тестова компанія',
      'Керівниця HR', ${users.admin.id}, ${users.admin.id})`;
}, 300_000);
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  storage = new FakeFileStorage();
  await db.admin`delete from app.offer`;
  await db.admin`delete from app.file_object where bucket = 'offer'`;
  await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
  await db.admin`alter table app.entity_event disable trigger user`;
  await db.admin`delete from app.entity_event where type like 'offer.%'`;
  await db.admin`alter table app.entity_event enable trigger user`;
  await db.admin`alter table app.audit_log disable trigger user`;
  await db.admin`delete from app.audit_log where action like 'offer.%'`;
  await db.admin`alter table app.audit_log enable trigger user`;
  await db.admin`alter table app.vacancy disable trigger user`;
  await db.admin`update app.vacancy set status = 'OPEN', closed_at = null,
    cancelled_at = null where id = ${app.vacancyId}`;
  await db.admin`alter table app.vacancy enable trigger user`;
  await db.admin`update app.application set stage = 'OFFER',
    max_stage_reached = 6, version = 1 where id = ${app.id}`;
  await db.admin`update app.app_user set is_active = true,
    deactivated_at = null where deactivated_at = ${new Date(START)}`;
  await db.admin`update app.offer_template set is_active = true
    where name = 'default'`;
  await recountStageCounts(orm());
});
afterEach(() => {
  vi.mocked(renderOfferLetter).mockReset().mockImplementation(realRender);
  vi.restoreAllMocks();
});

describe('signers [OFFER-02, D263]', () => {
  it.each(['admin', 'headHr'] as const)('are listed for %s', async (actor) => {
    const { items } = await listSigners(as(users[actor]), app.id);
    const ids = items.map(({ id }) => id);
    expect(ids).toContain(users.headHr.id);
    expect(ids).toContain(users.secondHeadHr.id);
    expect(ids).not.toContain(users.foreignHeadHr.id);
    expect(ids).not.toContain(users.hr.id);
  });

  it('leave out an inactive Head HR', async () => {
    await db.admin`update app.app_user set is_active = false,
      deactivated_at = ${new Date(START)}
      where id = ${users.secondHeadHr.id}`;
    const { items } = await listSigners(as(users.admin), app.id);
    expect(items.map(({ id }) => id)).not.toContain(users.secondHeadHr.id);
  });

  it.each(forbiddenSenders)('are forbidden for %s', async (actor) => {
    await expect(listSigners(as(users[actor]), app.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it.each(unreachableSenders)('are not found for %s', async (actor) => {
    await expect(listSigners(as(users[actor]), app.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('form the letter [OFFER-02, D263, D274]', () => {
  it('prints the terms and stores the letter for Head HR', async () => {
    const offerId = await seedOffer('DRAFT');
    const logs = [
      vi.spyOn(logger, 'info'),
      vi.spyOn(logger, 'warn'),
      vi.spyOn(logger, 'error'),
    ];

    const result = await form(users.headHr, offerId);

    expect(result).toMatchObject({ stage: 'OFFER', version: 2 });
    const letter = await letterOf(offerId);
    expect(letter).toMatchObject({
      signerId: users.headHr.id,
      signerName: 'Учасник headHr',
      letterDate: '2026-11-16',
      validityDays: 5,
      validThrough: '2026-11-21',
      templateVersion: 1,
    });
    const [file] = await files();
    expect(file).toMatchObject({
      id: letter.fileId,
      status: 'READY',
      key: `${app.verticalId}/${letter.fileId}`,
      name: 'offer-1.pdf',
    });
    expect(storage.uploaded).toEqual([
      {
        key: `offer/${file!.key}`,
        contentType: 'application/pdf',
        cacheSeconds: 0,
      },
    ]);
    const text = textOf(file!.key);
    for (const part of [
      '9876543,21',
      'USD',
      'нетто',
      'місяць',
      '1грудня2026',
      '90днів',
      OFFER_SECRETS.terms,
      '16листопада2026',
      '21листопада2026',
      'Тестовакомпанія',
      'КерівницяHR',
      'УчасникheadHr',
    ])
      expect(text).toContain(part);
    expect(text).not.toContain('Чернетка');
    expect(await trail()).toEqual([
      {
        type: 'offer.letter_prepared',
        payload: { v: 1, offerId, versionNo: 1 },
      },
    ]);
    expect(await audits()).toEqual([
      {
        action: 'offer.letter_prepared',
        details: {
          versionNo: 1,
          fields: [
            'letter_file_id',
            'letter_date',
            'valid_through',
            'signer_id',
          ],
        },
      },
    ]);
    const feed = await db.admin`select * from app.change_feed
      where entity_id = ${app.id}`;
    expect(feed).toMatchObject([{ kind: 'offer_changed' }]);
    const outside = JSON.stringify([
      result,
      await trail(),
      await audits(),
      feed,
      storage.uploaded,
      logs.flatMap((log) => log.mock.calls),
    ]);
    expect(outside).not.toContain(OFFER_SECRETS.amount.toString());
    expect(outside).not.toContain(OFFER_SECRETS.terms);
  });

  it.each(['headHr', 'secondHeadHr'] as const)(
    'lets Admin print %s',
    async (actor) => {
      const offerId = await seedOffer('DRAFT');
      await form(users.admin, offerId, { signerId: users[actor].id });
      expect((await letterOf(offerId)).signerId).toBe(users[actor].id);
    },
  );

  it.each([
    ['admin', undefined, 'required'],
    ['admin', 'hr', 'not_eligible'],
    ['admin', 'foreignHeadHr', 'not_eligible'],
    ['headHr', 'secondHeadHr', 'not_eligible'],
  ] as const)('refuses %s with signer %s', async (actor, signer, code) => {
    const offerId = await seedOffer('DRAFT');
    await expect(
      form(users[actor], offerId, signer ? { signerId: users[signer].id } : {}),
    ).rejects.toEqual(new ValidationError([{ path: 'body.signerId', code }]));
    await expectNothingSaved(offerId);
    expect(storage.uploaded).toEqual([]);
  });

  it.each(forbiddenSenders)('is forbidden for %s', async (actor) => {
    const offerId = await seedOffer('DRAFT');
    await expect(form(users[actor], offerId)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expectNothingSaved(offerId);
    expect(await files()).toEqual([]);
  });

  it.each(unreachableSenders)('is not found for %s', async (actor) => {
    const offerId = await seedOffer('DRAFT');
    await expect(form(users[actor], offerId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expectNothingSaved(offerId);
    expect(await files()).toEqual([]);
  });

  it('needs an active Head HR, for Admin too', async () => {
    const offerId = await seedOffer('DRAFT');
    await db.admin`update app.app_user set is_active = false,
      deactivated_at = ${new Date(START)} where id in
      (select user_id from app.user_role where role = 'HEAD_HR'
        and vertical_id = ${app.verticalId})`;
    await expect(form(users.admin, offerId)).rejects.toEqual(
      new ConflictError('OFFER_SIGNER_MISSING'),
    );
    await expectNothingSaved(offerId);
  });

  it('needs a template', async () => {
    const offerId = await seedOffer('DRAFT');
    await db.admin`update app.offer_template set is_active = false`;
    await expect(form(users.headHr, offerId)).rejects.toEqual(
      new ConflictError('OFFER_TEMPLATE_MISSING'),
    );
    await expectNothingSaved(offerId);
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ])('is refused on a %s vacancy', async (status, code) => {
    const offerId = await seedOffer('DRAFT');
    const closed = status === 'ON_HOLD' ? null : new Date(START);
    await db.admin`update app.vacancy set status = ${status},
      closed_at = ${closed},
      cancelled_at = ${status === 'CANCELLED' ? closed : null}
      where id = ${app.vacancyId}`;
    await expect(form(users.headHr, offerId)).rejects.toEqual(
      new ConflictError(code),
    );
    await expectNothingSaved(offerId);
  });

  it.each([
    ['2026-11-15', 'body.letterDate', 'date_in_past'],
    ['2026-12-02', 'body.terms.startDate', 'before_letter_date'],
  ])('refuses the letter date %s', async (letterDate, path, code) => {
    const offerId = await seedOffer('DRAFT');
    await expect(form(users.headHr, offerId, { letterDate })).rejects.toEqual(
      new ValidationError([{ path, code }]),
    );
    await expectNothingSaved(offerId);
  });

  it('refuses a stale version, another version, a sent offer and another stage', async () => {
    const offerId = await seedOffer('DRAFT');
    await expect(
      form(users.headHr, offerId, { expectedVersion: 7 }),
    ).rejects.toEqual(new ConflictError('STALE_STATE'));
    await expect(form(users.headHr, randomUUID())).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await db.admin`delete from app.offer`;
    const sent = await seedOffer('SENT');
    await expect(form(users.headHr, sent)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    await db.admin`update app.application set stage = 'POLYGRAPH'
      where id = ${app.id}`;
    await expect(form(users.headHr, sent)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    expect(storage.uploaded).toEqual([]);
  });

  it('refuses a name the letter font cannot print', async () => {
    const offerId = await seedOffer('DRAFT');
    await db.admin`update app.app_user set full_name = 'Олена 🎉'
      where id = ${users.secondHeadHr.id}`;
    await expect(
      form(users.admin, offerId, { signerId: users.secondHeadHr.id }),
    ).rejects.toEqual(
      new ValidationError([
        { path: 'body.signerId', code: 'unsupported_char' },
      ]),
    );
    await db.admin`update app.app_user set full_name = 'Учасник secondHeadHr'
      where id = ${users.secondHeadHr.id}`;
    await expectNothingSaved(offerId);
  });

  it('answers a repeated request without a second render', async () => {
    const offerId = await seedOffer('DRAFT');
    const key = randomUUID();
    const first = await form(users.headHr, offerId, {}, key);
    expect(await form(users.headHr, offerId, {}, key)).toEqual(first);
    expect(storage.uploaded).toHaveLength(1);
    expect(await trail()).toHaveLength(1);
  });

  it('saves nothing when the render fails', async () => {
    const offerId = await seedOffer('DRAFT');
    vi.mocked(renderOfferLetter).mockRejectedValueOnce(new Error('layout'));
    await expect(form(users.headHr, offerId)).rejects.toBeInstanceOf(
      OfferRenderFailedError,
    );
    await expectNothingSaved(offerId);
    expect(await files()).toEqual([]);
  });

  it('saves nothing when the upload fails and cleans the pending file', async () => {
    const offerId = await seedOffer('DRAFT');
    storage.failUploads = true;
    await expect(form(users.headHr, offerId)).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
    await expectNothingSaved(offerId);
    expect(await files()).toMatchObject([{ status: 'PENDING' }]);
    await cleanupAt(3);
    expect(await files()).toMatchObject([{ status: 'PURGED', name: null }]);
  });

  const duringRender = (change: () => Promise<unknown>) =>
    vi.mocked(renderOfferLetter).mockImplementationOnce(async (input) => {
      await change();
      return realRender(input);
    });

  it('refuses a letter when the draft is edited during the render', async () => {
    const offerId = await seedOffer('DRAFT');
    duringRender(() =>
      editOfferDraft(
        as(users.hr),
        app.id,
        {
          expectedVersion: 1,
          offerId,
          terms: {
            amountMinor: '111000',
            currency: 'USD',
            grossNet: 'NET',
            period: 'MONTH',
            startDate: '2026-12-01',
            probationDays: 90,
          },
        },
        randomUUID(),
      ),
    );
    await expect(form(users.headHr, offerId)).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    expect((await letterOf(offerId)).fileId).toBeNull();
    expect(await files()).toMatchObject([{ status: 'PENDING' }]);
    expect((await trail()).map(({ type }) => type)).toEqual(['offer.updated']);
  });

  it.each([
    [
      'the template is saved',
      () => db.admin`update app.offer_template set version = version + 1`,
      'OFFER_TEMPLATE_CHANGED',
    ],
    [
      'the candidate is renamed',
      () => db.admin`update app.candidate set full_name = full_name || ' Нова'
        where id = ${app.candidateId}`,
      'STALE_STATE',
    ],
  ])('refuses a letter when %s during the render', async (_, change, code) => {
    const offerId = await seedOffer('DRAFT');
    duringRender(change);
    await expect(form(users.headHr, offerId)).rejects.toEqual(
      new ConflictError(code),
    );
    await expectNothingSaved(offerId);
    await db.admin`update app.offer_template set version = 1`;
  });

  it('refuses a letter when the signer is deactivated during the render', async () => {
    const offerId = await seedOffer('DRAFT');
    duringRender(
      () => db.admin`update app.app_user set is_active = false,
      deactivated_at = ${new Date(START)}
        where id = ${users.secondHeadHr.id}`,
    );
    await expect(
      form(users.admin, offerId, { signerId: users.secondHeadHr.id }),
    ).rejects.toEqual(
      new ValidationError([{ path: 'body.signerId', code: 'not_eligible' }]),
    );
    await expectNothingSaved(offerId);
  });

  it('replaces the letter and cleanup removes only the old one', async () => {
    const offerId = await seedOffer('DRAFT');
    await form(users.headHr, offerId);
    const old = (await letterOf(offerId)).fileId!;
    await form(users.headHr, offerId, {
      expectedVersion: 2,
      letterDate: '2026-11-17',
    });
    const live = (await letterOf(offerId)).fileId!;
    expect(live).not.toBe(old);
    await cleanupAt(1);
    const after = await files();
    expect(after.find(({ id }) => id === old)).toMatchObject({
      status: 'PURGED',
      name: null,
    });
    expect(after.find(({ id }) => id === live)).toMatchObject({
      status: 'READY',
    });
    expect([...storage.objects.keys()]).toEqual([
      `offer/${app.verticalId}/${live}`,
    ]);
  });
});

describe('preview [OFFER-02, D264]', () => {
  it.each(fileReaders)('shows a watermarked PDF to %s', async (actor) => {
    const offerId = await seedOffer('DRAFT');
    const pdf = readPdf(Buffer.from(await preview(users[actor])));
    const text = pdf.text.replace(/\s/g, '');
    expect(text).toContain('Чернетка');
    expect(text).toContain('9876543,21');
    expect(storage.uploaded).toEqual([]);
    expect(await files()).toEqual([]);
    await expectNothingSaved(offerId);
    expect(await audits()).toEqual([
      {
        action: 'offer.salary_viewed',
        details: { versionNo: [1], source: 'letter_preview' },
      },
    ]);
  });

  it.each(fileStrangers)('is not found for %s', async (actor) => {
    await seedOffer('DRAFT');
    await expect(preview(users[actor])).rejects.toBeInstanceOf(NotFoundError);
    expect(await audits()).toEqual([]);
  });

  it('prints the signer an Admin picked', async () => {
    await seedOffer('DRAFT');
    const [chosen] = await db.admin<{ name: string }[]>`
      select full_name as name from app.app_user
      where id = ${users.secondHeadHr.id}`;
    const pdf = readPdf(
      Buffer.from(await preview(users.admin, users.secondHeadHr.id)),
    );
    expect(pdf.text.replace(/\s/g, '')).toContain(
      chosen!.name.replace(/\s/g, ''),
    );
  });

  it.each([
    ['headHr', 'secondHeadHr'],
    ['hr', 'headHr'],
    ['admin', 'hr'],
  ] as const)('refuses %s the signer %s', async (actor, signer) => {
    await seedOffer('DRAFT');
    await expect(preview(users[actor], users[signer].id)).rejects.toEqual(
      new ValidationError([{ path: 'body.signerId', code: 'not_eligible' }]),
    );
    expect(await audits()).toEqual([]);
  });

  it('needs a draft and a template', async () => {
    await expect(preview(users.hr)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    await seedOffer('DRAFT');
    await db.admin`update app.offer_template set is_active = false`;
    await expect(preview(users.hr)).rejects.toEqual(
      new ConflictError('OFFER_TEMPLATE_MISSING'),
    );
  });
});

describe('letter file URL [OFFER-02, D264]', () => {
  it.each(fileReaders)('is issued for 60 s to %s', async (actor) => {
    const offerId = await seedOffer('DRAFT');
    await form(users.headHr, offerId);
    const [file] = await files();
    const issued = await fileUrl(users[actor], offerId);
    expect(issued.url).toContain(file!.key);
    expect(storage.issued).toEqual([
      {
        key: `offer/${file!.key}`,
        ttlSeconds: 60,
        download: 'offer-1.pdf',
      },
    ]);
    expect((await audits()).at(-1)).toEqual({
      action: 'offer.file_url_issued',
      details: { versionNo: 1 },
    });
    await fileUrl(users[actor], offerId, 'inline');
    expect(storage.issued[1]!.download).toBeUndefined();
  });

  it.each(fileStrangers)('is not found for %s', async (actor) => {
    const offerId = await seedOffer('SENT');
    await expect(fileUrl(users[actor], offerId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(storage.issued).toEqual([]);
  });

  it('is not found without a letter or for another application', async () => {
    const draft = await seedOffer('DRAFT');
    await expect(fileUrl(users.hr, draft)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const foreign = await seedOffer('SENT', otherApp.id);
    await expect(fileUrl(users.hr, foreign)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(storage.issued).toEqual([]);
  });
});
