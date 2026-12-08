'use client';

import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Select, type SelectOption } from '@/components/ui/select';

export function FilterSelectField({
  id,
  label,
  value,
  onChange,
  options,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Select
        id={id}
        value={value}
        onValueChange={onChange}
        options={options}
      />
    </div>
  );
}
