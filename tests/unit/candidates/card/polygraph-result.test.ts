import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyPolygraphUpload,
  isPolygraphPdf,
} from '@/lib/polygraph-upload';
import { ApiError } from '@/lib/api-client';
import { POLYGRAPH_FILE_MAX_BYTES } from '@/lib/polygraph-options';
import type { PolygraphPlanningRead } from '@/lib/schemas/polygraph-read';
import { UploadTransferError } from '@/lib/signed-upload';
import messages from '@/messages/uk.json';
import {
  attempt,
  copy,
  FakeUpload,
  fileId,
  json,
  mountBlock,
  mountWithAccess,
  saved,
  newFileId,
  pdf,
  pick,
  reader,
  resultId,
  revision,
} from './polygraph-result-harness';

const uploadCopy = messages.candidates.cv.errors;
const retry = messages.common.retry;
const fresh: PolygraphPlanningRead = { latest: attempt, actions: ['RESULT'] };
const returned: PolygraphPlanningRead = {
  latest: {
    ...attempt,
    status: 'RESULT_RETURNED',
    state: 'RETURNED',
    revisions: [
      {
        ...revision,
        returnedBy: resultId,
        returnedAt: '2027-01-15T08:00:00.000Z',
        returnComment: 'Не той файл',
      },
    ],
  },
  actions: ['RESULT'],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openDialog(data = fresh) {
  const view = mountBlock(data);
  const [button] = await screen.findAllByRole('button', {
    name: copy.recordResult,
  });
  fireEvent.click(button!);
  await screen.findByRole('dialog', {}, { timeout: 5000 });
  return { ...view, button: button! };
}
const save = () => screen.getByRole('button', { name: copy.saveResult });
const blocked = () => save().getAttribute('aria-disabled') === 'true';
const choose = (label: string) =>
  fireEvent.click(screen.getByRole('radio', { name: label }));
const comment = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const sent = async (count = 1) => {
  await waitFor(() => expect(FakeUpload.sent).toHaveLength(count));
  return FakeUpload.sent[count - 1]!;
};
async function upload(file = pdf()) {
  pick(file);
  const request = await sent(FakeUpload.sent.length + 1);
  await act(async () => request.finish());
  await screen.findByText(copy.uploaded, { selector: 'p' });
}
async function fill() {
  await upload();
  choose(copy.decisions.PASSED);
  comment('Усе гаразд');
  await waitFor(() => expect(blocked()).toBe(false));
}

describe('polygraph upload rules [POLY-03]', () => {
  it.each([
    ['a.pdf', 1, true],
    ['a.PDF', POLYGRAPH_FILE_MAX_BYTES, true],
    ['a.pdf', POLYGRAPH_FILE_MAX_BYTES + 1, false],
    ['a.pdf', 0, false],
    ['a.docx', 10, false],
    ['pdf', 10, false],
  ])('%s of %i bytes is allowed: %s', (name, size, expected) => {
    expect(isPolygraphPdf({ name, size })).toBe(expected);
  });

  const api = (status: number, code = 'X', field?: string) =>
    new ApiError(status, code, field ? [{ path: 'file', code: field }] : []);
  it.each([
    [new TypeError('offline'), 'network'],
    [new UploadTransferError(), 'failed'],
    [new Error('boom'), 'failed'],
    [api(400, 'FILE_CONTENT_MISMATCH', 'content_mismatch'), 'wrongFile'],
    [api(400, 'VALIDATION_ERROR', 'too_large'), 'wrongFile'],
    [api(400, 'VALIDATION_ERROR'), 'failed'],
    [api(409, 'POLYGRAPH_NOT_STARTED'), 'notStarted'],
    [api(409, 'STALE_STATE'), 'stale'],
    [api(409, 'INVALID_TRANSITION'), 'stale'],
    [api(409, 'UPLOAD_MISSING'), 'failed'],
    [api(403), 'stale'],
    [api(404), 'stale'],
    [api(429), 'rateLimited'],
    [api(503), 'unavailable'],
    [api(500), 'failed'],
  ])('classifies %s as %s', (error, expected) => {
    expect(classifyPolygraphUpload(error)).toBe(expected);
  });
});

describe('polygraph result dialog [POLY-03, T13]', () => {
  it('cannot save without the PDF, then sends the file, outcome and comment once', async () => {
    const view = await openDialog();
    expect(document.activeElement?.textContent).toBe(copy.upload);
    expect(screen.getByText(copy.needFile)).toBeTruthy();
    choose(copy.decisions.FAILED);
    comment('Коментар');
    fireEvent.click(save());
    expect(view.calls('write')).toHaveLength(0);
    pick(pdf());
    const request = await sent();
    act(() => request.progress(1, 2));
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('50');
    expect(blocked()).toBe(true);
    expect(request.headers['Content-Type']).toBe('application/pdf');
    await act(async () => request.finish());
    await waitFor(() => expect(blocked()).toBe(false));
    expect(screen.getByText(/висновок\.pdf/)).toBeTruthy();
    expect(JSON.parse(String(view.calls('intent')[0]?.[1]?.body))).toEqual({
      purpose: 'polygraph',
      entityType: 'application',
      entityId: expect.any(String),
      filename: 'result.pdf',
      size: 2048,
      mime: 'application/pdf',
    });
    fireEvent.click(save());
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.bodies()).toEqual([
      {
        expectedVersion: 3,
        fileId,
        outcome: 'FAIL',
        comment: 'Коментар',
      },
    ]);
    expect(String(view.calls('write')[0]?.[0])).toContain('/polygraph/result');
    expect(view.keys()[0]).toBeTruthy();
    expect(document.activeElement?.getAttribute('role')).toBe('status');
  });

  it('requires an outcome and a comment the server accepts', async () => {
    await openDialog();
    await upload();
    expect(screen.getByText(copy.needOutcome)).toBeTruthy();
    choose(copy.decisions.PASSED);
    expect(
      screen.getByText(messages.candidates.close.needComment),
    ).toBeTruthy();
    comment('a\u200Bb');
    expect(
      screen.getByText(messages.candidates.form.errors.invalidChars),
    ).toBeTruthy();
    comment('а'.repeat(2001));
    expect(blocked()).toBe(true);
    comment('Добре');
    expect(blocked()).toBe(false);
  });

  it.each([
    ['another type', pdf('a.docx')],
    ['more than 15 MB', pdf('a.pdf', POLYGRAPH_FILE_MAX_BYTES + 1)],
  ])('refuses %s without a request', async (_name, file) => {
    const view = await openDialog();
    pick(file);
    expect(screen.getByRole('alert').textContent).toBe(copy.wrongFile);
    expect(view.calls('intent')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: retry })).toBeNull();
    expect(blocked()).toBe(true);
  });

  it('empties the field for a renamed file', async () => {
    const view = await openDialog();
    view.replies.complete = () =>
      Promise.resolve(
        json(
          {
            code: 'FILE_CONTENT_MISMATCH',
            errors: [{ path: 'file', code: 'content_mismatch' }],
          },
          400,
        ),
      );
    pick(pdf());
    const request = await sent();
    await act(async () => request.finish());
    expect((await screen.findByRole('alert')).textContent).toBe(copy.wrongFile);
    expect(screen.queryByText(copy.uploaded, { selector: 'p' })).toBeNull();
  });

  it.each([
    ['storage refuses', (r: FakeUpload) => r.finish(500), uploadCopy.failed],
    ['the line drops', (r: FakeUpload) => r.onerror?.(), uploadCopy.network],
  ])(
    'keeps outcome and comment and retries when %s',
    async (_name, end, text) => {
      await openDialog();
      choose(copy.decisions.PASSED);
      comment('Зберегти текст');
      pick(pdf());
      const request = await sent();
      await act(async () => end(request));
      expect((await screen.findByRole('alert')).textContent).toBe(text);
      expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
        'Зберегти текст',
      );
      expect(blocked()).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: retry }));
      const again = await sent(2);
      await act(async () => again.finish());
      await waitFor(() => expect(blocked()).toBe(false));
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it.each([
    [429, 'RATE_LIMITED', uploadCopy.rateLimited],
    [503, 'UNAVAILABLE', uploadCopy.unavailable],
    [500, 'INTERNAL', uploadCopy.failed],
    [409, 'POLYGRAPH_NOT_STARTED', copy.notStarted],
  ])('shows the upload intent answer %i %s', async (status, code, text) => {
    const view = await openDialog();
    view.replies.intent = () => Promise.resolve(json({ code }, status));
    pick(pdf());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
  });

  it.each([403, 404, 409])(
    'closes as stale when the upload answers %i',
    async (status) => {
      const view = await openDialog();
      view.replies.intent = () =>
        Promise.resolve(json({ code: 'STALE_STATE' }, status));
      pick(pdf());
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByRole('alert').textContent).toBe(copy.stale);
    },
  );

  it('cancels an upload and ignores its late answer', async () => {
    const view = await openDialog();
    pick(pdf());
    const request = await sent();
    const progress = screen.getByRole('progressbar');
    fireEvent.click(
      within(progress.parentElement!).getByRole('button', {
        name: messages.common.cancel,
      }),
    );
    await act(async () => request.finish());
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(view.calls('complete')).toHaveLength(0);
    expect(blocked()).toBe(true);
  });

  it('stops the upload when the dialog closes', async () => {
    const view = await openDialog();
    pick(pdf());
    const request = await sent();
    const aborted = vi.spyOn(request, 'abort');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(aborted).toHaveBeenCalled();
    expect(view.calls('complete')).toHaveLength(0);
    expect(document.activeElement).toBe(view.button);
  });

  it.each([
    ['fails to upload', pdf('new.pdf'), uploadCopy.failed],
    ['is the wrong one', pdf('new.docx'), copy.wrongFile],
  ])(
    'blocks the earlier file when a replacement %s until another pick',
    async (_name, file, text) => {
      const view = await openDialog();
      await fill();
      pick(file);
      if (file.name.endsWith('.pdf')) {
        const request = await sent(2);
        await act(async () => request.finish(500));
      }
      expect((await screen.findByRole('alert')).textContent).toBe(text);
      expect(screen.getByText(copy.uploaded, { selector: 'p' })).toBeTruthy();
      expect(blocked()).toBe(true);
      expect(screen.getByText(copy.needFile)).toBeTruthy();
      fireEvent.click(save());
      expect(view.calls('write')).toHaveLength(0);
      view.replies.complete = () =>
        Promise.resolve(json({ fileId: newFileId, kind: 'POLYGRAPH' }));
      await upload(pdf('third.pdf'));
      expect(blocked()).toBe(false);
      fireEvent.click(save());
      await waitFor(() => expect(view.bodies()).toHaveLength(1));
      expect(view.bodies()[0].fileId).toBe(newFileId);
    },
  );

  it('moves the focus to Retry or Upload when an upload ends', async () => {
    await openDialog();
    pick(pdf());
    const first = await sent();
    await act(async () => first.finish(500));
    await screen.findByRole('alert');
    expect(document.activeElement?.textContent).toBe(retry);
    fireEvent.click(document.activeElement!);
    const second = await sent(2);
    fireEvent.click(
      within(screen.getByRole('progressbar').parentElement!).getByRole(
        'button',
        { name: messages.common.cancel },
      ),
    );
    await act(async () => second.finish());
    expect(document.activeElement?.textContent).toBe(copy.upload);
    pick(pdf());
    const third = await sent(3);
    await act(async () => third.finish());
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('role')).toBe('radio'),
    );
  });

  it.each([
    [400, 'VALIDATION_ERROR', 'FILE_REQUIRED', copy.needFile],
    [409, 'FILE_NOT_READY', undefined, copy.failed],
    [409, 'POLYGRAPH_NOT_STARTED', undefined, copy.notStarted],
    [429, 'RATE_LIMITED', undefined, copy.failed],
    [500, 'INTERNAL', undefined, copy.failed],
  ])(
    'keeps the form after save answers %i %s',
    async (status, code, field, text) => {
      const view = await openDialog();
      view.replies.write = () =>
        Promise.resolve(
          json(
            {
              code,
              ...(field ? { errors: [{ path: 'body', code: field }] } : {}),
            },
            status,
          ),
        );
      await fill();
      fireEvent.click(save());
      await waitFor(() =>
        expect(
          within(screen.getByRole('dialog')).getByRole('alert').textContent,
        ).toBe(text),
      );
      expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
        'Усе гаразд',
      );
    },
  );

  it.each([403, 404, 409])(
    'closes as stale when save answers %i',
    async (status) => {
      const view = await openDialog();
      view.replies.write = () =>
        Promise.resolve(json({ code: 'STALE_STATE' }, status));
      await fill();
      fireEvent.click(save());
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByRole('alert').textContent).toBe(copy.stale);
    },
  );

  it('reuses the key after a network failure and changes it with the body', async () => {
    const view = await openDialog();
    view.replies.write = () => Promise.reject(new TypeError('offline'));
    await fill();
    for (const count of [1, 2]) {
      fireEvent.click(save());
      await waitFor(() => expect(view.keys()).toHaveLength(count));
      await waitFor(() => expect(save().getAttribute('aria-busy')).toBeNull());
    }
    comment('Інший коментар');
    fireEvent.click(save());
    await waitFor(() => expect(view.keys()).toHaveLength(3));
    const [first, second, third] = view.keys();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('closes when authority is gone', async () => {
    const view = await openDialog();
    await fill();
    view.current.mockReturnValue(false);
    fireEvent.click(save());
    expect(view.calls('write')).toHaveLength(0);
  });
});

describe('corrected result [POLY-03, D254]', () => {
  it('prefills the form and saves without a new file', async () => {
    const view = await openDialog(returned);
    expect(screen.getByText(copy.uploaded, { selector: 'p' })).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
      revision.comment,
    );
    expect(
      screen
        .getByRole('radio', { name: copy.decisions.FAILED })
        .getAttribute('aria-checked'),
    ).toBe('true');
    choose(copy.decisions.PASSED);
    fireEvent.click(save());
    await waitFor(() => expect(view.bodies()).toHaveLength(1));
    expect(view.bodies()[0]).toEqual({
      expectedVersion: 3,
      outcome: 'PASS',
      comment: revision.comment,
    });
  });

  it('sends the replacement file', async () => {
    const view = await openDialog(returned);
    expect(screen.getByRole('button', { name: copy.replace })).toBeTruthy();
    view.replies.intent = () =>
      Promise.resolve(
        json({
          fileId: newFileId,
          uploadUrl: 'https://storage.test/upload',
          contentType: 'application/pdf',
        }),
      );
    view.replies.complete = () =>
      Promise.resolve(json({ fileId: newFileId, kind: 'POLYGRAPH' }));
    await upload();
    fireEvent.click(save());
    await waitFor(() => expect(view.bodies()).toHaveLength(1));
    expect(view.bodies()[0].fileId).toBe(newFileId);
  });

  it('shows the return comment, saved outcome, comment and file', async () => {
    mountBlock(returned);
    expect(
      screen.getByText(
        copy.headHrCommentLine.replace('{comment}', 'Не той файл'),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        copy.resultLine.replace('{result}', copy.decisions.FAILED),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        copy.hrCommentLine.replace('{comment}', revision.comment!),
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: new RegExp(copy.openResult) }),
    ).toBeTruthy();
  });
});

const openButton = () =>
  screen.getByRole('button', { name: new RegExp(copy.openResult) });
const waiting: PolygraphPlanningRead = {
  latest: {
    ...attempt,
    status: 'PENDING_REVIEW',
    state: 'AWAITING_REVIEW',
    revisions: [revision],
  },
  actions: [],
};
const tab = () => ({
  opener: window as Window | null,
  close: vi.fn(),
  location: { replace: vi.fn() },
});

describe('conclusion PDF [POLY-04, D242]', () => {
  it('asks for the signed URL only on click and keeps it out of DOM and cache', async () => {
    const opened = tab();
    vi.stubGlobal(
      'open',
      vi.fn(() => opened),
    );
    const view = mountBlock(waiting);
    expect(view.calls('fileUrl')).toHaveLength(0);
    fireEvent.click(openButton());
    await waitFor(() =>
      expect(opened.location.replace).toHaveBeenCalledWith(
        'https://storage.test/read?token=secret',
      ),
    );
    expect(opened.opener).toBeNull();
    expect(String(view.calls('fileUrl')[0]?.[0])).toContain(
      `/polygraph/results/${resultId}/file-url?disposition=inline`,
    );
    expect(document.body.innerHTML).not.toContain('token=secret');
    expect(
      JSON.stringify(
        view.client
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data),
      ),
    ).not.toContain('token=secret');
  });

  it('downloads in place when the browser blocks the tab', async () => {
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const view = mountBlock(waiting);
    fireEvent.click(openButton());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(String(view.calls('fileUrl')[0]?.[0])).toContain(
      'disposition=attachment',
    );
  });

  it.each([403, 404, 409, 429, 500])(
    'closes the tab and reports %i',
    async (status) => {
      const opened = tab();
      vi.stubGlobal(
        'open',
        vi.fn(() => opened),
      );
      const view = mountBlock(waiting);
      view.replies.fileUrl = () => Promise.resolve(json({ code: 'X' }, status));
      fireEvent.click(openButton());
      expect((await screen.findByRole('alert')).textContent).toBe(
        messages.candidates.cv.downloadError,
      );
      expect(opened.close).toHaveBeenCalled();
      expect(opened.location.replace).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['waiting for review', 'AWAITING_REVIEW' as const, undefined],
    ['during a correction', 'AWAITING_RESULT' as const, undefined],
    ['after the decision', 'DECIDED' as const, 'FAILED' as const],
  ])(
    'gives an ordinary reader no outcome, comment or file %s',
    async (_name, state, result) => {
      mountBlock({
        latest: { ...reader, state, ...(result ? { result } : {}) },
        actions: [],
      });
      expect(screen.getByRole('status').textContent).toBe(
        result ? copy.decisions[result] : copy.states[state],
      );
      expect(document.body.textContent).not.toContain(copy.openResult);
      expect(document.body.textContent).not.toContain(
        copy.resultLine.split(':')[0]! + ':',
      );
      expect(screen.queryByRole('button')).toBeNull();
    },
  );
});

describe('protected data after a lost or changed attempt [POLY-04, D242]', () => {
  const inCache = (view: ReturnType<typeof mountWithAccess>) =>
    JSON.stringify(
      view.client
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data ?? null),
    );

  async function openOn() {
    const [button] = await screen.findAllByRole('button', {
      name: copy.recordResult,
    });
    await waitFor(() => expect(button!.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button!);
    await screen.findByRole('dialog', {}, { timeout: 5000 });
  }

  it('drops the text from the DOM and the cache when the upload finds no access', async () => {
    const view = mountWithAccess(returned);
    await openOn();
    expect(inCache(view)).toContain('Не той файл');
    view.replies.intent = () =>
      Promise.resolve(json({ code: 'NOT_FOUND' }, 404));
    view.replies.read = () => Promise.resolve(json({ code: 'NOT_FOUND' }, 404));
    pick(pdf());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(inCache(view)).not.toContain('Не той файл'));
    expect(document.body.textContent).not.toContain('Не той файл');
    expect(document.body.textContent).not.toContain(revision.comment);
  });

  it('reads the polygraph again after a stale upload', async () => {
    const view = mountWithAccess(returned);
    await openOn();
    const before = view.calls('read').length;
    view.replies.intent = () =>
      Promise.resolve(json({ code: 'STALE_STATE' }, 409));
    pick(pdf());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(view.calls('read').length).toBeGreaterThan(before),
    );
    expect(screen.getByText(copy.stale)).toBeTruthy();
  });

  it('closes the dialog and its prefilled text when the read turns neutral', async () => {
    const view = await openDialog(returned);
    view.serve({
      latest: { ...reader, state: 'AWAITING_RESULT' },
      actions: [],
    });
    await act(() => view.client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.textContent).not.toContain(revision.comment);
    expect(screen.getByRole('alert').textContent).toBe(copy.stale);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('role')).toBe('status'),
    );
  });

  it('keeps the dialog while its own write is in flight', async () => {
    const view = await openDialog(returned);
    let answer: ((response: Response) => void) | undefined;
    view.replies.write = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    fireEvent.click(save());
    await waitFor(() => expect(view.calls('write')).toHaveLength(1));
    view.serve({ latest: waiting.latest, actions: [] });
    await act(() => view.client.invalidateQueries());
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => answer?.(json(saved)));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement?.getAttribute('role')).toBe('status');
  });
});

describe('file author [POLY-05-3]', () => {
  it.each([
    [true, ''],
    [false, ` · ${messages.common.inactive}`],
  ])('shows date and author, active %s', (recordedByActive, suffix) => {
    mountBlock({
      latest: {
        ...waiting.latest!,
        revisions: [{ ...revision, recordedByActive }],
      },
      actions: [],
    });
    expect(
      screen.getByText(`14.01.2027, 13:00 · Ірина Коваль${suffix}`),
    ).toBeTruthy();
  });
});
