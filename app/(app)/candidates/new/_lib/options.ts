import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { PREFERENCE_COOKIES } from '@/lib/preference-cookie';
import { ALL_VERTICALS, resolveVerticalFilter } from '@/lib/vertical-filter';
import { getCandidateCreateOptions } from '@/server/services/candidate-form';
import { requireSession } from '../../../_lib/session';
import { getVisibleVerticals } from '../../../_lib/verticals';

export const getCandidateFormOptions = cache(async () => {
  const ctx = await requireSession();
  const [cookieStore, visible] = await Promise.all([
    cookies(),
    getVisibleVerticals(),
  ]);
  const options = await getCandidateCreateOptions(ctx, visible.items);
  const [only] = options.verticals;
  const preset =
    options.verticals.length === 1 && only
      ? only.id
      : resolveVerticalFilter(
          cookieStore.get(PREFERENCE_COOKIES.vertical)?.value,
          options.verticals,
        );
  return {
    ...options,
    verticalId: preset === ALL_VERTICALS ? '' : preset,
    actorId: ctx.auth.userId,
  };
});
