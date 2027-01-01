import { getTranslations } from 'next-intl/server';
export default async function Loading() {
  const t = await getTranslations('bonusParts');
  return (
    <p role="status" className="text-muted-foreground p-6">
      {t('loading')}
    </p>
  );
}
