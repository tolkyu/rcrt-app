import type { ReactNode } from 'react';

export function HomeColumn({
  alone,
  children,
}: {
  alone: boolean;
  children: ReactNode;
}) {
  if (alone)
    return (
      <div className="flex max-w-3xl min-w-0 flex-col gap-6">{children}</div>
    );
  return (
    <div className="order-first grid grid-cols-[minmax(0,1fr)] gap-6 lg:order-none lg:grid-cols-12">
      <div className="flex min-w-0 flex-col gap-6 lg:col-span-5">
        {children}
      </div>
    </div>
  );
}
