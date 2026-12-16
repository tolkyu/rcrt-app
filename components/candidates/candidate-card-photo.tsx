'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Image from 'next/image';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { ApiError } from '@/lib/api-client';
import { candidatePhotoQuery } from '@/lib/queries/candidate-photo';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

const CandidatePhotoControl = lazy(() => import('./candidate-photo-control'));

function PhotoImage({
  candidateId,
  fileId,
}: {
  candidateId: string;
  fileId: string;
}) {
  const queryClient = useQueryClient();
  const minted = useQuery(candidatePhotoQuery(candidateId, fileId));
  const [broken, setBroken] = useState<string | null>(null);
  const gone = minted.error instanceof ApiError && minted.error.status === 404;
  useEffect(() => {
    if (gone)
      queryClient
        .invalidateQueries({ queryKey: queryKeys.candidate(candidateId) })
        .catch(() => undefined);
  }, [gone, queryClient, candidateId]);
  const url = minted.data?.url;
  if (!url || url === broken) return null;
  return (
    <Image
      data-testid="candidate-photo"
      src={url}
      alt=""
      width={80}
      height={80}
      unoptimized
      referrerPolicy="no-referrer"
      onError={() => setBroken(url)}
      className="absolute inset-0 size-full rounded-full object-cover"
    />
  );
}

export function CandidateCardPhoto({
  card,
  enabled,
}: {
  card: CandidateCard;
  enabled: () => boolean;
}) {
  return (
    <div className="relative size-16 shrink-0 self-start sm:size-20">
      <Avatar name={card.fullName} className="size-full text-xl" />
      {card.photoFileId && (
        <PhotoImage
          key={card.photoFileId}
          candidateId={card.id}
          fileId={card.photoFileId}
        />
      )}
      {card.canEdit && (
        <LoadBoundary fallback={null}>
          <Suspense fallback={null}>
            <CandidatePhotoControl card={card} enabled={enabled} />
          </Suspense>
        </LoadBoundary>
      )}
    </div>
  );
}
