import type { ReactNode } from 'react';
import { requireReadGrant } from '../_lib/require-read-grant';

export default async function VacanciesLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireReadGrant('vacancy.read');
  return children;
}
