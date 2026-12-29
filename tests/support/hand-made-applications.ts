import type { connectTestDatabase } from '../integration/database';

export const allowHandMadeApplications = (
  admin: ReturnType<typeof connectTestDatabase>,
) => admin`alter table app.application disable trigger application_bonus_guard`;
