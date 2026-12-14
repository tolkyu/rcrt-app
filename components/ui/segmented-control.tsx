'use client';

import {
  useState,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { cn } from '@/lib/utils';
import {
  SEGMENTED_CHECKED_STATE_CLASS,
  SEGMENTED_GROUP_CLASS,
  SEGMENTED_ITEM_CLASS,
} from './segmented-classes';

export interface SegmentedOption {
  value: string;
  label: string;
}

const STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

const EDGES: Record<string, number> = {
  Home: 0,
  PageUp: 0,
  End: -1,
  PageDown: -1,
};

const radiosOf = (group: HTMLElement) => [
  ...group.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'),
];

export function SegmentedControl({
  options,
  value,
  onValueChange,
  disabled,
  className,
  onBlur,
  onFocus,
  onKeyDown,
  ...props
}: Pick<
  ComponentProps<'div'>,
  | 'id'
  | 'ref'
  | 'onBlur'
  | 'onFocus'
  | 'onKeyDown'
  | 'aria-label'
  | 'aria-labelledby'
  | 'aria-describedby'
  | 'aria-invalid'
  | 'aria-required'
> & {
  options: readonly SegmentedOption[];
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  const tabStop =
    focused ??
    (options.some((option) => option.value === value)
      ? value
      : options[0]?.value);

  const select = (next: string) => {
    if (next !== value) onValueChange(next);
  };

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    onFocus?.(event);
    if (event.target !== event.currentTarget) return;
    const radios = radiosOf(event.currentTarget);
    (radios.find((radio) => radio.value === value) ?? radios[0])?.focus();
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    onBlur?.(event);
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (event.key === 'Enter') return event.preventDefault();
    const step = STEPS[event.key];
    const edge = EDGES[event.key];
    if (step === undefined && edge === undefined) return;
    event.preventDefault();
    const radios = radiosOf(event.currentTarget);
    const from = radios.indexOf(event.target as HTMLButtonElement);
    const target =
      step === undefined
        ? radios.at(edge ?? 0)
        : radios.at((from + step) % radios.length);
    target?.focus();
    if (step !== undefined && target) select(target.value);
  };

  return (
    <div
      {...props}
      role="radiogroup"
      tabIndex={-1}
      dir="ltr"
      data-slot="segmented-control"
      className={cn(SEGMENTED_GROUP_CLASS, 'outline-none', className)}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          data-state={option.value === value ? 'checked' : 'unchecked'}
          value={option.value}
          disabled={disabled}
          tabIndex={option.value === tabStop ? 0 : -1}
          className={cn(SEGMENTED_ITEM_CLASS, SEGMENTED_CHECKED_STATE_CLASS)}
          onFocus={() => setFocused(option.value)}
          onClick={() => select(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
