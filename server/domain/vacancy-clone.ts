import type { VacancyStatus } from '../authz/types';
import {
  VACANCY_PROBATION_DEFAULT,
  type VacancyDetail,
} from '../../lib/schemas/vacancy';
import type { RichTextDoc } from '../../lib/schemas/rich-text';

export type CloneSource = Pick<
  VacancyDetail,
  | 'title'
  | 'headcount'
  | 'seniority'
  | 'workFormat'
  | 'employmentType'
  | 'location'
  | 'salaryMinMinor'
  | 'salaryMaxMinor'
  | 'salaryCurrency'
  | 'probationDays'
> & {
  readonly position: { readonly id: string } | null;
  readonly descriptionDoc: RichTextDoc | null;
  readonly requirementsDoc: RichTextDoc | null;
};

export function cloneFields(source: CloneSource, mayCopyProbation: boolean) {
  return {
    title: source.title,
    positionId: source.position?.id ?? null,
    teamLeadId: null,
    recruiterInitiated: true,
    status: 'DRAFT' as const,
    headcount: source.headcount,
    seniority: source.seniority,
    workFormat: source.workFormat,
    employmentType: source.employmentType,
    location: source.location,
    salaryMinMinor:
      source.salaryMinMinor === null ? null : BigInt(source.salaryMinMinor),
    salaryMaxMinor:
      source.salaryMaxMinor === null ? null : BigInt(source.salaryMaxMinor),
    salaryCurrency: source.salaryCurrency,
    priorityFlag: 'NORMAL' as const,
    probationDays: mayCopyProbation
      ? source.probationDays
      : VACANCY_PROBATION_DEFAULT,
    source: 'APP' as const,
    descriptionDoc: source.descriptionDoc,
    requirementsDoc: source.requirementsDoc,
    openedAt: null,
  };
}

export const CLONE_SUGGESTION_REASONS = [
  'TL_DECLINED_PROFILE',
  'TL_INTERVIEW_FAILED',
  'SALARY_MISMATCH',
  'OFFER_DECLINED_BY_CANDIDATE',
] as const;

export const offersCloneSuggestions = (status: VacancyStatus): boolean =>
  status === 'DRAFT' || status === 'OPEN' || status === 'ON_HOLD';
