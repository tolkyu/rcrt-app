import 'server-only';
import {
  dehydrate,
  QueryClient,
  type DehydratedState,
} from '@tanstack/react-query';
import { unstable_rethrow } from 'next/navigation';
import { cache } from 'react';
import { queryKeys } from '@/lib/query-keys';
import {
  vacancyApplicationPageSchema,
  vacancyStageCountsSchema,
  type VacancyApplicationPage,
  type VacancyStageCounts,
  type VacancyApplicationState,
} from '@/lib/schemas/vacancy-application';
import { DomainError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import {
  getVacancyStageCounts,
  listVacancyApplicationPage,
} from '@/server/services/vacancy-application';
import { requireSession } from '../../_lib/session';

type ApplicationsSeed =
  | {
      kind: 'READY';
      counts: VacancyStageCounts;
      page: VacancyApplicationPage;
      hydration: DehydratedState;
    }
  | { kind: 'UNAVAILABLE' };

const read = cache(
  async (
    vacancyId: string,
    state: VacancyApplicationState,
  ): Promise<ApplicationsSeed> => {
    const ctx = await requireSession();
    const results = await Promise.allSettled([
      getVacancyStageCounts(ctx, vacancyId),
      listVacancyApplicationPage(ctx, vacancyId, { state }),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') unstable_rethrow(result.reason);
    }
    for (const result of results) {
      if (
        result.status === 'rejected' &&
        result.reason instanceof DomainError &&
        result.reason.status < 500
      )
        throw result.reason;
    }
    try {
      const [countsResult, pageResult] = results;
      if (countsResult.status === 'rejected') throw countsResult.reason;
      if (pageResult.status === 'rejected') throw pageResult.reason;
      const counts = vacancyStageCountsSchema.parse(countsResult.value);
      const page = vacancyApplicationPageSchema.parse(pageResult.value);
      const client = new QueryClient();
      client.setQueryData(queryKeys.vacancyStageCounts(vacancyId), counts);
      client.setQueryData(queryKeys.vacancyApplications(vacancyId, state), {
        pages: [page],
        pageParams: [null],
      });
      return { kind: 'READY', counts, page, hydration: dehydrate(client) };
    } catch (error) {
      logger.error(
        { err: describeError(error) },
        'vacancy applications unavailable',
      );
      return { kind: 'UNAVAILABLE' };
    }
  },
);

export const loadVacancyApplications = (
  vacancyId: string,
  state: VacancyApplicationState,
) => read(vacancyId.toLowerCase(), state);
