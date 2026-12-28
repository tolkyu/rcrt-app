import { describe, expect, it } from 'vitest';
import { STAGES, type VacancyStatus } from '@/server/authz/types';
import { offerPlan, type OfferCommand } from '@/server/domain/offer/plan';
import type { OfferCaseFacts, OfferFacts } from '@/server/domain/offer/model';
import {
  clock,
  facts,
  formed,
  lapsed,
  NOW,
  offer,
  term,
  terms,
  TODAY,
} from './fixtures';

const id = { offerId: 'offer-1' };
const create: OfferCommand = { type: 'createVersion', terms: terms() };
const edit: OfferCommand = {
  type: 'edit',
  ...id,
  terms: terms({ amountMinor: 1n }),
};
const form: OfferCommand = {
  type: 'formLetter',
  ...id,
  letterDate: TODAY,
  validityDays: 5,
};
const mark: OfferCommand = { type: 'markSent', ...id };
const accept: OfferCommand = {
  type: 'accept',
  ...id,
  confirmedStartDate: '2027-03-01',
};
const decline: OfferCommand = {
  type: 'decline',
  ...id,
  reasonCode: 'SALARY_MISMATCH',
};

const plan = (
  offers: readonly OfferFacts[],
  command: OfferCommand,
  overrides: Partial<OfferCaseFacts> = {},
) => offerPlan(offers, command, facts(overrides), clock);

const outcome = (result: ReturnType<typeof plan>) =>
  result.ok ? result.writes.map((write) => write.type) : result.code;

const STATES = {
  none: [],
  draft: [offer('DRAFT')],
  formed: [formed()],
  sent: [offer('SENT')],
  lapsed: [lapsed()],
  accepted: [offer('ACCEPTED')],
  declined: [offer('DECLINED')],
  expired: [offer('EXPIRED')],
  superseded: [offer('SUPERSEDED')],
} satisfies Record<string, readonly OfferFacts[]>;

const NO = 'INVALID_TRANSITION';
const LATE = 'OFFER_EXPIRED';
const DRAFTED = ['drafted'];
const EDITED = ['updated'];
const FORMED = ['letter_prepared'];
const REPLACED = ['superseded', 'drafted'];

const COMMANDS = [
  { type: 'createVersion', comment: 'Нові умови' },
  edit,
  form,
  mark,
  accept,
  decline,
] satisfies OfferCommand[];

describe('offer plan by state and command', () => {
  it.each([
    ['none', ['required', NO, NO, NO, NO, NO]],
    ['draft', [NO, EDITED, FORMED, 'OFFER_LETTER_MISSING', NO, NO]],
    ['formed', [NO, EDITED, FORMED, ['sent'], NO, NO]],
    ['sent', [REPLACED, NO, NO, NO, ['accepted'], ['declined']]],
    ['lapsed', [['expired', 'drafted'], NO, NO, NO, LATE, LATE]],
    ['accepted', [REPLACED, NO, NO, NO, NO, NO]],
    ['declined', [DRAFTED, NO, NO, NO, NO, NO]],
    ['expired', [DRAFTED, NO, NO, NO, LATE, LATE]],
    ['superseded', [DRAFTED, NO, NO, NO, NO, NO]],
  ] as const)('%s', (state, expected) => {
    expect(
      COMMANDS.map((command) => outcome(plan(STATES[state], command))),
    ).toEqual(expected);
  });

  it.each(STAGES.filter((stage) => stage !== 'OFFER'))(
    'refuses every command at %s',
    (stage) => {
      for (const offers of Object.values(STATES))
        for (const command of COMMANDS)
          expect(outcome(plan(offers, command, { stage }))).toBe(NO);
    },
  );

  it.each(COMMANDS.slice(1))('$type on another version is stale', (command) => {
    const newer = offer('DRAFT', { id: 'offer-2', versionNo: 2 });
    expect(outcome(plan([offer('SUPERSEDED'), newer], command))).toBe(
      'STALE_STATE',
    );
  });
});

describe('offer plan by vacancy status', () => {
  const HOLD = 'VACANCY_ON_HOLD';
  const SHUT = 'VACANCY_NOT_OPEN';

  it.each([
    ['create', [], create, [DRAFTED, DRAFTED, DRAFTED, SHUT]],
    ['edit', STATES.draft, edit, [EDITED, EDITED, EDITED, SHUT]],
    ['new version', STATES.declined, create, [DRAFTED, DRAFTED, DRAFTED, SHUT]],
    ['replace sent', STATES.sent, create, [REPLACED, REPLACED, REPLACED, SHUT]],
    [
      'replace accepted',
      STATES.accepted,
      COMMANDS[0],
      [REPLACED, HOLD, SHUT, SHUT],
    ],
    ['form', STATES.draft, form, [FORMED, HOLD, SHUT, SHUT]],
    ['mark', STATES.formed, mark, [['sent'], HOLD, SHUT, SHUT]],
    ['accept', STATES.sent, accept, [['accepted'], HOLD, SHUT, SHUT]],
    [
      'decline',
      STATES.sent,
      decline,
      [['declined'], ['declined'], ['declined'], ['declined']],
    ],
  ] as const)('%s', (_name, offers, command, expected) => {
    const statuses: VacancyStatus[] = [
      'OPEN',
      'ON_HOLD',
      'FILLED',
      'CANCELLED',
    ];
    expect(
      statuses.map((vacancyStatus) =>
        outcome(plan(offers, command!, { vacancyStatus })),
      ),
    ).toEqual(expected);
  });

  it('treats a deleted vacancy as cancelled and a draft as not open', () => {
    expect(outcome(plan([], create, { vacancyDeleted: true }))).toBe(SHUT);
    expect(outcome(plan([], create, { vacancyStatus: 'DRAFT' }))).toBe(SHUT);
  });
});

describe('offer plan inputs and writes', () => {
  it('copies the latest terms, past start date included', () => {
    const old = terms({ startDate: '2027-01-01' });
    const result = plan([offer('DECLINED', { terms: old, versionNo: 3 })], {
      type: 'createVersion',
    });
    expect(result).toEqual({
      ok: true,
      writes: [{ type: 'drafted', versionNo: 4, terms: old }],
    });
  });

  it.each([create, edit])('$type refuses a past start date', (command) => {
    const past = { ...command, terms: terms({ startDate: '2027-02-09' }) };
    const offers = command.type === 'edit' ? STATES.draft : [];
    expect(plan(offers, past)).toEqual({
      ok: false,
      code: 'date_in_past',
      field: 'startDate',
    });
  });

  it('refuses an edit without a change', () => {
    expect(
      outcome(plan(STATES.draft, { type: 'edit', ...id, terms: terms() })),
    ).toBe('nothing_changed');
  });

  it.each([undefined, '  '])('needs a comment %j over accepted', (comment) => {
    expect(plan(STATES.accepted, { type: 'createVersion', comment })).toEqual({
      ok: false,
      code: 'required',
      field: 'comment',
    });
  });

  it('keeps the comment only when an acceptance is cancelled', () => {
    const command = { type: 'createVersion', comment: ' Зміна ' } as const;
    const superseded = (offers: readonly OfferFacts[]) => {
      const result = plan(offers, command);
      return result.ok && result.writes[0];
    };
    expect(superseded(STATES.accepted)).toEqual({
      type: 'superseded',
      offerId: 'offer-1',
      cause: 'NEW_VERSION',
      comment: 'Зміна',
    });
    expect(superseded(STATES.sent)).toMatchObject({ comment: null });
  });

  it('dates the letter term', () => {
    expect(plan(STATES.draft, form)).toEqual({
      ok: true,
      writes: [
        {
          type: 'letter_prepared',
          offerId: 'offer-1',
          letterDate: TODAY,
          validityDays: 5,
          validThrough: '2027-02-15',
          validUntil: new Date('2027-02-15T22:00:00Z'),
        },
      ],
    });
  });

  it.each([
    ['2027-02-09', 'date_in_past', 'letterDate'],
    ['2027-03-02', 'before_letter_date', 'startDate'],
  ])('refuses a letter dated %s', (letterDate, code, field) => {
    expect(plan(STATES.draft, { ...form, letterDate })).toEqual({
      ok: false,
      code,
      field,
    });
  });

  it('refuses a letter when the vertical has no active Head HR', () => {
    expect(plan(STATES.draft, form, { verticalHasHeadHr: false })).toEqual({
      ok: false,
      code: 'OFFER_SIGNER_MISSING',
    });
    expect(
      outcome(plan(STATES.formed, mark, { verticalHasHeadHr: false })),
    ).toEqual(['sent']);
  });

  it.each([
    ['2027-02-05', ['sent']],
    ['2027-02-04', 'OFFER_LETTER_OUTDATED'],
  ])('marks a letter dated %s', (letterDate, expected) => {
    const draft = offer('DRAFT', { term: term(letterDate) });
    expect(outcome(plan([draft], mark))).toEqual(expected);
  });

  it.each([
    ['2027-02-10T09:00:00Z', 'OFFER_LETTER_NOT_DUE'],
    ['2027-02-10T21:59:59.999Z', 'OFFER_LETTER_NOT_DUE'],
    ['2027-02-10T22:00:00Z', ['sent']],
    ['2027-02-11T09:00:00Z', ['sent']],
  ])('marks a letter dated 2027-02-11 at %s', (at, expected) => {
    const draft = offer('DRAFT', { term: term('2027-02-11') });
    const facts = {
      stage: 'OFFER',
      vacancyStatus: 'OPEN',
      vacancyDeleted: false,
      verticalHasHeadHr: true,
    } as const;
    const planned = offerPlan([draft], mark, facts, {
      now: () => new Date(at),
    });
    expect(outcome(planned)).toEqual(expected);
  });

  it('accepts a start from the acceptance day, never before the letter date', () => {
    const from = (confirmedStartDate: string) =>
      plan(STATES.sent, { ...accept, confirmedStartDate });
    expect(from(TODAY)).toEqual({
      ok: true,
      writes: [
        {
          type: 'accepted',
          offerId: 'offer-1',
          confirmedStartDate: TODAY,
          answeredOn: TODAY,
          acceptedAt: NOW,
        },
      ],
    });
    for (const [date, code] of [
      ['2027-02-09', 'date_in_past'],
      ['2027-02-08', 'date_in_past'],
      ['2027-02-07', 'before_letter_date'],
    ] as const)
      expect(from(date)).toEqual({
        ok: false,
        code,
        field: 'confirmedStartDate',
      });
  });

  it('needs a comment only for the OTHER reason', () => {
    const other = { ...decline, reasonCode: 'OTHER' } as const;
    expect(plan(STATES.sent, { ...other, comment: ' ' })).toEqual({
      ok: false,
      code: 'required',
      field: 'comment',
    });
    expect(plan(STATES.sent, { ...other, comment: ' Ні ' })).toMatchObject({
      writes: [{ reasonCode: 'OTHER', comment: 'Ні' }],
    });
    expect(plan(STATES.sent, decline)).toMatchObject({
      writes: [{ comment: null, answeredOn: TODAY, declinedAt: NOW }],
    });
  });
});
