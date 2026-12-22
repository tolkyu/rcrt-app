import type { AuthContext } from './context';
import { stageOrdinal } from './types';

const WHOLE_SCOPES = new Set(['GLOBAL', 'VERTICAL', 'OWN', 'SUBMITTED_TO_ME']);

export function readsScreening(
  ctx: AuthContext,
  maxStageReached?: number,
): boolean {
  return (ctx.grants.get('application.read') ?? []).some(({ scope }) => {
    if (WHOLE_SCOPES.has(scope.kind)) return true;
    if (scope.kind !== 'VERTICAL_FROM_STAGE') return false;
    return (
      maxStageReached === undefined ||
      maxStageReached >= stageOrdinal(scope.stage) + 1
    );
  });
}
