import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateApplicationSelector } from '@/components/candidates/candidate-application-selector';
import { CandidateReadonlyStepper } from '@/components/candidates/candidate-readonly-stepper';
import { STEPPER_STAGES } from '@/lib/candidate-card-view';
import { APPLICATION_STAGES } from '@/lib/candidate-options';
import {
  candidateCardApplicationSchema,
  type CandidateCard,
} from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

type Application = CandidateCard['applications'][number];

const copy = messages.candidates;
const OWNER = '00000000-0000-4000-8000-000000000001';
const FIRST = '10000000-0000-4000-8000-000000000001';
const SECOND = '10000000-0000-4000-8000-000000000002';
const HIDDEN = '10000000-0000-4000-8000-0000000000ff';

function application(
  id: string,
  overrides: Record<string, unknown> = {},
): Application {
  return candidateCardApplicationSchema.parse({
    id,
    stage: 'IN_WORK',
    reachedStage: 'IN_WORK',
    version: 1,
    canReject: false,
    canWithdraw: false,
    canReactivate: false,
    canManageInterview: false,
    subState: null,
    meetLinkStored: false,
    onBehalf: false,
    actions: [],
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id: OWNER, number: 'V-0001', title: 'Перша вакансія' },
    owner: { id: OWNER, fullName: 'Тестовий відповідальний', isActive: true },
    ...overrides,
  });
}

function tree(children: ReactNode) {
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: { candidates: copy, common: messages.common },
    children,
  });
}

function mountStepper(value: Application) {
  return render(
    tree(createElement(CandidateReadonlyStepper, { application: value })),
  );
}

function facts(container: HTMLElement, view: string) {
  return [...container.querySelectorAll(`[data-view="${view}"] > li`)].map(
    (item) => ({
      stage: item.getAttribute('data-stage'),
      state: item.getAttribute('data-state'),
      text: item.textContent,
    }),
  );
}

afterEach(cleanup);

const two = [
  application(FIRST),
  application(SECOND, {
    stage: 'OFFER',
    reachedStage: 'OFFER',
    vacancy: { id: OWNER, number: 'V-0002', title: 'Друга вакансія' },
  }),
];

describe('application selector [CAND-04-2]', () => {
  it.each([[[]], [[application(FIRST)]]])(
    'renders nothing for %# visible applications',
    (applications) => {
      const { container } = render(
        tree(
          createElement(CandidateApplicationSelector, {
            applications,
            onSelect: vi.fn(),
          }),
        ),
      );
      expect(container.innerHTML).toBe('');
    },
  );

  it('lists every visible application with its stage and selects the requested one', () => {
    render(
      tree(
        createElement(CandidateApplicationSelector, {
          applications: two,
          requested: SECOND,
          onSelect: vi.fn(),
        }),
      ),
    );
    const select = screen.getByRole<HTMLSelectElement>('combobox', {
      name: copy.card.application,
    });
    expect([...select.options].map((option) => option.text)).toEqual([
      'V-0001 · Перша вакансія · В роботі',
      'V-0002 · Друга вакансія · Офер',
    ]);
    expect(select.value).toBe(SECOND);
  });

  it('labels an application passed to the next Team Lead [ROUTE-03, D188]', () => {
    render(
      tree(
        createElement(CandidateApplicationSelector, {
          applications: [
            application(FIRST, { stage: 'REJECTED', passedOn: true }),
            two[1]!,
          ],
          onSelect: vi.fn(),
        }),
      ),
    );
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', {
        name: copy.card.application,
      }).options[0]!.text,
    ).toBe(`V-0001 · Перша вакансія · ${copy.card.passedOn}`);
  });

  it.each([
    ['a hidden id', HIDDEN],
    ['a malformed id', 'not-a-uuid'],
    ['a repeated parameter', [FIRST, SECOND]],
    ['an absent id', undefined],
    ['a null id', null],
  ])(
    'falls back to the first application for %s without acknowledging it',
    (_name, requested) => {
      const { container } = render(
        tree(
          createElement(CandidateApplicationSelector, {
            applications: two,
            requested,
            onSelect: vi.fn(),
          }),
        ),
      );
      expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe(FIRST);
      for (const value of [HIDDEN, 'not-a-uuid'])
        expect(container.innerHTML).not.toContain(value);
      expect(
        container.querySelectorAll('[role="alert"], [aria-live]'),
      ).toHaveLength(0);
    },
  );

  it('reports a keyboard selection through the callback and keeps the control reachable', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(
      tree(
        createElement(CandidateApplicationSelector, {
          applications: two,
          requested: FIRST,
          onSelect,
        }),
      ),
    );
    await user.tab();
    const select = screen.getByRole('combobox');
    expect(document.activeElement).toBe(select);
    await user.selectOptions(select, SECOND);
    expect(onSelect).toHaveBeenCalledWith(SECOND);
  });

  it('offers at most 100 applications', () => {
    const many = Array.from({ length: 101 }, (_, index) =>
      application(`10000000-0000-4000-8000-${String(index).padStart(12, '0')}`),
    );
    render(
      tree(
        createElement(CandidateApplicationSelector, {
          applications: many,
          onSelect: vi.fn(),
        }),
      ),
    );
    expect(screen.getAllByRole('option')).toHaveLength(100);
  });
});

describe('read-only stepper [CAND-04-2, HIST-02]', () => {
  it.each(STEPPER_STAGES.map((stage, index) => ({ stage, index })))(
    'marks $stage as the only current step',
    ({ stage, index }) => {
      const { container } = mountStepper(
        application(FIRST, {
          stage,
          reachedStage: stage,
          ...(stage === 'PROBATION'
            ? { probation: { day: 35, length: 90, daysLeft: 55 } }
            : {}),
        }),
      );
      const states = facts(container, 'full').map((item) => item.state);
      expect(states).toEqual(
        STEPPER_STAGES.map((_, position) =>
          position < index
            ? 'done'
            : position === index
              ? 'current'
              : 'upcoming',
        ),
      );
      expect(
        container.querySelectorAll('[data-view="full"] [aria-current="step"]'),
      ).toHaveLength(1);
      expect(container.querySelector('[data-slot="stage-chip"]')).toBeNull();
    },
  );

  it('shows the supplied probation day only on the probation step', () => {
    const { container } = mountStepper(
      application(FIRST, {
        stage: 'PROBATION',
        reachedStage: 'PROBATION',
        probation: { day: 35, length: 90, daysLeft: 55 },
      }),
    );
    expect(screen.getAllByText('День 35 з 90')).toHaveLength(3);
    const probationItem = container.querySelector(
      '[data-view="full"] [data-stage="PROBATION"]',
    );
    expect(probationItem?.textContent).toContain('День 35 з 90');
    expect(
      container.querySelector('[data-view="full"] [data-stage="OFFER"]')
        ?.textContent,
    ).not.toContain('День');
  });

  it('does not invent probation facts when none are supplied or the stage differs', () => {
    const { container: bare } = mountStepper(
      application(FIRST, { stage: 'PROBATION', reachedStage: 'PROBATION' }),
    );
    expect(bare.textContent).not.toContain('День');
    cleanup();
    const { container: failed } = mountStepper(
      application(FIRST, {
        stage: 'PROBATION_FAILED',
        reachedStage: 'PROBATION',
        probation: { day: 35, length: 90, daysLeft: 55 },
      }),
    );
    expect(failed.textContent).not.toContain('День');
  });

  it.each([
    { stage: 'REJECTED', reached: 'POLYGRAPH', label: copy.stages.REJECTED },
    { stage: 'WITHDRAWN', reached: 'NEW', label: copy.stages.WITHDRAWN },
    {
      stage: 'PROBATION_FAILED',
      reached: 'PROBATION',
      label: copy.stages.PROBATION_FAILED,
    },
  ])(
    'shows $stage closed at the furthest reached stage with later steps not reached',
    ({ stage, reached, label }) => {
      const { container } = mountStepper(
        application(FIRST, { stage, reachedStage: reached }),
      );
      const full = facts(container, 'full');
      const reachedIndex = STEPPER_STAGES.findIndex((item) => item === reached);
      expect(full.map((item) => item.state)).toEqual(
        STEPPER_STAGES.map((_, position) =>
          position < reachedIndex
            ? 'done'
            : position === reachedIndex
              ? 'closed'
              : 'skipped',
        ),
      );
      const chip = container.querySelector('[data-slot="stage-chip"]');
      expect(chip?.getAttribute('data-stage')).toBe(stage);
      expect(chip?.textContent).toBe(label);
      expect(
        container
          .querySelector('[data-view="full"] [aria-current="step"]')
          ?.getAttribute('data-stage'),
      ).toBe(reached);
    },
  );

  it('titles a failed probation without inventing a reason', () => {
    const { container } = mountStepper(
      application(FIRST, {
        stage: 'PROBATION_FAILED',
        reachedStage: 'PROBATION',
      }),
    );
    expect(
      container
        .querySelector('[data-slot="stage-chip"]')
        ?.getAttribute('title'),
    ).toBe(copy.stageTitles.PROBATION_FAILED);
    expect(container.textContent).not.toMatch(/\d{2}\.\d{2}/);
  });

  it('renders a closed application whose reached stage is outside the stepper as not reached', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'REJECTED', reachedStage: 'REJECTED' }),
    );
    expect(
      facts(container, 'full').every((item) => item.state === 'skipped'),
    ).toBe(true);
    expect(container.querySelector('[aria-current="step"]')).toBeNull();
  });

  it.each(APPLICATION_STAGES)(
    'gives the desktop, compact and screen-reader views the same facts for %s',
    (stage) => {
      const { container } = mountStepper(
        application(FIRST, {
          stage,
          reachedStage: stage === 'REJECTED' ? 'OFFER' : stage,
          ...(stage === 'PROBATION'
            ? { probation: { day: 35, length: 90, daysLeft: 55 } }
            : {}),
        }),
      );
      const full = facts(container, 'full');
      const complete = facts(container, 'complete');
      const compact = facts(container, 'compact');
      expect(complete).toEqual(full);
      expect(compact.length).toBe(3);
      const start = full.findIndex((item) => item.stage === compact[0]?.stage);
      expect(full.slice(start, start + 3)).toEqual(compact);
      const focus = full.findIndex((item) =>
        ['current', 'closed'].includes(item.state ?? ''),
      );
      if (focus >= 0)
        expect(compact.map((item) => item.stage)).toContain(full[focus]?.stage);
      expect(
        container
          .querySelector('[data-view="compact"]')
          ?.getAttribute('aria-hidden'),
      ).toBe('true');
    },
  );

  it('keeps the current step with its neighbours in the compact view', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'POLYGRAPH', reachedStage: 'POLYGRAPH' }),
    );
    expect(facts(container, 'compact').map((item) => item.stage)).toEqual([
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
    ]);
  });

  it('exposes the complete stage list with state text to assistive technology', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'OFFER', reachedStage: 'OFFER' }),
    );
    const list = container.querySelector('[data-view="complete"]');
    expect(list?.querySelectorAll('li')).toHaveLength(STEPPER_STAGES.length);
    expect(list?.textContent).not.toContain(copy.card.step.current);
    expect(
      list?.querySelector('[aria-current="step"]')?.getAttribute('data-stage'),
    ).toBe('OFFER');
    expect(list?.textContent).toContain(copy.card.step.done);
    expect(list?.textContent).toContain(copy.card.step.upcoming);
    expect(screen.getByRole('group', { name: copy.card.stepper })).toBeTruthy();
  });

  it('renders no controls or links', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'OFFER', reachedStage: 'OFFER' }),
    );
    expect(
      container.querySelector(
        'a, button, input, select, textarea, [role="button"], [tabindex]',
      ),
    ).toBeNull();
  });
});
