import { focusManager } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SubmitPositionDialog from '@/components/applications/submit-position-dialog';
import '@/components/ui/combobox-popup';
import '@/lib/schemas/application';
import '@/lib/schemas/position';
import '@/lib/schemas/routing-submit';
import messages from '@/messages/uk.json';
import {
  json,
  mountTeam,
  problem,
  VERTICAL_ID,
} from '../../../support/team-harness';

vi.setConfig({ testTimeout: 30_000 });

const t = messages.applications.submitPosition;
const routing = messages.applications.routing;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CANDIDATE = {
  id: uuid(700),
  fullName: 'Андрій Мельник',
  verticalId: VERTICAL_ID,
};
const POSITION = uuid(10);
const choice = (n: number) => ({
  vacancyId: uuid(n),
  number: `V-${String(n).padStart(4, '0')}`,
  title: 'Медіабаєр',
  teamLeadName: 'Василь Мороз',
});
const created = {
  id: uuid(500),
  candidateId: CANDIDATE.id,
  vacancyId: uuid(1),
  verticalId: VERTICAL_ID,
  positionId: POSITION,
  stage: 'NEW',
  ownerId: uuid(900),
  sourcerId: uuid(900),
  sourceType: 'POSITION',
  version: 1,
  stageEnteredAt: '2026-11-20T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
};

let bodies: unknown[];
let positionReads: number;
let keys: (string | null)[];
let onPreview: () => Response;
let onSubmit: () => Response;
const onSubmitted = vi.fn();

beforeEach(() => {
  bodies = [];
  positionReads = 0;
  keys = [];
  onPreview = () => json({ choice: choice(1), warnings: [] });
  onSubmit = () => json(created, 201);
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const path = String(input).replace(/^\/api\/v1/, '');
      if (path.startsWith('/positions?')) positionReads += 1;
      if (path.startsWith('/positions?'))
        return Promise.resolve(
          json({
            items: [
              {
                id: POSITION,
                verticalId: VERTICAL_ID,
                name: 'Медіабаєр — Facebook',
                isActive: true,
                version: 1,
                createdAt: '2026-11-20T08:00:00.000Z',
                openVacanciesCount: null,
              },
            ],
          }),
        );
      if (path.startsWith('/applications/routing-preview'))
        return Promise.resolve(onPreview());
      if (path === '/applications/submit-to-position') {
        bodies.push(JSON.parse(String(init?.body)));
        keys.push(new Headers(init?.headers).get('idempotency-key'));
        return new Promise<Response>((resolve) => resolve(onSubmit()));
      }
      return Promise.resolve(problem(500, 'INTERNAL'));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function open() {
  mountTeam(
    createElement(SubmitPositionDialog, {
      candidate: CANDIDATE,
      onClose: vi.fn(),
      onSubmitted,
    }),
  );
  const field = await screen.findByRole('combobox');
  await waitFor(() => expect(document.activeElement).toBe(field));
}
const confirm = () => screen.getByRole('button', { name: t.title });
const pickPosition = async () => {
  await userEvent.click(screen.getByRole('combobox'));
  await userEvent.click(
    await screen.findByRole('option', { name: 'Медіабаєр — Facebook' }),
  );
};
const preview = (n: number) =>
  t.preview
    .replace('{number}', choice(n).number)
    .replace('{title}', choice(n).title)
    .replace('{name}', choice(n).teamLeadName);

describe('submit to a position [ROUTE-02, D216]', () => {
  it('blocks the confirm until a position gives a choice, then sends the shown vacancy', async () => {
    await open();
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    await pickPosition();
    await screen.findByText(preview(1));
    await userEvent.click(confirm());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(created.id));
    expect(bodies).toEqual([
      {
        candidateId: CANDIDATE.id,
        positionId: POSITION,
        expectedVacancyId: uuid(1),
      },
    ]);
  });

  it('keeps the confirm blocked when nothing is eligible', async () => {
    onPreview = () => json({ choice: null, warnings: [] });
    await open();
    await pickPosition();
    await screen.findByText(routing.noVacancy);
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });

  it('says that the candidate is already in work in the group', async () => {
    onPreview = () => problem(409, 'ACTIVE_APPLICATION_IN_GROUP');
    await open();
    await pickPosition();
    await screen.findByText(t.inGroup);
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });

  it('shows both warnings after the first press and acknowledges them on the second', async () => {
    onSubmit = () =>
      json(
        {
          code: 'TL_REJECTED_RECENTLY',
          errors: [],
          details: {
            pending: 'TL_REJECTED_RECENTLY,ACTIVE_IN_OTHER_GROUP',
            rejectedOn: '2026-10-02',
          },
        },
        409,
      );
    await open();
    await pickPosition();
    await screen.findByText(preview(1));
    await userEvent.click(confirm());
    await screen.findByText(
      routing.rejectedRecently.replace('{date}', '02.10.2026'),
    );
    expect(screen.getByText(routing.activeElsewhere)).toBeTruthy();
    expect(confirm().getAttribute('aria-describedby')).toBe(
      screen.getByRole('alert').id,
    );
    onSubmit = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(bodies[1]).toMatchObject({
      acknowledged: ['TL_REJECTED_RECENTLY', 'ACTIVE_IN_OTHER_GROUP'],
    });
  });

  it('shows the new choice when the order changed', async () => {
    onSubmit = () => problem(409, 'ROUTING_CHOICE_CHANGED');
    await open();
    await pickPosition();
    await screen.findByText(preview(1));
    onPreview = () => json({ choice: choice(2), warnings: [] });
    await userEvent.click(confirm());
    await screen.findByText(routing.choiceChanged);
    await screen.findByText(preview(2));
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
  });

  it('does not carry a confirmation over to another vacancy', async () => {
    onSubmit = () => problem(409, 'ACTIVE_IN_OTHER_GROUP');
    await open();
    await pickPosition();
    await screen.findByText(preview(1));
    await userEvent.click(confirm());
    await screen.findByText(routing.activeElsewhere);
    onPreview = () => json({ choice: choice(2), warnings: [] });
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await screen.findByText(preview(2));
    expect(screen.queryByText(routing.activeElsewhere)).toBeNull();
    onSubmit = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(bodies[1]).not.toHaveProperty('acknowledged');
    expect(bodies[1]).toMatchObject({ expectedVacancyId: uuid(2) });
  });

  it('retries a lost response with the same key and the same choice', async () => {
    onSubmit = () => {
      throw new TypeError('network');
    };
    await open();
    await pickPosition();
    await screen.findByText(preview(1));
    onPreview = () => problem(409, 'ACTIVE_APPLICATION_IN_GROUP');
    await userEvent.click(confirm());
    await screen.findByText(messages.applications.errors.network);
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
    onSubmit = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('keeps the key of a lost response through a rate limit on the retry', async () => {
    onSubmit = () => {
      throw new TypeError('network');
    };
    await open();
    await pickPosition();
    await screen.findByText(preview(1));
    onPreview = () => problem(409, 'ACTIVE_APPLICATION_IN_GROUP');
    await userEvent.click(confirm());
    await screen.findByText(messages.applications.errors.network);
    onSubmit = () => problem(429, 'RATE_LIMITED');
    await userEvent.click(confirm());
    await screen.findByText(messages.applications.errors.rateLimited);
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
    onSubmit = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(keys).toEqual(Array(3).fill(keys[0]));
  });

  it.each(['preview', 'submit'] as const)(
    'clears a position that is gone, found by the %s',
    async (source) => {
      const gone = () =>
        problem(400, 'VALIDATION_FAILED', [
          { path: 'body.positionId', code: 'invalid_position' },
        ]);
      if (source === 'preview') onPreview = gone;
      else onSubmit = gone;
      await open();
      await pickPosition();
      if (source === 'submit') {
        await screen.findByText(preview(1));
        await userEvent.click(confirm());
      }
      await screen.findByText(t.positionUnavailable);
      expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('');
      expect(screen.queryByText(preview(1))).toBeNull();
      await waitFor(() => expect(positionReads).toBeGreaterThan(1));
    },
  );

  it('says that the data changed and reads again', async () => {
    onSubmit = () => problem(409, 'STALE_STATE');
    await open();
    await pickPosition();
    await screen.findByText(preview(1));
    await userEvent.click(confirm());
    await screen.findByText(t.stale);
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
  });
});
