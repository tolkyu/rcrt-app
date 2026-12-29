import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { VacancyCandidatesSection } from '@/components/vacancies/vacancy-candidates-section';
import { VacancyDetailView } from '@/components/vacancies/vacancy-detail-view';
import { VacancyHistorySection } from '@/components/vacancies/vacancy-history-section';
import { mayReadVacancyBonus } from '@/lib/bonus-access';
import {
  APPLICATION_STATE_PARAM,
  parseApplicationState,
} from '@/lib/vacancy-application-state';
import {
  authorsAnywhere,
  authorVerticalIds,
} from '@/server/authz/vacancy-author';
import { describeError, logger } from '@/server/observability/logger';
import { effectiveGrants } from '@/server/services/me';
import { requireSession } from '../../../_lib/session';
import { loadVacancy } from '../../_lib/vacancy';
import { loadCloneSuggestions } from '../../_lib/vacancy-clone-suggestions';
import { loadVacancyApplications } from '../../_lib/vacancy-applications';
import { loadVacancyBonus } from '../../_lib/vacancy-bonus';
import { loadVacancyHistory } from '../../_lib/vacancy-history';

type Props = {
  params: Promise<{ vacancyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: Pick<Props, 'params'>): Promise<Metadata> {
  const [vacancy, t] = await Promise.all([
    params.then(({ vacancyId }) => loadVacancy(vacancyId)),
    getTranslations('vacancies'),
  ]);
  return {
    title: vacancy ? `${vacancy.number} ${vacancy.title}` : t('metaTitle'),
  };
}

export default async function VacancyPage({ params, searchParams }: Props) {
  const [{ vacancyId }, query, ctx] = await Promise.all([
    params,
    searchParams,
    requireSession(),
  ]);
  const id = vacancyId.toLowerCase();
  const loaded = loadVacancy(id);
  const bonusViewer = {
    userId: ctx.auth.userId,
    grants: effectiveGrants(ctx.auth),
  };
  const [vacancy, history, suggestions, applications, bonus] =
    await Promise.all([
      loaded,
      loadVacancyHistory(id),
      loaded.then((found) =>
        found?.cloneSource ? loadCloneSuggestions(id) : undefined,
      ),
      loadVacancyApplications(
        id,
        parseApplicationState(query[APPLICATION_STATE_PARAM]),
      ).catch((error: unknown) => {
        unstable_rethrow(error);
        logger.warn(
          { err: describeError(error) },
          'vacancy applications prefetch refused',
        );
        return null;
      }),
      loaded.then((found) =>
        found && mayReadVacancyBonus(bonusViewer, found)
          ? loadVacancyBonus(id, found.position?.id ?? null)
          : undefined,
      ),
    ]);
  return (
    <HydrationBoundary
      state={
        vacancy && applications?.kind === 'READY'
          ? applications.hydration
          : undefined
      }
    >
      <HydrationBoundary state={suggestions}>
        <HydrationBoundary state={bonus}>
          <VacancyDetailView
            id={id}
            canAuthorDrafts={authorsAnywhere(ctx.auth)}
            cloneVerticals={authorVerticalIds(ctx.auth)}
            bonusViewer={bonusViewer}
            applications={
              <VacancyCandidatesSection
                id={id}
                grants={effectiveGrants(ctx.auth)}
              />
            }
            history={
              <HydrationBoundary state={vacancy ? history : undefined}>
                <VacancyHistorySection
                  id={id}
                  grants={effectiveGrants(ctx.auth)}
                />
              </HydrationBoundary>
            }
          />
        </HydrationBoundary>
      </HydrationBoundary>
    </HydrationBoundary>
  );
}
