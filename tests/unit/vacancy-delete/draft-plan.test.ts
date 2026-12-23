import { describe, expect, it } from 'vitest';
import type { VacancyDeletePreview } from '@/lib/schemas/vacancy-delete';
import {
  blockerOf,
  choiceFor,
  dropGoneTargets,
  initialDraft,
  POOL_CHOICE,
  toDeleteBody,
  type DeleteDraft,
} from '@/lib/vacancy-delete-plan';

const person = (id: string) => ({ id, fullName: `Особа ${id}` });
const preview: VacancyDeletePreview = {
  vacancyVersion: 7,
  baseline: 'preview-baseline',
  rejectionReasons: [
    { code: 'DUPLICATE', label: 'Дублікат', requiresComment: false },
    { code: 'OTHER', label: 'Інше', requiresComment: true },
  ],
  moveTargets: [],
  applications: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      version: 2,
      candidate: person('c1'),
      owner: person('o1'),
      decidable: true,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      version: 5,
      candidate: person('c2'),
      owner: person('o2'),
      decidable: true,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      version: 1,
      candidate: person('c3'),
      owner: person('o3'),
      decidable: false,
    },
  ],
};
const [first, second] = preview.applications as [
  (typeof preview.applications)[number],
  (typeof preview.applications)[number],
];
const reject = (reasonCode: string, comment = ''): DeleteDraft['shared'] => ({
  action: 'REJECT',
  reasonCode,
  comment,
});

describe('vacancy delete draft [STORY-ARCH-03-1, D152]', () => {
  it('starts with one pool choice for everyone', () => {
    const draft = initialDraft();
    expect(draft).toEqual({
      shared: POOL_CHOICE,
      custom: false,
      overrides: {},
    });
    expect(choiceFor(draft, first.id)).toBe(POOL_CHOICE);
  });

  it('uses an override only while the per-application mode is on', () => {
    const draft: DeleteDraft = {
      shared: POOL_CHOICE,
      custom: true,
      overrides: { [first.id]: reject('DUPLICATE') },
    };
    expect(choiceFor(draft, first.id)).toEqual(reject('DUPLICATE'));
    expect(choiceFor(draft, second.id)).toBe(POOL_CHOICE);
    expect(choiceFor({ ...draft, custom: false }, first.id)).toBe(POOL_CHOICE);
  });

  it('sends one decision per decidable application and echoes the read-only ones with their stored versions', () => {
    expect(toDeleteBody(preview, initialDraft())).toEqual({
      expectedVersion: 7,
      baseline: 'preview-baseline',
      readOnlyApplications: [
        { applicationId: preview.applications[2]!.id, expectedVersion: 1 },
      ],
      applications: [
        {
          applicationId: first.id,
          expectedVersion: 2,
          decision: { action: 'POOL' },
        },
        {
          applicationId: second.id,
          expectedVersion: 5,
          decision: { action: 'POOL' },
        },
      ],
    });
  });

  it('trims a comment, drops an empty one and applies overrides per application', () => {
    const draft: DeleteDraft = {
      shared: reject('DUPLICATE', '   '),
      custom: true,
      overrides: { [second.id]: reject('OTHER', '  Закрили пошук  ') },
    };
    expect(toDeleteBody(preview, draft).applications).toEqual([
      {
        applicationId: first.id,
        expectedVersion: 2,
        decision: { action: 'REJECT', reasonCode: 'DUPLICATE' },
      },
      {
        applicationId: second.id,
        expectedVersion: 5,
        decision: {
          action: 'REJECT',
          reasonCode: 'OTHER',
          comment: 'Закрили пошук',
        },
      },
    ]);
  });

  it.each([
    ['a pool choice', initialDraft(), null],
    [
      'a reject without a reason',
      { ...initialDraft(), shared: reject('') },
      'reason',
    ],
    [
      'a reject with an unknown reason',
      { ...initialDraft(), shared: reject('NOPE') },
      'reason',
    ],
    [
      'a reason that needs a comment, none given',
      { ...initialDraft(), shared: reject('OTHER', '  ') },
      'comment',
    ],
    [
      'a reason that needs a comment, given',
      { ...initialDraft(), shared: reject('OTHER', 'Так') },
      null,
    ],
    [
      'one override without a reason',
      {
        shared: POOL_CHOICE,
        custom: true,
        overrides: { [second.id]: reject('') },
      },
      'reason',
    ],
    [
      'an override of the read-only application',
      {
        shared: POOL_CHOICE,
        custom: true,
        overrides: { [preview.applications[2]!.id]: reject('') },
      },
      null,
    ],
  ] as const)('blocks on %s: %s', (_name, draft, expected) => {
    expect(blockerOf(preview, draft)).toBe(expected);
  });
});

describe('vacancy delete draft with a move [STORY-ARCH-03-2, D199]', () => {
  const target = '44444444-4444-4444-8444-444444444444';
  const withTargets: VacancyDeletePreview = {
    ...preview,
    moveTargets: [
      { id: target, number: 'V-0012', title: 'Медіабаєр', teamLead: null },
    ],
  };
  const moving = (targetVacancyId: string): DeleteDraft => ({
    ...initialDraft(),
    shared: { action: 'MOVE', targetVacancyId },
  });

  it.each([
    ['no chosen target', ''],
    ['a target the preview no longer offers', first.id],
  ])('blocks on %s', (_name, value) => {
    expect(blockerOf(withTargets, moving(value))).toBe('target');
  });

  it('clears only the targets that are no longer offered and keeps every other choice', () => {
    const draft: DeleteDraft = {
      shared: { action: 'MOVE', targetVacancyId: target },
      custom: true,
      overrides: {
        [first.id]: { action: 'MOVE', targetVacancyId: first.id },
        [second.id]: reject('OTHER', 'так'),
      },
    };
    expect(dropGoneTargets(draft, withTargets.moveTargets)).toEqual({
      ...draft,
      overrides: {
        ...draft.overrides,
        [first.id]: { action: 'MOVE', targetVacancyId: '' },
      },
    });
    expect(dropGoneTargets(draft, []).shared).toEqual({
      action: 'MOVE',
      targetVacancyId: '',
    });
  });

  it('sends the move for every decidable application and lets the others go to the pool', () => {
    expect(blockerOf(withTargets, moving(target))).toBeNull();
    const body = toDeleteBody(withTargets, moving(target));
    expect(body.applications.map(({ decision }) => decision)).toEqual([
      { action: 'MOVE', targetVacancyId: target },
      { action: 'MOVE', targetVacancyId: target },
    ]);
    expect(body.readOnlyApplications).toHaveLength(1);
    expect(body.applications.map(({ applicationId }) => applicationId)).toEqual(
      [first.id, second.id],
    );
  });
});
