import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForceMoveDialog from '@/components/applications/force-move-dialog';
import type { PipelineApplication } from '@/components/applications/pipeline-dialog-types';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  success: vi.fn(),
  failure: null as string | null,
  done: {
    current: undefined as ((result: { stage: string }) => void) | undefined,
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: mocks.success } }));
vi.mock('@/components/applications/use-pipeline-action', () => ({
  usePipelineAction: ({
    onDone,
  }: {
    onDone: (result: { stage: string }) => void;
  }) => {
    mocks.done.current = onDone;
    return { pending: false, failure: mocks.failure, submit: mocks.submit };
  },
}));

const pipeline = messages.applications.pipeline;
const copy = pipeline.forceMove;
const stages = messages.candidates.stages;

const mount = (overrides: Record<string, unknown> = {}) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: candidatesClientMessages(messages),
      children: createElement(ForceMoveDialog, {
        candidate: { id: 'candidate', fullName: 'Олена Коваль' },
        application: {
          id: 'application',
          version: 3,
          stage: 'NEW',
          vacancy: { id: 'vacancy' },
          teamLeadName: 'Василь Тімлід',
          forceTargets: [
            'SUBMITTED_TO_TL',
            'TL_INTERVIEW',
            'POLYGRAPH',
            'OFFER',
          ],
          ...overrides,
        } as unknown as PipelineApplication,
        capture: () => ({ isCurrent: () => true }),
        retire: () => undefined,
        onClose: () => undefined,
        onCloseAutoFocus: () => undefined,
        onDone: () => undefined,
      }),
    }),
  );

const stageField = () =>
  screen.getByRole('combobox', { name: new RegExp(copy.stage) });

const choose = async (stage: keyof typeof stages) => {
  await waitFor(() =>
    expect((stageField() as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.keyDown(stageField(), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: stages[stage] }));
};

const comment = (value: string) =>
  fireEvent.change(
    screen.getByRole('textbox', { name: new RegExp(copy.comment) }),
    { target: { value } },
  );

const confirm = () =>
  fireEvent.click(screen.getByRole('button', { name: copy.confirm }));

const skipped = (...names: (keyof typeof stages)[]) =>
  copy.consequenceSkipped.replace(
    '{stages}',
    names.map((name) => stages[name]).join(', '),
  );

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
});

afterEach(() => {
  cleanup();
  mocks.submit.mockReset();
  mocks.success.mockReset();
  mocks.failure = null;
});

describe('force move dialog [PIPE-02]', () => {
  it('preselects no stage and shows no consequence', () => {
    mount();
    expect(stageField().textContent).toBe(copy.needStage);
    expect(screen.queryByText(copy.consequenceMark)).toBeNull();
    confirm();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('focuses the stage field', async () => {
    mount();
    await waitFor(() => expect(document.activeElement).toBe(stageField()));
  });

  it('requires a comment before it sends', async () => {
    mount();
    await choose('OFFER');
    expect(screen.getByText(pipeline.decline.needComment)).toBeTruthy();
    confirm();
    comment('   ');
    confirm();
    expect(mocks.submit).not.toHaveBeenCalled();
    comment('  Домовились із власником  ');
    confirm();
    expect(mocks.submit).toHaveBeenCalledWith({
      expectedVersion: 3,
      comment: 'Домовились із власником',
      targetStage: 'OFFER',
    });
  });

  it('lists skipped stages, the acceptance and the mark before confirm', async () => {
    mount();
    await choose('OFFER');
    for (const line of [
      pipeline.schedule.consequenceStage.replace('{stage}', stages.OFFER),
      skipped('IN_WORK', 'SUBMITTED_TO_TL', 'TL_INTERVIEW', 'POLYGRAPH'),
      copy.consequenceMark,
      copy.consequenceAccept,
    ])
      expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByText(copy.consequenceAttempt)).toBeNull();
    expect(screen.queryByText(copy.consequenceScreening)).toBeNull();
  });

  it('names the cancelled screening and the new polygraph attempt', async () => {
    mount({ stage: 'IN_WORK', screeningAt: '2026-12-30T10:00:00.000Z' });
    await choose('POLYGRAPH');
    expect(screen.getByText(copy.consequenceScreening)).toBeTruthy();
    expect(screen.getByText(copy.consequenceAttempt)).toBeTruthy();
  });

  it('records no acceptance when it only submits or the decision exists', async () => {
    mount();
    await choose('SUBMITTED_TO_TL');
    expect(screen.queryByText(copy.consequenceAccept)).toBeNull();
    cleanup();
    mount({
      stage: 'SUBMITTED_TO_TL',
      subState: 'AWAITING_SCHEDULE',
      forceTargets: ['OFFER'],
    });
    await choose('OFFER');
    expect(screen.queryByText(copy.consequenceAccept)).toBeNull();
  });

  it('warns that an unfinished polygraph is cancelled', async () => {
    mount({
      stage: 'POLYGRAPH',
      polygraph: { state: 'SCHEDULED', scheduledAt: null },
      forceTargets: ['OFFER'],
    });
    await choose('OFFER');
    expect(
      screen.getByText(messages.applications.polygraph.cancelConsequence),
    ).toBeTruthy();
  });

  it('asks for the interview data only for the interview stage', async () => {
    mount();
    await choose('OFFER');
    expect(screen.queryByText(pipeline.schedule.teamLead)).toBeNull();
    await choose('TL_INTERVIEW');
    expect(screen.getByText('Василь Тімлід')).toBeTruthy();
    comment('Причина');
    confirm();
    expect(mocks.submit).not.toHaveBeenCalled();
    fireEvent.change(
      screen.getByRole('textbox', { name: new RegExp(pipeline.start.meetUrl) }),
      { target: { value: 'https://meet.google.com/abc-defg-hij' } },
    );
    confirm();
    expect(mocks.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        targetStage: 'TL_INTERVIEW',
        meetUrl: 'https://meet.google.com/abc-defg-hij',
        durationMinutes: 45,
        scheduledAt: expect.stringMatching(/Z$/),
      }),
    );
  });

  it('explains the polygraph refusal', () => {
    mocks.failure = 'polygraphRequired';
    mount();
    expect(screen.getByText(pipeline.error.polygraphRequired)).toBeTruthy();
  });

  it('confirms the new stage in a toast', () => {
    mount();
    mocks.done.current?.({ stage: 'OFFER' });
    expect(mocks.success).toHaveBeenCalledWith(
      copy.done.replace('{stage}', stages.OFFER),
    );
  });

  it.each(['SCHEDULED', 'RESCHEDULE_PENDING'])(
    'warns that a %s interview is cancelled',
    async (status) => {
      mount({
        stage: 'TL_INTERVIEW',
        interview: { status },
        forceTargets: ['OFFER'],
      });
      await choose('OFFER');
      expect(
        screen.getByText(pipeline.moveBack.consequenceInterview),
      ).toBeTruthy();
    },
  );

  it('says nothing about a completed interview', async () => {
    mount({
      stage: 'TL_INTERVIEW',
      interview: { status: 'COMPLETED' },
      forceTargets: ['OFFER'],
    });
    await choose('OFFER');
    expect(
      screen.queryByText(pipeline.moveBack.consequenceInterview),
    ).toBeNull();
  });
});
