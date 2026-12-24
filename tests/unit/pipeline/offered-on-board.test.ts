import { describe, expect, it } from 'vitest';
import type { AuthContext } from '@/server/authz/context';
import { offeredOnBoard } from '@/server/services/shared/pipeline-release';

const auth = (...permissions: string[]) =>
  ({
    grants: new Map(
      permissions.map((code) => [code, [{ verticalIds: 'ALL' }]]),
    ),
  }) as unknown as AuthContext;

describe('actions the board still holds back', () => {
  it.each([
    ['MOVE_BACK', 'SUBMITTED_TO_TL', [], true],
    ['MOVE_BACK', 'TL_INTERVIEW', [], false],
    ['MOVE_BACK', 'POLYGRAPH', [], false],
    ['REJECT', 'POLYGRAPH', ['application.reject.hr'], false],
    ['REJECT', 'POLYGRAPH', ['application.reject.recruiting'], true],
    ['REJECT', 'TL_INTERVIEW', [], true],
    ['WITHDRAW', 'POLYGRAPH', [], true],
  ] as const)('%s at %s with %j is %s', (action, stage, grants, offered) => {
    expect(offeredOnBoard(auth(...grants), action, stage)).toBe(offered);
  });
});
