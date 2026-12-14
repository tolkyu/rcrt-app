import 'server-only';
import {
  dehydrate,
  QueryClient,
  type DehydratedState,
} from '@tanstack/react-query';
import { unstable_rethrow } from 'next/navigation';
import { queryKeys } from '@/lib/query-keys';
import { vacancyHistoryPageSchema } from '@/lib/schemas/vacancy-history-page';
import { describeError, logger } from '@/server/observability/logger';
import { listVacancyHistoryPage } from '@/server/services/vacancy-history';
import { requireSession } from '../../_lib/session';

export async function loadVacancyHistory(
  vacancyId: string,
): Promise<DehydratedState | undefined> {
  const ctx = await requireSession();
  try {
    const page = vacancyHistoryPageSchema.parse(
      await listVacancyHistoryPage(ctx, vacancyId, {}),
    );
    const client = new QueryClient();
    client.setQueryData(queryKeys.vacancyHistory(vacancyId), {
      pages: [page],
      pageParams: [null],
    });
    return dehydrate(client);
  } catch (error) {
    unstable_rethrow(error);
    logger.warn(
      { err: describeError(error) },
      'vacancy history prefetch refused',
    );
    return undefined;
  }
}
