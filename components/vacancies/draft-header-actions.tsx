'use client';

import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Suspense, type Ref } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import {
  vacancyEditHref,
  type DraftActions,
} from '@/lib/vacancy-draft-actions';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import { MenuPlaceholder } from './draft-row-menu';
import type { CardFocus } from './use-draft-publish';

const loadActions = () =>
  import('./draft-actions').then((module) => module.default);

const ActionsPlaceholder = ({ stage }: { stage: DraftActions['stage'] }) =>
  stage === 'DRAFT' ? (
    <>
      <span
        aria-hidden="true"
        className="h-11 w-full basis-full md:w-40 md:basis-auto"
      />
      <span aria-hidden="true" className="h-11 flex-1 md:w-32 md:flex-none" />
      <MenuPlaceholder />
    </>
  ) : (
    <span aria-hidden="true" className="h-11 flex-1 md:w-32 md:flex-none" />
  );

function EditOnly({ id }: { id: string }) {
  const t = useTranslations('vacancies');
  return (
    <Button
      asChild
      size="sm"
      variant="outline"
      className="h-11 flex-1 md:flex-none"
    >
      <Link href={vacancyEditHref(id)}>
        <Pencil aria-hidden="true" />
        {t('draft.actions.edit')}
      </Link>
    </Button>
  );
}

export function DraftHeaderActions({
  vacancy,
  plan,
  preview,
  card,
  publishRef,
}: {
  vacancy: VacancyDetail;
  plan: DraftActions;
  preview: boolean;
  card: CardFocus;
  publishRef: Ref<HTMLButtonElement>;
}) {
  const { Component: DraftActionButtons, failed } =
    useLoadedComponent(loadActions);
  const editOnly = plan.stage === 'DRAFT' ? <EditOnly id={vacancy.id} /> : null;
  if (failed) return editOnly;
  if (!DraftActionButtons) return <ActionsPlaceholder stage={plan.stage} />;
  return (
    <LoadBoundary fallback={editOnly}>
      <Suspense fallback={<ActionsPlaceholder stage={plan.stage} />}>
        <DraftActionButtons
          vacancy={vacancy}
          plan={plan}
          preview={preview}
          card={card}
          publishRef={publishRef}
        />
      </Suspense>
    </LoadBoundary>
  );
}
