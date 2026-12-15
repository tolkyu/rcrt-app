import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';

export function HistoryRow({
  id,
  type,
  actorName,
  actorText,
  sentence,
  occurredAt,
  time,
  children,
}: {
  id: string;
  type: string;
  actorName: string;
  actorText: string;
  sentence: string;
  occurredAt: string;
  time: string;
  children?: ReactNode;
}) {
  return (
    <li
      data-event-id={id}
      data-event-type={type}
      tabIndex={-1}
      className="focus-visible:ring-ring flex min-w-0 items-start gap-3 py-3 outline-none focus-visible:ring-2"
    >
      <Avatar name={actorName} className="size-8 text-xs" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-foreground text-sm [overflow-wrap:anywhere]">
          {sentence}
        </p>
        {children}
        <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {actorText}
        </p>
      </div>
      <time
        dateTime={occurredAt}
        className="text-muted-foreground shrink-0 text-xs tabular-nums"
      >
        {time}
      </time>
    </li>
  );
}
