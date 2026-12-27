import { describe, expect, it } from 'vitest';
import {
  localStorageFrom,
  seedDemoPolygraph,
} from '../../server/db/seed/polygraph-demo';

const database = (host: string) => ({
  APP_ENV: 'local',
  APP_URL: 'http://localhost:3000',
  NODE_ENV: 'test',
  DATABASE_URL: `postgresql://app_rw:secret@${host}:5432/postgres`,
  DATABASE_MIGRATION_URL: `postgresql://postgres:secret@${host}:5432/postgres`,
});

const storage = (url: string) => ({
  SUPABASE_URL: url,
  SUPABASE_PUBLISHABLE_KEY: 'publishable-key-for-tests',
  SUPABASE_SECRET_KEY: 'secret-key-for-tests-only',
});

describe('polygraph demo seed targets', () => {
  it('refuses a database that is not on loopback', async () => {
    await expect(
      seedDemoPolygraph(database('db.example.com'), null),
    ).rejects.toThrow(/loopback database host/);
  });

  it('refuses a storage URL that is not on loopback', () => {
    expect(() =>
      localStorageFrom(storage('https://project.supabase.co')),
    ).toThrow(/loopback SUPABASE_URL/);
  });

  it('runs without storage when it is not configured', () => {
    expect(localStorageFrom({})).toBeNull();
  });
});
