import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScheduleDialog from '@/components/candidates/polygraph/schedule-polygraph-dialog';
import {
  candidatePolygraphPlanningQuery,
  candidatePolygraphQuery,
  polygraphPlacesQuery,
} from '@/lib/queries/candidate-polygraph';
import messages from '@/messages/uk.json';

const id = '11111111-1111-4111-8111-111111111111';
const placeId = '22222222-2222-4222-8222-222222222222';
const place = {
  id: placeId,
  name: 'Місце',
  city: 'Київ',
  address: 'Тестова 1',
  directions: 'Вхід справа',
};
const copy = messages.applications.polygraph;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

function mount(items = [place], saved = true) {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-13T09:00:00.000Z'));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(polygraphPlacesQuery().queryKey, { items });
  const request = vi.fn<
    (path: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(() => Promise.resolve(json({ items })));
  vi.stubGlobal('fetch', request);
  const current = vi.fn(() => true);
  const props = {
    candidateId: id,
    applicationId: id,
    vacancyId: id,
    candidateName: 'Кандидат',
    version: 3,
    schedule: {
      locationId: saved ? placeId : null,
      city: 'Київ',
      address: 'Тестова 1',
      scheduledAt: '2027-01-14T09:00:00.000Z',
    },
    change: true,
    access: {
      state: { kind: 'readable' as const },
      enabled: current,
      capture: () => ({ isCurrent: current }),
    },
    refreshing: false,
    onClose: vi.fn(),
    onDone: vi.fn(),
    onStale: vi.fn(),
    onCloseAutoFocus: vi.fn(),
  };
  const tree = () =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(ScheduleDialog, props),
      }),
    });
  const view = render(tree());
  return {
    props,
    request,
    current,
    client,
    rerender: () => view.rerender(tree()),
  };
}
const confirm = () => screen.getByRole('button', { name: copy.changeTime });
const writes = (request: ReturnType<typeof mount>['request']) =>
  request.mock.calls.filter(([, init]) => init?.method === 'POST');
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('polygraph scheduling [POLY-02, D244, D258]', () => {
  it('keeps planning projection under a separate invalidatable key', () => {
    const legacy = candidatePolygraphQuery(id, id).queryKey;
    expect(candidatePolygraphPlanningQuery(id, id).queryKey).toEqual([
      ...legacy,
      'planning',
    ]);
  });
  it('prefills Kyiv wall time and hides directions when either address field changes', async () => {
    mount();
    expect(
      (screen.getByLabelText(/Дата й час/) as HTMLInputElement).value,
    ).toBe('2027-01-14T11:00');
    expect(await screen.findByText('Як знайти: Вхід справа')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Місто/), {
      target: { value: 'Львів' },
    });
    expect(screen.queryByText('Як знайти: Вхід справа')).toBeNull();
  });
  it('keeps a saved inactive place ID, captures the version and blocks duplicate submissions', async () => {
    const view = mount([]);
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe(
      copy.savedLocation,
    );
    fireEvent.change(screen.getByLabelText(/Дата й час/), {
      target: { value: '2027-01-15T14:00' },
    });
    view.props.version = 4;
    view.rerender();
    view.request.mockImplementation(() => new Promise(() => undefined));
    fireEvent.click(confirm());
    fireEvent.click(confirm());
    await waitFor(() => expect(writes(view.request)).toHaveLength(1));
    expect(
      JSON.parse(String(writes(view.request)[0]?.[1]?.body)),
    ).toMatchObject({
      expectedVersion: 3,
      locationId: placeId,
      scheduledAt: '2027-01-15T12:00:00.000Z',
    });
  });
  it('shows the switched-off place error and preserves entered fields without retrying', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    view.request.mockImplementation((_path, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json(
              {
                code: 'VALIDATION_ERROR',
                errors: [{ path: 'body.locationId', code: 'not_eligible' }],
              },
              422,
            )
          : json({ items: [] }),
      ),
    );
    fireEvent.click(confirm());
    expect(await screen.findByText(copy.placeUnavailable)).toBeTruthy();
    expect((screen.getByLabelText(/Адреса/) as HTMLInputElement).value).toBe(
      'Тестова 1',
    );
    expect(writes(view.request)).toHaveLength(1);
    expect(view.props.onStale).not.toHaveBeenCalled();
  });
  it('refuses skipped Kyiv wall time and focuses the field', async () => {
    const view = mount();
    fireEvent.change(screen.getByLabelText(/Дата й час/), {
      target: { value: '2027-03-28T03:30' },
    });
    fireEvent.click(confirm());
    expect(
      screen.getByText(messages.applications.pipeline.error.timeSkipped),
    ).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/Дата й час/));
    expect(writes(view.request)).toHaveLength(0);
  });
  it('does not submit after authority is revoked', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    view.current.mockReturnValue(false);
    fireEvent.click(confirm());
    expect(writes(view.request)).toHaveLength(0);
  });
  it('shows a schema date error and focuses a valid wall time beyond the maximum year', () => {
    const view = mount();
    const input = screen.getByLabelText(/Дата й час/);
    fireEvent.change(input, { target: { value: '2101-01-15T14:00' } });
    fireEvent.click(confirm());
    expect(screen.getByText(copy.timeInvalid)).toBeTruthy();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(writes(view.request)).toHaveLength(0);
  });
  it('shows required field errors and focuses the first missing value', () => {
    const view = mount([], false);
    fireEvent.change(screen.getByLabelText(/Місто/), { target: { value: '' } });
    fireEvent.click(confirm());
    expect(screen.getByText(copy.cityInvalid)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/Місто/));
    expect(writes(view.request)).toHaveLength(0);
  });
  it('refreshes both projections and completes after a successful schedule', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    const invalidate = vi.spyOn(view.client, 'invalidateQueries');
    view.request.mockImplementation((_path, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json({
              id,
              candidateId: id,
              vacancyId: id,
              verticalId: id,
              positionId: null,
              stage: 'POLYGRAPH',
              ownerId: id,
              sourcerId: id,
              sourceType: 'DIRECT',
              version: 4,
              stageEnteredAt: '2026-12-27T09:00:00.000Z',
              createdAt: '2026-12-27T09:00:00.000Z',
            })
          : json({ items: [place] }),
      ),
    );
    fireEvent.click(confirm());
    await waitFor(() => expect(view.props.onDone).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ['candidate', id] }),
    );
  });
  it('retains fields and reports a server time error on the date field', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    view.request.mockImplementation((_path, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json(
              {
                code: 'VALIDATION_ERROR',
                errors: [{ path: 'body.scheduledAt', code: 'time_in_past' }],
              },
              422,
            )
          : json({ items: [place] }),
      ),
    );
    fireEvent.click(confirm());
    expect(
      await screen.findByText(messages.applications.pipeline.error.timeInPast),
    ).toBeTruthy();
    expect(view.props.onStale).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Дата й час/), {
      target: { value: '2027-01-15T14:00' },
    });
    expect(
      screen.queryByText(messages.applications.pipeline.error.timeInPast),
    ).toBeNull();
  });
  it('keeps the idempotency key for an explicit retry after server failure', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    view.request.mockImplementation((_path, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json({ code: 'INTERNAL_ERROR' }, 500)
          : json({ items: [place] }),
      ),
    );
    fireEvent.click(confirm());
    await screen.findByText(copy.failed);
    fireEvent.click(confirm());
    await waitFor(() => expect(writes(view.request)).toHaveLength(2));
    expect(writes(view.request)[0]?.[1]?.headers).toEqual(
      writes(view.request)[1]?.[1]?.headers,
    );
  });
  it('suppresses callbacks from a request whose authority has ended', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    let complete: ((response: Response) => void) | undefined;
    view.request.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    fireEvent.click(confirm());
    await waitFor(() => expect(writes(view.request)).toHaveLength(1));
    view.current.mockReturnValue(false);
    complete?.(json({ code: 'STALE_STATE' }, 409));
    await waitFor(() => expect(confirm().getAttribute('aria-busy')).toBeNull());
    expect(view.props.onDone).not.toHaveBeenCalled();
    expect(view.props.onStale).not.toHaveBeenCalled();
  });
});
