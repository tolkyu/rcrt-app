'use client';

import { Popover } from 'radix-ui';
import type { RefObject } from 'react';
import { BUBBLE_CLASS } from '@/components/ui/bubble-class';

export default function StageAuthorBubble({
  anchor,
  open,
  author,
  time,
  onClose,
  onEnter,
  onLeave,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  open: boolean;
  author: string;
  time: string;
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  return (
    <Popover.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Popover.Anchor virtualRef={anchor} />
      <Popover.Portal>
        <Popover.Content
          aria-hidden="true"
          data-stage-author=""
          side="bottom"
          sideOffset={4}
          collisionPadding={8}
          className={BUBBLE_CLASS}
          onPointerEnter={onEnter}
          onPointerLeave={onLeave}
          onMouseDown={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (anchor.current?.contains(event.target as Node))
              event.preventDefault();
          }}
        >
          <span className="block font-semibold">{author}</span>
          <span className="block tabular-nums">{time}</span>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
