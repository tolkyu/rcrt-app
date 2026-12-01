import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { fieldClass } from './field-styles';

/**
 * Grows with its content through CSS `field-sizing` (no JS measuring, no height animation); browsers without it keep
 * a scrolling box of the 3-row minimum. No `maxLength`: typing past the limit must show the counter, not drop characters.
 */
export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldClass,
        'block field-sizing-content max-h-80 min-h-[calc(3lh+1.5rem+2px)] resize-none py-3',
        className,
      )}
      {...props}
    />
  );
}
