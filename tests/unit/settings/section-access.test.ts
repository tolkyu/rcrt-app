import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_SECTIONS } from '../../../lib/nav';
import type { BuiltinRole } from '../../../server/authz/types';
import { roleContext } from '../authz/fixtures';

const session = vi.hoisted(() => ({ grants: new Map<string, unknown>() }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next-intl', () => ({ NextIntlClientProvider: () => null }));
vi.mock('next-intl/server', () => ({
  getMessages: () =>
    import('../../../messages/uk.json').then((module) => module.default),
}));
vi.mock('@/app/(app)/_lib/session', () => ({
  requirePrivilegedSession: () =>
    Promise.resolve({ auth: { grants: session.grants } }),
}));

const root = resolve('app/(app)/settings');
const folders = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

async function open(folder: string, role: BuiltinRole) {
  session.grants = new Map(roleContext(role, 'aal2').grants);
  const layout: {
    default: (props: { children: React.ReactNode }) => Promise<unknown>;
  } = await import(`../../../app/(app)/settings/${folder}/layout.tsx`);
  return layout.default({ children: createElement('div') });
}

beforeEach(() => {
  session.grants = new Map();
});

describe('every settings section guards itself above its loading boundary [VIS-02, D302]', () => {
  it('matches the sections of the menu, with no boundary above the guards', () => {
    expect(folders.map((folder) => `/settings/${folder}`).sort()).toEqual(
      SETTINGS_SECTIONS.map((section) => section.href).sort(),
    );
    expect(existsSync(resolve(root, 'loading.tsx'))).toBe(false);
    for (const folder of folders)
      for (const file of ['layout.tsx', 'loading.tsx'])
        expect(
          existsSync(resolve(root, folder, file)),
          `${folder}/${file}`,
        ).toBe(true);
  });

  it.each(folders)('%s opens for an Admin', async (folder) => {
    await expect(open(folder, 'ADMIN')).resolves.toBeTruthy();
  });

  it.each(folders)(
    '%s is not found for a Head Recruiter unless it is «Бонуси»',
    async (folder) => {
      const result = open(folder, 'HEAD_RECRUITER');
      if (folder === 'bonuses') await expect(result).resolves.toBeTruthy();
      else await expect(result).rejects.toThrow('NOT_FOUND');
    },
  );
});
