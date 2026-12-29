import type { ReactNode } from 'react';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function PrioritiesLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireSettingsSection('priorities');
  return children;
}
