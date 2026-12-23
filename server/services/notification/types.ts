export type ChannelId = 'IN_APP' | 'EMAIL' | (string & {});

export type Recipient =
  | { readonly kind: 'USER'; readonly userId: string }
  | { readonly kind: 'CANDIDATE'; readonly candidateId: string };

export interface DeliveryEnvelope {
  readonly deliveryId: string;
  readonly notificationType: string;
  readonly recipient: Recipient;
  readonly locale: 'uk';
  readonly entity: { readonly type: string; readonly id: string };
  readonly params: Readonly<Record<string, string | number>>;
  readonly dedupeKey: string;
}

export type DeliveryOutcome =
  | { readonly status: 'SENT'; readonly providerMessageId: string | null }
  | { readonly status: 'RETRY'; readonly errorCode: string }
  | { readonly status: 'FAILED'; readonly errorCode: string };

export interface NotificationChannel {
  readonly id: ChannelId;
  readonly recipientKinds: readonly Recipient['kind'][];
  send(envelope: DeliveryEnvelope): Promise<DeliveryOutcome>;
}
