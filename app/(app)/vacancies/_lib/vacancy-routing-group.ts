import 'server-only';
import { NotFoundError } from '@/server/http/errors';
import { getRoutingGroup } from '@/server/services/vacancy-routing-group';
import { requireSession } from '../../_lib/session';

export async function loadRoutingGroup(vacancyId: string) {
  const ctx = await requireSession();
  try {
    return await getRoutingGroup(ctx, vacancyId.toLowerCase());
  } catch (error) {
    if (error instanceof NotFoundError) return undefined;
    throw error;
  }
}
