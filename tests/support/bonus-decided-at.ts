import type { Sql } from 'postgres';

export async function allowAnyDecisionTime(admin: Sql): Promise<void> {
  await admin`alter table app.bonus_change
    disable trigger bonus_change_decided_at_now`;
}
