import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactElement } from 'react';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { queryKeys } from '@/lib/query-keys';
import { vi } from 'vitest';
import CandidatePolygraph from '@/components/candidates/polygraph/candidate-polygraph';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import type { PolygraphPlanningRead } from '@/lib/schemas/polygraph-read';
import messages from '@/messages/uk.json';

export const id = '11111111-1111-4111-8111-111111111111';
export const resultId = '22222222-2222-4222-8222-222222222222';
export const fileId = '33333333-3333-4333-8333-333333333333';
export const newFileId = '44444444-4444-4444-8444-444444444444';
export const copy = messages.applications.polygraph;

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

export const saved = {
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
};

type Attempt = NonNullable<PolygraphPlanningRead['latest']>;

export const revision: NonNullable<Attempt['revisions']>[number] = {
  id: resultId,
  revisionNo: 1,
  outcome: 'FAIL',
  comment: 'Є розбіжності',
  fileId,
  recordedBy: id,
  recordedByName: 'Ірина Коваль',
  recordedByActive: true,
  recordedAt: '2027-01-14T11:00:00.000Z',
  returnedBy: null,
  returnedAt: null,
  returnComment: null,
};

export const attempt: Attempt = {
  id,
  attemptNo: 1,
  status: 'SCHEDULED',
  state: 'AWAITING_RESULT',
  scheduledAt: '2027-01-14T09:00:00.000Z',
  hrName: 'HR',
  hrUserId: id,
  city: 'Київ',
  address: 'Тестова 1',
  directions: null,
  revisions: [],
};

export const reader: Attempt = {
  state: 'AWAITING_REVIEW',
  scheduledAt: attempt.scheduledAt,
  hrName: 'HR',
  city: 'Київ',
  address: 'Тестова 1',
  directions: null,
};

export class FakeUpload {
  static sent: FakeUpload[] = [];
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  url = '';
  headers: Record<string, string> = {};
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send() {
    FakeUpload.sent.push(this);
  }
  abort() {
    this.onabort?.();
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({
      lengthComputable: true,
      loaded,
      total,
    } as ProgressEvent);
  }
  finish(status = 200) {
    this.status = status;
    this.onload?.();
  }
}

type Reply = () => Promise<Response>;

export function setup(data: PolygraphPlanningRead) {
  FakeUpload.sent = [];
  vi.stubGlobal('XMLHttpRequest', FakeUpload);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(candidatePolygraphPlanningQuery(id, id).queryKey, data);
  let served = data;
  let intents = 0;
  const replies: Record<string, Reply> = {
    intent: () =>
      Promise.resolve(
        json({
          fileId: intents++ ? newFileId : fileId,
          uploadUrl: 'https://storage.test/upload?token=secret',
          contentType: 'application/pdf',
        }),
      ),
    complete: () => Promise.resolve(json({ fileId, kind: 'POLYGRAPH' })),
    write: () => Promise.resolve(json(saved)),
    fileUrl: () =>
      Promise.resolve(
        json({
          url: 'https://storage.test/read?token=secret',
          expiresAt: '2027-01-14T11:01:00.000Z',
          disposition: 'inline',
          scanned: false,
        }),
      ),
    read: () => Promise.resolve(json(served)),
    assignees: () =>
      Promise.resolve(
        json({
          items: [
            { id, fullName: 'Перший HR' },
            { id: resultId, fullName: 'Другий HR' },
          ],
        }),
      ),
  };
  const kind = (path: string, method?: string) => {
    if (path.endsWith('/files/upload-intents')) return 'intent';
    if (path.endsWith('/complete')) return 'complete';
    if (path.includes('/file-url')) return 'fileUrl';
    if (path.endsWith('/assignees')) return 'assignees';
    return method === 'POST' ? 'write' : 'read';
  };
  const request = vi.fn<
    (path: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >((path, init) => replies[kind(String(path), init?.method)]!());
  vi.stubGlobal('fetch', request);
  const current = vi.fn(() => true);
  const access = {
    state: { kind: 'readable' as const },
    enabled: current,
    capture: () => ({ isCurrent: current }),
  };
  const wrap = (child: ReactElement) =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: child,
      }),
    });
  const calls = (name: string) =>
    request.mock.calls.filter(
      ([path, init]) => kind(String(path), init?.method) === name,
    );
  return {
    client,
    request,
    replies,
    current,
    access,
    wrap,
    calls,
    bodies: () =>
      calls('write').map(([, init]) => JSON.parse(String(init?.body))),
    keys: () =>
      calls('write').map(([, init]) =>
        new Headers(init?.headers).get('Idempotency-Key'),
      ),
    serve: (next: PolygraphPlanningRead) => {
      served = next;
    },
  };
}

export function mountBlock(
  data: PolygraphPlanningRead,
  onReject?: (reasonCode: string) => void,
) {
  const context = setup(data);
  render(
    context.wrap(
      createElement(CandidatePolygraph, {
        candidateId: id,
        applicationId: id,
        vacancyId: id,
        candidateName: 'Кандидат',
        version: 3,
        access: context.access,
        ...(onReject
          ? {
              onClose: (_kind: 'reject' | 'withdraw', reasonCode?: string) =>
                onReject(reasonCode ?? ''),
            }
          : {}),
      }),
    ),
  );
  return context;
}

function GuardedBlock() {
  const access = useCandidateCardAccess({
    candidateId: id,
    grants: [],
    readKeys: [queryKeys.candidate(id)],
    clearLocal: () => undefined,
    refresh: () => undefined,
  });
  return createElement(CandidatePolygraph, {
    candidateId: id,
    applicationId: id,
    vacancyId: id,
    candidateName: 'Кандидат',
    version: 3,
    access,
  });
}

export function mountWithAccess(data: PolygraphPlanningRead) {
  const context = setup(data);
  context.client.setQueryData(queryKeys.candidate(id), {
    fullName: 'Кандидат',
  });
  context.client.setQueryData(queryKeys.me(), {
    user: { id },
    grants: [],
  });
  render(context.wrap(createElement(GuardedBlock)));
  return context;
}

export const pdf = (name = 'висновок.pdf', size = 2048) => {
  const file = new File(['%PDF-1.7'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

export const pick = (file: File) =>
  fireEvent.change(screen.getByTestId('polygraph-file-input'), {
    target: { files: [file] },
  });
