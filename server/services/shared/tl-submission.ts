import {
  TL_ESCALATE_WORKING_DAYS,
  TL_REMIND_WORKING_DAYS,
} from '../../../lib/interview-options';
import { kyivDate } from '../../../lib/kyiv-date';
import { addWorkingDays } from '../../domain/pipeline/working-days';

export function tlSubmissionColumns(teamLeadId: string | null, now: Date) {
  const today = kyivDate(now);
  return {
    teamLeadId,
    tlDecision: 'PENDING' as const,
    tlDecidedAt: null,
    tlDecidedBy: null,
    tlDecidedFor: null,
    submittedAt: now,
    tlRemindOn: addWorkingDays(today, TL_REMIND_WORKING_DAYS),
    tlEscalateOn: addWorkingDays(today, TL_ESCALATE_WORKING_DAYS),
  };
}
