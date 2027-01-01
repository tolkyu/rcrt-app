import { apiRequest } from '@/lib/api-client';
import type {
  MarkBonusPaidInput,
  UndoBonusPaidInput,
} from '@/lib/schemas/bonus-payout';
export type PayoutCommand =
  | { kind: 'mark-paid'; body: MarkBonusPaidInput }
  | { kind: 'undo-paid'; body: UndoBonusPaidInput };
export async function requestBonusPayout(command: PayoutCommand, key: string) {
  const schemas = await import('@/lib/schemas/bonus-payout');
  const body =
    command.kind === 'mark-paid'
      ? schemas.markBonusPaidSchema.parse(command.body)
      : schemas.undoBonusPaidSchema.parse(command.body);
  return apiRequest(`/bonus/parts/${command.kind}`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: schemas.bonusPayoutResultSchema,
  });
}
