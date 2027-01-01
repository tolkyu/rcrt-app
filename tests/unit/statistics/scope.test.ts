import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { statisticsWhere } from '@/server/authz/statistics-scope';
import { PERMISSIONS } from '@/server/authz/permissions';
import {
  creditedOwner,
  statisticsTimestampWhere,
} from '@/server/repositories/statistics';
import {
  contextFor,
  roleContext,
  GAMBLING,
  CRYPTO,
  ME,
} from '../authz/fixtures';

const dialect = new PgDialect();
const render = (auth: ReturnType<typeof roleContext>) =>
  dialect.sqlToQuery(
    statisticsWhere(auth, { verticalId: sql`v`, recruiterId: sql`credit` }),
  );

describe('statistics grants [VIS-02/03, D319]', () => {
  it.each(['ADMIN', 'FINANCE'] as const)('%s is global with aal2', (role) => {
    expect(render(roleContext(role)).sql).toBe('true');
    expect(render(roleContext(role, 'aal1')).sql).toBe('false');
  });
  it.each(['HR', 'HEAD_HR', 'TEAM_LEAD'] as const)(
    '%s contributes no statistics scope',
    (role) => {
      expect(render(roleContext(role)).sql).toBe('false');
    },
  );
  it('ties own credit to only that grant’s verticals', () => {
    expect(render(roleContext('RECRUITER'))).toMatchObject({
      sql: '(v in ($1) and credit = $2)',
      params: [GAMBLING, ME],
    });
    expect(render(roleContext('HEAD_RECRUITER'))).toMatchObject({
      sql: 'v in ($1)',
      params: [GAMBLING],
    });
  });
  it('ORs mixed roles without widening the own arm', () => {
    const result = render(
      contextFor([
        { role: 'HEAD_RECRUITER', verticalId: GAMBLING },
        { role: 'RECRUITER', verticalId: CRYPTO },
      ]),
    );
    expect(result.sql).toBe('(v in ($1) or (v in ($2) and credit = $3))');
    expect(result.params).toEqual([GAMBLING, CRYPTO, ME]);
    expect(
      render(
        contextFor([
          { role: 'HR', verticalId: GAMBLING },
          { role: 'RECRUITER', verticalId: CRYPTO },
        ]),
      ).params,
    ).toEqual([CRYPTO, ME]);
  });
  it('removes the obsolete HR permission', () => {
    expect(Object.keys(PERMISSIONS)).not.toContain('statistics.hr.read');
  });
  it('rebuilds event-day credit using the first next-day reassignment and deterministic id', () => {
    const result = dialect.sqlToQuery(creditedOwner(sql`event_at`));
    expect(result.sql).toContain("at time zone 'Europe/Kyiv'");
    expect(result.sql).toContain(
      "credit.type = 'application.owner_reassigned'",
    );
    expect(result.sql).toContain(
      'order by credit.occurred_at, credit.id limit 1',
    );
    expect(dialect.sqlToQuery(creditedOwner(sql`day`, 'date')).sql).toContain(
      'day::date + 1',
    );
    const bounds = dialect.sqlToQuery(
      statisticsTimestampWhere(sql`event_at`, '2026-10-25', '2026-10-25'),
    );
    expect(bounds.params).toEqual(['2026-10-25', '2026-10-25']);
    expect(bounds.sql).toContain('event_at <');
  });
});

function tsFiles(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? tsFiles(join(path, entry.name))
      : /\.tsx?$/.test(entry.name)
        ? [join(path, entry.name).replaceAll('\\', '/')]
        : [],
  );
}

describe('owner history architecture [ADR-033 §4]', () => {
  it('only the reassign service imports setApplicationOwner', () => {
    const users = ['server', 'app', 'lib', 'components', 'scripts']
      .flatMap(tsFiles)
      .filter((path) => path !== 'server/repositories/application-reassign.ts')
      .filter((path) =>
        /import\s*\{[^}]*\bsetApplicationOwner\b[^}]*\}/s.test(
          readFileSync(path, 'utf8'),
        ),
      );
    expect(users).toEqual(['server/services/application-reassign.ts']);
  });
});
