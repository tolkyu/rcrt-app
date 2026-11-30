import {
  LEAVE_BUTTON_WIDTH,
  OUTLINE_BUTTON_PADDING,
  PRIMARY_BUTTON_PADDING,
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
const SINGLE_VERTICAL_HINT: FormSkeletonTextHint = {
  message: 'vacancyForm.vertical.single',
};

/** Natural widths of «Вийти без збереження», «Зберегти», «Опублікувати» (measured in the dev gallery at 1440 px: coarser steps wrap differently at 320 px). */
export const EDIT_BUTTON_WIDTHS = [
  LEAVE_BUTTON_WIDTH,
  `min-w-[5.84rem] ${OUTLINE_BUTTON_PADDING}`,
  `min-w-[7.61rem] ${PRIMARY_BUTTON_PADDING}`,
] as const;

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
    { kind: 'segmented', hint: true },
  ],
  ...(withTeamLead ? [{ kind: 'input' as const, hint: TEAM_LEAD_HINT }] : []),
  ...vacancyConditionsSkeleton(withProbation),
  'group',
  'richText',
  'richText',
  vacancyAfterCreateSkeleton(withTeamLead),
];
