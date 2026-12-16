'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { useHydrated } from '@/lib/use-hydrated';

type ComponentLoader<Props> = () => Promise<ComponentType<Props>>;

const modules = new WeakMap<object, unknown>();
const requests = new WeakMap<object, Promise<void>>();

function request<Props>(load: ComponentLoader<Props>) {
  let pending = requests.get(load);
  if (!pending) {
    pending = load().then(
      (component) => {
        modules.set(load, component);
      },
      (error: unknown) => {
        requests.delete(load);
        throw error;
      },
    );
    requests.set(load, pending);
  }
  return pending;
}

export function useLoadedComponent<Props>(load: ComponentLoader<Props>) {
  const hydrated = useHydrated();
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    load: object;
    attempt: number;
    failed: boolean;
  } | null>(null);
  const failed =
    settled?.load === load && settled.attempt === attempt && settled.failed;
  if (typeof window !== 'undefined' && !failed)
    request(load).catch(() => undefined);
  useEffect(() => {
    let current = true;
    request(load).then(
      () => {
        if (current) setSettled({ load, attempt, failed: false });
      },
      (error: unknown) => {
        console.error(error);
        if (current) setSettled({ load, attempt, failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);
  return {
    Component: hydrated
      ? (modules.get(load) as ComponentType<Props> | undefined)
      : undefined,
    failed,
    attempt,
    retry: () => setAttempt((previous) => previous + 1),
  };
}
