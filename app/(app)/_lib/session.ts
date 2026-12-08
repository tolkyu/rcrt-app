import 'server-only';
import { headers } from 'next/headers';
import { cache } from 'react';
import { candidateCardReturnPath } from '@/lib/candidate-card-location';
import { requirePageSession } from '@/server/auth/page-guard';

async function currentPath() {
  const path = (await headers()).get('x-pathname') ?? undefined;
  return path && (candidateCardReturnPath(path) ?? path);
}

export const requireSession = cache(async () =>
  requirePageSession({ next: await currentPath() }),
);

export const requirePrivilegedSession = cache(async () =>
  requirePageSession({ next: await currentPath(), privileged: true }),
);
