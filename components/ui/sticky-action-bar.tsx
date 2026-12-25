import type { ReactNode } from 'react';

export function StickyActionBar({
  children,
  label,
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <div
      role={label ? 'group' : undefined}
      aria-label={label}
      data-sticky-action-bar=""
      className="border-border bg-surface after:bg-surface fixed inset-x-0 bottom-(--chrome-bottom) z-10 flex h-14 items-center gap-2 border-t pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] after:absolute after:inset-x-0 after:top-full after:h-[env(safe-area-inset-bottom)] md:hidden [&>*]:min-w-0 [&>*]:flex-1 [&>*]:px-2 [&>*]:leading-tight [&>*]:whitespace-normal"
    >
      {children}
    </div>
  );
}
