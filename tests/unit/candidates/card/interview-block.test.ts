import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidatePipelinePanel } from '@/components/candidates/candidate-pipeline-panel';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline;
const ID = '00000000-0000-4000-8000-000000000011';
const ACTOR = '00000000-0000-4000-8000-000000000001';
const MEET = 'https://meet.google.com/abc-defg-hij';

const interview = (patch: object = {}) => ({
  status: 'SCHEDULED',
  scheduledAt: '2030-01-12T13:00:00.000Z',
  durationMinutes: 45,
  meetUrl: MEET,
  result: null,
  completedAt: null,
  recordedOnBehalf: false,
  reschedule: null,
  ...patch,
});

const application = (overrides: Record<string, unknown> = {}) =>
  candidateCardApplicationSchema.parse({
    id: ID,
    version: 3,
    canReject: true,
    canWithdraw: true,
    canReactivate: false,
    canManageInterview: true,
    subState: null,
    meetLinkStored: true,
    onBehalf: false,
    actions: [],
    stage: 'TL_INTERVIEW',
    reachedStage: 'TL_INTERVIEW',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id: ID, number: 'V-0001', title: 'Вакансія' },
    owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
    teamLeadName: 'Василь Мороз',
    interviewAt: '2030-01-12T13:00:00.000Z',
    interview: interview(),
    ...overrides,
  });

const offered = (...codes: string[]) =>
  codes.map((action) => ({
    action,
    to: 'TL_INTERVIEW',
    onBehalf: false,
    undoWindow: null,
  }));

const onClose = vi.fn<(kind: string, reason?: string) => void>();
const onPipeline = vi.fn<(open: unknown) => void>();

function mount(value: ReturnType<typeof application>) {
  return render(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(CandidatePipelinePanel, {
          candidateId: 'abcdefab-abcd-4abc-8abc-abcdefabcdef',
          application: value,
          grants: [],
          messageOpen: false,
          onMessageToggle: () => undefined,
          onReactivate: () => undefined,
          routing: {
            capture: () => ({ isCurrent: () => true }),
            onPick: () => undefined,
            onRouted: () => undefined,
          },
          onPipeline,
          onClose,
        }),
      }),
    }),
  );
}

afterEach(() => {
  cleanup();
  onClose.mockReset();
  onPipeline.mockReset();
});

describe('interview block [PIPE-08, RESCH-01..05]', () => {
  it('shows the time range, the Team Lead and the Meet link', async () => {
    mount(application());
    expect(await screen.findByText('15:00–15:45 · Василь Мороз')).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: copy.interview.join })
        .getAttribute('href'),
    ).toBe(MEET);
  });

  it('shows the request with its slots and comment', async () => {
    mount(
      application({
        interview: interview({
          status: 'RESCHEDULE_PENDING',
          reschedule: {
            status: 'PENDING_RECRUITER',
            slots: ['2030-01-14T09:00:00.000Z'],
            comment: 'Маю планерку',
          },
        }),
        actions: offered(
          'CONFIRM_RESCHEDULE',
          'COUNTER_PROPOSE',
          'INTERVIEW_UPDATE',
        ),
      }),
    );
    expect(await screen.findByText('Маю планерку')).toBeTruthy();
    expect(screen.getByText(copy.interview.pendingReschedule)).toBeTruthy();
    expect(screen.getByText(/14\.01, 11:00/)).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole('button', { name: copy.interview.confirmTime })[0]!,
    );
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'confirmTime',
      onBehalf: false,
    });
    expect(
      screen.queryByRole('button', { name: copy.interview.changeTime }),
    ).toBeNull();
  });

  it('labels the Team Lead answer to a counter-proposal', async () => {
    mount(
      application({
        interview: interview({
          status: 'RESCHEDULE_PENDING',
          reschedule: { status: 'PENDING_TL' },
        }),
        actions: offered('TL_CONFIRM_COUNTER', 'REQUEST_RESCHEDULE'),
      }),
    );
    expect(
      screen.getAllByRole('button', { name: copy.interview.counterTime })
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: copy.interview.requestTime }),
    ).toBeNull();
    expect(screen.queryByText(copy.interview.countered)).toBeNull();
  });

  it.each([
    ['NO_SHOW_CANDIDATE', copy.interview.noShowCandidate],
    ['NO_SHOW_TL', copy.interview.noShowTl],
  ])('says %s in the state line and asks for a new time', (status, line) => {
    mount(
      application({
        interviewAt: undefined,
        interview: interview({ status }),
        actions: offered('INTERVIEW_UPDATE'),
      }),
    );
    expect(screen.getByRole('status').textContent).toBe(line);
    expect(screen.getByText(copy.interview.needsNewTime)).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: copy.interview.join }),
    ).toBeNull();
    expect(
      screen.getAllByRole('button', { name: copy.interview.changeTime }).length,
    ).toBeGreaterThan(0);
  });

  it.each([
    [1, true, false],
    [2, true, true],
    [2, false, false],
  ])(
    'proposes a rejection after %i candidate no-shows (can reject: %s)',
    async (candidateNoShows, canReject, proposed) => {
      mount(
        application({
          canReject,
          candidateNoShows,
          interviewAt: undefined,
          interview: interview({ status: 'NO_SHOW_CANDIDATE' }),
        }),
      );
      if (!proposed) {
        await Promise.resolve();
        expect(screen.queryByText(copy.interview.secondNoShow)).toBeNull();
        return;
      }
      const line = await screen.findByText(copy.interview.secondNoShow);
      fireEvent.click(line.parentElement!.querySelector('button')!);
      expect(onClose).toHaveBeenCalledWith('reject', 'CANDIDATE_UNRESPONSIVE');
    },
  );

  it('shows the result with its feedback', async () => {
    mount(
      application({
        stage: 'REJECTED',
        interviewAt: undefined,
        interview: interview({
          status: 'COMPLETED',
          result: 'PASS',
          completedAt: '2026-12-20T09:00:00.000Z',
          recordedOnBehalf: true,
          feedback: 'Сильний кандидат',
        }),
      }),
    );
    expect(
      await screen.findByText(
        `${messages.candidates.history.events.interviewPassedOnBehalf} · 20.12.2026`,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Сильний кандидат')).toBeTruthy();
  });
});
