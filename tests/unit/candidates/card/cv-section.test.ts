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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidateCvSection } from '@/components/candidates/candidate-cv-section';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { CV_TYPES } from '@/lib/file-content';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.cv;
const files = messages.candidates.files;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const FILE_A = '11111111-1111-4111-8111-111111111111';
const FILE_B = '22222222-2222-4222-8222-222222222222';
const NEW_FILE = '33333333-3333-4333-8333-333333333333';
const SIGNED = 'https://storage.fixture.test/upload/sign/secret-token';
const READ = 'https://storage.fixture.test/object/sign/read-token';
const success = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock('@/lib/toast', () => ({ toast: { success } }));
const fetchMock = vi.fn<typeof fetch>();
let client: QueryClient;

const version = (n: number, fileId: string, kind: 'pdf' | 'doc') => ({
  fileId,
  version: n,
  mime: CV_TYPES[kind].mime,
  size: kind === 'pdf' ? 2_621_440 : 20_480,
  filename: `Резюме-${n}.${kind}`,
  previewable: kind === 'pdf',
  createdAt: '2026-12-10T09:30:00.000Z',
});
let listing: {
  canUpload: boolean;
  cvVersions: ReturnType<typeof version>[];
  attachments: never[];
};
const access = { state: { kind: 'readable' as const }, enabled: () => true };

function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(CandidateCvSection, {
          candidateId: ID,
          access,
        }),
      }),
    }),
  );
}

const urls = () => fetchMock.mock.calls.map(([url]) => String(url));
const respond = (handlers: Record<string, () => Response>) => {
  fetchMock.mockImplementation((input) => {
    const key = Object.keys(handlers).find((item) =>
      String(input).includes(item),
    );
    return Promise.resolve(
      key ? handlers[key]!() : new Response(null, { status: 500 }),
    );
  });
};
const upload = (...picked: File[]) =>
  fireEvent.change(screen.getByTestId('cv-file-input'), {
    target: { files: picked },
  });
const pdf = (name = 'cv.pdf', size = 1000) => {
  const file = new File(['x'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

beforeEach(() => {
  fetchMock.mockReset();
  success.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  listing = {
    canUpload: true,
    cvVersions: [version(2, FILE_B, 'doc'), version(1, FILE_A, 'pdf')],
    attachments: [],
  };
  respond({ [`/candidates/${ID}/files`]: () => Response.json(listing) });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('CV block of the candidate card [STORY-CAND-01-3]', () => {
  it('lists the versions with the current one first and the file name', async () => {
    mount();
    const rows = await screen.findAllByTestId('cv-version');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Версія 2')).toBeTruthy();
    expect(within(rows[0]!).getByText(copy.current)).toBeTruthy();
    expect(within(rows[0]!).getByTestId('cv-filename').textContent).toBe(
      'Резюме-2.doc',
    );
    expect(within(rows[0]!).getByText(copy.unscanned)).toBeTruthy();
    expect(within(rows[0]!).queryByText(copy.preview)).toBeNull();
    expect(within(rows[1]!).queryByText(copy.current)).toBeNull();
    expect(within(rows[1]!).getByText(copy.preview)).toBeTruthy();
    expect(rows[1]!.textContent).toContain('2,5 МБ');
    expect(rows[0]!.textContent).toContain('20 КБ');
  });

  it('shows the upload control only to a caller who may upload', async () => {
    mount();
    await screen.findAllByTestId('cv-version');
    expect(await screen.findByTestId('cv-dropzone')).toBeTruthy();
    cleanup();
    listing = { ...listing, canUpload: false };
    mount();
    await screen.findAllByTestId('cv-version');
    expect(screen.queryByTestId('cv-dropzone')).toBeNull();
  });

  it('shows the empty state and the loading error with a retry', async () => {
    listing = {
      canUpload: false,
      cvVersions: [],
      attachments: [],
    };
    mount();
    expect((await screen.findByTestId('cv-empty')).textContent).toBe(
      copy.empty,
    );
    cleanup();
    respond({});
    mount();
    const retry = await screen.findByRole('button', { name: copy.retry });
    expect(screen.getByText(copy.loadError)).toBeTruthy();
    respond({ [`/candidates/${ID}/files`]: () => Response.json(listing) });
    fireEvent.click(retry);
    expect(await screen.findByTestId('cv-empty')).toBeTruthy();
  });

  it('mints no URL until a button is pressed, then previews the PDF inline', async () => {
    respond({
      [`/candidates/${ID}/files`]: () => Response.json(listing),
      [`/files/${FILE_A}/url?disposition=inline`]: () =>
        Response.json({
          url: READ,
          expiresAt: '2026-12-15T10:00:00.000Z',
          disposition: 'inline',
          scanned: false,
        }),
    });
    mount();
    await screen.findAllByTestId('cv-version');
    expect(urls().some((url) => url.includes('/url'))).toBe(false);
    fireEvent.click(
      screen.getByRole('button', { name: 'Переглянути резюме, версія 1' }),
    );
    const frame = await screen.findByTitle('Перегляд резюме, версія 1');
    expect(frame.getAttribute('src')).toBe(READ);
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    fireEvent.click(screen.getByRole('button', { name: copy.previewClose }));
    expect(screen.queryByTestId('cv-preview')).toBeNull();
  });

  it('answers a failed preview with a message and a retry', async () => {
    mount();
    await screen.findAllByTestId('cv-version');
    fireEvent.click(
      screen.getByRole('button', { name: 'Переглянути резюме, версія 1' }),
    );
    expect(await screen.findByText(copy.previewError)).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.retry })).toBeTruthy();
  });

  it('asks for an attachment URL only when Завантажити is pressed', async () => {
    mount();
    await screen.findAllByTestId('cv-version');
    fireEvent.click(
      screen.getByRole('button', { name: 'Завантажити резюме, версія 2' }),
    );
    await waitFor(() =>
      expect(
        urls().some((url) =>
          url.includes(`/files/${FILE_B}/url?disposition=attachment`),
        ),
      ).toBe(true),
    );
    expect(await screen.findByText(copy.downloadError)).toBeTruthy();
  });

  it('uploads by the button path: intent, signed PUT, complete, then reloads the list', async () => {
    let listed = 0;
    respond({
      [`/candidates/${ID}/files`]: () => {
        listed += 1;
        return Response.json(listing);
      },
      '/files/upload-intents': () =>
        Response.json({
          fileId: NEW_FILE,
          uploadUrl: SIGNED,
          contentType: CV_TYPES.pdf.mime,
        }),
      'storage.fixture.test/upload': () => new Response(null, { status: 200 }),
      [`/files/${NEW_FILE}/complete`]: () =>
        Response.json({
          fileId: NEW_FILE,
          kind: 'CV',
          version: 3,
          previewable: true,
        }),
    });
    mount();
    await screen.findByTestId('cv-dropzone');
    upload(pdf('Новий.pdf', 4096));
    await waitFor(() => expect(success).toHaveBeenCalledWith(copy.uploaded));
    const sent = fetchMock.mock.calls.filter(
      ([, init]) => init?.method && init.method !== 'GET',
    );
    expect(sent.map(([url, init]) => [String(url), init?.method])).toEqual([
      ['/api/v1/files/upload-intents', 'POST'],
      [SIGNED, 'PUT'],
      [`/api/v1/files/${NEW_FILE}/complete`, 'POST'],
    ]);
    expect(JSON.parse(String(sent[0]![1]!.body))).toEqual({
      purpose: 'cv',
      entityType: 'candidate',
      entityId: ID,
      filename: 'Новий.pdf',
      size: 4096,
      mime: CV_TYPES.pdf.mime,
    });
    expect(sent[1]![1]!.credentials).toBe('omit');
    await waitFor(() => expect(listed).toBeGreaterThan(1));
  });

  it('refuses a wrong type and a big file before it sends anything', async () => {
    mount();
    await screen.findByTestId('cv-dropzone');
    const before = fetchMock.mock.calls.length;
    upload(pdf('cv.exe'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      files.typeNotAllowed,
    );
    upload(pdf('cv.pdf', 10 * 1024 * 1024 + 1));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(files.tooLarge),
    );
    upload(pdf('a.pdf'), pdf('b.pdf'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(copy.errors.oneFile),
    );
    expect(fetchMock.mock.calls.length).toBe(before);
    expect(success).not.toHaveBeenCalled();
  });

  it('shows a server refusal of the content as a field error', async () => {
    respond({
      [`/candidates/${ID}/files`]: () => Response.json(listing),
      '/files/upload-intents': () =>
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [{ path: 'mime', code: 'macro_enabled' }],
          },
          { status: 400 },
        ),
    });
    mount();
    await screen.findByTestId('cv-dropzone');
    upload(pdf('макрос.pdf'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      copy.errors.macroEnabled,
    );
  });

  it('takes one file at a time and ignores a drop while it uploads', async () => {
    let release: (value: Response) => void = () => undefined;
    respond({ [`/candidates/${ID}/files`]: () => Response.json(listing) });
    fetchMock.mockImplementation((input) => {
      if (String(input).includes('/upload-intents'))
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      return Promise.resolve(Response.json(listing));
    });
    mount();
    await screen.findByTestId('cv-dropzone');
    upload(pdf('a.pdf'));
    upload(pdf('b.pdf'));
    fireEvent.drop(screen.getByTestId('cv-dropzone'), {
      dataTransfer: { files: [pdf('c.pdf')] },
    });
    await waitFor(() =>
      expect(
        urls().filter((url) => url.includes('/upload-intents')),
      ).toHaveLength(1),
    );
    expect(
      (
        screen.getByRole('button', {
          name: copy.uploading,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    release(new Response(null, { status: 500 }));
    await screen.findByRole('alert');
  });

  it('uploads a dropped file', async () => {
    respond({
      [`/candidates/${ID}/files`]: () => Response.json(listing),
      '/files/upload-intents': () =>
        Response.json({
          fileId: NEW_FILE,
          uploadUrl: SIGNED,
          contentType: CV_TYPES.pdf.mime,
        }),
      'storage.fixture.test/upload': () => new Response(null, { status: 200 }),
      [`/files/${NEW_FILE}/complete`]: () =>
        Response.json({
          fileId: NEW_FILE,
          kind: 'CV',
          version: 3,
          previewable: true,
        }),
    });
    mount();
    fireEvent.drop(await screen.findByTestId('cv-dropzone'), {
      dataTransfer: { files: [pdf('Перетягнуте.pdf')] },
    });
    await waitFor(() => expect(success).toHaveBeenCalledWith(copy.uploaded));
  });

  it('does not toast after the card is closed but still refreshes the list', async () => {
    let finish: (value: Response) => void = () => undefined;
    respond({
      [`/candidates/${ID}/files`]: () => Response.json(listing),
      '/files/upload-intents': () =>
        Response.json({
          fileId: NEW_FILE,
          uploadUrl: SIGNED,
          contentType: CV_TYPES.pdf.mime,
        }),
      [`/files/${NEW_FILE}/complete`]: () =>
        Response.json({
          fileId: NEW_FILE,
          kind: 'CV',
          version: 3,
          previewable: true,
        }),
    });
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.startsWith(SIGNED))
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      if (url.includes('/upload-intents'))
        return Promise.resolve(
          Response.json({
            fileId: NEW_FILE,
            uploadUrl: SIGNED,
            contentType: CV_TYPES.pdf.mime,
          }),
        );
      if (url.includes('/complete'))
        return Promise.resolve(
          Response.json({
            fileId: NEW_FILE,
            kind: 'CV',
            version: 3,
            previewable: true,
          }),
        );
      return Promise.resolve(Response.json(listing));
    });
    const view = mount();
    await screen.findByTestId('cv-dropzone');
    upload(pdf());
    await waitFor(() =>
      expect(urls().some((url) => url === SIGNED)).toBe(true),
    );
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    view.unmount();
    finish(new Response(null, { status: 200 }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(success).not.toHaveBeenCalled();
  });
});
