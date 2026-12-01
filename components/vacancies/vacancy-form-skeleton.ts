import {
  LEAVE_BUTTON,
  type FormSkeletonButton,
  type FormSkeletonNote,
  type FormSkeletonRow,
  type FormSkeletonTextHint,
} from '@/components/ui/form-skeleton';
import { VACANCY_TITLE_MAX } from '@/lib/vacancy-limits';
import {
  VACANCY_PROBATION_DEFAULT,
  VACANCY_PROBATION_MAX,
  VACANCY_PROBATION_MIN,
} from '@/lib/vacancy-options';

export const TEAM_LEAD_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.teamLead.hint',
};
const SALARY_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.salary.hint',
};
export const PROBATION_READ_ONLY_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.probation.readOnly',
  values: { days: VACANCY_PROBATION_DEFAULT },
};
export const PROBATION_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.probation.hint',
  values: {
    min: VACANCY_PROBATION_MIN,
    max: VACANCY_PROBATION_MAX,
    standard: VACANCY_PROBATION_DEFAULT,
  },
};

const VERTICAL_LOCKED_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.edit.verticalLocked',
};
const POSITION_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.position.hint',
};
const TITLE_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.titleField.hint',
  counterMax: VACANCY_TITLE_MAX,
};
const PRIORITY_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.priority.hint',
};
const SINGLE_VERTICAL_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.vertical.single',
};

export const EDIT_BUTTONS: readonly FormSkeletonButton[] = [
  LEAVE_BUTTON,
  { message: 'vacancyForm.edit.actions.save', variant: 'outline' },
  {
    message: 'vacancyForm.edit.actions.publish',
    variant: 'primary',
    fullRow: true,
  },
];

/** The line the rail replaces below the rail breakpoint uses the same role-specific copy. */
export const vacancyAfterCreateSkeleton = (
  assigner: boolean,
): FormSkeletonNote => ({
  note: {
    message: assigner
      ? 'vacancyForm.rail.afterCreateAssigner'
      : 'vacancyForm.rail.afterCreateSelf',
  },
  railHidden: true,
});

/** Group «Умови»: the probation field for Admin, otherwise the read-only line. */
export const vacancyConditionsSkeleton = (
  withProbation: boolean,
): readonly FormSkeletonRow[] => [
  'group',
  ['input', 'input'],
  ['input', 'input'],
  { trio: ['input', 'input', 'input'], hint: SALARY_HINT },
  withProbation
    ? [{ kind: 'input', hint: PROBATION_HINT }]
    : { note: PROBATION_READ_ONLY_HINT },
];

/** Row-for-row twin of the create and (`lockedVertical`) edit form's fields (G20); keep it in step with `vacancy-create-form.tsx` and `vacancy-edit-form.tsx`. The Team Lead row exists only for those who may set one (the same people get the «Рекрутерів призначте…» note). */
export const vacancyFormSkeleton = ({
  withTeamLead,
  withProbation,
  lockedVertical = false,
  singleVertical = false,
}: {
  withTeamLead: boolean;
  withProbation: boolean;
  /** The edit form: the vertical cannot change and says so. */
  lockedVertical?: boolean;
  /** The create form says so under a vertical picker that has one option (stacked on a phone, the note pushes the position field down). */
  singleVertical?: boolean;
}): readonly FormSkeletonRow[] => [
  'group',
  lockedVertical
    ? [
        { kind: 'input', hint: VERTICAL_LOCKED_HINT },
        { kind: 'input', hint: POSITION_HINT },
      ]
    : [
        singleVertical
          ? { kind: 'input', hint: SINGLE_VERTICAL_HINT }
          : 'input',
        { kind: 'input', hint: POSITION_HINT },
      ],
  { kind: 'input', hint: TITLE_HINT },
  [
    { kind: 'input', hint: true },
    { kind: 'segmented', hint: PRIORITY_HINT },
  ],
  ...(withTeamLead ? [{ kind: 'input' as const, hint: TEAM_LEAD_HINT }] : []),
  ...vacancyConditionsSkeleton(withProbation),
  'group',
  'richText',
  'richText',
  vacancyAfterCreateSkeleton(withTeamLead),
];
