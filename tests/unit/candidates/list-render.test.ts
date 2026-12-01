// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { CandidatesList } from '@/components/candidates/candidates-list';
import { CandidatesSkeleton } from '@/components/candidates/candidates-skeleton';
import { StageChip } from '@/components/ui/stage-chip';
import {
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from '@/lib/candidate-options';
import {
  candidateListItemSchema,
  type CandidateListItem,
} from '@/lib/schemas/candidate';
import messages from '@/messages/uk.json';

afterEach(cleanup);

const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const APP = '5a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const VACANCY = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OWNER = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const POOL_BADGE = messages.candidates.list.badge.pool;

const item = (
  overrides: Partial<CandidateListItem> = {},
): CandidateListItem => ({
  id: ID,
  publicNo: '1',
  fullName: 'Андрій Мельник',
  currentTitle: 'Медіабаєр',
  currentCompany: 'Adverto',
  owner: { id: OWNER, fullName: 'Оксана Кравець', isActive: true },
  sourceChannel: 'LINKEDIN',
  tags: ['Facebook', 'Арбітраж'],
  applications: [
    {
      id: APP,
      stage: 'IN_WORK',
      vacancy: {
        id: VACANCY,
        number: 'V-0001',
        title: 'Медіабаєр — Facebook',
      },
    },
  ],
  lastActivityAt: '2026-11-19T23:30:00.000Z',
  ...overrides,
});

const renderList = (items: CandidateListItem[]) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: {
        candidates: messages.candidates,
        common: messages.common,
        states: messages.states,
      },
      children: createElement(CandidatesList, { items }),
    }),
  );
const table = () => screen.getByRole('table', { hidden: true });

describe('CandidatesList rows [STORY-CAND-04-1]', () => {
  it('shows name, role at company, chip with vacancy, owner, source, tags and the Kyiv date', () => {
    renderList([item()]);
    const row = within(table()).getAllByRole('row', { hidden: true })[1];
    const text = row?.textContent ?? '';
    expect(text).toContain('Андрій Мельник');
    expect(text).toContain('Медіабаєр · Adverto');
    expect(text).toContain('В роботі');
    expect(text).toContain('V-0001 · Медіабаєр — Facebook');
    expect(text).toContain('Оксана Кравець');
    expect(text).toContain('LinkedIn');
    expect(text).toContain('Арбітраж');
    expect(text).toContain('20.11.2026');
    expect(text).not.toContain('19.11.2026');
  });

  it('exposes the name as the row header and has no link or inert control', () => {
    const { container } = renderList([item()]);
    const header = within(table()).getByRole('rowheader', { hidden: true });
    expect(header.textContent).toContain('Андрій Мельник');
    expect(
      container.querySelector('a, button, [role="button"], [tabindex]'),
    ).toBeNull();
  });

  it('renders «Резерв» only when the API sends status POOL', () => {
    const pool = renderList([item({ status: 'POOL', applications: [] })]);
    expect(pool.container.textContent).toContain(POOL_BADGE);
    cleanup();
    const active = renderList([item({ status: 'ACTIVE' })]);
    expect(active.container.textContent).not.toContain(POOL_BADGE);
  });

  it('says nothing about status for a payload without the key, even with no application', () => {
    const payload = item({ applications: [] });
    expect('status' in payload).toBe(false);
    const { container } = renderList([payload]);
    expect(container.textContent).not.toContain(POOL_BADGE);
    expect(container.textContent).toContain(
      messages.candidates.list.noApplications,
    );
  });

  it('shows the probation marker only from the chip that carries it', () => {
    const base = item().applications[0];
    if (!base) throw new Error('fixture has no application');
    const { container } = renderList([
      item({
        applications: [
          {
            ...base,
            stage: 'PROBATION',
            probation: { day: 35, length: 90, daysLeft: 55 },
          },
        ],
      }),
    ]);
    expect(container.textContent).toContain(
      'Випробувальний · 55 дн. залишилось',
    );
    cleanup();
    const plain = renderList([item()]);
    expect(plain.container.textContent).not.toContain('Випробувальний');
  });

  it('marks an inactive owner', () => {
    const { container } = renderList([
      item({
        owner: { id: OWNER, fullName: 'Оксана Кравець', isActive: false },
      }),
    ]);
    expect(container.textContent).toContain('Оксана Кравець (неактивний)');
  });

  it('collapses extra tags into +N with the full list for assistive technology', () => {
    const { container } = renderList([
      item({ tags: ['a1', 'b2', 'c3', 'd4', 'e5'] }),
    ]);
    const more = Array.from(container.querySelectorAll('li')).find((li) =>
      li.textContent?.startsWith('+2'),
    );
    expect(more?.textContent).toContain('d4, e5');
  });

  it('renders no contact value for any payload, because the contract has none', () => {
    expect(Object.keys(candidateListItemSchema.shape)).not.toEqual(
      expect.arrayContaining(['email', 'phone', 'telegram', 'contacts']),
    );
    const { container } = renderList([item()]);
    expect(
      container.querySelector('a[href^="mailto:"], a[href^="tel:"]'),
    ).toBeNull();
  });

  it('renders text literally', () => {
    const name = '<img src=x onerror=alert(1)> Тест';
    const { container } = renderList([item({ fullName: name })]);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(name);
  });
});

describe('StageChip and copy coverage', () => {
  it('has text and a decorative dot for every stage, and a Ukrainian label for each', () => {
    for (const stage of APPLICATION_STAGES) {
      const label = messages.candidates.stages[stage];
      expect(label).toBeTruthy();
      const { container } = render(createElement(StageChip, { stage, label }));
      const chip = container.querySelector('[data-slot="stage-chip"]');
      expect(chip?.textContent).toBe(label);
      expect(chip?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
      expect(chip?.className).toMatch(
        /bg-stage-[a-z-]+-bg text-stage-[a-z-]+-fg/,
      );
      cleanup();
    }
  });

  it('has a label for every source channel', () => {
    for (const channel of CANDIDATE_SOURCE_CHANNELS)
      expect(messages.candidates.sources[channel]).toBeTruthy();
  });
});

describe('CandidatesSkeleton', () => {
  it('announces loading once and hides the bars from assistive technology', () => {
    const { container } = render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages: { candidates: messages.candidates, states: messages.states },
        children: createElement(CandidatesSkeleton),
      }),
    );
    expect(screen.getAllByRole('status', { hidden: true })).toHaveLength(1);
    expect(
      container.querySelector('[aria-hidden="true"] table thead'),
    ).not.toBeNull();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(8);
  });
});
