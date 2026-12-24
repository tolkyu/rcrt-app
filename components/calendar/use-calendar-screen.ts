import { useSyncExternalStore } from 'react';
import { useMobile } from '@/lib/use-mobile';

const WIDE = '(min-width: 1280px)';
const never = () => () => undefined;
const subscribeWide = (changed: () => void) => {
  const media = window.matchMedia?.(WIDE);
  media?.addEventListener('change', changed);
  return () => media?.removeEventListener('change', changed);
};

export function useCalendarScreen() {
  const hydrated = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const mobile = useMobile();
  const wide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia?.(WIDE).matches ?? false,
    () => false,
  );
  return { hydrated, mobile, wide };
}
