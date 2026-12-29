export interface BonusDecision {
  readonly action: 'approve' | 'decline' | 'withdraw';
  readonly request: {
    readonly id: string;
    readonly summary: string;
    readonly needsScheme: boolean;
    readonly vacancyId: string | null;
  };
}
