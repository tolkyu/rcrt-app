import type { ReactNode } from 'react';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function PolygraphPlacesLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireSettingsSection('polygraphPlaces');
  return children;
}
