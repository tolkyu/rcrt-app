// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PolygraphPlacesView } from '@/components/settings/polygraph-places-view';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { PolygraphLocation } from '@/lib/schemas/polygraph-location';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';

vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const t = messages.settings.polygraphPlaces;
const common = messages.settings.common;
const office: PolygraphLocation = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Офіс',
  city: 'Київ',
  address: 'вул. Тестова, 1',
  directions: null,
  isActive: true,
  version: 1,
};

let server: PolygraphLocation[];
let listFailure: ApiError | null;
type Write = (
  path: string,
  body: Record<string, unknown>,
  key: string,
) => Promise<PolygraphLocation>;
const write = vi.fn<Write>();

beforeEach(() => {
  server = [office];
  listFailure = null;
  write.mockReset();
  vi.mocked(apiRequest).mockImplementation((async (
    path: string,
    options: {
      method?: string;
      body?: Record<string, unknown>;
      headers?: Record<string, string>;
    },
  ) => {
    if (options.method)
      return write(path, options.body!, options.headers!['Idempotency-Key']!);
    if (listFailure) throw listFailure;
    return { items: server };
  }) as unknown as typeof apiRequest);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderView() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(queryKeys.settingsPolygraphLocations(), {
    items: server,
  });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(PolygraphPlacesView),
      }),
    }),
  );
  return { client, invalidate };
}

const rowButton = (action: string, name = office.name) =>
  within(screen.getByRole('table')).getByRole('button', {
    name: `${action}: ${name}`,
  });
const openEdit = async () => {
  await userEvent.click(rowButton(t.edit));
  return screen.findByRole('dialog');
};
const openCreate = async () => {
  await userEvent.click(screen.getByRole('button', { name: t.create }));
  return screen.findByRole('dialog');
};
const input = (label: string) =>
  within(screen.getByRole('dialog')).getByRole('textbox', {
    name: new RegExp(`^${label}`),
  });
const fill = async () => {
  await userEvent.type(input(t.columns.name), 'Нове місце');
  await userEvent.type(input(t.columns.city), 'Львів');
  await userEvent.type(input(t.columns.address), 'пл. Ринок, 1');
};
const submit = (label: string) =>
  userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: label }),
  );

describe('places dialog [POLY-02, D250]', () => {
  it('shows every required error, focuses the first and sends nothing', async () => {
    renderView();
    await openCreate();
    await submit(t.dialog.createSubmit);
    for (const text of [
      t.dialog.errors.nameRequired,
      t.dialog.errors.cityRequired,
      t.dialog.errors.addressRequired,
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(document.activeElement).toBe(input(t.columns.name));
    expect(write).not.toHaveBeenCalled();
  });

  it('sends one request for a double submit, then stores the row and refreshes the picker', async () => {
    let finish!: (place: PolygraphLocation) => void;
    write.mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const { invalidate } = renderView();
    await openCreate();
    await fill();
    const form = input(t.columns.name).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(write).toHaveBeenCalled());
    const saved = { ...office, id: office.id.replace('1', '2'), name: 'Нове' };
    server = [saved, office];
    finish(saved);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![1]).toEqual({
      name: 'Нове місце',
      city: 'Львів',
      address: 'пл. Ринок, 1',
      directions: null,
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.polygraphLocations(),
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it.each([
    [500, 'INTERNAL', t.unconfirmed],
    [503, 'STORAGE_UNAVAILABLE', t.unconfirmed],
    [429, 'RATE_LIMITED', t.rateLimited],
    [403, 'FORBIDDEN', common.saveFailed],
    [404, 'NOT_FOUND', common.saveFailed],
    [409, 'IDEMPOTENCY_KEY_REUSED', common.saveFailed],
    [400, 'VALIDATION_FAILED', common.saveFailed],
    [401, 'MFA_REQUIRED', messages.settings.mfaRequired],
  ])('keeps the input after %i %s', async (status, code, text) => {
    write.mockRejectedValue(new ApiError(status, code));
    renderView();
    await openCreate();
    await fill();
    await submit(t.dialog.createSubmit);
    expect(await screen.findByText(text)).toBeTruthy();
    expect((input(t.columns.city) as HTMLInputElement).value).toBe('Львів');
  });

  it('retries a lost answer with the same key and a changed body with a new one', async () => {
    write.mockRejectedValue(new TypeError('network'));
    renderView();
    await openCreate();
    await fill();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await submit(t.dialog.createSubmit);
      await screen.findByText(t.unconfirmed);
    }
    await userEvent.type(input(t.columns.city), 'а');
    await submit(t.dialog.createSubmit);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(3));
    const keys = write.mock.calls.map((call) => call[2]);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('after a lost create answer shows the stored place, also on a changed retry', async () => {
    const saved = { ...office, id: office.id.replace('1', '2') };
    write
      .mockImplementationOnce(async (_path, body) => {
        server = [office, { ...saved, name: String(body.name) }];
        throw new TypeError('network');
      })
      .mockRejectedValue(new ApiError(409, 'LOCATION_NAME_TAKEN'));
    renderView();
    await openCreate();
    await fill();
    await submit(t.dialog.createSubmit);
    expect(await screen.findByText(t.unconfirmed)).toBeTruthy();
    await userEvent.type(input(t.columns.city), 'а');
    await submit(t.dialog.createSubmit);
    expect(await screen.findByText(t.dialog.errors.duplicate)).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(rowButton(t.edit, 'Нове місце')).toBeTruthy());
  });

  it('after a lost edit answer refreshes the list and repeats the same request', async () => {
    write.mockImplementationOnce(async () => {
      server = [{ ...office, city: 'Одеса', version: 2 }];
      throw new TypeError('network');
    });
    write.mockResolvedValue({ ...office, city: 'Одеса', version: 2 });
    renderView();
    await openEdit();
    await userEvent.clear(input(t.columns.city));
    await userEvent.type(input(t.columns.city), 'Одеса');
    await submit(t.dialog.editSubmit);
    expect(await screen.findByText(t.unconfirmed)).toBeTruthy();
    expect(
      within(screen.getByRole('table', { hidden: true })).getByText('Одеса'),
    ).toBeTruthy();
    await submit(t.dialog.editSubmit);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
  });

  it('does not claim a refresh when the read after a conflict fails', async () => {
    write.mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    renderView();
    await openEdit();
    await userEvent.type(input(t.columns.city), 'а');
    listFailure = new ApiError(403, 'FORBIDDEN');
    await submit(t.dialog.editSubmit);
    expect(await screen.findByText(common.saveFailed)).toBeTruthy();
    expect(screen.queryByText(common.conflict)).toBeNull();
  });

  it('stays open on an outside click only while the form is dirty', async () => {
    renderView();
    const outside = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const overlay = document.querySelector(
        '[data-slot="dialog-content"]',
      )!.previousElementSibling!;
      fireEvent.pointerDown(overlay, { button: 0, pointerType: 'mouse' });
      fireEvent.click(overlay);
    };
    await openCreate();
    await userEvent.type(input(t.columns.name), 'Чернетка');
    await outside();
    expect(screen.getByRole('dialog')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await openEdit();
    await outside();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('marks a duplicate name on the field', async () => {
    write.mockRejectedValue(new ApiError(409, 'LOCATION_NAME_TAKEN'));
    renderView();
    await openCreate();
    await fill();
    await submit(t.dialog.createSubmit);
    expect(await screen.findByText(t.dialog.errors.duplicate)).toBeTruthy();
    expect(document.activeElement).toBe(input(t.columns.name));
  });

  it('after a stale version keeps the typed field, adopts the others and saves with the new version', async () => {
    write.mockRejectedValueOnce(new ApiError(409, 'STALE_STATE'));
    renderView();
    await openEdit();
    const unchanged = within(screen.getByRole('dialog')).getByRole('button', {
      name: t.dialog.editSubmit,
    });
    expect((unchanged as HTMLButtonElement).disabled).toBe(true);
    await userEvent.clear(input(t.columns.city));
    await userEvent.type(input(t.columns.city), 'Одеса');
    server = [{ ...office, name: 'Головний офіс', version: 2 }];
    write.mockResolvedValue({ ...server[0]!, city: 'Одеса', version: 3 });
    await submit(t.dialog.editSubmit);
    expect(await screen.findByText(common.conflict)).toBeTruthy();
    expect((input(t.columns.name) as HTMLInputElement).value).toBe(
      'Головний офіс',
    );
    expect((input(t.columns.city) as HTMLInputElement).value).toBe('Одеса');
    await submit(t.dialog.editSubmit);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write.mock.calls[1]![1]).toEqual({
      expectedVersion: 2,
      city: 'Одеса',
    });
  });
});

describe('switching a place off and on [POLY-02, D250]', () => {
  it('after a lost answer reports it unconfirmed, shows the stored state and keeps the key on a repeat', async () => {
    write.mockRejectedValue(new TypeError('network'));
    renderView();
    fireEvent.click(rowButton(t.disable));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(t.unconfirmed),
    );
    await waitFor(() => expect(rowButton(t.disable)).toBeTruthy());
    fireEvent.click(rowButton(t.disable));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
    await waitFor(() => expect(rowButton(t.disable)).toBeTruthy());
    server = [{ ...office, isActive: false, version: 2 }];
    fireEvent.click(rowButton(t.disable));
    await waitFor(() => expect(rowButton(t.enable)).toBeTruthy());
    expect(
      within(screen.getByRole('table')).getByText(t.disabledState),
    ).toBeTruthy();
  });

  it('does not claim a refresh when the read after a conflict fails', async () => {
    write.mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    renderView();
    listFailure = new ApiError(403, 'FORBIDDEN');
    fireEvent.click(rowButton(t.disable));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(common.saveFailed),
    );
    expect(toast.error).not.toHaveBeenCalledWith(common.conflict);
  });

  it('shows the new state at once, sends one request and returns on failure', async () => {
    let fail!: (error: Error) => void;
    write.mockImplementation(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    renderView();
    fireEvent.click(rowButton(t.disable));
    await waitFor(() => expect(rowButton(t.enable)).toBeTruthy());
    fireEvent.click(rowButton(t.enable));
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![1]).toEqual({
      expectedVersion: 1,
      isActive: false,
    });
    fail(new ApiError(403, 'FORBIDDEN'));
    await waitFor(() => expect(rowButton(t.disable)).toBeTruthy());
    expect(toast.error).toHaveBeenCalledWith(common.saveFailed);
  });

  it('keeps the pending state over a refetch that still returns the old row', async () => {
    write.mockImplementation(() => new Promise(() => undefined));
    const { client } = renderView();
    fireEvent.click(rowButton(t.disable));
    await waitFor(() => expect(rowButton(t.enable)).toBeTruthy());
    await client.refetchQueries({
      queryKey: queryKeys.settingsPolygraphLocations(),
    });
    expect(rowButton(t.enable)).toBeTruthy();
  });

  it('reports success when an earlier attempt already switched the place', async () => {
    write.mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    renderView();
    server = [{ ...office, isActive: false, version: 2 }];
    fireEvent.click(rowButton(t.disable));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('shows the empty state with the add button', () => {
    server = [];
    renderView();
    expect(screen.getByText(t.empty)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.create })).toBeTruthy();
  });
});
