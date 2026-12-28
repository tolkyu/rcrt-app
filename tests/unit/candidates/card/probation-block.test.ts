import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/uk.json';
import { json, problem } from './offer-harness';
import { action, copy, mount, running, view } from './probation-harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates/1',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const panel = () =>
  screen.findByRole('region', { name: messages.candidates.stages.PROBATION });
const buttonNames = () =>
  screen.queryAllByRole('button').map((button) => button.textContent);

describe('probation block states [PROB-07]', () => {
  it('shows a skeleton while loading', () => {
    mount({ data: () => new Response(null) });
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.querySelector('.h-32')).toBeTruthy();
  });

  it('shows the load error and reads again on retry', async () => {
    const card = mount({ data: () => problem(500, 'INTERNAL') });
    expect((await screen.findByRole('alert')).textContent).toContain(
      copy.loadError,
    );
    const before = card.reads.length;
    card.serve(view());
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await panel();
    expect(card.reads).toHaveLength(before + 1);
  });

  it('shows the planned first day of an accepted offer', async () => {
    mount();
    await panel();
    expect(screen.getByRole('status').textContent).toBe(
      'Планований перший день: 20.11.2026',
    );
    expect(buttonNames()).toEqual([]);
  });

  it.each([
    [
      ['confirmFirstDay', 'noShow'],
      [copy.actions.confirmFirstDay, copy.actions.noShow],
    ],
    [['noShow'], [copy.actions.noShow]],
    [['pass', 'fail', 'correct'], []],
    [['pass', 'fail', 'correct', 'undo'], []],
    [
      ['confirmFirstDay', 'noShow', 'pass', 'fail', 'correct', 'undo'],
      [copy.actions.confirmFirstDay, copy.actions.noShow],
    ],
  ] as const)('offers exactly the actions %j', async (names, labels) => {
    mount({ data: view({ actions: names.map(action) }) });
    await panel();
    expect(buttonNames()).toEqual(labels);
  });

  it('keeps the phone layout: full-width column, 44 px targets', async () => {
    mount({ data: view({ actions: [action('confirmFirstDay')] }) });
    await panel();
    const button = screen.getByRole('button');
    expect(button.className).toContain('min-h-11');
    expect(button.parentElement?.className).toContain('flex-col');
    expect(button.parentElement?.className).toContain('md:flex-row');
  });

  it.each([
    [['confirmFirstDay'], true],
    [['noShow'], false],
  ] as const)('warns about taken places for %j: %s', async (names, shown) => {
    mount({
      data: view({ placesTaken: true, actions: names.map(action) }),
    });
    await panel();
    expect(Boolean(screen.queryByText(copy.placesTaken))).toBe(shown);
  });

  it.each([
    [
      { day: 35, length: 90, daysLeft: 55, phase: 'RUNNING' },
      'День 35 з 90',
      'Залишилось 55 дн.',
      '35',
    ],
    [
      { day: 90, length: 90, daysLeft: 0, phase: 'LAST_DAY' },
      'День 90 з 90',
      copy.lastDay,
      '90',
    ],
    [
      { day: 95, length: 90, daysLeft: 0, phase: 'OVERDUE' },
      copy.overdue,
      null,
      '90',
    ],
  ] as const)('shows the progress %j', async (progress, text, left, now) => {
    mount({
      stage: 'PROBATION',
      data: view({ probation: running({ progress }) }),
    });
    const region = await panel();
    expect(screen.getByRole('status').textContent).toBe(text);
    const bar = screen.getByRole('progressbar', {
      name: messages.candidates.stages.PROBATION,
    });
    expect(bar.getAttribute('aria-valuetext')).toBe(text);
    expect(bar.getAttribute('aria-valuenow')).toBe(now);
    if (left) expect(region.textContent).toContain(left);
    expect(region.textContent).toContain('01.11.2026');
    expect(region.textContent).toContain('29.01.2027');
  });

  it.each([
    ['2027-01-29', copy.states.passed, '29.01.2027'],
    ['2026-12-12', copy.states.passedEarly, '12.12.2026'],
  ])('shows a pass on %s', async (actualEndDate, text, shown) => {
    mount({
      stage: 'PROBATION_PASSED',
      data: view({
        probation: running({
          status: 'PASSED',
          actualEndDate,
          progress: null,
        }),
      }),
    });
    const region = await panel();
    expect(screen.getByRole('status').textContent).toBe(text);
    expect(region.textContent).toContain(shown);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('shows the reason and comment of a failure', async () => {
    mount({
      stage: 'PROBATION_FAILED',
      data: view({
        probation: running({
          status: 'FAILED',
          actualEndDate: '2026-11-21',
          progress: null,
        }),
        reason: { code: 'PROBATION_DISCIPLINE', label: 'Порушення дисципліни' },
        comment: 'Запізнення',
      }),
    });
    const region = await panel();
    expect(screen.getByRole('status').textContent).toBe(copy.states.failed);
    expect(region.textContent).toContain('Порушення дисципліни');
    expect(region.textContent).toContain('Запізнення');
    expect(region.textContent).toContain('21.11.2026');
  });

  it('shows the no-show reason and comment', async () => {
    mount({
      stage: 'REJECTED',
      data: view({
        reason: { code: 'FIRST_DAY_NO_SHOW', label: 'Не вийшов на роботу' },
        comment: 'Не відповідає',
      }),
    });
    const region = await panel();
    expect(screen.getByRole('status').textContent).toBe('Не вийшов на роботу');
    expect(region.textContent).toContain('Не відповідає');
  });

  it.each([
    ['REJECTED', view()],
    ['PROBATION_PASSED', view({ plannedFirstDay: null })],
  ])('is absent at %s without a probation record', async (stage, data) => {
    const card = mount({ stage, data });
    await waitFor(() => expect(card.reads).toHaveLength(1));
    await waitFor(() => expect(document.querySelector('.h-32')).toBeNull());
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('reads the probation of this application', async () => {
    const card = mount({ data: () => json(view()) });
    await panel();
    expect(card.reads[0]).toMatch(/\/applications\/[^/]+\/probation$/);
  });
});
