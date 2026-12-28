'use client';

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from 'react';
import type { FieldControlProps } from '@/components/ui/form-field';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { RichTextDoc } from '@/lib/schemas/rich-text';
import type { EditorDocumentResult } from '@/lib/rich-text-editor-document';
import { RichTextLoadFailed, RichTextSkeleton } from './rich-text-slot';

export type RichTextAvailability = 'loading' | 'failed' | 'available';

export type RichTextEditorHandle = {
  focus: () => void;
  insertText: (text: string) => void;
};

export type RichTextEditorProps = FieldControlProps & {
  initialDocument: RichTextDoc | null;
  resetKey: string;
  disabled: boolean;
  fieldLabel: string;
  onChange: (result: EditorDocumentResult) => void;
  onReadyChange: (ready: boolean) => void;
  onLoadFailedChange?: (failed: boolean) => void;
  onAvailabilityChange?: (status: RichTextAvailability) => void;
  ref?: Ref<RichTextEditorHandle>;
};

const subscribe = () => () => {};
const createRuntime = () => lazy(() => import('./rich-text-editor-runtime'));

/** Clear blocking keeps the existing module-loaded contract; editable availability comes from the live runtime. */
function RuntimeLoaded({ onLoaded }: { onLoaded: () => void }) {
  useEffect(onLoaded, [onLoaded]);
  return null;
}

function RuntimeLoading({ onLoading }: { onLoading: () => void }) {
  useLayoutEffect(onLoading, [onLoading]);
  return <RichTextSkeleton />;
}

export function RichTextEditor({
  onLoadFailedChange,
  onAvailabilityChange,
  ...props
}: RichTextEditorProps) {
  const availability = useRef(onAvailabilityChange);
  useLayoutEffect(() => {
    availability.current = onAvailabilityChange;
  });
  const loadFailed = useRef(onLoadFailedChange);
  useEffect(() => {
    loadFailed.current = onLoadFailedChange;
  });
  const onLoading = useCallback(() => {
    availability.current?.('loading');
  }, []);
  const onLoaded = useCallback(() => loadFailed.current?.(false), []);
  const onRuntimeAvailability = useCallback((status: RichTextAvailability) => {
    availability.current?.(status);
  }, []);
  const browser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [attempt, setAttempt] = useState(() => ({
    Runtime: createRuntime(),
    key: 0,
  }));
  const ready = useRef(props.onReadyChange);
  useEffect(() => {
    ready.current = props.onReadyChange;
  });
  useEffect(() => {
    ready.current(false);
    return () => ready.current(false);
  }, []);
  const skeleton = <RuntimeLoading onLoading={onLoading} />;
  const { Runtime } = attempt;
  return (
    <LoadBoundary
      key={attempt.key}
      onError={() => {
        ready.current(false);
        loadFailed.current?.(true);
        availability.current?.('failed');
      }}
      fallback={
        <RichTextLoadFailed
          onRetry={() => {
            ready.current(false);
            onLoading();
            setAttempt(({ key }) => ({
              Runtime: createRuntime(),
              key: key + 1,
            }));
          }}
        />
      }
    >
      <Suspense fallback={skeleton}>
        {browser ? (
          <>
            <Runtime {...props} onAvailabilityChange={onRuntimeAvailability} />
            <RuntimeLoaded onLoaded={onLoaded} />
          </>
        ) : (
          skeleton
        )}
      </Suspense>
    </LoadBoundary>
  );
}
