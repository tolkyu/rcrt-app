import { z } from 'zod';
import { OFFER_VIEW_STATES } from '../offer-options';

export const offerStateSchema = z
  .strictObject({ state: z.enum(OFFER_VIEW_STATES) })
  .meta({ id: 'OfferState' });
