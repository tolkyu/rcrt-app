'use client';

import { useTranslations } from 'next-intl';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react';
import type { ToasterProps } from 'sonner';
import {
  connectToasts,
  subscribeToToasts,
  toastRequested,
  type ToastNotification,
} from '@/lib/toast';
import { Button } from './button';
import { LoadBoundary } from './load-boundary';

type Runtime = ComponentType<ToasterProps>;

function ToastFallback() {
  const t = useTranslations('common');
  const [notice, setNotice] = useState<ToastNotification | null>(null);
  useEffect(() => connectToasts(setNotice), []);
  const action = notice?.action;
  return (
    <div
      role="status"
      aria-label={t('notifications')}
      className="fixed right-3 bottom-[calc(var(--chrome-bottom)+var(--sticky-bar-bottom,0px)+var(--sticky-footer-bottom,0px)+12px)] left-3 md:right-6 md:bottom-[calc(var(--chrome-bottom)+var(--sticky-bar-bottom,0px)+var(--sticky-footer-bottom,0px)+24px)] md:left-auto md:w-96"
      style={{ zIndex: 'var(--z-toast)' }}
    >
      {notice && (
        <div className="bg-surface text-foreground border-border flex items-start gap-3 rounded-lg border p-3 shadow-md">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-sm leading-5 font-semibold [overflow-wrap:anywhere]">
              {notice.title}
            </p>
            {notice.description && (
              <p className="text-muted-foreground text-sm leading-5 [overflow-wrap:anywhere]">
                {notice.description}
              </p>
            )}
            {action && (
              <Button
                variant="secondary"
                size="sm"
                className="mt-2 h-11 self-start md:h-8"
                onClick={() => {
                  setNotice(null);
                  action.onAction();
                }}
              >
                {action.label}
              </Button>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-11 md:h-8"
            onClick={() => setNotice(null)}
          >
            {t('close')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function Toaster(props: ToasterProps) {
  const requested = useSyncExternalStore(
    subscribeToToasts,
    toastRequested,
    () => false,
  );
  const [Runtime, setRuntime] = useState<Runtime | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!requested) return;
    let active = true;
    import('./sonner-runtime').then(
      (loaded) => {
        if (active) setRuntime(() => loaded.default);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [requested]);
  if (failed) return <ToastFallback />;
  return Runtime ? (
    <LoadBoundary fallback={null} onError={() => setFailed(true)}>
      <Runtime {...props} />
    </LoadBoundary>
  ) : null;
}
