import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { hasAnyGrant } from '@/server/authz/can';
import { requireSession } from '../../_lib/session';

export async function createCandidateAction() {
  const [ctx, t] = await Promise.all([
    requireSession(),
    getTranslations('candidates.actions'),
  ]);
  if (!hasAnyGrant(ctx.auth, 'candidate.create')) return undefined;
  return (
    <Button asChild className="h-11 w-full md:h-10 md:w-auto">
      <Link href="/candidates/new">{t('create')}</Link>
    </Button>
  );
}
