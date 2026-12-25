import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { can } from '@/server/authz/can';
import { applicationWriteWhere } from '@/server/authz/candidate-scope';
import type { BuiltinRole } from '@/server/authz/types';
import { application, CRYPTO, ME, OTHER, roleContext } from './fixtures';

const dialect = new PgDialect();
const render = (
  role: BuiltinRole,
  permission: Parameters<typeof applicationWriteWhere>[1],
) => dialect.sqlToQuery(applicationWriteWhere(roleContext(role), permission));

describe.each([
  'application.reject.recruiting',
  'application.withdraw',
  'application.route',
] as const)(
  '%s for a Recruiter is owner-only [CAND-03-4, ADR-021 B-5]',
  (permission) => {
    const recruiter = roleContext('RECRUITER');

    it('allows the application owner', () => {
      expect(
        can(
          recruiter,
          permission,
          application({ ownerId: ME, sourcerId: OTHER }),
        ),
      ).toBe(true);
    });

    it('denies a sourcer who is not the owner, while read stays allowed', () => {
      const sourced = application({ ownerId: OTHER, sourcerId: ME });
      expect(can(recruiter, permission, sourced)).toBe(false);
      expect(can(recruiter, 'application.read', sourced)).toBe(true);
    });

    it('denies a Recruiter who is neither owner nor sourcer', () => {
      expect(can(recruiter, permission, application({ ownerId: OTHER }))).toBe(
        false,
      );
    });

    it('keeps Head Recruiter and Admin free of the owner rule', () => {
      const foreign = application({ ownerId: OTHER, sourcerId: OTHER });
      expect(can(roleContext('HEAD_RECRUITER'), permission, foreign)).toBe(
        true,
      );
      expect(can(roleContext('ADMIN'), permission, foreign)).toBe(true);
    });

    it('denies a Head Recruiter outside the vertical', () => {
      expect(
        can(
          roleContext('HEAD_RECRUITER'),
          permission,
          application({ verticalId: CRYPTO }),
        ),
      ).toBe(false);
    });

    it('renders the Recruiter predicate on the owner column only', () => {
      const query = render('RECRUITER', permission);
      expect(query.sql).toContain('"owner_id" = $');
      expect(query.sql).not.toContain('"sourcer_id"');
      expect(query.params).toContain(ME);
    });

    it('renders Head Recruiter as the vertical and Admin as true', () => {
      expect(render('HEAD_RECRUITER', permission).sql).not.toContain(
        '"owner_id"',
      );
      expect(render('ADMIN', permission).sql).toBe('true');
    });

    it.each(['TEAM_LEAD', 'HR', 'HEAD_HR', 'FINANCE'] as const)(
      'matches nothing for %s',
      (role) => {
        expect(render(role, permission).sql).toBe('false');
      },
    );
  },
);
