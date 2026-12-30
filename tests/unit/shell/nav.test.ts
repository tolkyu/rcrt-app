import { UserRound } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import {
  isActivePath,
  landingPath,
  mobileNav,
  NAV_ITEMS,
  navItemsByIds,
  SETTINGS_SECTIONS,
  visibleNavItems,
  visibleSettingsSections,
  type NavItem,
  type NavItemId,
} from '@/lib/nav';
import type { PermissionCode } from '@/server/authz/permissions';
import type { BuiltinRole, RoleAssignment } from '@/server/authz/types';
import { contextFor, CRYPTO, GAMBLING, roleContext } from '../authz/fixtures';

const item = (
  href: string,
  overrides: Partial<Omit<NavItem, 'href'>> = {},
): NavItem => ({
  id: 'profile' as NavItemId,
  href,
  icon: UserRound,
  zone: 'main',
  mobile: 'bar',
  anyOf: null,
  ...overrides,
});
const hrefs = (items: readonly NavItem[]) => items.map((entry) => entry.href);

const home = item('/');
const vacancies = item('/vacancies', { anyOf: ['vacancy.read'] });
const candidates = item('/candidates', { anyOf: ['candidate.read'] });
const statistics = item('/statistics', {
  mobile: 'more',
  anyOf: [
    'statistics.funnel.read',
    'statistics.hr.read',
    'statistics.bonus.read',
  ],
});
const archive = item('/archive', {
  mobile: 'more',
  anyOf: ['archive.deleted.read'],
});
const settings = item('/settings', {
  zone: 'footer',
  mobile: 'more',
  anyOf: ['settings.users.manage', 'settings.verticals.manage'],
});
const catalog = [home, vacancies, candidates, statistics, archive, settings];

const permissionsOf = (ctx: ReturnType<typeof contextFor>) =>
  new Set<string>(ctx.grants.keys());

describe('visibleNavItems: sections follow permission codes, never role names [UI-04, ROLE-04]', () => {
  it.each<[string, BuiltinRole, 'aal1' | 'aal2', readonly string[]]>([
    ['Admin with aal2 sees every section', 'ADMIN', 'aal2', hrefs(catalog)],
    ['Admin with aal1 has every ADMIN grant withheld', 'ADMIN', 'aal1', ['/']],
    [
      'Head Recruiter',
      'HEAD_RECRUITER',
      'aal1',
      ['/', '/vacancies', '/candidates', '/statistics', '/archive'],
    ],
    [
      'Recruiter',
      'RECRUITER',
      'aal1',
      ['/', '/vacancies', '/candidates', '/statistics'],
    ],
    ['Head HR', 'HEAD_HR', 'aal1', ['/', '/vacancies', '/candidates']],
    ['HR', 'HR', 'aal1', ['/', '/vacancies', '/candidates']],
    ['Team Lead', 'TEAM_LEAD', 'aal1', ['/', '/vacancies', '/candidates']],
    [
      'Finance with aal2 sees only Statistics',
      'FINANCE',
      'aal2',
      ['/', '/statistics'],
    ],
    [
      'Finance with aal1 has its global grants withheld',
      'FINANCE',
      'aal1',
      ['/'],
    ],
  ])('%s', (_case, role, aal, expected) => {
    expect(
      hrefs(visibleNavItems(permissionsOf(roleContext(role, aal)), catalog)),
    ).toEqual(expected);
  });

  it.each<
    [string, readonly RoleAssignment[], 'aal1' | 'aal2', readonly string[]]
  >([
    [
      'Finance + Team Lead unions statistics with pipeline sections',
      [
        { role: 'FINANCE', verticalId: null },
        { role: 'TEAM_LEAD', verticalId: GAMBLING },
      ],
      'aal2',
      ['/', '/vacancies', '/candidates', '/statistics'],
    ],
    [
      'Recruiter in one vertical + Head Recruiter in another adds Archive',
      [
        { role: 'RECRUITER', verticalId: CRYPTO },
        { role: 'HEAD_RECRUITER', verticalId: GAMBLING },
      ],
      'aal1',
      ['/', '/vacancies', '/candidates', '/statistics', '/archive'],
    ],
    [
      'aal1 Admin + Recruiter keeps the Recruiter sections without Settings',
      [
        { role: 'ADMIN', verticalId: null },
        { role: 'RECRUITER', verticalId: GAMBLING },
      ],
      'aal1',
      ['/', '/vacancies', '/candidates', '/statistics'],
    ],
    ['no role assignments', [], 'aal2', ['/']],
  ])('multi-role: %s', (_case, roles, aal, expected) => {
    expect(
      hrefs(visibleNavItems(permissionsOf(contextFor(roles, aal)), catalog)),
    ).toEqual(expected);
  });

  it('a section is visible when any one of its permissions is held and keeps catalog order', () => {
    const only = (...codes: PermissionCode[]) =>
      hrefs(visibleNavItems(new Set(codes), catalog));
    expect(only('statistics.hr.read')).toEqual(['/', '/statistics']);
    expect(only('settings.verticals.manage', 'vacancy.read')).toEqual([
      '/',
      '/vacancies',
      '/settings',
    ]);
    expect(only('audit.read')).toEqual(['/']);
  });

  it('defaults to NAV_ITEMS: Profile for everyone, Vacancies with vacancy.read, Candidates with candidate.read, Settings only with a built section permission [D28]', () => {
    const ids = (ctx: ReturnType<typeof contextFor>) =>
      visibleNavItems(permissionsOf(ctx)).map((entry) => entry.id);
    expect(visibleNavItems(new Set()).map((entry) => entry.id)).toEqual([
      'profile',
    ]);
    expect(ids(roleContext('ADMIN', 'aal2'))).toEqual([
      'home',
      'vacancies',
      'candidates',
      'calendar',
      'statistics',
      'profile',
      'settings',
    ]);
    expect(ids(roleContext('ADMIN', 'aal1'))).toEqual(['profile']);
    for (const role of ['RECRUITER', 'HR', 'TEAM_LEAD'] as const)
      expect(ids(roleContext(role, 'aal1')), role).toEqual([
        'home',
        'vacancies',
        'candidates',
        'calendar',
        ...(role === 'RECRUITER' ? ['statistics'] : []),
        'profile',
      ]);
    expect(ids(roleContext('HEAD_HR', 'aal1'))).toEqual([
      'home',
      'vacancies',
      'candidates',
      'calendar',
      'invitations',
      'profile',
    ]);
    expect(ids(roleContext('HEAD_RECRUITER', 'aal1'))).toEqual([
      'home',
      'vacancies',
      'candidates',
      'calendar',
      'statistics',
      'invitations',
      'profile',
      'settings',
    ]);
  });
});

describe('«Запрошення»: only an inviter sees it [D210, ROLE-05]', () => {
  const hasInvitations = (...codes: PermissionCode[]) =>
    visibleNavItems(new Set(codes)).some((entry) => entry.id === 'invitations');

  it('shows it with either invite permission', () => {
    expect(hasInvitations('user.invite.recruiter')).toBe(true);
    expect(hasInvitations('user.invite.hr')).toBe(true);
  });

  it('hides it without the right and from a user who manages all users', () => {
    expect(hasInvitations('vacancy.read')).toBe(false);
    expect(
      hasInvitations('user.invite.recruiter', 'settings.users.manage'),
    ).toBe(false);
  });

  it('is never the landing section and sits under «Ще» on a phone', () => {
    const items = visibleNavItems(
      new Set(['application.read', 'user.invite.hr']),
    );
    expect(landingPath(items)).toBe('/profile');
    expect(
      mobileNav(
        visibleNavItems(permissionsOf(roleContext('HEAD_HR', 'aal1'))),
      )?.more.map((entry) => entry.id),
    ).toEqual(['invitations', 'profile']);
  });
});

describe('visibleSettingsSections: only built sections the user may manage [STORY-ROLE-03-1, D28]', () => {
  it('lists Користувачі та ролі, Вертикалі, Пріоритети тімлідів, Місця для поліграфа, Шаблон листа-офера and Журнал дій for an aal2 Admin and nothing for other roles', () => {
    expect(
      visibleSettingsSections(permissionsOf(roleContext('ADMIN', 'aal2'))).map(
        (section) => section.href,
      ),
    ).toEqual([
      '/settings/users',
      '/settings/verticals',
      '/settings/priorities',
      '/settings/polygraph-places',
      '/settings/offer-template',
      '/settings/bonuses',
      '/settings/audit',
    ]);
    expect(
      visibleSettingsSections(
        permissionsOf(roleContext('HEAD_RECRUITER', 'aal1')),
      ).map((section) => section.href),
    ).toEqual(['/settings/bonuses']);
    for (const role of ['RECRUITER', 'HEAD_HR', 'HR', 'FINANCE'] as const)
      expect(
        visibleSettingsSections(permissionsOf(roleContext(role, 'aal2'))),
      ).toEqual([]);
    expect(
      visibleSettingsSections(permissionsOf(roleContext('ADMIN', 'aal1'))),
    ).toEqual([]);
  });

  it('the Settings nav item opens exactly when a section does', () => {
    const settingsItem = NAV_ITEMS.find((entry) => entry.id === 'settings');
    expect(settingsItem?.anyOf).toEqual(
      SETTINGS_SECTIONS.flatMap((section) => section.anyOf),
    );
  });

  it('«Бонуси» alone never makes Settings the landing section', () => {
    expect(
      landingPath(
        visibleNavItems(permissionsOf(roleContext('HEAD_RECRUITER', 'aal1'))),
        permissionsOf(roleContext('HEAD_RECRUITER', 'aal1')),
      ),
    ).not.toBe('/settings');
  });
});

describe('navItemsByIds: the client shell rebuilds items from server-filtered ids', () => {
  it('returns items for known ids and ignores the rest', () => {
    expect(navItemsByIds(['profile'])).toEqual([
      NAV_ITEMS.find((entry) => entry.id === 'profile'),
    ]);
    expect(navItemsByIds([])).toEqual([]);
    expect(navItemsByIds(['profile'], [vacancies])).toEqual([vacancies]);
  });
});

describe('landingPath: best landing rank, else first main section, else first footer section, else Profile', () => {
  const rankedSettings = { ...settings, landingRank: 1 };
  const rankedHome = { ...home, landingRank: 0 };
  it.each<[string, readonly NavItem[], string]>([
    ['main sections lead', [settings, vacancies, candidates], '/vacancies'],
    ['footer only', [settings], '/settings'],
    [
      'ranked section beats main sections',
      [vacancies, rankedSettings],
      '/settings',
    ],
    ['lower rank wins', [rankedSettings, rankedHome], '/'],
    ['nothing visible', [], '/profile'],
    [
      'roles with vacancy access land on Vacancies',
      NAV_ITEMS.filter((entry) => entry.id !== 'settings'),
      '/vacancies',
    ],
    [
      'roles without vacancy access land on Profile',
      NAV_ITEMS.filter((entry) => entry.id === 'profile'),
      '/profile',
    ],
  ])('%s', (_case, items, expected) => {
    expect(landingPath(items)).toBe(expected);
  });
});

describe('mobileNav: up to 4 bar slots + «Ще» (screens.md §1, A-46)', () => {
  it('is hidden when fewer than two sections exist', () => {
    expect(mobileNav([])).toBeNull();
    expect(mobileNav([vacancies])).toBeNull();
    expect(mobileNav([NAV_ITEMS[0]!])).toBeNull();
  });

  it('gives the aal2 Admin four bar slots ending with «Календар» and «Ще» for Профіль and Налаштування', () => {
    const [
      main,
      vacanciesItem,
      candidatesItem,
      calendarItem,
      statisticsItem,
      profileItem,
      settingsItem,
    ] = visibleNavItems(permissionsOf(roleContext('ADMIN', 'aal2')));
    expect(calendarItem?.id).toBe('calendar');
    expect(
      mobileNav(visibleNavItems(permissionsOf(roleContext('ADMIN', 'aal2')))),
    ).toEqual({
      bar: [main, vacanciesItem, candidatesItem, calendarItem],
      more: [statisticsItem, profileItem, settingsItem],
    });
  });

  it('never makes «Головна» the landing section without a polygraph role [D84, D145]', () => {
    expect(
      landingPath(NAV_ITEMS, permissionsOf(roleContext('ADMIN', 'aal2'))),
    ).toBe('/settings');
    expect(
      landingPath(
        visibleNavItems(new Set(['application.read', 'vacancy.read'])),
      ),
    ).toBe('/vacancies');
    expect(landingPath(visibleNavItems(new Set(['application.read'])))).toBe(
      '/profile',
    );
  });

  const landingOf = (ctx: ReturnType<typeof contextFor>) => {
    const permissions = permissionsOf(ctx);
    return landingPath(visibleNavItems(permissions), permissions);
  };

  it.each<[BuiltinRole, 'aal1' | 'aal2', string]>([
    ['HR', 'aal1', '/home'],
    ['HEAD_HR', 'aal1', '/home'],
    ['ADMIN', 'aal2', '/settings'],
    ['ADMIN', 'aal1', '/profile'],
    ['HEAD_RECRUITER', 'aal1', '/vacancies'],
    ['RECRUITER', 'aal1', '/vacancies'],
    ['TEAM_LEAD', 'aal1', '/vacancies'],
    ['FINANCE', 'aal2', '/statistics/bonuses'],
  ])('lands %s (%s) on %s [UI-01, D88, D252]', (role, aal, path) => {
    expect(landingOf(roleContext(role, aal))).toBe(path);
  });

  it.each<['HR' | 'HEAD_HR']>([['HR'], ['HEAD_HR']])(
    'lands a user who is %s in one vertical and Recruiter in another on «Головна» [D88, D252]',
    (role) => {
      expect(
        landingOf(
          contextFor(
            [
              { role: 'RECRUITER', verticalId: GAMBLING },
              { role, verticalId: CRYPTO },
            ],
            'aal1',
          ),
        ),
      ).toBe('/home');
    },
  );

  it('promotes all four destinations without a More sheet', () => {
    expect(mobileNav([home, statistics, vacancies, settings])).toEqual({
      bar: [home, statistics, vacancies, settings],
      more: [],
    });
  });

  it('keeps exactly four bar sections in the bar', () => {
    const bar = [home, vacancies, candidates, item('/calendar')];
    expect(mobileNav(bar)).toEqual({ bar, more: [] });
  });

  it('overflows the fifth and later bar sections into «Ще» ahead of more-only sections', () => {
    const calendar = item('/calendar');
    const fifth = item('/fifth');
    const sixth = item('/sixth');
    const nav = mobileNav([
      home,
      archive,
      vacancies,
      candidates,
      calendar,
      fifth,
      settings,
      sixth,
    ]);
    expect(hrefs(nav!.bar)).toEqual([
      '/',
      '/vacancies',
      '/candidates',
      '/calendar',
    ]);
    expect(hrefs(nav!.more)).toEqual([
      '/fifth',
      '/sixth',
      '/archive',
      '/settings',
    ]);
  });

  it('promotes two more-only sections into direct slots', () => {
    expect(mobileNav([statistics, settings])).toEqual({
      bar: [statistics, settings],
      more: [],
    });
  });
});

describe('isActivePath: exact match or nested route', () => {
  it.each<[string, string, boolean]>([
    ['/profile', '/profile', true],
    ['/profile/sessions', '/profile', true],
    ['/profiles', '/profile', false],
    ['/', '/profile', false],
    ['/vacancies/123/candidates', '/vacancies', true],
    ['/vacancies-archive', '/vacancies', false],
    ['/candidates', '/candidates', true],
    ['/candidates/0b9c6f0e-1d6a-4b46-8d0c-0f5a3c1b2d4e', '/candidates', true],
    ['/candidates-archive', '/candidates', false],
    ['/vacancies/123/candidates', '/candidates', false],
  ])('%s under %s → %s', (pathname, href, expected) => {
    expect(isActivePath(pathname, href)).toBe(expected);
  });
});
