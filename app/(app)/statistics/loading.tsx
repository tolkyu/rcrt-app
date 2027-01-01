import { getTranslations } from 'next-intl/server';

export default async function Loading() {
  const t = await getTranslations('statistics');
  return (
    <div
      className="grid min-h-40 gap-4 sm:grid-cols-3"
      role="status"
      aria-label={t('loading')}
    >
      {[1, 2, 3].map((key) => (
        <div key={key} className="bg-muted min-h-40 rounded-xl" />
      ))}
    </div>
  );
}
