import type { ReactNode } from 'react';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function VerticalsLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireSettingsSection('verticals');
  return children;
}
