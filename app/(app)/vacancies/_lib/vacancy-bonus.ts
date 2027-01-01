import 'server-only';
import {
  dehydrate,
  QueryClient,
  type DehydratedState,
} from '@tanstack/react-query';
import { unstable_rethrow } from 'next/navigation';
import {
  mayReadVacancyBonus,
  type BonusVacancy,
  type BonusViewer,
} from '@/lib/bonus-access';
import { queryKeys } from '@/lib/query-keys';
import { vacancyBonusSchema } from '@/lib/schemas/bonus';
import { describeError, logger } from '@/server/observability/logger';
import { getVacancyBonus } from '@/server/services/vacancy-bonus';
import { requireSession } from '../../_lib/session';

export async function loadVacancyBonus(
  viewer: BonusViewer,
  vacancy: BonusVacancy & {
    readonly id: string;
    readonly position: { readonly id: string } | null;
  },
): Promise<DehydratedState | undefined> {
  if (!mayReadVacancyBonus(viewer, vacancy)) return undefined;
  const vacancyId = vacancy.id;
  const ctx = await requireSession();
  try {
    const client = new QueryClient();
    client.setQueryData(
      queryKeys.vacancyBonus(vacancyId, vacancy.position?.id ?? null),
      vacancyBonusSchema.parse(await getVacancyBonus(ctx, vacancyId)),
    );
    return dehydrate(client);
  } catch (error) {
    unstable_rethrow(error);
    logger.warn(
      { err: describeError(error) },
      'vacancy bonus prefetch refused',
    );
    return undefined;
  }
}
