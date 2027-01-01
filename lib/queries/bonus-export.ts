import { ApiError } from '@/lib/api-client';
import type { BonusPartFilters } from '@/lib/bonus-part-filters';

export async function requestBonusExport(
  filters: BonusPartFilters,
  signal: AbortSignal,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value) params.set(key, value);
  const response = await fetch(`/api/v1/bonus/parts/export?${params}`, {
    credentials: 'same-origin',
    headers: { Accept: 'text/csv' },
    signal,
  });
  if (!response.ok) {
    const problem: unknown = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      problem &&
        typeof problem === 'object' &&
        'code' in problem &&
        typeof problem.code === 'string'
        ? problem.code
        : 'INTERNAL',
    );
  }
  const disposition = response.headers.get('Content-Disposition');
  const filename =
    /^attachment; filename="(bonuses-\d{4}-\d{2}-\d{2}\.csv)"$/.exec(
      disposition ?? '',
    )?.[1];
  if (
    !filename ||
    !response.headers.get('Content-Type')?.startsWith('text/csv')
  )
    throw new ApiError(500, 'INTERNAL');
  return { filename, blob: await response.blob() };
}
