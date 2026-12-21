import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  applicationTlDecisionWhere,
  hasTlDecisionGrant,
  tlDecisionPermission,
} from '@/server/authz/application-tl-decision';
import { can, hasAnyGrant, requirePermission } from '@/server/authz/can';
import {
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '@/server/authz/candidate-scope';
import { PERMISSIONS } from '@/server/authz/permissions';
import { BUILTIN_ROLES } from '@/server/authz/roles';
import type { BuiltinRole } from '@/server/authz/types';
import { NotFoundError } from '@/server/http/errors';
import {
  application,
  contextFor,
  CRYPTO,
  GAMBLING,
  ME,
  OTHER,
  ROLE_COLUMNS,
  roleContext,
} from './fixtures';

const dialect = new PgDialect();
const render = (role: BuiltinRole, permission: ApplicationWritePermission) =>
  dialect.sqlToQuery(applicationWriteWhere(roleContext(role), permission));

const submittedTo = (teamLeadId: typeof ME | typeof OTHER) =>
  application({
    stage: 'SUBMITTED_TO_TL',
    maxStageReached: 'SUBMITTED_TO_TL',
    teamLeadId,
  });

type Code =
  | 'application.tl_decision'
  | 'application.tl_decision.on_behalf'
  | 'application.reject.undo';

const GRANTS: Readonly<Record<Code, Readonly<Record<BuiltinRole, string>>>> = {
  'application.tl_decision': {
    ADMIN: 'GLOBAL',
    HEAD_RECRUITER: 'none',
    RECRUITER: 'none',
    HEAD_HR: 'none',
    HR: 'none',
    TEAM_LEAD: 'SUBMITTED_TO_ME',
    FINANCE: 'none',
  },
  'application.tl_decision.on_behalf': {
    ADMIN: 'GLOBAL',
    HEAD_RECRUITER: 'VERTICAL',
    RECRUITER: 'OWN',
    HEAD_HR: 'none',
    HR: 'none',
    TEAM_LEAD: 'none',
    FINANCE: 'none',
  },
  'application.reject.undo': {
    ADMIN: 'GLOBAL',
    HEAD_RECRUITER: 'VERTICAL',
    RECRUITER: 'none',
    HEAD_HR: 'none',
    HR: 'none',
    TEAM_LEAD: 'none',
    FINANCE: 'none',
  },
};

describe('new Phase 3.1 codes are write permissions on applications only [PIPE-08]', () => {
  it.each(Object.keys(GRANTS) as Code[])('%s', (code) => {
    expect(PERMISSIONS[code].write).toBe(true);
    expect(PERMISSIONS[code].selfBenefit).toBe(false);
    expect(PERMISSIONS[code].mfa).toBe(false);
    expect(PERMISSIONS[code].resources).toEqual(['application']);
  });

  it('tl_decision no longer lets a custom role grant it vertical-wide', () => {
    expect(PERMISSIONS['application.tl_decision'].scopes).toEqual([
      'GLOBAL',
      'SUBMITTED_TO_ME',
    ]);
  });

  it('on_behalf and reject.undo keep their legal scopes', () => {
    expect(PERMISSIONS['application.tl_decision.on_behalf'].scopes).toEqual([
      'GLOBAL',
      'VERTICAL',
      'OWN',
    ]);
    expect(PERMISSIONS['application.reject.undo'].scopes).toEqual([
      'GLOBAL',
      'VERTICAL',
    ]);
  });
});

describe.each(Object.entries(GRANTS) as [Code, Record<BuiltinRole, string>][])(
  '%s: grant per built-in role',
  (code, expected) => {
    it.each(ROLE_COLUMNS)('%s', (role) => {
      const kinds = BUILTIN_ROLES[role]
        .filter((grant) => grant.permission === code)
        .map((grant) => grant.scope.kind);
      expect(kinds.length === 0 ? 'none' : kinds.join()).toBe(expected[role]);
    });
  },
);

describe('application.tl_decision: Team Lead of the application [PIPE-08, D178]', () => {
  const lead = roleContext('TEAM_LEAD');

  it('allows the Team Lead of a submitted application', () => {
    expect(can(lead, 'application.tl_decision', submittedTo(ME))).toBe(true);
  });

  it('denies a Team Lead of another vacancy', () => {
    expect(can(lead, 'application.tl_decision', submittedTo(OTHER))).toBe(
      false,
    );
    expect(can(lead, 'application.read', submittedTo(OTHER))).toBe(false);
  });

  it('denies an application that never reached SUBMITTED_TO_TL (scope floor, 404)', () => {
    const inWork = application({
      stage: 'IN_WORK',
      maxStageReached: 'IN_WORK',
      teamLeadId: ME,
    });
    expect(can(lead, 'application.tl_decision', inWork)).toBe(false);
    expect(can(lead, 'application.read', inWork)).toBe(false);
  });

  it('keeps the decision after a move back to IN_WORK because the floor is max_stage_reached', () => {
    const movedBack = application({
      stage: 'IN_WORK',
      maxStageReached: 'SUBMITTED_TO_TL',
      teamLeadId: ME,
    });
    expect(can(lead, 'application.tl_decision', movedBack)).toBe(true);
  });

  it('denies a Team Lead whose vertical differs', () => {
    expect(
      can(
        lead,
        'application.tl_decision',
        application({
          verticalId: CRYPTO,
          stage: 'SUBMITTED_TO_TL',
          maxStageReached: 'SUBMITTED_TO_TL',
          teamLeadId: ME,
        }),
      ),
    ).toBe(false);
  });

  it('does not give the Team Lead the on-behalf, undo, start or submit codes', () => {
    const own = submittedTo(ME);
    for (const code of [
      'application.tl_decision.on_behalf',
      'application.reject.undo',
      'application.move.in_work',
      'application.move.submitted_to_tl',
      'application.move_back.recruiting',
      'application.reject.recruiting',
      'application.withdraw',
    ] as const) {
      expect(hasAnyGrant(lead, code), code).toBe(false);
      expect(can(lead, code, own), code).toBe(false);
    }
  });

  it('is global only for Admin, who needs aal2', () => {
    const foreign = submittedTo(OTHER);
    expect(can(roleContext('ADMIN'), 'application.tl_decision', foreign)).toBe(
      true,
    );
    expect(
      can(roleContext('ADMIN', 'aal1'), 'application.tl_decision', foreign),
    ).toBe(false);
  });
});

describe('application.tl_decision.on_behalf [PIPE-08, D178]', () => {
  const code = 'application.tl_decision.on_behalf';
  const foreignLeadApp = (overrides: Parameters<typeof application>[0] = {}) =>
    application({
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 'SUBMITTED_TO_TL',
      teamLeadId: OTHER,
      ...overrides,
    });

  it('allows the Recruiter who owns the application', () => {
    expect(
      can(roleContext('RECRUITER'), code, foreignLeadApp({ ownerId: ME })),
    ).toBe(true);
  });

  it('denies a Recruiter who is only the sourcer, while read stays allowed', () => {
    const sourced = foreignLeadApp({ ownerId: OTHER, sourcerId: ME });
    expect(can(roleContext('RECRUITER'), code, sourced)).toBe(false);
    expect(can(roleContext('RECRUITER'), 'application.read', sourced)).toBe(
      true,
    );
  });

  it('denies a Recruiter who is neither owner nor sourcer (404 on read)', () => {
    const foreign = foreignLeadApp();
    expect(can(roleContext('RECRUITER'), code, foreign)).toBe(false);
    expect(can(roleContext('RECRUITER'), 'application.read', foreign)).toBe(
      false,
    );
  });

  it('allows a Head Recruiter of the vertical and denies another vertical', () => {
    const head = roleContext('HEAD_RECRUITER');
    expect(can(head, code, foreignLeadApp())).toBe(true);
    expect(can(head, code, foreignLeadApp({ verticalId: CRYPTO }))).toBe(false);
    expect(
      can(head, 'application.read', foreignLeadApp({ verticalId: CRYPTO })),
    ).toBe(false);
  });

  it('allows Admin on any vertical', () => {
    expect(
      can(roleContext('ADMIN'), code, foreignLeadApp({ verticalId: CRYPTO })),
    ).toBe(true);
  });

  it.each(['HEAD_HR', 'HR', 'TEAM_LEAD', 'FINANCE'] as const)(
    'denies %s everywhere, even on a row they can read',
    (role) => {
      const ctx = roleContext(role);
      expect(hasAnyGrant(ctx, code)).toBe(false);
      expect(can(ctx, code, foreignLeadApp({ ownerId: ME }))).toBe(false);
      expect(can(ctx, code, submittedTo(ME))).toBe(false);
    },
  );

  it('Finance has no application.read, so the route answers 404 before any write check', () => {
    expect(() =>
      requirePermission(roleContext('FINANCE'), 'application.read'),
    ).toThrow(NotFoundError);
  });

  it.each(['HEAD_HR', 'HR'] as const)(
    '%s reads an application from POLYGRAPH and is then denied with 403 (no write grant)',
    (role) => {
      const ctx = roleContext(role);
      expect(() => requirePermission(ctx, 'application.read')).not.toThrow();
      expect(can(ctx, 'application.read', application())).toBe(true);
      expect(hasAnyGrant(ctx, code)).toBe(false);
    },
  );

  it('mixed roles: Head Recruiter in one vertical and Recruiter in another stay separate (DG-10)', () => {
    const mixed = contextFor([
      { role: 'HEAD_RECRUITER', verticalId: CRYPTO },
      { role: 'RECRUITER', verticalId: GAMBLING },
    ]);
    expect(
      can(mixed, code, foreignLeadApp({ verticalId: CRYPTO, ownerId: OTHER })),
    ).toBe(true);
    expect(can(mixed, code, foreignLeadApp({ ownerId: OTHER }))).toBe(false);
    expect(can(mixed, code, foreignLeadApp({ ownerId: ME }))).toBe(true);
  });
});

describe('application.reject.undo (7-day path) [PIPE-07, D181]', () => {
  const code = 'application.reject.undo';
  const rejected = (overrides: Parameters<typeof application>[0] = {}) =>
    application({
      stage: 'REJECTED',
      maxStageReached: 'SUBMITTED_TO_TL',
      teamLeadId: OTHER,
      ...overrides,
    });

  it('allows a Head Recruiter of the vertical and Admin', () => {
    expect(can(roleContext('HEAD_RECRUITER'), code, rejected())).toBe(true);
    expect(
      can(roleContext('ADMIN'), code, rejected({ verticalId: CRYPTO })),
    ).toBe(true);
  });

  it('denies a Head Recruiter of another vertical', () => {
    expect(
      can(
        roleContext('HEAD_RECRUITER'),
        code,
        rejected({ verticalId: CRYPTO }),
      ),
    ).toBe(false);
  });

  it.each(['RECRUITER', 'HEAD_HR', 'HR', 'TEAM_LEAD', 'FINANCE'] as const)(
    'denies %s, including the owner and the declining Team Lead',
    (role) => {
      const ctx = roleContext(role);
      expect(hasAnyGrant(ctx, code)).toBe(false);
      expect(can(ctx, code, rejected({ ownerId: ME, teamLeadId: ME }))).toBe(
        false,
      );
    },
  );

  it('Admin without aal2 is denied', () => {
    expect(can(roleContext('ADMIN', 'aal1'), code, rejected())).toBe(false);
  });
});

describe('tlDecisionPermission names the code that allowed the action [D178]', () => {
  it('returns the own-decision code for the Team Lead', () => {
    expect(
      tlDecisionPermission(roleContext('TEAM_LEAD'), submittedTo(ME)),
    ).toBe('application.tl_decision');
  });

  it('returns the on-behalf code for a Recruiter owner and a Head Recruiter', () => {
    const app = application({
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 'SUBMITTED_TO_TL',
      ownerId: ME,
    });
    expect(tlDecisionPermission(roleContext('RECRUITER'), app)).toBe(
      'application.tl_decision.on_behalf',
    );
    expect(tlDecisionPermission(roleContext('HEAD_RECRUITER'), app)).toBe(
      'application.tl_decision.on_behalf',
    );
  });

  it('prefers the own-decision code for an Admin who is the Team Lead', () => {
    expect(tlDecisionPermission(roleContext('ADMIN'), submittedTo(ME))).toBe(
      'application.tl_decision',
    );
    expect(tlDecisionPermission(roleContext('ADMIN'), submittedTo(OTHER))).toBe(
      'application.tl_decision',
    );
  });

  it('returns null when neither code applies', () => {
    expect(
      tlDecisionPermission(roleContext('TEAM_LEAD'), submittedTo(OTHER)),
    ).toBeNull();
    expect(tlDecisionPermission(roleContext('HR'), application())).toBeNull();
    expect(
      tlDecisionPermission(
        roleContext('RECRUITER'),
        application({ ownerId: OTHER, sourcerId: ME }),
      ),
    ).toBeNull();
  });

  it('hasTlDecisionGrant is true only for Admin, Team Lead, Head Recruiter and Recruiter', () => {
    expect(
      ROLE_COLUMNS.filter((role) => hasTlDecisionGrant(roleContext(role))),
    ).toEqual(['ADMIN', 'HEAD_RECRUITER', 'RECRUITER', 'TEAM_LEAD']);
  });
});

describe('write predicates agree with can() on the same scope kinds [VIS-01, VIS-02, ADR-002]', () => {
  const codes = [
    'application.tl_decision',
    'application.tl_decision.on_behalf',
    'application.reject.undo',
    'application.move.in_work',
    'application.move.submitted_to_tl',
    'application.move_back.recruiting',
  ] as const;

  it.each(
    codes.flatMap((code) => ROLE_COLUMNS.map((role) => [code, role] as const)),
  )(
    '%s × %s renders a predicate only when the role holds a grant',
    (code, role) => {
      const sql = render(role, code).sql;
      const held = hasAnyGrant(roleContext(role), code);
      if (!held) expect(sql).toBe('false');
      else if (role === 'ADMIN') expect(sql).toBe('true');
      else expect(sql).not.toBe('false');
    },
  );

  it('Team Lead predicate is the Team Lead column with the SUBMITTED_TO_TL floor', () => {
    const query = render('TEAM_LEAD', 'application.tl_decision');
    expect(query.sql).toContain('"team_lead_id" = $');
    expect(query.sql).toContain('"max_stage_reached" >= 3');
    expect(query.params).toContain(ME);
    expect(query.params).toContain(GAMBLING);
  });

  it('Recruiter on-behalf predicate is the owner column only, never the sourcer', () => {
    const query = render('RECRUITER', 'application.tl_decision.on_behalf');
    expect(query.sql).toContain('"owner_id" = $');
    expect(query.sql).not.toContain('"sourcer_id"');
    expect(query.sql).not.toContain('"team_lead_id"');
  });

  it('Head Recruiter predicates are the vertical only', () => {
    for (const code of [
      'application.tl_decision.on_behalf',
      'application.reject.undo',
    ] as const) {
      const query = render('HEAD_RECRUITER', code);
      expect(query.sql).toContain('"vertical_id" in ($');
      expect(query.sql).not.toContain('"owner_id"');
      expect(query.params).toContain(GAMBLING);
      expect(query.params).not.toContain(CRYPTO);
    }
  });

  it('a predicate never reads a column that migration 0035 adds', () => {
    for (const code of codes) {
      for (const role of ROLE_COLUMNS) {
        const { sql } = render(role, code);
        expect(sql).not.toMatch(
          /tl_decided_by|tl_rejected_at|handover_due_at|handover_at/,
        );
      }
    }
  });

  it('combined decision predicate is the OR of the own and on-behalf arms', () => {
    const lead = dialect.sqlToQuery(
      applicationTlDecisionWhere(roleContext('TEAM_LEAD')),
    );
    expect(lead.sql).toContain('"team_lead_id" = $');
    const recruiter = dialect.sqlToQuery(
      applicationTlDecisionWhere(roleContext('RECRUITER')),
    );
    expect(recruiter.sql).toContain('"owner_id" = $');
    expect(recruiter.sql).not.toContain('"team_lead_id"');
    const head = dialect.sqlToQuery(
      applicationTlDecisionWhere(roleContext('HEAD_RECRUITER')),
    );
    expect(head.sql).toContain('"vertical_id" in ($');
    expect(
      dialect.sqlToQuery(applicationTlDecisionWhere(roleContext('ADMIN'))).sql,
    ).toBe('(true or true)');
    for (const role of ['HR', 'HEAD_HR', 'FINANCE'] as const) {
      expect(
        dialect.sqlToQuery(applicationTlDecisionWhere(roleContext(role))).sql,
      ).toBe('(false or false)');
    }
  });
});
