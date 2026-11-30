import { randomUUID } from 'node:crypto';
import { migrateDatabase } from '../../server/db/migrate';
import { connectTestDatabase, testDatabaseUrls } from './database';

/** A migrated throwaway database on the test server: append-only rows there cannot pin another suite's fixtures. */
export async function createTemporaryDatabase(
  prepare?: (admin: ReturnType<typeof connectTestDatabase>) => Promise<void>,
) {
  const urls = testDatabaseUrls();
  const name = `recruiting_test_c1_${randomUUID().replaceAll('-', '')}`;
  const target = (value: string) => {
    const url = new URL(value);
    url.pathname = `/${name}`;
    return url.toString();
  };
  const server = connectTestDatabase(urls.migration);
  await server`create database ${server(name)}`;
  const migration = target(urls.migration);
  const runtime = target(urls.runtime);
  const admin = connectTestDatabase(migration);
  const rw = connectTestDatabase(runtime);
  const drop = async () => {
    await Promise.all([admin.end(), rw.end()]);
    await server`drop database ${server(name)} with (force)`;
    await server.end();
  };
  try {
    await prepare?.(admin);
    await migrateDatabase(migration);
  } catch (error) {
    await drop();
    throw error;
  }
  return {
    admin,
    runtime: rw,
    drop,
    source: {
      APP_ENV: 'local',
      APP_URL: 'http://localhost:3000',
      NODE_ENV: 'test',
      DATABASE_URL: runtime,
      DATABASE_MIGRATION_URL: migration,
    },
  };
}
