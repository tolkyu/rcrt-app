export type ApplicationSourceType = 'DIRECT' | 'POSITION' | 'ROUTED';

export type HandoverStep = 'ROUTE' | 'SUGGEST' | 'PICK' | 'PICK_HEAD' | 'NONE';

export function handoverStep(facts: {
  readonly teamLeadRejected: boolean;
  readonly candidateAvailable: boolean;
  readonly activeInGroup: boolean;
  readonly hasNext: boolean;
  readonly ownerEligible: boolean;
  readonly autoRouting: boolean;
  readonly sourceType: ApplicationSourceType;
}): HandoverStep {
  if (
    !facts.teamLeadRejected ||
    !facts.candidateAvailable ||
    facts.activeInGroup ||
    !facts.hasNext
  )
    return 'NONE';
  if (!facts.ownerEligible) return 'PICK_HEAD';
  if (!facts.autoRouting) return 'PICK';
  return facts.sourceType === 'DIRECT' ? 'SUGGEST' : 'ROUTE';
}
