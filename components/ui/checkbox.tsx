'use client';

import { Check } from 'lucide-react';
import { useState, type ComponentProps, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

export function Checkbox({
  className,
  checked,
  defaultChecked = false,
  onCheckedChange,
  onClick,
  onKeyDown,
  ...props
}: Omit<
  ComponentProps<'button'>,
  'type' | 'role' | 'defaultChecked' | 'onChange' | 'value' | 'children'
> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  value?: unknown;
}) {
  const [own, setOwn] = useState(defaultChecked);
  const on = checked ?? own;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      data-state={on ? 'checked' : 'unchecked'}
      data-slot="checkbox"
      className={cn(
        'border-input bg-surface data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground aria-invalid:border-error relative flex size-5 shrink-0 items-center justify-center rounded-[4px] border after:absolute after:-inset-[13px] disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        setOwn(!on);
        onCheckedChange?.(!on);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        onKeyDown?.(event);
        if (event.key === 'Enter') event.preventDefault();
      }}
      {...props}
      value={undefined}
    >
      {on && (
        <span data-state="checked" className="pointer-events-none">
          <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}
