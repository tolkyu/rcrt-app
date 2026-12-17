'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  lazy,
  startTransition,
  Suspense,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ComponentProps,
} from 'react';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';
import { LoadBoundary } from './load-boundary';
import { NativeSelect } from './native-select';
import { useFocusHold } from './use-restore-focus';
import {
  findOption,
  isStaleValue,
  triggerClass,
  valueClass,
  type SelectFieldProps,
  type SelectOpenedBy,
} from './select-shared';

export type { SelectFieldProps, SelectOption } from './select-shared';

const loadContent = () => import('./select-content');
const SelectContent = lazy(loadContent);

const OPEN_KEYS = new Set(['Enter', ' ', 'ArrowDown', 'ArrowUp']);

interface Swap {
  open: boolean;
  by: SelectOpenedBy;
  refocus: boolean;
}

interface Failure {
  refocus: boolean;
}

const hydratingClass =
  'disabled:cursor-default disabled:bg-surface disabled:text-foreground data-placeholder:disabled:text-muted-foreground';

function StaticTrigger({
  disabled,
  className,
  ...props
}: ComponentProps<'button'>) {
  const hydrated = useHydrated();
  return (
    <button
      type="button"
      {...props}
      className={cn(className, !hydrated && !disabled && hydratingClass)}
      disabled={disabled || !hydrated}
    />
  );
}

export function Select(props: SelectFieldProps) {
  const {
    options,
    value,
    onValueChange,
    placeholder,
    name,
    disabled,
    className,
    id,
    onBlur,
    ...aria
  } = props;
  const t = useTranslations('common');
  const [swap, setSwap] = useState<Swap | null>(null);
  const [failed, setFailed] = useState<Failure | null>(null);
  const touchPress = useRef(false);
  const { held, track } = useFocusHold();
  const selected = findOption(options, value);
  const emptyLabel = isStaleValue(options, value)
    ? t('unavailable')
    : placeholder;

  const preload = (node: HTMLElement) =>
    loadContent().then(
      () => true,
      () => {
        setFailed({ refocus: document.activeElement === node });
        return false;
      },
    );
  const request = (by: SelectOpenedBy) => {
    if (disabled) return;
    startTransition(() => setSwap({ open: true, by, refocus: false }));
  };

  if (failed)
    return (
      <>
        {name && <input type="hidden" name={name} value={value} />}
        <NativeSelect
          {...aria}
          id={id}
          options={options}
          value={value}
          onValueChange={onValueChange}
          placeholder={emptyLabel}
          disabled={disabled}
          className={className}
          onBlur={onBlur}
          refocus={failed.refocus}
        />
      </>
    );

  const trigger = (
    <StaticTrigger
      {...aria}
      id={id}
      ref={track}
      role="combobox"
      aria-expanded={false}
      aria-autocomplete="none"
      data-slot="select-trigger"
      data-placeholder={selected ? undefined : ''}
      title={selected?.label}
      disabled={disabled}
      className={cn(triggerClass, className)}
      onBlur={onBlur}
      onPointerEnter={(event) => void preload(event.currentTarget)}
      onFocus={(event: FocusEvent<HTMLButtonElement>) => {
        const node = event.currentTarget;
        if (!node.matches(':focus-visible')) return;
        void preload(node).then((loaded) => {
          if (!loaded || document.activeElement !== node) return;
          startTransition(() =>
            setSwap(
              (current) =>
                current ?? { open: false, by: 'keyboard', refocus: true },
            ),
          );
        });
      }}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        touchPress.current = event.pointerType !== 'mouse';
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        if (event.ctrlKey) return;
        event.preventDefault();
        request('pointer');
      }}
      onPointerCancel={() => {
        touchPress.current = false;
      }}
      onClick={() => {
        if (!touchPress.current) return;
        touchPress.current = false;
        request('pointer');
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        touchPress.current = false;
        if (!OPEN_KEYS.has(event.key)) return;
        event.preventDefault();
        request('keyboard');
      }}
    >
      <span className={valueClass}>{selected?.label ?? emptyLabel}</span>
      <ChevronDown
        aria-hidden="true"
        className="text-muted-foreground size-4 shrink-0"
      />
    </StaticTrigger>
  );

  return (
    <>
      {name && <input type="hidden" name={name} value={value} />}
      <LoadBoundary
        fallback={trigger}
        onError={() => {
          setSwap(null);
          setFailed({ refocus: true });
        }}
      >
        <Suspense fallback={trigger}>
          {swap ? (
            <SelectContent
              {...aria}
              id={id}
              options={options}
              value={value}
              onValueChange={onValueChange}
              placeholder={emptyLabel}
              disabled={disabled}
              className={className}
              onBlur={onBlur}
              open={swap.open}
              openedBy={swap.by}
              refocus={swap.refocus}
              focusHeld={held}
            />
          ) : (
            trigger
          )}
        </Suspense>
      </LoadBoundary>
    </>
  );
}
