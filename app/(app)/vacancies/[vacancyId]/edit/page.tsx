import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { VacancyConditionsPlaceholder } from '@/components/vacancies/vacancy-conditions-placeholder';
import { FormRailFrame } from '@/components/ui/form-rail';
import { EditNotDraft } from '@/components/vacancies/edit-not-draft';
import { VacancyEditForm } from '@/components/vacancies/vacancy-edit-form';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import type { VacancyContentRead } from '@/lib/schemas/vacancy-content';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
import { hasAnyGrant } from '@/server/authz/can';
import type { VerticalId } from '@/server/authz/types';
import {
  vacancyAuthorKind,
  vacancyFormGrants,
} from '@/server/authz/vacancy-author';
import { getVacancyContent } from '@/server/services/vacancy-content';
import { requireSession } from '../../../_lib/session';
import { loadPositionSeed } from '../../_lib/position-seed';
import { loadVacancy, reloadVacancy } from '../../_lib/vacancy';

const isPair = (vacancy: VacancyDetail, content: VacancyContentRead) =>
  content.id === vacancy.id &&
  content.version === vacancy.version &&
  content.status === 'DRAFT';

type Props = { params: Promise<{ vacancyId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('vacancyForm.edit');
  return { title: t('metaTitle') };
}

/** «Редагування чернетки» (VAC-01, D92): only the author's own live draft opens as a form; any other vacancy of a vertical the caller authors in gets the not-a-draft state, everything else is the layout's 404. */
export default async function EditVacancyPage({ params }: Props) {
  const [ctx, vacancy] = await Promise.all([
    requireSession(),
    params.then(({ vacancyId }) => loadVacancy(vacancyId)),
  ]);
  const verticalId = vacancy?.vertical.id as VerticalId | undefined;
  // Defence in depth: the layout already refused these; the page must not rely on it alone.
  if (!vacancy || !verticalId || !vacancyAuthorKind(ctx.auth, verticalId))
    notFound();
  if (vacancy.status !== 'DRAFT') return <EditNotDraft vacancy={vacancy} />;
  const [initialPositions, firstContent] = await Promise.all([
    loadPositionSeed(ctx, verticalId),
    getVacancyContent(ctx, vacancy.id),
  ]);
  let draft = vacancy;
  let content = firstContent;
  if (!isPair(draft, content)) {
    // Another tab saved between the two reads: read once more, and never render a mismatched pair.
    const latest = await reloadVacancy(vacancy.id);
    if (!latest || latest.vertical.id !== verticalId) notFound();
    if (latest.status !== 'DRAFT') return <EditNotDraft vacancy={latest} />;
    const latestContent = await getVacancyContent(ctx, latest.id);
    if (!isPair(latest, latestContent)) notFound();
    draft = latest;
    content = latestContent;
  }
  const grants = vacancyFormGrants(ctx.auth, verticalId);
  return (
    <FormRailFrame>
      <VacancyEditForm
        initialValues={vacancyFormValues(draft, grants.canSetProbation)}
        conditionsFrames={{
          withProbation: <VacancyConditionsPlaceholder showProbation />,
          withoutProbation: (
            <VacancyConditionsPlaceholder showProbation={false} />
          ),
        }}
        vacancy={draft}
        initialContent={{
          descriptionDoc: content.descriptionDoc,
          requirementsDoc: content.requirementsDoc,
        }}
        vertical={{
          id: verticalId,
          name: draft.vertical.name,
          ...grants,
        }}
        initialPositions={initialPositions}
        canManagePositions={hasAnyGrant(ctx.auth, 'position.manage')}
      />
    </FormRailFrame>
  );
}
