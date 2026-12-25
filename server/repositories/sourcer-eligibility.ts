import { inArray, sql, type SQLWrapper } from 'drizzle-orm';
import { z } from 'zod';
import { isSourcerAssignment } from '../authz/types';
import type { DbExecutor } from '../db';
import { appUser, userRole } from '../db/schema';

export const isEligibleSourcerRow = (
  user: { readonly isActive: boolean; readonly activatedAt: Date | null },
  role: { readonly role: string },
) => isSourcerAssignment(role) && user.isActive && user.activatedAt !== null;

export const eligibleSourcerSql = sql.raw(
  `r.role in ('RECRUITER', 'HEAD_RECRUITER') and u.is_active and u.activated_at is not null`,
);

export const hasEligibleSourcerSql = (
  userId: SQLWrapper,
  verticalId: SQLWrapper,
) =>
  sql`exists (select 1 from ${userRole} r join ${appUser} u on u.id = r.user_id
    where r.user_id = ${userId} and r.vertical_id = ${verticalId}
    and ${eligibleSourcerSql})`;

const sourcerRowSchema = z.object({
  verticalId: z.uuid(),
  id: z.uuid(),
  fullName: z.string(),
});

export async function findEligibleSourcers(
  db: DbExecutor,
  verticalIds: readonly string[],
  excludedUserId?: string,
) {
  if (verticalIds.length === 0) return [];
  const rows = await db.execute(sql`
    select r.vertical_id as "verticalId", u.id, u.full_name as "fullName"
    from ${userRole} r
    join ${appUser} u on u.id = r.user_id
    where ${inArray(sql`r.vertical_id`, [...verticalIds])}
      ${excludedUserId ? sql`and u.id <> ${excludedUserId}::uuid` : sql``}
      and ${eligibleSourcerSql}
    group by r.vertical_id, u.id, u.full_name
    order by u.full_name collate "uk-UA-x-icu", u.id
  `);
  return z.array(sourcerRowSchema).parse([...rows]);
}
