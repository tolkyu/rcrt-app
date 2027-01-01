import {
  ChartNoAxesCombined,
  BriefcaseBusiness,
  CalendarDays,
  House,
  Settings,
  UserPlus,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { PermissionCode } from '@/server/authz/permissions';

export type NavItemId =
  | 'statistics'
  | 'home'
  | 'vacancies'
  | 'candidates'
  | 'calendar'
  | 'invitations'
  | 'profile'
  | 'settings';

export interface NavItem {
  readonly id: NavItemId;
  readonly href: string;
  readonly icon: LucideIcon;
  readonly zone: 'main' | 'footer';
  readonly mobile: 'bar' | 'more';
  readonly anyOf: readonly PermissionCode[] | null;
  readonly unless?: PermissionCode;
  readonly landingRank?: number;
  readonly landing?: false;
  readonly landingFor?: readonly PermissionCode[];
}

export type SettingsSectionId =
  | 'users'
  | 'verticals'
  | 'priorities'
  | 'polygraphPlaces'
  | 'offerTemplate'
  | 'bonuses'
  | 'audit';

const BONUS_SECTION_CODES: readonly PermissionCode[] = [
  'bonus.amount.decide',
  'bonus.amount.request',
];

export const SETTINGS_SECTIONS: readonly {
  readonly id: SettingsSectionId;
  readonly href: string;
  readonly anyOf: readonly PermissionCode[];
}[] = [
  {
    id: 'users',
    href: '/settings/users',
    anyOf: ['settings.users.manage'],
  },
  {
    id: 'verticals',
    href: '/settings/verticals',
    anyOf: ['settings.verticals.manage'],
  },
  {
    id: 'priorities',
    href: '/settings/priorities',
    anyOf: ['settings.priorities.manage'],
  },
  {
    id: 'polygraphPlaces',
    href: '/settings/polygraph-places',
    anyOf: ['settings.reference_data.manage'],
  },
  {
    id: 'offerTemplate',
    href: '/settings/offer-template',
    anyOf: ['settings.reference_data.manage'],
  },
  {
    id: 'bonuses',
    href: '/settings/bonuses',
    anyOf: BONUS_SECTION_CODES,
  },
  { id: 'audit', href: '/settings/audit', anyOf: ['audit.read'] },
];

export function visibleSettingsSections(permissions: ReadonlySet<string>) {
  return SETTINGS_SECTIONS.filter((section) =>
    section.anyOf.some((permission) => permissions.has(permission)),
  );
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'home',
    href: '/home',
    icon: House,
    zone: 'main',
    mobile: 'bar',
    anyOf: ['application.read'],
    landingRank: 2,
    landingFor: ['polygraph.assign.self', 'polygraph.review'],
  },
  {
    id: 'vacancies',
    href: '/vacancies',
    icon: BriefcaseBusiness,
    zone: 'main',
    mobile: 'bar',
    anyOf: ['vacancy.read'],
  },
  {
    id: 'candidates',
    href: '/candidates',
    icon: UsersRound,
    zone: 'main',
    mobile: 'bar',
    anyOf: ['candidate.read'],
  },
  {
    id: 'calendar',
    href: '/calendar',
    icon: CalendarDays,
    zone: 'main',
    mobile: 'bar',
    anyOf: ['application.read'],
    landing: false,
  },
  {
    id: 'statistics',
    href: '/statistics',
    icon: ChartNoAxesCombined,
    zone: 'main',
    mobile: 'more',
    anyOf: ['statistics.funnel.read'],
    landingFor: ['statistics.funnel.read'],
  },
  {
    id: 'invitations',
    href: '/invitations',
    icon: UserPlus,
    zone: 'main',
    mobile: 'more',
    anyOf: ['user.invite.recruiter', 'user.invite.hr'],
    unless: 'settings.users.manage',
    landing: false,
  },
  {
    id: 'profile',
    href: '/profile',
    icon: UserRound,
    zone: 'main',
    mobile: 'more',
    anyOf: null,
  },
  {
    id: 'settings',
    href: '/settings',
    icon: Settings,
    zone: 'footer',
    mobile: 'more',
    anyOf: SETTINGS_SECTIONS.flatMap((section) => section.anyOf),
    landingRank: 1,
    landingFor: SETTINGS_SECTIONS.filter(
      (section) => section.id !== 'bonuses',
    ).flatMap((section) => section.anyOf),
  },
];

export function visibleNavItems(
  permissions: ReadonlySet<string>,
  items: readonly NavItem[] = NAV_ITEMS,
): NavItem[] {
  return items.filter(
    (item) =>
      !(item.unless && permissions.has(item.unless)) &&
      (item.anyOf === null ||
        item.anyOf.some((permission) => permissions.has(permission))),
  );
}

export function navItemsByIds(
  ids: readonly NavItemId[],
  items: readonly NavItem[] = NAV_ITEMS,
): NavItem[] {
  return items.filter((item) => ids.includes(item.id));
}

export function landingPath(
  allItems: readonly NavItem[],
  permissions: ReadonlySet<string> = new Set(),
): string {
  const items = allItems.filter(
    (item) =>
      item.landing !== false &&
      (!item.landingFor ||
        item.landingFor.some((permission) => permissions.has(permission))),
  );
  const ranked = items
    .filter((item) => item.landingRank !== undefined)
    .sort((a, b) => a.landingRank! - b.landingRank!);
  const target =
    ranked[0] ??
    items.find((item) => item.zone === 'main') ??
    items.find(() => true);
  if (
    target?.id === 'statistics' &&
    permissions.has('statistics.funnel.read') &&
    !permissions.has('application.read')
  )
    return '/statistics/bonuses';
  return target?.href ?? '/profile';
}

export interface MobileNav {
  readonly bar: NavItem[];
  readonly more: NavItem[];
}

const BAR_SLOTS = 4;

export function mobileNav(items: readonly NavItem[]): MobileNav | null {
  if (items.length < 2) return null;
  if (items.length <= BAR_SLOTS) return { bar: [...items], more: [] };
  const bar = items.filter((item) => item.mobile === 'bar');
  return {
    bar: bar.slice(0, BAR_SLOTS),
    more: [
      ...bar.slice(BAR_SLOTS),
      ...items.filter((item) => item.mobile === 'more'),
    ],
  };
}

export { isActivePath } from './active-path';
