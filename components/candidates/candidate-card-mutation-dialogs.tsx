'use client';

import { useTranslations } from 'next-intl';
import { lazy, type ComponentProps, type RefObject } from 'react';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import { focusCardAction } from './candidate-card-action-focus';

const DeleteCandidateDialog = lazy(() => import('./delete-candidate-dialog'));
const TransferCandidateDialog = lazy(
  () => import('./transfer-candidate-dialog'),
);
const FormerEmployeeDialog = lazy(() => import('./former-employee-dialog'));
const MergeCandidateDialog = lazy(() => import('./merge-candidate-dialog'));
const AddToVacancyDialog = lazy(
  () => import('@/components/applications/add-to-vacancy-dialog'),
);

const RouteNextDialog = lazy(() => import('./route-next-dialog'));
const SubmitPositionDialog = lazy(
  () => import('@/components/applications/submit-position-dialog'),
);
const ReactivateDialog = lazy(
  () => import('@/components/applications/reactivate-dialog'),
);

type MutationDialogProps = { root: RefObject<HTMLDivElement | null> } & (
  | {
      kind: 'add';
      dialog: Omit<
        ComponentProps<typeof AddToVacancyDialog>,
        'onCloseAutoFocus' | 'onAdded'
      >;
    }
  | {
      kind: 'route';
      completed: RefObject<boolean>;
      dialog: Omit<ComponentProps<typeof RouteNextDialog>, 'onCloseAutoFocus'>;
    }
  | {
      kind: 'reactivate';
      completed: RefObject<boolean>;
      dialog: Omit<ComponentProps<typeof ReactivateDialog>, 'onCloseAutoFocus'>;
    }
  | {
      kind: 'position';
      takeCompleted: () => boolean;
      dialog: Omit<
        ComponentProps<typeof SubmitPositionDialog>,
        'onCloseAutoFocus'
      >;
    }
  | {
      kind: 'transfer';
      dialog: Omit<
        ComponentProps<typeof TransferCandidateDialog>,
        'onCloseAutoFocus'
      >;
    }
  | {
      kind: 'former';
      flagOpener: RefObject<'former' | 'unflag'>;
      dialog: Omit<
        ComponentProps<typeof FormerEmployeeDialog>,
        'onCloseAutoFocus' | 'mode'
      >;
    }
  | {
      kind: 'merge';
      dialog: Omit<
        ComponentProps<typeof MergeCandidateDialog>,
        'onCloseAutoFocus'
      >;
    }
  | {
      kind: 'delete';
      dialog: Omit<
        ComponentProps<typeof DeleteCandidateDialog>,
        'onCloseAutoFocus'
      >;
    }
);

export default function CandidateCardMutationDialogs(
  props: MutationDialogProps,
) {
  const t = useTranslations(
    props.kind === 'add'
      ? 'applications.add'
      : props.kind === 'route' ||
          props.kind === 'position' ||
          props.kind === 'reactivate'
        ? 'applications.pipeline.error'
        : `candidates.${props.kind}`,
  );
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    if (props.kind === 'route') {
      if (!props.completed.current)
        props.root.current
          ?.querySelector<HTMLElement>('[data-card-action="route-next"]')
          ?.focus();
      return;
    }
    if (props.kind === 'reactivate') {
      if (!props.completed.current)
        (
          props.root.current?.querySelector<HTMLElement>(
            '[data-card-action="reactivate"]',
          ) ??
          props.root.current?.querySelector<HTMLElement>(
            '[data-pipeline-status]',
          ) ??
          props.root.current?.querySelector<HTMLElement>('h1')
        )?.focus();
      return;
    }
    if (props.kind === 'position' && props.takeCompleted()) {
      props.root.current
        ?.querySelector<HTMLElement>('[data-pipeline-status]')
        ?.focus();
      return;
    }
    focusCardAction(
      props.root.current,
      props.kind === 'former' ? props.flagOpener.current : props.kind,
    );
  };
  let dialog;
  switch (props.kind) {
    case 'add':
      dialog = (
        <AddToVacancyDialog
          {...props.dialog}
          onAdded={props.dialog.onClose}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'route':
      dialog = (
        <RouteNextDialog
          {...props.dialog}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'reactivate':
      dialog = (
        <ReactivateDialog
          {...props.dialog}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'position':
      dialog = (
        <SubmitPositionDialog
          {...props.dialog}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'transfer':
      dialog = (
        <TransferCandidateDialog
          {...props.dialog}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'former':
      dialog = (
        <FormerEmployeeDialog
          {...props.dialog}
          mode={props.dialog.opening.mode === 'clear' ? 'clear' : 'set'}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'merge':
      dialog = (
        <MergeCandidateDialog
          {...props.dialog}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    case 'delete':
      dialog = (
        <DeleteCandidateDialog
          {...props.dialog}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      );
      break;
    default: {
      const exhaustive: never = props;
      return exhaustive;
    }
  }
  return (
    <LazyDialog
      open
      failedMessage={t('loadFailed')}
      onFailed={props.dialog.onClose}
    >
      {dialog}
    </LazyDialog>
  );
}
