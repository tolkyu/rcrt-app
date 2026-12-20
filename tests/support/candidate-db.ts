import { withOwner } from './vacancy-request-db';

export const resetRateLimits = () =>
  withOwner(async (sql) => {
    await sql`delete from app.rate_limit_bucket`;
  });

export const removeCandidates = (domain: string) => {
  if (!/^e2e-(desktop|mobile)\.example$/.test(domain))
    throw new Error('Refusing to remove candidates by a non-test domain');
  return withOwner(async (sql) => {
    await sql`delete from app.rate_limit_bucket`;
    await sql`
      update app.candidate
      set deleted_at = now(), deleted_by = owner_id, delete_reason = 'E2E cleanup'
      where deleted_at is null and email_normalized like ${`%${domain}`}`;
  });
};
