import type { BonusLaunch } from '../../lib/schemas/bonus';
import { writeAudit } from '../audit';
import { requirePermission } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import { ConflictError } from '../http/errors';
import { runBonusEarn } from '../jobs/bonus-earn';
import {
  countLaunchTargets,
  findBonusLaunch,
  fixRowsInWork,
  lockBonusLaunch,
  lockRowsInWork,
  markBonusLaunched,
} from '../repositories/bonus-launch';
import { assertBonusWriteRight } from './shared/bonus-change';

function requireLaunchRight({ auth }: RequestContext): void {
  requirePermission(auth, 'bonus.amount.read');
  assertBonusWriteRight(auth, 'settings.bonus_schemes.manage');
}

export async function getBonusLaunch(
  ctx: RequestContext,
): Promise<BonusLaunch> {
  requireLaunchRight(ctx);
  if (await findBonusLaunch(ctx.db))
    return { launched: true, applicationCount: 0 };
  return {
    launched: false,
    applicationCount: await countLaunchTargets(ctx.db),
  };
}

export async function applyBonusLaunch(
  ctx: RequestContext,
): Promise<BonusLaunch> {
  requireLaunchRight(ctx);
  const applicationCount = await ctx.db.transaction(async (tx) => {
    await lockRowsInWork(tx);
    if (await lockBonusLaunch(tx))
      throw new ConflictError('BONUS_ALREADY_LAUNCHED');
    const now = ctx.clock.now();
    await markBonusLaunched(tx, now);
    const fixed = await fixRowsInWork(tx, now);
    await appendEvent(tx, ctx, {
      type: 'bonus.launch_applied',
      subjectType: 'app_setting',
      subjectId: '1',
      sensitivity: 'BONUS',
      payload: { applicationCount: fixed },
      pii: null,
    });
    await writeAudit(tx, ctx, {
      action: 'bonus.launch_applied',
      entityType: 'app_setting',
      entityId: '1',
      details: { applicationCount: fixed },
    });
    return fixed;
  });
  await runBonusEarn(ctx.db, ctx.clock, {
    runKey: `launch:${ctx.clock.now().toISOString()}`,
  });
  return { launched: true, applicationCount };
}
