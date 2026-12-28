import 'server-only';
import {
  dehydrate,
  QueryClient,
  type DehydratedState,
} from '@tanstack/react-query';
import { unstable_rethrow } from 'next/navigation';
import { queryKeys } from '@/lib/query-keys';
import { cloneSuggestionPageSchema } from '@/lib/schemas/clone-suggestion';
import { describeError, logger } from '@/server/observability/logger';
import { listCloneSuggestions } from '@/server/services/clone-suggestion';
import { requireSession } from '../../_lib/session';

export async function loadCloneSuggestions(
  vacancyId: string,
): Promise<DehydratedState | undefined> {
  const ctx = await requireSession();
  try {
    const page = cloneSuggestionPageSchema.parse(
      await listCloneSuggestions(ctx, vacancyId, {}),
    );
    const client = new QueryClient();
    client.setQueryData(queryKeys.cloneSuggestions(vacancyId), {
      pages: [page],
      pageParams: [null],
    });
    return dehydrate(client);
  } catch (error) {
    unstable_rethrow(error);
    logger.warn(
      { err: describeError(error) },
      'clone suggestions prefetch refused',
    );
    return undefined;
  }
}
