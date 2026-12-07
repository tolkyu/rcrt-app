import 'server-only';
import { cache } from 'react';
import type {
  CandidateCard,
  CandidateHistoryPage,
} from '@/lib/schemas/candidate-card';
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import {
  getCandidateCard,
  getCandidateHistory,
} from '@/server/services/candidate-card';
import { requireSession } from '../../../_lib/session';

export type CandidateCardLoad =
  | { kind: 'ok'; card: CandidateCard; history: CandidateHistoryPage | null }
  | { kind: 'missing' }
  | { kind: 'mfa' };

const isMfa = (error: unknown) =>
  error instanceof UnauthenticatedError && error.code === 'MFA_REQUIRED';

const isDenial = (error: unknown) =>
  error instanceof NotFoundError || error instanceof ForbiddenError;

const load = cache(async (candidateId: string): Promise<CandidateCardLoad> => {
  const ctx = await requireSession();
  const [card, history] = await Promise.allSettled([
    getCandidateCard(ctx, candidateId),
    getCandidateHistory(ctx, candidateId, { filter: 'all' }),
  ]);
  for (const result of [card, history]) {
    if (result.status === 'fulfilled') continue;
    if (isDenial(result.reason)) return { kind: 'missing' };
    if (isMfa(result.reason)) return { kind: 'mfa' };
  }
  if (card.status === 'rejected') throw card.reason;
  if (history.status === 'rejected')
    logger.error(
      { err: describeError(history.reason) },
      'candidate history prefetch failed',
    );
  return {
    kind: 'ok',
    card: card.value,
    history: history.status === 'fulfilled' ? history.value : null,
  };
});

/** Request-local: layout, page and metadata share one scoped read, so denial is decided once and never leaves a partial result. */
export const loadCandidateCard = (candidateId: string) =>
  load(candidateId.toLowerCase());
