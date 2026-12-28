import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MyTasks } from '@/components/home/my-tasks';
import type { MyTasks as MyTasksData, TaskItem } from '@/lib/schemas/tasks';
import messages from '@/messages/uk.json';

const source = vi.hoisted(() => ({
  load: (): Promise<unknown> => Promise.resolve(null),
}));
vi.mock('@/lib/queries/tasks', () => ({
  myTasksQuery: () =>
    queryOptions({
      queryKey: ['tasks', 'me'],
      queryFn: () => source.load(),
      retry: false,
    }),
}));

const card = vi.hoisted(() => ({
  load: (): Promise<unknown> => Promise.resolve(null),
}));
vi.mock('@/lib/queries/candidate-card', () => ({
  candidateCardQuery: (id: string) =>
    queryOptions({
      queryKey: ['candidate', id],
      queryFn: () => card.load(),
      retry: false,
    }),
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/toast', () => ({ toast: { error: toastError } }));
vi.mock('@/components/applications/pipeline-dialog', () => ({
  default: function PipelineDialogStub(props: {
    kind: string;
    onBehalf: boolean;
    openedVersion: number;
    candidate: { fullName: string };
    onClose: () => void;
    onDone: () => void;
    onCloseAutoFocus: (event: { preventDefault: () => void }) => void;
  }) {
    const close = useRef(props.onCloseAutoFocus);
    useEffect(() => {
      close.current = props.onCloseAutoFocus;
    });
    useEffect(
      () => () => {
        setTimeout(() => close.current({ preventDefault: () => undefined }));
      },
      [],
    );
    return createElement(
      'div',
      { role: 'dialog' },
      `${props.kind} ${props.onBehalf} ${props.openedVersion} ${props.candidate.fullName}`,
      createElement('button', { onClick: props.onClose }, 'close-stub'),
      createElement('button', { onClick: props.onDone }, 'done-stub'),
    );
  },
}));

vi.mock('@/components/interviews/interview-dialog-host', () => ({
  default: (props: { kind: string; openedVersion: number }) =>
    createElement(
      'div',
      { role: 'dialog' },
      `${props.kind} ${props.openedVersion}`,
    ),
}));

const t = messages.dashboard.tasks;

const base = (n: number) => ({
  applicationId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateId: `11111111-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateName: `Кандидат ${n}`,
  vacancyId: '22222222-0000-4000-8000-000000000001',
  vacancyTitle: 'Медіабаєр — Facebook',
  source: 'SYSTEM' as const,
  at: '2026-11-13T10:00:00.000Z',
});

const serve = (items: TaskItem[], total = items.length) => {
  const data: MyTasksData = { items, total };
  source.load = () => Promise.resolve(data);
};

function show() {
  const client = new QueryClient();
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(MyTasks),
      }),
    }),
  );
  return client;
}

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

describe('My tasks block [STORY-UI-01-3, D196]', () => {
  it('renders every kind with its copy, date and a link to the candidate card', async () => {
    serve([
      {
        ...base(1),
        kind: 'TL_DECISION',
        overdue: true,
        recruiterName: 'Олена Коваль',
        recruiterSummary: 'Три роки у Facebook Ads, готовий до відряджень.',
      },
      {
        ...base(2),
        kind: 'TL_RECORDED',
        outcome: 'ACCEPTED',
        actorName: 'Ірина Мельник',
      },
      { ...base(3), kind: 'START_SCREENING' },
      { ...base(4), kind: 'HAND_OVER', meetMissing: true },
      { ...base(5), kind: 'TL_SILENT', teamLeadName: 'Василь Шевченко' },
    ]);
    show();
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    const text = rows.map((row) => row.textContent ?? '');
    expect(text[0]).toContain(t.kind.TL_DECISION);
    expect(text[0]).toContain(t.overdue);
    expect(text[0]).toContain('Рекрутер: Олена Коваль');
    expect(text[0]).toContain(
      'Три роки у Facebook Ads, готовий до відряджень.',
    );
    expect(screen.getByText(/Три роки/).className).toContain('md:hidden');
    expect(screen.getByText(/Три роки/).className).toContain('line-clamp-2');
    expect(text[1]).toContain(t.kind.TL_RECORDED);
    expect(text[1]).toContain('Прийнято · Ірина Мельник');
    expect(text[1]).toContain('13.11.2026');
    expect(text[2]).toContain(t.kind.START_SCREENING);
    expect(text[2]).toContain('З 13.11.2026');
    expect(text[3]).toContain(t.noMeet);
    expect(text[4]).toContain('Тімлід Василь Шевченко не відповів');
    expect(text[0]).toContain('Кандидат 1 · Медіабаєр — Facebook');
    const hrefs = screen
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs[0]).toBe(
      '/candidates/11111111-0000-4000-8000-000000000001?app=00000000-0000-4000-8000-000000000001',
    );
    expect(hrefs).toHaveLength(5);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('shows the six polygraph titles without buttons or an overdue mark [UI-01, D252]', async () => {
    const kinds = [
      'POLYGRAPH_ASSIGN',
      'POLYGRAPH_SCHEDULE',
      'POLYGRAPH_UPLOAD',
      'POLYGRAPH_RESCHEDULE',
      'POLYGRAPH_REVIEW',
    ] as const;
    serve(kinds.map((kind, index) => ({ ...base(index + 1), kind })));
    show();
    const rows = await screen.findAllByRole('listitem');
    expect(
      rows.map((row) => row.querySelector('a span span')?.textContent),
    ).toEqual([
      'Призначте HR-менеджера на поліграф',
      'Призначте поліграф',
      'Завантажте висновок поліграфа',
      'Перепризначте поліграф',
      'Перевірте результат поліграфа',
    ]);
    expect(rows[0]!.textContent).not.toContain('13.11');
    expect(rows[2]!.textContent).toContain('13.11, 12:00');
    expect(screen.queryByRole('button', { name: /поліграф/i })).toBeNull();
    expect(screen.queryByText(t.overdue)).toBeNull();
  });

  it('shows the accepted offer elsewhere as a link without date or buttons [ROUTE-11, D188]', async () => {
    serve([{ ...base(1), kind: 'OFFER_ACCEPTED_ELSEWHERE' }]);
    show();
    const [row] = await screen.findAllByRole('listitem');
    expect(row!.textContent).toBe(
      'Офер прийнято: перевірте іншу кандидатуруКандидат 1 · Медіабаєр — Facebook',
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/candidates/11111111-0000-4000-8000-000000000001?app=00000000-0000-4000-8000-000000000001',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['OFFER_CREATE', 'Створіть офер'],
    ['OFFER_SEND', 'Надішліть офер'],
    ['OFFER_ANSWER', 'Внесіть відповідь на офер'],
    ['OFFER_RENEW', 'Нова версія оферу або відмова'],
  ] as const)(
    'shows %s as a link to the card without date or buttons [UI-01, D276]',
    async (kind, title) => {
      serve([{ ...base(1), kind }]);
      show();
      const [row] = await screen.findAllByRole('listitem');
      expect(row!.textContent).toBe(
        `${title}Кандидат 1 · Медіабаєр — Facebook`,
      );
      expect(screen.getByRole('link').getAttribute('href')).toBe(
        '/candidates/11111111-0000-4000-8000-000000000001?app=00000000-0000-4000-8000-000000000001#offer',
      );
      expect(screen.queryByRole('button')).toBeNull();
    },
  );

  it('shows the probation rows with their day texts and no buttons [PROB-06, D289]', async () => {
    serve([
      {
        ...base(1),
        kind: 'PROBATION_FIRST_DAY',
        overdue: false,
        at: '2027-02-28T22:00:00.000Z',
      },
      {
        ...base(2),
        kind: 'PROBATION_FIRST_DAY',
        overdue: true,
        at: '2027-02-28T22:00:00.000Z',
      },
      {
        ...base(3),
        kind: 'PROBATION_ENDING',
        daysLeft: 14,
        at: '2027-05-28T21:00:00.000Z',
      },
      {
        ...base(4),
        kind: 'PROBATION_ENDING',
        daysLeft: 0,
        at: '2027-05-28T21:00:00.000Z',
      },
      {
        ...base(5),
        kind: 'PROBATION_OVERDUE',
        overdue: true,
        at: '2027-05-28T21:00:00.000Z',
      },
    ]);
    show();
    const rows = within(await screen.findByRole('list')).getAllByRole(
      'listitem',
    );
    const text = rows.map((row) => row.textContent ?? '');
    expect(text[0]).toContain(t.kind.PROBATION_FIRST_DAY);
    expect(text[0]).toContain('Планований перший день: 01.03.2027');
    expect(text[0]).not.toContain(t.overdue);
    expect(text[1]).toContain(t.overdue);
    expect(text[2]).toContain(t.kind.PROBATION_ENDING);
    expect(text[2]).toContain('Залишилось 14 дн.');
    expect(text[2]).toContain('Випробування до 29.05.2027');
    expect(text[3]).toContain(t.probationLastDay);
    expect(text[3]).not.toContain('Залишилось');
    expect(text[4]).toContain(t.kind.PROBATION_OVERDUE);
    expect(text[4]).toContain('Випробування до 29.05.2027');
    expect(text[4]).toContain(t.overdue);
    for (const [index, row] of rows.entries()) {
      expect(within(row).queryByRole('button')).toBeNull();
      expect(within(row).getByRole('link').getAttribute('href')).toBe(
        `/candidates/${base(index + 1).candidateId}?app=${base(index + 1).applicationId}`,
      );
    }
    for (const row of [rows[1]!, rows[2]!, rows[4]!])
      expect(row.querySelector('.max-md\\:basis-full')).not.toBeNull();
  });

  it.each([1440, 390])(
    'links the filled vacancy rows to their cards at %ipx [VAC-02, D285]',
    async (width) => {
      window.innerWidth = width;
      serve([
        { ...base(1), kind: 'VACANCY_REOPEN' },
        { ...base(2), kind: 'VACANCY_FILLED_CHECK' },
      ]);
      show();
      const rows = within(await screen.findByRole('list')).getAllByRole(
        'listitem',
      );
      expect(rows.map((row) => row.textContent)).toEqual([
        expect.stringContaining(t.kind.VACANCY_REOPEN),
        expect.stringContaining(t.kind.VACANCY_FILLED_CHECK),
      ]);
      expect(
        rows.map((row) => within(row).getByRole('link').getAttribute('href')),
      ).toEqual([
        `/vacancies/${base(1).vacancyId}`,
        `/candidates/${base(2).candidateId}?app=${base(2).applicationId}`,
      ]);
      for (const row of rows) {
        expect(row.textContent).toContain('13.11.2026');
        expect(row.textContent).not.toContain(t.overdue);
        expect(within(row).queryByRole('button')).toBeNull();
        expect(row.querySelector('.max-md\\:basis-full')).not.toBeNull();
      }
    },
  );

  it('names the after-failure task [UI-01, D252]', async () => {
    serve([{ ...base(1), kind: 'POLYGRAPH_AFTER_FAIL' }]);
    show();
    await screen.findByText('Поліграф: відмовте або призначте ще раз');
  });

  it('links a mention to the comments of its application, without date, text or buttons [CAND-04, D233]', async () => {
    serve([{ ...base(1), kind: 'MENTION' }]);
    show();
    const [row] = await screen.findAllByRole('listitem');
    expect(row!.textContent).toBe(
      `${t.kind.MENTION}Кандидат 1 · Медіабаєр — Facebook`,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/candidates/11111111-0000-4000-8000-000000000001?app=00000000-0000-4000-8000-000000000001&tab=comments',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the time, the missed side and the overdue mark on the interview rows [UI-01]', async () => {
    serve([
      { ...base(1), kind: 'SCHEDULE_INTERVIEW' },
      {
        ...base(2),
        at: '2026-12-28T13:00:00.000Z',
        kind: 'ENTER_RESULT',
        overdue: true,
      },
      { ...base(3), kind: 'REAPPOINT', noShowBy: 'TL' },
      {
        ...base(4),
        kind: 'RESULT_RECORDED',
        outcome: 'REJECT',
        actorName: 'Ірина Мельник',
      },
      { ...base(5), kind: 'REAPPOINT', noShowBy: 'CANDIDATE' },
    ]);
    show();
    const rows = await screen.findAllByRole('listitem');
    const text = rows.map((row) => row.textContent ?? '');
    const interview = messages.applications.pipeline.interview;
    expect(text[0]).toContain(t.kind.SCHEDULE_INTERVIEW);
    expect(text[0]).not.toMatch(/\d{2}:\d{2}/);
    expect(text[1]).toContain('28.12');
    expect(text[1]).toContain('15:00');
    expect(text[1]).toContain(t.overdue);
    expect(text[2]).toContain(interview.noShowTl);
    expect(text[3]).toContain('Не пройдено · Ірина Мельник');
    expect(text[4]).toContain(interview.noShowCandidate);
    expect(screen.getAllByRole('link')).toHaveLength(5);
  });

  it('gives the phone buttons to the result and the new time rows only', async () => {
    serve([
      { ...base(1), kind: 'ENTER_RESULT', overdue: false },
      { ...base(2), kind: 'CONFIRM_TIME' },
      { ...base(3), kind: 'REVIEW_TIME' },
    ]);
    show();
    const rows = await screen.findAllByRole('listitem');
    const names = rows.map((row) =>
      within(row)
        .queryAllByRole('button')
        .map((item) => item.textContent),
    );
    const interview = messages.applications.pipeline.interview;
    expect(names).toEqual([
      [interview.notPass, interview.pass],
      [interview.confirmTime],
      [],
    ]);
    const result = within(rows[0]!).getAllByRole('button')[0]!;
    expect(
      document.getElementById(result.getAttribute('aria-describedby')!)
        ?.textContent,
    ).toContain(base(1).vacancyTitle);
  });

  it('links the pick task to the card without a date or buttons [ROUTE-08]', async () => {
    serve([{ ...base(1), kind: 'CHOOSE_NEXT_TL' }]);
    show();
    const row = await screen.findByRole('listitem');
    expect(row.textContent).toContain(t.kind.CHOOSE_NEXT_TL);
    expect(row.textContent).not.toMatch(/\d{2}\.\d{2}\.\d{4}/);
    expect(within(row).getByRole('link').getAttribute('href')).toContain(
      '?app=',
    );
    expect(within(row).queryByRole('button')).toBeNull();
  });

  it('shows no date for a handover without a screening time', async () => {
    serve([{ ...base(1), at: null, kind: 'HAND_OVER', meetMissing: true }]);
    show();
    const row = (await screen.findByRole('listitem')).textContent ?? '';
    expect(row).toContain(t.noMeet);
    expect(row).not.toMatch(/\d{2}\.\d{2}\.\d{4}/);
  });

  it('shows the declined outcome and a task without names', async () => {
    serve([
      {
        ...base(1),
        candidateName: null,
        kind: 'TL_RECORDED',
        outcome: 'DECLINED',
        actorName: null,
      },
      { ...base(2), kind: 'TL_SILENT', teamLeadName: null },
    ]);
    show();
    await screen.findByRole('list');
    expect(screen.getByText(/Відхилено/).textContent).toBe('Відхилено');
    expect(screen.getByText(/Кандидат без імені/).textContent).toContain(
      t.noName,
    );
    expect(screen.getByText(t.kind.TL_SILENT)).toBeTruthy();
  });

  it('shows the count in the heading, five rows first and ten more on «Показати ще»', async () => {
    serve(
      Array.from({ length: 17 }, (_, index) => ({
        ...base(index + 1),
        kind: 'START_SCREENING' as const,
      })),
    );
    show();
    const heading = await screen.findByRole('heading', {
      name: 'Мої задачі (17)',
    });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: t.showMore }));
    expect(screen.getAllByRole('listitem')).toHaveLength(15);
    fireEvent.click(screen.getByRole('button', { name: t.showMore }));
    expect(screen.getAllByRole('listitem')).toHaveLength(17);
    expect(screen.queryByRole('button', { name: t.showMore })).toBeNull();
  });

  it('caps the badge at 99+ with a spoken label', async () => {
    serve(
      Array.from({ length: 6 }, (_, index) => ({
        ...base(index + 1),
        kind: 'START_SCREENING' as const,
      })),
      99,
    );
    show();
    const heading = await screen.findByRole('heading', {
      name: t.overflowLabel,
    });
    expect(heading.textContent).toBe('Мої задачі (99+)');
  });

  it('shows the empty state without a number in the heading', async () => {
    serve([]);
    show();
    expect(await screen.findByText(t.empty)).toBeTruthy();
    expect(screen.getByRole('heading', { name: t.title })).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows loading first, then an error with a retry that reloads the block only', async () => {
    source.load = () => Promise.reject(new Error('down'));
    show();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(t.failedTitle);
    serve([{ ...base(1), kind: 'START_SCREENING' }]);
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByRole('list')).toBeTruthy();
  });
});

const decisionTask: TaskItem = {
  ...base(1),
  kind: 'TL_DECISION',
  overdue: false,
  recruiterName: null,
  recruiterSummary: null,
};

const serveCard = (actions: { action: string; onBehalf: boolean }[]) => {
  card.load = () =>
    Promise.resolve({
      id: decisionTask.candidateId,
      fullName: 'Кандидат 1',
      applications: [{ id: decisionTask.applicationId, version: 7, actions }],
    });
};

const button = (label: string) =>
  screen.findByRole('button', {
    name: label.replace('{name}', 'Кандидат 1'),
  });

describe('Team Lead decision from the home block [STORY-UI-01-3, PIPE-09]', () => {
  it('offers the two buttons on a pending decision only, outside the row link', async () => {
    serve([decisionTask, { ...base(2), kind: 'START_SCREENING' }]);
    show();
    const accept = await button(t.decide.acceptLabel);
    expect(accept.closest('a')).toBeNull();
    expect(screen.getAllByRole('button', { name: /кандидата/ })).toHaveLength(
      2,
    );
  });

  it('opens the pipeline dialog with the version of a freshly read card', async () => {
    serve([decisionTask]);
    serveCard([{ action: 'TL_DECLINE', onBehalf: false }]);
    show();
    const decline = await button(t.decide.declineLabel);
    fireEvent.click(decline);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('decline false 7 Кандидат 1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'close-stub' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toastError).not.toHaveBeenCalled();
  });

  it.each([
    ['stale', () => serveCard([{ action: 'TL_ACCEPT', onBehalf: true }])],
    [
      'loadFailed',
      () => {
        card.load = () => Promise.reject(new Error('offline'));
      },
    ],
  ] as const)('tells why no dialog opens: %s', async (failure, prepare) => {
    toastError.mockClear();
    serve([decisionTask]);
    prepare();
    show();
    fireEvent.click(await button(t.decide.acceptLabel));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        messages.applications.pipeline.error[failure],
        expect.anything(),
      ),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

const second: TaskItem = {
  ...base(2),
  kind: 'TL_DECISION',
  overdue: false,
  recruiterName: null,
  recruiterSummary: null,
};

const openDecline = async () => {
  fireEvent.click(await button(t.decide.declineLabel));
  return screen.findByRole('dialog');
};

const stub = (dialog: HTMLElement, name: 'close' | 'done') =>
  fireEvent.click(within(dialog).getByRole('button', { name: `${name}-stub` }));

const rowLink = (n: number) =>
  screen.getByRole('link', { name: new RegExp(`Кандидат ${n}`) });

const heading = () => screen.getByRole('heading', { level: 2 });

describe('Team Lead decision: network, retries and focus [UI-01, PIPE-09]', () => {
  it('says the card did not load when the phone is offline', async () => {
    toastError.mockClear();
    serve([decisionTask]);
    card.load = () => Promise.reject(new TypeError('Failed to fetch'));
    show();
    const accept = await button(t.decide.acceptLabel);
    onlineManager.setOnline(false);
    fireEvent.click(accept);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        messages.applications.pipeline.error.loadFailed,
        expect.anything(),
      ),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reads the card once while the first tap is pending', async () => {
    serve([decisionTask]);
    serveCard([{ action: 'TL_DECLINE', onBehalf: false }]);
    const answer = await card.load();
    let release: () => void = () => undefined;
    const load = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () => resolve(answer);
        }),
    );
    card.load = load;
    show();
    const decline = await button(t.decide.declineLabel);
    fireEvent.click(decline);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(decline.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(decline);
    fireEvent.click(await button(t.decide.acceptLabel));
    release();
    expect((await screen.findByRole('dialog')).textContent).toContain(
      'decline',
    );
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the list under an open dialog when a refetch fails, then focuses the heading', async () => {
    serve([decisionTask]);
    serveCard([{ action: 'TL_DECLINE', onBehalf: false }]);
    const client = show();
    const dialog = await openDecline();
    source.load = () => Promise.reject(new Error('offline'));
    await client.refetchQueries({ queryKey: ['tasks', 'me'] });
    expect(screen.getByRole('listitem', { hidden: true })).toBeTruthy();
    expect(screen.queryByText(t.failedTitle)).toBeNull();
    stub(dialog, 'close');
    await screen.findByText(t.failedTitle);
    await waitFor(() => expect(document.activeElement).toBe(heading()));
  });

  it('focuses the next row after a decision, and keeps it when the row leaves', async () => {
    serve([decisionTask, second]);
    serveCard([{ action: 'TL_DECLINE', onBehalf: false }]);
    const client = show();
    stub(await openDecline(), 'done');
    await waitFor(() => expect(document.activeElement).toBe(rowLink(2)));
    serve([second]);
    await client.refetchQueries({ queryKey: ['tasks', 'me'] });
    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(1),
    );
    expect(document.activeElement).toBe(rowLink(2));
  });

  it.each<[string, TaskItem[], () => HTMLElement]>([
    ['the next row', [second], () => rowLink(2)],
    ['the heading', [], heading],
  ])(
    'moves focus to %s when a stale result removes the row',
    async (_, rest, target) => {
      serve([decisionTask, ...rest]);
      serveCard([]);
      show();
      const accept = await screen.findByRole('button', {
        name: t.decide.acceptLabel.replace('{name}', 'Кандидат 1'),
      });
      accept.focus();
      serve(rest);
      fireEvent.click(accept);
      await waitFor(() => expect(accept.isConnected).toBe(false));
      await waitFor(() => expect(document.activeElement).toBe(target()));
    },
  );

  it('keeps the approved button name and adds the vacancy as its description', async () => {
    serve([decisionTask]);
    show();
    const accept = await button(t.decide.acceptLabel);
    const id = accept.getAttribute('aria-describedby')!;
    expect(document.getElementById(id)?.textContent).toBe(
      decisionTask.vacancyTitle,
    );
  });
});

describe('Team Lead decision on a blocked vacancy [PIPE-09]', () => {
  it.each([
    ['VACANCY_ON_HOLD', messages.applications.pipeline.error.onHold],
    ['VACANCY_CLOSED', messages.applications.pipeline.error.notOpen],
  ])(
    'gives the real reason for %s on accept and still declines',
    async (reason, text) => {
      toastError.mockClear();
      serve([decisionTask]);
      card.load = () =>
        Promise.resolve({
          id: decisionTask.candidateId,
          fullName: 'Кандидат 1',
          applications: [
            {
              id: decisionTask.applicationId,
              version: 7,
              owner: { fullName: 'Олена Коваль' },
              actions: [{ action: 'TL_DECLINE', onBehalf: false }],
              blocked: [{ action: 'TL_ACCEPT', reason }],
            },
          ],
        });
      show();
      fireEvent.click(await button(t.decide.acceptLabel));
      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith(text, expect.anything()),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect((await openDecline()).textContent).toContain('decline');
      expect(toastError).toHaveBeenCalledTimes(1);
    },
  );
});

describe('interview actions from the home block [RESCH-02, PIPE-08]', () => {
  const interview = messages.applications.pipeline.interview;

  it.each([
    ['ENTER_RESULT', interview.pass, 'TL_INTERVIEW_PASS', 'pass'],
    ['ENTER_RESULT', interview.notPass, 'TL_INTERVIEW_REJECT', 'notPass'],
    [
      'CONFIRM_TIME',
      interview.confirmTime,
      'TL_CONFIRM_COUNTER',
      'acceptCounter',
    ],
  ] as const)(
    '%s opens %s on a fresh card',
    async (kind, label, action, dialog) => {
      const item: TaskItem =
        kind === 'ENTER_RESULT'
          ? { ...base(1), kind, overdue: false }
          : { ...base(1), kind };
      serve([item]);
      serveCard([{ action, onBehalf: false }]);
      show();
      fireEvent.click(await screen.findByRole('button', { name: label }));
      expect((await screen.findByRole('dialog')).textContent).toBe(
        `${dialog} 7`,
      );
    },
  );
});
