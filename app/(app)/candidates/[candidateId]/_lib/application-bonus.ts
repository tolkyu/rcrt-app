import 'server-only';
import type { QueryClient } from '@tanstack/react-query';
import { unstable_rethrow } from 'next/navigation';
import {
  MAX_SELECTABLE_APPLICATIONS,
  selectApplication,
} from '@/lib/candidate-card-view';
import { applicationBonusQuery } from '@/lib/queries/application-bonus';
import { applicationBonusSchema } from '@/lib/schemas/bonus-parts';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { isFinanceAssignment } from '@/server/authz/types';
import type { RequestContext } from '@/server/context/request-context';
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getApplicationBonus } from '@/server/services/bonus-parts';
export async function prefetchApplicationBonus(
  ctx: RequestContext,
  client: QueryClient,
  card: Pick<CandidateCard, 'id'> & {
    applications: readonly Pick<
      CandidateCard['applications'][number],
      'id' | 'version'
    >[];
  },
  requested?: string | readonly string[],
) {
  if (
    !ctx.auth.grants.has('bonus.read') ||
    ctx.auth.assignments.some(isFinanceAssignment)
  )
    return;
  const application = selectApplication(
    card.applications.slice(0, MAX_SELECTABLE_APPLICATIONS),
    requested,
  );
  if (!application) return;
  try {
    const result = applicationBonusSchema.parse(
      await getApplicationBonus(ctx, application.id),
    );
    client.setQueryData(
      applicationBonusQuery(card.id, application.id, application.version)
        .queryKey,
      result,
    );
  } catch (error) {
    unstable_rethrow(error);
    if (
      error instanceof NotFoundError ||
      error instanceof ForbiddenError ||
      error instanceof UnauthenticatedError
    )
      return;
    logger.warn(
      { err: describeError(error) },
      'application bonus prefetch failed',
    );
  }
}
