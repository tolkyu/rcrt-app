import 'server-only';
import { notFound } from 'next/navigation';
import { visibleSettingsSections, type SettingsSectionId } from '@/lib/nav';
import { requirePrivilegedSession } from './session';

export async function requireSettingsSection(id: SettingsSectionId) {
  const ctx = await requirePrivilegedSession();
  const sections = visibleSettingsSections(new Set(ctx.auth.grants.keys()));
  if (!sections.some((section) => section.id === id)) notFound();
  return ctx;
}
