import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { EventState } from './calendar-model';

export function CalendarStateBadge({ state }: { state: EventState | null }) {
  const t = useTranslations('calendar.state');
  if (!state) return null;
  return (
    <Badge
      tone={state === 'pending' ? 'danger' : 'neutral'}
      dot={state === 'pending'}
      className="h-auto min-h-6 py-0.5 text-left whitespace-normal"
    >
      {t(state)}
    </Badge>
  );
}
