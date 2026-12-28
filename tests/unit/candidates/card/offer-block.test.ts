import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyChanges } from '@/lib/realtime-invalidation';
import { OFFER_ACTIONS } from '@/lib/schemas/offer-read';
import messages from '@/messages/uk.json';
import { copy, id, mount, version, view } from './offer-harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const panel = () =>
  screen.findByRole('region', { name: messages.candidates.stages.OFFER });
const buttonNames = () =>
  screen.queryAllByRole('button').map((button) => button.textContent);

describe('offer block on the candidate card [OFFER-01, OFFER-04, VIS-01]', () => {
  it('loads from the offer route only when the block is shown', async () => {
    const card = mount({
      data: view({ state: 'NONE', versions: [] }),
    });
    await panel();
    expect(card.reads).toEqual([`/api/v1/applications/${id}/offer`]);
  });

  it.each([
    ['NONE', view({ state: 'NONE', versions: [] }), copy.states.NONE],
    [
      'PREPARING',
      view({ state: 'PREPARING', versions: [] }),
      copy.states.PREPARING,
    ],
  ])('shows %s without terms or actions', async (_, data, text) => {
    mount({ data });
    const region = await panel();
    expect(screen.getByRole('status').textContent).toBe(text);
    expect(region.textContent).not.toContain(copy.fields.amount);
    expect(buttonNames()).toEqual([]);
  });

  it('keeps sent versions behind a preparing draft for a limited reader', async () => {
    mount({
      data: view({
        state: 'PREPARING',
        versions: [
          version({ state: 'SUPERSEDED', supersededCause: 'NEW_VERSION' }),
        ],
      }),
    });
    await panel();
    expect(screen.getByRole('status').textContent).toBe(copy.states.PREPARING);
    expect(
      screen.getByText(`Версія 1 · ${copy.states.SUPERSEDED}`),
    ).toBeTruthy();
  });

  it.each([
    ['DRAFT', undefined, copy.states.DRAFT],
    ['SENT', undefined, copy.states.SENT],
    ['ACCEPTED', undefined, copy.states.ACCEPTED],
    ['DECLINED', undefined, copy.states.DECLINED],
    ['EXPIRED', undefined, copy.states.EXPIRED],
    ['SUPERSEDED', 'NEW_VERSION', copy.states.SUPERSEDED],
    ['SUPERSEDED', 'CLOSED', copy.states.CANCELLED],
    ['SUPERSEDED', 'MOVED_BACK', copy.states.CANCELLED],
  ] as const)(
    'shows the terms of a %s version (%s) read-only',
    async (state, supersededCause, label) => {
      mount({
        permissions: [],
        data: view({
          state,
          versions: [
            version({
              state,
              ...(supersededCause ? { supersededCause } : {}),
            }),
          ],
        }),
      });
      const region = await panel();
      expect(screen.getByRole('status').textContent).toBe(label);
      expect(region.textContent?.replace(/\s/g, ' ')).toContain('2 500,00');
      expect(region.textContent).toContain(copy.grossNet.NET);
      expect(region.textContent).toContain(copy.period.MONTH);
      expect(region.textContent).toContain('01.03.2099');
      expect(region.textContent).toContain('Віддалена робота');
      expect(buttonNames()).toEqual([]);
    },
  );

  it('shows the validity date, the confirmed start and the decline for a full reader', async () => {
    mount({
      data: view({
        state: 'DECLINED',
        versions: [
          version({
            state: 'DECLINED',
            letter: {
              letterDate: '2026-12-28',
              validThrough: '2027-01-01',
              signerName: 'Керівник',
            },
            confirmedStartDate: '2099-03-02',
            decline: { reasonCode: 'SALARY_MISMATCH', comment: 'Замало' },
          }),
        ],
      }),
    });
    const region = await panel();
    expect(region.textContent).toContain('Дійсний до 01.01.2027');
    expect(region.textContent).toContain('02.03.2099');
    expect(region.textContent).toContain(copy.declineReasons.SALARY_MISMATCH);
    expect(region.textContent).toContain('Замало');
  });

  it('lists every version with its own state and terms', async () => {
    mount({
      data: view({
        versions: [
          version({ versionNo: 2 }),
          version({
            id: '44444444-4444-4444-8444-444444444444',
            state: 'DECLINED',
          }),
        ],
      }),
    });
    await panel();
    expect(screen.getByText('Версія 2')).toBeTruthy();
    expect(screen.getByText(`Версія 1 · ${copy.states.DECLINED}`)).toBeTruthy();
  });

  it('shows the warnings the server sends', async () => {
    mount({
      data: view({ warnings: ['SALARY_OUTSIDE_RANGE', 'PLACES_TAKEN'] }),
    });
    await panel();
    expect(screen.getByText(copy.warnings.SALARY_OUTSIDE_RANGE)).toBeTruthy();
    expect(screen.getByText(copy.warnings.PLACES_TAKEN)).toBeTruthy();
  });

  it('shows a button for every action the server returns', async () => {
    mount({ data: view({ actions: [...OFFER_ACTIONS] }) });
    await panel();
    expect([...new Set(buttonNames())]).toEqual(
      expect.arrayContaining(
        OFFER_ACTIONS.map((action) => copy.actions[action]),
      ),
    );
  });

  it('shows the load error and retries', async () => {
    const card = mount({ data: null });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(copy.loadError);
    card.serve(view({ state: 'NONE', versions: [] }));
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    expect(await panel()).toBeTruthy();
  });

  it('refetches when an offer_changed event arrives', async () => {
    const card = mount({ data: view({ state: 'NONE', versions: [] }) });
    await panel();
    card.serve(view());
    await applyChanges(card.client, [
      {
        entityType: 'application',
        entityId: id,
        verticalId: id,
        kind: 'offer_changed',
        mutationId: null,
        at: '2026-12-28T09:00:00.000Z',
      },
    ]);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(copy.states.DRAFT),
    );
  });
});
