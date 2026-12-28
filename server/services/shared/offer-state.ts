import { z } from 'zod';
import { OFFER_STATUSES } from '../../../lib/offer-options';
import type { Stage } from '../../authz/types';
import type { RequestContext } from '../../context/request-context';
import { offerViewState } from '../../domain/offer/view';

const latestOfferSchema = z.object({
  status: z.enum(OFFER_STATUSES),
  validUntil: z.iso.datetime().nullable(),
  readsDrafts: z.boolean(),
});

export const latestOfferState = (
  ctx: RequestContext,
  { status, validUntil, readsDrafts }: z.output<typeof latestOfferSchema>,
) =>
  offerViewState(
    [
      {
        versionNo: 1,
        status,
        term: validUntil ? { validUntil: new Date(validUntil) } : null,
      },
    ],
    readsDrafts,
    ctx.clock,
  );

export function presentOfferStepper(
  ctx: RequestContext,
  stage: Stage,
  text: string | null | undefined,
) {
  if (!text)
    return stage === 'OFFER' ? { offerState: { state: 'NONE' as const } } : {};
  const latest = latestOfferSchema.parse(JSON.parse(text));
  return { offerState: { state: latestOfferState(ctx, latest) } };
}
