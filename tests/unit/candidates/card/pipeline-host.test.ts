import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, createRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import CandidatePipelineHost from '@/components/candidates/candidate-pipeline-host';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';

const Dialog = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/components/interviews/interview-dialog-host', () => ({
  default: (props: object) =>
    createElement(Dialog.current as () => null, props),
}));
vi.mock('@/components/applications/pipeline-dialog', () => ({
  default: (Dialog.current = ({
    onDone,
    onCloseAutoFocus,
  }: {
    onDone: () => void;
    onCloseAutoFocus: (event: Event) => void;
  }) =>
    createElement(
      'div',
      null,
      createElement(
        'button',
        { onClick: () => onCloseAutoFocus(new Event('close')) },
        'cancel',
      ),
      createElement(
        'button',
        {
          onClick: () => {
            onDone();
            onCloseAutoFocus(new Event('close'));
          },
        },
        'success',
      ),
    )),
}));

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const onMessage = vi.fn<() => void>();

function mount(kind: 'start' | 'submit' | 'changeTime' = 'start') {
  onMessage.mockReset();
  const card = document.createElement('div');
  card.innerHTML =
    '<div data-pipeline-status="" tabindex="-1"><button data-card-action="start">start</button><button data-card-action="changeTime">change</button><span data-card-more><button>more</button></span></div>';
  document.body.append(card);
  const root = createRef<HTMLDivElement>();
  root.current = card;
  render(
    createElement(CandidatePipelineHost, {
      opening: {
        kind,
        onBehalf: false,
        applicationId: '00000000-0000-4000-8000-000000000011',
        version: 1,
        token: 'token',
      },
      candidate: { id: 'candidate', fullName: 'Ігор Тестовий' },
      application: candidateCardApplicationSchema.parse({
        id: '00000000-0000-4000-8000-000000000011',
        version: 1,
        canReject: false,
        canWithdraw: false,
        canReactivate: false,
        canManageInterview: false,
        subState: null,
        meetLinkStored: false,
        onBehalf: false,
        actions: [],
        stage: 'NEW',
        reachedStage: 'NEW',
        stageEnteredAt: '2026-11-01T09:00:00.000Z',
        closedAt: null,
        vacancy: {
          id: '00000000-0000-4000-8000-000000000012',
          number: 'V-0001',
          title: 'Вакансія',
        },
        owner: {
          id: '00000000-0000-4000-8000-000000000001',
          fullName: 'Відповідальний',
          isActive: true,
        },
      }),
      capture: () => ({ isCurrent: () => true }),
      root,
      onClose: () => undefined,
      onMessage,
    }),
  );
  return card;
}

it('returns the focus to the primary button after cancel', () => {
  const card = mount();
  fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
  expect(document.activeElement).toBe(
    card.querySelector('[data-card-action="start"]'),
  );
});

it('returns the focus to the primary change button, not to the menu', () => {
  const card = mount('changeTime');
  fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
  expect(document.activeElement).toBe(
    card.querySelector('[data-card-action="changeTime"]'),
  );
});

it('moves the focus to the status block after success', () => {
  const card = mount();
  fireEvent.click(screen.getByRole('button', { name: 'success' }));
  expect(document.activeElement).toBe(
    card.querySelector('[data-pipeline-status]'),
  );
});

it.each([
  ['start', 'success', 1],
  ['start', 'cancel', 0],
  ['submit', 'success', 0],
] as const)('reports a started screening: %s %s', (kind, button, calls) => {
  mount(kind);
  fireEvent.click(screen.getByRole('button', { name: button }));
  expect(onMessage).toHaveBeenCalledTimes(calls);
});
