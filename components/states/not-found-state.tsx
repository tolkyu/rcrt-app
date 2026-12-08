import { getTranslations } from 'next-intl/server';
import { NotFoundPanel } from './not-found-panel';

export async function NotFoundState() {
  const [t, tStates] = await Promise.all([
    getTranslations('errors'),
    getTranslations('states'),
  ]);
  return (
    <NotFoundPanel
      title={t('notFoundTitle')}
      description={t('notFoundDescription')}
      toStart={tStates('toStart')}
    />
  );
}
