'use client';

import { useQuery } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  lazy,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type LazyExoticComponent,
} from 'react';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import { myTasksQuery } from '@/lib/queries/tasks';
import type { TaskItem } from '@/lib/schemas/tasks';
import { TASK_LIST_CAP } from '@/lib/task-options';
import { MyTaskRow } from './my-task-row';
import type { DecisionKind, DecisionTask } from './task-decision';

const loadTaskDecision = () => import('./task-decision');
type TaskDecisionComponent = Awaited<
  ReturnType<typeof loadTaskDecision>
>['default'];

const FIRST_PAGE = 5;
const STEP = 10;
const SKELETON_ROWS = 4;
const BLOCK = 'border-border bg-surface rounded-xl border';
const HEADING = 'text-foreground text-base font-semibold';
const HEADING_ID = 'my-tasks-heading';
const LIST_ID = 'my-tasks-list';

const taskSubject = (item: TaskItem) =>
  item.kind === 'BONUS_REQUEST' ? item.changeId : item.applicationId;

interface Origin {
  opener: HTMLElement;
  index: number;
}

function returnFocus({ opener, index }: Origin, completed: boolean) {
  if (opener.isConnected && !completed) return opener.focus();
  const row = opener.isConnected
    ? opener.closest('li')?.nextElementSibling
    : document.getElementById(LIST_ID)?.children[index];
  (row?.querySelector('a') ?? document.getElementById(HEADING_ID))?.focus();
}

export function MyTasksSkeleton() {
  return (
    <div role="status" className={`${BLOCK} skeleton-delayed`}>
      <div className="p-4">
        <Skeleton className="h-5 w-32" />
      </div>
      <div className="divide-border divide-y border-t">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <div
            key={index}
            className="flex min-h-14 items-center gap-3 px-4 py-3"
          >
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MyTasks() {
  const t = useTranslations('dashboard.tasks');
  const query = useQuery(myTasksQuery());
  const [shown, setShown] = useState(FIRST_PAGE);
  const [decision, setDecision] = useState<{
    item: DecisionTask;
    kind: DecisionKind;
    origin: Origin;
    View: LazyExoticComponent<TaskDecisionComponent>;
  } | null>(null);
  const closeDecision = useCallback(() => setDecision(null), []);
  const origin = useRef<Origin | null>(null);
  useLayoutEffect(() => {
    const from = origin.current;
    if (!from || decision || from.opener.isConnected) return;
    origin.current = null;
    if (document.activeElement === document.body) returnFocus(from, false);
  });
  if (query.isPending)
    return (
      <>
        <span className="sr-only" role="status">
          {t('loading')}
        </span>
        <MyTasksSkeleton />
      </>
    );
  if (query.data === undefined || (query.isError && !decision))
    return (
      <section aria-labelledby={HEADING_ID} className={BLOCK}>
        <h2 id={HEADING_ID} tabIndex={-1} className={`${HEADING} p-4`}>
          {t('title')}
        </h2>
        <SectionError
          title={t('failedTitle')}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          className="border-t py-6"
        />
      </section>
    );
  const { items, total } = query.data;
  const capped = total >= TASK_LIST_CAP;
  return (
    <section aria-labelledby={HEADING_ID} className={BLOCK}>
      <h2
        id={HEADING_ID}
        tabIndex={-1}
        className={`${HEADING} p-4`}
        aria-label={capped ? t('overflowLabel') : undefined}
      >
        {total === 0
          ? t('title')
          : t('titleWithCount', {
              count: capped ? t('overflowCount') : total,
            })}
      </h2>
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-t px-4 py-8 text-center">
          <span className="bg-success-subtle flex size-12 items-center justify-center rounded-full">
            <CircleCheck
              className="text-success-text size-6"
              aria-hidden="true"
            />
          </span>
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        </div>
      ) : (
        <>
          <ul id={LIST_ID} className="divide-border divide-y border-t">
            {items.slice(0, shown).map((item, index) => (
              <MyTaskRow
                key={`${item.kind}:${taskSubject(item)}`}
                item={item}
                deciding={decision?.item.applicationId === taskSubject(item)}
                onDecide={(task, kind, opener) => {
                  origin.current = { opener, index };
                  setDecision({
                    item: task,
                    kind,
                    origin: origin.current,
                    View: lazy(loadTaskDecision),
                  });
                }}
              />
            ))}
          </ul>
          {items.length > shown && (
            <div className="border-t p-2">
              <Button
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => setShown((count) => count + STEP)}
              >
                {t('showMore')}
              </Button>
            </div>
          )}
        </>
      )}
      {decision && (
        <LazyDialog
          open
          failedMessage={t('decide.failed')}
          onFailed={closeDecision}
        >
          <decision.View
            key={`${decision.kind}:${decision.item.applicationId}`}
            item={decision.item}
            kind={decision.kind}
            onClose={closeDecision}
            onReturnFocus={(completed) =>
              returnFocus(decision.origin, completed)
            }
          />
        </LazyDialog>
      )}
    </section>
  );
}
