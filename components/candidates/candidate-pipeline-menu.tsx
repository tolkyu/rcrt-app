'use client';

import { useTranslations } from 'next-intl';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { RowActionsSheet } from '@/components/ui/row-actions-sheet';

export type PipelineMenuItem =
  | 'schedulePolygraph'
  | 'reschedulePolygraph'
  | 'assignPolygraph'
  | 'noShowPolygraph'
  | 'onBehalfAccept'
  | 'onBehalfDecline'
  | 'moveBack'
  | 'reject'
  | 'withdraw'
  | 'changeScreening'
  | 'changeTime'
  | 'noShowCandidate'
  | 'noShowTl'
  | 'forceMove';

export default function CandidatePipelineMenu({
  desktop,
  phone,
  label,
  title,
  moveBackLabel,
  onSelect,
}: {
  desktop: readonly PipelineMenuItem[];
  phone: readonly PipelineMenuItem[];
  label: string;
  title: string;
  moveBackLabel?: string | undefined;
  onSelect: (item: PipelineMenuItem) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const tPolygraph = useTranslations('applications.polygraph');
  const tClose = useTranslations('candidates.close');
  const itemLabel = (item: PipelineMenuItem) => {
    if (item === 'schedulePolygraph') return tPolygraph('schedule');
    if (item === 'reschedulePolygraph') return tPolygraph('changeTime');
    if (item === 'assignPolygraph') return tPolygraph('assign');
    if (item === 'noShowPolygraph') return t('interview.noShowCandidate');
    if (item === 'reject' || item === 'withdraw') return tClose(item);
    if (
      item === 'changeScreening' ||
      item === 'changeTime' ||
      item === 'noShowCandidate' ||
      item === 'noShowTl'
    )
      return t(`interview.${item}`);
    if (item === 'moveBack' && moveBackLabel) return moveBackLabel;
    return t(`menu.${item}`);
  };
  const actions = (items: readonly PipelineMenuItem[]) =>
    items.map((item) => ({
      id: item,
      label: itemLabel(item),
      destructive: item === 'reject' || item === 'withdraw',
      onSelect: () => onSelect(item),
    }));
  return (
    <>
      <span data-card-more className="max-md:hidden">
        <RowActionsMenu label={label} showLabel actions={actions(desktop)} />
      </span>
      <span data-card-more className="md:hidden">
        <RowActionsSheet label={label} title={title} actions={actions(phone)} />
      </span>
    </>
  );
}
