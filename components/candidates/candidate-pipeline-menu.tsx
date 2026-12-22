'use client';

import { useTranslations } from 'next-intl';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { RowActionsSheet } from '@/components/ui/row-actions-sheet';

export type PipelineMenuItem =
  'onBehalfAccept' | 'onBehalfDecline' | 'moveBack' | 'reject' | 'withdraw';

export default function CandidatePipelineMenu({
  desktop,
  phone,
  label,
  title,
  onSelect,
}: {
  desktop: readonly PipelineMenuItem[];
  phone: readonly PipelineMenuItem[];
  label: string;
  title: string;
  onSelect: (item: PipelineMenuItem) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const tClose = useTranslations('candidates.close');
  const itemLabel = (item: PipelineMenuItem) =>
    item === 'reject' || item === 'withdraw' ? tClose(item) : t(`menu.${item}`);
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
