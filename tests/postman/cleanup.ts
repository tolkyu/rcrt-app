import postgres from 'postgres';
import {
  assertDisposableLocalData,
  parseLocalDatabaseTargets,
} from '../../lib/env';

export const removeThrowawayPositions = (
  source: Record<string, string | undefined>,
  namePrefix = 'Тест API ',
) =>
  removeByPrefix(source, namePrefix, (sql) =>
    sql.begin(async (tx) => {
      await tx`alter table app.bonus_change disable trigger bonus_change_append_only`;
      await tx`
          delete from app.bonus_change c
          using app.position p
          where c.position_id = p.id
            and starts_with(p.name, ${namePrefix})
            and not exists (select 1 from app.vacancy v where v.position_id = p.id)`;
      await tx`alter table app.bonus_change enable trigger bonus_change_append_only`;
      return tx`
          delete from app.position p
          where starts_with(p.name, ${namePrefix})
            and not exists (select 1 from app.vacancy v where v.position_id = p.id)
          returning p.id`;
    }),
  );

export const removeThrowawayPlaces = (
  source: Record<string, string | undefined>,
  namePrefix = 'Тест API ',
) =>
  removeByPrefix(
    source,
    namePrefix,
    (sql) => sql`
      delete from app.polygraph_location p
      where starts_with(p.name, ${namePrefix})
        and not exists (select 1 from app.polygraph g where g.location_id = p.id)
      returning p.id`,
  );

async function removeByPrefix(
  source: Record<string, string | undefined>,
  namePrefix: string,
  remove: (sql: postgres.Sql) => Promise<readonly unknown[]>,
): Promise<number> {
  if (!/^Тест (API|E2E) /.test(namePrefix))
    throw new Error(
      'Refusing to delete rows by a prefix that is not a test prefix',
    );
  const { migrationUrl } = parseLocalDatabaseTargets({
    ...source,
    APP_ENV: 'local',
  });
  const sql = postgres(migrationUrl, {
    prepare: false,
    max: 1,
    onnotice: () => undefined,
  });
  try {
    await assertDisposableLocalData(sql);
    const removed = await remove(sql);
    return removed.length;
  } finally {
    await sql.end();
  }
}
