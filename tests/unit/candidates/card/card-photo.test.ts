import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { CandidateCardPhoto } from '@/components/candidates/candidate-card-photo';
import { ApiError } from '@/lib/api-client';
import { checkPhotoFile, classifyPhotoFailure } from '@/lib/candidate-photo';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { PHOTO_MAX_BYTES } from '@/lib/photo-content';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.photo;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const PHOTO = '11111111-1111-4111-8111-111111111111';
const NEW = '33333333-3333-4333-8333-333333333333';
const SIGNED = 'https://storage.fixture.test/upload/sign/secret-token';
const READ = 'https://storage.fixture.test/object/sign/photo-token';
const toasts = vi.hoisted(() => ({
  success: vi.fn<(text: string) => void>(),
  error: vi.fn<(text: string) => void>(),
}));
vi.mock('@/lib/toast', () => ({ toast: toasts }));
const fetchMock = vi.fn<typeof fetch>();
let client: QueryClient;

const card = (over: Partial<CandidateCard> = {}): CandidateCard => ({
  id: ID,
  publicNo: '1',
  fullName: 'Ігор Бондаренко',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: 'OTHER',
  expectedSalary: null,
  owner: {
    id: '00000000-0000-4000-8000-000000000001',
    fullName: 'Олена Мельник',
    isActive: true,
  },
  lastActivityAt: '2026-12-10T09:30:00.000Z',
  version: 3,
  photoFileId: null,
  canEdit: true,
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: false,
  verticalId: '44444444-4444-4444-8444-444444444444',
  canAddToVacancy: false,
  canSubmitToPosition: false,
  applications: [],
  ...over,
});

function mount(value: CandidateCard, enabled = () => true) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(CandidateCardPhoto, { card: value, enabled }),
      }),
    }),
  );
}

const minted = () =>
  Response.json({
    url: READ,
    expiresAt: '2026-12-15T10:00:00.000Z',
    disposition: 'inline',
    scanned: false,
  });
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));
const pick = (name: string, size = 100) => {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  fireEvent.change(screen.getByTestId('photo-file-input'), {
    target: { files: [file] },
  });
};
const openMenu = async () => {
  const trigger = await screen.findByRole('button', { name: copy.menu });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.findByRole('menu');
};

const confirmRemoval = async (button: string) => {
  const dialog = await screen.findByRole('alertdialog', {
    name: copy.removeTitle,
  });
  fireEvent.click(within(dialog).getByRole('button', { name: button }));
};

beforeAll(async () => {
  await Promise.all([
    import('@/lib/schemas/candidate-card'),
    import('@/lib/schemas/candidate-file'),
  ]);
}, 30_000);
beforeEach(() => {
  fetchMock.mockReset();
  toasts.success.mockReset();
  toasts.error.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('candidate photo on the card [STORY-CAND-01-4, D57, D141]', () => {
  it('shows initials and asks for no URL without a photo', async () => {
    mount(card({ canEdit: false }));
    expect(screen.getByText('ІБ')).toBeTruthy();
    expect(screen.queryByTestId('candidate-photo')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mints a signed URL for a viewer and keeps the initials when the image fails', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(minted()));
    mount(card({ photoFileId: PHOTO, canEdit: false }));
    const image = await screen.findByTestId('candidate-photo');
    expect(image.getAttribute('src')).toBe(READ);
    expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(urls()).toEqual([`/api/v1/files/${PHOTO}/url?disposition=inline`]);
    fireEvent.error(image);
    expect(screen.queryByTestId('candidate-photo')).toBeNull();
    expect(screen.getByText('ІБ')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('rereads the card when the photo is gone and shows initials', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ code: 'NOT_FOUND' }, { status: 404 })),
    );
    client = new QueryClient();
    mount(card({ photoFileId: PHOTO }));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: queryKeys.candidate(ID),
      }),
    );
    expect(screen.queryByTestId('candidate-photo')).toBeNull();
  });

  it('offers add without a photo, replace and remove with one', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(minted()));
    mount(card());
    const first = await openMenu();
    expect(first.textContent).toContain(copy.add);
    expect(first.textContent).toContain(copy.rules);
    expect(first.textContent).not.toContain(copy.remove);
    cleanup();
    mount(card({ photoFileId: PHOTO }));
    const second = await openMenu();
    expect(second.textContent).toContain(copy.replace);
    expect(second.textContent).toContain(copy.remove);
  });

  it('opens a bottom sheet from the avatar on a phone and reaches remove', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    fetchMock.mockImplementation(() => Promise.resolve(minted()));
    mount(card({ photoFileId: PHOTO }));
    fireEvent.click(await screen.findByRole('button', { name: copy.menu }));
    const sheet = await screen.findByRole('dialog', { name: copy.menu });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(sheet.textContent).toContain(copy.replace);
    fireEvent.click(within(sheet).getByRole('button', { name: copy.remove }));
    expect(
      await screen.findByRole('alertdialog', { name: copy.removeTitle }),
    ).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: copy.menu })).toBeNull();
  });

  it('uploads with the card version and then rereads the card', async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/upload-intents'))
        return Promise.resolve(
          Response.json({
            fileId: NEW,
            uploadUrl: SIGNED,
            contentType: 'image/png',
          }),
        );
      if (url === SIGNED) return Promise.resolve(new Response(null));
      return Promise.resolve(
        Response.json({ fileId: NEW, kind: 'PHOTO', candidateVersion: 4 }),
      );
    });
    mount(card());
    await screen.findByRole('button', { name: copy.menu });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    pick('Обличчя.png', 4096);
    await waitFor(() =>
      expect(toasts.success).toHaveBeenCalledWith(copy.saved),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({
      purpose: 'photo',
      entityType: 'candidate',
      entityId: ID,
      filename: 'Обличчя.png',
      size: 4096,
      mime: 'image/png',
      expectedVersion: 3,
    });
    expect(urls()).toEqual([
      '/api/v1/files/upload-intents',
      SIGNED,
      `/api/v1/files/${NEW}/complete`,
    ]);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.candidate(ID),
    });
  });

  it('refuses a GIF and a big file before any request', async () => {
    mount(card());
    await screen.findByRole('button', { name: copy.menu });
    pick('a.gif');
    await waitFor(() =>
      expect(toasts.error).toHaveBeenLastCalledWith(copy.errors.typeNotAllowed),
    );
    pick('a.jpg', PHOTO_MAX_BYTES + 1);
    await waitFor(() =>
      expect(toasts.error).toHaveBeenLastCalledWith(copy.errors.tooLarge),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removes the photo with the card version and keeps the answer', async () => {
    fetchMock.mockImplementation((input, init) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? Response.json(card({ version: 4 }))
          : minted(),
      ),
    );
    mount(card({ photoFileId: PHOTO }));
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: copy.remove }));
    await confirmRemoval(copy.removeConfirm);
    await waitFor(() =>
      expect(toasts.success).toHaveBeenCalledWith(copy.removed),
    );
    expect(urls()).toContain(
      `/api/v1/candidates/${ID}/photo?expectedVersion=3`,
    );
  });

  it('asks before it removes and sends nothing on cancel [D171]', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(minted()));
    mount(card({ photoFileId: PHOTO }));
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: copy.remove }));
    await confirmRemoval(messages.common.cancel);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(urls().filter((url) => url.includes('expectedVersion'))).toEqual([]);
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it('does nothing when the card may no longer be read', async () => {
    mount(card(), () => false);
    await screen.findByRole('button', { name: copy.menu });
    pick('a.jpg');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks the file and maps each refusal', () => {
    expect(checkPhotoFile({ name: 'a.jpeg', size: PHOTO_MAX_BYTES })).toBe(
      null,
    );
    expect(checkPhotoFile({ name: 'a.WEBP', size: 1 })).toBe(null);
    expect(checkPhotoFile({ name: 'a.heic', size: 1 })).toBe('typeNotAllowed');
    const refused = (status: number, code: string, field?: string) =>
      new ApiError(status, code, field ? [{ path: 'file', code: field }] : []);
    expect(
      [
        refused(400, 'X', 'image_invalid'),
        refused(400, 'X', 'content_mismatch'),
        refused(400, 'X', 'mime_mismatch'),
        refused(400, 'X'),
        refused(409, 'STALE_STATE'),
        refused(409, 'PHOTO_NOT_SET'),
        refused(409, 'UPLOAD_MISSING'),
        refused(403, 'X'),
        refused(404, 'X'),
        refused(429, 'X'),
        refused(503, 'X'),
        new TypeError('x'),
        new Error('x'),
      ].map(classifyPhotoFailure),
    ).toEqual([
      'imageInvalid',
      'contentMismatch',
      'contentMismatch',
      'failed',
      'stale',
      'notSet',
      'failed',
      'forbidden',
      'gone',
      'rateLimited',
      'unavailable',
      'network',
      'failed',
    ]);
  });
});
