import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { fieldClass, fieldHeightClass } from './field-styles';

export function Input({
  className,
  type = 'text',
  ...props
}: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(fieldClass, fieldHeightClass, className)}
      {...props}
    />
  );
}
