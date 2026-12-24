'use client';

import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Switch({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group relative inline-flex h-11 w-12 shrink-0 cursor-pointer items-center rounded-full outline-none disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="border-input bg-surface-muted group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary group-focus-visible:ring-ring flex h-7 w-12 items-center rounded-full border transition-colors group-focus-visible:ring-2 group-focus-visible:ring-offset-2"
      >
        <SwitchPrimitive.Thumb className="bg-muted-foreground data-[state=checked]:bg-primary-foreground block size-5 translate-x-1 rounded-full transition-transform data-[state=checked]:translate-x-6" />
      </span>
    </SwitchPrimitive.Root>
  );
}
