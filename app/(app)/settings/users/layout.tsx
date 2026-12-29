import type { ReactNode } from 'react';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function UsersLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireSettingsSection('users');
  return children;
}
