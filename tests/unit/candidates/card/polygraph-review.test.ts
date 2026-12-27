import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  focusTargetAfterClose,
  focusTargetAfterSuccess,
} from '@/components/candidates/candidate-card-action-focus';
import type { PolygraphPlanningRead } from '@/lib/schemas/polygraph-read';
import messages from '@/messages/uk.json';
import {
  attempt,
  copy,
  fileId,
  id,
  json,
  mountBlock,
  reader,
  resultId,
  revision,
} from './polygraph-result-harness';

const reject = messages.candidates.close.rejectConfirm;
const pipelineError = messages.applications.pipeline.error;
const review = {
  ...attempt,
  status: 'PENDING_REVIEW' as const,
  state: 'AWAITING_REVIEW' as const,
  revisions: [revision],
};
const passed = {
  ...review,
  revisions: [{ ...revision, outcome: 'PASS' as const }],
};
const waiting: PolygraphPlanningRead = {
  latest: review,
  actions: ['RETURN', 'CONFIRM', 'NOT_CONFIRM'],
};
const failed: PolygraphPlanningRead = {
  latest: {
    ...review,
    status: 'FAILED',
    state: 'DECIDED',
    result: 'FAILED',
    reviewComment: 'Перевірив',
  },
  actions: ['RETAKE', 'REJECT'],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openAction(data: PolygraphPlanningRead, name: string) {
  const view = mountBlock(data);
  const [button] = screen.getAllByRole('button', { name });
  fireEvent.click(button!);
  const dialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
  return { ...view, button: button!, dialog };
}
type View = Awaited<ReturnType<typeof openAction>>;
const confirmIn = (view: View, name: string) =>
  within(view.dialog).getByRole('button', { name });
const type = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });

describe('Head HR review [POLY-05, T14]', () => {
  it.each([
    [passed, copy.decisions.PASSED, copy.confirmPass],
    [review, copy.decisions.FAILED, copy.confirmFail],
  ])(
    'states the outcome and next step before confirming',
    async (latest, label, next) => {
      const view = await openAction({ ...waiting, latest }, copy.confirm);
      expect(view.dialog.textContent).toContain(
        copy.resultLine.replace('{result}', label),
      );
      expect(view.dialog.textContent).toContain(next);
      fireEvent.click(confirmIn(view, copy.confirm));
      fireEvent.click(confirmIn(view, copy.confirm));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(view.bodies()).toEqual([
        { expectedVersion: 3, decision: 'CONFIRM' },
      ]);
      expect(String(view.calls('write')[0]?.[0])).toContain(
        '/polygraph/review',
      );
    },
  );

  it('sends an optional confirm comment and refuses hidden characters', async () => {
    const view = await openAction(waiting, copy.confirm);
    type('a\u200Bb');
    expect(confirmIn(view, copy.confirm).getAttribute('aria-disabled')).toBe(
      'true',
    );
    type('Згоден');
    fireEvent.click(confirmIn(view, copy.confirm));
    await waitFor(() => expect(view.bodies()).toHaveLength(1));
    expect(view.bodies()[0].comment).toBe('Згоден');
  });

  it.each([
    [copy.notConfirm, '/polygraph/review', { decision: 'NOT_CONFIRM' }],
    [copy.return, '/polygraph/return', {}],
  ])('%s requires a comment', async (name, path, extra) => {
    const view = await openAction(waiting, name);
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    expect(view.dialog.textContent).toContain(
      messages.candidates.close.needComment,
    );
    fireEvent.click(confirmIn(view, name));
    expect(view.calls('write')).toHaveLength(0);
    type('Потрібна перевірка');
    fireEvent.click(confirmIn(view, name));
    await waitFor(() => expect(view.bodies()).toHaveLength(1));
    expect(view.bodies()[0]).toEqual({
      expectedVersion: 3,
      comment: 'Потрібна перевірка',
      ...extra,
    });
    expect(String(view.calls('write')[0]?.[0])).toContain(path);
  });

  it.each([
    ['VACANCY_ON_HOLD', pipelineError.onHold],
    ['VACANCY_NOT_OPEN', pipelineError.notOpen],
  ])('shows the server refusal %s and stays open', async (code, text) => {
    const view = await openAction({ ...waiting, latest: passed }, copy.confirm);
    view.replies.write = () => Promise.resolve(json({ code }, 409));
    fireEvent.click(confirmIn(view, copy.confirm));
    await waitFor(() =>
      expect(within(view.dialog).getByRole('alert').textContent).toBe(text),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('keeps the vacancy refusal in the block when the action is gone', async () => {
    const view = await openAction({ ...waiting, latest: passed }, copy.confirm);
    view.replies.write = () => {
      view.serve({ latest: passed, actions: ['RETURN', 'NOT_CONFIRM'] });
      return Promise.resolve(json({ code: 'VACANCY_ON_HOLD' }, 409));
    };
    fireEvent.click(confirmIn(view, copy.confirm));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('alert').textContent).toBe(pipelineError.onHold);
  });

  it.each([403, 404, 409])('closes as stale after %i', async (status) => {
    const view = await openAction(waiting, copy.confirm);
    view.replies.write = () =>
      Promise.resolve(json({ code: 'STALE_STATE' }, status));
    fireEvent.click(confirmIn(view, copy.confirm));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('alert').textContent).toBe(copy.stale);
  });

  it.each([429, 500])('keeps the comment after %i', async (status) => {
    const view = await openAction(waiting, copy.return);
    view.replies.write = () => Promise.resolve(json({ code: 'X' }, status));
    type('Не той файл');
    fireEvent.click(confirmIn(view, copy.return));
    await waitFor(() =>
      expect(within(view.dialog).getByRole('alert').textContent).toBe(
        copy.failed,
      ),
    );
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
      'Не той файл',
    );
  });

  it('returns focus to the button on cancel', async () => {
    const view = await openAction(waiting, copy.notConfirm);
    fireEvent.keyDown(view.dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(view.button);
  });
});

describe('retake and rejection [POLY-05, T14b-T14d, D183]', () => {
  it('assigns a retake to the previous HR by default with a comment', async () => {
    const view = await openAction(
      { ...failed, latest: { ...failed.latest!, hrUserId: resultId } },
      copy.retake,
    );
    expect(view.dialog.textContent).toContain(copy.retakeNotice);
    await waitFor(() =>
      expect(
        screen
          .getByRole('radio', { name: 'Другий HR' })
          .getAttribute('aria-checked'),
      ).toBe('true'),
    );
    fireEvent.click(confirmIn(view, copy.retake));
    expect(view.calls('write')).toHaveLength(0);
    type('Повторна перевірка');
    fireEvent.click(confirmIn(view, copy.retake));
    await waitFor(() => expect(view.bodies()).toHaveLength(1));
    expect(view.bodies()[0]).toEqual({
      expectedVersion: 3,
      hrUserId: resultId,
      comment: 'Повторна перевірка',
    });
    expect(String(view.calls('write')[0]?.[0])).toContain('/polygraph/retake');
  });

  it('names a refused HR', async () => {
    const view = await openAction(failed, copy.retake);
    view.replies.write = () =>
      Promise.resolve(
        json(
          {
            code: 'VALIDATION_ERROR',
            errors: [{ path: 'body.hrUserId', code: 'not_eligible' }],
          },
          400,
        ),
      );
    await screen.findByRole('radio', { name: 'Перший HR' });
    type('Ще раз');
    fireEvent.click(confirmIn(view, copy.retake));
    await waitFor(() =>
      expect(within(view.dialog).getByRole('alert').textContent).toBe(
        copy.notEligible,
      ),
    );
  });

  it('hands the rejection to the card close dialog with the reserved reason', () => {
    const onReject = vi.fn();
    mountBlock(failed, onReject);
    const button = screen.getByRole('button', { name: reject });
    fireEvent.click(button);
    expect(onReject).toHaveBeenCalledWith('POLYGRAPH_FAILED');
    expect(
      focusTargetAfterClose(document.body, 'reject', 'POLYGRAPH_FAILED'),
    ).toBe(button);
    expect(focusTargetAfterClose(document.body, 'reject')).toBeNull();
  });

  it('returns focus to the block status after a saved rejection', () => {
    mountBlock(failed, vi.fn());
    const heading = document.body.appendChild(document.createElement('h1'));
    expect(focusTargetAfterSuccess(document.body, 'POLYGRAPH_FAILED')).toBe(
      screen.getByRole('status'),
    );
    expect(focusTargetAfterSuccess(document.body)).toBe(heading);
    heading.remove();
  });

  it('offers no action the server did not list', () => {
    mountBlock({ latest: failed.latest, actions: [] }, vi.fn());
    for (const name of [copy.retake, reject, copy.confirm, copy.recordResult])
      expect(screen.queryByRole('button', { name })).toBeNull();
  });
});

describe('attempts and files [POLY-04, D242, D243]', () => {
  const earlier = {
    ...attempt,
    id: resultId,
    attemptNo: 1,
    status: 'NOT_CONFIRMED' as const,
    state: 'DECIDED' as const,
    result: 'NOT_CONFIRMED' as const,
    reviewComment: 'Сумнівно',
    revisions: [
      {
        ...revision,
        id: fileId,
        returnedBy: id,
        returnedAt: '2027-01-15T08:00:00.000Z',
        returnComment: 'Не той файл',
      },
      { ...revision, revisionNo: 2, comment: 'Виправлено' },
    ],
  };
  const current = { ...attempt, attemptNo: 2 };

  it('shows the number and every earlier attempt closed, with its files', () => {
    mountBlock({
      latest: current,
      attempts: [current, earlier],
      actions: [],
    });
    expect(
      screen.getByText(copy.attempt.replace('{number}', '2')),
    ).toBeTruthy();
    const summary = screen.getByText(
      `${copy.attempt.replace('{number}', '1')} · ${copy.decisions.NOT_CONFIRMED}`,
    );
    const details = summary.closest('details')!;
    expect(details.open).toBe(false);
    for (const text of [
      copy.headHrCommentLine.replace('{comment}', 'Сумнівно'),
      copy.headHrCommentLine.replace('{comment}', 'Не той файл'),
      copy.hrCommentLine.replace('{comment}', 'Виправлено'),
    ])
      expect(details.textContent).toContain(text);
    expect(
      within(details).getAllByRole('button', {
        name: new RegExp(copy.openResult),
        hidden: true,
      }),
    ).toHaveLength(2);
  });

  it('gives an ordinary reader no earlier attempts or files', () => {
    mountBlock({
      latest: { ...reader, state: 'DECIDED', result: 'NOT_CONFIRMED' },
      actions: [],
    });
    expect(document.querySelector('details')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.body.textContent).not.toContain('Спроба');
  });
});
