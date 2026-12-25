import { describe, expect, it } from 'vitest';
import { can } from '@/server/authz/can';
import {
  PERMISSION_CODES,
  type PermissionCode,
} from '@/server/authz/permissions';
import type { ApplicationRef, BuiltinRole } from '@/server/authz/types';
import {
  application,
  appFacts,
  ME,
  ROLE_COLUMNS,
  roleContext,
} from './fixtures';

type PolygraphPermission = Extract<PermissionCode, `polygraph.${string}`>;
const codes = PERMISSION_CODES.filter((code): code is PolygraphPermission =>
  code.startsWith('polygraph.'),
);

const work = [
  'polygraph.schedule',
  'polygraph.no_show.record',
  'polygraph.result.record',
] as const;

const allowed: Record<BuiltinRole, readonly PolygraphPermission[]> = {
  ADMIN: codes.filter((code) => code !== 'polygraph.assign.self'),
  HEAD_HR: [
    ...work,
    'polygraph.assign',
    'polygraph.review',
    'polygraph.file.read',
    'polygraph.message',
  ],
  HR: [
    ...work,
    'polygraph.assign.self',
    'polygraph.file.read',
    'polygraph.message',
  ],
  HEAD_RECRUITER: ['polygraph.message'],
  RECRUITER: ['polygraph.message'],
  TEAM_LEAD: [],
  FINANCE: [],
};

const everything: ApplicationRef = application({
  ownerId: ME,
  sourcerId: ME,
  teamLeadId: ME,
});

describe('polygraph permissions by role [ADR-028 §6]', () => {
  it.each(ROLE_COLUMNS)(
    '%s gets exactly its codes and is denied the rest',
    (role) => {
      const ctx = roleContext(role);
      for (const code of codes)
        expect(can(ctx, code, everything), code).toBe(
          allowed[role].includes(code),
        );
    },
  );

  it('gives the ready message to the owner, not to a sourcer only', () => {
    const ctx = roleContext('RECRUITER');
    const sourced = application({ sourcerId: ME });
    expect(can(ctx, 'polygraph.message', sourced)).toBe(false);
    expect(can(ctx, 'polygraph.message', application({ ownerId: ME }))).toBe(
      true,
    );
  });

  it.each(['HEAD_HR', 'HR'] as const)(
    'gives %s the ready message and file only from «Поліграф»',
    (role) => {
      const ctx = roleContext(role);
      const before: ApplicationRef = {
        type: 'application',
        ...appFacts({
          stage: 'TL_INTERVIEW',
          maxStageReached: 'TL_INTERVIEW',
        }),
      };
      expect(can(ctx, 'polygraph.message', before)).toBe(false);
      expect(can(ctx, 'polygraph.file.read', before)).toBe(false);
    },
  );
});
