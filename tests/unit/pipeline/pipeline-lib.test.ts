import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import {
  classifyPipelineFailure,
  pipelineRequest,
} from '@/lib/application-pipeline';
import { onBehalfNoticeActive } from '@/lib/pipeline-dates';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import { submitToTeamLeadSchema } from '@/lib/schemas/application';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('classifyPipelineFailure', () => {
  it.each([
    [new ApiError(409, 'MEET_LINK_REQUIRED'), 'meetRequired'],
    [new ApiError(409, 'VACANCY_ON_HOLD'), 'onHold'],
    [new ApiError(409, 'VACANCY_NOT_OPEN'), 'notOpen'],
    [new ApiError(409, 'VACANCY_HAS_NO_TEAM_LEAD'), 'noTeamLead'],
    [new ApiError(409, 'STALE_STATE'), 'stale'],
    [new ApiError(409, 'INVALID_TRANSITION'), 'stale'],
    [new ApiError(409, 'TL_DECISION_NOT_PENDING'), 'stale'],
    [new ApiError(409, 'IDEMPOTENCY_KEY_REUSED'), 'keyConflict'],
    [new ApiError(400, 'VALIDATION_FAILED'), 'invalid'],
    [new ApiError(401, 'MFA_REQUIRED'), 'mfaRequired'],
    [new ApiError(403, 'FORBIDDEN'), 'forbidden'],
    [new ApiError(404, 'NOT_FOUND'), 'gone'],
    [new ApiError(429, 'RATE_LIMITED'), 'rateLimited'],
    [new ApiError(500, 'INTERNAL'), 'failed'],
    [new TypeError('Failed to fetch'), 'network'],
    [new Error('boom'), 'failed'],
  ])('%s maps to %s', (error, expected) => {
    expect(classifyPipelineFailure(error)).toBe(expected);
  });
});

describe('onBehalfNoticeActive', () => {
  it.each([
    ['2026-12-21T09:00:00Z', '2026-12-21T10:00:00Z', true],
    ['2026-12-21T09:00:00Z', '2026-12-24T21:59:59Z', true],
    ['2026-12-21T09:00:00Z', '2026-12-24T22:00:00Z', false],
    ['2026-12-21T22:30:00Z', '2026-12-25T21:59:59Z', true],
    ['2026-12-21T22:30:00Z', '2026-12-25T22:00:00Z', false],
    ['2026-10-23T09:00:00Z', '2026-10-26T21:59:59Z', true],
    ['2026-10-23T09:00:00Z', '2026-10-26T22:00:00Z', false],
  ])('decided %s, now %s gives %s', (decidedAt, now, expected) => {
    expect(onBehalfNoticeActive(decidedAt, new Date(now))).toBe(expected);
  });
});

describe('pipelineRequest', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const send = {
    'start-screening': () =>
      pipelineRequest(
        ID,
        'start',
        { expectedVersion: 1, scheduledAt: '2026-11-16T09:00:00.000Z' },
        'key-1',
        () => true,
      ),
    'submit-to-tl': () =>
      pipelineRequest(
        ID,
        'submit',
        { expectedVersion: 1, screeningNotes: 'a', tlSummary: 'b' },
        'key-1',
        () => true,
      ),
    'tl-accept': () =>
      pipelineRequest(
        ID,
        'accept',
        { expectedVersion: 1 },
        'key-1',
        () => true,
      ),
    'tl-decline': () =>
      pipelineRequest(
        ID,
        'decline',
        { expectedVersion: 1, reasonCode: 'OTHER' },
        'key-1',
        () => true,
      ),
    'move-back': () =>
      pipelineRequest(
        ID,
        'moveBack',
        { expectedVersion: 1, comment: 'a' },
        'key-1',
        () => true,
      ),
  };

  it.each(Object.keys(send))('posts to %s with the key', async (path) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        id: ID,
        candidateId: '00000000-0000-4000-8000-000000000002',
        vacancyId: '00000000-0000-4000-8000-000000000003',
        verticalId: '00000000-0000-4000-8000-000000000004',
        positionId: null,
        stage: 'IN_WORK',
        ownerId: '00000000-0000-4000-8000-000000000005',
        sourcerId: '00000000-0000-4000-8000-000000000005',
        sourceType: 'DIRECT',
        version: 2,
        stageEnteredAt: '2026-11-20T08:00:00.000Z',
        createdAt: '2026-11-20T08:00:00.000Z',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await send[path as keyof typeof send]();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(`/api/v1/applications/${ID}/${path}`);
    expect(new Headers(init?.headers).get('Idempotency-Key')).toBe('key-1');
  });

  it('sends nothing once the operation is retired', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      pipelineRequest(
        '00000000-0000-4000-8000-000000000001',
        'accept',
        { expectedVersion: 1 },
        'key',
        () => false,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('submit contract', () => {
  const body = {
    expectedVersion: 1,
    screeningNotes: 'Нотатки',
    tlSummary: 'Підсумок',
  };

  it('accepts a 500 character summary and refuses 501', () => {
    expect(
      submitToTeamLeadSchema.safeParse({ ...body, tlSummary: 'а'.repeat(500) })
        .success,
    ).toBe(true);
    expect(
      submitToTeamLeadSchema.safeParse({ ...body, tlSummary: 'а'.repeat(501) })
        .success,
    ).toBe(false);
  });

  it('keeps 2000 characters for the notes', () => {
    expect(
      submitToTeamLeadSchema.safeParse({
        ...body,
        screeningNotes: 'а'.repeat(2000),
      }).success,
    ).toBe(true);
    expect(
      submitToTeamLeadSchema.safeParse({
        ...body,
        screeningNotes: 'а'.repeat(2001),
      }).success,
    ).toBe(false);
  });
});

describe('card contract', () => {
  const base = {
    id: '00000000-0000-4000-8000-000000000001',
    version: 2,
    canReject: false,
    canWithdraw: false,
    canReactivate: false,
    canManageInterview: false,
    stage: 'SUBMITTED_TO_TL',
    subState: 'TL_ACCEPTED',
    onBehalf: true,
    meetLinkStored: true,
    actions: [],
    reachedStage: 'SUBMITTED_TO_TL',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: {
      id: '00000000-0000-4000-8000-000000000002',
      number: 'V-0001',
      title: 'Вакансія',
    },
    owner: {
      id: '00000000-0000-4000-8000-000000000003',
      fullName: 'Відповідальний',
      isActive: true,
    },
  };

  it('carries the decision time and still parses without it', () => {
    expect(
      candidateCardApplicationSchema.parse({
        ...base,
        decidedAt: '2026-12-21T09:00:00.000Z',
      }).decidedAt,
    ).toBe('2026-12-21T09:00:00.000Z');
    expect(
      candidateCardApplicationSchema.parse(base).decidedAt,
    ).toBeUndefined();
  });
});
