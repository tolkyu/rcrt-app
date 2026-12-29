import { applyBonusLaunchSchema, bonusLaunchSchema } from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import {
  applyBonusLaunch,
  getBonusLaunch,
} from '@/server/services/bonus-launch';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/bonus/launch',
    operationId: 'getBonusLaunch',
    permission: 'bonus.amount.read',
    requireGrant: ['settings.bonus_schemes.manage'],
    summary:
      'Whether current candidates already got their bonuses and how many would get one now (BONUS-21, D304). Admin with 2FA only',
    tags: ['Bonuses'],
    response: bonusLaunchSchema,
    errors: [403, 404],
  },
  (ctx) => getBonusLaunch(ctx),
);

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/launch',
    operationId: 'applyBonusLaunch',
    permission: 'bonus.amount.read',
    requireGrant: ['settings.bonus_schemes.manage'],
    summary:
      'Add bonuses to the current candidates, once (BONUS-21, D304). Every application in work or on probation without fixed terms gets the terms of its vacancy. 409 `BONUS_ALREADY_LAUNCHED`',
    tags: ['Bonuses'],
    body: applyBonusLaunchSchema,
    response: bonusLaunchSchema,
    errors: [403, 404, 409],
  },
  (ctx) => applyBonusLaunch(ctx),
);
