import { act, cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MoveBackDialog from '@/components/applications/move-back-dialog';
import type { PipelineApplication } from '@/components/applications/pipeline-dialog-types';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  success: vi.fn(),
  done: { current: () => undefined as void },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: mocks.success } }));
vi.mock('@/components/applications/use-pipeline-action', () => ({
  usePipelineAction: ({ onDone }: { onDone: () => void }) => {
    mocks.done.current = onDone;
    return { pending: false, failure: null, submit: vi.fn() };
  },
}));

const copy = messages.applications.pipeline;
const stages = messages.candidates.stages;

const mount = (
  stage: keyof typeof stages,
  losesAccess: boolean,
  polygraph?: PipelineApplication['polygraph'],
  offer?: string,
) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: candidatesClientMessages(messages),
      children: createElement(MoveBackDialog, {
        candidate: { id: 'candidate', fullName: 'Олена Коваль' },
        application: {
          id: 'application',
          version: 3,
          stage,
          vacancy: { id: 'vacancy' },
          polygraph,
          ...(offer ? { offerState: { state: offer } } : {}),
          actions: [{ action: 'MOVE_BACK', losesAccess }],
        } as unknown as PipelineApplication,
        capture: () => ({ isCurrent: () => true }),
        retire: () => undefined,
        onClose: () => undefined,
        onCloseAutoFocus: () => undefined,
        onDone: () => undefined,
      }),
    }),
  );

const titled = (stage: keyof typeof stages) =>
  `${copy.menu.moveBackTo.replace('{stage}', stages[stage])}?`;

const changed = (from: keyof typeof stages, to: keyof typeof stages) =>
  messages.candidates.history.events.stageChanged
    .replace('{from}', stages[from])
    .replace('{to}', stages[to]);

afterEach(() => {
  cleanup();
  mocks.push.mockReset();
  mocks.success.mockReset();
});

describe('move back dialog by source stage', () => {
  it.each([
    ['DRAFT', true],
    ['PREPARING', true],
    ['SENT', true],
    ['ACCEPTED', true],
    ['DECLINED', true],
    ['EXPIRED', true],
    ['SUPERSEDED', false],
    ['NONE', false],
  ])('warns about a %s offer: %s [PIPE-06]', (state, warned) => {
    mount('OFFER', false, undefined, state);
    expect(screen.queryByText(copy.moveBack.consequenceOffer) !== null).toBe(
      warned,
    );
    expect(screen.getByText(copy.moveBack.consequenceAttempt)).toBeTruthy();
  });

  it.each([
    [
      'SUBMITTED_TO_TL',
      'IN_WORK',
      [copy.moveBack.consequenceStage, copy.moveBack.consequenceDecision],
    ],
    ['TL_INTERVIEW', 'SUBMITTED_TO_TL', [copy.moveBack.consequenceInterview]],
    ['POLYGRAPH', 'TL_INTERVIEW', [copy.moveBack.consequenceResult]],
    ['OFFER', 'POLYGRAPH', [copy.moveBack.consequenceAttempt]],
  ] as const)('%s goes to %s', (from, to, lines) => {
    mount(from, false);
    expect(screen.getByRole('heading').textContent).toBe(titled(to));
    for (const line of lines) expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByText(copy.moveBack.consequenceAccess)).toBeNull();
    act(() => mocks.done.current());
    expect(mocks.success).toHaveBeenCalledWith(
      from === 'SUBMITTED_TO_TL' ? copy.moveBack.done : changed(from, to),
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('keeps the Team Lead decision wording out of a move back from the offer', () => {
    mount('OFFER', false);
    expect(screen.queryByText(copy.moveBack.consequenceDecision)).toBeNull();
    expect(screen.queryByText(copy.moveBack.consequenceStage)).toBeNull();
  });

  it('warns and leaves the card when the viewer loses access', () => {
    mount('POLYGRAPH', true);
    expect(screen.getByText(copy.moveBack.consequenceAccess)).toBeTruthy();
    act(() => mocks.done.current());
    expect(mocks.push).toHaveBeenCalledWith('/candidates');
  });

  const unfinished = messages.applications.polygraph.cancelConsequence;

  it.each([
    'UNASSIGNED',
    'ASSIGNED',
    'SCHEDULED',
    'AWAITING_RESULT',
    'NEEDS_NEW_TIME',
    'AWAITING_REVIEW',
    'RETURNED',
  ] as const)('says that a %s polygraph will be cancelled', (state) => {
    mount('POLYGRAPH', false, { state, scheduledAt: null });
    expect(screen.getByText(unfinished)).toBeTruthy();
  });

  it.each(['DECIDED', 'CANCELLED'] as const)(
    'says nothing about a %s polygraph',
    (state) => {
      mount('POLYGRAPH', false, { state, scheduledAt: null });
      expect(screen.queryByText(unfinished)).toBeNull();
    },
  );

  it('says nothing without an attempt', () => {
    mount('POLYGRAPH', false);
    expect(screen.queryByText(unfinished)).toBeNull();
  });
});
