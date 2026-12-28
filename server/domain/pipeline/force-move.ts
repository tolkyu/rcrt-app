import {
  FORCE_TARGETS,
  isForcePair,
  type ForceTarget,
} from '../../../lib/force-move';
import type { Stage, VacancyStatus } from '../../authz/types';
import type { TransitionRefusal } from './machine';
import { vacancyPolicy } from './vacancy-policy';

export { FORCE_TARGETS, type ForceTarget };

export interface ForceMoveFacts {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
  readonly hasTeamLead: boolean;
  readonly polygraphProven: boolean;
}

export type ForceRefusal = TransitionRefusal | 'POLYGRAPH_MANDATORY';

const beforeTeamLead = (from: Stage) => from === 'NEW' || from === 'IN_WORK';

export const forceTeamLeadId = (
  stage: Stage,
  leads: {
    readonly application: string | null;
    readonly vacancy: string | null;
  },
) => (beforeTeamLead(stage) ? leads.vacancy : leads.application);

export function forceMoveRefusal(
  facts: ForceMoveFacts,
  to: Stage,
): ForceRefusal | null {
  const { stage } = facts;
  if (stage === 'PROBATION' || to === 'PROBATION') return 'PROBATION_IMMUTABLE';
  if (!isForcePair(stage, to)) return 'INVALID_TRANSITION';
  if (facts.vacancyStatus === 'ON_HOLD') return 'VACANCY_ON_HOLD';
  if (!vacancyPolicy(facts.vacancyStatus).advance || facts.vacancyDeleted)
    return 'VACANCY_NOT_OPEN';
  if (!facts.hasTeamLead && (beforeTeamLead(stage) || to === 'TL_INTERVIEW'))
    return 'VACANCY_HAS_NO_TEAM_LEAD';
  if (to === 'OFFER' && !facts.polygraphProven) return 'POLYGRAPH_MANDATORY';
  return null;
}

export function forceTargets(facts: ForceMoveFacts): readonly ForceTarget[] {
  return FORCE_TARGETS.filter((to) => forceMoveRefusal(facts, to) === null);
}
