import {
  type FormSkeletonButton,
  type FormSkeletonRow,
  type FormSkeletonTextHint,
} from '@/components/ui/form-skeleton';

const POSITION_HINT: FormSkeletonTextHint = {
  message: 'vacancyRequest.positionHint',
};

/** Row-for-row twin of `vacancy-request-form.tsx` (G20); keep it in step with that file. */
export const vacancyRequestSkeleton: readonly FormSkeletonRow[] = [
  { kind: 'input', hint: POSITION_HINT },
  {
    facts: [
      {
        term: 'vacancyRequest.vertical',
        value: 'vacancyRequest.verticalPending',
      },
      { term: 'vacancyRequest.teamLead', value: null },
    ],
  },
  [{ kind: 'input', hint: true }, 'segmented'],
  { kind: 'textarea', hint: true },
];

/** Both request buttons take a full row on a phone. */
export const REQUEST_BUTTONS: readonly FormSkeletonButton[] = [
  {
    message: 'vacancyRequest.exit',
    variant: 'outline',
    stacked: true,
    mobileHeight: 48,
  },
  {
    message: 'vacancyRequest.title',
    variant: 'primary',
    stacked: true,
    mobileHeight: 48,
  },
];
