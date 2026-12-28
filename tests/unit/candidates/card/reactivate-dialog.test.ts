import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReactivateDialog from '@/components/applications/reactivate-dialog';
import '@/components/ui/combobox-popup';
import '@/lib/schemas/application';
import '@/lib/schemas/position';
import '@/lib/schemas/routing-submit';
import '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';
import {
  json,
  mountTeam,
  problem,
  VERTICAL_ID,
} from '../../../support/team-harness';

vi.setConfig({ testTimeout: 30_000 });

const t = messages.applications.reactivate;
const routing = messages.applications.routing;
const errors = messages.applications.errors;
const submitCopy = messages.applications.submitPosition;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CANDIDATE = {
  id: uuid(700),
  fullName: 'Андрій Мельник',
  verticalId: VERTICAL_ID,
};
const POSITION = uuid(10);
const APPLICATION = {
  id: uuid(400),
  version: 4,
  vacancyId: uuid(1),
  canReactivate: true,
};
const vacancy = (n: number) => ({
  id: uuid(n),
  number: `V-${String(n).padStart(4, '0')}`,
  title: 'Медіабаєр',
  vertical: { id: VERTICAL_ID, name: 'Гемблінг' },
  position: { id: POSITION, name: 'Медіабаєр — Facebook' },
  teamLead: { id: uuid(901), fullName: 'Василь Мороз', isActive: true },
  recruiters: [],
  status: 'OPEN',
  priority: 'NORMAL',
  source: 'APP',
  openedAt: '2026-11-20T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T08:00:00.000Z',
});
const created = {
  id: uuid(500),
  candidateId: CANDIDATE.id,
  vacancyId: uuid(2),
  verticalId: VERTICAL_ID,
  positionId: POSITION,
  stage: 'NEW',
  ownerId: uuid(900),
  sourcerId: uuid(900),
  sourceType: 'DIRECT',
  version: 1,
  stageEnteredAt: '2026-11-20T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
};
const optionLabel = (n: number) => `${vacancy(n).number} · Медіабаєр`;

interface Sent {
  url: string;
  body: Record<string, unknown>;
  key: string | null;
}

let sent: Sent[];
let previews: string[];
let onPreview: () => Response;
let moreVacancies: boolean;
let onSubmit: () => Response | Promise<Response>;
const onReactivated = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  sent = [];
  previews = [];
  moreVacancies = false;
  onPreview = () =>
    json({
      choice: {
        vacancyId: uuid(3),
        number: 'V-0003',
        title: 'Медіабаєр',
        teamLeadName: 'Тарас Лисенко',
      },
      warnings: [],
    });
  onSubmit = () => json(created, 201);
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const path = String(input).replace(/^\/api\/v1/, '');
      if (path.startsWith('/vacancies?'))
        return Promise.resolve(
          json({
            items: [vacancy(1), vacancy(2)],
            nextCursor: moreVacancies ? '7' : null,
            prevCursor: null,
          }),
        );
      if (path.endsWith('/application-owners'))
        return Promise.resolve(
          json({
            items: [{ id: uuid(900), fullName: 'Марія Шевченко' }],
            defaultOwnerId: uuid(900),
          }),
        );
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
      if (path.startsWith('/applications/routing-preview')) {
        previews.push(path);
        return Promise.resolve(onPreview());
      }
      if (path.endsWith('/reactivate')) {
        sent.push({
          url: path,
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
          key: new Headers(init?.headers).get('idempotency-key'),
        });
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

const element = (application = APPLICATION) =>
  createElement(ReactivateDialog, {
    candidate: CANDIDATE,
    application,
    onClose,
    onReactivated,
  });

async function open() {
  const view = mountTeam(element());
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: t.vacancy }),
    ),
  );
  return view;
}
const confirm = () => screen.getByRole('button', { name: t.title });
const field = () => screen.getByRole('combobox');
const pickVacancy = async (n = 2) => {
  await userEvent.click(field());
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(optionLabel(n)) }),
  );
};
const pickPosition = async () => {
  await userEvent.click(screen.getByRole('radio', { name: t.position }));
  await userEvent.click(field());
  await userEvent.click(
    await screen.findByRole('option', { name: 'Медіабаєр — Facebook' }),
  );
  await screen.findByText(/V-0003/);
};

describe('return to work [ROUTE-11, D216]', () => {
  it('starts on the vacancy side with the consequence and a blocked confirm', async () => {
    await open();
    expect(screen.getByText(t.consequence)).toBeTruthy();
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    expect(confirm().getAttribute('aria-describedby')).toBe(field().id);
  });

  it('returns to the chosen vacancy, the source one stays listed', async () => {
    await open();
    await userEvent.click(field());
    expect(
      await screen.findByRole('option', {
        name: new RegExp(optionLabel(1)),
      }),
    ).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await pickVacancy();
    await userEvent.click(confirm());
    await waitFor(() => expect(onReactivated).toHaveBeenCalledWith(created.id));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(`/applications/${APPLICATION.id}/reactivate`);
    expect(sent[0]?.body).toEqual({
      expectedVersion: 4,
      vacancyId: uuid(2),
    });
  });

  it('asks routing for a position without the source vacancy', async () => {
    await open();
    await pickPosition();
    expect(previews[0]).toContain(`sourceApplicationId=${APPLICATION.id}`);
    await userEvent.click(confirm());
    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(sent[0]?.body).toEqual({
      expectedVersion: 4,
      positionId: POSITION,
      expectedVacancyId: uuid(3),
    });
  });

  it('clears the other side, strip and error when the side changes', async () => {
    onSubmit = () => problem(409, 'ACTIVE_IN_OTHER_GROUP');
    await open();
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(routing.activeElsewhere);
    await userEvent.click(screen.getByRole('radio', { name: t.position }));
    expect(screen.queryByText(routing.activeElsewhere)).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: t.vacancy }));
    expect((field() as HTMLInputElement).value).toBe('');
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });

  it('shows warnings on the first press and acknowledges them on the second with a new key', async () => {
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
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(
      routing.rejectedRecently.replace('{date}', '02.10.2026'),
    );
    expect(confirm().getAttribute('aria-describedby')).toBe(
      screen.getByRole('alert').id,
    );
    onSubmit = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(sent[1]?.body).toMatchObject({
      acknowledged: ['TL_REJECTED_RECENTLY', 'ACTIVE_IN_OTHER_GROUP'],
    });
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
  });

  const needsOwner = () =>
    problem(400, 'VALIDATION_FAILED', [
      { path: 'body.ownerId', code: 'required' },
    ]);
  const reachOwnerStep = async () => {
    onSubmit = needsOwner;
    await open();
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(messages.applications.owner.title);
  };
  const pickOwner = () =>
    userEvent.click(
      screen
        .getAllByRole('button', { name: t.title })
        .find((button) => !button.closest('.hidden'))!,
    );

  it('asks for an owner and sends the picked one', async () => {
    await reachOwnerStep();
    await screen.findByRole('radio', { name: 'Марія Шевченко' });
    onSubmit = () => json(created, 201);
    await pickOwner();
    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(sent[1]?.body).toMatchObject({
      ownerId: uuid(900),
      vacancyId: uuid(2),
    });
  });

  it('keeps the chosen vacancy label after Back from the owner step', async () => {
    await reachOwnerStep();
    await userEvent.click(
      screen.getByRole('button', { name: messages.applications.owner.back }),
    );
    expect((field() as HTMLInputElement).value).toContain(optionLabel(2));
    expect(document.activeElement).toBe(field());
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
  });

  it('shows a failure inside the owner step', async () => {
    await reachOwnerStep();
    await screen.findByRole('radio', { name: 'Марія Шевченко' });
    onSubmit = () => problem(429, 'RATE_LIMITED');
    await pickOwner();
    const shownError = await screen.findByText(errors.rateLimited);
    expect(shownError.closest('.hidden')).toBeNull();
    expect(screen.getByText(messages.applications.owner.title)).toBeTruthy();
  });

  it('says that more vacancies are found by search', async () => {
    moreVacancies = true;
    await open();
    await screen.findByText(t.moreVacancies);
  });

  it.each([
    ['403', 403, 'FORBIDDEN', errors.forbidden],
    ['404', 404, 'NOT_FOUND', errors.gone],
  ])(
    'keeps the reason of a %s on screen after the right is gone',
    async (_, status, code, text) => {
      onSubmit = () => problem(status as number, code as string);
      const view = await open();
      await pickVacancy();
      await userEvent.click(confirm());
      await screen.findByText(text as string);
      view.update(element({ ...APPLICATION, canReactivate: false }));
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByText(text as string)).toBeTruthy();
      expect(confirm().getAttribute('aria-disabled')).toBe('true');
    },
  );

  it('refreshes the caches when it is closed with the outcome unknown', async () => {
    onSubmit = () => problem(502, 'INTERNAL');
    const view = await open();
    const invalidate = vi.spyOn(view.queryClient, 'invalidateQueries');
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(t.unconfirmed);
    invalidate.mockClear();
    await userEvent.click(
      screen.getByRole('button', { name: messages.common.cancel }),
    );
    expect(onClose).toHaveBeenCalled();
    const keys = invalidate.mock.calls.map(([filter]) =>
      JSON.stringify(filter?.queryKey),
    );
    expect(keys).toContain(JSON.stringify(['candidate', CANDIDATE.id]));
    expect(keys).toContain(JSON.stringify(['vacancy', uuid(2)]));
  });

  it('closes without a refresh after an answered failure', async () => {
    onSubmit = () => problem(429, 'RATE_LIMITED');
    const view = await open();
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(errors.rateLimited);
    const invalidate = vi.spyOn(view.queryClient, 'invalidateQueries');
    await userEvent.click(
      screen.getByRole('button', { name: messages.common.cancel }),
    );
    expect(invalidate).not.toHaveBeenCalled();
  });

  it.each([
    ['network', () => Promise.reject(new TypeError('offline'))],
    ['server', () => problem(503, 'INTERNAL')],
  ] as const)(
    'repeats a lost %s response with the same key and body, even after the card moved on',
    async (_, failure) => {
      onSubmit = failure;
      const view = await open();
      await pickVacancy();
      await userEvent.click(confirm());
      await screen.findByText(t.unconfirmed);
      view.update(element({ ...APPLICATION, canReactivate: false }));
      expect(onClose).not.toHaveBeenCalled();
      expect(confirm().getAttribute('aria-disabled')).toBeNull();
      onSubmit = () => json(created, 201);
      await userEvent.click(confirm());
      await waitFor(() => expect(onReactivated).toHaveBeenCalled());
      expect(sent[1]?.key).toBe(sent[0]?.key);
      expect(sent[1]?.body).toEqual(sent[0]?.body);
    },
  );

  it('keeps the lost attempt and its key through a rate limit on the retry', async () => {
    onSubmit = () => Promise.reject(new TypeError('offline'));
    const view = await open();
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(t.unconfirmed);
    view.update(element({ ...APPLICATION, canReactivate: false }));
    onSubmit = () => problem(429, 'RATE_LIMITED');
    await userEvent.click(confirm());
    await screen.findByText(errors.rateLimited);
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
    onSubmit = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(sent.map(({ key }) => key)).toEqual(Array(3).fill(sent[0]?.key));
    expect(sent[2]?.body).toEqual(sent[0]?.body);
  });

  it('sends one request for a double press', async () => {
    let release: (value: Response) => void = () => undefined;
    onSubmit = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    await open();
    await pickVacancy();
    await userEvent.dblClick(confirm());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(confirm().getAttribute('aria-busy')).toBe('true');
    expect((field() as HTMLInputElement).readOnly).toBe(true);
    release(json(created, 201));
    await waitFor(() => expect(onReactivated).toHaveBeenCalledTimes(1));
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['STALE_STATE', 409, submitCopy.stale],
    ['INVALID_TRANSITION', 409, submitCopy.stale],
    ['ACTIVE_APPLICATION_IN_GROUP', 409, submitCopy.inGroup],
    ['RATE_LIMITED', 429, errors.rateLimited],
    ['FORBIDDEN', 403, errors.forbidden],
    ['NOT_FOUND', 404, errors.gone],
    ['CANDIDATE_VERTICAL_MISMATCH', 409, errors.mismatch],
    ['IDEMPOTENCY_KEY_REUSED', 409, errors.failed],
  ] as const)(
    'explains %s, keeps the choice and uses a new key next time',
    async (code, status, text) => {
      onSubmit = () => problem(status, code);
      await open();
      await pickVacancy();
      await userEvent.click(confirm());
      await screen.findByText(text);
      expect((field() as HTMLInputElement).value).toContain(optionLabel(2));
      onSubmit = () => json(created, 201);
      await userEvent.click(confirm());
      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[1]?.key).not.toBe(sent[0]?.key);
    },
  );

  it.each(['VACANCY_NOT_OPEN', 'VACANCY_CLOSED'])(
    'clears the vacancy on %s',
    async (code) => {
      onSubmit = () => problem(409, code);
      await open();
      await pickVacancy();
      await userEvent.click(confirm());
      await screen.findByText(routing.vacancyClosed);
      expect((field() as HTMLInputElement).value).toBe('');
      expect(confirm().getAttribute('aria-disabled')).toBe('true');
    },
  );

  it('shows the new choice when the order changed', async () => {
    onSubmit = () => problem(409, 'ROUTING_CHOICE_CHANGED');
    await open();
    await pickPosition();
    onPreview = () =>
      json({
        choice: {
          vacancyId: uuid(4),
          number: 'V-0004',
          title: 'Медіабаєр',
          teamLeadName: 'Василь Мороз',
        },
        warnings: [],
      });
    await userEvent.click(confirm());
    await screen.findByText(routing.choiceChanged);
    await screen.findByText(/V-0004/);
  });

  it('keeps the confirm blocked when nothing is eligible', async () => {
    onPreview = () => json({ choice: null, warnings: [] });
    await open();
    await userEvent.click(screen.getByRole('radio', { name: t.position }));
    await userEvent.click(field());
    await userEvent.click(
      await screen.findByRole('option', { name: 'Медіабаєр — Facebook' }),
    );
    await screen.findByText(routing.noVacancy);
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });

  it('closes at once when the right goes away while it is open', async () => {
    const view = await open();
    await pickVacancy();
    view.update(element({ ...APPLICATION, canReactivate: false }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('stays open with the reason after a conflict made it unavailable', async () => {
    onSubmit = () => problem(409, 'STALE_STATE');
    const view = await open();
    await pickVacancy();
    await userEvent.click(confirm());
    await screen.findByText(submitCopy.stale);
    view.update(element({ ...APPLICATION, canReactivate: false }));
    expect(onClose).not.toHaveBeenCalled();
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });
});
