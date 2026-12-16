import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components/shell/app-shell';
import { BottomNav } from '@/components/shell/bottom-nav';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { mobileNav, type NavItem, type NavItemId } from '@/lib/nav';
import messages from '@/messages/uk.json';

const route = vi.hoisted(() => ({ pathname: '/vacancies' }));
vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({}),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: ReactNode;
  }) => createElement('a', { href, ...props }, children),
}));

const html = async (child: ReactNode) => {
  const stream = await renderToReadableStream(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(ThemeProvider, {
          initialTheme: 'light',
          children: child,
        }),
      }),
    ),
  );
  await stream.allReady;
  return new Response(stream).text();
};

const verticals = [
  { id: '22222222-2222-4222-8222-222222222222', name: 'Гемблінг' },
  { id: '33333333-3333-4333-8333-333333333333', name: 'Крипто' },
];
const FILTER_LABEL = messages.shell.verticalFilter.split('{name}')[0]!;

const sections = ['/a', '/b', '/c', '/d', '/e', '/f'].map((href): NavItem => ({
  id: 'profile' as NavItemId,
  href,
  icon: UserRound,
  zone: 'main',
  mobile: href === '/f' ? 'more' : 'bar',
  anyOf: null,
}));

const shell = (search = true) =>
  createElement(AppShell, {
    navIds: ['vacancies', 'profile'],
    verticals,
    verticalFilter: 'all',
    initialCollapsed: false,
    search,
    children: null,
  });

beforeEach(() => {
  route.pathname = '/vacancies';
});

describe('shell controls with lazy code have no live button in the server HTML [hydration]', () => {
  it.each(['/', '/vacancies'])(
    'header vertical selector on %s: placeholder only',
    async (pathname) => {
      route.pathname = pathname;
      const out = await html(shell());
      expect(out).not.toContain(`aria-label="${FILTER_LABEL}`);
      expect(out).toContain('data-switcher-slot');
    },
  );

  it('header vertical selector: no slot on a route without it', async () => {
    route.pathname = '/profile';
    const out = await html(shell());
    expect(out).not.toContain('data-switcher-slot');
  });

  it('global search: a trigger without the palette code, and none without the grant', async () => {
    const out = await html(shell());
    expect(out).toContain(`aria-label="${messages.shell.search.open}"`);
    expect(out).not.toContain('role="combobox"');
    expect(await html(shell(false))).not.toContain(
      `aria-label="${messages.shell.search.open}"`,
    );
  });

  it('bottom nav «Ще»: a disabled button', async () => {
    const out = await html(
      createElement(BottomNav, { nav: mobileNav(sections)! }),
    );
    expect(out).toMatch(
      /<button type="button" disabled="" aria-haspopup="dialog"/,
    );
    expect(out).toContain(`>${messages.shell.more}<`);
    expect(out.match(/<a /g)).toHaveLength(4);
  });

  it('gates every shell control until hydration, links stay outside the button rule', async () => {
    const out = await html(shell());
    expect(out).toMatch(
      /^(<link[^>]*>)*<fieldset disabled="" data-hydration-gate=""/,
    );
    expect(out.endsWith('</fieldset>')).toBe(true);
  });
});
