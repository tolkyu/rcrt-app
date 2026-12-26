import { describe, expect, it } from 'vitest';
import type { AuthContext } from '@/server/authz/context';
import { offeredOnBoard } from '@/server/services/shared/pipeline-release';

const auth = (...permissions: string[]) =>
  ({
    grants: new Map(
      permissions.map((code) => [code, [{ verticalIds: 'ALL' }]]),
    ),
  }) as unknown as AuthContext;

describe('actions the board offers', () => {
  it.each([
    ['MOVE_BACK', 'SUBMITTED_TO_TL', [], true],
    ['MOVE_BACK', 'TL_INTERVIEW', [], true],
    ['MOVE_BACK', 'POLYGRAPH', [], true],
    ['REJECT', 'POLYGRAPH', ['application.reject.hr'], false],
    ['REJECT', 'POLYGRAPH', ['application.reject.recruiting'], true],
    ['REJECT', 'TL_INTERVIEW', [], true],
    ['WITHDRAW', 'POLYGRAPH', [], true],
    ['REJECT', 'OFFER', ['application.reject.hr'], false],
    ['REJECT', 'OFFER', ['application.reject.recruiting'], true],
    ['MOVE_BACK', 'OFFER', [], true],
  ] as const)('%s at %s with %j is %s', (action, stage, grants, offered) => {
    expect(offeredOnBoard(auth(...grants), action, stage)).toBe(offered);
  });
});
