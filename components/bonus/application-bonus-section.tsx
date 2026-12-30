'use client';
import { useQuery } from '@tanstack/react-query';
import { lazy } from 'react';
import type { PolygraphAccess } from '@/components/candidates/polygraph/candidate-polygraph';
import { LazyPart } from '@/components/candidates/lazy-part';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { applicationBonusQuery } from '@/lib/queries/application-bonus';
import { isFinanceAssignment } from '@/server/authz/types';
import { meQuery } from '@/lib/queries/me';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { ApplicationBonusContent } from './application-bonus-content';
import { ApplicationBonusLoading } from './application-bonus-loading';
const createBlock = () => lazy(() => import('./application-bonus-block'));
const Block = createBlock();
export type ApplicationBonusProps = {
  candidateId: string;
  application: Pick<CandidateCard['applications'][number], 'id' | 'version'>;
  access: PolygraphAccess;
};
function Placeholder({ candidateId, application }: ApplicationBonusProps) {
  const query = useQuery({
    ...applicationBonusQuery(candidateId, application.id, application.version),
    enabled: false,
  });
  if (
    query.error instanceof ApiError &&
    [401, 403, 404].includes(query.error.status)
  )
    return null;
  if (!query.data) return <ApplicationBonusLoading />;
  if (!query.data.terms && query.data.parts.length === 0) return null;
  return (
    <div aria-hidden="true" className="relative">
      <div className="invisible">
        <ApplicationBonusContent bonus={query.data} />
      </div>
      <Skeleton className="absolute inset-0 rounded-xl" />
    </div>
  );
}
export function ApplicationBonusSection(props: ApplicationBonusProps) {
  const { data: me } = useQuery({ ...meQuery(), enabled: false });
  if (
    props.access.state.kind !== 'readable' ||
    !me?.grants.some((grant) => grant.permission === 'bonus.read') ||
    me.roles.some(isFinanceAssignment)
  )
    return null;
  return (
    <LazyPart
      key={`${props.application.id}:${props.application.version}`}
      initial={Block}
      create={createBlock}
      fallback={<Placeholder {...props} />}
    >
      {(Part) => <Part {...props} />}
    </LazyPart>
  );
}
