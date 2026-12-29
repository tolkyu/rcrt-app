import type { ReactNode } from 'react';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function AuditLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireSettingsSection('audit');
  return children;
}
