'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export default function ShareLinkFallback({
  url,
  message,
  label,
  onClose,
}: {
  url: string;
  message: string;
  label: string;
  onClose: () => void;
}) {
  const common = useTranslations('common');
  return (
    <div
      role="alert"
      className="border-warning/30 bg-warning-subtle rounded-lg border p-3 text-sm"
    >
      <p>{message}</p>
      <Input
        className="mt-2 md:pointer-fine:text-base"
        aria-label={label}
        readOnly
        value={url}
        ref={(input) => {
          if (!input) return;
          const focused = document.activeElement;
          input.select();
          if (focused instanceof HTMLElement)
            focused.focus({ preventScroll: true });
        }}
      />
      <Button
        variant="ghost"
        size="sm"
        className="mt-2 -ml-3 h-11"
        onClick={onClose}
      >
        {common('close')}
      </Button>
    </div>
  );
}
