import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
    messages: {
      candidates: copy,
      common: messages.common,
      applications: { probation: messages.applications.probation },
    },
    children,
  });
}

function mountStepper(value: Application) {
  return render(
    tree(createElement(CandidateReadonlyStepper, { application: value })),
  );
}

function facts(container: HTMLElement, view: string) {
  const scope =
    view === 'window'
      ? 'compact"] > li:not([data-offscreen])'
      : `${view}"] > li`;
  return [...container.querySelectorAll(`[data-view="${scope}`)].map(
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
            ? {
                probation: {
                  day: 35,
                  length: 90,
                  daysLeft: 55,
                  phase: 'RUNNING',
                },
              }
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
        probation: { day: 35, length: 90, daysLeft: 55, phase: 'RUNNING' },
      }),
    );
    expect(screen.getAllByText('День 35 з 90')).toHaveLength(2);
    const probationItem = container.querySelector(
      '[data-view="full"] [data-stage="PROBATION"]',
    );
    expect(probationItem?.textContent).toContain('День 35 з 90');
    expect(
      container.querySelector('[data-view="full"] [data-stage="OFFER"]')
        ?.textContent,
    ).not.toContain('День');
  });

  it('says the term is over instead of a day past the length', () => {
    const { container } = mountStepper(
      application(FIRST, {
        stage: 'PROBATION',
        reachedStage: 'PROBATION',
        probation: { day: 47, length: 30, daysLeft: 0, phase: 'OVERDUE' },
      }),
    );
    expect(
      screen.getAllByText('Термін минув, чекає підтвердження'),
    ).toHaveLength(2);
    expect(container.textContent).not.toContain('День');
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
        probation: { day: 35, length: 90, daysLeft: 55, phase: 'RUNNING' },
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
            ? {
                probation: {
                  day: 35,
                  length: 90,
                  daysLeft: 55,
                  phase: 'RUNNING',
                },
              }
            : {}),
        }),
      );
      const full = facts(container, 'full');
      const complete = facts(container, 'compact');
      const compact = facts(container, 'window');
      expect(complete).toEqual(full);
      expect(compact.length).toBe(3);
      const start = full.findIndex((item) => item.stage === compact[0]?.stage);
      expect(full.slice(start, start + 3)).toEqual(compact);
      const focus = full.findIndex((item) =>
        ['current', 'closed'].includes(item.state ?? ''),
      );
      if (focus >= 0)
        expect(compact.map((item) => item.stage)).toContain(full[focus]?.stage);
    },
  );

  it('keeps the current step with its neighbours in the compact view', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'POLYGRAPH', reachedStage: 'POLYGRAPH' }),
    );
    expect(facts(container, 'window').map((item) => item.stage)).toEqual([
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
    ]);
  });

  it('exposes the complete stage list with state text to assistive technology', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'OFFER', reachedStage: 'OFFER' }),
    );
    const list = container.querySelector('[data-view="compact"]');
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

describe('stage dates on the stepper [HIST-02, D281]', () => {
  const at = (day: number) => `2026-11-0${day}T09:05:00.000Z`;
  const author = { id: OWNER, fullName: 'Ірина Коваль', isActive: true };
  const entries = [
    { stage: 'NEW', enteredAt: at(1), actor: author },
    { stage: 'IN_WORK', enteredAt: at(2), actor: null },
    {
      stage: 'SUBMITTED_TO_TL',
      enteredAt: at(3),
      actor: { ...author, isActive: false },
    },
  ];

  const item = (container: HTMLElement, stage: string, view = 'full') =>
    container.querySelector(`[data-view="${view}"] [data-stage="${stage}"]`)!;

  it('shows the date and names the author once per passed and current step', () => {
    const { container } = mountStepper(
      application(FIRST, {
        stage: 'SUBMITTED_TO_TL',
        reachedStage: 'SUBMITTED_TO_TL',
        stageEntries: entries,
      }),
    );
    expect(item(container, 'NEW').textContent).toBe(
      `${copy.stages.NEW}${copy.card.step.done}01.11.2026, Ірина Коваль`,
    );
    expect(item(container, 'IN_WORK').textContent).toContain(
      `02.11.2026, ${copy.history.system}`,
    );
    expect(item(container, 'SUBMITTED_TO_TL').textContent).toContain(
      `03.11.2026, Ірина Коваль ${copy.list.inactive}`,
    );
    expect(item(container, 'TL_INTERVIEW').textContent).not.toContain('.2026');
    expect(
      container.querySelectorAll('[data-view="full"] button'),
    ).toHaveLength(3);
  });

  it('keeps focusable dates only on visible steps of the narrow view', () => {
    const { container } = mountStepper(
      application(FIRST, {
        stage: 'SUBMITTED_TO_TL',
        reachedStage: 'SUBMITTED_TO_TL',
        stageEntries: entries,
      }),
    );
    expect(
      item(container, 'NEW', 'compact').querySelector('button'),
    ).toBeNull();
    expect(item(container, 'NEW', 'compact').textContent).toContain(
      '01.11.2026, Ірина Коваль',
    );
    expect(
      item(container, 'IN_WORK', 'compact').querySelector('button'),
    ).not.toBeNull();
    expect(container.querySelector('[aria-hidden="true"] button')).toBeNull();
  });

  it('dates the closed step with the closing', () => {
    const { container } = mountStepper(
      application(FIRST, {
        stage: 'REJECTED',
        reachedStage: 'IN_WORK',
        stageEntries: [
          ...entries.slice(0, 1),
          { stage: 'REJECTED', enteredAt: at(5), actor: author },
        ],
      }),
    );
    expect(item(container, 'IN_WORK').textContent).toContain('05.11.2026');
    expect(
      item(container, 'SUBMITTED_TO_TL').querySelector('button'),
    ).toBeNull();
  });

  it('opens the author with the full date and time on focus, hover and tap, and closes on Escape', async () => {
    const user = userEvent.setup();
    mountStepper(
      application(FIRST, {
        stage: 'NEW',
        reachedStage: 'NEW',
        stageEntries: entries.slice(0, 1),
      }),
    );
    const bubble = () => document.querySelector('[data-stage-author]');
    const [button] = screen.getAllByRole('button', {
      name: '01.11.2026, Ірина Коваль',
    });
    await user.hover(button!);
    await waitFor(() =>
      expect(bubble()?.textContent).toBe('Ірина Коваль01.11.2026, 11:05'),
    );
    await user.unhover(button!);
    await waitFor(() => expect(bubble()).toBeNull());
    await user.pointer({ keys: '[TouchA]', target: button! });
    await waitFor(() => expect(bubble()).not.toBeNull());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(bubble()).toBeNull());
  });

  it('shows no date and no error without stored entries', () => {
    const { container } = mountStepper(
      application(FIRST, { stage: 'OFFER', reachedStage: 'OFFER' }),
    );
    expect(container.querySelector('button')).toBeNull();
  });
});
