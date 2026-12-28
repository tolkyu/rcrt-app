import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { candidateOfferQuery } from '@/lib/queries/candidate-offer';

export interface OfferExitNotice {
  applicationId: string;
  version: number;
  letterDate: string;
}

export function useOfferExit(candidateId: string) {
  const client = useQueryClient();
  const written = useRef<string | null>(null);
  const [notice, setNotice] = useState<OfferExitNotice | null>(null);
  const read = (applicationId: string) =>
    client.getQueryData(
      candidateOfferQuery(candidateId, applicationId).queryKey,
    );
  return {
    capture({
      id,
      version,
      vacancy,
    }: {
      id: string;
      version: number;
      vacancy: { id: string };
    }) {
      const letterDate = read(id)?.cancellation?.letterDate;
      if (!letterDate) return;
      written.current = vacancy.id;
      setNotice({ applicationId: id, version: version + 1, letterDate });
    },
    settle() {
      if (!written.current) return;
      refreshApplicationCaches(client, candidateId, written.current);
      written.current = null;
    },
    noticeFor(
      application:
        { id: string; stage: string | null; version: number } | undefined,
    ) {
      return notice &&
        application?.id === notice.applicationId &&
        application.stage !== 'OFFER' &&
        application.version <= notice.version
        ? notice
        : undefined;
    },
    declineReason(applicationId: string) {
      const latest = read(applicationId)?.versions[0];
      return latest?.state === 'DECLINED'
        ? latest.decline?.reasonCode
        : undefined;
    },
  };
}
