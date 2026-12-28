import {
  STAGES,
  type ApplicationRef,
  type Stage,
  type UserId,
  type VerticalId,
} from '../../authz/types';

export interface ApplicationRefFacts {
  readonly verticalId: string;
  readonly stage: Stage;
  readonly maxStageReached: number;
  readonly ownerId: string;
  readonly sourcerId: string;
  readonly teamLeadId: string | null;
}

export const applicationRef = (
  applicationId: string,
  facts: ApplicationRefFacts,
): ApplicationRef => ({
  type: 'application',
  id: applicationId,
  verticalId: facts.verticalId as VerticalId,
  stage: facts.stage,
  maxStageReached: STAGES[facts.maxStageReached - 1]!,
  ownerId: facts.ownerId as UserId,
  sourcerId: facts.sourcerId as UserId,
  teamLeadId: facts.teamLeadId as UserId | null,
  splitRecipientIds: [],
});
