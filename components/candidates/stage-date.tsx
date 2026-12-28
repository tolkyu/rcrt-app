'use client';

import { useFormatter, useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { DATE_ONLY, DATE_TIME } from '@/lib/format';
import { historyActorText } from '@/lib/history-actor';
import type { StageEntry } from '@/lib/schemas/candidate-card';

const StageAuthorBubble = lazy(() => import('./stage-author-bubble'));
const LEAVE_MS = 150;

export function StageDate({
  entry,
  interactive,
}: {
  entry: StageEntry;
  interactive: boolean;
}) {
  const t = useTranslations('candidates');
  const format = useFormatter();
  const at = new Date(entry.enteredAt);
  const date = format.dateTime(at, DATE_ONLY);
  const author = historyActorText(entry.actor, t);
  const spoken = `, ${author}`;
  const text = (
    <>
      {date}
      <span className="sr-only">{spoken}</span>
    </>
  );
  if (!interactive)
    return <span className="text-muted-foreground text-xs">{text}</span>;
  return (
    <StageDateButton author={author} time={format.dateTime(at, DATE_TIME)}>
      {text}
    </StageDateButton>
  );
}

function StageDateButton({
  author,
  time,
  children,
}: {
  author: string;
  time: string;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hold = () => clearTimeout(timer.current);
  const show = () => {
    hold();
    setWanted(true);
    setOpen(true);
  };
  const close = () => {
    hold();
    setOpen(false);
  };
  const leave = () => {
    hold();
    timer.current = setTimeout(close, LEAVE_MS);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        title={failed ? `${author}, ${time}` : undefined}
        className="group text-muted-foreground hover:text-foreground -my-1.5 inline-flex min-h-11 min-w-11 items-center justify-center text-xs outline-none"
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') show();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') leave();
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) show();
        }}
        onBlur={close}
        onClick={show}
      >
        <span className="group-focus-visible:ring-ring rounded-sm px-0.5 underline underline-offset-4 group-focus-visible:ring-2">
          {children}
        </span>
      </button>
      {wanted && (
        <LoadBoundary fallback={null} onError={() => setFailed(true)}>
          <Suspense fallback={null}>
            <StageAuthorBubble
              anchor={button}
              open={open}
              author={author}
              time={time}
              onClose={close}
              onEnter={hold}
              onLeave={leave}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </>
  );
}
