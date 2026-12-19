import { hashKey } from '@tanstack/react-query';
import { isSessionLoss } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type {
  CandidateMutationCapture,
  CandidateMutationContext,
} from './use-candidate-card-access';

export function captureCandidateMutation({
  client,
  root,
  active,
  actorStamp,
  denialOf,
  isClosed,
  owned,
}: CandidateMutationContext): CandidateMutationCapture {
  const cache = client.getQueryCache();
  const meKey = hashKey(queryKeys.me());
  const baseline = actorStamp(client.getQueryData(queryKeys.me()));
  let retired = !active.isCurrent() || baseline === null;
  let disposed = false;
  const scan = () => {
    if (disposed || retired) return;
    const me = client.getQueryState(queryKeys.me());
    if (
      !me ||
      me.status === 'error' ||
      actorStamp(me.data) !== baseline ||
      isClosed()
    ) {
      retired = true;
      return;
    }
    for (const query of cache.findAll({ queryKey: root })) {
      if (query.state.status === 'error' && denialOf(query.state.error)) {
        retired = true;
        return;
      }
    }
  };
  const stop = cache.subscribe((event) => {
    if (disposed || retired) return;
    if (
      event.type === 'updated' &&
      cache.get(event.query.queryHash) !== event.query
    )
      return;
    if (isSessionLoss(event.query.state.error)) retired = true;
    if (event.query.queryHash === meKey || owned(event.query.queryKey)) scan();
  });
  scan();
  return {
    isCurrent: () => {
      scan();
      return !disposed && !retired && active.isCurrent();
    },
    canPublish: () => {
      scan();
      return !disposed && !retired;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      stop();
    },
  };
}
