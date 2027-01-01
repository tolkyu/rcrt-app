import type { Me } from '@/lib/schemas/me';

export interface BonusViewer {
  readonly userId: string;
  readonly grants: Me['grants'];
}

export interface BonusVacancy {
  readonly vertical: { readonly id: string };
  readonly recruiters: readonly { readonly id: string }[];
}

export const mayReadVacancyBonus = (
  { userId, grants }: BonusViewer,
  { vertical, recruiters }: BonusVacancy,
): boolean =>
  grants.some(
    ({ permission, scope, verticalIds }) =>
      permission === 'bonus.amount.read' &&
      (scope === 'GLOBAL' ||
        ((verticalIds?.includes(vertical.id) ?? false) &&
          (scope === 'VERTICAL' ||
            (scope === 'ASSIGNED' &&
              recruiters.some(({ id }) => id === userId))))),
  );

export const mayChangeVacancyBonus = ({ grants }: BonusViewer): boolean =>
  grants.some(
    ({ permission, scope }) =>
      permission === 'vacancy.bonus.update' && scope === 'GLOBAL',
  );
