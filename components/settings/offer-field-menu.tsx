'use client';

import { Braces } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  OFFER_TEMPLATE_FIELDS,
  offerTemplateToken,
  type OfferTemplateField,
} from '@/lib/offer-template';

export function OfferFieldMenu({
  disabled,
  onInsert,
}: {
  disabled: boolean;
  onInsert: (token: string) => void;
}) {
  const t = useTranslations('settings.offerTemplate');
  const picked = useRef<OfferTemplateField | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-11 md:h-10"
          disabled={disabled}
        >
          <Braces aria-hidden="true" />
          {t('insertField')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          const field = picked.current;
          picked.current = null;
          if (!field) return;
          event.preventDefault();
          onInsert(offerTemplateToken(field));
        }}
      >
        {(Object.keys(OFFER_TEMPLATE_FIELDS) as OfferTemplateField[]).map(
          (field) => (
            <DropdownMenuItem
              key={field}
              onSelect={() => {
                picked.current = field;
              }}
            >
              {OFFER_TEMPLATE_FIELDS[field]}
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
