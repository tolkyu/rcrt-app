import {
  VACANCY_PROBATION_DEFAULT,
  VACANCY_TITLE_MAX,
  VACANCY_TITLE_MIN,
} from '@/lib/vacancy-limits';

export type VacancyFormMode = 'DRAFT' | 'PUBLISH';
export type VacancyUrgency = 'NORMAL' | 'URGENT';

export interface VacancyFormValues {
  verticalId: string;
  positionId: string;
  title: string;
  headcount: string;
  priority: VacancyUrgency;
  teamLeadId: string;
  seniority: string;
  workFormat: string;
  employmentType: string;
  location: string;
  salaryMin: string;
  salaryMax: string;
  salaryCurrency: string;
  probationDays: string;
}

export const VACANCY_FORM_FIELDS = [
  'verticalId',
  'positionId',
  'title',
  'headcount',
  'teamLeadId',
  'seniority',
  'workFormat',
  'employmentType',
  'location',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'probationDays',
] as const;
export type VacancyFormField = (typeof VACANCY_FORM_FIELDS)[number];

export type VacancyFormErrorCode =
  | 'verticalRequired'
  | 'positionRequired'
  | 'positionInactive'
  | 'positionInvalid'
  | 'titleRequired'
  | 'titleShort'
  | 'titleLong'
  | 'titleChars'
  | 'headcountRange'
  | 'teamLeadInvalid'
  | 'optionInvalid'
  | 'locationLong'
  | 'locationChars'
  | 'salaryNumber'
  | 'salaryTooLarge'
  | 'salaryMaxBelowMin'
  | 'salaryCurrencyRequired'
  | 'salaryCurrencyNoAmount'
  | 'probationRange';

export const FILLED_CODE = {
  headcount: 'headcountRange',
  probationDays: 'probationRange',
} as const satisfies Partial<Record<VacancyFormField, VacancyFormErrorCode>>;
export type FilledField = keyof typeof FILLED_CODE;

export type VacancyFormErrors = Partial<
  Record<VacancyFormField, VacancyFormErrorCode>
>;

export const emptyVacancyForm = (
  verticalId = '',
  withProbation = false,
): VacancyFormValues => ({
  verticalId,
  positionId: '',
  title: '',
  headcount: '1',
  priority: 'NORMAL',
  teamLeadId: '',
  seniority: '',
  workFormat: '',
  employmentType: '',
  location: '',
  salaryMin: '',
  salaryMax: '',
  salaryCurrency: '',
  probationDays: withProbation ? String(VACANCY_PROBATION_DEFAULT) : '',
});

const grantShown = <Grant extends string>(
  verticals: readonly ({ readonly id: string } & Record<Grant, boolean>)[],
  verticalId: string,
  grant: Grant,
) =>
  verticalId
    ? verticals.find((vertical) => vertical.id === verticalId)?.[grant] === true
    : verticals.some((vertical) => vertical[grant]);

export const teamLeadFieldShown = (
  verticals: readonly {
    readonly id: string;
    readonly canSetTeamLead: boolean;
  }[],
  verticalId: string,
) => grantShown(verticals, verticalId, 'canSetTeamLead');

export const probationFieldShown = (
  verticals: readonly {
    readonly id: string;
    readonly canSetProbation: boolean;
  }[],
  verticalId: string,
) => grantShown(verticals, verticalId, 'canSetProbation');

export const isTitleLengthReady = (length: number) =>
  length >= VACANCY_TITLE_MIN && length <= VACANCY_TITLE_MAX;

export type VerticalResetNote = 'position' | 'teamLead' | 'both';

export const verticalResetNote = (
  clearedPosition: boolean,
  clearedTeamLead: boolean,
): VerticalResetNote | null =>
  clearedPosition
    ? clearedTeamLead
      ? 'both'
      : 'position'
    : clearedTeamLead
      ? 'teamLead'
      : null;

export const VACANCY_FIELD_IDS: Readonly<Record<VacancyFormField, string>> = {
  verticalId: 'vacancy-form-vertical',
  positionId: 'vacancy-form-position',
  title: 'vacancy-form-title',
  headcount: 'vacancy-form-headcount',
  teamLeadId: 'vacancy-form-team-lead',
  seniority: 'vacancy-form-seniority',
  workFormat: 'vacancy-form-work-format',
  employmentType: 'vacancy-form-employment-type',
  location: 'vacancy-form-location',
  salaryMin: 'vacancy-form-salary-min',
  salaryMax: 'vacancy-form-salary-max',
  salaryCurrency: 'vacancy-form-salary-currency',
  probationDays: 'vacancy-form-probation',
};
