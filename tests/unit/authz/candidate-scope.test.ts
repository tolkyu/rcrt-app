import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  applicationReadWhere,
  vacancyApplicationReadWhere,
  vacancyApplicationRowReadWhere,
  readsWholeVacancyApplications,
  candidateCardScopes,
  candidateEventReadWhere,
  seesCandidatePool,
  candidateContactsWhere,
  candidatePoolVisibleWhere,
  candidateReadWhere,
  candidateUpdateWhere,
  candidateFlagSetWhere,
  candidateSearchWhere,
  canSeeCandidatePool,
  candidateVerticalOptionsWhere,
} from '@/server/authz/candidate-scope';
import { commentScopes } from '@/server/authz/comment-scope';
import { assertCanActOn, can, canActOn } from '@/server/authz/can';
import type { BuiltinRole } from '@/server/authz/types';
import {
  appFacts,
  candidate,
  contextFor,
  CRYPTO,
  GAMBLING,
  ME,
  OTHER,
  roleContext,
} from './fixtures';

const dialect = new PgDialect();
const render = (where: Parameters<typeof dialect.sqlToQuery>[0]) =>
  dialect.sqlToQuery(where);
const read = (role: BuiltinRole) =>
  render(candidateReadWhere(roleContext(role)));
const THROUGH_APPLICATION = 'in (select "app"."application"."candidate_id"';

describe('vacancy-only closed application reach [STORY-VAC-04-3]', () => {
  it.each([
    'RECRUITER',
    'HEAD_RECRUITER',
    'HR',
    'HEAD_HR',
    'TEAM_LEAD',
  ] satisfies BuiltinRole[])(
    '%s retains canonical grants and candidate vertical checks while adding closed-row reach only here',
    (role) => {
      const canonical = render(applicationReadWhere(roleContext(role)));
      const vacancy = render(vacancyApplicationReadWhere(roleContext(role)));
      expect(vacancy.params).toEqual(canonical.params);
      expect(vacancy.sql).toContain('"application"."deleted_at" is null');
      expect(vacancy.sql).toContain('cv.vertical_id');
      const row = render(vacancyApplicationRowReadWhere(roleContext(role)));
      expect(row.params).toEqual(vacancy.params);
      expect(row.sql).toContain(
        '"application"."vertical_id" = "app"."candidate"."vertical_id"',
      );
      expect(row.sql).not.toContain('cv.vertical_id');
      expect(vacancy.sql).toContain('"application"."closed_at" is not null');
      expect(canonical.sql).not.toContain('closed_at');
      if (role === 'RECRUITER') {
        expect(vacancy.sql).toContain('"application"."owner_id"');
        expect(vacancy.sql).toContain('"application"."sourcer_id"');
        expect(vacancy.params).toContain(ME);
      }
      if (role === 'HR' || role === 'HEAD_HR')
        expect(vacancy.sql).toContain('>= 5');
      if (role === 'TEAM_LEAD') {
        expect(vacancy.sql).toContain('>= 3');
        expect(vacancy.sql).toContain('"application"."team_lead_id"');
      }
      expect(vacancy.params).toContain(GAMBLING);
      expect(vacancy.params).not.toContain(CRYPTO);
    },
  );
  it('grants no closed-row reach to Finance, an empty context or withheld Admin', () => {
    for (const ctx of [
      roleContext('FINANCE'),
      contextFor([]),
      roleContext('ADMIN', 'aal1'),
    ]) {
      expect(render(vacancyApplicationReadWhere(ctx)).sql).toContain(
        'and false',
      );
      expect(readsWholeVacancyApplications(ctx, GAMBLING)).toBe(false);
    }
  });
  it('permits counters only for a whole-vacancy application grant in the actual vertical', () => {
    expect(readsWholeVacancyApplications(roleContext('ADMIN'), CRYPTO)).toBe(
      true,
    );
    expect(
      readsWholeVacancyApplications(roleContext('HEAD_RECRUITER'), GAMBLING),
    ).toBe(true);
    expect(
      readsWholeVacancyApplications(roleContext('HEAD_RECRUITER'), CRYPTO),
    ).toBe(false);
    for (const role of [
      'RECRUITER',
      'HR',
      'HEAD_HR',
      'TEAM_LEAD',
    ] satisfies BuiltinRole[])
      expect(readsWholeVacancyApplications(roleContext(role), GAMBLING)).toBe(
        false,
      );
  });
});

describe('candidate.read scope predicates [VIS-01, ADR-021 §Scope builders]', () => {
  it.each([
    'ADMIN',
    'HEAD_RECRUITER',
    'RECRUITER',
    'HEAD_HR',
    'HR',
    'TEAM_LEAD',
  ] as const)(
    '%s never matches a deleted, merged-away or purged candidate',
    (role) => {
      const { sql } = read(role);
      expect(sql).toContain('"deleted_at" is null');
      expect(sql).toContain('"merged_into_id" is null');
      expect(sql).toContain('"purged_at" is null');
    },
  );

  it('Admin reads every vertical', () => {
    const query = read('ADMIN');
    expect(query.sql).toContain('and true');
    expect(query.params).toEqual([]);
  });

  it('Admin without TOTP reads nothing', () => {
    const ctx = roleContext('ADMIN', 'aal1');
    expect(render(candidateReadWhere(ctx)).sql).toContain('and false');
    expect(candidateContactsWhere(ctx)).toBeNull();
    expect(canSeeCandidatePool(ctx)).toBe(false);
  });

  it('Head Recruiter reads the vertical, with no application probe', () => {
    const query = read('HEAD_RECRUITER');
    expect(query.sql).toContain('"vertical_id" in ($');
    expect(query.sql).not.toContain(THROUGH_APPLICATION);
    expect(query.params).toEqual([GAMBLING]);
  });

  it('Recruiter reads own candidates: sourcer, owner or an application he owns or sourced, in the role vertical', () => {
    const query = read('RECRUITER');
    expect(query.sql).toContain('"sourcer_id" = $');
    expect(query.sql).toContain('"owner_id" = $');
    expect(query.sql).toContain(THROUGH_APPLICATION);
    expect(query.params.filter((p) => p === ME)).toHaveLength(4);
    expect(query.params.filter((p) => p === GAMBLING)).toHaveLength(2);
  });

  it.each(['HEAD_HR', 'HR'] as const)(
    '%s reads only candidates with an application that reached Polygraph (rank 5), ended or not',
    (role) => {
      const query = read(role);
      expect(query.sql).toContain(THROUGH_APPLICATION);
      expect(query.sql).toContain('"max_stage_reached" >= 5');
      expect(query.sql).not.toContain('"closed_at"');
      expect(query.params).not.toContain(ME);
    },
  );

  it('Team Lead reads only candidates submitted to him (rank 3), ended or not', () => {
    const query = read('TEAM_LEAD');
    expect(query.sql).toContain('"team_lead_id" = $');
    expect(query.sql).toContain('"max_stage_reached" >= 3');
    expect(query.sql).not.toContain('"closed_at"');
    expect(query.params).toContain(ME);
  });

  it('Finance reads nothing', () => {
    expect(read('FINANCE').sql).toContain('and false');
  });

  it('mixed roles OR their grants and keep each one in its own vertical', () => {
    const ctx = contextFor([
      { role: 'RECRUITER', verticalId: GAMBLING },
      { role: 'HR', verticalId: CRYPTO },
    ]);
    const query = render(candidateReadWhere(ctx));
    expect(query.sql).toContain(' or ');
    expect(query.sql).toContain('>= 5');
    expect(query.params).toContain(GAMBLING);
    expect(query.params).toContain(CRYPTO);
  });

  it('a user with no role reads nothing', () => {
    expect(render(candidateReadWhere(contextFor([]))).sql).toContain(
      'and false',
    );
  });
});

describe('application.read scope predicates [D52]', () => {
  it.each([
    ['ADMIN', 'true'],
    ['FINANCE', 'false'],
  ] as const)('%s: %s', (role, fragment) => {
    expect(render(applicationReadWhere(roleContext(role))).sql).toContain(
      `and ${fragment}`,
    );
  });

  it('Head Recruiter, Recruiter, HR and Team Lead each keep their own arm and never see deleted applications', () => {
    const arms = {
      HEAD_RECRUITER: '"vertical_id" in ($',
      RECRUITER: '"owner_id" = $',
      HR: '"max_stage_reached" >= 5',
      TEAM_LEAD: '"team_lead_id" = $',
    } as const;
    for (const [role, arm] of Object.entries(arms)) {
      const { sql } = render(
        applicationReadWhere(roleContext(role as keyof typeof arms)),
      );
      expect(sql, role).toContain(arm);
      expect(sql, role).toContain('"deleted_at" is null');
    }
  });
});

describe('contacts and pool visibility [D20, D48, ADR-021 decision 10]', () => {
  it.each([
    ['ADMIN', true],
    ['HEAD_RECRUITER', true],
    ['RECRUITER', true],
    ['HEAD_HR', true],
    ['HR', true],
    ['TEAM_LEAD', false],
    ['FINANCE', false],
  ] as const)('%s contacts grant: %s', (role, granted) => {
    expect(candidateContactsWhere(roleContext(role)) !== null).toBe(granted);
  });

  it.each([
    ['ADMIN', true],
    ['HEAD_RECRUITER', true],
    ['RECRUITER', true],
    ['HEAD_HR', false],
    ['HR', false],
    ['TEAM_LEAD', false],
    ['FINANCE', false],
  ] as const)('%s may filter and see pool status: %s', (role, allowed) => {
    expect(canSeeCandidatePool(roleContext(role))).toBe(allowed);
  });

  it('pool status is false for application-only readers and row-local for a Recruiter', () => {
    for (const role of ['HEAD_HR', 'HR', 'TEAM_LEAD', 'FINANCE'] as const)
      expect(render(candidatePoolVisibleWhere(roleContext(role))).sql).toBe(
        'false',
      );
    const recruiter = render(
      candidatePoolVisibleWhere(roleContext('RECRUITER')),
    );
    expect(recruiter.sql).toContain('"sourcer_id" = $');
    expect(recruiter.sql).not.toContain(THROUGH_APPLICATION);
    expect(render(candidatePoolVisibleWhere(roleContext('ADMIN'))).sql).toBe(
      'true',
    );
  });

  it('a Team Lead who is also a Recruiter elsewhere sees pool status only there', () => {
    const ctx = contextFor([
      { role: 'TEAM_LEAD', verticalId: GAMBLING },
      { role: 'RECRUITER', verticalId: CRYPTO },
    ]);
    const query = render(candidatePoolVisibleWhere(ctx));
    expect(query.params).toContain(CRYPTO);
    expect(query.params).not.toContain(GAMBLING);
  });

  it('vertical options follow the same grants', () => {
    expect(
      render(candidateVerticalOptionsWhere(roleContext('ADMIN'))).sql,
    ).toBe('true');
    expect(
      render(candidateVerticalOptionsWhere(roleContext('FINANCE'))).sql,
    ).toBe('false');
    expect(
      render(candidateVerticalOptionsWhere(roleContext('TEAM_LEAD'))).params,
    ).toEqual([GAMBLING]);
  });
});

describe('search predicate [D20, D143, ADR-021 §Search]', () => {
  const text = { kind: 'TEXT', text: 'ігор' } as const;
  const phone = { kind: 'PHONE', digits: '380501234567' } as const;

  it('Team Lead matches names only, and a phone query matches nothing', () => {
    const ctx = roleContext('TEAM_LEAD');
    const query = render(candidateSearchWhere(ctx, text)!);
    expect(query.sql).toContain('"search_name" like $');
    expect(query.sql).not.toContain('search_contacts');
    expect(candidateSearchWhere(ctx, phone)).toBeNull();
  });

  it.each(['ADMIN', 'HEAD_RECRUITER', 'RECRUITER', 'HEAD_HR', 'HR'] as const)(
    '%s matches contacts only inside the contacts scope',
    (role) => {
      const ctx = roleContext(role);
      const named = render(candidateSearchWhere(ctx, text)!);
      expect(named.sql).toContain('"search_name" like $');
      expect(named.sql).toContain('"search_contacts" like $');
      const phoned = render(candidateSearchWhere(ctx, phone)!);
      expect(phoned.sql).not.toContain('search_name');
      expect(phoned.sql).toContain('"search_contacts" like $');
      expect(phoned.params[0]).toBe('%380501234567%');
    },
  );

  it('Finance and a user without roles have no contacts arm', () => {
    for (const ctx of [roleContext('FINANCE'), contextFor([])])
      expect(candidateSearchWhere(ctx, phone)).toBeNull();
  });

  it('escapes LIKE wildcards in the text', () => {
    const query = render(
      candidateSearchWhere(roleContext('ADMIN'), {
        kind: 'TEXT',
        text: '50%_a\\',
      })!,
    );
    expect(query.params[0]).toBe('%50\\%\\_a\\\\%');
  });
});

describe('card scopes and the event reader [B-1, B-2, N-13, ADR-021 §Scope builders]', () => {
  type Row = Parameters<typeof candidateEventReadWhere>[1];
  const visible = (over: Record<string, unknown> = {}) =>
    ({
      id: 'c1',
      verticalId: GAMBLING,
      sourcerId: OTHER,
      ownerId: OTHER,
      version: 1,
      timelineIds: ['c1', 'c0'],
      ...over,
    }) as unknown as Row;
  const events = (role: BuiltinRole, row = visible()) => {
    const ctx = roleContext(role);
    return render(candidateEventReadWhere(ctx, row, commentScopes(ctx).event));
  };

  it.each(['ADMIN', 'HEAD_RECRUITER', 'RECRUITER', 'HR', 'TEAM_LEAD'] as const)(
    '%s reads only the server-built candidate ids, allowlisted types, GENERAL events and readable applications',
    (role) => {
      const query = events(role);
      expect(query.sql).toContain('"entity_event"."candidate_id" in ($');
      expect(query.params).toEqual(
        expect.arrayContaining(['c1', 'c0', 'GENERAL']),
      );
      expect(query.sql).toContain('"entity_event"."sensitivity" = $');
      expect(query.sql).toContain('"entity_event"."type" in ($');
      expect(query.sql).toContain('"entity_event"."application_id" is null');
      expect(query.sql).toContain('exists (select 1 from "app"."application"');
      expect(query.sql).toContain('"deleted_at" is null');
    },
  );

  it.each(['ADMIN', 'HEAD_RECRUITER', 'RECRUITER', 'HR', 'TEAM_LEAD'] as const)(
    '%s never reads an application event that has no application id [L-1]',
    (role) => {
      expect(events(role).sql).toContain('"entity_event"."type" not like $');
      expect(events(role).params).toContain('application.%');
    },
  );

  it('only Admin reads candidate-level events of another vertical; the rest are bound to the candidate vertical [L-2]', () => {
    const column = '"entity_event"."vertical_id" = $';
    expect(events('ADMIN').sql).not.toContain(column);
    for (const role of [
      'HEAD_RECRUITER',
      'RECRUITER',
      'HR',
      'TEAM_LEAD',
    ] as const) {
      expect(events(role).sql).toContain(column);
      expect(events(role).params).toContain(GAMBLING);
    }
    const admin = contextFor([{ role: 'ADMIN', verticalId: null }], 'aal1');
    expect(
      render(
        candidateEventReadWhere(admin, visible(), commentScopes(admin).event),
      ).sql,
    ).toContain(column);
  });

  it('a comment event needs a readable application and passes the comment cut [D235]', () => {
    for (const role of ['ADMIN', 'RECRUITER', 'TEAM_LEAD'] as const) {
      expect(events(role).params).toContain('comment.%');
      expect(events(role).sql).toContain('"entity_event"."type" <> $');
      expect(events(role).sql).toContain('"entity_event"."occurred_at" <=');
      expect(events(role).sql).toContain('"entity_event"."actor_id" = $');
    }
  });

  it('the application rule inside the event predicate is the role scope', () => {
    expect(events('HR').sql).toContain('"max_stage_reached" >= 5');
    expect(events('TEAM_LEAD').sql).toContain('"team_lead_id" = $');
  });

  it('flag events are in the type list only for a reader who sees the pool status', () => {
    expect(events('HEAD_RECRUITER').params).toContain('candidate.flag_set');
    expect(events('ADMIN').params).toContain('candidate.flag_cleared');
    for (const role of ['HR', 'TEAM_LEAD', 'RECRUITER'] as const)
      expect(events(role).params).not.toContain('candidate.flag_set');
    expect(events('RECRUITER', visible({ ownerId: ME })).params).toContain(
      'candidate.flag_set',
    );
  });

  it('shows a merge once: the merged-away record own candidate.merged event is not read, only the winner one [CAND-02]', () => {
    const query = events('HEAD_RECRUITER');
    expect(query.sql).toContain('"entity_event"."type" <> $');
    expect(query.params).toContain('candidate.merged');
    expect(query.sql).toContain('"entity_event"."candidate_id" = $');
  });

  it('Finance reads no event row', () => {
    expect(events('FINANCE').sql).toContain('false');
  });

  it.each([
    ['ADMIN', {}, true],
    ['HEAD_RECRUITER', {}, true],
    ['HEAD_RECRUITER', { verticalId: CRYPTO }, false],
    ['RECRUITER', {}, false],
    ['RECRUITER', { sourcerId: ME }, true],
    ['RECRUITER', { ownerId: ME }, true],
    ['RECRUITER', { ownerId: ME, verticalId: CRYPTO }, false],
    ['HR', { ownerId: ME }, false],
    ['HEAD_HR', { sourcerId: ME }, false],
    ['TEAM_LEAD', { ownerId: ME }, false],
    ['FINANCE', { ownerId: ME }, false],
  ] as const)('seesCandidatePool: %s with %j is %s', (role, over, expected) => {
    expect(seesCandidatePool(roleContext(role), visible(over))).toBe(expected);
  });

  it('the row twin follows each grant of a mixed role in its own vertical', () => {
    const ctx = contextFor([
      { role: 'RECRUITER', verticalId: GAMBLING },
      { role: 'TEAM_LEAD', verticalId: CRYPTO },
    ]);
    expect(seesCandidatePool(ctx, visible({ ownerId: ME }))).toBe(true);
    expect(
      seesCandidatePool(ctx, visible({ ownerId: ME, verticalId: CRYPTO })),
    ).toBe(false);
  });

  it('the card scopes hold no contacts arm without a grant, and the application scope is the shared one', () => {
    expect(candidateCardScopes(roleContext('TEAM_LEAD')).contacts).toBeNull();
    expect(candidateCardScopes(roleContext('HR')).contacts).not.toBeNull();
    const hr = roleContext('HR');
    expect(render(candidateCardScopes(hr).application).sql).toBe(
      render(applicationReadWhere(hr)).sql,
    );
  });
});

describe('candidate.update scope [D159, authz-matrix ¹¹]', () => {
  const update = (role: BuiltinRole) =>
    render(candidateUpdateWhere(roleContext(role)));

  it('Recruiter edits through sourcer or owner only, never through an application', () => {
    const { sql, params } = update('RECRUITER');
    expect(sql).toContain('"sourcer_id"');
    expect(sql).toContain('"owner_id"');
    expect(sql).not.toContain('application');
    expect(params).toContain(ME);
  });

  it('Head Recruiter edits the whole vertical and Admin everything', () => {
    expect(update('HEAD_RECRUITER').sql).toContain('"vertical_id" in');
    expect(update('HEAD_RECRUITER').sql).not.toContain('"sourcer_id"');
    expect(update('ADMIN').sql).toBe('true');
  });

  it.each(['HEAD_HR', 'HR', 'TEAM_LEAD'] as const)(
    '%s has no edit scope',
    (role) => {
      expect(update(role).sql).toBe('false');
    },
  );

  it('the in-memory twin refuses an application-only Recruiter and allows the sourcer and the owner', () => {
    const auth = roleContext('RECRUITER');
    const viaApplication = candidate({
      sourcerId: OTHER,
      ownerId: OTHER,
      applications: [appFacts({ ownerId: ME })],
    });
    expect(can(auth, 'candidate.read', viaApplication)).toBe(true);
    expect(can(auth, 'candidate.update', viaApplication)).toBe(false);
    expect(can(auth, 'candidate.update', candidate({ sourcerId: ME }))).toBe(
      true,
    );
    expect(
      can(
        auth,
        'candidate.update',
        candidate({ sourcerId: OTHER, ownerId: ME }),
      ),
    ).toBe(true);
  });
});

describe('candidate.bonus_flags.set scope [D66, D159, CAND-05]', () => {
  const flagSet = (role: BuiltinRole) =>
    render(candidateFlagSetWhere(roleContext(role)));

  it('follows the edit scope: sourcer or owner for a Recruiter, the vertical for a Head Recruiter, everything for Admin', () => {
    const { sql, params } = flagSet('RECRUITER');
    expect(sql).toContain('"sourcer_id"');
    expect(sql).toContain('"owner_id"');
    expect(sql).not.toContain('application');
    expect(params).toContain(ME);
    expect(flagSet('HEAD_RECRUITER').sql).not.toContain('"sourcer_id"');
    expect(flagSet('ADMIN').sql).toBe('true');
  });

  it.each(['HEAD_HR', 'HR', 'TEAM_LEAD', 'FINANCE'] as const)(
    '%s has no flag scope',
    (role) => {
      expect(flagSet(role).sql).toBe('false');
    },
  );

  it('the in-memory twin refuses an application-only Recruiter and allows the sourcer and the owner', () => {
    const auth = roleContext('RECRUITER');
    const viaApplication = candidate({
      sourcerId: OTHER,
      ownerId: OTHER,
      applications: [appFacts({ ownerId: ME })],
    });
    expect(can(auth, 'candidate.bonus_flags.set', viaApplication)).toBe(false);
    expect(
      can(auth, 'candidate.bonus_flags.set', candidate({ sourcerId: ME })),
    ).toBe(true);
    expect(
      can(
        auth,
        'candidate.bonus_flags.set',
        candidate({ sourcerId: OTHER, ownerId: ME }),
      ),
    ).toBe(true);
  });

  it('clearing refuses an Admin who benefits through the candidate or any of its applications', () => {
    const admin = roleContext('ADMIN');
    const clear = (target: ReturnType<typeof candidate>) =>
      canActOn(admin, 'candidate.bonus_flags.clear', target, []);
    expect(clear(candidate({ sourcerId: OTHER, ownerId: OTHER }))).toBe(true);
    expect(clear(candidate({ sourcerId: ME }))).toBe(false);
    expect(clear(candidate({ sourcerId: OTHER, ownerId: ME }))).toBe(false);
    expect(
      clear(
        candidate({
          sourcerId: OTHER,
          ownerId: OTHER,
          applications: [appFacts({ sourcerId: ME })],
        }),
      ),
    ).toBe(false);
    expect(() =>
      assertCanActOn(
        admin,
        'candidate.bonus_flags.clear',
        candidate({ sourcerId: ME }),
        [],
      ),
    ).toThrow('SELF_BENEFIT_FORBIDDEN');
  });
});
