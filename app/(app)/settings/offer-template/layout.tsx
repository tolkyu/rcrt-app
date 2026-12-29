import type { ReactNode } from 'react';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function OfferTemplateLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireSettingsSection('offerTemplate');
  return children;
}
