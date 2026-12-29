import type { BonusLaunch } from '../../lib/schemas/bonus';
import { writeAudit } from '../audit';
import { requirePermission } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import { pgErrorInfo } from '../db/errors';
import { appendEvent } from '../events';
import { ConflictError } from '../http/errors';
import { runBonusEarn } from '../jobs/bonus-earn';
import { describeError, logger } from '../observability/logger';
import {
  listLaunchTargets,
  findBonusLaunch,
  fixRowsInWork,
  lockBonusLaunch,
  lockRowsInWork,
  markBonusLaunched,
  reselectRowsInWork,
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
    return { launched: true, applicationCount: 0, positions: [] };
  const targets = await listLaunchTargets(ctx.db);
  return {
    launched: false,
    applicationCount: targets.reduce((sum, row) => sum + row.withAmount, 0),
    positions: targets.map(
      ({ positionId, positionName, applicationCount, hasAmount }) => ({
        positionId,
        positionName,
        applicationCount,
        hasAmount,
      }),
    ),
  };
}

export async function applyBonusLaunch(
  ctx: RequestContext,
): Promise<BonusLaunch> {
  requireLaunchRight(ctx);
  const launch = () =>
    ctx.db.transaction(async (tx) => {
      await lockRowsInWork(tx);
      if (await lockBonusLaunch(tx))
        throw new ConflictError('BONUS_ALREADY_LAUNCHED');
      const targets = await reselectRowsInWork(tx);
      const now = ctx.clock.now();
      await markBonusLaunched(tx, now);
      const fixed = await fixRowsInWork(tx, now, targets);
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
  let applicationCount: number;
  try {
    applicationCount = await launch();
  } catch (error) {
    if (pgErrorInfo(error)?.sqlState !== '40P01') throw error;
    applicationCount = await launch();
  }
  try {
    await runBonusEarn(ctx.db, ctx.clock, {
      runKey: `launch:${ctx.clock.now().toISOString()}`,
    });
  } catch (error) {
    logger.error(
      { jobName: 'bonus-earn', err: describeError(error) },
      'bonus launch sync failed',
    );
  }
  return { launched: true, applicationCount, positions: [] };
}
