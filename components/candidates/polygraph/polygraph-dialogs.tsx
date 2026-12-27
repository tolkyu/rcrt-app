'use client';

import { lazy } from 'react';
import { LazyPart } from '../lazy-part';
import type { AttemptRead } from './attempt-result';
import type { PolygraphDialogProps } from './polygraph-dialog-props';
import type { ReviewKind } from './review-dialog';

export type BlockDialog = 'RESULT' | 'RETAKE' | ReviewKind;

const createResultDialog = () => lazy(() => import('./result-dialog'));
const ResultDialog = createResultDialog();
const createReviewDialog = () => lazy(() => import('./review-dialog'));
const ReviewDialog = createReviewDialog();
const createRetakeDialog = () => lazy(() => import('./retake-dialog'));
const RetakeDialog = createRetakeDialog();

export function PolygraphDialogs({
  action,
  attempt,
  ...props
}: PolygraphDialogProps & {
  action: BlockDialog;
  attempt: AttemptRead | null | undefined;
}) {
  const revision = attempt?.revisions?.at(-1);
  if (action === 'RESULT')
    return (
      <LazyPart initial={ResultDialog} create={createResultDialog}>
        {(Part) => <Part {...props} revision={revision} />}
      </LazyPart>
    );
  if (action === 'RETAKE')
    return (
      <LazyPart initial={RetakeDialog} create={createRetakeDialog}>
        {(Part) => <Part {...props} hrUserId={attempt?.hrUserId ?? null} />}
      </LazyPart>
    );
  return (
    <LazyPart initial={ReviewDialog} create={createReviewDialog}>
      {(Part) => <Part {...props} kind={action} outcome={revision?.outcome} />}
    </LazyPart>
  );
}
