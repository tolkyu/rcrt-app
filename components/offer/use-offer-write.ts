'use client';

import {
  useApplicationWrite,
  type ApplicationWriteOptions,
} from '@/components/applications/use-application-write';
import type {
  AcceptOfferInput,
  CreateOfferVersionInput,
  DeclineOfferInput,
  FormOfferLetterInput,
  MarkOfferSentInput,
  UpdateOfferDraftInput,
} from '@/lib/schemas/offer';

export type OfferWriteRequest =
  | { readonly path: 'versions'; readonly body: CreateOfferVersionInput }
  | { readonly path: 'draft'; readonly body: UpdateOfferDraftInput }
  | { readonly path: 'letter'; readonly body: FormOfferLetterInput }
  | { readonly path: 'sent'; readonly body: MarkOfferSentInput }
  | { readonly path: 'accept'; readonly body: AcceptOfferInput }
  | { readonly path: 'decline'; readonly body: DeclineOfferInput };

export function useOfferWrite(options: ApplicationWriteOptions) {
  const write = useApplicationWrite(options);
  return {
    pending: write.pending,
    submit: ({ path, body }: OfferWriteRequest) =>
      write.submit({
        route: `offer/${path}`,
        method: path === 'draft' ? 'PATCH' : 'POST',
        body,
      }),
  };
}
