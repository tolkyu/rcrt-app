'use client';

import {
  ArrowRightLeft,
  Briefcase,
  Merge,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import type { MenuOpenedBy } from '@/components/ui/deferred-menu';
import RowActionsMenuContent from '@/components/ui/row-actions-menu-content';
import type { CardDialog, CardMenuAction } from './candidate-card-actions';
const details = {
  position: { label: 'submitToPosition', icon: Briefcase },
  add: { label: 'addToVacancy', icon: UserPlus },
  transfer: { label: 'transfer', icon: ArrowRightLeft },
  delete: { label: 'delete', icon: Trash2 },
  former: { label: 'setFormerEmployee', icon: UserMinus },
  unflag: { label: 'clearFlag', icon: UserCheck },
  merge: { label: 'merge', icon: Merge },
} as const;
export default function CandidateCardMoreMenu({
  trigger,
  openedBy,
  actions,
  onOpen,
  align,
}: {
  trigger: ReactElement;
  openedBy: MenuOpenedBy;
  actions: readonly CardMenuAction[];
  onOpen: (dialog: CardDialog) => void;
  align: 'start' | 'end';
}) {
  const t = useTranslations('candidates.actions');
  return (
    <RowActionsMenuContent
      trigger={trigger}
      openedBy={openedBy}
      align={align}
      actions={actions.map(({ id, variant }) => ({
        id,
        label: t(details[id].label),
        icon: details[id].icon,
        destructive: variant === 'destructive-soft',
        onSelect: () => onOpen(id),
      }))}
    />
  );
}
